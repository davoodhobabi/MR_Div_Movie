import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { runCaptured } from '../proc/proc.logical.ts';
import { allowedTarget,
  getFfmpegPath,
  probeStreamsWithFallback,
  USER_AGENT, } from './mediaStream.ts';
import { ffmpegHttpsInput } from './catalogFetch.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as crypto from 'node:crypto';

const HLS_PATH = '/api/media-hls';
const HLS_PLAYLIST_PATH = '/api/media-hls.m3u8';
const FILE_PATH = /^\/api\/media-hls\/([a-f0-9]{16})\/(\d{5})\.ts$/;
const sessions = new Map();
const inflight = new Map();
const segmentCache = new Map();
const segmentJobs = new Map();
const encodePools = new Map();
const BUFFER_AHEAD_SECONDS = 60;
const ENCODE_SLOTS = 1;
const PREFETCH_SLOTS = 1;
const WINDOW_SEGMENTS = 18;
const SEGMENT_CACHE_LIMIT = 96;
const DISK_SESSION_LIMIT = 12;
const SEGMENT_FILE_PREFIX = 'v16';
const SEGMENT_WAIT_MS = 22000;
const SEGMENT_ATTEMPT_TIMEOUT_MS = 40000;
const WINDOW_TIMEOUT_MS = 120000;
const WINDOW_SEGMENT_TIMEOUT_MS = 30000;

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function requestUrl(req: CompatRequest) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

const META_DIR = path.join(import.meta.dir, '..', '..', 'tmp', 'hls-meta');
const SEG_DIR = path.join(import.meta.dir, '..', '..', 'tmp', 'hls-seg');

function saveMeta(session: any) {
  try {
    fs.mkdirSync(META_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(META_DIR, `${session.id}.json`),
      JSON.stringify({
        target: session.target,
        video: session.video,
        audio: session.audio,
        audioIndex: session.audioIndex || 0,
        audioTracks: session.audioTracks || [],
        duration: session.duration,
        stepMs: session.stepMs,
      }),
    );
  } catch {
  }
}

function loadMeta(id: string) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(META_DIR, `${id}.json`), 'utf8'));
    if (!data || !data.target || !data.duration || !data.stepMs) return null;
    return { id, ...data };
  } catch {
    return null;
  }
}

function diskSegment(id: string, index: number) {
  return path.join(SEG_DIR, id, `${SEGMENT_FILE_PREFIX}-${index}.ts`);
}

function diskSegmentMark(id: string, index: number) {
  return path.join(SEG_DIR, id, `${SEGMENT_FILE_PREFIX}-${index}.ok`);
}

function markDiskSegment(id: string, index: number) {
  try {
    fs.writeFileSync(diskSegmentMark(id, index), '1');
  } catch {
  }
}

function pruneDiskSessions() {
  try {
    if (!fs.existsSync(SEG_DIR)) return;
    const dirs = fs
      .readdirSync(SEG_DIR)
      .map((name) => {
        const full = path.join(SEG_DIR, name);
        try {
          const stat = fs.statSync(full);
          return stat.isDirectory() ? { full, mtime: stat.mtimeMs } : null;
        } catch {
          return null;
        }
      })
      .filter((row): row is { full: string; mtime: number } => !!row)
      .sort((a, b) => b.mtime - a.mtime);
    for (const row of dirs.slice(DISK_SESSION_LIMIT)) {
      fs.rmSync(row.full, { recursive: true, force: true });
    }
  } catch {
  }
}

function readDiskSegment(id: string, index: number) {
  try {
    const file = diskSegment(id, index);
    if (!fs.existsSync(file) || !fs.existsSync(diskSegmentMark(id, index))) return null;
    const body = fs.readFileSync(file);
    if (body.length <= 187) return null;
    if (!segmentPtsMatches(body, index * 10)) return null;
    return body;
  } catch {
    return null;
  }
}

