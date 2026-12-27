import { verify } from '../auth/authTokens.ts';
import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import {
  cleanPushPlatform,
  cleanPushToken,
  countInboxUnread,
  deletePushToken,
  listInbox,
  markInboxRead,
  savePushToken,
} from './push.logical.ts';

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

export async function handlePush(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  const pathname = parsed.pathname;
  const isPush = pathname === '/api/v2/push' || pathname === '/api/push';
  const isInbox = pathname === '/api/v2/notifications' || pathname === '/api/notifications';
  const isUnread =
    pathname === '/api/v2/notifications/unread' || pathname === '/api/notifications/unread';
  const isRead = pathname === '/api/v2/notifications/read' || pathname === '/api/notifications/read';
  if (!isPush && !isInbox && !isUnread && !isRead) return false;

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  const access = verify(bearer(req), 'access');
  if (!access) {
    sendJson(res, 401, { error: 'unauthorized' });
    return true;
  }

  try {
    if (isUnread && req.method === 'GET') {
      sendJson(res, 200, { unread: await countInboxUnread(access.sub) });
      return true;
    }
    if (isInbox && req.method === 'GET') {
      sendJson(res, 200, await listInbox(access.sub));
      return true;
    }
    if (isRead && req.method === 'POST') {
      await markInboxRead(access.sub);
      sendJson(res, 200, { ok: true, unread: 0 });
      return true;
    }
    if (!isPush) {
      sendJson(res, 405, { error: 'method' });
      return true;
    }

    const body = await readBody(req);
    const token = cleanPushToken(body.token);
    if (!token) {
      sendJson(res, 400, { error: 'invalid' });
      return true;
    }
    if (req.method === 'POST') {
      const platform = cleanPushPlatform(body.platform);
      if (!platform) {
        sendJson(res, 400, { error: 'invalid' });
        return true;
      }
      await savePushToken(access.sub, token, platform);
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (req.method === 'DELETE') {
      await deletePushToken(token, access.sub);
      sendJson(res, 200, { ok: true });
      return true;
    }
    sendJson(res, 405, { error: 'method' });
    return true;
  } catch (err) {
    sendJson(res, 503, {
      error: 'push_unavailable',
      detail: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
}
