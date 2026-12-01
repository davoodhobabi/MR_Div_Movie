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
  isUnfinished,
  persistContinueWatching,
  removeContinueWatching,
  upsertContinueWatching,
  type ContinueWatchingEntry,
} from '../lib/catalog/continueWatching';
import {
  addRemoteFavorite,
  deleteRemoteFavorite,
  fetchRemoteFavorites,
  reconcileFavorites,
} from '../lib/auth/favorites';
import {
  deleteRemoteProgress,
  fetchRemoteProgress,
  mergeContinue,
  pushRemoteProgress,
} from '../lib/auth/progress';
import { getMeta, loadAllItems, replaceAllItems, setMeta } from '../lib/catalog/db';
import { loadFavoriteStore, persistFavoriteStore } from '../lib/catalog/favorites';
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
  const favoriteIdsRef = useRef<string[]>([]);
  const favoriteSeen = useRef<string[]>([]);
  const favoriteGen = useRef(0);
  const favoriteQueue = useRef<Promise<void>>(Promise.resolve());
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
    const generation = favoriteGen.current;
    (async () => {
      const [store, watching] = await Promise.all([
        loadFavoriteStore(),
        getContinueWatching(),
      ]);
      if (!cancelled && favoriteGen.current === generation) {
        favoriteIdsRef.current = store.ids;
        favoriteSeen.current = store.seen;
        setFavoriteIds(store.ids);
      }
      let entries = watching;
      try {
        const remote = await fetchRemoteProgress();
        entries = mergeContinue(watching, remote);
        await persistContinueWatching(entries);
        for (const entry of entries) {
          const local = watching.find((item) => item.imdbId === entry.imdbId);
          const fromServer = remote.find((item) => item.imdbId === entry.imdbId);
          if (!fromServer || (local && local.updatedAt > fromServer.updatedAt)) {
            void pushRemoteProgress(entry);
          }
        }
      } catch {
        entries = watching;
      }
      if (!cancelled) setContinueEntries(entries);
      favoriteQueue.current = favoriteQueue.current.then(async () => {
        if (cancelled || favoriteGen.current !== generation) return;
        const remoteFavorites = await fetchRemoteFavorites();
        if (cancelled || favoriteGen.current !== generation || !remoteFavorites) return;
        const plan = reconcileFavorites(
          favoriteIdsRef.current,
          favoriteSeen.current,
          remoteFavorites,
        );
        const pushed = new Set<string>();
        for (const id of plan.push) {
          if (cancelled || favoriteGen.current !== generation) return;
          if (await addRemoteFavorite(id)) pushed.add(id);
        }
        for (const id of plan.drop) {
          if (cancelled || favoriteGen.current !== generation) return;
          await deleteRemoteFavorite(id);
        }
        if (cancelled || favoriteGen.current !== generation) return;
        const seen = plan.ids.filter((id) => !plan.push.includes(id) || pushed.has(id));
        favoriteIdsRef.current = plan.ids;
        favoriteSeen.current = seen;
        setFavoriteIds(plan.ids);
        await persistFavoriteStore({ ids: plan.ids, seen });
      });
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
    if (!/^tt\d{5,}$/i.test(id)) return;
    favoriteGen.current += 1;
    const has = favoriteIdsRef.current.includes(id);
    const next = (
      has ? favoriteIdsRef.current.filter((item) => item !== id) : [id, ...favoriteIdsRef.current]
    ).slice(0, 500);
    favoriteIdsRef.current = next;
    setFavoriteIds(next);
    void persistFavoriteStore({ ids: next, seen: favoriteSeen.current });
    favoriteQueue.current = favoriteQueue.current.then(async () => {
      const ok = has ? await deleteRemoteFavorite(id) : await addRemoteFavorite(id);
      if (!ok) return;
      const current = favoriteIdsRef.current;
      if (current.includes(id) === has) return;
      const seen = new Set(favoriteSeen.current);
      if (current.includes(id)) seen.add(id);
      else seen.delete(id);
      favoriteSeen.current = current.filter((item) => seen.has(item));
      await persistFavoriteStore({ ids: current, seen: favoriteSeen.current });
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
        const stamped = { ...entry, updatedAt: Date.now() };
        const next = upsertContinueWatching(prev, stamped);
        if (next === prev) return prev;
        void persistContinueWatching(next);
        if (!isUnfinished(stamped.position, stamped.duration)) {
          void deleteRemoteProgress(entry.imdbId);
        } else {
          const saved = next.find((item) => item.imdbId === entry.imdbId);
          if (saved) void pushRemoteProgress(saved);
        }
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
      void deleteRemoteProgress(id);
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
