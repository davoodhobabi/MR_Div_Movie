/**
 * GET /api/catalog/version
 * GET /api/catalog/index
 * GET /api/catalog/page
 * GET /api/catalog/genres
 * GET /api/catalog/title/:imdbId
 * GET /api/catalog/person?name=
 * GET /api/catalog/fresh
 */

const zlib = require('zlib');
const { getState, openCatalogDb } = require('./catalogDb.cjs');
const { loadPerson } = require('./personApi.cjs');
const { pickDisplayOverview } = require('./persianEnrich.cjs');
const IMDB_RE = /^tt\d{5,}$/i;

const GENRE_FA = {
  Action: 'اکشن',
  Adventure: 'ماجراجویی',
  Animation: 'انیمیشن',
  Comedy: 'کمدی',
  Crime: 'جنایی',
  Documentary: 'مستند',
  Drama: 'درام',
  Family: 'خانوادگی',
  Fantasy: 'فانتزی',
  History: 'تاریخی',
  Horror: 'ترسناک',
  Music: 'موسیقی',
  Mystery: 'معمایی',
  Romance: 'عاشقانه',
  'Science Fiction': 'علمی‌تخیلی',
  'TV Movie': 'تله‌فیلم',
  Thriller: 'هیجان‌انگیز',
  War: 'جنگی',
  Western: 'وسترن',
  'Action & Adventure': 'اکشن و ماجراجویی',
  Kids: 'کودکان',
  News: 'اخبار',
  Reality: 'واقع‌نما',
  'Sci-Fi & Fantasy': 'علمی‌تخیلی و فانتزی',
  Soap: 'ملودرام',
  Talk: 'گفتگو',
  'War & Politics': 'جنگ و سیاست',
};

function persianGenre(name) {
  return GENRE_FA[name] || name;
}

let db;
let indexCache = null;

function database() {
  if (db) return db;
  try {
    const migrated = openCatalogDb();
    migrated.close();
  } catch (err) {
    console.error(
      '[catalog] schema',
      err instanceof Error ? err.message : String(err),
    );
  }
  db = openCatalogDb({ readOnly: true });
  return db;
}

function sendJson(res, status, body, cacheControl = 'no-store') {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(payload);
}

function etagMatches(header, etag) {
  if (!header || !etag) return false;
  return String(header)
    .split(',')
    .some((part) => {
      const value = part.trim();
      return value === etag || value === `W/${etag}`;
    });
}

function sendBody(req, res, body, { etag, cacheControl, gzip }) {
  const gzipOk = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  const encoded = gzipOk ? gzip || zlib.gzipSync(body) : body;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  res.setHeader('Content-Length', String(encoded.length));
  if (gzipOk) res.setHeader('Content-Encoding', 'gzip');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(encoded);
}

function storedHttps(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\//i.test(url) ? url : null;
}

function mapCredit(raw, photos) {
  if (!raw || typeof raw !== 'object' || !raw.name) return null;
  const name = String(raw.name);
  return {
    name,
    character: raw.character ? String(raw.character) : null,
    profileUrl: photos?.get(name) || null,
  };
}

function photosForNames(conn, names) {
  const unique = [...new Set(names.filter((name) => typeof name === 'string' && name))];
  const photos = new Map();
  if (!unique.length) return photos;
  const placeholders = unique.map(() => '?').join(', ');
  let rows = [];
  try {
    rows = conn
      .prepare(`SELECT name, photo_url FROM people WHERE name IN (${placeholders})`)
      .all(...unique);
  } catch {
    return photos;
  }
  for (const row of rows) {
    const url = storedHttps(row.photo_url);
    if (url) photos.set(row.name, url);
  }
  return photos;
}

const ANIME_GENRE = 'انیمه';

function isAnime(genresJson, language) {
  if (language !== 'ja') return false;
  let genres = [];
  try {
    genres = JSON.parse(genresJson || '[]');
  } catch {
    genres = [];
  }
  return (
    Array.isArray(genres) &&
    genres.some((name) => String(name).toLowerCase() === 'animation')
  );
}

