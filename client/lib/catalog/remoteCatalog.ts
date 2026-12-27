import { rewriteBrandText } from '../player/subtitleText';
import { authorizedFetch } from '../auth/http';
import type {
  CatalogCredit,
  CatalogDetails,
  CatalogSource,
  IndexedCatalogItem,
  SeriesSeason,
} from './types';
import type { CatalogPage, CatalogPageQuery } from './page.type';
import { catalogApiUrl, storedMediaProxyUrl } from './webProxy';

export type CatalogVersion = {
  revision: string;
  updatedAt: string | null;
  count: number;
};

const titleCache = new Map<string, IndexedCatalogItem>();
const titleInflight = new Map<string, Promise<IndexedCatalogItem>>();

function timeoutFor(path: string): number {
  return path.includes('/index') ? 90_000 : 30_000;
}

async function request(path: string, headers?: Record<string, string>): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutFor(path));
  try {
    return await authorizedFetch(catalogApiUrl(path), {
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('TIMEOUT');
    }
    throw new Error('NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCredit(raw: unknown): CatalogCredit | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as CatalogCredit;
  if (!row.name || typeof row.name !== 'string') return null;
  return {
    name: row.name,
    character: typeof row.character === 'string' ? row.character : null,
    profileUrl: storedMediaProxyUrl(row.profileUrl),
  };
}

function rewriteSources(urls: CatalogSource[]): CatalogSource[] {
  return urls.map((source) =>
    source && typeof source.title === 'string'
      ? { ...source, title: rewriteBrandText(source.title) }
      : source,
  );
}

function rewriteSeasons(seasons: SeriesSeason[]): SeriesSeason[] {
  return seasons.map((season) => ({
    ...season,
    options: (season.options || []).map((option) => ({
      ...option,
      quality:
        typeof option.quality === 'string'
          ? rewriteBrandText(option.quality)
          : option.quality,
      episodes: option.episodes,
    })),
  }));
}

function normalizeDetails(raw: unknown, _imdbId: string): CatalogDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as CatalogDetails;
  const genres = Array.isArray(row.genres)
    ? row.genres.filter((genre): genre is string => typeof genre === 'string')
    : [];
  const cast = Array.isArray(row.cast)
    ? row.cast
        .map((person) => normalizeCredit(person))
        .filter((person): person is CatalogCredit => person != null)
    : [];
  return {
    overview: typeof row.overview === 'string' ? rewriteBrandText(row.overview) : null,
    runtime: typeof row.runtime === 'number' ? row.runtime : null,
    genres,
    director: normalizeCredit(row.director),
    cast,
    backdropUrl: storedMediaProxyUrl(row.backdropUrl),
  };
}

export function normalizeCatalogItem(raw: unknown): IndexedCatalogItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<IndexedCatalogItem>;
  if (typeof row.imdbId !== 'string' || !row.imdbId) return null;
  if (typeof row.title !== 'string' || !row.title) return null;
  if (typeof row.searchKey !== 'string' || !row.searchKey) return null;
  return {
    index: typeof row.index === 'number' ? row.index : 0,
    title: rewriteBrandText(row.title),
    titleFa:
      typeof row.titleFa === 'string' && row.titleFa
        ? rewriteBrandText(row.titleFa)
        : undefined,
    year: typeof row.year === 'number' ? row.year : undefined,
    imdbId: row.imdbId,
    type: typeof row.type === 'string' && row.type ? row.type : 'movie',
    imdbVotes: typeof row.imdbVotes === 'number' ? row.imdbVotes : null,
    imdbRating: typeof row.imdbRating === 'number' ? row.imdbRating : null,
    searchKey: row.searchKey,
    urls: Array.isArray(row.urls) ? rewriteSources(row.urls) : [],
    seasons: Array.isArray(row.seasons) ? rewriteSeasons(row.seasons) : undefined,
    posterUrl: storedMediaProxyUrl(row.posterUrl),
    sourcesLoaded: row.sourcesLoaded === true,
    addedAt: typeof row.addedAt === 'string' ? row.addedAt : null,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
    details: normalizeDetails(row.details, row.imdbId),
    genres: Array.isArray(row.genres)
      ? row.genres.filter((genre): genre is string => typeof genre === 'string' && genre.length > 0)
      : undefined,
    runtime: typeof row.runtime === 'number' && row.runtime > 0 ? row.runtime : undefined,
  };
}

