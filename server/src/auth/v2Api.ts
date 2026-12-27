import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { openMysql } from '../db/mysql.logical.ts';
import { issueTokens, signMedia, verify } from './authTokens.ts';
import * as authDb from './authDb.ts';

const MEDIA_PREFIXES = [
  '/api/v2/poster-image',
  '/api/v2/tmdb-image',
  '/api/v2/profile-image',
  '/api/v2/episodes',
  '/api/v2/folder-listing',
  '/api/v2/media-resolve',
  '/api/v2/media-range',
  '/api/v2/media-credits',
  '/api/v2/media-stream',
  '/api/v2/media-hls',
  '/api/v2/media-hls.m3u8',
  '/api/v2/subtitles',
];

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function clientIp(req: CompatRequest) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || '0').slice(0, 64);
}

function bearer(req: CompatRequest) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)/i.exec(String(header));
  return match ? match[1] : '';
}

function englishDigits(value: unknown) {
  return String(value || '')
    .replace(/[۰-۹]/g, (digit: any) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit: any) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function pairCode(value: unknown) {
  if (typeof value !== 'string') return '';
  const code = englishDigits(value).replace(/\D/g, '');
  return /^\d{6}$/.test(code) ? code : '';
}

function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return '';
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return '';
  return email;
}

function passwordOk(value: unknown) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function readBody(req: CompatRequest): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8192) {
        reject(new Error('BODY'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new Error('JSON'));
      }
    });
    req.on('error', reject);
  });
}

function tokenPayload(userId: string, refreshToken: string) {
  return issueTokens(userId, refreshToken);
}

