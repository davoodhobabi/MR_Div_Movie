import { getProfile, getUser } from '../auth/authDb.ts';
import { verify } from '../auth/authTokens.ts';
import {
  cleanSupportText,
  countUnreadSupport,
  createSupportMessage,
  listSupportInbox,
  markSupportRead,
  readSupportMessage,
} from './support.logical.ts';
import type { CompatRequest, CompatResponse } from '../http/http.type.ts';

function sendJson(res: CompatResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function requestUrl(req: CompatRequest) {
  const host = req.headers.host || 'localhost';
  return new URL(req.url || '/', `http://${host}`);
}

function bearer(req: CompatRequest) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)/i.exec(String(header));
  return match ? match[1] : '';
}

function adminOk(req: CompatRequest) {
  const secret = String(process.env.SUPPORT_ADMIN_SECRET || '').trim();
  if (secret.length < 16) return false;
  const header = String(req.headers['x-support-admin'] || '');
  return header === secret;
}

function readBody(req: CompatRequest) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buf.length;
      if (size > 8192) {
        reject(new Error('BODY'));
        req.destroy();
        return;
      }
      chunks.push(buf);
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

export async function handleSupport(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  const pathname = parsed.pathname;
  if (!pathname.startsWith('/api/support') && !pathname.startsWith('/api/v2/support')) return false;
  const route = pathname.replace(/^\/api\/v2/, '/api');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  try {
    if (req.method === 'POST' && route === '/api/support') {
      const access = verify(bearer(req), 'access');
      if (!access) {
        sendJson(res, 401, { error: 'unauthorized' });
        return true;
      }
      const body = await readBody(req);
      const user = await getUser(access.sub);
      const profile = await getProfile(access.sub);
      const email = user && typeof user.email === 'string' ? user.email : '';
      const phone = user && typeof user.phone === 'string' ? user.phone : '';
      const saved = await createSupportMessage({
        userId: access.sub,
        name: cleanSupportText(profile?.name || email || phone || 'کاربر', 120),
        contact: cleanSupportText(email || phone, 190),
        body: typeof body.message === 'string' ? body.message : '',
        source: 'app',
      });
      if (!saved) {
        sendJson(res, 400, { error: 'invalid' });
        return true;
      }
      sendJson(res, 200, { ok: true, id: saved.id });
      return true;
    }

    if (!adminOk(req)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return true;
    }

    if (req.method === 'GET' && route === '/api/support/inbox') {
      const unreadOnly = parsed.searchParams.get('unread') === '1';
      const items = await listSupportInbox(unreadOnly, 50);
      sendJson(res, 200, { unread: await countUnreadSupport(), items });
      return true;
    }

    const readMatch = /^\/api\/support\/(\d+)$/.exec(route);
    if (req.method === 'GET' && readMatch) {
      const item = await readSupportMessage(Number(readMatch[1]));
      if (!item) {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return true;
      }
      sendJson(res, 200, item);
      return true;
    }

    if (req.method === 'POST' && route === '/api/support/read') {
      const body = await readBody(req);
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        sendJson(res, 400, { error: 'invalid' });
        return true;
      }
      const item = await markSupportRead(id);
      if (!item) {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return true;
      }
      sendJson(res, 200, item);
      return true;
    }

    sendJson(res, 404, { error: 'NOT_FOUND' });
    return true;
  } catch (err) {
    sendJson(res, 503, {
      error: 'support_unavailable',
      detail: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
}