function writeDiskSegment(id: string, index: number, body: unknown) {
  try {
    const dir = path.join(SEG_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    for (const version of ['v7', 'v8', 'v9', 'v10', 'v11', 'v12', 'v13', 'v14', 'v15']) {
      const stale = path.join(dir, `${version}-${index}.ts`);
      if (fs.existsSync(stale)) fs.unlinkSync(stale);
    }
    fs.writeFileSync(diskSegment(id, index), body as Buffer);
    markDiskSegment(id, index);
    pruneDiskSessions();
  } catch {
  }
}
function remember(key: string, body: unknown) {
  segmentCache.set(key, body);
  while (segmentCache.size > SEGMENT_CACHE_LIMIT) {
    const oldest = segmentCache.keys().next().value;
    segmentCache.delete(oldest);
  }
}

function segmentCount(session: any) {
  return Math.max(1, Math.ceil((session.duration * 1000) / session.stepMs));
}

function segmentStart(session: any, index: number) {
  return (index * session.stepMs) / 1000;
}

function playlistFor(session: any, mediaToken: string) {
  const count = segmentCount(session);
  const root = mediaToken ? '/api/v2/media-hls' : HLS_PATH;
  const suffix = mediaToken ? `?mt=${encodeURIComponent(mediaToken)}` : '';
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${Math.max(10, Math.ceil(session.stepMs / 1000))}`,
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-MEDIA-SEQUENCE:0',
  ];
  const step = session.stepMs / 1000;
  for (let index = 0; index < count; index += 1) {
    const start = segmentStart(session, index);
    const dur = Math.min(step, Math.max(0.001, session.duration - start));
    lines.push(`#EXTINF:${dur.toFixed(3)},`);
    lines.push(`${root}/${session.id}/${String(index).padStart(5, '0')}.ts${suffix}`);
  }
  lines.push('#EXT-X-ENDLIST', '');
  return lines.join('\n');
}

function segmentHttpInputOpts() {
  return [
    '-reconnect',
    '1',
    '-reconnect_at_eof',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_on_network_error',
    '1',
    '-reconnect_delay_max',
    '2',
    '-rw_timeout',
    '15000000',
  ];
}

function segmentInputHead(session: any, start: number, inputUrl: string, headerBlock: string) {
  const preroll = start > 0 ? Math.min(5, start) : 0;
  const inputSeek = Math.max(0, start - preroll);
  const outputSeek = start - inputSeek;
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-user_agent',
    USER_AGENT,
    '-headers',
    headerBlock,
    ...segmentHttpInputOpts(),
    '-ss',
    inputSeek.toFixed(3),
    '-i',
    inputUrl,
    '-ss',
    outputSeek.toFixed(3),
    '-t',
    (session.stepMs / 1000).toFixed(3),
  ];
}

function segmentInputHeadFast(session: any, start: number, inputUrl: string, headerBlock: string) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-user_agent',
    USER_AGENT,
    '-headers',
    headerBlock,
    ...segmentHttpInputOpts(),
    '-ss',
    Math.max(0, start).toFixed(3),
    '-i',
    inputUrl,
    '-t',
    (session.stepMs / 1000).toFixed(3),
  ];
}

function segmentMpegTail() {
  return [
    '-f',
    'mpegts',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0',
    '-mpegts_flags',
    '+resend_headers',
    'pipe:1',
  ];
}

function segmentMpegTailOffset(start: number) {
  const safeStart = Math.max(0, Number(start) || 0);
  const tail = [
    '-f',
    'mpegts',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0',
    '-mpegts_flags',
    '+resend_headers',
  ];
  if (safeStart > 0.001) {
    tail.push('-output_ts_offset', safeStart.toFixed(3));
  }
  tail.push('pipe:1');
  return tail;
}

function segmentPtsSeconds(start: number) {
  return Math.max(0, Number(start) || 0).toFixed(6);
}

function segmentTimelineVideo(start: number) {
  const pts = segmentPtsSeconds(start);
  return ['-vf', `setpts=PTS-STARTPTS+${pts}/TB`];
}

