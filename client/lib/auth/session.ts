import { deleteSecret, readSecret, writeSecret } from './secureStore';
import {
  logoutRequest,
  refreshRequest,
} from './api';
import { getMemory, getRefreshToken, setMemory } from './memory';
import type { AuthTokens } from './session.type';

const STORAGE_KEY = 'dmovie.session.v1';

const listeners = new Set<() => void>();
let refreshFlight: Promise<boolean> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hasSession(): boolean {
  return Boolean(getMemory()?.accessToken);
}

function remember(tokens: AuthTokens | null): void {
  setMemory(tokens);
}

export async function acceptSession(tokens: AuthTokens): Promise<void> {
  remember(tokens);
  await writeSecret(STORAGE_KEY, JSON.stringify(tokens));
  emit();
}

export async function clearSession(): Promise<void> {
  const refreshToken = getRefreshToken();
  remember(null);
  await deleteSecret(STORAGE_KEY);
  emit();
  if (refreshToken) await logoutRequest(refreshToken);
}

export async function refreshAccess(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  if (refreshFlight) return refreshFlight;
  refreshFlight = (async () => {
    const next = await refreshRequest(refreshToken);
    if (!next) {
      remember(null);
      await deleteSecret(STORAGE_KEY);
      emit();
      return false;
    }
    remember(next);
    await writeSecret(STORAGE_KEY, JSON.stringify(next));
    emit();
    return true;
  })().finally(() => {
    refreshFlight = null;
  });
  return refreshFlight;
}

export async function ensureFreshAccess(): Promise<void> {
  const memory = getMemory();
  if (!memory) return;
  const accessFresh = memory.accessExp * 1000 - 60_000 > Date.now();
  const mediaFresh = memory.mediaExp * 1000 - 60_000 > Date.now();
  if (accessFresh && mediaFresh) return;
  await refreshAccess();
}

export async function loadSession(): Promise<boolean> {
  try {
    const raw = await readSecret(STORAGE_KEY);
    if (!raw) {
      remember(null);
      return false;
    }
    const parsed = JSON.parse(raw) as Partial<AuthTokens>;
    if (
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      typeof parsed.mediaToken !== 'string' ||
      typeof parsed.accessExp !== 'number' ||
      typeof parsed.mediaExp !== 'number'
    ) {
      remember(null);
      return false;
    }
    remember({
      accessToken: parsed.accessToken,
      accessExp: parsed.accessExp,
      refreshToken: parsed.refreshToken,
      mediaToken: parsed.mediaToken,
      mediaExp: parsed.mediaExp,
    });
    if (
      parsed.accessExp * 1000 - 60_000 <= Date.now() ||
      parsed.mediaExp * 1000 - 60_000 <= Date.now()
    ) {
      return refreshAccess();
    }
    return true;
  } catch {
    remember(null);
    return false;
  }
}
