import { openMysql } from '../db/mysql.logical.ts';
import type { InboxItem, InboxPayload, PushPlatform, PushSendResult } from './push.type.ts';

const TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

let ready = false;

export function cleanPushToken(value: unknown) {
  if (typeof value !== 'string') return '';
  const token = value.trim();
  return TOKEN_RE.test(token) ? token : '';
}

export function cleanPushPlatform(value: unknown): PushPlatform | '' {
  return value === 'ios' || value === 'android' ? value : '';
}

export function cleanPushTitle(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function cleanPushBody(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export async function ensurePushDb() {
  if (ready) return;
  const db = openMysql();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS push_tokens (
      token VARCHAR(191) PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL,
      platform VARCHAR(16) NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS push_messages (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(80) NOT NULL,
      body VARCHAR(240) NOT NULL,
      created_at BIGINT NOT NULL
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS push_reads (
      user_id VARCHAR(64) NOT NULL,
      message_id BIGINT NOT NULL,
      read_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, message_id)
    )
  `);
  ready = true;
}

export async function savePushToken(userId: string, token: string, platform: PushPlatform) {
  await ensurePushDb();
  const db = openMysql();
  const now = Date.now();
  await db.run(
    `INSERT INTO push_tokens (token, user_id, platform, updated_at)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = ?, platform = ?, updated_at = ?`,
    token,
    userId,
    platform,
    now,
    userId,
    platform,
    now,
  );
}

export async function deletePushToken(token: string, userId?: string) {
  await ensurePushDb();
  const db = openMysql();
  if (userId) {
    await db.run('DELETE FROM push_tokens WHERE token = ? AND user_id = ?', token, userId);
    return;
  }
  await db.run('DELETE FROM push_tokens WHERE token = ?', token);
}

export async function countPushTokens() {
  await ensurePushDb();
  const db = openMysql();
  const row = await db.get('SELECT COUNT(*) AS n FROM push_tokens');
  return Number(row?.n || 0);
}

async function listPushTokens() {
  await ensurePushDb();
  const db = openMysql();
  const rows = await db.all('SELECT token FROM push_tokens');
  return rows.map((row) => String(row.token || '')).filter((token) => TOKEN_RE.test(token));
}

function ticketError(ticket: unknown) {
  if (!ticket || typeof ticket !== 'object') return '';
  const row = ticket as { status?: unknown; details?: { error?: unknown } };
  if (row.status !== 'error') return '';
  return typeof row.details?.error === 'string' ? row.details.error : 'error';
}

async function sendChunk(tokens: string[], title: string, body: string) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
  };
  const access = String(process.env.EXPO_ACCESS_TOKEN || '').trim();
  if (access) headers.Authorization = `Bearer ${access}`;
  const response = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(
      tokens.map((token) => ({
        to: token,
        title,
        body,
        sound: 'default',
        channelId: 'default',
      })),
    ),
  });
  const payload = (await response.json().catch(() => null)) as { data?: unknown } | null;
  if (!response.ok || !payload) {
    return { sent: 0, failed: tokens.length };
  }
  const tickets = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const ticket = tickets[i];
    const error = ticketError(ticket);
    if (!ticket || error) {
      failed += 1;
      if (error === 'DeviceNotRegistered') await deletePushToken(tokens[i]);
      continue;
    }
    sent += 1;
  }
  return { sent, failed };
}

async function saveBroadcast(title: string, body: string) {
  await ensurePushDb();
  const db = openMysql();
  const result = await db.run(
    'INSERT INTO push_messages (title, body, created_at) VALUES (?, ?, ?)',
    title,
    body,
    Date.now(),
  );
  if (result.lastInsertRowid) return result.lastInsertRowid;
  const row = await db.get('SELECT LAST_INSERT_ID() AS id');
  return Number(row?.id || 0);
}

export async function sendBroadcast(title: string, body: string): Promise<PushSendResult> {
  await saveBroadcast(title, body);
  const tokens = await listPushTokens();
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100);
    const result = await sendChunk(chunk, title, body);
    sent += result.sent;
    failed += result.failed;
  }
  return { devices: tokens.length, sent, failed };
}

function mapInboxItem(row: Record<string, unknown>): InboxItem {
  return {
    id: Number(row.id || 0),
    title: String(row.title || ''),
    body: String(row.body || ''),
    createdAt: Number(row.created_at || 0),
    read: Number(row.seen || 0) === 1,
  };
}

export async function listInbox(userId: string): Promise<InboxPayload> {
  await ensurePushDb();
  const db = openMysql();
  const rows = await db.all(
    `SELECT m.id, m.title, m.body, m.created_at,
            CASE WHEN r.user_id IS NULL THEN 0 ELSE 1 END AS seen
     FROM push_messages m
     LEFT JOIN push_reads r ON r.message_id = m.id AND r.user_id = ?
     ORDER BY m.id DESC
     LIMIT 50`,
    userId,
  );
  const items = rows.map(mapInboxItem).filter((item) => item.id > 0);
  return {
    unread: items.filter((item) => !item.read).length,
    items,
  };
}

export async function countInboxUnread(userId: string) {
  await ensurePushDb();
  const db = openMysql();
  const row = await db.get(
    `SELECT COUNT(*) AS n
     FROM push_messages m
     LEFT JOIN push_reads r ON r.message_id = m.id AND r.user_id = ?
     WHERE r.user_id IS NULL`,
    userId,
  );
  return Number(row?.n || 0);
}

export async function markInboxRead(userId: string) {
  await ensurePushDb();
  const db = openMysql();
  await db.run(
    `INSERT IGNORE INTO push_reads (user_id, message_id, read_at)
     SELECT ?, id, ? FROM push_messages`,
    userId,
    Date.now(),
  );
}
