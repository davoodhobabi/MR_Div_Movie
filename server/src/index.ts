import { loadEnv } from './env.logical.ts';
import { applyCorsHeaders, runCompat, textResponse } from './http/http.logical.ts';
import { mysqlPing } from './db/mysql.logical.ts';
import { prepareV2 } from './auth/v2Api.ts';
import { handleCatalog } from './catalog/catalogApi.ts';
import { startCatalogSchedule } from './jobs/catalogSchedule.ts';
import { extractMkvTextSubtitles, setMkvRangeFetcher } from './media/mkvSubtitles.ts';
import { fetchCatalogRange } from './media/catalogFetch.ts';
import { allowedCatalogMediaUrl } from './media/catalogMediaHosts.ts';
import { handlePosterImage } from './media/imdbPoster.ts';
import { handleTmdbImage } from './media/tmdbImage.ts';
import { handleProfileImage } from './media/profileImage.ts';
import { handleFolderListing, handleMediaRange, handleMediaResolve } from './media/folderListingProxy.ts';
import { handleMediaCredits } from './media/mediaCredits.ts';
import { ffmpegAvailable, getFfmpegPath, handleMediaStream } from './media/mediaStream.ts';
import { handleMediaHls } from './media/mediaHls.ts';
import type { CompatRequest, CompatResponse } from './http/http.type.ts';

loadEnv();
setMkvRangeFetcher(fetchCatalogRange);

const PORT = Number(process.env.PORT || 3000);

function log(...args: unknown[]) {
  console.log(`[dmovie-api ${new Date().toISOString()}]`, ...args);
}

function requestUrl(req: CompatRequest) {
  const host = String(req.headers.host || `localhost:${PORT}`);
  return new URL(req.url || '/', `http://${host}`);
}

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function handleHealth(req: CompatRequest, res: CompatResponse, parsed: URL) {
  if (parsed.pathname !== '/health') return false;
  const mysql = await mysqlPing();
  const healthy = !!(mysql && mysql.ok);
  sendJson(res, healthy ? 200 : 503, {
    ok: healthy,
    service: 'dmovie-api',
    ffmpeg: ffmpegAvailable(),
    ffmpegPath: getFfmpegPath() || null,
    mysql,
  });
  return true;
}

async function handleSubtitles(req: CompatRequest, res: CompatResponse, parsed: URL) {
  if (parsed.pathname !== '/api/subtitles') return false;
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'METHOD' });
    return true;
  }
  const target = parsed.searchParams.get('url') || '';
  if (!allowedCatalogMediaUrl(target)) {
    log('extract reject', target.slice(0, 120));
    sendJson(res, 400, { error: 'BAD_URL' });
    return true;
  }
  log('extract start', target);
  const started = Date.now();
  try {
    const tracks = await extractMkvTextSubtitles(target);
    const cues = tracks.reduce(
      (n: number, t: { vtt?: string }) => n + (String(t.vtt || '').match(/-->/g) || []).length,
      0,
    );
    log('extract ok', `tracks=${tracks.length}`, `cues=${cues}`, `ms=${Date.now() - started}`);
    sendJson(res, 200, { tracks });
  } catch (err) {
    log('extract fail', err instanceof Error ? err.message : String(err));
    sendJson(res, 502, {
      error: 'EXTRACT_FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
  return true;
}

async function dispatch(req: CompatRequest, res: CompatResponse) {
  let parsed = requestUrl(req);
  const isApi = parsed.pathname === '/health' || parsed.pathname.startsWith('/api/');
  if (parsed.pathname.startsWith('/api/v2/')) {
    const gate = await prepareV2(req, res);
    if (gate.done) return true;
    parsed = requestUrl(req);
  }
  if (isApi && req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (isApi) log(req.method, parsed.pathname);
  if (await handleHealth(req, res, parsed)) return true;
  if (await handleCatalog(req, res, parsed)) return true;
  if (await handleSubtitles(req, res, parsed)) return true;
  if (await handlePosterImage(req, res)) return true;
  if (await handleTmdbImage(req, res)) return true;
  if (await handleProfileImage(req, res)) return true;
  if (await handleFolderListing(req, res)) return true;
  if (await handleMediaResolve(req, res)) return true;
  if (await handleMediaRange(req, res)) return true;
  if (await handleMediaCredits(req, res)) return true;
  if (await handleMediaStream(req, res)) return true;
  if (await handleMediaHls(req, res)) return true;
  return false;
}

Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  idleTimeout: 255,
  async fetch(request, server) {
    const url = new URL(request.url);
    const isApi = url.pathname === '/health' || url.pathname.startsWith('/api/');
    const remoteAddress = server.requestIP(request)?.address || '0';
    try {
      const response = await runCompat(request, remoteAddress, dispatch);
      if (!response) {
        const missing = textResponse(404, 'NOT_FOUND');
        if (isApi) applyCorsHeaders(missing.headers);
        return missing;
      }
      if (isApi) applyCorsHeaders(response.headers);
      return response;
    } catch (err) {
      log('handler error', err instanceof Error ? err.message : String(err));
      const failed = textResponse(502, 'UNKNOWN');
      if (isApi) applyCorsHeaders(failed.headers);
      return failed;
    }
  },
});

log(`listening http://0.0.0.0:${PORT}`);
startCatalogSchedule();
