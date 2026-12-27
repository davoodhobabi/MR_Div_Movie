/**
 * Same-origin proxy for catalog hosts that omit CORS.
 * Native fetch is unchanged; browsers go through /api/folder-listing and
 * /api/media-resolve (local sidecar on 8787 during `expo start`).
 */
const http = require('http');
const { handlePosterImage } = require('./imdbPoster.cjs');
const { handleTmdbImage } = require('./tmdbImage.cjs');
const { handleProfileImage } = require('./profileImage.cjs');
const { handleMediaStream } = require('./mediaStream.cjs');
const { handleMediaHls } = require('./mediaHls.cjs');
const { handleMediaCredits } = require(
  require('fs').existsSync(require('path').join(__dirname, 'mediaCredits.cjs'))
    ? './mediaCredits.cjs'
    : '../../host/mediaCredits.cjs',
);

const {
  allowedCatalogMediaUrl,
  isLegacyTopHost,
} = require('./catalogMediaHosts.cjs');
const FETCH_TIMEOUT_MS = 120_000;
const { fetchCatalogBytes, fetchCatalogDocument, USER_AGENT } = require('./catalogFetch.cjs');
const fs = require('fs');
const nodePath = require('path');

function rememberListedEpisodes(folderUrl, html) {
  try {
    const listingFile = fs.existsSync(nodePath.join(__dirname, 'episodeListing.cjs'))
      ? './episodeListing.cjs'
      : fs.existsSync(nodePath.join(__dirname, '../../host/episodeListing.cjs'))
        ? '../../host/episodeListing.cjs'
        : null;
    const dbFile = fs.existsSync(nodePath.join(__dirname, 'catalogDb.cjs'))
      ? './catalogDb.cjs'
      : fs.existsSync(nodePath.join(__dirname, '../../host/catalogDb.cjs'))
        ? '../../host/catalogDb.cjs'
        : null;
    if (!listingFile || !dbFile) return;
    const { parseAutoIndexHtml, withTrailingSlash } = require(listingFile);
    const { openCatalogDb } = require(dbFile);
    const key = withTrailingSlash(folderUrl);
    const parsed = parseAutoIndexHtml(html, key);
    if (!parsed.episodes.length) return;
    openCatalogDb()
      .prepare(
        `INSERT INTO folder_episodes (folder_url, episodes_json, episode_count, fetched_at, status)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(folder_url) DO UPDATE SET
           episodes_json = excluded.episodes_json,
           episode_count = excluded.episode_count,
           fetched_at = excluded.fetched_at,
           status = excluded.status`,
      )
      .run(key, JSON.stringify(parsed.episodes), parsed.episodes.length, Date.now(), 'ok');
  } catch {
    // Listing still returns HTML if the cache write fails.
  }
}
const PATH = '/api/episodes';
const PATH_LEGACY = '/api/folder-listing';
const RESOLVE_PATH = '/api/media-resolve';
const RANGE_PATH = '/api/media-range';
const DEV_PROXY_PORT = 8787;
const MAX_RANGE_BYTES = 2_500_000;

function send(res, status, body, contentType) {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(typeof body === 'string' ? body : String(body ?? ''));
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function allowedTarget(raw) {
  return allowedCatalogMediaUrl(raw);
}

function requestUrl(req) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Accept, Authorization, Content-Type, Range, If-None-Match',
  );
}

function loadPrepareV2() {
  const fs = require('fs');
  const path = require('path');
  const candidates = [
    path.join(__dirname, 'v2Api.cjs'),
    path.join(__dirname, '..', '..', 'host', 'v2Api.cjs'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return require(file).prepareV2;
  }
  return null;
}

async function handleFolderListing(req, res, options = {}) {
  const parsed = requestUrl(req);
  if (
    !options.force &&
    parsed.pathname !== PATH &&
    parsed.pathname !== PATH_LEGACY
  ) {
    return false;
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'METHOD');
    return true;
  }

  const target = allowedTarget(parsed.searchParams.get('url') || '');
  if (!target) {
    send(res, 400, 'EMPTY_URL');
    return true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const fetched = await fetchCatalogDocument(target, controller.signal);
    const html = fetched.body.toString('utf8');
    const status =
      fetched.status >= 400 ? fetched.status : fetched.status > 0 ? fetched.status : 200;
    send(res, status, html, fetched.contentType || 'text/html; charset=utf-8');
    if (status < 400) rememberListedEpisodes(target, html);
  } catch (err) {
    const aborted =
      err instanceof Error &&
      (err.name === 'AbortError' || /aborted|timeout/i.test(err.message));
    const detail = err instanceof Error ? err.message : String(err);
    sendJson(res, aborted ? 504 : 502, {
      error: aborted ? 'TIMEOUT' : 'RANGE_FAIL',
      detail: detail.slice(0, 200),
    });
  } finally {
    clearTimeout(timer);
  }

  return true;
}