function segmentTimelineAudio(start: number) {
  const pts = segmentPtsSeconds(start);
  return ['-af', `asetpts=PTS-STARTPTS+${pts}/TB`];
}

function segmentVideoCopyArgs(session: any) {
  const video = session.video;
  if (video === 'h264' || video === 'avc') {
    return ['-map', '0:v:0', '-c:v', 'copy', '-bsf:v', 'h264_mp4toannexb'];
  }
  return null;
}

function segmentVideoEncodeArgs(session: any) {
  const gop = Math.max(24, Math.round((session.stepMs / 1000) * 24));
  return [
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'main',
    '-level',
    '4.0',
    '-crf',
    '26',
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-sc_threshold',
    '0',
    '-maxrate',
    '1800k',
    '-bufsize',
    '3600k',
  ];
}

function segmentVideoMapEncode(session: any, start: number) {
  return ['-map', '0:v:0', ...segmentTimelineVideo(start), ...segmentVideoEncodeArgs(session)];
}

function segmentVideoMapEncodePlain(session: any) {
  return ['-map', '0:v:0', ...segmentVideoEncodeArgs(session)];
}

function segmentAudioArgs(session: any, audioIndex: number, mode: string, start: number) {
  if (!session.audio || mode === 'silent') return ['-an'];
  if (
    mode === 'copy' &&
    start < 0.05 &&
    ['aac', 'mp3', 'ac3', 'eac3', 'alac'].includes(session.audio || '')
  ) {
    return ['-map', `0:a:${audioIndex}`, '-c:a', 'copy'];
  }
  if (mode === 'plain-aac') {
    return [
      '-map',
      `0:a:${audioIndex}`,
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-ac',
      '2',
    ];
  }
  return [
    '-map',
    `0:a:${audioIndex}`,
    ...segmentTimelineAudio(start),
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ac',
    '2',
  ];
}

async function segmentAttemptList(session: any, start: number) {
    const { url: inputUrl, headers: headerBlock } = await ffmpegHttpsInput(session.target);
  const accurate = segmentInputHead(session, start, inputUrl, headerBlock);
  const fast = segmentInputHeadFast(session, start, inputUrl, headerBlock);
  const tails =
    start > 0.05
      ? [segmentMpegTailOffset(start)]
      : [segmentMpegTail()];
  const vPlain = segmentVideoMapEncodePlain(session);
  const vTimeline = segmentVideoMapEncode(session, start);
  const vCopy = segmentVideoCopyArgs(session);
  const heads = [fast, accurate];
    const attempts: Array<{ argv: string[]; timeoutMs: number }> = [];
  const seen = new Set();
  const timeoutMs = SEGMENT_ATTEMPT_TIMEOUT_MS;
  const add = (head: any, videoArgs: any, audioIndex: number, audioMode: any, tail: any, attemptTimeout: any) => {
    const argv = [
      ...head,
      ...videoArgs,
      ...segmentAudioArgs(session, audioIndex, audioMode, start),
      ...tail,
    ];
    const key = argv.join('\0');
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ argv, timeoutMs: attemptTimeout });
  };
  const audioIndices = [...new Set([session.audioIndex || 0, 0])];
  const canCopyAudio = ['aac', 'mp3', 'ac3', 'eac3', 'alac'].includes(session.audio || '');
  if (vCopy && start < 0.05) {
    add(fast, vCopy, 0, canCopyAudio ? 'copy' : 'aac', segmentMpegTail(), 45000);
  }
  for (const head of heads) {
    for (const audioIndex of audioIndices) {
      add(head, vTimeline, audioIndex, 'aac', segmentMpegTail(), timeoutMs);
    }
    if (!session.audio) add(head, vTimeline, 0, 'silent', segmentMpegTail(), timeoutMs);
    for (const tail of tails) {
      for (const audioIndex of audioIndices) {
        add(head, vPlain, audioIndex, 'plain-aac', tail, timeoutMs);
      }
      if (!session.audio) add(head, vPlain, 0, 'silent', tail, timeoutMs);
    }
    if (canCopyAudio && start < 0.05) {
      for (const audioIndex of audioIndices) {
        add(head, vPlain, audioIndex, 'copy', segmentMpegTail(), timeoutMs);
      }
    }
  }
  return attempts;
}

