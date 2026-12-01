const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const OTP_TTL_MS = 2 * 60 * 1000;
const PAIR_TTL_MS = 2 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_OTP_FAILURES = 5;

function silenceSqliteWarning() {
  if (process.__dmovieSqliteWarningPatched) return;
  process.__dmovieSqliteWarningPatched = true;
  const emit = process.emitWarning;
  process.emitWarning = function patched(warning, type, code, ctor) {
    const name = typeof warning === 'string' ? type : warning && warning.name;
    const message =
      typeof warning === 'string' ? warning : (warning && warning.message) || '';
    if (name === 'ExperimentalWarning' && String(message).includes('SQLite')) {
      return;
    }
    return emit.call(process, warning, type, code, ctor);
  };
}

function authDbPath() {
  if (process.env.AUTH_DB_PATH) return path.resolve(process.env.AUTH_DB_PATH);
  return path.resolve(__dirname, '..', 'private', 'auth.sqlite');
}

function secret() {
  const fromEnv = process.env.AUTH_SECRET;
  if (typeof fromEnv === 'string' && fromEnv.trim().length >= 16) return fromEnv.trim();
  const file = path.resolve(__dirname, '..', 'private', 'auth.secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return existing;
  } catch {
    /* created below */
  }
  const created = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, created, { mode: 0o600 });
  return created;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashOtp(phone, code) {
  return crypto.createHmac('sha256', secret()).update(`${phone}:${code}`).digest('hex');
}

function hashesEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

let database;

function db() {
  if (database) return database;
  silenceSqliteWarning();
  const { DatabaseSync } = require('node:sqlite');
  const file = authDbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  database = new DatabaseSync(file);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS otp_codes (
      phone TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS phone_guards (
      phone TEXT PRIMARY KEY,
      failures INTEGER NOT NULL,
      locked_until INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_pairs (
      code_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      user_id TEXT,
      approved_at INTEGER,
      consumed_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL,
      imdb_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, imdb_id)
    );
    CREATE TABLE IF NOT EXISTS progress (
      user_id TEXT NOT NULL,
      imdb_id TEXT NOT NULL,
      uri TEXT NOT NULL,
      source_key TEXT NOT NULL,
      source_title TEXT NOT NULL,
      edition TEXT NOT NULL,
      referer TEXT,
      position REAL NOT NULL,
      duration REAL NOT NULL,
      episode_index INTEGER,
      episode_count INTEGER,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, imdb_id)
    );
    CREATE TABLE IF NOT EXISTS rate_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bucket TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rate_events_bucket_at ON rate_events (bucket, at);
  `);
  return database;
}

function countBucket(bucket, since) {
  const row = db()
    .prepare('SELECT COUNT(*) AS n FROM rate_events WHERE bucket = ? AND at >= ?')
    .get(bucket, since);
  return row ? Number(row.n) : 0;
}

function reserve(buckets) {
  const now = Date.now();
  const conn = db();
  conn.exec('BEGIN IMMEDIATE');
  try {
    conn.prepare('DELETE FROM rate_events WHERE at < ?').run(now - 2 * 24 * 60 * 60 * 1000);
    for (const bucket of buckets) {
      if (countBucket(bucket.key, now - bucket.windowMs) >= bucket.max) {
        conn.exec('ROLLBACK');
        return false;
      }
    }
    const insert = conn.prepare('INSERT INTO rate_events (bucket, at) VALUES (?, ?)');
    for (const bucket of buckets) insert.run(bucket.key, now);
    conn.exec('COMMIT');
    return true;
  } catch (err) {
    try {
      conn.exec('ROLLBACK');
    } catch {
      /* already closed */
    }
    throw err;
  }
}

function reserveSms(phone, ip) {
  return reserve([
    { key: `sms:phone:${phone}:60`, windowMs: 60_000, max: 1 },
    { key: `sms:phone:${phone}:3600`, windowMs: 3_600_000, max: 5 },
    { key: `sms:phone:${phone}:86400`, windowMs: 86_400_000, max: 10 },
    { key: `sms:ip:${ip}:60`, windowMs: 60_000, max: 5 },
    { key: `sms:ip:${ip}:3600`, windowMs: 3_600_000, max: 30 },
    { key: 'sms:global:60', windowMs: 60_000, max: 30 },
  ]);
}

function reserveOtpProbe(ip) {
  return reserve([
    { key: `sms:ip:${ip}:60`, windowMs: 60_000, max: 5 },
    { key: `sms:ip:${ip}:3600`, windowMs: 3_600_000, max: 30 },
  ]);
}

function reservePair(ip) {
  return reserve([{ key: `pair:ip:${ip}:60`, windowMs: 60_000, max: 10 }]);
}

function reservePairPoll(ip) {
  return reserve([{ key: `pair:poll:${ip}:60`, windowMs: 60_000, max: 90 }]);
}

function reservePairApprove(ip, userId) {
  return reserve([
    { key: `pair:approve:ip:${ip}:60`, windowMs: 60_000, max: 15 },
    { key: `pair:approve:user:${userId}:3600`, windowMs: 3_600_000, max: 40 },
  ]);
}

function makeOtpCode() {
  return String(crypto.randomInt(0, 100_000)).padStart(5, '0');
}

function saveOtp(phone, code) {
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO otp_codes (phone, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         created_at = excluded.created_at`,
    )
    .run(phone, hashOtp(phone, code), now + OTP_TTL_MS, now);
}

