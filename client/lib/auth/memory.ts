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

export function withoutMediaToken(url: string): string {
  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  const bare = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const queryIndex = bare.indexOf('?');
  if (queryIndex < 0) return url;
  const path = bare.slice(0, queryIndex);
  const params = bare
    .slice(queryIndex + 1)
    .split('&')
    .filter((part) => part && !part.startsWith('mt='));
  return `${path}${params.length ? `?${params.join('&')}` : ''}${hash}`;
}

export function sameMediaStream(left: string, right: string): boolean {
  return withoutMediaToken(left) === withoutMediaToken(right);
}

export function applyMediaToken(url: string): string {
  return withMediaToken(withoutMediaToken(url));
}
