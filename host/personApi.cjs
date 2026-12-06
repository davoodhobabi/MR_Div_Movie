/**
 * Filmography for a director or cast member already stored on titles.
 * A short biography is fetched from TMDB once and kept in the people table.
 */

const fs = require('fs');
const path = require('path');
const { catalogDataDir, openCatalogDb } = require('./catalogDb.cjs');

function imdbPosterRel(imdbId) {
  const id = String(imdbId || '').trim();
  if (!/^tt\d{5,}$/i.test(id)) return null;
  return `/api/poster-image?id=${encodeURIComponent(id)}`;
}

function profileImageRel(name) {
  const value = String(name || '').trim();
  if (!value) return null;
  return `/api/profile-image?name=${encodeURIComponent(value)}`;
}

const PERSIAN_RE = /[\u0600-\u06FF]/;
const BIO_STALE_MS = 30 * 24 * 60 * 60 * 1000;

const DIRECTED_SQL = `
  SELECT i.imdb_id AS imdbId, i.title AS title, i.title_fa AS titleFa,
         i.year AS year, i.type AS type, i.imdb_rating AS imdbRating,
         m.poster_path AS posterPath,
         JSON_UNQUOTE(JSON_EXTRACT(m.director_json, '$.profilePath')) AS profilePath
  FROM title_meta m
  JOIN items i ON i.imdb_id = m.imdb_id
  WHERE JSON_UNQUOTE(JSON_EXTRACT(m.director_json, '$.name')) = ?
`;

const ACTED_SQL = `
  SELECT i.imdb_id AS imdbId, i.title AS title, i.title_fa AS titleFa,
         i.year AS year, i.type AS type, i.imdb_rating AS imdbRating,
         m.poster_path AS posterPath,
         JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.character')) AS character,
         JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.profilePath')) AS profilePath
  FROM title_meta m
  JOIN items i ON i.imdb_id = m.imdb_id
  JOIN JSON_TABLE(
    IF(JSON_VALID(m.cast_json), m.cast_json, '[]'),
    '$[*]' COLUMNS (value JSON PATH '$')
  ) AS c
  WHERE JSON_UNQUOTE(JSON_EXTRACT(c.value, '$.name')) = ?
`;

let writer;

function peopleDb() {
  if (!writer) writer = openCatalogDb();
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
        .map((part) => part.trim())
        .find((part) => part && !part.startsWith('#')) || '';
    return line.replace(/^TMDB_API_KEY=/, '').replace(/^['"]|['"]$/g, '').trim();
  } catch {
    return '';
  }
}

function clipBiography(text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  if (value.length <= 900) return value;
  const cut = value.slice(0, 900);
  const sentence = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('۔'), cut.lastIndexOf('؟'));
  return sentence > 240 ? cut.slice(0, sentence + 1) : cut;
}

function biographyFrom(details) {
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

function namesMatch(left, right) {
  const norm = (value) => String(value || '').replace(/\u200c/g, '').replace(/\s+/g, '').trim();
  const a = norm(left);
  return Boolean(a) && a === norm(right);
}

async function wikiJson(url) {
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

async function wikiSummaryByTitle(title) {
  const payload = await wikiJson(
    `https://fa.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(title).replace(/ /g, '_'))}`,
  );
  if (!payload || payload.type === 'disambiguation') return null;
  const extract = String(payload.extract || '').trim();
  if (!PERSIAN_RE.test(extract)) return null;
  return clipBiography(extract);
}

async function persianWikiBiography(name, wikidataId) {
  if (wikidataId && /^Q\d+$/.test(wikidataId)) {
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
  const exact = hits.find((row) => namesMatch(row?.title, name));
  if (!exact?.title) return null;
  return wikiSummaryByTitle(exact.title);
}

async function tmdbJson(url, key) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const headers = { Accept: 'application/json' };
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

function pickSearchHit(results, name, profilePath) {
  const list = Array.isArray(results) ? results : [];
  if (profilePath) {
    return list.find((row) => row?.profile_path === profilePath) || null;
  }
  return (
    list.find((row) => row?.name === name || row?.original_name === name) || null
  );
}

async function fetchBiography(name, profilePath) {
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

function filmography(conn, name) {
  const directed = conn.prepare(DIRECTED_SQL).all(name);
  const acted = conn.prepare(ACTED_SQL).all(name);
  const byId = new Map();
  let profilePath = null;
  const ensure = (row) => {
    let entry = byId.get(row.imdbId);
    if (!entry) {
      entry = {
        imdbId: row.imdbId,
        title: row.title,
        titleFa: row.titleFa || null,
        year: row.year ?? null,
        type: row.type,
        imdbRating: row.imdbRating ?? null,
        posterUrl: imdbPosterRel(row.imdbId),
        asDirector: false,
        character: null,
      };
      byId.set(row.imdbId, entry);
    }
    if (!profilePath && row.profilePath) profilePath = row.profilePath;
    return entry;
  };
  for (const row of directed) {
    ensure(row).asDirector = true;
  }
  for (const row of acted) {
    const entry = ensure(row);
    if (row.character) entry.character = String(row.character);
  }
  const credits = [...byId.values()].sort((a, b) => {
    const year = (b.year ?? 0) - (a.year ?? 0);
    if (year) return year;
    return String(a.titleFa || a.title).localeCompare(String(b.titleFa || b.title), 'fa');
  });
  return { credits, profilePath };
}

function rememberPerson(name, profilePath, bio) {
  peopleDb()
    .prepare(
      `INSERT INTO people (name, tmdb_id, profile_path, biography, fetched_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         tmdb_id = excluded.tmdb_id,
         profile_path = COALESCE(excluded.profile_path, people.profile_path),
         biography = excluded.biography,
         fetched_at = excluded.fetched_at`,
    )
    .run(
      name,
      bio.tmdbId ?? null,
      bio.profilePath || profilePath || null,
      bio.biography,
      Date.now(),
    );
}

async function loadPerson(conn, name) {
  const clean = String(name || '').trim().slice(0, 200);
  if (!clean) return null;
  const { credits, profilePath } = filmography(conn, clean);
  if (!credits.length) return null;

  let stored = null;
  try {
    stored = peopleDb().prepare('SELECT * FROM people WHERE name = ?').get(clean);
  } catch {
    stored = null;
  }
  const triedRecently =
    stored &&
    stored.fetched_at &&
    Date.now() - stored.fetched_at < BIO_STALE_MS;
  const storedPersian = stored?.biography && PERSIAN_RE.test(stored.biography);
  const fresh = Boolean(triedRecently && (storedPersian || !stored.biography));
  let biography = storedPersian ? stored.biography : null;
  let photo = stored?.profile_path || profilePath;
  if (!fresh) {
    const bio = await fetchBiography(clean, photo);
    if (bio.ok) {
      rememberPerson(clean, photo, bio);
      biography = bio.biography;
      photo = bio.profilePath || photo;
    }
  }

  return {
    name: clean,
    profileUrl: profileImageRel(clean),
    biography,
    credits,
  };
}

module.exports = {
  loadPerson,
};
