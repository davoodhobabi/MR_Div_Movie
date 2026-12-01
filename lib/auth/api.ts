import { catalogApiUrl } from '../catalog/webProxy';
import type { AuthTokens } from './session.type';

function asTokens(value: unknown): AuthTokens | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<AuthTokens>;
  if (
    typeof row.accessToken !== 'string' ||
    typeof row.refreshToken !== 'string' ||
    typeof row.mediaToken !== 'string' ||
    typeof row.accessExp !== 'number' ||
    typeof row.mediaExp !== 'number'
  ) {
    return null;
  }
  return {
    accessToken: row.accessToken,
    accessExp: row.accessExp,
    refreshToken: row.refreshToken,
    mediaToken: row.mediaToken,
    mediaExp: row.mediaExp,
  };
}

async function post(path: string, body: unknown, token?: string): Promise<unknown> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(catalogApiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, payload };
}

type ApiResult = { ok: boolean; status: number; payload: unknown };

export async function requestOtp(phone: string): Promise<boolean> {
  try {
    const result = (await post('/api/auth/otp', { phone })) as ApiResult;
    return result.ok;
  } catch {
    return false;
  }
}

export async function verifyOtp(
  phone: string,
  code: string,
): Promise<{ status: 'ok'; tokens: AuthTokens } | { status: 'locked' } | { status: 'invalid' }> {
  try {
    const result = (await post('/api/auth/verify', { phone, code })) as ApiResult;
    if (result.ok) {
      const tokens = asTokens(result.payload);
      if (tokens) return { status: 'ok', tokens };
    }
    const error =
      result.payload && typeof result.payload === 'object'
        ? (result.payload as { error?: string }).error
        : '';
    if (error === 'locked') return { status: 'locked' };
    return { status: 'invalid' };
  } catch {
    return { status: 'invalid' };
  }
}

export async function refreshRequest(refreshToken: string): Promise<AuthTokens | null> {
  try {
    const result = (await post('/api/auth/refresh', { refreshToken })) as ApiResult;
    if (!result.ok) return null;
    return asTokens(result.payload);
  } catch {
    return null;
  }
}

export async function logoutRequest(refreshToken: string): Promise<void> {
  try {
    await post('/api/auth/logout', { refreshToken });
  } catch {
    /* local session is cleared either way */
  }
}

export async function startDevice(): Promise<{ code: string; expiresAt: number } | null> {
  try {
    const result = (await post('/api/auth/device', {})) as ApiResult;
    if (!result.ok || !result.payload || typeof result.payload !== 'object') return null;
    const row = result.payload as { code?: unknown; expiresAt?: unknown };
    if (typeof row.code !== 'string' || typeof row.expiresAt !== 'number') return null;
    return { code: row.code, expiresAt: row.expiresAt };
  } catch {
    return null;
  }
}

export async function pollDevice(
  code: string,
): Promise<
  | { status: 'pending' }
  | { status: 'expired' }
  | { status: 'tokens'; tokens: AuthTokens }
> {
  try {
    const result = (await post('/api/auth/device/poll', { code })) as ApiResult;
    if (result.ok) {
      const pending =
        result.payload &&
        typeof result.payload === 'object' &&
        (result.payload as { pending?: boolean }).pending === true;
      if (pending) return { status: 'pending' };
      const tokens = asTokens(result.payload);
      if (tokens) return { status: 'tokens', tokens };
    }
    if (result.status === 429) return { status: 'pending' };
    return { status: 'expired' };
  } catch {
    return { status: 'pending' };
  }
}

export async function approveDevice(code: string, accessToken: string): Promise<boolean> {
  try {
    const result = (await post('/api/auth/device/approve', { code }, accessToken)) as ApiResult;
    return result.ok;
  } catch {
    return false;
  }
}
