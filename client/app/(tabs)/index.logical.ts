import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContinueWatchingEntry } from '../../lib/catalog/continueWatching';
import { fetchCatalogPage } from '../../lib/catalog/remoteCatalog';
import type { IndexedCatalogItem } from '../../lib/catalog/types';

export type WatchingRow = {
  item: IndexedCatalogItem;
  entry: ContinueWatchingEntry;
};

function takeLimit(limit: number) {
  return Math.max(1, Math.min(20, limit));
}

export function useHomeShelves(
  favoriteIds: string[],
  shelfLimit: number,
  favoriteLimit: number,
) {
  const [movies2026, setMovies2026] = useState<IndexedCatalogItem[]>([]);
  const [topMovies, setTopMovies] = useState<IndexedCatalogItem[]>([]);
  const [topSeries, setTopSeries] = useState<IndexedCatalogItem[]>([]);
  const [favorites, setFavorites] = useState<IndexedCatalogItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    const limit = takeLimit(shelfLimit);
    void Promise.all([
      fetchCatalogPage({
        type: 'movie',
        yearFrom: 2026,
        yearTo: 2026,
        sort: 'rating',
        limit,
      }),
      fetchCatalogPage({ type: 'movie', sort: 'rating', limit }),
      fetchCatalogPage({ type: 'series', sort: 'rating', limit }),
    ])
      .then(([year, movies, series]) => {
        if (cancelled) return;
        setMovies2026(year.items);
        setTopMovies(movies.items);
        setTopSeries(series.items);
      })
      .catch(() => {
        if (cancelled) return;
        setMovies2026([]);
        setTopMovies([]);
        setTopSeries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [shelfLimit]);

  const favoriteKey = favoriteIds.slice(0, takeLimit(favoriteLimit)).join(',');

  useEffect(() => {
    const ids = favoriteKey ? favoriteKey.split(',') : [];
    if (ids.length === 0) {
      setFavorites([]);
      return;
    }
    let cancelled = false;
    void fetchCatalogPage({ ids, limit: ids.length })
      .then((page) => {
        if (!cancelled) setFavorites(page.items);
      })
      .catch(() => {
        if (!cancelled) setFavorites([]);
      });
    return () => {
      cancelled = true;
    };
  }, [favoriteKey]);

  return { movies2026, topMovies, topSeries, favorites };
}

export function useContinueCards(entries: ContinueWatchingEntry[], limit: number) {
  const slice = entries.slice(0, takeLimit(limit));
  const key = slice.map((entry) => `${entry.imdbId}:${entry.updatedAt}`).join('|');
  const sliceRef = useRef(slice);
  sliceRef.current = slice;
  const [rows, setRows] = useState<WatchingRow[]>([]);

  useEffect(() => {
    const current = sliceRef.current;
    if (current.length === 0) {
      setRows([]);
      return;
    }
    let cancelled = false;
    void fetchCatalogPage({ ids: current.map((entry) => entry.imdbId), limit: current.length })
      .then((page) => {
        if (cancelled) return;
        const byId = new Map(page.items.map((item) => [item.imdbId, item]));
        const next: WatchingRow[] = [];
        for (const entry of current) {
          const item = byId.get(entry.imdbId);
          if (item) next.push({ item, entry });
        }
        setRows(next);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return rows;
}

export function continueWatchingRouteParams(
  item: IndexedCatalogItem,
  entry: ContinueWatchingEntry,
) {
  return {
    id: item.imdbId,
    resumeUri: entry.uri,
    resumeKey: entry.key,
    resumeAt: String(Math.floor(entry.position)),
    resumeTitle: entry.sourceTitle,
    resumeEdition: entry.edition,
    resumeReferer: entry.referer ?? '',
    resumeEpisodeIndex: entry.episodeIndex ? String(entry.episodeIndex) : '',
    resumeEpisodeCount: entry.episodeCount ? String(entry.episodeCount) : '',
    autoplay: '1',
  };
}

export function useConfirmRemoveWatching(dismiss: (imdbId: string) => void) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const requestRemove = useCallback((imdbId: string) => {
    setPendingId(imdbId);
  }, []);
  const cancelRemove = useCallback(() => {
    setPendingId(null);
  }, []);
  const confirmRemove = useCallback(() => {
    if (!pendingId) return;
    dismiss(pendingId);
    setPendingId(null);
  }, [dismiss, pendingId]);
  return {
    confirmOpen: pendingId != null,
    requestRemove,
    cancelRemove,
    confirmRemove,
  };
}