function mpegtsFirstPts(body: unknown) {
  if (!Buffer.isBuffer(body) || body.length < 188) return null;
  for (let off = 0; off + 188 <= body.length; off += 188) {
    if (body[off] !== 0x47) continue;
    if ((body[off + 1] & 0x40) === 0) continue;
    const adapt = (body[off + 3] >> 4) & 0x3;
    if (adapt === 0 || adapt === 2) continue;
    let start = off + 4;
    if (adapt === 3) start += 1 + body[off + 4];
    if (start + 14 > off + 188) continue;
    if (body[start] !== 0 || body[start + 1] !== 0 || body[start + 2] !== 1) continue;
    if ((body[start + 7] & 0x80) === 0) continue;
    const b0 = body[start + 9];
    const b1 = body[start + 10];
    const b2 = body[start + 11];
    const b3 = body[start + 12];
    const b4 = body[start + 13];
    const pts =
      (b0 & 0x0e) * 536870912 +
      b1 * 4194304 +
      (b2 & 0xfe) * 16384 +
      b3 * 128 +
      (b4 & 0xfe) / 2;
    return pts / 90000;
  }
  return null;
}

function segmentPtsMatches(body: unknown, start: number) {
  const pts = mpegtsFirstPts(body);
  if (pts == null || !Number.isFinite(pts)) return false;
  if (start < 0.05) return pts >= 0 && pts < 3;
  return Math.abs(pts - start) <= 2.5;
}

function mpegtsHasAudio(body: unknown) {
  if (!Buffer.isBuffer(body) || body.length < 376) return false;
  let pmtPid = -1;
  const limit = Math.min(body.length, 188 * 80);
  for (let off = 0; off + 188 <= limit; off += 188) {
    const packet = body.subarray(off, off + 188);
    if (packet[0] !== 0x47) continue;
    const pid = ((packet[1] & 0x1f) << 8) | packet[2];
    if ((packet[1] & 0x40) === 0) continue;
    const adapt = (packet[3] >> 4) & 0x3;
    if (adapt === 0 || adapt === 2) continue;
    let start = 4;
    if (adapt === 3) start = 5 + packet[4];
    if (start >= 188) continue;
    const payload = packet.subarray(start);
    if (payload.length < 4) continue;
    const table = payload[0] + 1;
    if (table + 3 >= payload.length) continue;
    if (pid === 0 && pmtPid < 0 && payload[table] === 0) {
      const sectionLength = ((payload[table + 1] & 0x0f) << 8) | payload[table + 2];
      const end = Math.min(payload.length, table + 3 + sectionLength - 4);
      for (let cursor = table + 8; cursor + 4 <= end; cursor += 4) {
        const program = (payload[cursor] << 8) | payload[cursor + 1];
        if (program === 0) continue;
        pmtPid = ((payload[cursor + 2] & 0x1f) << 8) | payload[cursor + 3];
        break;
      }
    } else if (pid === pmtPid && payload[table] === 2) {
      const sectionLength = ((payload[table + 1] & 0x0f) << 8) | payload[table + 2];
      const programInfoLength = ((payload[table + 10] & 0x0f) << 8) | payload[table + 11];
      let cursor = table + 12 + programInfoLength;
      const end = Math.min(payload.length, table + 3 + sectionLength - 4);
      while (cursor + 5 <= end) {
        const streamType = payload[cursor];
        const esInfoLength = ((payload[cursor + 3] & 0x0f) << 8) | payload[cursor + 4];
        if (
          streamType === 0x03 ||
          streamType === 0x04 ||
          streamType === 0x0f ||
          streamType === 0x11 ||
          streamType === 0x81 ||
          streamType === 0x87
        ) {
          return true;
        }
        cursor += 5 + esInfoLength;
      }
      return false;
    }
  }
  return false;
}

