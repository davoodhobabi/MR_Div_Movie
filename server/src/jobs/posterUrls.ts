import type { MysqlConn } from '../db/mysql.type.ts';
import { lookupImdbPosterUrl } from '../media/imdbPoster.ts';

const CONCURRENCY = 4;

function log(...args: unknown[]) {
  console.log('[poster-urls]', ...args);
}

async function mapPool(items: unknown[], limit: number, worker: (item: any, index: number) => Promise<void> | void) {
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

async function fillPosterUrls(db: MysqlConn, sinceIso: string) {
  const since = sinceIso || '1970-01-01T00:00:00.000Z';
  const rows = await db.all(`SELECT i.imdb_id AS imdbId
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE m.poster_url IS NULL OR m.poster_url = ''
          OR (i.updated_at IS NOT NULL AND i.updated_at >= ?)
       ORDER BY i.sort_index`, since);
  log('due', rows.length);
  if (!rows.length) return 0;
  const save = await db.prepare(`
    INSERT INTO title_meta (imdb_id, poster_url, status)
    VALUES (?, ?, 'poster')
    ON CONFLICT(imdb_id) DO UPDATE SET
      poster_url = excluded.poster_url
  `);
  let saved = 0;
  let missing = 0;
  await mapPool(rows, CONCURRENCY, async (row: Record<string, unknown>, index: number) => {
    let url = null;
    try {
      url = await lookupImdbPosterUrl(String(row.imdbId));
    } catch (err: any) {
      log('fail', row.imdbId, err instanceof Error ? err.message : String(err));
    }
    if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      await save.run(row.imdbId, url);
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

export {
  fillPosterUrls,
};
