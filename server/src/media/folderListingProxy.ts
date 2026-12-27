import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { parseAutoIndexHtml, withTrailingSlash } from './episodeListing.ts';
import { openCatalogDb } from '../db/catalogDb.ts';
import { allowedCatalogMediaUrl,
  isLegacyTopHost, } from './catalogMediaHosts.ts';
import { fetchCatalogBytes, fetchCatalogDocument } from './catalogFetch.ts';

const FETCH_TIMEOUT_MS = 120_000;

async function rememberListedEpisodes(folderUrl: string, html: string) {
  try {
    const key = withTrailingSlash(folderUrl);
    const parsed = parseAutoIndexHtml(html, key);
    if (!parsed.episodes.length) return;
    await (await openCatalogDb()).run(`INSERT INTO folder_episodes (folder_url, episodes_json, episode_count, fetched_at, status)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(folder_url) DO UPDATE SET
           episodes_json = excluded.episodes_json,
           episode_count = excluded.episode_count,
           fetched_at = excluded.fetched_at,
           status = excluded.status`, key, JSON.stringify(parsed.episodes), parsed.episodes.length, Date.now(), 'ok');
  } catch {
  }
}
const PATH = '/api/episodes';
const PATH_LEGACY = '/api/folder-listing';
const RESOLVE_PATH = '/api/media-resolve';
const RANGE_PATH = '/api/media-range';
const MAX_RANGE_BYTES = 2_500_000;

function send(res: CompatResponse, status: number, body: unknown, contentType?: string) {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(typeof body === 'string' ? body : String(body ?? ''));
}

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function allowedTarget(raw: unknown) {
  return allowedCatalogMediaUrl(raw);
}

function requestUrl(req: CompatRequest) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

function applyCors(res: CompatResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Accept, Authorization, Content-Type, Range, If-None-Match',
  );
}

async function handleFolderListing(req: CompatRequest, res: CompatResponse, options: Record<string, unknown> = {}) {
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
    const fetched = (await fetchCatalogDocument(target, controller.signal)) as {
      body: Buffer;
      status?: number;
      contentType?: string;
    };
    const html = fetched.body.toString('utf8');
    const fetchedStatus = fetched.status || 0;
    const status =
      fetchedStatus >= 400 ? fetchedStatus : fetchedStatus > 0 ? fetchedStatus : 200;
    send(res, status, html, fetched.contentType || 'text/html; charset=utf-8');
    if (status < 400) await rememberListedEpisodes(target, html);
  } catch (err: any) {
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

async function handleMediaResolve(req: CompatRequest, res: CompatResponse, options: Record<string, unknown> = {}) {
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
    const ranged = (await fetchCatalogBytes(target, 0, 0, controller.signal)) as {
      finalUrl?: string;
      status?: number;
    };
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
  } catch (err: any) {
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

async function handleMediaRange(req: CompatRequest, res: CompatResponse, options: Record<string, unknown> = {}) {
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
    if (!match) {
      send(res, 400, 'RANGE');
      return true;
    }
    const ranged = (await fetchCatalogBytes(
      target,
      Number(match[1]),
      Number(match[2]),
      controller.signal,
    )) as {
      status?: number;
      contentType?: string;
      contentRange?: string;
      body: Buffer;
    };
    res.statusCode = ranged.status === 200 ? 200 : 206;
    res.setHeader('Content-Type', ranged.contentType || 'application/octet-stream');
    if (ranged.contentRange) res.setHeader('Content-Range', ranged.contentRange);
    res.setHeader('Cache-Control', 'no-store');
    res.end(ranged.body);
  } catch (err: any) {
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

export {
  PATH,
  RESOLVE_PATH,
  RANGE_PATH,
  handleFolderListing,
  handleMediaResolve,
  handleMediaRange,
};
