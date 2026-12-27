import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { openCatalogDb } from '../db/catalogDb.ts';

const FETCH_TIMEOUT_MS = 18_000;
const IMAGE_HOST =
  /^(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|upload\.wikimedia\.org|[a-z0-9.-]+\.wikimedia\.org|[a-z0-9.-]+\.wikipedia\.org)$/i;
const USER_AGENT = 'DMovieCatalog/1.0 (+https://movie.mr-div.ir)';

const thumbCache = new Map();
const bytesCache = new Map();
const inflight = new Map();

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

async function fetchJson(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function wikiThumbForName(name: string) {
  const key = String(name || '').trim().slice(0, 200);
  if (!key) return null;
  if (thumbCache.has(key)) return thumbCache.get(key);

  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    for (const lang of ['fa', 'en']) {
      const search = await fetchJson(
        `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(key)}&limit=1&namespace=0&format=json`,
      );
      const title = Array.isArray(search?.[1]) ? search[1][0] : null;
      if (!title) continue;
      const summary = await fetchJson(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      );
      const thumb = summary?.thumbnail?.source;
      if (typeof thumb === 'string' && /^https:\/\//i.test(thumb)) {
        thumbCache.set(key, thumb);
        return thumb;
      }
    }
    thumbCache.set(key, null);
    return null;
  })();

  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}

async function fetchThumbBytes(thumbUrl: string) {
  if (bytesCache.has(thumbUrl)) return bytesCache.get(thumbUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(thumbUrl, {
      headers: { Accept: 'image/*', 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const body = Buffer.from(await response.arrayBuffer());
    const row = {
      body,
      contentType: response.headers.get('content-type') || 'image/jpeg',
    };
    bytesCache.set(thumbUrl, row);
    return row;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

async function storedPhotoUrl(name: string) {
  try {
    const db = await catalogDb();
    const row = await db?.get('SELECT photo_url FROM people WHERE name = ?', name);
    return allowedImageUrl(row?.photo_url || '');
  } catch {
    return null;
  }
}

async function rememberPhotoUrl(name: string, imageUrl: string) {
  try {
    const db = await catalogDb();
    await db?.run(
      `UPDATE people
       SET photo_url = ?
       WHERE name = ? AND (photo_url IS NULL OR photo_url = '')`,
      imageUrl,
      name,
    );
  } catch {
    return;
  }
}

async function handleProfileImage(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  if (parsed.pathname !== '/api/profile-image') return false;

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
  const name = String(parsed.searchParams.get('name') || '').trim().slice(0, 200);
  let thumbUrl = direct || (name ? await storedPhotoUrl(name) : null);
  if (!thumbUrl && name) {
    thumbUrl = allowedImageUrl((await wikiThumbForName(name)) || '');
    if (thumbUrl) await rememberPhotoUrl(name, thumbUrl);
  }
  if (!thumbUrl) {
    res.statusCode = 404;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end('NOT_FOUND');
    return true;
  }

  try {
    const row = await fetchThumbBytes(thumbUrl);
    if (!row?.body?.length) {
      res.statusCode = 502;
      res.setHeader('Cache-Control', 'no-store');
      res.end('UPSTREAM');
      return true;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', row.contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.setHeader('Content-Length', String(row.body.length));
    if (req.method === 'HEAD') res.end();
    else res.end(row.body);
  } catch {
    if (!res.headersSent) {
      res.statusCode = 504;
      res.setHeader('Cache-Control', 'no-store');
      res.end('TIMEOUT');
    }
  }
  return true;
}

export {
  wikiThumbForName,
  handleProfileImage,
};
