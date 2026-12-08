#!/usr/bin/env node
/**
 * Weekly catalog refresh. Run on the Iran host:
 *   flock -n /tmp/dmovie-catalog.lock node host/update-catalog.cjs
 *
 * Downloads 10_thous.js, upserts titles, reads each series folder for its
 * episode list, then fills metadata from TMDB.
 * Persian plots missing from TMDB fall back to Persian Wikipedia.
 *
 * Env:
 *   CATALOG_DB_PATH       lock file and tmdb.key directory
 *   MYSQL_HOST            MySQL host
 *   MYSQL_PORT            MySQL port, default 3306
 *   MYSQL_USER            MySQL user
 *   MYSQL_PASSWORD        MySQL password
 *   MYSQL_DATABASE        MySQL database
 *   CATALOG_URL           archive URL
 *   CATALOG_BASE_URL      base for relative file links
 *   CATALOG_SOURCE_FILE   read this file instead of downloading
 *   TMDB_API_KEY          v3 key, or a v4 read token (JWT)
 *                         if unset, the first line of tmdb.key beside the db is used
 *   CATALOG_META_LIMIT    optional cap on metadata fetches (debug)
 *
 * Flags:
 *   --archive-only        sync the archive and episode lists, skip TMDB
 *   --episodes-only       refresh episode lists and leave the archive alone
 *   --skip-episodes       do not read series folders
 *   --metadata-only       TMDB + Persian Wikipedia only (no archive download)
 *   --skip-wikipedia      do not fetch Persian plots from Wikipedia
 *   --persian-only        fa.wikipedia plots + Persian cast/director names (no TMDB)
 */

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const {
  acquireCatalogLock,
  catalogDataDir,
  getState,
  openCatalogDb,
  setState,
} = require('./catalogDb.cjs');
const { parseArchiveJs } = require('./parseArchive.cjs');
const { crawlEpisodes } = require('./crawlEpisodes.cjs');
const { fillPosterUrls } = require('./posterUrls.cjs');
const { refreshStoredPeople } = require('./personApi.cjs');
const {
  fillPersianPlots,
  localizePeopleCredits,
} = require('./persianEnrich.cjs');

const ARCHIVE_URLS = [
  'https://dls6.fardadkhodro-host.top/DonyayeSerial/10_thous.js',
  'https://dls6.aparatchi-dlcenter.top/DonyayeSerial/10_thous.js',
  'https://dls6.irankala-dlhost-th.top/DonyayeSerial/10_thous.js',
];
const ARCHIVE_BASE = 'https://dls6.fardadkhodro-host.top/';
const STALE_MS = 7 * 24 * 60 * 60 * 1000;
const RATE_MAX = 35;
const RATE_WINDOW_MS = 10_000;
const PERSIAN_RE = /[\u0600-\u06FF]/;
const IMDB_RE = /^tt\d{5,}$/i;
const KNOWN_VIDEO_HOST =
  /^(?:dls\d*\.(?:aparatchi-dlcenter|irankala-dlhost-th|fardadkhodro-host)\.top|.+\.hashuresport\.com)$/i;

