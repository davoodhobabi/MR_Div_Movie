const { lookupImdbPosterUrl } = require('./imdbPoster.cjs');

const CONCURRENCY = 4;

function log(...args) {
  console.log('[poster-urls]', ...args);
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

async function fillPosterUrls(db, sinceIso) {
  const since = sinceIso || '1970-01-01T00:00:00.000Z';
  const rows = db
    .prepare(
      `SELECT i.imdb_id AS imdbId
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE m.poster_url IS NULL OR m.poster_url = ''
          OR (i.updated_at IS NOT NULL AND i.updated_at >= ?)
       ORDER BY i.sort_index`,
    )
    .all(since);
  log('due', rows.length);
  if (!rows.length) return 0;
  const save = db.prepare(`
    INSERT INTO title_meta (imdb_id, poster_url, status)
    VALUES (?, ?, 'poster')
    ON CONFLICT(imdb_id) DO UPDATE SET
      poster_url = excluded.poster_url
  `);
  let saved = 0;
  let missing = 0;
  await mapPool(rows, CONCURRENCY, async (row, index) => {
    let url = null;
    try {
      url = await lookupImdbPosterUrl(row.imdbId);
    } catch (err) {
      log('fail', row.imdbId, err instanceof Error ? err.message : String(err));
    }
    if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      save.run(row.imdbId, url);
      saved += 1;
    } else {
      missing += 1;
    }
    const done = index + 1;
    if (done % 50 === 0 || done === rows.length) {
      log('progress', `${done}/${rows.length}`, `saved=${saved}`, `missing=${missing}`);
    }
  });
  log('done', `saved=${saved}`, `missing=${missing}`);
  return saved;
}

module.exports = { fillPosterUrls };
