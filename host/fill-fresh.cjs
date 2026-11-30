#!/usr/bin/env node
/**
 * Fills release dates for the home "fresh" carousel.
 * Year >= 2026, plus series since 2020 that already have more than one season.
 * Does not mark metadata fetched, so the weekly job still loads cast and director.
 */

const fs = require('fs');
const path = require('path');
const { catalogDbPath, openCatalogDb } = require('./catalogDb.cjs');

const PERSIAN_RE = /[\u0600-\u06FF]/;
const RATE_MAX = 4;
const RATE_WINDOW_MS = 10_000;

function log(...args) {
  console.log(`[fill-fresh ${new Date().toISOString()}]`, ...args);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readTmdbKey() {
  const fromEnv = (process.env.TMDB_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  const file = path.join(path.dirname(catalogDbPath()), 'tmdb.key');
  const raw = fs.readFileSync(file, 'utf8');
  const line =
    raw
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part && !part.startsWith('#')) || '';
  return line.replace(/^TMDB_API_KEY=/, '').replace(/^['"]|['"]$/g, '').trim();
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
      await sleep(RATE_WINDOW_MS - (now - stamps[0]) + 25);
    }
  };
}

const takeSlot = createLimiter();

async function tmdbJson(url, key) {
  await takeSlot();
  const headers = { Accept: 'application/json' };
  const requestUrl = new URL(url);
  if (key.startsWith('ey')) headers.Authorization = `Bearer ${key}`;
  else requestUrl.searchParams.set('api_key', key);
  const response = await fetch(requestUrl, { headers });
  if (response.status === 429 || response.status >= 500) {
    const err = new Error(`HTTP_${response.status}`);
    err.status = response.status;
    throw err;
  }
  if (!response.ok) return null;
  return response.json();
}

async function tmdbJsonRetry(url, key) {
  let last;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await tmdbJson(url, key);
    } catch (err) {
      last = err;
      const status = err && err.status;
      if (status && status !== 429 && status < 500) throw err;
      await sleep(800 * (attempt + 1));
    }
  }
  throw last;
}

function pickOverviews(details) {
  const rows = details?.translations?.translations;
  let fa = '';
  let en = '';
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const text = String(row?.data?.overview || '').trim();
      if (!text) continue;
      if (row.iso_639_1 === 'fa' && !fa) fa = text;
      if (row.iso_639_1 === 'en' && !en) en = text;
    }
  }
  const main = String(details?.overview || '').trim();
  if (!fa && PERSIAN_RE.test(main)) fa = main;
  if (!en && main && !PERSIAN_RE.test(main)) en = main;
  return { overviewFa: fa, overviewEn: en };
}

function pickRelease(details, mediaType) {
  if (mediaType === 'tv') {
    const episode = details?.last_episode_to_air;
    return {
      releasedOn:
        (episode && episode.air_date) || details?.last_air_date || details?.first_air_date || null,
      latestSeason:
        episode && Number.isFinite(episode.season_number) ? episode.season_number : null,
    };
  }
  return { releasedOn: details?.release_date || null, latestSeason: null };
}

function maxSeason(raw) {
  try {
    const seasons = JSON.parse(raw || '{}').seasons;
    if (!Array.isArray(seasons)) return 0;
    return seasons.reduce((max, season) => Math.max(max, Number(season.season) || 0), 0);
  } catch {
    return 0;
  }
}

function candidates(db) {
  const rows = db
    .prepare(
      `SELECT i.imdb_id AS imdbId, i.type AS type, i.year AS year, i.sources_json AS sources,
              m.released_on AS releasedOn
       FROM items i
       LEFT JOIN title_meta m ON m.imdb_id = i.imdb_id
       WHERE i.year >= 2020
       ORDER BY i.year DESC, i.sort_index`,
    )
    .all();
  return rows.filter((row) => {
    if (row.releasedOn) return false;
    if (row.year >= 2026) return true;
    return row.type === 'series' && maxSeason(row.sources) >= 2;
  });
}

async function main() {
  const key = readTmdbKey();
  if (!key) {
    log('TMDB key missing');
    process.exit(1);
  }
  const db = openCatalogDb();
  const rows = candidates(db);
  log('due', rows.length);
  const save = db.prepare(
    `INSERT INTO title_meta (
       imdb_id, overview_fa, overview_en, poster_path, backdrop_path,
       released_on, latest_season, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'partial')
     ON CONFLICT(imdb_id) DO UPDATE SET
       overview_fa = COALESCE(title_meta.overview_fa, excluded.overview_fa),
       overview_en = COALESCE(title_meta.overview_en, excluded.overview_en),
       poster_path = COALESCE(title_meta.poster_path, excluded.poster_path),
       backdrop_path = COALESCE(title_meta.backdrop_path, excluded.backdrop_path),
       released_on = excluded.released_on,
       latest_season = excluded.latest_season`,
  );
  let filled = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    try {
      const found = await tmdbJsonRetry(
        `https://api.themoviedb.org/3/find/${encodeURIComponent(row.imdbId)}?external_source=imdb_id`,
        key,
      );
      const shows = Array.isArray(found?.tv_results) ? found.tv_results : [];
      const movies = Array.isArray(found?.movie_results) ? found.movie_results : [];
      const hit =
        row.type === 'series'
          ? shows[0]?.id
            ? { mediaType: 'tv', id: shows[0].id }
            : movies[0]?.id
              ? { mediaType: 'movie', id: movies[0].id }
              : null
          : movies[0]?.id
            ? { mediaType: 'movie', id: movies[0].id }
            : shows[0]?.id
              ? { mediaType: 'tv', id: shows[0].id }
              : null;
      if (!hit) {
        save.run(row.imdbId, null, null, null, null, '1970-01-01', null);
        continue;
      }
      const details = await tmdbJsonRetry(
        `https://api.themoviedb.org/3/${hit.mediaType}/${hit.id}?language=fa-IR&append_to_response=translations`,
        key,
      );
      if (!details) continue;
      const { overviewFa, overviewEn } = pickOverviews(details);
      const release = pickRelease(details, hit.mediaType);
      save.run(
        row.imdbId,
        overviewFa || null,
        overviewEn || null,
        details.poster_path || null,
        details.backdrop_path || null,
        release.releasedOn || '1970-01-01',
        release.latestSeason,
      );
      filled += 1;
    } catch (err) {
      log('fail', row.imdbId, err instanceof Error ? err.message : String(err));
    }
    if ((i + 1) % 10 === 0 || i + 1 === rows.length) {
      log('progress', `${i + 1}/${rows.length}`, `filled=${filled}`);
    }
  }
  db.close();
  log('done', filled);
}

main().catch((err) => {
  console.error('[fill-fresh] FATAL', err);
  process.exit(1);
});
