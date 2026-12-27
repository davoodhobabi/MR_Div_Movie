import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { fetchInboxUnread } from '../lib/push/inbox';
import type { NotificationBellState } from './NotificationBell.type';

export function useNotificationBell(): NotificationBellState {
  const router = useRouter();
  const focused = useIsFocused();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(() => {
    void fetchInboxUnread().then(setUnread);
  }, []);

  useEffect(() => {
    if (!focused) return;
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [focused, refresh]);

  return {
    unread,
    open: () => router.push('/notifications'),
  };
}
