import { openMysql } from '../db/mysql.logical.ts';
import type { SupportCreateInput, SupportMessage } from './support.type.ts';

let ready = false;

function asMessage(row: Record<string, unknown>): SupportMessage {
  return {
    id: Number(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    name: String(row.name || ''),
    contact: String(row.contact || ''),
    body: String(row.body || ''),
    source: String(row.source || 'app'),
    telegramChatId: row.telegram_chat_id ? String(row.telegram_chat_id) : null,
    createdAt: Number(row.created_at || 0),
    readAt: row.read_at == null ? null : Number(row.read_at),
  };
}

export async function ensureSupportDb() {
  if (ready) return;
  const db = openMysql();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS support_messages (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(64),
      name VARCHAR(120) NOT NULL,
      contact VARCHAR(190) NOT NULL,
      body TEXT NOT NULL,
      source VARCHAR(32) NOT NULL,
      telegram_chat_id VARCHAR(64),
      created_at BIGINT NOT NULL,
      read_at BIGINT
    );
  `);
  ready = true;
}

export function cleanSupportText(value: unknown, max: number) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

export async function createSupportMessage(input: SupportCreateInput) {
  await ensureSupportDb();
  const name = cleanSupportText(input.name, 120);
  const contact = cleanSupportText(input.contact, 190);
  const body = typeof input.body === 'string' ? input.body.trim().slice(0, 4000) : '';
  if (body.length < 4) return null;
  const storedName = name.length >= 2 ? name : 'کاربر';
  const db = openMysql();
  const createdAt = Date.now();
  const result = await db.run(
    `INSERT INTO support_messages (user_id, name, contact, body, source, telegram_chat_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.userId || null,
    storedName,
    contact,
    body,
    cleanSupportText(input.source, 32) || 'app',
    input.telegramChatId || null,
    createdAt,
  );
  return {
    id: result.lastInsertRowid,
    userId: input.userId || null,
    name: storedName,
    contact,
    body,
    source: input.source,
    telegramChatId: input.telegramChatId || null,
    createdAt,
    readAt: null,
  } satisfies SupportMessage;
}

export async function listSupportInbox(unreadOnly: boolean, limit = 20) {
  await ensureSupportDb();
  const db = openMysql();
  const rows = unreadOnly
    ? await db.all(
        `SELECT * FROM support_messages WHERE read_at IS NULL ORDER BY id DESC LIMIT ?`,
        limit,
      )
    : await db.all(`SELECT * FROM support_messages ORDER BY id DESC LIMIT ?`, limit);
  return rows.map(asMessage);
}

export async function readSupportMessage(id: number) {
  await ensureSupportDb();
  const db = openMysql();
  const row = await db.get(`SELECT * FROM support_messages WHERE id = ?`, id);
  return row ? asMessage(row) : null;
}

export async function markSupportRead(id: number) {
  await ensureSupportDb();
  const db = openMysql();
  await db.run(`UPDATE support_messages SET read_at = ? WHERE id = ? AND read_at IS NULL`, Date.now(), id);
  return readSupportMessage(id);
}

export async function countUnreadSupport() {
  await ensureSupportDb();
  const db = openMysql();
  const row = await db.get(`SELECT COUNT(*) AS c FROM support_messages WHERE read_at IS NULL`);
  return Number(row?.c || 0);
}
