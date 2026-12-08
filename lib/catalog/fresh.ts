import { authorizedFetch } from '../auth/http';
import type { CatalogItem } from './types';
import { catalogApiUrl, storedMediaProxyUrl } from './webProxy';

export type FreshItem = {
  imdbId: string;
  title: string;
  titleFa: string | null;
  year: number | null;
  type: string;
  imdbRating: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  overview: string | null;
  genres: string[];
  releasedOn: string | null;
  latestSeason: number | null;
};

function asFresh(raw: unknown): FreshItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<FreshItem>;
  if (typeof row.imdbId !== 'string' || typeof row.title !== 'string') return null;
  return {
    imdbId: row.imdbId,
    title: row.title,
    titleFa: typeof row.titleFa === 'string' && row.titleFa ? row.titleFa : null,
    year: typeof row.year === 'number' ? row.year : null,
    type: typeof row.type === 'string' && row.type ? row.type : 'movie',
    imdbRating: typeof row.imdbRating === 'number' ? row.imdbRating : null,
    posterUrl: storedMediaProxyUrl(row.posterUrl),
    backdropUrl: storedMediaProxyUrl(row.backdropUrl),
    overview: typeof row.overview === 'string' && row.overview ? row.overview : null,
    genres: Array.isArray(row.genres)
      ? row.genres.filter((genre): genre is string => typeof genre === 'string')
      : [],
    releasedOn: typeof row.releasedOn === 'string' ? row.releasedOn : null,
    latestSeason: typeof row.latestSeason === 'number' ? row.latestSeason : null,
  };
}

export function freshCatalogItem(item: FreshItem): CatalogItem {
  return {
    index: 0,
    title: item.title,
    titleFa: item.titleFa ?? undefined,
    year: item.year ?? undefined,
    imdbId: item.imdbId,
    type: item.type,
    imdbVotes: null,
    imdbRating: item.imdbRating,
    urls: [],
    posterUrl: item.posterUrl,
  };
}

export async function fetchFresh(): Promise<FreshItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/catalog/fresh'), {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return [];
    return body
      .map((row) => asFresh(row))
      .filter((row): row is FreshItem => row != null);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('TIMEOUT');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