function catalogGenres(genresJson, language) {
  const names = [];
  try {
    const parsed = JSON.parse(genresJson || '[]');
    if (Array.isArray(parsed)) {
      for (const name of parsed) {
        if (typeof name !== 'string') continue;
        const label = persianGenre(name.trim());
        if (label && !names.includes(label)) names.push(label);
      }
    }
  } catch {
    names.length = 0;
  }
  if (isAnime(genresJson, language) && !names.includes(ANIME_GENRE)) names.push(ANIME_GENRE);
  return names;
}

function indexRow(row) {
  const genres = catalogGenres(row.genres_json, row.original_language);
  const runtime = Number(row.runtime);
  return {
    index: row.sort_index,
    title: row.title,
    titleFa: row.title_fa || undefined,
    year: row.year ?? undefined,
    imdbId: row.imdb_id,
    type: row.type,
    imdbVotes: row.imdb_votes,
    imdbRating: row.imdb_rating,
    searchKey: row.search_key,
    posterUrl: storedHttps(row.poster_url),
    urls: [],
    sourcesLoaded: false,
    ...(genres.length ? { genres } : {}),
    ...(Number.isFinite(runtime) && runtime > 0 ? { runtime } : {}),
  };
}

const PAGE_LIMIT = 20;

const SCORE_SQL = `CASE
  WHEN i.imdb_rating > 10 AND i.imdb_votes >= 0 AND i.imdb_votes <= 10 THEN i.imdb_votes
  WHEN i.imdb_rating >= 0 AND i.imdb_rating <= 10 THEN i.imdb_rating
  ELSE NULL
END`;

const VOTES_SQL = `CASE
  WHEN i.imdb_rating > 10 AND i.imdb_votes >= 0 AND i.imdb_votes <= 10 THEN i.imdb_rating
  ELSE i.imdb_votes
END`;

let genreCache = null;

function listParam(params, key) {
  const values = [];
  for (const value of params.getAll(key)) {
    for (const part of String(value).split(',')) {
      const trimmed = part.trim();
      if (trimmed) values.push(trimmed);
    }
  }
  return values;
}

function clampPageLimit(value) {
  if (value == null || value === '') return PAGE_LIMIT;
  const limit = Number(value);
  if (!Number.isFinite(limit)) return PAGE_LIMIT;
  return Math.max(1, Math.min(PAGE_LIMIT, Math.floor(limit)));
}

function listSelect(conn) {
  const metaNames = new Set(
    conn.prepare('PRAGMA table_info(title_meta)').all().map((column) => String(column.name).toLowerCase()),
  );
  return {
    genresSql: metaNames.has('genres_json') ? 'm.genres_json' : 'NULL AS genres_json',
    languageSql: metaNames.has('original_language')
      ? 'm.original_language'
      : 'NULL AS original_language',
    runtimeSql: metaNames.has('runtime') ? 'm.runtime' : 'NULL AS runtime',
    posterSql: metaNames.has('poster_url') ? 'm.poster_url' : 'NULL AS poster_url',
    hasGenres: metaNames.has('genres_json'),
    hasLanguage: metaNames.has('original_language'),
  };
}

const GENRE_ROWS = `JSON_TABLE(
  CASE WHEN JSON_VALID(m.genres_json) THEN m.genres_json ELSE '[]' END,
  '$[*]' COLUMNS (value VARCHAR(191) PATH '$')
) g`;

