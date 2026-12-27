import type { MysqlConn } from '../db/mysql.type.ts';
const PERSIAN_RE = /[\u0600-\u06FF]/;
const IMDB_RE = /^tt\d{5,}$/i;
const WIKI_UA = 'DMovieCatalog/1.0 (https://movie.mr-div.ir; catalog enrichment)';

function log(...args: unknown[]) {
  console.log(`[persian-enrich ${new Date().toISOString()}]`, ...args);
}

function sleep(ms: number) {
  return new Promise((resolve: any) => setTimeout(resolve, ms));
}

async function fetchJson(url: string, options: Record<string, unknown> = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': WIKI_UA,
        ...(options.headers || {}),
      },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function wikiTitles(ids: string[]) {
  const values = ids
    .filter((id: string) => IMDB_RE.test(id))
    .map((id: string) => `"${id}"`)
    .join(' ');
  if (!values) return {};
  const query = `PREFIX schema: <http://schema.org/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
SELECT ?imdb ?title WHERE {
  VALUES ?imdb { ${values} }
  ?item wdt:P345 ?imdb.
  ?article schema:about ?item;
           schema:isPartOf <https://fa.wikipedia.org/>;
           schema:name ?title.
}`;
  const endpoints = [
    `https://qlever.dev/api/wikidata?query=${encodeURIComponent(query)}`,
    'https://query.wikidata.org/sparql',
  ];
  let payload = null;
  for (const endpoint of endpoints) {
    try {
      if (endpoint.includes('query.wikidata.org')) {
        await sleep(350);
        const body = new URLSearchParams({ query, format: 'json' });
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/sparql-results+json,application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': WIKI_UA,
          },
          body,
        });
        if (!response.ok) throw new Error(`HTTP_${response.status}`);
        payload = await response.json();
      } else {
        payload = await fetchJson(endpoint);
      }
      if (payload) break;
    } catch (err: any) {
      log('wikidata batch failed', err instanceof Error ? err.message : String(err));
    }
  }
  const out: Record<string, string> = {};
  for (const row of payload?.results?.bindings || []) {
    const imdb = row?.imdb?.value;
    const title = row?.title?.value;
    if (imdb && title && !out[imdb]) out[imdb] = title;
  }
  return out;
}

async function wikiExtract(title: any) {
  const url = `https://fa.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
  const payload = await fetchJson(url);
  const extract = String(payload?.extract || '').trim();
  if (!extract || !PERSIAN_RE.test(extract)) return null;
  if (extract.length <= 2500) return extract;
  const cut = extract.slice(0, 2500);
  const sentence = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('۔'));
  return sentence > 400 ? cut.slice(0, sentence + 1) : cut;
}

async function wikiFaPersonName(englishName: any) {
  const key = String(englishName || '').trim().slice(0, 120);
  if (!key || PERSIAN_RE.test(key)) return key;
  const payload = await fetchJson(
    `https://fa.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(key)}&limit=5&namespace=0&format=json`,
  );
  const titles = Array.isArray(payload?.[1]) ? payload[1] : [];
  for (const title of titles) {
    if (typeof title === 'string' && PERSIAN_RE.test(title)) return title.trim();
  }
  return null;
}

function needsPersianOverview(row: Record<string, unknown>) {
  const fa = String(row?.overview_fa || row?.overviewFa || '').trim();
  if (!fa) return true;
  return !PERSIAN_RE.test(fa);
}

