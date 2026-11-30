/**
 * Shared SQLite catalog. Writer: update-catalog.cjs. Reader: catalogApi.cjs.
 * node:sqlite needs Node 22+.
 */

const fs = require('fs');
const path = require('path');

const IMAGE_BASE = 'https://image.tmdb.org/t/p/';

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

function loadSqlite() {
  silenceSqliteWarning();
  return require('node:sqlite');
}

function catalogDbPath() {
  if (process.env.CATALOG_DB_PATH) {
    return path.resolve(process.env.CATALOG_DB_PATH);
  }
  return path.resolve(__dirname, '..', 'private', 'catalog.sqlite');
}

function catalogLockPath() {
  return `${catalogDbPath()}.lock`;
}

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS items (
    imdb_id TEXT PRIMARY KEY NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    title_fa TEXT,
    year INTEGER,
    imdb_rating REAL,
    imdb_votes INTEGER,
    search_key TEXT NOT NULL,
    sources_json TEXT NOT NULL,
    sort_index INTEGER NOT NULL,
    fresh_at TEXT,
    fresh_season INTEGER,
    added_at TEXT,
    updated_at TEXT
  );
  CREATE TABLE IF NOT EXISTS title_meta (
    imdb_id TEXT PRIMARY KEY NOT NULL,
    tmdb_id INTEGER,
    media_type TEXT,
    overview_fa TEXT,
    overview_en TEXT,
    runtime INTEGER,
    genres_json TEXT,
    director_json TEXT,
    cast_json TEXT,
    poster_path TEXT,
    backdrop_path TEXT,
    fetched_at INTEGER,
    status TEXT NOT NULL,
    released_on TEXT,
    latest_season INTEGER
  );
  CREATE TABLE IF NOT EXISTS catalog_state (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS items_sort ON items(sort_index);
  CREATE TABLE IF NOT EXISTS folder_episodes (
    folder_url TEXT PRIMARY KEY NOT NULL,
    episodes_json TEXT NOT NULL,
    episode_count INTEGER NOT NULL,
    fetched_at INTEGER NOT NULL,
    status TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS people (
    name TEXT PRIMARY KEY NOT NULL,
    tmdb_id INTEGER,
    profile_path TEXT,
    biography TEXT,
    fetched_at INTEGER
  );
`;

function openCatalogDb({ readOnly = false } = {}) {
  const { DatabaseSync } = loadSqlite();
  const file = catalogDbPath();
  if (readOnly) {
    if (!fs.existsSync(file)) return null;
    return new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec(SCHEMA);
  const columns = db.prepare('PRAGMA table_info(title_meta)').all();
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('released_on')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN released_on TEXT');
  }
  if (!names.has('latest_season')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN latest_season INTEGER');
  }
  if (!names.has('original_language')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN original_language TEXT');
  }
  const itemColumns = db.prepare('PRAGMA table_info(items)').all();
  const itemNames = new Set(itemColumns.map((column) => column.name));
  if (!itemNames.has('fresh_at')) {
    db.exec('ALTER TABLE items ADD COLUMN fresh_at TEXT');
  }
  if (!itemNames.has('fresh_season')) {
    db.exec('ALTER TABLE items ADD COLUMN fresh_season INTEGER');
  }
  if (!itemNames.has('added_at')) {
    db.exec('ALTER TABLE items ADD COLUMN added_at TEXT');
  }
  if (!itemNames.has('updated_at')) {
    db.exec('ALTER TABLE items ADD COLUMN updated_at TEXT');
  }
  const unstamped = db
    .prepare(
      'SELECT COUNT(*) AS count FROM items WHERE added_at IS NULL OR updated_at IS NULL',
    )
    .get();
  if (unstamped && unstamped.count > 0) {
    const stampedAt = new Date().toISOString();
    db.prepare(
      `UPDATE items
       SET added_at = COALESCE(added_at, ?),
           updated_at = COALESCE(updated_at, ?)
       WHERE added_at IS NULL OR updated_at IS NULL`,
    ).run(stampedAt, stampedAt);
  }
  return db;
}

function getState(db, key) {
  const row = db.prepare('SELECT value FROM catalog_state WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setState(db, key, value) {
  db.prepare(
    'INSERT INTO catalog_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

function imageUrl(filePath, size) {
  if (!filePath || typeof filePath !== 'string') return null;
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const suffix = filePath.startsWith('/') ? filePath : `/${filePath}`;
  return `${IMAGE_BASE}${size}${suffix}`;
}

function posterUrl(filePath) {
  return imageUrl(filePath, 'w342');
}

function backdropUrl(filePath) {
  return imageUrl(filePath, 'w780');
}

function profileUrl(filePath) {
  return imageUrl(filePath, 'w185');
}

function pidAlive(pid) {
  if (!pid || !Number.isFinite(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireCatalogLock() {
  const lockPath = catalogLockPath();
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  let fd;
  try {
    fd = fs.openSync(lockPath, 'wx');
  } catch (err) {
    if (!err || err.code !== 'EEXIST') throw err;
    let existing = 0;
    try {
      existing = Number(fs.readFileSync(lockPath, 'utf8'));
    } catch {
      existing = 0;
    }
    if (pidAlive(existing)) {
      console.log('[update-catalog] already running');
      process.exit(0);
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      console.log('[update-catalog] already running');
      process.exit(0);
    }
    return acquireCatalogLock();
  }
  fs.writeSync(fd, String(process.pid));
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      fs.closeSync(fd);
    } catch {
      // already closed
    }
    try {
      const current = Number(fs.readFileSync(lockPath, 'utf8'));
      if (current === process.pid) fs.unlinkSync(lockPath);
    } catch {
      // lock file already gone
    }
  };
  process.on('exit', release);
  process.on('SIGINT', () => {
    release();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    release();
    process.exit(143);
  });
  return release;
}

module.exports = {
  IMAGE_BASE,
  catalogDbPath,
  openCatalogDb,
  getState,
  setState,
  posterUrl,
  backdropUrl,
  profileUrl,
  acquireCatalogLock,
};
