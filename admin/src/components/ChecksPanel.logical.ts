import { useEffect, useState } from 'react';
import { fetchChecks, runChecks } from '../lib/api';
import type { CheckRun } from '../lib/api.type';
import type { ChecksPanelState } from './ChecksPanel.type';

export function useChecksPanel(): ChecksPanelState {
  const [latest, setLatest] = useState<CheckRun | null>(null);
  const [items, setItems] = useState<CheckRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = () => {
    void fetchChecks().then((payload) => {
      setLoading(false);
      if (!payload) {
        setError('چک‌ها دریافت نشد');
        return;
      }
      setError('');
      setLatest(payload.latest);
      setItems(payload.items);
    });
  };

  const runNow = () => {
    setBusy(true);
    setError('');
    void runChecks().then((run) => {
      setBusy(false);
      if (!run) {
        setError('اجرای چک ناموفق بود');
        return;
      }
      refresh();
    });
  };

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, []);

  return { latest, items, busy, error, loading, refresh, runNow };
}
