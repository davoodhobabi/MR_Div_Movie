import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { runCaptured } from '../proc/proc.logical.ts';
import { allowedTarget, getFfmpegPath, USER_AGENT } from './mediaStream.ts';

const CREDITS_PATH = '/api/media-credits';
const CREDIT_TITLE = /credit|تیتراژ|ending credits|end credits|closing/i;
const PERSIAN_LANG = /^(per|fa|fas|pes|persian|farsi)$/i;
const MIN_GAP_SECONDS = 12;

const cache = new Map();

function requestUrl(req: CompatRequest) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function parseClock(raw: unknown) {
  const match = String(raw).trim().match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const value = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(value) ? value : null;
}

function parseChapters(stdout: string) {
  const chapters = [];
  for (const block of String(stdout).split(/\n(?=\[CHAPTER\])/)) {
    if (!block.includes('[CHAPTER]')) continue;
    const start = block.match(/^START=(\d+)/m);
    const base = block.match(/^TIMEBASE=(\d+)\/(\d+)/m);
    const title = block.match(/^title=(.*)$/m);
    if (!start || !base) continue;
    const den = Number(base[2]);
    if (!den) continue;
    const seconds = (Number(start[1]) * Number(base[1])) / den;
    if (!Number.isFinite(seconds)) continue;
    chapters.push({ seconds, title: title ? title[1].trim() : '' });
  }
  return chapters;
}

function parseSubtitleEnds(stderr: string) {
  const lines = String(stderr).split('\n');
  const subs = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = /Stream #\d+:\d+(?:\[[^\]]+\])?(?:\(([^)]+)\))?: Subtitle:/i.exec(lines[i]);
    if (!match) continue;
    let duration = null;
    for (let j = i + 1; j < Math.min(lines.length, i + 14); j += 1) {
      if (/^\s*Stream #/.test(lines[j])) break;
      const stamp = /DURATION\s*:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(lines[j]);
      if (!stamp) continue;
      duration = parseClock(stamp[1]);
      break;
    }
    if (duration != null) subs.push({ lang: (match[1] || '').trim(), duration });
  }
  return subs;
}

function creditsFromProbe(stderr: string, stdout: string) {
  const named = parseChapters(stdout).find((chapter: any) => CREDIT_TITLE.test(chapter.title));
  if (named && named.seconds > 20) {
    return { creditsAt: named.seconds, source: 'chapter' };
  }
  const videoEnd = parseClock(
    (String(stderr).match(/Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/) || [])[1] || '',
  );
  const subs = parseSubtitleEnds(stderr);
  const chosen = subs.find((track: any) => PERSIAN_LANG.test(track.lang)) || subs[0];
  if (!chosen || videoEnd == null) return { creditsAt: null, source: null };
  if (videoEnd - chosen.duration < MIN_GAP_SECONDS) return { creditsAt: null, source: null };
  return { creditsAt: chosen.duration, source: 'subtitle' };
}

function probeCredits(url: string) {
  const hit = cache.get(url);
  if (hit) return hit;
  const pending = (async () => {
    const ffmpeg = getFfmpegPath();
    if (!ffmpeg) return { creditsAt: null, source: null };
    try {
      const result = await runCaptured(
        [ffmpeg, '-hide_banner', '-user_agent', USER_AGENT, '-i', url, '-f', 'ffmetadata', '-'],
        { timeoutMs: 20_000, maxStdout: 8 * 1024 * 1024 },
      );
      return creditsFromProbe(result.stderr.toString('utf8'), result.stdout.toString('utf8'));
    } catch {
      return { creditsAt: null, source: null };
    }
  })();
  cache.set(url, pending);
  return pending;
}

async function handleMediaCredits(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  if (parsed.pathname !== CREDITS_PATH) return false;
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  const target = allowedTarget(parsed.searchParams.get('url') || '');
  if (!target) {
    sendJson(res, 400, { error: 'BAD_URL' });
    return true;
  }
  const body = await probeCredits(target);
  sendJson(res, 200, body);
  return true;
}

export {
  CREDITS_PATH,
  handleMediaCredits,
  creditsFromProbe,
};
