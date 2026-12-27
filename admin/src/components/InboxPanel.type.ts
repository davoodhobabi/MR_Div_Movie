import type { InboxItem } from '../lib/api.type';

export type InboxPanelState = {
  unreadOnly: boolean;
  unread: number;
  items: InboxItem[];
  selected: InboxItem | null;
  error: string;
  loading: boolean;
  setUnreadOnly: (value: boolean) => void;
  openItem: (id: number) => void;
  refresh: () => void;
};