function log(...args) {
  const line = `[update-catalog ${new Date().toISOString()}] ${args.map((item) => String(item)).join(' ')}`;
  try {
    fs.appendFileSync(path.join(__dirname, 'catalog-update.log'), `${line}\n`);
  } catch {
    // the console line below still records it when stdout is a terminal
  }
  console.log(line);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createLimiter() {
  const stamps = [];
  return async function take() {
    for (;;) {
      const now = Date.now();
      while (stamps.length && now - stamps[0] >= RATE_WINDOW_MS) stamps.shift();
      if (stamps.length < RATE_MAX) {
        stamps.push(now);
        return;
      }
      const wait = RATE_WINDOW_MS - (now - stamps[0]) + 25;
      await sleep(wait);
    }
  };
}

const takeSlot = createLimiter();

function download(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(
      url,
      {
        headers: {
          Accept: 'application/javascript,text/javascript,text/plain,*/*',
          'User-Agent': 'DMovieCatalog/1.0 (+https://movie.mr-div.ir)',
        },
        timeout: 180_000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          download(new URL(res.headers.location, url).toString()).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP_${res.statusCode}`));
          res.resume();
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('TIMEOUT'));
    });
  });
}

function tmdbKeyFile() {
  return path.join(catalogDataDir(), 'tmdb.key');
}

function readTmdbKeyFile() {
  let raw = '';
  try {
    raw = fs.readFileSync(tmdbKeyFile(), 'utf8');
  } catch {
    return '';
  }
  const line =
    raw
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part && !part.startsWith('#')) || '';
  return line.replace(/^TMDB_API_KEY=/, '').replace(/^['"]|['"]$/g, '').trim();
}

function tmdbAuth() {
  const key = (process.env.TMDB_API_KEY || '').trim() || readTmdbKeyFile();
  if (!key) return null;
  const jwt = key.startsWith('ey');
  return { key, jwt };
}

async function fetchJson(url, headers, timeoutMs = 20_000) {
  await takeSlot();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers,
      signal: controller.signal,
    });
    if (response.status === 429 || response.status >= 500) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const err = new Error(`HTTP_${response.status}`);
      err.retryAfterMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 0;
      err.status = response.status;
      throw err;
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      const err = new Error(`HTTP_${response.status}`);
      err.status = response.status;
      throw err;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonRetry(url, headers) {
  let last;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await fetchJson(url, headers);
    } catch (err) {
      last = err;
      const status = err && err.status;
      if (status && status !== 429 && status < 500) throw err;
      const backoff = (err && err.retryAfterMs) || 800 * (attempt + 1);
      await sleep(backoff);
    }
  }
  throw last;
}

function tmdbUrl(pathname, params, auth) {
  const url = new URL(`https://api.themoviedb.org/3${pathname}`);
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') url.searchParams.set(key, String(value));
  }
  if (!auth.jwt) url.searchParams.set('api_key', auth.key);
  return url.toString();
}

function tmdbHeaders(auth) {
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'DMovieCatalog/1.0 (+https://movie.mr-div.ir)',
  };
  if (auth.jwt) headers.Authorization = `Bearer ${auth.key}`;
  return headers;
}

function hitFrom(row, mediaType) {
  if (!row?.id) return null;
  const originalLanguage =
    typeof row.original_language === 'string' && row.original_language
      ? row.original_language
      : null;
  return { mediaType, id: row.id, originalLanguage };
}

function pickHit(body, preferSeries) {
  const movies = Array.isArray(body?.movie_results) ? body.movie_results : [];
  const shows = Array.isArray(body?.tv_results) ? body.tv_results : [];
  if (preferSeries) return hitFrom(shows[0], 'tv') || hitFrom(movies[0], 'movie');
  return hitFrom(movies[0], 'movie') || hitFrom(shows[0], 'tv');
}

function translationOverview(details, lang) {
  const rows = details?.translations?.translations;
  if (!Array.isArray(rows)) return '';
  for (const row of rows) {
    if (row?.iso_639_1 !== lang) continue;
    const text = String(row?.data?.overview || '').trim();
    if (text) return text;
  }
  return '';
}

function pickOverviews(details) {
  const main = String(details?.overview || '').trim();
  const fa = translationOverview(details, 'fa') || (PERSIAN_RE.test(main) ? main : '');
  const en =
    translationOverview(details, 'en') || (!PERSIAN_RE.test(main) ? main : '');
  return { overviewFa: fa, overviewEn: en };
}

function pickDirector(details, mediaType) {
  if (mediaType === 'tv' && Array.isArray(details?.created_by) && details.created_by[0]?.name) {
    const created = details.created_by[0];
    return { name: String(created.name), profilePath: created.profile_path || null };
  }
  const crew = Array.isArray(details?.credits?.crew) ? details.credits.crew : [];
  const director =
    crew.find((person) => person?.job === 'Director' && person?.name) ||
    crew.find((person) => person?.job === 'Series Director' && person?.name);
  if (!director) return null;
  return { name: String(director.name), profilePath: director.profile_path || null };
}

function pickCast(details) {
  const cast = Array.isArray(details?.credits?.cast) ? details.credits.cast : [];
  const out = [];
  for (const person of cast) {
    if (!person?.name) continue;
    out.push({
      name: String(person.name),
      character: person.character ? String(person.character) : null,
      profilePath: person.profile_path || null,
    });
    if (out.length >= 10) break;
  }
  return out;
}

function pickRuntime(details, mediaType) {
  if (mediaType === 'tv') {
    const list = details?.episode_run_time;
    if (Array.isArray(list)) {
      const hit = list.find((value) => Number.isFinite(value) && value > 0);
      return hit ?? null;
    }
    return null;
  }
  return Number.isFinite(details?.runtime) && details.runtime > 0 ? details.runtime : null;
}

function pickGenres(details) {
  if (!Array.isArray(details?.genres)) return [];
  return details.genres
    .map((genre) => (genre?.name ? String(genre.name).trim() : ''))
    .filter(Boolean);
}

async function fetchTmdb(imdbId, preferSeries, auth) {
  const headers = tmdbHeaders(auth);
  const found = await fetchJsonRetry(
    tmdbUrl(`/find/${encodeURIComponent(imdbId)}`, { external_source: 'imdb_id' }, auth),
    headers,
  );
  const hit = pickHit(found, preferSeries);
  if (!hit) return { status: 'missing' };
  const details = await fetchJsonRetry(
    tmdbUrl(
      `/${hit.mediaType}/${hit.id}`,
      { language: 'fa-IR', append_to_response: 'credits,translations' },
      auth,
    ),
    headers,
  );
  if (!details) return { status: 'missing' };
  const { overviewFa, overviewEn } = pickOverviews(details);
  return {
    status: 'ok',
    tmdbId: hit.id,
    mediaType: hit.mediaType,
    overviewFa,
    overviewEn,
    runtime: pickRuntime(details, hit.mediaType),
    genres: pickGenres(details),
    director: pickDirector(details, hit.mediaType),
    cast: pickCast(details),
    posterPath: details.poster_path || null,
    backdropPath: details.backdrop_path || null,
    originalLanguage:
      hit.originalLanguage ||
      (typeof details.original_language === 'string' ? details.original_language : null),
    ...pickRelease(details, hit.mediaType),
  };
}

function pickRelease(details, mediaType) {
  if (mediaType === 'tv') {
    const episode = details?.last_episode_to_air;
    const releasedOn =
      (episode && episode.air_date) || details?.last_air_date || details?.first_air_date || null;
    const latestSeason =
      episode && Number.isFinite(episode.season_number) ? episode.season_number : null;
    return { releasedOn, latestSeason };
  }
  return {
    releasedOn: details?.release_date || null,
    latestSeason: null,
  };
}

function sourcesJson(item) {
  return JSON.stringify({
    urls: item.urls || [],
    seasons: item.seasons || null,
  });
}

function seasonMax(seasons) {
  let max = 0;
  for (const season of seasons || []) {
    const number = Number(season && season.season);
    if (Number.isFinite(number) && number > max) max = number;
  }
  return max;
}

function seasonMaxFromJson(raw) {
  try {
    return seasonMax(JSON.parse(raw || '{}').seasons);
  } catch {
    return 0;
  }
}

function syncArchive(db, items) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DROP TEMPORARY TABLE IF EXISTS seen');
    db.exec('CREATE TEMPORARY TABLE seen (imdb_id VARCHAR(16) PRIMARY KEY)');
    const seen = db.prepare('INSERT IGNORE INTO seen (imdb_id) VALUES (?)');
    const previousRows = db
      .prepare(
        `SELECT imdb_id, type, title, title_fa, year, sources_json,
                fresh_at, fresh_season, added_at
         FROM items`,
      )
      .all();
    const previous = new Map(previousRows.map((row) => [row.imdb_id, row]));
    const hadCatalog = previous.size > 0;
    const seenAt = new Date().toISOString();
    const upsert = db.prepare(`
      INSERT INTO items (
        imdb_id, type, title, title_fa, year, imdb_rating, imdb_votes,
        search_key, sources_json, sort_index, fresh_at, fresh_season,
        added_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(imdb_id) DO UPDATE SET
        type = excluded.type,
        title = excluded.title,
        title_fa = excluded.title_fa,
        year = excluded.year,
        imdb_rating = excluded.imdb_rating,
        imdb_votes = excluded.imdb_votes,
        search_key = excluded.search_key,
        sources_json = excluded.sources_json,
        sort_index = excluded.sort_index,
        fresh_at = COALESCE(excluded.fresh_at, items.fresh_at),
        fresh_season = COALESCE(excluded.fresh_season, items.fresh_season),
        added_at = COALESCE(items.added_at, excluded.added_at),
        updated_at = COALESCE(excluded.updated_at, items.updated_at)
    `);
    let freshTitles = 0;
    let freshSeasons = 0;
    for (const item of items) {
      seen.run(item.imdbId);
      const prev = previous.get(item.imdbId);
      const nextSources = sourcesJson(item);
      const changed =
        !prev ||
        prev.sources_json !== nextSources ||
        prev.type !== item.type ||
        prev.title !== item.title ||
        (prev.title_fa || null) !== (item.titleFa || null) ||
        (prev.year ?? null) !== (item.year ?? null);
      let freshAt = null;
      let freshSeason = null;
      if (hadCatalog && !prev) {
        freshAt = seenAt;
        freshTitles += 1;
      } else if (prev && item.type === 'series') {
        const before = seasonMaxFromJson(prev.sources_json);
        const after = seasonMax(item.seasons);
        if (after > before && after > 1) {
          freshAt = seenAt;
          freshSeason = after;
          freshSeasons += 1;
        }
      }
      upsert.run(
        item.imdbId,
        item.type,
        item.title,
        item.titleFa || null,
        item.year ?? null,
        item.imdbRating ?? null,
        item.imdbVotes ?? null,
        item.searchKey,
        nextSources,
        item.index,
        freshAt,
        freshSeason,
        prev && prev.added_at ? null : seenAt,
        changed ? seenAt : null,
      );
    }
    log('fresh marks', `titles=${freshTitles}`, `seasons=${freshSeasons}`);
    const removed = db
      .prepare('DELETE FROM items WHERE imdb_id NOT IN (SELECT imdb_id FROM seen)')
      .run();
    db.prepare(
      'DELETE FROM title_meta WHERE imdb_id NOT IN (SELECT imdb_id FROM seen)',
    ).run();
    db.exec('COMMIT');
    return removed.changes || 0;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

function warnUnknownHosts(items) {
  const unknown = new Set();
  const visit = (raw) => {
    if (!raw) return;
    try {
      const host = new URL(raw).hostname;
      if (host && !KNOWN_VIDEO_HOST.test(host)) unknown.add(host);
    } catch {
      // skip bad urls
    }
  };
  for (const item of items) {
    for (const source of item.urls || []) visit(source.url);
    for (const season of item.seasons || []) {
      for (const option of season.options || []) visit(option.folderUrl);
    }
  }
  if (unknown.size) {
    log('video hosts outside the playback allowlist:', [...unknown].join(', '));
  }
}

function bumpRevision(db) {
  const prev = Number(getState(db, 'revision') || '0');
  const next = String(Number.isFinite(prev) ? prev + 1 : 1);
  const count = db.prepare('SELECT COUNT(*) AS count FROM items').get().count;
  setState(db, 'revision', next);
  setState(db, 'updated_at', new Date().toISOString());
  setState(db, 'count', String(count));
  log('revision', next, 'count', count);
}

const UPSERT_META = `
  INSERT INTO title_meta (
    imdb_id, tmdb_id, media_type, overview_fa, overview_en, runtime,
    genres_json, director_json, cast_json, poster_path, backdrop_path,
    fetched_at, status, released_on, latest_season, original_language
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(imdb_id) DO UPDATE SET
    tmdb_id = excluded.tmdb_id,
    media_type = excluded.media_type,
    overview_fa = excluded.overview_fa,
    overview_en = excluded.overview_en,
    runtime = excluded.runtime,
    genres_json = excluded.genres_json,
    director_json = excluded.director_json,
    cast_json = excluded.cast_json,
    poster_path = excluded.poster_path,
    backdrop_path = excluded.backdrop_path,
    fetched_at = excluded.fetched_at,
    status = excluded.status,
    released_on = COALESCE(excluded.released_on, title_meta.released_on),
    latest_season = COALESCE(excluded.latest_season, title_meta.latest_season),
    original_language = COALESCE(excluded.original_language, title_meta.original_language)
`;

async function enrichTmdb(db, auth, limit) {
  const cutoff = Date.now() - STALE_MS;
  let rows = db
    .prepare(
      `SELECT i.imdb_id AS imdbId, i.type AS type
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE m.fetched_at IS NULL OR m.fetched_at < ?
       ORDER BY i.sort_index`,
    )
    .all(cutoff);
  if (limit > 0) rows = rows.slice(0, limit);
  log('metadata due', rows.length);
  const save = db.prepare(UPSERT_META);
  let ok = 0;
  let missing = 0;
  let failed = 0;
  let streak = 0;
  const done = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    done.push(row.imdbId);
    try {
      const meta = await fetchTmdb(row.imdbId, row.type === 'series', auth);
      save.run(
        row.imdbId,
        meta.tmdbId ?? null,
        meta.mediaType ?? null,
        meta.overviewFa || null,
        meta.overviewEn || null,
        meta.runtime ?? null,
        JSON.stringify(meta.genres || []),
        meta.director ? JSON.stringify(meta.director) : null,
        JSON.stringify(meta.cast || []),
        meta.posterPath || null,
        meta.backdropPath || null,
        Date.now(),
        meta.status,
        meta.releasedOn || null,
        meta.latestSeason ?? null,
        meta.originalLanguage || null,
      );
      if (meta.status === 'ok') ok += 1;
      else missing += 1;
      streak = 0;
    } catch (err) {
      failed += 1;
      streak += 1;
      const cause = err && err.cause ? err.cause.code || err.cause.message || '' : '';
      log(
        'tmdb fail',
        row.imdbId,
        err instanceof Error ? err.message : String(err),
        cause,
      );
      if (streak >= 12) {
        log('metadata paused', 'TMDB unreachable', `fail=${failed}`);
        break;
      }
    }
    if ((i + 1) % 50 === 0 || i + 1 === rows.length) {
      log('metadata', `${i + 1}/${rows.length}`, `ok=${ok}`, `missing=${missing}`, `fail=${failed}`);
    }
  }
  return done;
}

