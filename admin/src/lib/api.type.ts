export type CheckResult = {
  name: string;
  ok: boolean;
  detail: string;
};

export type CheckRun = {
  id: number;
  ok: boolean;
  origin: string;
  results: CheckResult[];
  createdAt: number;
};

export type ChecksPayload = {
  latest: CheckRun | null;
  items: CheckRun[];
};

export type InboxItem = {
  id: number;
  userId: string | null;
  name: string;
  contact: string;
  body: string;
  source: string;
  telegramChatId: string | null;
  createdAt: number;
  readAt: number | null;
};

export type InboxPayload = {
  unread: number;
  items: InboxItem[];
};

export type PushStats = {
  devices: number;
};

export type PushSendResult = {
  devices: number;
  sent: number;
  failed: number;
};
