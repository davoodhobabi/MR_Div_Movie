/**
 * GET /api/tmdb-image?size=w342&path=/file.jpg
 * Streams a TMDB image so clients never talk to image.tmdb.org directly.
 */

const { fetchPosterBytes, normalizeImdbId, IMDB_ID_RE } = require('./imdbPoster.cjs');

const SIZES = new Set(['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original']);
const PATH_RE = /^\/[A-Za-z0-9._~-]+$/;
const FETCH_TIMEOUT_MS = 12_000;

function sendImageBytes(req, res, body, contentType, cacheSeconds) {
  res.statusCode = 200;
  res.setHeader('Content-Type', contentType || 'image/jpeg');
  res.setHeader('Cache-Control', `public, max-age=${cacheSeconds}`);
  res.setHeader('Content-Length', String(body.length));
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

async function tryImdbPosterFallback(req, res, imdbRaw) {
  const id = normalizeImdbId(imdbRaw || '');
  if (!IMDB_ID_RE.test(id)) return false;
  try {
    const row = await fetchPosterBytes(id);
    if (!row?.body?.length) return false;
    sendImageBytes(req, res, row.body, row.contentType, 86400);
    return true;
  } catch {
    return false;
  }
}

function requestUrl(req) {
  const raw = req.url || '/';
  if (/^https?:\/\//i.test(raw)) return new URL(raw);
  const host = req.headers.host || 'localhost';
  return new URL(raw, `http://${host}`);
}

async function handleTmdbImage(req, res) {
  const parsed = requestUrl(req);
  if (parsed.pathname !== '/api/tmdb-image') return false;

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

  const size = parsed.searchParams.get('size') || '';
  let filePath = parsed.searchParams.get('path') || '';
  try {
    filePath = decodeURIComponent(filePath);
  } catch {
    filePath = '';
  }
  if (!SIZES.has(size) || !PATH_RE.test(filePath)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('BAD_PATH');
    return true;
  }

  const imdbFallback = parsed.searchParams.get('imdb') || '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const image = await fetch(`https://image.tmdb.org/t/p/${size}${filePath}`, {
      headers: {
        Accept: 'image/*',
        'User-Agent': 'DMovieCatalog/1.0 (+https://movie.mr-div.ir)',
      },
      signal: controller.signal,
    });
    if (!image.ok) {
      if (await tryImdbPosterFallback(req, res, imdbFallback)) return true;
      res.statusCode = image.status === 404 ? 404 : 502;
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.end(image.status === 404 ? 'NOT_FOUND' : 'UPSTREAM');
      return true;
    }
    const body = Buffer.from(await image.arrayBuffer());
    sendImageBytes(req, res, body, image.headers.get('content-type'), 604800);
  } catch {
    if (!res.headersSent && (await tryImdbPosterFallback(req, res, imdbFallback))) {
      // TMDB blocked from Iran; IMDb poster when ?imdb=tt… is present.
    } else if (!res.headersSent) {
      res.statusCode = 504;
      res.setHeader('Cache-Control', 'no-store');
      res.end('TIMEOUT');
    }
  } finally {
    clearTimeout(timer);
  }
  return true;
}

module.exports = {
  handleTmdbImage,
};