function genreMatchSql(label, params, columns) {
  if (label === ANIME_GENRE && columns.hasLanguage && columns.hasGenres) {
    return `(m.original_language = 'ja' AND EXISTS (
      SELECT 1 FROM ${GENRE_ROWS}
      WHERE LOWER(g.value) = 'animation'
    ))`;
  }
  if (!columns.hasGenres) return '0';
  const names = Object.entries(GENRE_FA)
    .filter(([, fa]) => fa === label)
    .map(([en]) => en);
  if (!names.includes(label)) names.push(label);
  params.push(...names);
  const marks = names.map(() => '?').join(', ');
  return `EXISTS (
    SELECT 1 FROM ${GENRE_ROWS}
    WHERE g.value IN (${marks})
  )`;
}

function loadPage(conn, params) {
  const columns = listSelect(conn);
  const where = [];
  const whereParams = [];
  const ids = listParam(params, 'ids').filter((id) => IMDB_RE.test(id)).slice(0, 500);
  const askedIds = params.has('ids');
  if (askedIds && ids.length === 0) return { total: 0, items: [] };
  if (ids.length > 0) {
    where.push(`i.imdb_id IN (${ids.map(() => '?').join(', ')})`);
    whereParams.push(...ids);
  } else {
    const type = params.get('type');
    if (type === 'series') where.push(`i.type = 'series'`);
    else if (type === 'movie') where.push(`(i.type IS NULL OR i.type <> 'series')`);
  }
  const q = String(params.get('q') || '').trim().toLowerCase();
  if (q) {
    where.push(`instr(lower(i.search_key), ?) > 0`);
    whereParams.push(q);
  }
  if (!askedIds) {
    const yearFrom = params.get('yearFrom');
    const yearTo = params.get('yearTo');
    if (yearFrom != null && yearFrom !== '' && Number.isFinite(Number(yearFrom))) {
      where.push('i.year >= ?');
      whereParams.push(Number(yearFrom));
    }
    if (yearTo != null && yearTo !== '' && Number.isFinite(Number(yearTo))) {
      where.push('i.year <= ?');
      whereParams.push(Number(yearTo));
    }
    const ratingMin = params.get('ratingMin');
    const ratingMax = params.get('ratingMax');
    if (ratingMin != null && ratingMin !== '' && Number.isFinite(Number(ratingMin))) {
      where.push(`${SCORE_SQL} >= ?`);
      whereParams.push(Number(ratingMin));
    }
    if (ratingMax != null && ratingMax !== '' && Number.isFinite(Number(ratingMax))) {
      where.push(`${SCORE_SQL} < ?`);
      whereParams.push(Number(ratingMax));
    }
    for (const genre of listParam(params, 'genres')) {
      where.push(genreMatchSql(genre, whereParams, columns));
    }
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  let order = 'i.sort_index';
  const orderParams = [];
  if (ids.length > 0) {
    order = `CASE i.imdb_id ${ids
      .map((_, index) => `WHEN ? THEN ${index}`)
      .join(' ')} ELSE ${ids.length} END`;
    orderParams.push(...ids);
  } else if (params.get('sort') === 'rating') {
    order = `${SCORE_SQL} IS NULL, ${SCORE_SQL} DESC, ${VOTES_SQL} DESC, i.sort_index`;
  }
  const from = `FROM items i LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id ${whereSql}`;
  const total = Number(
    conn.prepare(`SELECT COUNT(*) AS total ${from}`).get(...whereParams).total || 0,
  );
  const limit = clampPageLimit(params.get('limit'));
  const offset = Math.max(0, Math.floor(Number(params.get('offset')) || 0));
  const rows = conn
    .prepare(
      `SELECT i.sort_index, i.title, i.title_fa, i.year, i.imdb_id, i.type,
              i.imdb_votes, i.imdb_rating, i.search_key,
              ${columns.genresSql}, ${columns.languageSql}, ${columns.runtimeSql},
              ${columns.posterSql}
       ${from}
       ORDER BY ${order}
       LIMIT ? OFFSET ?`,
    )
    .all(...whereParams, ...orderParams, limit, offset);
  return { total, items: rows.map(indexRow) };
}

function loadGenreNames(conn, type) {
  const revision = getState(conn, 'revision') || '0';
  const key = type === 'series' || type === 'movie' ? type : 'all';
  if (!genreCache || genreCache.revision !== revision) {
    genreCache = { revision };
  }
  if (genreCache[key]) return genreCache[key];
  const columns = listSelect(conn);
  const where =
    key === 'series'
      ? `WHERE i.type = 'series'`
      : key === 'movie'
        ? `WHERE (i.type IS NULL OR i.type <> 'series')`
        : '';
  const rows = conn
    .prepare(
      `SELECT ${columns.genresSql}, ${columns.languageSql}
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       ${where}`,
    )
    .all();
  const counts = new Map();
  for (const row of rows) {
    for (const name of catalogGenres(row.genres_json, row.original_language)) {
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  }
  const names = [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'fa'))
    .map(([name]) => name);
  genreCache[key] = names;
  return names;
}

function loadIndex(conn) {
  const revision = getState(conn, 'revision') || '0';
  const etag = `"${revision}:g1"`;
  if (indexCache && indexCache.revision === revision) return indexCache;
  const metaNames = new Set(
    conn.prepare('PRAGMA table_info(title_meta)').all().map((column) => String(column.name).toLowerCase()),
  );
  const genresSql = metaNames.has('genres_json') ? 'm.genres_json' : 'NULL AS genres_json';
  const languageSql = metaNames.has('original_language')
    ? 'm.original_language'
    : 'NULL AS original_language';
  const runtimeSql = metaNames.has('runtime') ? 'm.runtime' : 'NULL AS runtime';
  const posterSql = metaNames.has('poster_url') ? 'm.poster_url' : 'NULL AS poster_url';
  const rows = conn
    .prepare(
      `SELECT i.sort_index, i.title, i.title_fa, i.year, i.imdb_id, i.type,
              i.imdb_votes, i.imdb_rating, i.search_key,
              ${genresSql}, ${languageSql}, ${runtimeSql}, ${posterSql}
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       ORDER BY i.sort_index`,
    )
    .all();
  const json = Buffer.from(JSON.stringify(rows.map(indexRow)));
  indexCache = { revision, etag, json, gzip: zlib.gzipSync(json) };
  return indexCache;
}

function readSources(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    return {
      urls: Array.isArray(parsed.urls) ? parsed.urls : [],
      seasons: Array.isArray(parsed.seasons) ? parsed.seasons : undefined,
    };
  } catch {
    return { urls: [], seasons: undefined };
  }
}

