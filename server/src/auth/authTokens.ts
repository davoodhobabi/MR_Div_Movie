import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { catalogDataDir } from '../env.logical.ts';

const ACCESS_TTL_SEC = 15 * 60;
const MEDIA_TTL_SEC = 6 * 60 * 60;

function secret() {
  const fromEnv = process.env.AUTH_SECRET;
  if (typeof fromEnv === 'string' && fromEnv.trim().length >= 16) return fromEnv.trim();
  const file = path.join(catalogDataDir(), 'auth.secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return existing;
  } catch {
    
  }
  const created = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, created, { mode: 0o600 });
  return created;
}

function sign(payload: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function verify(token: string, typ: any) {
  if (typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (!body || !mac || mac.includes('.')) return null;
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  let payload: any;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || payload.typ !== typ || typeof payload.sub !== 'string') return null;
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null;
  return payload;
}

function signAccess(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_SEC;
  return { token: sign({ typ: 'access', sub: userId, exp }), exp };
}

function signMedia(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + MEDIA_TTL_SEC;
  return { token: sign({ typ: 'media', sub: userId, exp }), exp };
}

function issueTokens(userId: string, refreshToken: string) {
  const access = signAccess(userId);
  const media = signMedia(userId);
  return {
    accessToken: access.token,
    accessExp: access.exp,
    refreshToken,
    mediaToken: media.token,
    mediaExp: media.exp,
  };
}

export {
  verify,
  signAccess,
  signMedia,
  issueTokens,
};
