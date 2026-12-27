export type SupportMessage = {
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

export type SupportCreateInput = {
  userId?: string | null;
  name: string;
  contact: string;
  body: string;
  source: string;
  telegramChatId?: string | null;
};
