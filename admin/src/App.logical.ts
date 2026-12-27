import { useEffect, useState } from 'react';
import { clearToken, fetchChecks, readToken } from './lib/api';
import type { AdminTab, AppState } from './App.type';

export function useAppState(): AppState {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [tab, setTab] = useState<AdminTab>('checks');

  useEffect(() => {
    const token = readToken();
    if (!token) {
      setReady(true);
      return;
    }
    void fetchChecks().then((payload) => {
      setAuthed(Boolean(payload));
      if (!payload) clearToken();
      setReady(true);
    });
  }, []);

  return {
    ready,
    authed,
    tab,
    setTab,
    onLoggedIn: () => setAuthed(true),
    logout: () => {
      clearToken();
      setAuthed(false);
    },
  };
}
