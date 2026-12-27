import type { MysqlConn } from '../db/mysql.type.ts';
import { catalogDataDir, openCatalogDb } from '../db/catalogDb.ts';
import { wikiThumbForName } from '../media/profileImage.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';

const PERSIAN_RE = /[\u0600-\u06FF]/;
const BIO_STALE_MS = 30 * 24 * 60 * 60 * 1000;

const DIRECTED_SQL = `
  SELECT i.imdb_id AS imdbId, i.title AS title, i.title_fa AS titleFa,
         i.year AS year, i.type AS type, i.imdb_rating AS imdbRating,
         m.poster_url AS posterUrl,
         JSON_UNQUOTE(JSON_EXTRACT(m.director_json, '$.profilePath')) AS profilePath
  FROM title_meta m
  JOIN items i ON i.imdb_id = m.imdb_id
  WHERE JSON_UNQUOTE(JSON_EXTRACT(m.director_json, '$.name')) = ?
`;

const ACTED_SQL = `
  SELECT i.imdb_id AS imdbId, i.title AS title, i.title_fa AS titleFa,
         i.year AS year, i.type AS type, i.imdb_rating AS imdbRating,
         m.poster_url AS posterUrl,
         JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.character')) AS \`character\`,
         JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.profilePath')) AS profilePath
  FROM title_meta m
  JOIN items i ON i.imdb_id = m.imdb_id
  JOIN JSON_TABLE(
    IF(JSON_VALID(m.cast_json), m.cast_json, '[]'),
    '$[*]' COLUMNS (value JSON PATH '$')
  ) AS c
  WHERE JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.name')) = ?
`;

let writer: MysqlConn | undefined;

async function peopleDb() {
  if (!writer) writer = await openCatalogDb();
  return writer;
}

function readTmdbKey() {
  const fromEnv = (process.env.TMDB_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const file = path.join(catalogDataDir(), 'tmdb.key');
    const raw = fs.readFileSync(file, 'utf8');
    const line =
      raw
        .split(/\r?\n/)
        .map((part: any) => part.trim())
        .find((part: any) => part && !part.startsWith('#')) || '';
    return line.replace(/^TMDB_API_KEY=/, '').replace(/^['"]|['"]$/g, '').trim();
  } catch {
    return '';
  }
}

function clipBiography(text: string) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  if (value.length <= 900) return value;
  const cut = value.slice(0, 900);
  const sentence = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('۔'), cut.lastIndexOf('؟'));
  return sentence > 240 ? cut.slice(0, sentence + 1) : cut;
}

function biographyFrom(details: any) {
  const rows = details?.translations?.translations;
  let fa = '';
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const text = String(row?.data?.biography || '').trim();
      if (text && row.iso_639_1 === 'fa') {
        fa = text;
        break;
      }
    }
  }
  const main = String(details?.biography || '').trim();
  const persian = fa || (PERSIAN_RE.test(main) ? main : '');
  return clipBiography(persian);
}

const WIKI_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'DMovieCatalog/1.0 (https://movie.mr-div.ir; person biography)',
};

function namesMatch(left: unknown, right: unknown) {
  const norm = (value: unknown) => String(value || '').replace(/\u200c/g, '').replace(/\s+/g, '').trim();
  const a = norm(left);
  return Boolean(a) && a === norm(right);
}

