import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';
import { approveDevice } from '../lib/auth/api';
import { normalizePairCode, pairCodeFromUrl } from '../lib/auth/pair';
import { getAccessToken } from '../lib/auth/memory';
import {
  acceptSession,
  clearSession,
  ensureFreshAccess,
  hasSession,
  loadSession,
  subscribeSession,
} from '../lib/auth/session';
import type { AuthTokens } from '../lib/auth/session.type';
import { unregisterRegisteredPush } from '../lib/push/session';
import type { AuthContextValue, AuthStatus } from './AuthContext.type';

export function useAuthState(): AuthContextValue {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [pendingPairCode, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);

  const setPendingPairCode = useCallback((code: string) => {
    const next = normalizePairCode(code);
    if (!next) return;
    pendingRef.current = next;
    setPending(next);
  }, []);

  const clearPendingPairCode = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSession().then((signedIn) => {
      if (!cancelled) setStatus(signedIn ? 'in' : 'out');
    });
    const unsubscribe = subscribeSession(() => {
      if (!cancelled) setStatus(hasSession() ? 'in' : 'out');
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const apply = (url: string | null) => {
      const code = pairCodeFromUrl(url);
      if (code) setPendingPairCode(code);
    };
    void Linking.getInitialURL().then(apply);
    const subscription = Linking.addEventListener('url', ({ url }) => apply(url));
    return () => subscription.remove();
  }, [setPendingPairCode]);

  const signIn = useCallback(async (tokens: AuthTokens) => {
    await acceptSession(tokens);
  }, []);

  const logout = useCallback(async () => {
    await unregisterRegisteredPush();
    await clearSession();
  }, []);

  const approvePendingPair = useCallback(async () => {
    const code = pendingRef.current;
    if (!code) return false;
    await ensureFreshAccess();
    const token = getAccessToken();
    if (!token) return false;
    const ok = await approveDevice(code, token);
    if (ok) clearPendingPairCode();
    return ok;
  }, [clearPendingPairCode]);

  return {
    status,
    signIn,
    logout,
    pendingPairCode,
    setPendingPairCode,
    clearPendingPairCode,
    approvePendingPair,
  };
}
