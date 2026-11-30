import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getContinueWatching,
  persistContinueWatching,
  removeContinueWatching,
  upsertContinueWatching,
  type ContinueWatchingEntry,
} from '../lib/catalog/continueWatching';
import { getMeta, loadAllItems, replaceAllItems, setMeta } from '../lib/catalog/db';
import {
  getFavoriteIds,
  persistFavoriteIds,
} from '../lib/catalog/favorites';
import {
  clearTitleCache,
  fetchCatalogIndex,
  fetchCatalogTitle,
  fetchCatalogVersion,
  normalizeCatalogItem,
} from '../lib/catalog/remoteCatalog';
import { findByImdbId, findManyByImdbIds, searchCatalog } from '../lib/catalog/search';
import { isSeriesItem, type IndexedCatalogItem } from '../lib/catalog/types';

export type CatalogStatus = 'loading' | 'ready' | 'error';

type CatalogContextValue = {
  count: number;
  status: CatalogStatus;
  refresh: () => void;
  loadTitle: (imdbId: string) => Promise<IndexedCatalogItem>;
  search: (query: string) => IndexedCatalogItem[];
  findById: (imdbId: string) => IndexedCatalogItem | undefined;
  movies: IndexedCatalogItem[];
  series: IndexedCatalogItem[];
  favorites: IndexedCatalogItem[];
  continueWatching: Array<{
    item: IndexedCatalogItem;
    entry: ContinueWatchingEntry;
  }>;
  isFavorite: (imdbId: string) => boolean;
  toggleFavorite: (imdbId: string) => void;
  recordProgress: (entry: Omit<ContinueWatchingEntry, 'updatedAt'>) => void;
  dismissContinueWatching: (imdbId: string) => void;
};

const CatalogContext = createContext<CatalogContextValue | null>(null);

function cacheHasGenres(items: IndexedCatalogItem[]): boolean {
  return items.some((item) => (item.genres?.length ?? 0) > 0);
}

