import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { fetchInbox, markInboxRead } from '../lib/push/inbox';
import type { InboxItem } from '../lib/push/inbox.type';
import type { NotificationsScreenState } from './NotificationsScreen.type';

export function useNotificationsScreen(): NotificationsScreenState {
  const focused = useIsFocused();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [items, setItems] = useState<InboxItem[]>([]);

  useEffect(() => {
    if (!focused) return;
    let cancelled = false;
    setLoading(true);
    void fetchInbox().then(async (payload) => {
      if (cancelled) return;
      if (!payload) {
        setError(true);
        setLoading(false);
        return;
      }
      setError(false);
      setItems(payload.items);
      setLoading(false);
      if (payload.unread > 0) await markInboxRead();
    });
    return () => {
      cancelled = true;
    };
  }, [focused]);

  return {
    loading,
    error,
    items,
    formatTime: (value) =>
      value
        ? new Date(value).toLocaleString('fa-IR', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '',
  };
}
