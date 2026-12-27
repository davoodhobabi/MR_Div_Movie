import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { runCaptured, runSync } from '../proc/proc.logical.ts';
import { allowedCatalogMediaUrl } from './catalogMediaHosts.ts';
import { USER_AGENT, refererFor, ffmpegHttpsInput } from './catalogFetch.ts';
import { servePlaylistForTarget } from './mediaHls.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const STREAM_PATH = '/api/media-stream';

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

function allowedTarget(raw: unknown) {
  return allowedCatalogMediaUrl(raw);
}

function vendorFfmpegPath() {
  return path.join(import.meta.dir, '..', '..', 'vendor', 'ffmpeg');
}

function tryRun(candidate: string) {
  try {
    if (candidate.includes(path.sep)) {
      if (!fs.existsSync(candidate)) return false;
      try {
        fs.chmodSync(candidate, 0o755);
      } catch {
      }
    }
    const result = runSync([candidate, '-version'], 8000);
    return result.exitCode === 0;
  } catch {
    return false;
  }
}


function materializeRunnable(candidate: string) {
  if (!candidate.includes(path.sep) || !fs.existsSync(candidate)) return null;
  const dest = path.join(os.tmpdir(), 'dmovie-ffmpeg');
  try {
    fs.copyFileSync(candidate, dest);
    fs.chmodSync(dest, 0o755);
  } catch {
    return null;
  }
  return tryRun(dest) ? dest : null;
}

function findFfmpeg() {
  const files = [];
  if (process.env.FFMPEG_PATH) files.push(process.env.FFMPEG_PATH);
  files.push(vendorFfmpegPath());
  for (const candidate of files) {
    if (tryRun(candidate)) return candidate;
    const copied = materializeRunnable(candidate);
    if (copied) return copied;
  }
  for (const candidate of [
    'ffmpeg',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/opt/homebrew/bin/ffmpeg',
  ]) {
    if (tryRun(candidate)) return candidate;
  }
  return null;
}

let cachedFfmpeg: string | null | undefined = undefined;

function getFfmpegPath() {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg;
  cachedFfmpeg = findFfmpeg();
  if (cachedFfmpeg && cachedFfmpeg.includes(`${path.sep}vendor${path.sep}`)) {
    try {
      fs.chmodSync(cachedFfmpeg, 0o755);
    } catch {
    }
  }
  return cachedFfmpeg;
}

function ffmpegAvailable() {
  return Boolean(getFfmpegPath());
}

function parseStreams(stderr: string) {
  const text = String(stderr || '');
  const lines = text.split('\n');
  const video = [];
  const audioTracks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match =
      /Stream #\d+:(\d+)(?:\[[^\]]+\])?(?:\(([^)]+)\))?: (Video|Audio): (\w+)/i.exec(
        lines[i],
      );
    if (!match) continue;
    const kind = match[3].toLowerCase();
    const codec = match[4].toLowerCase();
    if (kind === 'video') {
      video.push(codec);
      continue;
    }
    let title = '';
    for (let j = i + 1; j < lines.length; j += 1) {
      if (/^\s*Stream #/.test(lines[j]) || /^Output #/.test(lines[j])) break;
      const titleMatch = /^\s*title\s*:\s*(.+)$/i.exec(lines[j]);
      if (titleMatch) title = titleMatch[1].trim();
    }
    audioTracks.push({
      index: audioTracks.length,
      codec,
      language: (match[2] || '').trim(),
      title,
      default: /\(default\)/i.test(lines[i]),
    });
  }
  const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 +
      Number(durationMatch[2]) * 60 +
      Number(durationMatch[3])
    : 0;
  return {
    video: video[0] || null,
    audio: audioTracks[0]?.codec || null,
    audioTracks,
    duration,
  };
}

async function probeStreamsWithFallback(ffmpeg: string, target: string) {
  return probeStreams(ffmpeg, target);
}

async function probeStreams(ffmpeg: string, target: string) {
  const isRemote = /^https?:\/\//i.test(String(target || ''));
  let inputUrl = target;
  let headerBlock = `User-Agent: ${USER_AGENT}\r\nReferer: ${refererFor(target)}\r\n`;
  if (isRemote) {
    try {
      const resolved = await ffmpegHttpsInput(target);
      inputUrl = resolved.url;
      headerBlock = resolved.headers;
    } catch {
      inputUrl = target;
    }
  }
  try {
    const result = await runCaptured(
      [
        ffmpeg,
        '-hide_banner',
        '-nostdin',
        '-probesize',
        '5000000',
        '-analyzeduration',
        '5000000',
        '-user_agent',
        USER_AGENT,
        '-headers',
        headerBlock,
        '-reconnect',
        '1',
        '-reconnect_streamed',
        '1',
        '-reconnect_on_network_error',
        '1',
        '-reconnect_delay_max',
        '2',
        '-i',
        inputUrl,
      ],
      { timeoutMs: 15000, maxStdout: 1024 * 1024 },
    );
    return parseStreams(result.stderr.toString('utf8'));
  } catch {
    return parseStreams('');
  }
}

function remuxArgs(target: string, streams: any) {
  const video = streams.video;
  const audio = streams.audio;
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-user_agent',
    USER_AGENT,
    '-i',
    target,
    '-map',
    '0:v:0',
    '-sn',
    '-dn',
  ];
  if (video === 'hevc' || video === 'h265') {
    args.push('-c:v', 'copy', '-bsf:v', 'hevc_mp4toannexb', '-tag:v', 'hvc1');
  } else if (video === 'h264' || video === 'avc') {
    args.push('-c:v', 'copy', '-bsf:v', 'h264_mp4toannexb', '-tag:v', 'avc1');
  } else {
    return null;
  }
  const copyAudio = ['aac', 'mp3', 'ac3', 'eac3', 'alac'].includes(audio || '');
  if (copyAudio) {
    args.push('-map', '0:a:0', '-c:a', 'copy');
  } else {
    args.push('-an');
  }
  args.push(
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-f',
    'mp4',
    'pipe:1',
  );
  return args;
}

async function handleMediaStream(req: CompatRequest, res: CompatResponse, options: Record<string, unknown> = {}) {
  const parsed = requestUrl(req);
  if (!options.force && parsed.pathname !== STREAM_PATH) return false;

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'METHOD' });
    return true;
  }

  if (parsed.searchParams.get('probe') === '1') {
    sendJson(res, 200, { ffmpeg: ffmpegAvailable() });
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
  STREAM_PATH,
  handleMediaStream,
  ffmpegAvailable,
  getFfmpegPath,
  probeStreams,
  probeStreamsWithFallback,
  allowedTarget,
  USER_AGENT,
};