function normalizeCachedItems(items: IndexedCatalogItem[]): IndexedCatalogItem[] {
  const out: IndexedCatalogItem[] = [];
  for (const item of items) {
    const row = normalizeCatalogItem(item);
    if (row) out.push(row);
  }
  return out.length ? out : items;
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<IndexedCatalogItem[]>([]);
  const [status, setStatus] = useState<CatalogStatus>('loading');
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [continueEntries, setContinueEntries] = useState<ContinueWatchingEntry[]>(
    [],
  );
  const itemsRef = useRef<IndexedCatalogItem[]>([]);
  itemsRef.current = items;
  const syncToken = useRef(0);

  const syncFromServer = useCallback(async () => {
    const token = syncToken.current + 1;
    syncToken.current = token;
    const stale = () => token !== syncToken.current;

    let cached: IndexedCatalogItem[] = [];
    try {
      cached = normalizeCachedItems(await loadAllItems());
      if (stale()) return;
      if (cached.length > 0) {
        setItems(cached);
        setStatus('ready');
      }
    } catch {
      cached = [];
    }

    try {
      const version = await fetchCatalogVersion();
      if (stale()) return;
      const revision = await getMeta('catalog_revision');
      const genresReady = cacheHasGenres(cached);
      if (
        revision === version.revision &&
        (cached.length > 0 || version.count === 0) &&
        genresReady
      ) {
        setStatus('ready');
        return;
      }
      const etag = genresReady ? await getMeta('catalog_etag') : null;
      const index = await fetchCatalogIndex(etag);
      if (stale()) return;
      if (index.notModified) {
        await setMeta('catalog_revision', version.revision);
        if (version.updatedAt) await setMeta('catalog_updated_at', version.updatedAt);
        setStatus('ready');
        return;
      }
      const synced = normalizeCachedItems(index.items);
      await replaceAllItems(synced);
      await setMeta('catalog_revision', version.revision);
      if (version.updatedAt) await setMeta('catalog_updated_at', version.updatedAt);
      if (index.etag) await setMeta('catalog_etag', index.etag);
      clearTitleCache();
      if (stale()) return;
      setItems(synced);
      setStatus('ready');
    } catch {
      if (stale()) return;
      setStatus(cached.length > 0 ? 'ready' : 'error');
    }
  }, []);

  useEffect(() => {
    void syncFromServer();
  }, [syncFromServer]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [ids, watching] = await Promise.all([
        getFavoriteIds(),
        getContinueWatching(),
      ]);
      if (cancelled) return;
      setFavoriteIds(ids);
      setContinueEntries(watching);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(() => {
    setStatus((current) => (itemsRef.current.length > 0 ? current : 'loading'));
    void syncFromServer();
  }, [syncFromServer]);

  const loadTitle = useCallback(
    (imdbId: string) => fetchCatalogTitle(imdbId),
    [],
  );

  const search = useCallback(
    (query: string) => searchCatalog(itemsRef.current, query),
    [],
  );

  const findById = useCallback(
    (imdbId: string) => findByImdbId(itemsRef.current, imdbId),
    [],
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (imdbId: string) => favoriteSet.has(imdbId),
    [favoriteSet],
  );

  const toggleFavorite = useCallback((imdbId: string) => {
    const id = imdbId.trim();
    if (!id) return;
    setFavoriteIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [id, ...prev];
      void persistFavoriteIds(next);
      return next;
    });
  }, []);

  const movies = useMemo(
    () => items.filter((item) => !isSeriesItem(item)),
    [items],
  );

  const series = useMemo(
    () => items.filter((item) => isSeriesItem(item)),
    [items],
  );

  const favorites = useMemo(
    () => findManyByImdbIds(items, favoriteIds),
    [items, favoriteIds],
  );

  const recordProgress = useCallback(
    (entry: Omit<ContinueWatchingEntry, 'updatedAt'>) => {
      setContinueEntries((prev) => {
        const current = prev.find((item) => item.imdbId === entry.imdbId);
        if (
          current &&
          current.uri === entry.uri &&
          Math.abs(current.position - entry.position) < 2 &&
          current.episodeIndex === entry.episodeIndex &&
          current.episodeCount === entry.episodeCount
        ) {
          return prev;
        }
        const next = upsertContinueWatching(prev, {
          ...entry,
          updatedAt: Date.now(),
        });
        if (next === prev) return prev;
        void persistContinueWatching(next);
        return next;
      });
    },
    [],
  );

  const dismissContinueWatching = useCallback((imdbId: string) => {
    const id = imdbId.trim();
    if (!id) return;
    setContinueEntries((prev) => {
      const next = removeContinueWatching(prev, id);
      if (next === prev) return prev;
      void persistContinueWatching(next);
      return next;
    });
  }, []);

  const continueWatching = useMemo(() => {
    const resolved: Array<{
      item: IndexedCatalogItem;
      entry: ContinueWatchingEntry;
    }> = [];
    for (const entry of continueEntries) {
      const item = findByImdbId(items, entry.imdbId);
      if (item) resolved.push({ item, entry });
    }
    return resolved;
  }, [continueEntries, items]);

  const value = useMemo<CatalogContextValue>(
    () => ({
      count: items.length,
      status,
      refresh,
      loadTitle,
      search,
      findById,
      movies,
      series,
      favorites,
      continueWatching,
      isFavorite,
      toggleFavorite,
      recordProgress,
      dismissContinueWatching,
    }),
    [
      items.length,
      status,
      refresh,
      loadTitle,
      search,
      findById,
      movies,
      series,
      favorites,
      continueWatching,
      isFavorite,
      toggleFavorite,
      recordProgress,
      dismissContinueWatching,
    ],
  );

  return (
    <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>
  );
}

export function useCatalog(): CatalogContextValue {
  const value = useContext(CatalogContext);
  if (!value) {
    throw new Error('useCatalog must be used within CatalogProvider');
  }
  return value;
}