async function fillPersianPlots(db: MysqlConn, imdbIds?: string[]) {
  let need: Record<string, unknown>[];
  if (imdbIds && imdbIds.length) {
    const unique = [...new Set(imdbIds)].filter((id: string) => IMDB_RE.test(id));
    if (!unique.length) return;
    const placeholders = unique.map(() => '?').join(', ');
    need = (await db.all(`SELECT imdb_id AS imdbId, overview_fa AS overviewFa FROM title_meta
         WHERE imdb_id IN (${placeholders}) AND status IN ('ok', 'missing')`, ...unique))
      .filter(needsPersianOverview);
  } else {
    need = (await db.all(`SELECT imdb_id AS imdbId, overview_fa AS overviewFa FROM title_meta
         WHERE status IN ('ok', 'missing')`))
      .filter(needsPersianOverview);
  }
  if (!need.length) return;
  log('wikipedia plots', need.length);
  const update = await db.prepare(`UPDATE title_meta SET overview_fa = ? WHERE imdb_id = ?`);
  const batchSize = 80;
  let filled = 0;
  for (let offset = 0; offset < need.length; offset += batchSize) {
    const batch = need.slice(offset, offset + batchSize);
    const ids = batch.map((row: Record<string, unknown>) => String(row.imdbId));
    let titles: Record<string, string> = {};
    try {
      titles = await wikiTitles(ids);
    } catch (err: any) {
      log('wikidata failed', err instanceof Error ? err.message : String(err));
      continue;
    }
    for (const row of batch) {
      const title = titles[String(row.imdbId)];
      if (!title) continue;
      try {
        const extract = await wikiExtract(title);
        if (!extract) continue;
        const result = await update.run(extract, row.imdbId);
        if (result.changes) filled += 1;
      } catch (err: any) {
        log('wikipedia fail', row.imdbId, err instanceof Error ? err.message : String(err));
      }
    }
    log('wikipedia', `${Math.min(offset + batchSize, need.length)}/${need.length}`, `filled=${filled}`);
  }
}

async function localizePersonField(name: string) {
  const raw = String(name || '').trim();
  if (!raw) return raw;
  if (PERSIAN_RE.test(raw)) return raw;
  const fa = await wikiFaPersonName(raw);
  await sleep(150);
  return fa || raw;
}

async function localizePeopleCredits(db: MysqlConn, imdbIds?: string[]) {
  let rows: Record<string, unknown>[];
  if (imdbIds && imdbIds.length) {
    const unique = [...new Set(imdbIds)].filter((id: string) => IMDB_RE.test(id));
    const placeholders = unique.map(() => '?').join(', ');
    rows = await db.all(`SELECT imdb_id AS imdbId, director_json AS directorJson, cast_json AS castJson
         FROM title_meta WHERE imdb_id IN (${placeholders})`, ...unique);
  } else {
    rows = await db.all(`SELECT imdb_id AS imdbId, director_json AS directorJson, cast_json AS castJson FROM title_meta`);
  }
  if (!rows.length) return;
  log('localize people', rows.length);
  const update = await db.prepare('UPDATE title_meta SET director_json = ?, cast_json = ? WHERE imdb_id = ?');
  let changed = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    let director = null;
    let cast = [];
    try {
      director = row.directorJson ? JSON.parse(String(row.directorJson)) : null;
    } catch {
      director = null;
    }
    try {
      cast = row.castJson ? JSON.parse(String(row.castJson)) : [];
      if (!Array.isArray(cast)) cast = [];
    } catch {
      cast = [];
    }
    let touched = false;
    if (director?.name) {
      const next = await localizePersonField(director.name);
      if (next !== director.name) {
        director.name = next;
        touched = true;
      }
    }
    for (const person of cast) {
      if (!person?.name) continue;
      const next = await localizePersonField(person.name);
      if (next !== person.name) {
        person.name = next;
        touched = true;
      }
    }
    if (touched) {
      await update.run(
        director ? JSON.stringify(director) : null,
        cast.length ? JSON.stringify(cast) : '[]',
        row.imdbId,
      );
      changed += 1;
    }
    if ((i + 1) % 25 === 0) log('localize progress', `${i + 1}/${rows.length}`, `changed=${changed}`);
  }
  log('localize done', `changed=${changed}`);
}

function pickDisplayOverview(meta: Record<string, unknown> | null | undefined) {
  if (!meta) return null;
  const fa = String(meta.overview_fa || '').trim();
  const en = String(meta.overview_en || '').trim();
  if (fa && PERSIAN_RE.test(fa)) return fa;
  if (fa) return fa;
  if (en && PERSIAN_RE.test(en)) return en;
  return en || null;
}

export {
  PERSIAN_RE,
  fillPersianPlots,
  localizePeopleCredits,
  pickDisplayOverview,
};
