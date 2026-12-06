const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const OTP_TTL_MS = 2 * 60 * 1000;
const PAIR_TTL_MS = 2 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_OTP_FAILURES = 5;

const { openMysql } = require('./mysqlDb.cjs');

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

function ensureAuthDb() {
  return db();
}

function db() {
  if (database) return database;
  const conn = openMysql();
  conn.exec(`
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
  migrateUsers(conn);
  database = conn;
  return database;
}

function migrateUsers(conn) {
  const cols = conn.prepare('PRAGMA table_info(users)').all();
  const phone = cols.find((col) => String(col.name).toLowerCase() === 'phone');
  const hasEmail = cols.some((col) => String(col.name).toLowerCase() === 'email');
  const hasHash = cols.some((col) => String(col.name).toLowerCase() === 'password_hash');
  if (phone && Number(phone.notnull) === 1) {
    conn.exec('BEGIN IMMEDIATE');
    try {
      conn.exec(`
        CREATE TABLE users_next (
          id VARCHAR(64) PRIMARY KEY,
          phone VARCHAR(32) UNIQUE,
          email VARCHAR(255) UNIQUE,
          password_hash VARCHAR(255),
          created_at BIGINT NOT NULL
        );
      `);
      conn.exec(
        `INSERT INTO users_next (id, phone, email, password_hash, created_at)
         SELECT id, NULLIF(phone, ''), ${hasEmail ? 'email' : 'NULL'}, ${hasHash ? 'password_hash' : 'NULL'}, created_at
         FROM users`,
      );
      conn.exec('DROP TABLE users');
      conn.exec('ALTER TABLE users_next RENAME TO users');
      conn.exec('COMMIT');
    } catch (err) {
      try {
        conn.exec('ROLLBACK');
      } catch {
        /* already closed */
      }
      throw err;
    }
    return;
  }
  if (!hasEmail) conn.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!hasHash) conn.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email)');
}

let dummyPasswordHash = '';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (!salt.length || !expected.length) return false;
  const hash = crypto.scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });
  if (hash.length !== expected.length) return false;
  return crypto.timingSafeEqual(hash, expected);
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

function reserveRegister(ip) {
  return reserve([{ key: `register:ip:${ip}:3600`, windowMs: 3_600_000, max: 10 }]);
}

function loginBlocked(email, ip) {
  const now = Date.now();
  return (
    countBucket(`login:fail:${email}`, now - 900_000) >= 8 ||
    countBucket(`login:fail:ip:${ip}`, now - 900_000) >= 30
  );
}

function recordLoginFailure(email, ip) {
  const now = Date.now();
  const insert = db().prepare('INSERT INTO rate_events (bucket, at) VALUES (?, ?)');
  insert.run(`login:fail:${email}`, now);
  insert.run(`login:fail:ip:${ip}`, now);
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

function createAccount(email, password) {
  const existing = db().prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return { status: 'exists' };
  const id = crypto.randomUUID();
  try {
    db()
      .prepare(
        'INSERT INTO users (id, phone, email, password_hash, created_at) VALUES (?, NULL, ?, ?, ?)',
      )
      .run(id, email, hashPassword(password), Date.now());
  } catch (err) {
    if (String(err && err.message).includes('UNIQUE')) return { status: 'exists' };
    throw err;
  }
  return { status: 'ok', id };
}

function authenticate(email, password) {
  if (!dummyPasswordHash) dummyPasswordHash = hashPassword('not-a-real-password');
  const user = db().prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
  const ok = verifyPassword(password, user && user.password_hash ? user.password_hash : dummyPasswordHash);
  if (!user || !user.password_hash || !ok) return null;
  return user.id;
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
};