function isoDay(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function clipOverview(text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  if (value.length <= 180) return value;
  const cut = value.slice(0, 180);
  const sentence = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('۔'), cut.lastIndexOf('؟'));
  return sentence > 80 ? cut.slice(0, sentence + 1) : `${cut.trim()}…`;
}

function archiveSeasonMax(raw) {
  try {
    const seasons = JSON.parse(raw || '{}').seasons;
    if (!Array.isArray(seasons)) return 0;
    return seasons.reduce((max, season) => Math.max(max, Number(season.season) || 0), 0);
  } catch {
    return 0;
  }
}

function loadFresh(conn) {
  const freshYear = new Date().getFullYear();
  const since = isoDay(-120);
  const rows = conn
    .prepare(
      `SELECT i.imdb_id, i.title, i.title_fa, i.year, i.type, i.imdb_rating,
              i.sources_json, i.fresh_at, i.fresh_season,
              m.poster_path, m.poster_url, m.backdrop_path, m.overview_fa, m.overview_en, m.genres_json
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE i.year >= ?
          OR (i.fresh_at IS NOT NULL AND i.fresh_at >= ?)
       ORDER BY CASE WHEN i.fresh_at >= ? THEN i.fresh_at ELSE '' END DESC,
                i.imdb_rating DESC
       LIMIT 16`,
    )
    .all(freshYear, since, since);
  return rows.map((row) => {
    let genres = [];
    try {
      const parsed = JSON.parse(row.genres_json || '[]');
      if (Array.isArray(parsed)) {
        genres = parsed.filter((name) => typeof name === 'string').slice(0, 3);
      }
    } catch {
      genres = [];
    }
    const have = archiveSeasonMax(row.sources_json);
    const marked = Number(row.fresh_season);
    const recentSeason =
      row.fresh_at && row.fresh_at >= since && marked > 1 && marked <= have ? marked : null;
    return {
      imdbId: row.imdb_id,
      title: row.title,
      titleFa: row.title_fa || null,
      year: row.year ?? null,
      type: row.type,
      imdbRating: row.imdb_rating ?? null,
      posterUrl: storedHttps(row.poster_url),
      backdropUrl: storedHttps(row.poster_url),
      overview: clipOverview(
        pickDisplayOverview({
          overview_fa: row.overview_fa,
          overview_en: row.overview_en,
        }),
      ),
      genres,
      releasedOn: null,
      latestSeason: recentSeason,
    };
  });
}