function phoneLocked(phone) {
  const guard = db()
    .prepare('SELECT locked_until FROM phone_guards WHERE phone = ?')
    .get(phone);
  return Boolean(guard && Number(guard.locked_until) > Date.now());
}

function registerOtpFailure(phone) {
  const now = Date.now();
  const guard = db()
    .prepare('SELECT failures, locked_until FROM phone_guards WHERE phone = ?')
    .get(phone);
  const failures = (guard ? Number(guard.failures) : 0) + 1;
  const lockedUntil = failures >= MAX_OTP_FAILURES ? now + LOCK_MS : 0;
  db()
    .prepare(
      `INSERT INTO phone_guards (phone, failures, locked_until)
       VALUES (?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET
         failures = excluded.failures,
         locked_until = excluded.locked_until`,
    )
    .run(phone, lockedUntil ? 0 : failures, lockedUntil);
  if (lockedUntil) db().prepare('DELETE FROM otp_codes WHERE phone = ?').run(phone);
  return lockedUntil;
}

function clearOtpFailure(phone) {
  db()
    .prepare(
      `INSERT INTO phone_guards (phone, failures, locked_until)
       VALUES (?, 0, 0)
       ON CONFLICT(phone) DO UPDATE SET failures = 0, locked_until = 0`,
    )
    .run(phone);
  db().prepare('DELETE FROM otp_codes WHERE phone = ?').run(phone);
}

function checkOtp(phone, code) {
  if (phoneLocked(phone)) return { status: 'locked' };
  const row = db()
    .prepare('SELECT code_hash, expires_at FROM otp_codes WHERE phone = ?')
    .get(phone);
  const presented = hashOtp(phone, code);
  const stored = row ? row.code_hash : hashOtp(phone, '00000');
  const match = hashesEqual(stored, presented) && row && Number(row.expires_at) > Date.now();
  if (!match) {
    const lockedUntil = registerOtpFailure(phone);
    return lockedUntil ? { status: 'locked' } : { status: 'invalid' };
  }
  clearOtpFailure(phone);
  return { status: 'ok' };
}

function upsertUser(phone) {
  const existing = db().prepare('SELECT id FROM users WHERE phone = ?').get(phone);
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  db().prepare('INSERT INTO users (id, phone, created_at) VALUES (?, ?, ?)').run(id, phone, Date.now());
  return id;
}

