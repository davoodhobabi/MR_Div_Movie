import { latestCheckRun, listCheckRuns, runAndStoreChecks } from '../checks/checksStore.logical.ts';
import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { cleanPushBody, cleanPushTitle, countPushTokens, sendBroadcast } from '../push/push.logical.ts';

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

function adminSecret() {
  return String(process.env.SUPPORT_ADMIN_SECRET || '').trim();
}

function adminUsername() {
  return String(process.env.ADMIN_PANEL_USERNAME || '').trim();
}

function adminPassword() {
  return String(process.env.ADMIN_PANEL_PASSWORD || process.env.SUPPORT_ADMIN_SECRET || '').trim();
}

function adminOk(req: CompatRequest) {
  const secret = adminSecret();
  if (secret.length < 16) return false;
  return String(req.headers['x-support-admin'] || '') === secret;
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

export async function handleAdmin(req: CompatRequest, res: CompatResponse) {
  const parsed = requestUrl(req);
  const pathname = parsed.pathname;
  if (!pathname.startsWith('/api/admin') && !pathname.startsWith('/api/v2/admin')) return false;
  const route = pathname.replace(/^\/api\/v2/, '/api');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  try {
    if (req.method === 'POST' && route === '/api/admin/login') {
      const body = await readBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      const expectedUser = adminUsername();
      const expected = adminPassword();
      const token = adminSecret();
      if (
        expectedUser.length < 3 ||
        expected.length < 8 ||
        token.length < 16 ||
        username !== expectedUser ||
        password !== expected
      ) {
        sendJson(res, 401, { error: 'unauthorized' });
        return true;
      }
      sendJson(res, 200, { ok: true, token });
      return true;
    }

    if (!adminOk(req)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return true;
    }

    if (req.method === 'GET' && route === '/api/admin/checks') {
      sendJson(res, 200, {
        latest: await latestCheckRun(),
        items: await listCheckRuns(20),
      });
      return true;
    }

    if (req.method === 'POST' && route === '/api/admin/checks/run') {
      const run = await runAndStoreChecks();
      sendJson(res, 200, run);
      return true;
    }

    if (req.method === 'GET' && route === '/api/admin/push') {
      sendJson(res, 200, { devices: await countPushTokens() });
      return true;
    }

    if (req.method === 'POST' && route === '/api/admin/push') {
      const body = await readBody(req);
      const title = cleanPushTitle(body.title);
      const text = cleanPushBody(body.body);
      if (title.length < 2 || text.length < 2) {
        sendJson(res, 400, { error: 'invalid' });
        return true;
      }
      sendJson(res, 200, await sendBroadcast(title, text));
      return true;
    }

    sendJson(res, 404, { error: 'NOT_FOUND' });
    return true;
  } catch (err) {
    sendJson(res, 503, {
      error: 'admin_unavailable',
      detail: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
}
