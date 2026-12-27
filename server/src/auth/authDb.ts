import type { MysqlConn } from '../db/mysql.type.ts';
import { openMysql } from '../db/mysql.logical.ts';
import { catalogDataDir } from '../env.logical.ts';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const OTP_TTL_MS = 2 * 60 * 1000;
const PAIR_TTL_MS = 2 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_OTP_FAILURES = 5;


function secret() {
  const fromEnv = process.env.AUTH_SECRET;
  if (typeof fromEnv === 'string' && fromEnv.trim().length >= 16) return fromEnv.trim();
  const file = path.join(catalogDataDir(), 'auth.secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return existing;
  } catch {
    
  }
  const created = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, created, { mode: 0o600 });
  return created;
}

function sha256(value: unknown) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashOtp(phone: string, code: string) {
  return crypto.createHmac('sha256', secret()).update(`${phone}:${code}`).digest('hex');
}

function hashesEqual(left: unknown, right: unknown) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

let database: MysqlConn | undefined;

async function ensureAuthDb() {
  return await db();
}

async function db() {
  if (database) return database;
  const conn = openMysql();
  await conn.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(64) PRIMARY KEY,
      phone VARCHAR(32) UNIQUE,
      email VARCHAR(255) UNIQUE,
      password_hash VARCHAR(255),
      created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS otp_codes (
      phone VARCHAR(32) PRIMARY KEY,
      code_hash VARCHAR(64) NOT NULL,
      expires_at BIGINT NOT NULL,
      created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS phone_guards (
      phone VARCHAR(32) PRIMARY KEY,
      failures INT NOT NULL,
      locked_until BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token_hash VARCHAR(64) PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL,
      expires_at BIGINT NOT NULL,
      revoked_at BIGINT,
      created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_pairs (
      code_hash VARCHAR(64) PRIMARY KEY,
      expires_at BIGINT NOT NULL,
      user_id VARCHAR(64),
      approved_at BIGINT,
      consumed_at BIGINT,
      created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS favorites (
      user_id VARCHAR(64) NOT NULL,
      imdb_id VARCHAR(16) NOT NULL,
      created_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, imdb_id)
    );
    CREATE TABLE IF NOT EXISTS progress (
      user_id VARCHAR(64) NOT NULL,
      imdb_id VARCHAR(16) NOT NULL,
      uri TEXT NOT NULL,
      source_key VARCHAR(255) NOT NULL,
      source_title VARCHAR(512) NOT NULL,
      edition VARCHAR(64) NOT NULL,
      referer TEXT,
      position DOUBLE NOT NULL,
      duration DOUBLE NOT NULL,
      episode_index INT,
      episode_count INT,
      updated_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, imdb_id)
    );
    CREATE TABLE IF NOT EXISTS rate_events (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      bucket VARCHAR(191) NOT NULL,
      at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rate_events_bucket_at ON rate_events (bucket, at);
  `);
  await migrateUsers(conn);
  await ensureProfileColumns(conn);
  database = conn;
  return database;
}

async function ensureProfileColumns(conn: MysqlConn) {
  const cols = await conn.all('PRAGMA table_info(users)');
  const names = new Set(cols.map((col: Record<string, unknown>) => String(col.name).toLowerCase()));
  if (!names.has('display_name')) await conn.exec('ALTER TABLE users ADD COLUMN display_name VARCHAR(120)');
  if (!names.has('age')) await conn.exec('ALTER TABLE users ADD COLUMN age INT');
  if (!names.has('favorite_genre')) await conn.exec('ALTER TABLE users ADD COLUMN favorite_genre TEXT');
  else await conn.exec('ALTER TABLE users MODIFY COLUMN favorite_genre TEXT');
  if (!names.has('favorite_ids')) await conn.exec('ALTER TABLE users ADD COLUMN favorite_ids TEXT');
}

async function migrateUsers(conn: MysqlConn) {
  const cols = await conn.all('PRAGMA table_info(users)');
  const phone = cols.find((col: any) => String(col.name).toLowerCase() === 'phone');
  const hasEmail = cols.some((col: any) => String(col.name).toLowerCase() === 'email');
  const hasHash = cols.some((col: any) => String(col.name).toLowerCase() === 'password_hash');
  if (phone && Number(phone.notnull) === 1) {
    await conn.exec('BEGIN IMMEDIATE');
    try {
      await conn.exec(`
        CREATE TABLE users_next (
          id VARCHAR(64) PRIMARY KEY,
          phone VARCHAR(32) UNIQUE,
          email VARCHAR(255) UNIQUE,
          password_hash VARCHAR(255),
          created_at BIGINT NOT NULL
        );
      `);
      await conn.exec(
        `INSERT INTO users_next (id, phone, email, password_hash, created_at)
         SELECT id, NULLIF(phone, ''), ${hasEmail ? 'email' : 'NULL'}, ${hasHash ? 'password_hash' : 'NULL'}, created_at
         FROM users`,
      );
      await conn.exec('DROP TABLE users');
      await conn.exec('ALTER TABLE users_next RENAME TO users');
      await conn.exec('COMMIT');
    } catch (err: any) {
      try {
        await conn.exec('ROLLBACK');
      } catch {
        
      }
      throw err;
    }
    return;
  }
  if (!hasEmail) await conn.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!hasHash) await conn.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  await conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email)');
}

let dummyPasswordHash = '';

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password: string, stored: unknown) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (!salt.length || !expected.length) return false;
  const hash = crypto.scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });
  if (hash.length !== expected.length) return false;
  return crypto.timingSafeEqual(hash, expected);
}

async function countBucket(bucket: string, since: string | number) {
  const row =await (await db()).get('SELECT COUNT(*) AS n FROM rate_events WHERE bucket = ? AND at >= ?', bucket, since);
  return row ? Number(row.n) : 0;
}

async function reserve(buckets: Array<{ key: string; windowMs: number; max: number }>) {
  const now = Date.now();
  const conn = await db();
  await conn.exec('BEGIN IMMEDIATE');
  try {
    await conn.run('DELETE FROM rate_events WHERE at < ?', now - 2 * 24 * 60 * 60 * 1000);
    for (const bucket of buckets) {
      if (await countBucket(bucket.key, now - bucket.windowMs) >= bucket.max) {
        await conn.exec('ROLLBACK');
        return false;
      }
    }
    const insert = await conn.prepare('INSERT INTO rate_events (bucket, at) VALUES (?, ?)');
    for (const bucket of buckets) await insert.run(bucket.key, now);
    await conn.exec('COMMIT');
    return true;
  } catch (err: any) {
    try {
      await conn.exec('ROLLBACK');
    } catch {
      
    }
    throw err;
  }
}

async function reserveSms(phone: string, ip: string) {
  return await reserve([
    { key: `sms:phone:${phone}:60`, windowMs: 60_000, max: 1 },
    { key: `sms:phone:${phone}:3600`, windowMs: 3_600_000, max: 5 },
    { key: `sms:phone:${phone}:86400`, windowMs: 86_400_000, max: 10 },
    { key: `sms:ip:${ip}:60`, windowMs: 60_000, max: 5 },
    { key: `sms:ip:${ip}:3600`, windowMs: 3_600_000, max: 30 },
    { key: 'sms:global:60', windowMs: 60_000, max: 30 },
  ]);
}

async function reserveOtpProbe(ip: string) {
  return await reserve([
    { key: `sms:ip:${ip}:60`, windowMs: 60_000, max: 5 },
    { key: `sms:ip:${ip}:3600`, windowMs: 3_600_000, max: 30 },
  ]);
}

async function reserveRegister(ip: string) {
  return await reserve([{ key: `register:ip:${ip}:3600`, windowMs: 3_600_000, max: 10 }]);
}

async function loginBlocked(email: string, ip: string) {
  const now = Date.now();
  return (
    await countBucket(`login:fail:${email}`, now - 900_000) >= 8 ||
    await countBucket(`login:fail:ip:${ip}`, now - 900_000) >= 30
  );
}

async function recordLoginFailure(email: string, ip: string) {
  const now = Date.now();
  const insert =await (await db()).prepare('INSERT INTO rate_events (bucket, at) VALUES (?, ?)');
  await insert.run(`login:fail:${email}`, now);
  await insert.run(`login:fail:ip:${ip}`, now);
}

async function reservePair(ip: string) {
  return await reserve([{ key: `pair:ip:${ip}:60`, windowMs: 60_000, max: 10 }]);
}

async function reservePairPoll(ip: string) {
  return await reserve([{ key: `pair:poll:${ip}:60`, windowMs: 60_000, max: 90 }]);
}

async function reservePairApprove(ip: string, userId: string) {
  return await reserve([
    { key: `pair:approve:ip:${ip}:60`, windowMs: 60_000, max: 15 },
    { key: `pair:approve:user:${userId}:3600`, windowMs: 3_600_000, max: 40 },
  ]);
}

function makeOtpCode() {
  return String(crypto.randomInt(0, 100_000)).padStart(5, '0');
}

async function saveOtp(phone: string, code: string) {
  const now = Date.now();
 await (await db()).run(`INSERT INTO otp_codes (phone, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         created_at = excluded.created_at`, phone, hashOtp(phone, code), now + OTP_TTL_MS, now);
}

async function phoneLocked(phone: string) {
  const guard =await (await db()).get('SELECT locked_until FROM phone_guards WHERE phone = ?', phone);
  return Boolean(guard && Number(guard.locked_until) > Date.now());
}

async function registerOtpFailure(phone: string) {
  const now = Date.now();
  const guard =await (await db()).get('SELECT failures, locked_until FROM phone_guards WHERE phone = ?', phone);
  const failures = (guard ? Number(guard.failures) : 0) + 1;
  const lockedUntil = failures >= MAX_OTP_FAILURES ? now + LOCK_MS : 0;
 await (await db()).run(`INSERT INTO phone_guards (phone, failures, locked_until)
       VALUES (?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET
         failures = excluded.failures,
         locked_until = excluded.locked_until`, phone, lockedUntil ? 0 : failures, lockedUntil);
  if (lockedUntil)await (await db()).run('DELETE FROM otp_codes WHERE phone = ?', phone);
  return lockedUntil;
}

async function clearOtpFailure(phone: string) {
 await (await db()).run(`INSERT INTO phone_guards (phone, failures, locked_until)
       VALUES (?, 0, 0)
       ON CONFLICT(phone) DO UPDATE SET failures = 0, locked_until = 0`, phone);
 await (await db()).run('DELETE FROM otp_codes WHERE phone = ?', phone);
}

async function checkOtp(phone: string, code: string) {
  if (await phoneLocked(phone)) return { status: 'locked' };
  const row =await (await db()).get('SELECT code_hash, expires_at FROM otp_codes WHERE phone = ?', phone);
  const presented = hashOtp(phone, code);
  const stored = row ? row.code_hash : hashOtp(phone, '00000');
  const match = hashesEqual(stored, presented) && row && Number(row.expires_at) > Date.now();
  if (!match) {
    const lockedUntil = await registerOtpFailure(phone);
    return lockedUntil ? { status: 'locked' } : { status: 'invalid' };
  }
  await clearOtpFailure(phone);
  return { status: 'ok' };
}

async function upsertUser(phone: string) {
  const existing =await (await db()).get('SELECT id FROM users WHERE phone = ?', phone);
  if (existing) return existing.id;
  const id = crypto.randomUUID();
 await (await db()).run('INSERT INTO users (id, phone, created_at) VALUES (?, ?, ?)', id, phone, Date.now());
  return id;
}

async function createAccount(email: string, password: string) {
  const existing =await (await db()).get('SELECT id FROM users WHERE email = ?', email);
  if (existing) return { status: 'exists' };
  const id = crypto.randomUUID();
  try {
   await (await db()).run('INSERT INTO users (id, phone, email, password_hash, created_at) VALUES (?, NULL, ?, ?, ?)', id, email, hashPassword(password), Date.now());
  } catch (err: any) {
    if (String(err && err.message).includes('UNIQUE')) return { status: 'exists' };
    throw err;
  }
  return { status: 'ok', id };
}

async function authenticate(email: string, password: string) {
  if (!dummyPasswordHash) dummyPasswordHash = hashPassword('not-a-real-password');
  const user =await (await db()).get('SELECT id, password_hash FROM users WHERE email = ?', email);
  const ok = verifyPassword(password, user && user.password_hash ? user.password_hash : dummyPasswordHash);
  if (!user || !user.password_hash || !ok) return null;
  return String(user.id);
}

async function saveRefresh(userId: string) {
  const token = randomToken();
  const now = Date.now();
 await (await db()).run(`INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, NULL, ?)`, sha256(token), userId, now + REFRESH_TTL_MS, now);
  return token;
}

async function rotateRefresh(rawToken: string) {
  const hash = sha256(rawToken);
  const row =await (await db()).get('SELECT user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?', hash);
  if (!row) return null;
  const now = Date.now();
  if (row.revoked_at) {
   await (await db()).run('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now, row.user_id);
    return null;
  }
  if (Number(row.expires_at) < now) return null;
  const next = randomToken();
  const conn = await db();
  await conn.exec('BEGIN IMMEDIATE');
  try {
    const updated = await conn.run('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', now, hash);
    if (!updated.changes) {
      await conn.exec('ROLLBACK');
      return null;
    }
    await conn.run(`INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, NULL, ?)`, sha256(next), row.user_id, now + REFRESH_TTL_MS, now);
    await conn.exec('COMMIT');
  } catch (err: any) {
    try {
      await conn.exec('ROLLBACK');
    } catch {
      
    }
    throw err;
  }
  return { token: next, userId: row.user_id };
}

async function revokeRefresh(rawToken: string) {
  if (!rawToken) return;
 await (await db()).run('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', Date.now(), sha256(rawToken));
}

async function createPair() {
  const now = Date.now();
  const conn = await db();
  await conn.exec('BEGIN IMMEDIATE');
  try {
    await conn.run('DELETE FROM device_pairs WHERE expires_at < ? OR consumed_at IS NOT NULL', now);
    const taken = await conn.prepare('SELECT 1 AS n FROM device_pairs WHERE code_hash = ?');
    const insert = await conn.prepare(`INSERT INTO device_pairs (code_hash, expires_at, user_id, approved_at, consumed_at, created_at)
       VALUES (?, ?, NULL, NULL, NULL, ?)`);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const hash = sha256(code);
      if (await taken.get(hash)) continue;
      await insert.run(hash, now + PAIR_TTL_MS, now);
      await conn.exec('COMMIT');
      return { code, expiresAt: now + PAIR_TTL_MS };
    }
    await conn.exec('ROLLBACK');
    return null;
  } catch (err: any) {
    try {
      await conn.exec('ROLLBACK');
    } catch {
      
    }
    throw err;
  }
}

async function approvePair(code: string, userId: string) {
  const now = Date.now();
  const updated =await (await db()).run(`UPDATE device_pairs
       SET user_id = ?, approved_at = ?
       WHERE code_hash = ?
         AND approved_at IS NULL
         AND consumed_at IS NULL
         AND expires_at >= ?`, userId, now, sha256(code), now);
  return updated.changes === 1;
}

async function consumePair(code: string) {
  const hash = sha256(code);
  const row =await (await db()).get('SELECT user_id, expires_at, approved_at, consumed_at FROM device_pairs WHERE code_hash = ?', hash);
  if (!row) return { status: 'expired' };
  const now = Date.now();
  if (row.consumed_at || Number(row.expires_at) < now) return { status: 'expired' };
  if (!row.approved_at || !row.user_id) return { status: 'pending' };
  const updated =await (await db()).run(`UPDATE device_pairs
       SET consumed_at = ?
       WHERE code_hash = ? AND consumed_at IS NULL AND approved_at IS NOT NULL AND expires_at >= ?`, now, hash, now);
  if (!updated.changes) return { status: 'expired' };
  return { status: 'ok', userId: row.user_id };
}

async function listProgress(userId: string) {
  return await (await db()).all(`SELECT imdb_id, uri, source_key, source_title, edition, referer,
              position, duration, episode_index, episode_count, updated_at
       FROM progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30`, userId);
}

async function saveProgress(userId: string, entry: Record<string, unknown>) {
 await (await db()).run(`INSERT INTO progress (
         user_id, imdb_id, uri, source_key, source_title, edition, referer,
         position, duration, episode_index, episode_count, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, imdb_id) DO UPDATE SET
         uri = excluded.uri,
         source_key = excluded.source_key,
         source_title = excluded.source_title,
         edition = excluded.edition,
         referer = excluded.referer,
         position = excluded.position,
         duration = excluded.duration,
         episode_index = excluded.episode_index,
         episode_count = excluded.episode_count,
         updated_at = excluded.updated_at`, userId,
      entry.imdbId,
      entry.uri,
      entry.key,
      entry.sourceTitle,
      entry.edition,
      entry.referer,
      entry.position,
      entry.duration,
      entry.episodeIndex,
      entry.episodeCount,
      entry.updatedAt,);
}

async function deleteProgress(userId: string, imdbId: string) {
 await (await db()).run('DELETE FROM progress WHERE user_id = ? AND imdb_id = ?', userId, imdbId);
}

async function listFavorites(userId: string) {
  return await (await db()).all(`SELECT imdb_id, created_at FROM favorites
       WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`, userId);
}

async function saveFavorite(userId: string, imdbId: string) {
  const conn = await db();
  const existing = await conn.get('SELECT 1 AS n FROM favorites WHERE user_id = ? AND imdb_id = ?', userId, imdbId);
  if (existing) return true;
  const count = await conn.get('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?', userId);
  if (count && Number(count.n) >= 500) return false;
  await conn.run('INSERT INTO favorites (user_id, imdb_id, created_at) VALUES (?, ?, ?)', userId, imdbId, Date.now());
  return true;
}

async function deleteFavorite(userId: string, imdbId: string) {
 await (await db()).run('DELETE FROM favorites WHERE user_id = ? AND imdb_id = ?', userId, imdbId);
}

function parseFavoriteIds(raw: unknown) {
  if (typeof raw !== 'string' || !raw.trim()) return [] as string[];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids: string[] = [];
    for (const value of parsed) {
      const id = typeof value === 'string' ? value.trim() : '';
      if (!/^tt\d{5,}$/i.test(id) || ids.includes(id)) continue;
      ids.push(id);
      if (ids.length >= 5) break;
    }
    return ids;
  } catch {
    return [];
  }
}

function cleanGenre(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 64);
}

function parseFavoriteGenres(raw: unknown) {
  if (typeof raw !== 'string' || !raw.trim()) return [] as string[];
  const text = raw.trim();
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      const genres: string[] = [];
      for (const value of parsed) {
        const genre = cleanGenre(value);
        if (!genre || genres.includes(genre)) continue;
        genres.push(genre);
        if (genres.length >= 5) break;
      }
      return genres;
    }
  } catch {
    const genre = cleanGenre(text);
    return genre ? [genre] : [];
  }
  const genre = cleanGenre(text);
  return genre ? [genre] : [];
}

async function getUser(userId: string) {
  return await (await db()).get(
    'SELECT id, email, phone, display_name FROM users WHERE id = ?',
    userId,
  );
}

async function getProfile(userId: string) {
  const row = await (await db()).get(
    'SELECT display_name, age, favorite_genre, favorite_ids FROM users WHERE id = ?',
    userId,
  );
  if (!row) return null;
  const age = Number(row.age);
  return {
    name: typeof row.display_name === 'string' ? row.display_name : '',
    age: Number.isInteger(age) && age > 0 ? age : null,
    favoriteGenres: parseFavoriteGenres(row.favorite_genre),
    favoriteIds: parseFavoriteIds(row.favorite_ids),
  };
}

async function saveProfile(
  userId: string,
  profile: { name: string; age: number; favoriteGenres: string[]; favoriteIds: string[] },
) {
  await (await db()).run(
    `UPDATE users
     SET display_name = ?, age = ?, favorite_genre = ?, favorite_ids = ?
     WHERE id = ?`,
    profile.name,
    profile.age,
    JSON.stringify(profile.favoriteGenres),
    JSON.stringify(profile.favoriteIds),
    userId,
  );
  return getProfile(userId);
}

export {
  ensureAuthDb,
  reserveSms,
  reserveOtpProbe,
  reservePair,
  reservePairPoll,
  reservePairApprove,
  makeOtpCode,
  saveOtp,
  phoneLocked,
  checkOtp,
  upsertUser,
  reserveRegister,
  loginBlocked,
  recordLoginFailure,
  createAccount,
  authenticate,
  saveRefresh,
  rotateRefresh,
  revokeRefresh,
  createPair,
  approvePair,
  consumePair,
  listProgress,
  saveProgress,
  deleteProgress,
  listFavorites,
  saveFavorite,
  deleteFavorite,
  getUser,
  getProfile,
  saveProfile,
};
