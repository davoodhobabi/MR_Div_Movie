import { loadEnv } from './env.logical.ts';
import { applyCorsHeaders, runCompat, textResponse } from './http/http.logical.ts';
import { fileResponse, resolveDownload, resolveStatic } from './http/static.logical.ts';
import { mysqlPing } from './db/mysql.logical.ts';
import { prepareV2 } from './auth/v2Api.ts';
import { handleCatalog } from './catalog/catalogApi.ts';
import { startCatalogSchedule } from './jobs/catalogSchedule.ts';
import { startRequestedCatalogUpdate, stopRequestedCatalogUpdate } from './jobs/catalogFlags.logical.ts';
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
import { handleSupport } from './support/supportApi.ts';
import { handleAdmin } from './admin/adminApi.ts';
import { handlePush } from './push/pushApi.ts';
import { startCheckSchedule } from './jobs/checkSchedule.ts';
import type { CompatRequest, CompatResponse } from './http/http.type.ts';

loadEnv();
setMkvRangeFetcher(fetchCatalogRange);

const PORT = Number(process.env.PORT || 3000);
const UNIX_SOCKET = String(process.env.DMOVIE_LISTEN_UNIX || '').trim();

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
  if (await handleAdmin(req, res)) return true;
  if (await handleSupport(req, res)) return true;
  if (await handlePush(req, res)) return true;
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

function serveApp(request: Request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse(405, 'METHOD');
  }
  const download = resolveDownload(url.pathname);
  if (download) return fileResponse(download, request.method);
  if (url.pathname.startsWith('/downloads/')) {
    return textResponse(404, 'NOT_FOUND');
  }
  const file = resolveStatic(url.pathname);
  if (!file) return textResponse(400, 'BAD_PATH');
  return fileResponse(file, request.method);
}

const serveOptions = {
  idleTimeout: 255,
  async fetch(request: Request, server: { requestIP: (req: Request) => { address: string } | null }) {
    const url = new URL(request.url);
    const isApi = url.pathname === '/health' || url.pathname.startsWith('/api/');
    const remoteAddress = server.requestIP(request)?.address || '0';
    try {
      const response = await runCompat(request, remoteAddress, dispatch);
      if (!response) {
        if (isApi) {
          const missing = textResponse(404, 'NOT_FOUND');
          applyCorsHeaders(missing.headers);
          return missing;
        }
        return serveApp(request);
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
};

if (UNIX_SOCKET) {
  Bun.serve({
    ...serveOptions,
    unix: UNIX_SOCKET,
  });
  log(`listening unix:${UNIX_SOCKET}`);
} else {
  Bun.serve({
    ...serveOptions,
    port: PORT,
    hostname: '0.0.0.0',
  });
  log(`listening http://0.0.0.0:${PORT}`);
}

stopRequestedCatalogUpdate();
startRequestedCatalogUpdate();
startCatalogSchedule();
startCheckSchedule();
