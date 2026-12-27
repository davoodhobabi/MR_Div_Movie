import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { openCatalogDb } from '../db/catalogDb.ts';

const IMDB_ID_RE = /^tt\d{5,}$/i;
const IMAGE_HOST =
  /^(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|upload\.wikimedia\.org|[a-z0-9.-]+\.wikimedia\.org|[a-z0-9.-]+\.wikipedia\.org)$/i;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_CONCURRENCY = 4;
const USER_AGENT =
  'Mozilla/5.0 (compatible; MrDivMovie/1.0; +https://github.com/davoodhobabi/MR_Div_Movie)';

const urlCache = new Map(); // id -> string | null
const imageCache = new Map(); // id -> { body, contentType }
const inflightUrl = new Map();
const inflightImage = new Map();
let active = 0;
const waiters: Array<() => void> = [];

function normalizeImdbId(raw: unknown) {
  return String(raw || '')
    .trim()
    .toLowerCase();
}

function suggestionUrl(imdbId: string) {
  const id = normalizeImdbId(imdbId);
  const first = id[0] || 't';
  return `https://v2.sg.media-imdb.com/suggestion/${first}/${id}.json`;
}


function compactPosterUrl(url: string) {
  if (!url || typeof url !== 'string') return null;
  if (!/^https:\/\/m\.media-amazon\.com\//i.test(url)) return url;
  return url.replace(/\._V1_[^./]*\.(jpe?g|png|webp)$/i, '._V1_UX342.$1');
}

async function acquire() {
  if (active >= MAX_CONCURRENCY) {
    await new Promise((resolve: any) => waiters.push(resolve));
  }
  active += 1;
}

function release() {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
}

async function lookupImdbPosterUrl(imdbId: string) {
  const id = normalizeImdbId(imdbId);
  if (!IMDB_ID_RE.test(id)) return null;
  if (urlCache.has(id)) return urlCache.get(id);

  const pending = inflightUrl.get(id);
  if (pending) return pending;

  const job = (async () => {
    await acquire();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(suggestionUrl(id), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      const data = await response.json();
      const rows = Array.isArray(data?.d) ? data.d : [];
      const hit =
        rows.find((row: Record<string, unknown>) => normalizeImdbId(row?.id) === id) || rows[0];
      const imageUrl = hit?.i?.imageUrl;
      if (typeof imageUrl !== 'string' || !imageUrl.startsWith('https://')) {
        urlCache.set(id, null);
        return null;
      }
      const compact = compactPosterUrl(imageUrl) || imageUrl;
      urlCache.set(id, compact);
      return compact;
    } finally {
      clearTimeout(timer);
      release();
      inflightUrl.delete(id);
    }
  })();

  inflightUrl.set(id, job);
  return job;
}

function allowedImageUrl(raw: unknown) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (!IMAGE_HOST.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function catalogDb() {
  try {
    return await openCatalogDb();
  } catch {
    return null;
  }
}

async function storedPosterUrl(imdbId: string) {
  try {
    const db = await catalogDb();
    const row = await db?.get('SELECT poster_url FROM title_meta WHERE imdb_id = ?', imdbId);
    return allowedImageUrl(row?.poster_url || '');
  } catch {
    return null;
  }
}

async function rememberPosterUrl(imdbId: string, imageUrl: string) {
  try {
    const db = await catalogDb();
    await db?.run(
      `INSERT INTO title_meta (imdb_id, poster_url, status)
       VALUES (?, ?, 'poster')
       ON CONFLICT(imdb_id) DO UPDATE SET poster_url = excluded.poster_url`,
      imdbId,
      imageUrl,
    );
  } catch {
    return;
  }
}

async function fetchImageBytes(imageUrl: string) {
  const target = allowedImageUrl(imageUrl);
  if (!target) return null;
  if (imageCache.has(target)) return imageCache.get(target);
  const pending = inflightImage.get(target);
  if (pending) return pending;
  const job = (async () => {
    await acquire();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const image = await fetch(target, {
        method: 'GET',
        headers: {
          Accept: 'image/*',
          'User-Agent': USER_AGENT,
          Referer: 'https://www.imdb.com/',
        },
        signal: controller.signal,
      });
      if (!image.ok) throw new Error(`HTTP_${image.status}`);
      const body = Buffer.from(await image.arrayBuffer());
      const row = {
        body,
        contentType: image.headers.get('content-type') || 'image/jpeg',
      };
      imageCache.set(target, row);
      return row;
    } finally {
      clearTimeout(timer);
      release();
      inflightImage.delete(target);
    }
  })();
  inflightImage.set(target, job);
  return job;
}

async function fetchPosterBytes(imdbId: string) {
  const id = normalizeImdbId(imdbId);
  if (imageCache.has(id)) return imageCache.get(id);

  const pending = inflightImage.get(id);
  if (pending) return pending;

  const job = (async () => {
    const posterUrl = await lookupImdbPosterUrl(id);
    if (!posterUrl) return null;

    await acquire();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const image = await fetch(posterUrl, {
        method: 'GET',
        headers: {
          Accept: 'image/*',
          'User-Agent': USER_AGENT,
          Referer: 'https://www.imdb.com/',
        },
        signal: controller.signal,
      });
      if (!image.ok) throw new Error(`HTTP_${image.status}`);
      const body = Buffer.from(await image.arrayBuffer());
      const row = {
        body,
        contentType: image.headers.get('content-type') || 'image/jpeg',
      };
      imageCache.set(id, row);
      return row;
    } finally {
      clearTimeout(timer);
      release();
      inflightImage.delete(id);
    }
  })();

  inflightImage.set(id, job);
  return job;
}

function applyCors(res: CompatResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
}

function requestUrl(req: CompatRequest) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

async function handlePosterImage(req: CompatRequest, res: CompatResponse, options: Record<string, unknown> = {}) {
  const parsed = requestUrl(req);
  if (!options.force && parsed.pathname !== '/api/poster-image') {
    return false;
  }

  applyCors(res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('METHOD');
    return true;
  }

  const direct = allowedImageUrl(parsed.searchParams.get('url') || '');
  const id = normalizeImdbId(parsed.searchParams.get('id') || '');
  let imageUrl = direct || (IMDB_ID_RE.test(id) ? await storedPosterUrl(id) : null);
  if (!imageUrl && IMDB_ID_RE.test(id)) {
    try {
      imageUrl = allowedImageUrl((await lookupImdbPosterUrl(id)) || '');
    } catch {
      imageUrl = null;
    }
    if (imageUrl) await rememberPosterUrl(id, imageUrl);
  }
  if (!imageUrl) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end('NOT_FOUND');
    return true;
  }

  try {
    const row = await fetchImageBytes(imageUrl);
    if (!row) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.end('NOT_FOUND');
      return true;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', row.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', String(row.body.length));
      res.end();
    } else {
      res.end(row.body);
    }
  } catch (err: any) {
    const aborted =
      err instanceof Error &&
      (err.name === 'AbortError' || /aborted|timeout/i.test(err.message));
    const upstream =
      err instanceof Error && /^HTTP_\d+/.test(err.message);
    res.statusCode = aborted ? 504 : upstream ? 502 : 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(aborted ? 'TIMEOUT' : 'UNKNOWN');
  }

  return true;
}

export {
  IMDB_ID_RE,
  normalizeImdbId,
  lookupImdbPosterUrl,
  compactPosterUrl,
  handlePosterImage,
};
