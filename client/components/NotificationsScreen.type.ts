import type { InboxItem } from '../lib/push/inbox.type';

export type NotificationsScreenState = {
  loading: boolean;
  error: boolean;
  items: InboxItem[];
  formatTime: (value: number) => string;
};
