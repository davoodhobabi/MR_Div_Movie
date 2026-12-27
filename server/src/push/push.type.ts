export type PushPlatform = 'ios' | 'android';

export type PushSendResult = {
  devices: number;
  sent: number;
  failed: number;
};

export type InboxItem = {
  id: number;
  title: string;
  body: string;
  createdAt: number;
  read: boolean;
};

export type InboxPayload = {
  unread: number;
  items: InboxItem[];
};