function isMedia(pathname: string) {
  return MEDIA_PREFIXES.some(
    (prefix: any) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function rewrite(req: CompatRequest) {
  req.url = String(req.url || '/').replace(/^\/api\/v2\//, '/api/');
}

function premature(position: any, duration: any) {
  if (!Number.isFinite(position) || position < 20) return true;
  if (Number.isFinite(duration) && duration > 30) {
    return position / duration < 0.02 && position < 45;
  }
  return false;
}

function unfinished(position: any, duration: any) {
  if (premature(position, duration)) return false;
  if (Number.isFinite(duration) && duration > 30 && position / duration >= 0.92) return false;
  return true;
}

function progressEntry(body: unknown) {
  if (!body || typeof body !== 'object') return null;
  const fields = body as Record<string, unknown>;
  const imdbId = typeof fields.imdbId === 'string' ? fields.imdbId.trim() : '';
  const uri = typeof fields.uri === 'string' ? fields.uri.trim() : '';
  if (!/^tt\d{5,}$/i.test(imdbId) || !uri || uri.length > 2000) return null;
  const position = Number(fields.position);
  const duration = Number(fields.duration);
  if (!Number.isFinite(position) || !Number.isFinite(duration)) return null;
  const edition =
    fields.edition === 'Dubbed' || fields.edition === 'NoSub' ? fields.edition : 'SoftSub';
  const episodeIndex = Number(fields.episodeIndex);
  const episodeCount = Number(fields.episodeCount);
  return {
    imdbId,
    uri,
    key: typeof fields.key === 'string' && fields.key.trim() ? fields.key.slice(0, 500) : uri,
    sourceTitle: typeof fields.sourceTitle === 'string' ? fields.sourceTitle.slice(0, 300) : '',
    edition,
    referer:
      typeof fields.referer === 'string' && fields.referer.trim()
        ? fields.referer.slice(0, 2000)
        : null,
    position,
    duration,
    episodeIndex: Number.isInteger(episodeIndex) && episodeIndex > 0 ? episodeIndex : null,
    episodeCount: Number.isInteger(episodeCount) && episodeCount > 0 ? episodeCount : null,
    updatedAt: Date.now(),
  };
}

function progressJson(row: Record<string, unknown>) {
  return {
    imdbId: row.imdb_id,
    uri: row.uri,
    key: row.source_key,
    sourceTitle: row.source_title,
    edition: row.edition,
    referer: row.referer || undefined,
    position: row.position,
    duration: row.duration,
    updatedAt: row.updated_at,
    episodeIndex: row.episode_index || undefined,
    episodeCount: row.episode_count || undefined,
  };
}

async function handleProgress(req: CompatRequest, res: CompatResponse, parsed: URL, userId: string) {
  if (req.method === 'GET' && parsed.pathname === '/api/v2/progress') {
    sendJson(res, 200, (await authDb.listProgress(userId)).map(progressJson));
    return;
  }
  if (req.method === 'PUT' && parsed.pathname === '/api/v2/progress') {
    const entry = progressEntry(await readBody(req));
    if (!entry) {
      sendJson(res, 400, { error: 'invalid' });
      return;
    }
    if (!unfinished(entry.position, entry.duration)) {
      const moreEpisodes =
        entry.episodeIndex && entry.episodeCount && entry.episodeIndex < entry.episodeCount;
      if (premature(entry.position, entry.duration) || moreEpisodes) {
        sendJson(res, 200, { ok: true });
        return;
      }
      await authDb.deleteProgress(userId, entry.imdbId);
      sendJson(res, 200, { ok: true });
      return;
    }
    await authDb.saveProgress(userId, entry);
    sendJson(res, 200, { ok: true });
    return;
  }
  const match = /^\/api\/v2\/progress\/(tt\d{5,})$/i.exec(parsed.pathname);
  if (req.method === 'DELETE' && match) {
    await authDb.deleteProgress(userId, match[1]);
    sendJson(res, 200, { ok: true });
    return;
  }
  sendJson(res, 404, { error: 'not_found' });
}

function favoriteId(value: unknown) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return /^tt\d{5,}$/i.test(id) && id.length <= 20 ? id : '';
}

async function handleFavorites(req: CompatRequest, res: CompatResponse, parsed: URL, userId: string) {
  if (req.method === 'GET' && parsed.pathname === '/api/v2/favorites') {
    sendJson(
      res,
      200,
      (await authDb.listFavorites(userId)).map((row: Record<string, unknown>) => ({
        imdbId: row.imdb_id,
        createdAt: row.created_at,
      })),
    );
    return;
  }
  if (req.method === 'PUT' && parsed.pathname === '/api/v2/favorites') {
    const body = await readBody(req);
    const imdbId = favoriteId(body && typeof body === 'object' ? (body as Record<string, unknown>).imdbId : '');
    if (!imdbId) {
      sendJson(res, 400, { error: 'invalid' });
      return;
    }
    if (!await authDb.saveFavorite(userId, imdbId)) {
      sendJson(res, 400, { error: 'limit' });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }
  const match = /^\/api\/v2\/favorites\/(tt\d{5,})$/i.exec(parsed.pathname);
  if (req.method === 'DELETE' && match) {
    await authDb.deleteFavorite(userId, match[1]);
    sendJson(res, 200, { ok: true });
    return;
  }
  sendJson(res, 404, { error: 'not_found' });
}

function englishAge(value: unknown) {
  const digits = englishDigits(value).replace(/\D/g, '');
  if (!digits) return null;
  const age = Number(digits);
  if (!Number.isInteger(age) || age < 1 || age > 120) return null;
  return age;
}

function profileName(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function profileGenre(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 64);
}

function profileGenres(value: unknown, fallback: unknown) {
  const source = Array.isArray(value) ? value : typeof fallback === 'string' ? [fallback] : null;
  if (!source) return null;
  const genres: string[] = [];
  for (const item of source) {
    const genre = profileGenre(item);
    if (!genre || genres.includes(genre)) continue;
    genres.push(genre);
    if (genres.length >= 5) break;
  }
  return genres;
}

function profileIds(value: unknown) {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const item of value) {
    const id = favoriteId(item);
    if (!id || ids.includes(id)) continue;
    ids.push(id);
  }
  return ids;
}

async function titlesExist(ids: string[]) {
  if (!ids.length) return true;
  const db = openMysql();
  const placeholders = ids.map(() => '?').join(', ');
  const rows = await db.all(`SELECT imdb_id FROM items WHERE imdb_id IN (${placeholders})`, ...ids);
  const found = new Set(rows.map((row) => String(row.imdb_id)));
  return ids.every((id) => found.has(id));
}

async function handleProfile(req: CompatRequest, res: CompatResponse, parsed: URL, userId: string) {
  if (parsed.pathname !== '/api/v2/profile') {
    sendJson(res, 404, { error: 'not_found' });
    return;
  }
  if (req.method === 'GET') {
    const profile = await authDb.getProfile(userId);
    if (!profile) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    sendJson(res, 200, profile);
    return;
  }
  if (req.method === 'PUT') {
    const body = await readBody(req);
    const name = profileName(body.name);
    const age = englishAge(body.age);
    const favoriteGenres = profileGenres(body.favoriteGenres, body.favoriteGenre);
    const favoriteIds = profileIds(body.favoriteIds);
    if (
      name.length < 2 ||
      age == null ||
      !favoriteGenres ||
      favoriteGenres.length < 1 ||
      !favoriteIds ||
      favoriteIds.length !== 5
    ) {
      sendJson(res, 400, { error: 'invalid' });
      return;
    }
    if (!(await titlesExist(favoriteIds))) {
      sendJson(res, 400, { error: 'invalid' });
      return;
    }
    const saved = await authDb.saveProfile(userId, { name, age, favoriteGenres, favoriteIds });
    sendJson(res, 200, saved);
    return;
  }
  sendJson(res, 405, { error: 'method' });
}

async function handleAuth(req: CompatRequest, res: CompatResponse, parsed: URL) {
  const pathname = parsed.pathname;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method' });
    return true;
  }
  let body: Record<string, unknown>;
  try {
    body = await readBody(req);
  } catch {
    sendJson(res, 400, { error: 'invalid' });
    return true;
  }
  const ip = clientIp(req);

  if (pathname === '/api/v2/auth/register') {
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !passwordOk(password)) {
      sendJson(res, 400, { error: 'invalid' });
      return true;
    }
    if (!await authDb.reserveRegister(ip)) {
      sendJson(res, 429, { error: 'rate' });
      return true;
    }
    const created = await authDb.createAccount(email, password);
    if (created.status === 'exists') {
      sendJson(res, 409, { error: 'exists' });
      return true;
    }
    sendJson(res, 200, tokenPayload(String(created.id), await authDb.saveRefresh(String(created.id))));
    return true;
  }

  if (pathname === '/api/v2/auth/login') {
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !passwordOk(password)) {
      sendJson(res, 401, { error: 'invalid' });
      return true;
    }
    if (await authDb.loginBlocked(email, ip)) {
      sendJson(res, 401, { error: 'locked' });
      return true;
    }
    const userId = await authDb.authenticate(email, password);
    if (!userId) {
      await authDb.recordLoginFailure(email, ip);
      sendJson(res, 401, { error: 'invalid' });
      return true;
    }
    sendJson(res, 200, tokenPayload(userId, await authDb.saveRefresh(userId)));
    return true;
  }

  if (pathname === '/api/v2/auth/refresh') {
    const raw = typeof body.refreshToken === 'string' ? body.refreshToken : '';
    const rotated = raw ? await authDb.rotateRefresh(raw) : null;
    if (!rotated) {
      sendJson(res, 401, { error: 'unauthorized' });
      return true;
    }
    sendJson(res, 200, tokenPayload(String(rotated.userId), String(rotated.token)));
    return true;
  }

  if (pathname === '/api/v2/auth/logout') {
    const raw = typeof body.refreshToken === 'string' ? body.refreshToken : '';
    await authDb.revokeRefresh(raw);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/v2/auth/device') {
    if (!await authDb.reservePair(ip)) {
      sendJson(res, 429, { error: 'rate' });
      return true;
    }
    const pair = await authDb.createPair();
    if (!pair) {
      sendJson(res, 503, { error: 'unavailable' });
      return true;
    }
    sendJson(res, 200, { code: pair.code, expiresAt: pair.expiresAt });
    return true;
  }

  if (pathname === '/api/v2/auth/device/approve') {
    const access = verify(bearer(req), 'access');
    const code = pairCode(body.code);
    if (!access || !code) {
      sendJson(res, 401, { error: 'unauthorized' });
      return true;
    }
    if (!await authDb.reservePairApprove(ip, access.sub)) {
      sendJson(res, 429, { error: 'rate' });
      return true;
    }
    if (!await authDb.approvePair(code, access.sub)) {
      sendJson(res, 400, { error: 'expired' });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/v2/auth/device/poll') {
    const code = pairCode(body.code);
    if (!code) {
      sendJson(res, 400, { error: 'expired' });
      return true;
    }
    if (!await authDb.reservePairPoll(ip)) {
      sendJson(res, 429, { error: 'rate' });
      return true;
    }
    const result = await authDb.consumePair(code);
    if (result.status === 'pending') {
      sendJson(res, 200, { pending: true });
      return true;
    }
    if (result.status !== 'ok') {
      sendJson(res, 400, { error: 'expired' });
      return true;
    }
    sendJson(res, 200, tokenPayload(String(result.userId), await authDb.saveRefresh(String(result.userId))));
    return true;
  }

  return false;
}

