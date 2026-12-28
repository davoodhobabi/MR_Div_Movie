import type { CheckRun, ChecksPayload, InboxItem, InboxPayload, PushSendResult, PushStats } from './api.type';

const TOKEN_KEY = 'dmovie.admin.token';

export function apiOrigin() {
  const configured = String(import.meta.env.VITE_API_ORIGIN || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  if (import.meta.env.DEV) return 'http://127.0.0.1:3000';
  return '';
}

export function readToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function writeToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function parse(response: Response) {
  const body = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, body };
}

export async function loginAdmin(username: string, password: string) {
  const result = await parse(
    await fetch(`${apiOrigin()}/api/v2/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    }),
  );
  const token =
    result.body && typeof result.body === 'object' && 'token' in result.body
      ? String((result.body as { token?: string }).token || '')
      : '';
  if (!result.ok || token.length < 16) return '';
  writeToken(token);
  return token;
}

async function adminFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-Support-Admin', readToken());
  if (init.body) headers.set('Content-Type', 'application/json');
  return parse(await fetch(`${apiOrigin()}${path}`, { ...init, headers }));
}

export async function fetchChecks(): Promise<ChecksPayload | null> {
  const result = await adminFetch('/api/v2/admin/checks');
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  return result.body as ChecksPayload;
}

export async function runChecks(): Promise<CheckRun | null> {
  const result = await adminFetch('/api/v2/admin/checks/run', { method: 'POST', body: '{}' });
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  return result.body as CheckRun;
}

export async function fetchInbox(unreadOnly: boolean): Promise<InboxPayload | null> {
  const result = await adminFetch(`/api/v2/support/inbox?unread=${unreadOnly ? '1' : '0'}`);
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  return result.body as InboxPayload;
}

export async function fetchPushStats(): Promise<PushStats | null> {
  const result = await adminFetch('/api/v2/admin/push');
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  const devices = Number((result.body as { devices?: unknown }).devices);
  if (!Number.isFinite(devices)) return null;
  return { devices };
}

export async function sendPushBroadcast(title: string, body: string): Promise<PushSendResult | null> {
  const result = await adminFetch('/api/v2/admin/push', {
    method: 'POST',
    body: JSON.stringify({ title, body }),
  });
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  const row = result.body as Partial<PushSendResult>;
  if (![row.devices, row.sent, row.failed].every((value) => typeof value === 'number')) return null;
  return { devices: row.devices as number, sent: row.sent as number, failed: row.failed as number };
}

export async function readInboxItem(id: number): Promise<InboxItem | null> {
  const result = await adminFetch('/api/v2/support/read', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
  if (!result.ok || !result.body || typeof result.body !== 'object') return null;
  return result.body as InboxItem;
}