async function transcodeSegment(ffmpeg: string, session: any, start: number) {
  const run = async (argv: any, timeoutMs: number) => {
    try {
      const result = await runCaptured([ffmpeg, ...argv], {
        timeoutMs,
        maxStdout: 64 * 1024 * 1024,
      });
      const body = result.stdout;
      const stderr = result.stderr.toString('utf8');
      if (body.length < 188 || (session.audio && !mpegtsHasAudio(body))) {
        const tail = stderr.trim().slice(-320);
        throw new Error(
          tail || (session.audio && body.length >= 188 ? 'missing_audio' : `empty_${result.status}`),
        );
      }
      if (!segmentPtsMatches(body, start)) {
        throw new Error('segment_pts');
      }
      return body;
    } catch (err: any) {
      if (err instanceof Error && err.message === 'TOO_LARGE') {
        throw new Error('segment_too_large');
      }
      throw err;
    }
  };

  const attempts = await segmentAttemptList(session, start);

  const tryAll = async () => {
    let last = new Error('segment_failed');
    for (const attempt of attempts) {
      try {
        return await run(attempt.argv, attempt.timeoutMs);
      } catch (err: any) {
        last = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw last;
  };

  return tryAll();
}

const probeCache = new Map();

function probeCached(ffmpeg: string, target: string): Promise<any> {
  const existing = probeCache.get(target);
  if (existing) return existing;
  const job = probeStreamsWithFallback(ffmpeg, target);
  probeCache.set(target, job);
  return job;
}

async function ensureSession(target: string, audioIndex: number) {
  const requested = Number.isFinite(audioIndex) ? Math.max(0, audioIndex) : 0;
  const id = crypto
    .createHash('sha1')
    .update(`enc25:${requested}:${target}`)
    .digest('hex')
    .slice(0, 16);
  const existing = sessions.get(id);
  if (existing) return existing;
  let job = inflight.get(id);
  if (!job) {
    job = (async () => {
      const ffmpeg = getFfmpegPath();
      if (!ffmpeg) {
        const error = new Error('FFMPEG_MISSING');
        throw error;
      }
      const streams = (await probeCached(ffmpeg, target)) as any;
      const video = streams.video;
      const supported =
        video === 'h264' || video === 'avc' || video === 'hevc' || video === 'h265';
      if (!supported || !streams.duration) {
        const error = new Error('CODEC') as Error & { streams: unknown };
        error.streams = streams;
        throw error;
      }
      const tracks = Array.isArray(streams.audioTracks) ? streams.audioTracks : [];
      const picked = tracks.some((track: any) => track.index === requested) ? requested : 0;
      const session = {
        id,
        target,
        video,
        audio: tracks[picked]?.codec || streams.audio,
        audioIndex: picked,
        audioTracks: tracks,
        duration: streams.duration,
        stepMs: 10000,
      };
      sessions.set(id, session);
      saveMeta(session);
      while (sessions.size > 40) {
        const oldest = sessions.keys().next().value;
        sessions.delete(oldest);
      }
      return session;
    })();
    inflight.set(id, job);
  }
  try {
    return await job;
  } finally {
    if (inflight.get(id) === job) inflight.delete(id);
  }
}

const windowJobs = new Map();
const windowState = new Map();

function diskSegmentSize(id: string, index: number) {
  try {
    const file = diskSegment(id, index);
    if (!fs.existsSync(file)) return 0;
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function segmentFileReady(
  id: string,
  index: number,
  windowDone: boolean,
  windowEnd: number,
  previousSize = 0,
) {
  try {
    const file = diskSegment(id, index);
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file);
    const body = raw.length > 187 ? raw : null;
    if (!body) return null;
    if (!segmentPtsMatches(body, index * 10)) return null;
    if (windowDone) return body;
    if (index >= windowEnd - 1) return null;
    if (!fs.existsSync(diskSegment(id, index + 1))) return null;
    if (previousSize > 0 && body.length === previousSize) return body;
    return null;
  } catch {
    return null;
  }
}

async function runFfmpegWindow(ffmpeg: string, session: any, startIndex: number, count: number) {
  const start = segmentStart(session, startIndex);
  const step = session.stepMs / 1000;
  const duration = Math.min(count * step, Math.max(0.001, session.duration - start));
  const { url: inputUrl, headers: headerBlock } = await ffmpegHttpsInput(session.target);
  const dir = path.join(SEG_DIR, String(session.id));
  fs.mkdirSync(dir, { recursive: true });
  for (let cursor = startIndex; cursor < startIndex + count; cursor += 1) {
    const stale = diskSegment(String(session.id), cursor);
    const staleMark = diskSegmentMark(String(session.id), cursor);
    if (fs.existsSync(stale)) fs.unlinkSync(stale);
    if (fs.existsSync(staleMark)) fs.unlinkSync(staleMark);
  }
  const pattern = path.join(dir, `${SEGMENT_FILE_PREFIX}-%d.ts`);
  const preroll = start > 0 ? Math.min(5, start) : 0;
  const inputSeek = Math.max(0, start - preroll);
  const outputSeek = start - inputSeek;
  const argv = [
    ffmpeg,
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-user_agent',
    USER_AGENT,
    '-headers',
    headerBlock,
    ...segmentHttpInputOpts(),
    '-ss',
    inputSeek.toFixed(3),
    '-i',
    inputUrl,
    '-ss',
    outputSeek.toFixed(3),
    '-t',
    duration.toFixed(3),
    '-map',
    '0:v:0',
    ...segmentTimelineVideo(start),
    ...segmentVideoEncodeArgs(session),
    ...(session.audio
      ? [
          '-map',
          `0:a:${session.audioIndex || 0}`,
          ...segmentTimelineAudio(start),
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-ac',
          '2',
        ]
      : ['-an']),
    '-f',
    'segment',
    '-segment_time',
    step.toFixed(3),
    '-segment_start_number',
    String(startIndex),
    '-reset_timestamps',
    '0',
    '-segment_format',
    'mpegts',
    pattern,
  ];
  const proc = Bun.spawn(argv, {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const timer = setTimeout(() => {
    proc.kill('SIGKILL');
  }, Math.max(WINDOW_TIMEOUT_MS, count * WINDOW_SEGMENT_TIMEOUT_MS));
  try {
    const stderr = await new Response(proc.stderr).text();
    const status = await proc.exited;
    if (status !== 0) {
      throw new Error(stderr.trim().slice(-320) || `window_${status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function ensureWindow(session: any, index: number, priority = 0) {
  const id = String(session.id);
  const existing = windowState.get(id);
  if (existing && index >= existing.from && index < existing.to) {
    return existing.job;
  }
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) return Promise.reject(new Error('FFMPEG_MISSING'));
  const last = segmentCount(session);
  const count = Math.min(WINDOW_SEGMENTS, Math.max(1, last - index));
  const previous = windowJobs.get(id) || Promise.resolve();
  const state = {
    from: index,
    to: index + count,
    done: false,
    job: Promise.resolve(),
  };
  const job = previous
    .catch(() => {})
    .then(() =>
      scheduleEncode(
        id,
        async () => {
          try {
            await runFfmpegWindow(ffmpeg, session, index, count);
            for (let cursor = index; cursor < index + count; cursor += 1) {
              const file = diskSegment(id, cursor);
              const body = fs.existsSync(file) ? fs.readFileSync(file) : null;
              if (!body || body.length < 188 || (session.audio && !mpegtsHasAudio(body))) {
                throw new Error('window_segment');
              }
              if (!segmentPtsMatches(body, segmentStart(session, cursor))) {
                throw new Error('window_pts');
              }
              remember(`${id}:${cursor}`, body);
              markDiskSegment(id, cursor);
            }
          } finally {
            state.done = true;
          }
        },
        priority,
      ),
    );
  state.job = job;
  windowState.set(id, state);
  windowJobs.set(id, job);
  return job.finally(() => {
    if (windowJobs.get(id) === job) windowJobs.delete(id);
  });
}

async function waitForWindowSegment(session: any, index: number, priority: number) {
  const id = String(session.id);
  const windowJob = ensureWindow(session, index, priority);
  const started = Date.now();
  let previousSize = 0;
  while (Date.now() - started < WINDOW_TIMEOUT_MS) {
    const state = windowState.get(id);
    const ready = segmentFileReady(
      id,
      index,
      Boolean(state?.done && index >= (state?.from || 0) && index < (state?.to || 0)),
      state?.to || index + 1,
      previousSize,
    );
    previousSize = diskSegmentSize(id, index);
    if (ready) {
      remember(`${id}:${index}`, ready);
      return ready;
    }
    const finished = await Promise.race([
      windowJob.then(() => true, () => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 200)),
    ]);
    if (finished) {
      const body = readDiskSegment(id, index);
      if (body && (!session.audio || mpegtsHasAudio(body)) && segmentPtsMatches(body, segmentStart(session, index))) {
        remember(`${id}:${index}`, body);
        return body;
      }
      break;
    }
  }
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) throw new Error('FFMPEG_MISSING');
  const start = segmentStart(session, index);
  const body = await transcodeSegment(ffmpeg, session, start);
  remember(`${id}:${index}`, body);
  writeDiskSegment(id, index, body);
  return body;
}

function loadSegment(session: any, index: number, priority = 0) {
  const start = segmentStart(session, index);
  if (start >= session.duration) return Promise.reject(new Error('SEGMENT'));
  const key = `${session.id}:${index}`;
  const cached = segmentCache.get(key);
  if (cached && segmentPtsMatches(cached, start)) {
    remember(key, cached);
    return Promise.resolve(cached);
  }
  const state = windowState.get(String(session.id));
  const disk =
    state && index >= state.from && index < state.to
      ? segmentFileReady(String(session.id), index, Boolean(state.done), state.to)
      : readDiskSegment(String(session.id), index);
  if (disk && segmentPtsMatches(disk, start)) {
    remember(key, disk);
    return Promise.resolve(disk);
  }
  const pending = segmentJobs.get(key);
  if (pending) return pending;
  const job = waitForWindowSegment(session, index, priority).finally(() => {
    if (segmentJobs.get(key) === job) segmentJobs.delete(key);
  });
  segmentJobs.set(key, job);
  return job;
}

function scheduleEncode(sessionId: string, task: () => Promise<unknown>, priority = 0) {
  let pool = encodePools.get(sessionId);
  if (!pool) {
    pool = { active: 0, queue: [] };
    encodePools.set(sessionId, pool);
  }
  return new Promise((resolve: any, reject: any) => {
    const start = () => {
      pool.active += 1;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          pool.active -= 1;
          while (pool.queue.length) {
            const next = pool.queue[0];
            const nextLimit = next.priority > 0 ? PREFETCH_SLOTS : ENCODE_SLOTS;
            if (pool.active >= nextLimit) break;
            pool.queue.shift();
            next.start();
          }
          if (pool.active === 0 && pool.queue.length === 0) encodePools.delete(sessionId);
        });
    };
    const slotLimit = priority > 0 ? PREFETCH_SLOTS : ENCODE_SLOTS;
    if (pool.active < slotLimit) start();
    else {
      const item = { priority, start };
      const at = pool.queue.findIndex((queued: { priority: number }) => queued.priority > priority);
      if (at < 0) pool.queue.push(item);
      else pool.queue.splice(at, 0, item);
    }
  });
}

function prefetchAhead(session: any, index: number) {
  const count = Math.max(1, Math.ceil(BUFFER_AHEAD_SECONDS / (session.stepMs / 1000)));
  const last = segmentCount(session);
  for (let offset = 1; offset <= count; offset += 1) {
    const next = index + offset;
    if (next >= last) break;
    loadSegment(session, next, 1).catch(() => {});
  }
}

function sendPlaylist(req: CompatRequest, res: CompatResponse, session: any) {
  const raw = Buffer.from(playlistFor(session, req.dmovieMediaToken || ''));
  const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const body = gzip ? zlib.gzipSync(raw) : raw;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store');
  if (gzip) res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Content-Length', String(body.length));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function waitForSegment(job: Promise<unknown>, waitMs: number) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('SEGMENT_WAIT'));
    }, waitMs);
    job.then(
      (body) => {
        clearTimeout(timer);
        resolve(body);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function sendSegment(req: CompatRequest, res: CompatResponse, session: any, index: number) {
  if (!session.stepMs || segmentStart(session, index) >= session.duration) {
    sendJson(res, 404, { error: 'SEGMENT' });
    return;
  }
  let body: Buffer;
  try {
    body = (await waitForSegment(loadSegment(session, index, 0), SEGMENT_WAIT_MS)) as Buffer;
  } catch (err: any) {
    if (err instanceof Error && err.message === 'SEGMENT_WAIT') {
      res.setHeader('Retry-After', '1');
      sendJson(res, 503, { error: 'SEGMENT_WAIT' });
      return;
    }
    try {
      body = (await waitForSegment(loadSegment(session, index, 0), SEGMENT_WAIT_MS)) as Buffer;
    } catch (retryErr: any) {
      if (retryErr instanceof Error && retryErr.message === 'SEGMENT_WAIT') {
        res.setHeader('Retry-After', '1');
        sendJson(res, 503, { error: 'SEGMENT_WAIT' });
        return;
      }
      sendJson(res, 502, {
        error: 'SEGMENT_FAIL',
        detail: retryErr instanceof Error ? retryErr.message : 'segment',
      });
      return;
    }
  }
  prefetchAhead(session, index);
  res.statusCode = 200;
  res.setHeader('X-Seek', segmentStart(session, index).toFixed(3));
  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(body.length));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

async function servePlaylistForTarget(req: CompatRequest, res: CompatResponse, target: string) {
  try {
    const parsed = requestUrl(req);
    const requested = Number(parsed.searchParams.get('audio'));
    if (parsed.searchParams.get('meta') === '1') {
      const session = await ensureSession(target, 0);
      sendJson(res, 200, {
        audioTracks: session.audioTracks || [],
      });
      return;
    }
    const session = await ensureSession(
      target,
      Number.isFinite(requested) ? requested : 0,
    );
    loadSegment(session, 0)
      .then(() => prefetchAhead(session, 0))
      .catch(() => {});
    sendPlaylist(req, res, session);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'CODEC') {
      sendJson(res, 415, {
        error: 'CODEC',
        video: (err as Error & { streams?: { video?: string; audio?: string } }).streams?.video,
        audio: (err as Error & { streams?: { video?: string; audio?: string } }).streams?.audio,
      });
      return;
    }
    sendJson(res, 502, {
      error: 'FFMPEG_FAIL',
      detail: err instanceof Error ? err.message : 'probe',
    });
  }
}

async function handleMediaHls(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  const fileMatch = FILE_PATH.exec(parsed.pathname);
  if (
    !fileMatch &&
    parsed.pathname !== HLS_PATH &&
    parsed.pathname !== HLS_PLAYLIST_PATH
  ) {
    return false;
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'METHOD' });
    return true;
  }

  if (fileMatch) {
    const session = sessions.get(fileMatch[1]) || loadMeta(fileMatch[1]);
    if (!session) {
      sendJson(res, 404, { error: 'SESSION' });
      return true;
    }
    sessions.set(session.id, session);
    await sendSegment(req, res, session, Number(fileMatch[2]));
    return true;
  }

  const target = allowedTarget(parsed.searchParams.get('url') || '');
  if (!target) {
    sendJson(res, 400, { error: 'EMPTY_URL' });
    return true;
  }
  await servePlaylistForTarget(req, res, target);
  return true;
}

export {
  HLS_PATH,
  handleMediaHls,
  servePlaylistForTarget,
};
