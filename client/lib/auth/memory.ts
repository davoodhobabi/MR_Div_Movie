import type { AuthTokens } from './session.type';

let current: AuthTokens | null = null;

export function setMemory(next: AuthTokens | null): void {
  current = next;
}

export function getMemory(): AuthTokens | null {
  return current;
}

export function getAccessToken(): string {
  return current?.accessToken ?? '';
}

export function getRefreshToken(): string {
  return current?.refreshToken ?? '';
}

export function getMediaToken(): string {
  return current?.mediaToken ?? '';
}

export function withMediaToken(url: string): string {
  const token = getMediaToken();
  if (!token || /(?:\?|&)mt=/.test(url)) return url;
  const join = url.includes('?') ? '&' : '?';
  return `${url}${join}mt=${encodeURIComponent(token)}`;
}
