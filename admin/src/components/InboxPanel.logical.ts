import { useEffect, useState } from 'react';
import { fetchInbox, readInboxItem } from '../lib/api';
import type { InboxItem } from '../lib/api.type';
import type { InboxPanelState } from './InboxPanel.type';

export function useInboxPanel(): InboxPanelState {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [selected, setSelected] = useState<InboxItem | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = () => {
    setLoading(true);
    void fetchInbox(unreadOnly).then((payload) => {
      setLoading(false);
      if (!payload) {
        setError('اینباکس دریافت نشد');
        return;
      }
      setError('');
      setUnread(payload.unread);
      setItems(payload.items);
    });
  };

  const openItem = (id: number) => {
    void readInboxItem(id).then((item) => {
      if (!item) {
        setError('پیام پیدا نشد');
        return;
      }
      setSelected(item);
      refresh();
    });
  };

  useEffect(() => {
    refresh();
  }, [unreadOnly]);

  return {
    unreadOnly,
    unread,
    items,
    selected,
    error,
    loading,
    setUnreadOnly,
    openItem,
    refresh,
  };
}