function withEpisodes(conn, seasons) {
  if (!Array.isArray(seasons) || seasons.length === 0) return seasons;
  const urls = [];
  for (const season of seasons) {
    for (const option of season.options || []) {
      if (option && typeof option.folderUrl === 'string' && option.folderUrl) {
        urls.push(option.folderUrl.endsWith('/') ? option.folderUrl : `${option.folderUrl}/`);
      }
    }
  }
  const unique = [...new Set(urls)];
  if (!unique.length) return seasons;
  let rows = [];
  try {
    const placeholders = unique.map(() => '?').join(', ');
    rows = conn
      .prepare(
        `SELECT folder_url, episodes_json FROM folder_episodes
         WHERE status = 'ok' AND folder_url IN (${placeholders})`,
      )
      .all(...unique);
  } catch {
    return seasons;
  }
  const byUrl = new Map();
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.episodes_json || '[]');
      if (Array.isArray(parsed) && parsed.length) byUrl.set(row.folder_url, parsed);
    } catch {
      // skip a bad row
    }
  }
  if (!byUrl.size) return seasons;
  return seasons.map((season) => ({
    ...season,
    options: (season.options || []).map((option) => {
      const key =
        option && typeof option.folderUrl === 'string'
          ? option.folderUrl.endsWith('/')
            ? option.folderUrl
            : `${option.folderUrl}/`
          : '';
      const episodes = byUrl.get(key);
      return episodes ? { ...option, episodes, episodeCount: episodes.length } : option;
    }),
  }));
}

function loadTitle(conn, imdbId) {
  const row = conn.prepare('SELECT * FROM items WHERE imdb_id = ?').get(imdbId);
  if (!row) return null;
  const meta = conn.prepare('SELECT * FROM title_meta WHERE imdb_id = ?').get(imdbId);
  const sources = readSources(row.sources_json);
  let genres = [];
  let cast = [];
  let director = null;
  if (meta) {
    genres = catalogGenres(meta.genres_json, meta.original_language);
    let rawCast = [];
    let rawDirector = null;
    try {
      const parsed = JSON.parse(meta.cast_json || '[]');
      if (Array.isArray(parsed)) rawCast = parsed;
    } catch {
      rawCast = [];
    }
    try {
      rawDirector = meta.director_json ? JSON.parse(meta.director_json) : null;
    } catch {
      rawDirector = null;
    }
    const names = [];
    if (rawDirector && rawDirector.name) names.push(String(rawDirector.name));
    for (const person of rawCast) {
      if (person && person.name) names.push(String(person.name));
    }
    const photos = photosForNames(conn, names);
    cast = rawCast.map((person) => mapCredit(person, photos)).filter(Boolean);
    director = mapCredit(rawDirector, photos);
  }
  const overview = pickDisplayOverview(meta);
  return {
    index: row.sort_index,
    title: row.title,
    titleFa: row.title_fa || undefined,
    year: row.year ?? undefined,
    imdbId: row.imdb_id,
    type: row.type,
    imdbVotes: row.imdb_votes,
    imdbRating: row.imdb_rating,
    searchKey: row.search_key,
    urls: sources.urls,
    seasons: withEpisodes(conn, sources.seasons),
    posterUrl: storedHttps(meta?.poster_url),
    sourcesLoaded: true,
    addedAt: row.added_at || null,
    updatedAt: row.updated_at || null,
    details: meta
      ? {
          overview: overview || null,
          runtime: meta.runtime ?? null,
          genres,
          director,
          cast,
          backdropUrl: storedHttps(meta?.poster_url),
        }
      : null,
  };
}