async function fillAnimeLanguages(db, auth) {
  const rows = db
    .prepare(
      `SELECT i.imdb_id AS imdbId, i.type AS type
       FROM items i
       JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE m.original_language IS NULL
         AND m.genres_json LIKE '%"Animation"%'`,
    )
    .all();
  log('anime languages due', rows.length);
  if (!rows.length) return;
  const save = db.prepare(
    'UPDATE title_meta SET original_language = ? WHERE imdb_id = ?',
  );
  const headers = tmdbHeaders(auth);
  let marked = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    let language = '-';
    try {
      const found = await fetchJsonRetry(
        tmdbUrl(
          `/find/${encodeURIComponent(row.imdbId)}`,
          { external_source: 'imdb_id' },
          auth,
        ),
        headers,
      );
      const hit = pickHit(found, row.type === 'series');
      if (hit?.originalLanguage) language = hit.originalLanguage;
    } catch (err) {
      log(
        'anime language fail',
        row.imdbId,
        err instanceof Error ? err.message : String(err),
      );
      continue;
    }
    save.run(language, row.imdbId);
    if (language === 'ja') marked += 1;
    if ((i + 1) % 100 === 0 || i + 1 === rows.length) {
      log('anime languages', `${i + 1}/${rows.length}`, `ja=${marked}`);
    }
  }
}