async function wikiJson(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, { headers: WIKI_HEADERS, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function wikiSummaryByTitle(title: any) {
  const payload = await wikiJson(
    `https://fa.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(title).replace(/ /g, '_'))}`,
  );
  if (!payload || payload.type === 'disambiguation') return null;
  const extract = String(payload.extract || '').trim();
  if (!PERSIAN_RE.test(extract)) return null;
  return clipBiography(extract);
}

async function persianWikiBiography(name: string, wikidataId: unknown) {
  if (typeof wikidataId === 'string' && /^Q\d+$/.test(wikidataId)) {
    const payload = await wikiJson(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(wikidataId)}&props=sitelinks&sitefilter=fawiki&format=json`,
    );
    const title = payload?.entities?.[wikidataId]?.sitelinks?.fawiki?.title;
    if (title) {
      const summary = await wikiSummaryByTitle(title);
      if (summary) return summary;
    }
  }
  const search = await wikiJson(
    `https://fa.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&utf8=1&format=json&srlimit=5`,
  );
  const hits = search?.query?.search || [];
  const exact = hits.find((row: Record<string, unknown>) => namesMatch(row?.title, name));
  if (!exact?.title) return null;
  return wikiSummaryByTitle(exact.title);
}

async function tmdbJson(url: string, key: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const requestUrl = new URL(url);
    if (key.startsWith('ey')) headers.Authorization = `Bearer ${key}`;
    else requestUrl.searchParams.set('api_key', key);
    const response = await fetch(requestUrl, { headers, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function pickSearchHit(results: unknown, name: string, profilePath: unknown) {
  const list = Array.isArray(results) ? results : [];
  if (profilePath) {
    return list.find((row: Record<string, unknown>) => row?.profile_path === profilePath) || null;
  }
  return (
    list.find((row: Record<string, unknown>) => row?.name === name || row?.original_name === name) || null
  );
}

async function fetchBiography(name: string, profilePath: unknown) {
  const key = readTmdbKey();
  if (!key) {
    const biography = await persianWikiBiography(name, null);
    return { biography, tmdbId: null, profilePath: null, ok: biography != null };
  }
  const found = await tmdbJson(
    `https://api.themoviedb.org/3/search/person?query=${encodeURIComponent(name)}&language=fa-IR`,
    key,
  );
  if (!found) return { biography: null, tmdbId: null, profilePath: null, ok: false };
  const hit = pickSearchHit(found.results, name, profilePath);
  if (!hit?.id) {
    const biography = await persianWikiBiography(name, null);
    return { biography, tmdbId: null, profilePath: null, ok: true };
  }
  const details = await tmdbJson(
    `https://api.themoviedb.org/3/person/${hit.id}?language=fa-IR&append_to_response=translations,external_ids`,
    key,
  );
  if (!details) return { biography: null, tmdbId: hit.id, profilePath: null, ok: false };
  let biography = biographyFrom(details);
  if (!biography) {
    biography = await persianWikiBiography(name, details.external_ids?.wikidata_id);
  }
  return {
    biography,
    tmdbId: hit.id,
    profilePath: details.profile_path || hit.profile_path || null,
    ok: true,
  };
}

async function filmography(conn: MysqlConn, name: string) {
  const directed = await conn.all(DIRECTED_SQL, name);
  const acted = await conn.all(ACTED_SQL, name);
  const byId = new Map();
  let profilePath: string | null = null;
  const ensure = (row: Record<string, unknown>) => {
    let entry = byId.get(row.imdbId);
    if (!entry) {
      entry = {
        imdbId: row.imdbId,
        title: row.title,
        titleFa: row.titleFa || null,
        year: row.year ?? null,
        type: row.type,
        imdbRating: row.imdbRating ?? null,
        posterUrl: storedHttps(row.posterUrl),
        asDirector: false,
        character: null,
      };
      byId.set(row.imdbId, entry);
    }
    if (!profilePath && row.profilePath) profilePath = String(row.profilePath);
    return entry;
  };
  for (const row of directed) {
    ensure(row).asDirector = true;
  }
  for (const row of acted) {
    const entry = ensure(row);
    if (row.character) entry.character = String(row.character);
  }
  const credits = [...byId.values()].sort((a: any, b: any) => {
    const year = (b.year ?? 0) - (a.year ?? 0);
    if (year) return year;
    return String(a.titleFa || a.title).localeCompare(String(b.titleFa || b.title), 'fa');
  });
  return { credits, profilePath };
}

function storedHttps(value: unknown) {
  const url = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\//i.test(url) ? url : null;
}

async function collectPeople(db: MysqlConn) {
  const rows = await db.all('SELECT director_json AS directorJson, cast_json AS castJson FROM title_meta');
  const people = new Map();
  const add = (person: any) => {
    if (!person || typeof person !== 'object') return;
    const name = String(person.name || '').trim();
    if (!name) return;
    const profilePath =
      typeof person.profilePath === 'string' && person.profilePath.startsWith('/')
        ? person.profilePath
        : null;
    const previous = people.get(name);
    if (!previous) people.set(name, profilePath);
    else if (!previous && profilePath) people.set(name, profilePath);
  };
  for (const row of rows) {
    try {
      add(row.directorJson ? JSON.parse(String(row.directorJson)) : null);
    } catch {
    }
    try {
      const cast = row.castJson ? JSON.parse(String(row.castJson)) : [];
      if (Array.isArray(cast)) {
        for (const person of cast) add(person);
      }
    } catch {
    }
  }
  return people;
}

async function refreshStoredPeople(db: MysqlConn) {
  const people = await collectPeople(db);
  const existing = new Map(
    (await db.all('SELECT name, profile_path, photo_url, biography, fetched_at, tmdb_id FROM people'))
      .map((row: Record<string, unknown>) => [row.name, row]),
  );
  const save = await db.prepare(`
    INSERT INTO people (name, tmdb_id, profile_path, biography, fetched_at, photo_url)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      tmdb_id = COALESCE(excluded.tmdb_id, people.tmdb_id),
      profile_path = COALESCE(excluded.profile_path, people.profile_path),
      biography = COALESCE(excluded.biography, people.biography),
      fetched_at = COALESCE(excluded.fetched_at, people.fetched_at),
      photo_url = COALESCE(excluded.photo_url, people.photo_url)
  `);
  let photos = 0;
  let bios = 0;
  let index = 0;
  for (const [name, tmdbPath] of people) {
    index += 1;
    const stored = existing.get(name);
    const photoMissing = !storedHttps(stored?.photo_url);
    const storedPersian = stored?.biography && PERSIAN_RE.test(String(stored.biography));
    const bioFresh =
      stored?.fetched_at &&
      Date.now() - Number(stored.fetched_at) < BIO_STALE_MS &&
      (storedPersian || !stored?.biography);
    if (!photoMissing && bioFresh) continue;
    let photoUrl = storedHttps(stored?.photo_url);
    if (photoMissing) {
      try {
        photoUrl = storedHttps(await wikiThumbForName(name));
      } catch {
        photoUrl = null;
      }
      if (photoUrl) photos += 1;
    }
    let biography = storedPersian ? stored.biography : null;
    let fetchedAt = stored?.fetched_at || null;
    let tmdbId = stored?.tmdb_id ?? null;
    let profilePath =
      (typeof stored?.profile_path === 'string' && stored.profile_path.startsWith('/')
        ? stored.profile_path
        : null) || tmdbPath;
    if (!bioFresh) {
      const bio = await fetchBiography(name, profilePath);
      if (bio.ok) {
        biography = bio.biography || biography;
        fetchedAt = Date.now();
        tmdbId = bio.tmdbId ?? tmdbId;
        if (typeof bio.profilePath === 'string' && bio.profilePath.startsWith('/')) {
          profilePath = bio.profilePath;
        }
        bios += 1;
      }
    }
    if (photoUrl || biography || fetchedAt) {
      await save.run(name, tmdbId, profilePath, biography, fetchedAt, photoUrl);
    }
    if (index % 50 === 0 || index === people.size) {
      console.log(
        '[people-media]',
        `${index}/${people.size}`,
        `photos=${photos}`,
        `bios=${bios}`,
      );
    }
  }
  return { photos, bios };
}

async function loadPerson(conn: MysqlConn, name: string) {
  const clean = String(name || '').trim().slice(0, 200);
  if (!clean) return null;
  const { credits } = await filmography(conn, clean);
  if (!credits.length) return null;

  let stored = null;
  try {
    stored = await (await peopleDb()).get('SELECT biography, photo_url FROM people WHERE name = ?', clean);
  } catch {
    stored = null;
  }
  const biography =
    stored?.biography && PERSIAN_RE.test(String(stored.biography)) ? stored.biography : null;

  return {
    name: clean,
    profileUrl: storedHttps(stored?.photo_url),
    biography,
    credits,
  };
}

export {
  loadPerson,
  refreshStoredPeople,
};