function handleCatalog(req, res, parsed) {
  const pathname = parsed.pathname || '';
  if (!pathname.startsWith('/api/catalog')) return false;
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'METHOD' });
    return true;
  }

  let conn;
  try {
    conn = database();
  } catch (err) {
    sendJson(res, 503, {
      error: 'CATALOG_UNAVAILABLE',
      detail: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
  if (!conn) {
    sendJson(res, 503, { error: 'CATALOG_EMPTY' });
    return true;
  }

  try {
    if (pathname === '/api/catalog/version') {
      const count = Number(getState(conn, 'count') || '0');
      sendJson(res, 200, {
        revision: getState(conn, 'revision') || '0',
        updatedAt: getState(conn, 'updated_at') || null,
        count: Number.isFinite(count) ? count : 0,
      });
      return true;
    }

    if (pathname === '/api/catalog/fresh') {
      sendJson(res, 200, loadFresh(conn));
      return true;
    }

    if (pathname === '/api/catalog/page') {
      sendJson(res, 200, loadPage(conn, parsed.searchParams));
      return true;
    }

    if (pathname === '/api/catalog/genres') {
      const type = parsed.searchParams.get('type');
      sendJson(res, 200, {
        genres: loadGenreNames(conn, type === 'movie' || type === 'series' ? type : ''),
      });
      return true;
    }

    if (pathname === '/api/catalog/index') {
      const payload = loadIndex(conn);
      if (etagMatches(req.headers['if-none-match'], payload.etag)) {
        res.statusCode = 304;
        res.setHeader('ETag', payload.etag);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.end();
        return true;
      }
      sendBody(req, res, payload.json, {
        etag: payload.etag,
        gzip: payload.gzip,
        cacheControl: 'public, max-age=3600',
      });
      return true;
    }
  } catch (err) {
    sendJson(res, 503, {
      error: 'CATALOG_QUERY',
      detail: err instanceof Error ? err.message : String(err),
    });
    return true;
  }

  if (pathname === '/api/catalog/person') {
    const name = String(parsed.searchParams.get('name') || '').trim();
    if (!name) {
      sendJson(res, 400, { error: 'BAD_NAME' });
      return true;
    }
    return loadPerson(conn, name).then(
      (person) => {
        if (!person) sendJson(res, 404, { error: 'NOT_FOUND' });
        else sendJson(res, 200, person);
        return true;
      },
      (err) => {
        if (!res.headersSent) {
          sendJson(res, 500, {
            error: 'PERSON',
            detail: err instanceof Error ? err.message : String(err),
          });
        }
        return true;
      },
    );
  }

  const titleMatch = pathname.match(/^\/api\/catalog\/title\/([^/]+)$/);
  if (titleMatch) {
    const imdbId = decodeURIComponent(titleMatch[1] || '').trim();
    if (!IMDB_RE.test(imdbId)) {
      sendJson(res, 400, { error: 'BAD_ID' });
      return true;
    }
    try {
      const title = loadTitle(conn, imdbId);
      if (!title) {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return true;
      }
      sendJson(res, 200, title);
    } catch (err) {
      sendJson(res, 503, {
        error: 'CATALOG_QUERY',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return true;
  }

  sendJson(res, 404, { error: 'NOT_FOUND' });
  return true;
}

module.exports = {
  handleCatalog,
};