async function loadArchiveText() {
  const sourceFile = process.env.CATALOG_SOURCE_FILE;
  if (sourceFile) {
    log('reading', sourceFile);
    return fs.readFileSync(sourceFile, 'utf8');
  }
  const urls = process.env.CATALOG_URL ? [process.env.CATALOG_URL] : ARCHIVE_URLS;
  let lastError = null;
  for (const url of urls) {
    log('downloading', url);
    try {
      return await download(url);
    } catch (err) {
      lastError = err;
      log('download failed', url, err instanceof Error ? err.message : String(err));
    }
  }
  throw lastError || new Error('ARCHIVE_DOWNLOAD_FAILED');
}

async function storeRemoteUrls(db, since) {
  await fillPosterUrls(db, since);
  await refreshStoredPeople(db);
}

async function main() {
  const note = (kind) => {
    try {
      fs.appendFileSync(
        path.join(__dirname, 'catalog-update.log'),
        `[update-catalog] ${kind} ${new Date().toISOString()}\n`,
      );
    } catch {
      // ignore a log write failure during shutdown
    }
  };
  process.on('SIGTERM', () => note('SIGTERM'));
  process.on('SIGINT', () => note('SIGINT'));
  const runStarted = new Date().toISOString();
  const episodesOnly = process.argv.includes('--episodes-only');
  const metadataOnly = process.argv.includes('--metadata-only');
  const persianOnly = process.argv.includes('--persian-only');
  const skipWikipedia = process.argv.includes('--skip-wikipedia');
  const skipEpisodes = process.argv.includes('--skip-episodes');
  if (episodesOnly) {
    log('db', process.env.MYSQL_DATABASE || 'mysql');
    const db = openCatalogDb();
    await crawlEpisodes(db);
    db.close();
    log('done');
    return;
  }

  if (persianOnly) {
    acquireCatalogLock();
    log('db', process.env.MYSQL_DATABASE || 'mysql');
    log('persian-only');
    const db = openCatalogDb();
    await fillPersianPlots(db, null);
    await localizePeopleCredits(db, null);
    await storeRemoteUrls(db, runStarted);
    bumpRevision(db);
    db.close();
    log('done');
    return;
  }

  if (metadataOnly) {
    acquireCatalogLock();
    const limit = Number(process.env.CATALOG_META_LIMIT || '0');
    log('db', process.env.MYSQL_DATABASE || 'mysql');
    log('metadata-only, archive skipped');
    const db = openCatalogDb();
    const auth = tmdbAuth();
    if (!auth) {
      log('TMDB_API_KEY missing; metadata skipped');
      await storeRemoteUrls(db, runStarted);
      bumpRevision(db);
      db.close();
      return;
    }
    const touched = await enrichTmdb(db, auth, Number.isFinite(limit) ? limit : 0);
    if (!skipWikipedia) {
      await fillPersianPlots(db, null);
      await localizePeopleCredits(db, touched.length ? touched : null);
    }
    await storeRemoteUrls(db, runStarted);
    bumpRevision(db);
    db.close();
    log('done');
    return;
  }

  acquireCatalogLock();
  const archiveOnly = process.argv.includes('--archive-only');
  const limit = Number(process.env.CATALOG_META_LIMIT || '0');
  const baseUrl = process.env.CATALOG_BASE_URL || ARCHIVE_BASE;
  log('db', process.env.MYSQL_DATABASE || 'mysql');

  const text = await loadArchiveText();
  const items = parseArchiveJs(text, baseUrl);
  log('parsed', items.length);
  warnUnknownHosts(items);

  const db = openCatalogDb();
  const removed = syncArchive(db, items);
  log('removed', removed);
  bumpRevision(db);

  if (!skipEpisodes) await crawlEpisodes(db);

  if (archiveOnly) {
    log('archive-only, metadata skipped');
    await storeRemoteUrls(db, runStarted);
    bumpRevision(db);
    db.close();
    return;
  }

  const auth = tmdbAuth();
  if (!auth) {
    log('TMDB_API_KEY missing; archive synced, metadata skipped');
    await storeRemoteUrls(db, runStarted);
    bumpRevision(db);
    db.close();
    return;
  }

  const touched = await enrichTmdb(db, auth, Number.isFinite(limit) ? limit : 0);
  await fillAnimeLanguages(db, auth);
  if (!skipWikipedia) {
    await fillPersianPlots(db, null);
    await localizePeopleCredits(db, touched.length ? touched : null);
  }
  await storeRemoteUrls(db, runStarted);
  bumpRevision(db);
  db.close();
  log('done');
}

main().catch((err) => {
  const message = `[update-catalog] FATAL ${err instanceof Error ? err.stack || err.message : String(err)}`;
  try {
    fs.appendFileSync(path.join(__dirname, 'catalog-update.log'), `${message}\n`);
  } catch {
    // ignore a log write failure during shutdown
  }
  console.error(message);
  process.exit(1);
});
