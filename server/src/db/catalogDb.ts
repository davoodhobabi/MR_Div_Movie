import type { MysqlConn } from './mysql.type.ts';
import { openMysql } from './mysql.logical.ts';
import { catalogDataDir as resolveCatalogDataDir } from '../env.logical.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';

const IMAGE_BASE = 'https://image.tmdb.org/t/p/';

function catalogDataDir() {
  return resolveCatalogDataDir();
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

let catalog: MysqlConn | undefined;

async function openCatalogDb() {
  if (catalog) return catalog;
  const db = openMysql();
  await db.exec(SCHEMA);
  const columns = await db.all('PRAGMA table_info(title_meta)');
  const names = new Set(columns.map((column: any) => String(column.name).toLowerCase()));
  if (!names.has('released_on')) {
    await db.exec('ALTER TABLE title_meta ADD COLUMN released_on VARCHAR(40)');
  }
  if (!names.has('latest_season')) {
    await db.exec('ALTER TABLE title_meta ADD COLUMN latest_season INT');
  }
  if (!names.has('original_language')) {
    await db.exec('ALTER TABLE title_meta ADD COLUMN original_language VARCHAR(16)');
  }
  if (!names.has('poster_url')) {
    await db.exec('ALTER TABLE title_meta ADD COLUMN poster_url VARCHAR(2048)');
  }
  const peopleColumns = await db.all('PRAGMA table_info(people)');
  const peopleNames = new Set(peopleColumns.map((column: any) => String(column.name).toLowerCase()));
  if (!peopleNames.has('photo_url')) {
    await db.exec('ALTER TABLE people ADD COLUMN photo_url VARCHAR(2048)');
  }
  const itemColumns = await db.all('PRAGMA table_info(items)');
  const itemNames = new Set(itemColumns.map((column: any) => String(column.name).toLowerCase()));
  if (!itemNames.has('fresh_at')) {
    await db.exec('ALTER TABLE items ADD COLUMN fresh_at VARCHAR(40)');
  }
  if (!itemNames.has('fresh_season')) {
    await db.exec('ALTER TABLE items ADD COLUMN fresh_season INT');
  }
  if (!itemNames.has('added_at')) {
    await db.exec('ALTER TABLE items ADD COLUMN added_at VARCHAR(40)');
  }
  if (!itemNames.has('updated_at')) {
    await db.exec('ALTER TABLE items ADD COLUMN updated_at VARCHAR(40)');
  }
  const unstamped = await db.get('SELECT COUNT(*) AS count FROM items WHERE added_at IS NULL OR updated_at IS NULL');
  if (unstamped && Number(unstamped.count) > 0) {
    const stampedAt = new Date().toISOString();
    await db.run(`UPDATE items
       SET added_at = COALESCE(added_at, ?),
           updated_at = COALESCE(updated_at, ?)
       WHERE added_at IS NULL OR updated_at IS NULL`, stampedAt, stampedAt);
  }
  catalog = db;
  return catalog;
}

async function getState(db: MysqlConn, key: string) {
  const row = await db.get('SELECT value FROM catalog_state WHERE `key` = ?', key);
  return row ? row.value : null;
}

async function setState(db: MysqlConn, key: string, value: unknown) {
  await db.run('INSERT INTO catalog_state (`key`, value) VALUES (?, ?) ON CONFLICT(`key`) DO UPDATE SET value = excluded.value', key, value);
}

function imageUrl(filePath: string, size: string) {
  if (!filePath || typeof filePath !== 'string') return null;
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const suffix = filePath.startsWith('/') ? filePath : `/${filePath}`;
  return `${IMAGE_BASE}${size}${suffix}`;
}

function posterUrl(filePath: string) {
  return imageUrl(filePath, 'w342');
}

function backdropUrl(filePath: string) {
  return imageUrl(filePath, 'w780');
}

function profileUrl(filePath: string) {
  return imageUrl(filePath, 'w185');
}

function pidAlive(pid: number) {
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
  let fd: number;
  try {
    fd = fs.openSync(lockPath, 'wx');
  } catch (err: any) {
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
    }
    try {
      const current = Number(fs.readFileSync(lockPath, 'utf8'));
      if (current === process.pid) fs.unlinkSync(lockPath);
    } catch {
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

export {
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
