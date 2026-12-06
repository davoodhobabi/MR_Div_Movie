/**
 * Fill folder_episodes from each series quality folder.
 * Resumable: a successful list is kept for 7 days unless the archive now
 * reports more episodes than we stored.
 */

const fs = require('fs');
const path = require('path');
const { catalogDataDir } = require('./catalogDb.cjs');
const { allowedFolder, fetchEpisodeList } = require('./episodeListing.cjs');

const STALE_MS = 7 * 24 * 60 * 60 * 1000;
const ERROR_RETRY_MS = 6 * 60 * 60 * 1000;
const CONCURRENCY = 4;

function log(...args) {
  console.log('[episodes]', ...args);
}

function episodeLockPath() {
  return path.join(catalogDataDir(), 'catalog.episodes.lock');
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

function acquireEpisodeLock() {
  const lockPath = episodeLockPath();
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
      log('already running');
      return null;
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      log('already running');
      return null;
    }
    return acquireEpisodeLock();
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
  return release;
}

function collectFolders(db) {
  const rows = db.prepare(`SELECT sources_json FROM items WHERE type = 'series'`).all();
  const folders = new Map();
  for (const row of rows) {
    let parsed;
    try {
      parsed = JSON.parse(row.sources_json || '{}');
    } catch {
      continue;
    }
    const seasons = Array.isArray(parsed.seasons) ? parsed.seasons : [];
    for (const season of seasons) {
      for (const option of season.options || []) {
        const folderUrl = allowedFolder(option && option.folderUrl);
        if (!folderUrl || folders.has(folderUrl)) continue;
        const expected =
          typeof option.episodeCount === 'number' && Number.isFinite(option.episodeCount)
            ? option.episodeCount
            : 0;
        folders.set(folderUrl, expected);
      }
    }
  }
  return folders;
}

function isDue(stored, expected) {
  if (!stored) return true;
  const age = Date.now() - Number(stored.fetched_at || 0);
  if (stored.status !== 'ok') return age > ERROR_RETRY_MS;
  if (expected > Number(stored.episode_count || 0)) return true;
  return age > STALE_MS;
}

async function mapPool(items, limit, worker) {
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index], index);
    }
  }
  const width = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: width }, () => run()));
}

async function crawlEpisodes(db) {
  const release = acquireEpisodeLock();
  if (!release) return { due: 0, ok: 0, empty: 0, failed: 0 };
  try {
    const folders = collectFolders(db);
    const known = db.prepare(
      'SELECT folder_url, episode_count, fetched_at, status FROM folder_episodes',
    );
    const stored = new Map(known.all().map((row) => [row.folder_url, row]));
    const due = [];
    for (const [folderUrl, expected] of folders) {
      if (isDue(stored.get(folderUrl), expected)) due.push(folderUrl);
    }
    log('folders', folders.size, 'due', due.length);
    const save = db.prepare(`
      INSERT INTO folder_episodes (folder_url, episodes_json, episode_count, fetched_at, status)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(folder_url) DO UPDATE SET
        episodes_json = excluded.episodes_json,
        episode_count = excluded.episode_count,
        fetched_at = excluded.fetched_at,
        status = excluded.status
    `);
    let ok = 0;
    let empty = 0;
    let failed = 0;
    let blocked = false;
    await mapPool(due, CONCURRENCY, async (folderUrl, index) => {
      if (blocked) return;
      let episodes = [];
      let status = 'error';
      try {
        const result = await fetchEpisodeList(folderUrl);
        if (blocked) return;
        episodes = result.episodes;
        status = result.status === 'ok' ? 'ok' : 'empty';
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message === 'IRAN_IP_REQUIRED') {
          blocked = true;
          log('stopped: these folders only answer an Iranian IP');
          return;
        }
        status = 'error';
        log('fail', folderUrl, message);
      }
      if (blocked) return;
      save.run(
        folderUrl,
        JSON.stringify(episodes),
        episodes.length,
        Date.now(),
        status,
      );
      if (status === 'ok') ok += 1;
      else if (status === 'empty') empty += 1;
      else failed += 1;
      const done = index + 1;
      if (done % 25 === 0 || done === due.length) {
        log('progress', `${done}/${due.length}`, `ok=${ok}`, `empty=${empty}`, `fail=${failed}`);
      }
    });

    if (blocked) {
      log('episode lists were not saved; run this on the Iran host');
      return { due: due.length, ok, empty, failed };
    }

    if (folders.size > 0 && failed === 0) {
      db.exec('DROP TEMPORARY TABLE IF EXISTS keep_folders');
      db.exec('CREATE TEMPORARY TABLE keep_folders (folder_url VARCHAR(768) PRIMARY KEY)');
      const insertKeep = db.prepare('INSERT IGNORE INTO keep_folders (folder_url) VALUES (?)');
      for (const folderUrl of folders.keys()) insertKeep.run(folderUrl);
      const removed = db
        .prepare(
          'DELETE FROM folder_episodes WHERE folder_url NOT IN (SELECT folder_url FROM keep_folders)',
        )
        .run();
      if (removed.changes) log('removed stale folders', removed.changes);
    }
    log('done', `ok=${ok}`, `empty=${empty}`, `fail=${failed}`);
    return { due: due.length, ok, empty, failed };
  } finally {
    release();
  }
}

module.exports = { crawlEpisodes };
