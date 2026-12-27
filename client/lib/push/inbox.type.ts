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
