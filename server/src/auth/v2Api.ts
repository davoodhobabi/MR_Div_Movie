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

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || '0').slice(0, 64);
}

function bearer(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)/i.exec(String(header));
  return match ? match[1] : '';
}

function englishDigits(value) {
  return String(value || '')
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function pairCode(value) {
  if (typeof value !== 'string') return '';
  const code = englishDigits(value).replace(/\D/g, '');
  return /^\d{6}$/.test(code) ? code : '';
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return '';
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return '';
  return email;
}

function passwordOk(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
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

function tokenPayload(userId, refreshToken) {
  return issueTokens(userId, refreshToken);
}

function isMedia(pathname) {
  return MEDIA_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function rewrite(req) {
  req.url = String(req.url || '/').replace(/^\/api\/v2\//, '/api/');
}

function premature(position, duration) {
  if (!Number.isFinite(position) || position < 20) return true;
  if (Number.isFinite(duration) && duration > 30) {
    return position / duration < 0.02 && position < 45;
  }
  return false;
}

function unfinished(position, duration) {
  if (premature(position, duration)) return false;
  if (Number.isFinite(duration) && duration > 30 && position / duration >= 0.92) return false;
  return true;
}

function progressEntry(body) {
  if (!body || typeof body !== 'object') return null;
  const imdbId = typeof body.imdbId === 'string' ? body.imdbId.trim() : '';
  const uri = typeof body.uri === 'string' ? body.uri.trim() : '';
  if (!/^tt\d{5,}$/i.test(imdbId) || !uri || uri.length > 2000) return null;
  const position = Number(body.position);
  const duration = Number(body.duration);
  if (!Number.isFinite(position) || !Number.isFinite(duration)) return null;
  const edition =
    body.edition === 'Dubbed' || body.edition === 'NoSub' ? body.edition : 'SoftSub';
  const episodeIndex = Number(body.episodeIndex);
  const episodeCount = Number(body.episodeCount);
  return {
    imdbId,
    uri,
    key: typeof body.key === 'string' && body.key.trim() ? body.key.slice(0, 500) : uri,
    sourceTitle: typeof body.sourceTitle === 'string' ? body.sourceTitle.slice(0, 300) : '',
    edition,
    referer:
      typeof body.referer === 'string' && body.referer.trim()
        ? body.referer.slice(0, 2000)
        : null,
    position,
    duration,
    episodeIndex: Number.isInteger(episodeIndex) && episodeIndex > 0 ? episodeIndex : null,
    episodeCount: Number.isInteger(episodeCount) && episodeCount > 0 ? episodeCount : null,
    updatedAt: Date.now(),
  };
}

function progressJson(row) {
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

async function handleProgress(req, res, parsed, userId) {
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

function favoriteId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return /^tt\d{5,}$/i.test(id) && id.length <= 20 ? id : '';
}

async function handleFavorites(req, res, parsed, userId) {
  if (req.method === 'GET' && parsed.pathname === '/api/v2/favorites') {
    sendJson(
      res,
      200,
      (await authDb.listFavorites(userId)).map((row) => ({
        imdbId: row.imdb_id,
        createdAt: row.created_at,
      })),
    );
    return;
  }
  if (req.method === 'PUT' && parsed.pathname === '/api/v2/favorites') {
    const body = await readBody(req);
    const imdbId = favoriteId(body && body.imdbId);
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

async function handleAuth(req, res, parsed) {
  const pathname = parsed.pathname;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method' });
    return true;
  }
  let body;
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
    sendJson(res, 200, tokenPayload(created.id, await authDb.saveRefresh(created.id)));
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
    sendJson(res, 200, tokenPayload(rotated.userId, rotated.token));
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
    sendJson(res, 200, tokenPayload(result.userId, await authDb.saveRefresh(result.userId)));
    return true;
  }

  return false;
}

async function prepareV2(req, res) {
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
    } catch (err) {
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
    } catch (err) {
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
    } catch (err) {
      sendJson(res, 503, {
        error: 'favorites_unavailable',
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