function saveRefresh(userId) {
  const token = randomToken();
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, NULL, ?)`,
    )
    .run(sha256(token), userId, now + REFRESH_TTL_MS, now);
  return token;
}

function rotateRefresh(rawToken) {
  const hash = sha256(rawToken);
  const row = db()
    .prepare('SELECT user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?')
    .get(hash);
  if (!row) return null;
  const now = Date.now();
  if (row.revoked_at) {
    db()
      .prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      )
      .run(now, row.user_id);
    return null;
  }
  if (Number(row.expires_at) < now) return null;
  const next = randomToken();
  const conn = db();
  conn.exec('BEGIN IMMEDIATE');
  try {
    const updated = conn
      .prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
      )
      .run(now, hash);
    if (!updated.changes) {
      conn.exec('ROLLBACK');
      return null;
    }
    conn
      .prepare(
        `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, NULL, ?)`,
      )
      .run(sha256(next), row.user_id, now + REFRESH_TTL_MS, now);
    conn.exec('COMMIT');
  } catch (err) {
    try {
      conn.exec('ROLLBACK');
    } catch {
      /* already closed */
    }
    throw err;
  }
  return { token: next, userId: row.user_id };
}

function revokeRefresh(rawToken) {
  if (!rawToken) return;
  db()
    .prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
    .run(Date.now(), sha256(rawToken));
}

function createPair() {
  const now = Date.now();
  const conn = db();
  conn.exec('BEGIN IMMEDIATE');
  try {
    conn.prepare('DELETE FROM device_pairs WHERE expires_at < ? OR consumed_at IS NOT NULL').run(now);
    const taken = conn.prepare('SELECT 1 AS n FROM device_pairs WHERE code_hash = ?');
    const insert = conn.prepare(
      `INSERT INTO device_pairs (code_hash, expires_at, user_id, approved_at, consumed_at, created_at)
       VALUES (?, ?, NULL, NULL, NULL, ?)`,
    );
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const hash = sha256(code);
      if (taken.get(hash)) continue;
      insert.run(hash, now + PAIR_TTL_MS, now);
      conn.exec('COMMIT');
      return { code, expiresAt: now + PAIR_TTL_MS };
    }
    conn.exec('ROLLBACK');
    return null;
  } catch (err) {
    try {
      conn.exec('ROLLBACK');
    } catch {
      /* already closed */
    }
    throw err;
  }
}

function approvePair(code, userId) {
  const now = Date.now();
  const updated = db()
    .prepare(
      `UPDATE device_pairs
       SET user_id = ?, approved_at = ?
       WHERE code_hash = ?
         AND approved_at IS NULL
         AND consumed_at IS NULL
         AND expires_at >= ?`,
    )
    .run(userId, now, sha256(code), now);
  return updated.changes === 1;
}

function consumePair(code) {
  const hash = sha256(code);
  const row = db()
    .prepare(
      'SELECT user_id, expires_at, approved_at, consumed_at FROM device_pairs WHERE code_hash = ?',
    )
    .get(hash);
  if (!row) return { status: 'expired' };
  const now = Date.now();
  if (row.consumed_at || Number(row.expires_at) < now) return { status: 'expired' };
  if (!row.approved_at || !row.user_id) return { status: 'pending' };
  const updated = db()
    .prepare(
      `UPDATE device_pairs
       SET consumed_at = ?
       WHERE code_hash = ? AND consumed_at IS NULL AND approved_at IS NOT NULL AND expires_at >= ?`,
    )
    .run(now, hash, now);
  if (!updated.changes) return { status: 'expired' };
  return { status: 'ok', userId: row.user_id };
}

function listProgress(userId) {
  return db()
    .prepare(
      `SELECT imdb_id, uri, source_key, source_title, edition, referer,
              position, duration, episode_index, episode_count, updated_at
       FROM progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30`,
    )
    .all(userId);
}

function saveProgress(userId, entry) {
  db()
    .prepare(
      `INSERT INTO progress (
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
         updated_at = excluded.updated_at`,
    )
    .run(
      userId,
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
      entry.updatedAt,
    );
}

function deleteProgress(userId, imdbId) {
  db().prepare('DELETE FROM progress WHERE user_id = ? AND imdb_id = ?').run(userId, imdbId);
}

function listFavorites(userId) {
  return db()
    .prepare(
      `SELECT imdb_id, created_at FROM favorites
       WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`,
    )
    .all(userId);
}

function saveFavorite(userId, imdbId) {
  const conn = db();
  const existing = conn
    .prepare('SELECT 1 AS n FROM favorites WHERE user_id = ? AND imdb_id = ?')
    .get(userId, imdbId);
  if (existing) return true;
  const count = conn.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId);
  if (count && Number(count.n) >= 500) return false;
  conn
    .prepare('INSERT INTO favorites (user_id, imdb_id, created_at) VALUES (?, ?, ?)')
    .run(userId, imdbId, Date.now());
  return true;
}

function deleteFavorite(userId, imdbId) {
  db().prepare('DELETE FROM favorites WHERE user_id = ? AND imdb_id = ?').run(userId, imdbId);
}

module.exports = {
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
};