async function handleMediaResolve(req, res, options = {}) {
  const parsed = requestUrl(req);
  if (!options.force && parsed.pathname !== RESOLVE_PATH) return false;

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'METHOD');
    return true;
  }

  const target = allowedTarget(parsed.searchParams.get('url') || '');
  if (!target) {
    sendJson(res, 400, { error: 'EMPTY_URL' });
    return true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const ranged = await fetchCatalogBytes(target, 0, 0, controller.signal);
    const finalUrl = ranged.finalUrl || target;
    if (!/^https:\/\//i.test(finalUrl)) {
      sendJson(res, 502, { error: 'UNKNOWN' });
      return true;
    }
    if (ranged.status !== 206 && ranged.status !== 200) {
      sendJson(res, ranged.status === 503 ? 503 : 502, {
        error: ranged.status === 503 ? 'IRAN_IP_REQUIRED' : `HTTP_${ranged.status}`,
      });
      return true;
    }
    let hostname = '';
    try {
      hostname = new URL(finalUrl).hostname;
    } catch {
      sendJson(res, 502, { error: 'UNKNOWN' });
      return true;
    }
    if (isLegacyTopHost(hostname)) {
      sendJson(res, 502, { error: 'NO_REDIRECT' });
      return true;
    }
    sendJson(res, 200, { url: finalUrl });
  } catch (err) {
    const aborted =
      err instanceof Error &&
      (err.name === 'AbortError' || /aborted|timeout/i.test(err.message));
    sendJson(res, aborted ? 504 : 502, {
      error: aborted ? 'TIMEOUT' : 'UNKNOWN',
    });
  } finally {
    clearTimeout(timer);
  }

  return true;
}

async function handleMediaRange(req, res, options = {}) {
  const parsed = requestUrl(req);
  if (!options.force && parsed.pathname !== RANGE_PATH) return false;

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'METHOD');
    return true;
  }

  const target = allowedTarget(parsed.searchParams.get('url') || '');
  if (!target) {
    send(res, 400, 'EMPTY_URL');
    return true;
  }

  const range = String(req.headers.range || '');
  if (!/^bytes=\d+-\d+$/i.test(range)) {
    send(res, 400, 'RANGE');
    return true;
  }
  const [start, end] = range.replace(/^bytes=/i, '').split('-').map(Number);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    send(res, 400, 'RANGE');
    return true;
  }
  if (end - start + 1 > MAX_RANGE_BYTES) {
    send(res, 400, 'RANGE_TOO_LARGE');
    return true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const match = /^bytes=(\d+)-(\d+)$/i.exec(range);
    const ranged = await fetchCatalogBytes(
      target,
      Number(match[1]),
      Number(match[2]),
      controller.signal,
    );
    res.statusCode = ranged.status === 200 ? 200 : 206;
    res.setHeader('Content-Type', ranged.contentType || 'application/octet-stream');
    if (ranged.contentRange) res.setHeader('Content-Range', ranged.contentRange);
    res.setHeader('Cache-Control', 'no-store');
    res.end(ranged.body);
  } catch (err) {
    const aborted =
      err instanceof Error &&
      (err.name === 'AbortError' || /aborted|timeout/i.test(err.message));
    const detail = err instanceof Error ? err.message : String(err);
    sendJson(res, aborted ? 504 : 502, {
      error: aborted ? 'TIMEOUT' : 'RANGE_FAIL',
      detail: detail.slice(0, 200),
    });
  } finally {
    clearTimeout(timer);
  }

  return true;
}

function startLocalFolderProxy(port = DEV_PROXY_PORT) {
  if (global.__dmovieFolderProxyStarted) return port;
  const prepareV2 = loadPrepareV2();
  const server = http.createServer((req, res) => {
    applyCors(res);
    void (async () => {
      if (prepareV2 && String(req.url || '').startsWith('/api/v2/')) {
        const gate = await prepareV2(req, res);
        if (gate.done) return true;
      }
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return true;
      }
      return false;
    })()
      .then((done) => (done ? true : handlePosterImage(req, res)))
      .then((handled) => (handled ? true : handleTmdbImage(req, res)))
      .then((handled) => (handled ? true : handleProfileImage(req, res)))
      .then((handled) => (handled ? true : handleFolderListing(req, res)))
      .then((handled) => (handled ? true : handleMediaResolve(req, res)))
      .then((handled) => (handled ? true : handleMediaRange(req, res)))
      .then((handled) => (handled ? true : handleMediaCredits(req, res)))
      .then((handled) => (handled ? true : handleMediaStream(req, res)))
      .then((handled) => (handled ? true : handleMediaHls(req, res)))
      .then((handled) => {
        if (handled) return;
        res.statusCode = 404;
        res.end('NOT_FOUND');
      })
      .catch(() => {
        if (!res.headersSent) {
          res.statusCode = 502;
          res.end('UNKNOWN');
        }
      });
  });
  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      global.__dmovieFolderProxyStarted = true;
      console.log(`[folder-listing] proxy already listening on ${port}`);
      return;
    }
    console.warn('[folder-listing] proxy failed to start', err);
  });
  server.listen(port, '0.0.0.0', () => {
    global.__dmovieFolderProxyStarted = true;
    console.log(`[folder-listing] proxy http://localhost:${port}${PATH}`);
  });
  return port;
}

module.exports = {
  PATH,
  RESOLVE_PATH,
  RANGE_PATH,
  DEV_PROXY_PORT,
  handleFolderListing,
  handleMediaResolve,
  handleMediaRange,
  handleMediaStream,
  handlePosterImage,
  startLocalFolderProxy,
};