export async function fetchCatalogVersion(): Promise<CatalogVersion> {
  const response = await request('/api/catalog/version');
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const body = (await response.json()) as {
    revision?: unknown;
    updatedAt?: unknown;
    count?: unknown;
  };
  return {
    revision: String(body.revision ?? ''),
    updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : null,
    count: typeof body.count === 'number' ? body.count : 0,
  };
}

export async function fetchCatalogIndex(etag: string | null): Promise<
  | { notModified: true }
  | { notModified: false; etag: string | null; items: IndexedCatalogItem[] }
> {
  const headers: Record<string, string> = {};
  if (etag) headers['If-None-Match'] = etag;
  const response = await request('/api/catalog/index', headers);
  if (response.status === 304) return { notModified: true };
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new Error('BAD_INDEX');
  const items: IndexedCatalogItem[] = [];
  for (const row of body) {
    const item = normalizeCatalogItem(row);
    if (item) items.push(item);
  }
  return {
    notModified: false,
    etag: response.headers.get('etag'),
    items,
  };
}

export function peekCatalogTitle(imdbId: string): IndexedCatalogItem | undefined {
  return titleCache.get(imdbId);
}

export function clearTitleCache(): void {
  titleCache.clear();
  titleInflight.clear();
}

export function fetchCatalogTitle(imdbId: string): Promise<IndexedCatalogItem> {
  const cached = titleCache.get(imdbId);
  if (cached) return Promise.resolve(cached);
  const pending = titleInflight.get(imdbId);
  if (pending) return pending;
  const requestPromise = (async () => {
    const response = await request(
      `/api/catalog/title/${encodeURIComponent(imdbId)}`,
    );
    if (response.status === 404) throw new Error('NOT_FOUND');
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    const item = normalizeCatalogItem(await response.json());
    if (!item) throw new Error('BAD_TITLE');
    titleCache.set(imdbId, item);
    return item;
  })();
  titleInflight.set(imdbId, requestPromise);
  return requestPromise.finally(() => {
    titleInflight.delete(imdbId);
  });
}

function pageSearch(query: CatalogPageQuery): string {
  const params = new URLSearchParams();
  if (query.offset) params.set('offset', String(query.offset));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.type) params.set('type', query.type);
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.genres?.length) params.set('genres', query.genres.join(','));
  if (query.yearFrom != null) params.set('yearFrom', String(query.yearFrom));
  if (query.yearTo != null) params.set('yearTo', String(query.yearTo));
  if (query.ratingMin != null) params.set('ratingMin', String(query.ratingMin));
  if (query.ratingMax != null) params.set('ratingMax', String(query.ratingMax));
  if (query.sort) params.set('sort', query.sort);
  if (query.ids) params.set('ids', query.ids.join(','));
  const text = params.toString();
  return text ? `?${text}` : '';
}

export async function fetchCatalogPage(query: CatalogPageQuery = {}): Promise<CatalogPage> {
  const response = await request(`/api/catalog/page${pageSearch(query)}`);
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const body = (await response.json()) as { total?: unknown; items?: unknown };
  const items = Array.isArray(body.items)
    ? body.items
        .map((row) => normalizeCatalogItem(row))
        .filter((item): item is IndexedCatalogItem => item != null)
    : [];
  return {
    total: typeof body.total === 'number' ? body.total : items.length,
    items,
  };
}

export async function fetchCatalogGenres(type: 'movie' | 'series'): Promise<string[]> {
  const response = await request(`/api/catalog/genres?type=${type}`);
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const body = (await response.json()) as { genres?: unknown };
  return Array.isArray(body.genres)
    ? body.genres.filter((genre): genre is string => typeof genre === 'string' && genre.length > 0)
    : [];
}