async function prepareV2(req: CompatRequest, res: CompatResponse) {
  const host = req.headers.host || 'localhost';
  const parsed = new URL(req.url || '/', `http://${host}`);
  if (!parsed.pathname.startsWith('/api/v2/')) return { done: false };
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return { done: true };
  }
  if (parsed.pathname.startsWith('/api/v2/auth/')) {
    try {
      const handled = await handleAuth(req, res, parsed);
      if (handled) return { done: true };
    } catch (err: any) {
      sendJson(res, 503, {
        error: 'auth_unavailable',
        detail: err instanceof Error ? err.message : String(err),
      });
      return { done: true };
    }
  }
  if (isMedia(parsed.pathname)) {
    const mt = parsed.searchParams.get('mt') || '';
    const media = mt ? verify(mt, 'media') : null;
    const access = verify(bearer(req), 'access');
    if (!media && !access) {
      sendJson(res, 401, { error: 'unauthorized' });
      return { done: true };
    }
    if (
      parsed.pathname === '/api/v2/media-hls' ||
      parsed.pathname === '/api/v2/media-hls.m3u8'
    ) {
      req.dmovieMediaToken = media ? mt : signMedia((media || access).sub).token;
    }
    rewrite(req);
    return { done: false };
  }
  const access = verify(bearer(req), 'access');
  if (!access) {
    sendJson(res, 401, { error: 'unauthorized' });
    return { done: true };
  }
  if (parsed.pathname === '/api/v2/progress' || parsed.pathname.startsWith('/api/v2/progress/')) {
    try {
      await handleProgress(req, res, parsed, access.sub);
    } catch (err: any) {
      sendJson(res, 503, {
        error: 'progress_unavailable',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return { done: true };
  }
  if (parsed.pathname === '/api/v2/favorites' || parsed.pathname.startsWith('/api/v2/favorites/')) {
    try {
      await handleFavorites(req, res, parsed, access.sub);
    } catch (err: any) {
      sendJson(res, 503, {
        error: 'favorites_unavailable',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return { done: true };
  }
  if (parsed.pathname === '/api/v2/profile') {
    try {
      await handleProfile(req, res, parsed, access.sub);
    } catch (err: any) {
      sendJson(res, 503, {
        error: 'profile_unavailable',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return { done: true };
  }
  rewrite(req);
  return { done: false };
}

export {
  prepareV2,
};
