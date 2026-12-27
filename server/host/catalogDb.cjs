const fs = require('fs');
const path = require('path');
const { openMysql } = require('./mysqlDb.cjs');

const IMAGE_BASE = 'https://image.tmdb.org/t/p/';

function catalogDataDir() {
  const configured = process.env.CATALOG_DB_PATH;
  if (configured) {
    const resolved = path.resolve(configured);
    return resolved.endsWith('.sqlite') ? path.dirname(resolved) : resolved;
  }
  return path.resolve(__dirname, '..', 'private');
}

function catalogLockPath() {
  return path.join(catalogDataDir(), 'catalog.lock');
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS items (
    imdb_id VARCHAR(16) PRIMARY KEY NOT NULL,
    type VARCHAR(32) NOT NULL,
    title VARCHAR(512) NOT NULL,
    title_fa VARCHAR(512),
    year INT,
    imdb_rating DOUBLE,
    imdb_votes BIGINT,
    search_key TEXT NOT NULL,
    sources_json LONGTEXT NOT NULL,
    sort_index INT NOT NULL,
    fresh_at VARCHAR(40),
    fresh_season INT,
    added_at VARCHAR(40),
    updated_at VARCHAR(40)
  );
  CREATE TABLE IF NOT EXISTS title_meta (
    imdb_id VARCHAR(16) PRIMARY KEY NOT NULL,
    tmdb_id INT,
    media_type VARCHAR(32),
    overview_fa LONGTEXT,
    overview_en LONGTEXT,
    runtime INT,
    genres_json LONGTEXT,
    director_json LONGTEXT,
    cast_json LONGTEXT,
    poster_path VARCHAR(512),
    poster_url VARCHAR(2048),
    backdrop_path VARCHAR(512),
    fetched_at BIGINT,
    status VARCHAR(32) NOT NULL,
    released_on VARCHAR(40),
    latest_season INT,
    original_language VARCHAR(16)
  );
  CREATE TABLE IF NOT EXISTS catalog_state (
    \`key\` VARCHAR(64) PRIMARY KEY NOT NULL,
    value LONGTEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS items_sort ON items(sort_index);
  CREATE TABLE IF NOT EXISTS folder_episodes (
    folder_url VARCHAR(768) PRIMARY KEY NOT NULL,
    episodes_json LONGTEXT NOT NULL,
    episode_count INT NOT NULL,
    fetched_at BIGINT NOT NULL,
    status VARCHAR(32) NOT NULL
  );
  CREATE TABLE IF NOT EXISTS people (
    name VARCHAR(512) PRIMARY KEY NOT NULL,
    tmdb_id INT,
    profile_path VARCHAR(512),
    photo_url VARCHAR(2048),
    biography LONGTEXT,
    fetched_at BIGINT
  );
`;

let catalog;

function openCatalogDb() {
  if (catalog) return catalog;
  const db = openMysql();
  db.exec(SCHEMA);
  const columns = db.prepare('PRAGMA table_info(title_meta)').all();
  const names = new Set(columns.map((column) => String(column.name).toLowerCase()));
  if (!names.has('released_on')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN released_on VARCHAR(40)');
  }
  if (!names.has('latest_season')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN latest_season INT');
  }
  if (!names.has('original_language')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN original_language VARCHAR(16)');
  }
  if (!names.has('poster_url')) {
    db.exec('ALTER TABLE title_meta ADD COLUMN poster_url VARCHAR(2048)');
  }
  const peopleColumns = db.prepare('PRAGMA table_info(people)').all();
  const peopleNames = new Set(peopleColumns.map((column) => String(column.name).toLowerCase()));
  if (!peopleNames.has('photo_url')) {
    db.exec('ALTER TABLE people ADD COLUMN photo_url VARCHAR(2048)');
  }
  const itemColumns = db.prepare('PRAGMA table_info(items)').all();
  const itemNames = new Set(itemColumns.map((column) => String(column.name).toLowerCase()));
  if (!itemNames.has('fresh_at')) {
    db.exec('ALTER TABLE items ADD COLUMN fresh_at VARCHAR(40)');
  }
  if (!itemNames.has('fresh_season')) {
    db.exec('ALTER TABLE items ADD COLUMN fresh_season INT');
  }
  if (!itemNames.has('added_at')) {
    db.exec('ALTER TABLE items ADD COLUMN added_at VARCHAR(40)');
  }
  if (!itemNames.has('updated_at')) {
    db.exec('ALTER TABLE items ADD COLUMN updated_at VARCHAR(40)');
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
  catalog = db;
  return catalog;
}

function getState(db, key) {
  const row = db.prepare('SELECT value FROM catalog_state WHERE `key` = ?').get(key);
  return row ? row.value : null;
}

function setState(db, key, value) {
  db.prepare(
    'INSERT INTO catalog_state (`key`, value) VALUES (?, ?) ON CONFLICT(`key`) DO UPDATE SET value = excluded.value',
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
    console.log('[catalog-lock] ignored SIGINT');
  });
  process.on('SIGTERM', () => {
    console.log('[catalog-lock] ignored SIGTERM');
  });
  return release;
}

module.exports = {
  IMAGE_BASE,
  catalogDataDir,
  openCatalogDb,
  getState,
  setState,
  posterUrl,
  backdropUrl,
  profileUrl,
  acquireCatalogLock,
};
