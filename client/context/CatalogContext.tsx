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
  forgetStoredContinue,
  isUnfinished,
  removeContinueWatching,
  upsertContinueWatching,
  type ContinueWatchingEntry,
} from '../lib/catalog/continueWatching';
import {
  addRemoteFavorite,
  deleteRemoteFavorite,
  fetchRemoteFavorites,
} from '../lib/auth/favorites';
import {
  deleteRemoteProgress,
  fetchRemoteProgress,
  pushRemoteProgress,
} from '../lib/auth/progress';
import { forgetStoredFavorites } from '../lib/catalog/favorites';
import { fetchCatalogTitle, fetchCatalogVersion } from '../lib/catalog/remoteCatalog';
import type { IndexedCatalogItem } from '../lib/catalog/types';

export type CatalogStatus = 'loading' | 'ready' | 'error';

type CatalogContextValue = {
  count: number;
  status: CatalogStatus;
  refresh: () => void;
  loadTitle: (imdbId: string) => Promise<IndexedCatalogItem>;
  findById: (imdbId: string) => IndexedCatalogItem | undefined;
  favoriteIds: string[];
  continueEntries: ContinueWatchingEntry[];
  isFavorite: (imdbId: string) => boolean;
  toggleFavorite: (imdbId: string) => void;
  recordProgress: (entry: Omit<ContinueWatchingEntry, 'updatedAt'>) => void;
  dismissContinueWatching: (imdbId: string) => void;
};

const CatalogContext = createContext<CatalogContextValue | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState<CatalogStatus>('loading');
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [continueEntries, setContinueEntries] = useState<ContinueWatchingEntry[]>(
    [],
  );
  const favoriteIdsRef = useRef<string[]>([]);
  const favoriteGen = useRef(0);
  const favoriteQueue = useRef<Promise<void>>(Promise.resolve());
  const syncToken = useRef(0);

  const syncFromServer = useCallback(async () => {
    const token = syncToken.current + 1;
    syncToken.current = token;
    const stale = () => token !== syncToken.current;
    try {
      const version = await fetchCatalogVersion();
      if (stale()) return;
      setCount(version.count);
      setStatus('ready');
    } catch {
      if (stale()) return;
      setStatus((current) => (current === 'ready' ? current : 'error'));
    }
  }, []);

  useEffect(() => {
    void syncFromServer();
  }, [syncFromServer]);

  useEffect(() => {
    let cancelled = false;
    const generation = favoriteGen.current;
    void forgetStoredFavorites();
    void forgetStoredContinue();
    void (async () => {
      const [remoteFavorites, remoteProgress] = await Promise.all([
        fetchRemoteFavorites(),
        fetchRemoteProgress().catch(() => [] as ContinueWatchingEntry[]),
      ]);
      if (cancelled || favoriteGen.current !== generation) return;
      if (remoteFavorites) {
        favoriteIdsRef.current = remoteFavorites;
        setFavoriteIds(remoteFavorites);
      }
      setContinueEntries(remoteProgress);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(() => {
    setStatus((current) => (current === 'ready' ? current : 'loading'));
    void syncFromServer();
  }, [syncFromServer]);

  const loadTitle = useCallback(
    (imdbId: string) => fetchCatalogTitle(imdbId),
    [],
  );

  const findById = useCallback((_imdbId: string) => undefined, []);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (imdbId: string) => favoriteSet.has(imdbId),
    [favoriteSet],
  );

  const toggleFavorite = useCallback((imdbId: string) => {
    const id = imdbId.trim();
    if (!/^tt\d{5,}$/i.test(id)) return;
    favoriteGen.current += 1;
    const generation = favoriteGen.current;
    const has = favoriteIdsRef.current.includes(id);
    const next = (
      has ? favoriteIdsRef.current.filter((item) => item !== id) : [id, ...favoriteIdsRef.current]
    ).slice(0, 500);
    favoriteIdsRef.current = next;
    setFavoriteIds(next);
    favoriteQueue.current = favoriteQueue.current.then(async () => {
      const ok = has ? await deleteRemoteFavorite(id) : await addRemoteFavorite(id);
      if (ok || favoriteGen.current !== generation) return;
      const reverted = (
        has
          ? [id, ...favoriteIdsRef.current.filter((item) => item !== id)]
          : favoriteIdsRef.current.filter((item) => item !== id)
      ).slice(0, 500);
      favoriteIdsRef.current = reverted;
      setFavoriteIds(reverted);
    });
  }, []);

  const recordProgress = useCallback(
    (entry: Omit<ContinueWatchingEntry, 'updatedAt'>) => {
      const stamped = { ...entry, updatedAt: Date.now() };
      let changed = false;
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
        const next = upsertContinueWatching(prev, stamped);
        if (next === prev) return prev;
        changed = true;
        return next;
      });
      if (!changed) return;
      void (async () => {
        const ok = isUnfinished(stamped.position, stamped.duration)
          ? await pushRemoteProgress(stamped)
          : await deleteRemoteProgress(entry.imdbId);
        if (ok) return;
        const remote = await fetchRemoteProgress().catch(() => null);
        if (remote) setContinueEntries(remote);
      })();
    },
    [],
  );

  const dismissContinueWatching = useCallback((imdbId: string) => {
    const id = imdbId.trim();
    if (!id) return;
    let changed = false;
    setContinueEntries((prev) => {
      const next = removeContinueWatching(prev, id);
      if (next === prev) return prev;
      changed = true;
      return next;
    });
    if (!changed) return;
    void (async () => {
      const ok = await deleteRemoteProgress(id);
      if (ok) return;
      const remote = await fetchRemoteProgress().catch(() => null);
      if (remote) setContinueEntries(remote);
    })();
  }, []);

  const value = useMemo<CatalogContextValue>(
    () => ({
      count,
      status,
      refresh,
      loadTitle,
      findById,
      favoriteIds,
      continueEntries,
      isFavorite,
      toggleFavorite,
      recordProgress,
      dismissContinueWatching,
    }),
    [
      count,
      status,
      refresh,
      loadTitle,
      findById,
      favoriteIds,
      continueEntries,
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
