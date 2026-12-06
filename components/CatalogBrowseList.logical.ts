import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { fetchCatalogGenres, fetchCatalogPage } from '../lib/catalog/remoteCatalog';
import type { IndexedCatalogItem } from '../lib/catalog/types';
import { CATALOG_PAGE_SIZE } from '../lib/catalog/page.type';
import type { CatalogPageQuery } from '../lib/catalog/page.type';
import type {
  ActiveBrowseChip,
  BrowseFilterMenu,
  BrowseFilterOptions,
  BrowseMetaFilter,
  CatalogBrowseSource,
  RatingFilterOption,
  YearFilterOption,
} from './CatalogBrowseList.type';

export const ratingFilterOptions: RatingFilterOption[] = [
  { id: 'under-6', label: 'زیر ۶', min: null, max: 6 },
  { id: '6-7', label: 'از ۶ تا ۷', min: 6, max: 7 },
  { id: '7-8', label: 'از ۷ تا ۸', min: 7, max: 8 },
  { id: '8-9', label: 'از ۸ تا ۹', min: 8, max: 9 },
  { id: '9-up', label: '۹ به بالا', min: 9, max: null },
];

export const emptyBrowseFilter: BrowseMetaFilter = {
  genres: [],
  yearId: null,
  ratingId: null,
};

function faYear(year: number) {
  return year.toLocaleString('fa-IR', { useGrouping: false });
}

function buildYearFilterOptions(): YearFilterOption[] {
  const options: YearFilterOption[] = [2026, 2025, 2024].map((year) => ({
    id: String(year),
    label: faYear(year),
    from: year,
    to: year,
  }));
  let end = 2023;
  while (end >= 1980) {
    const start = Math.max(1980, end - 4);
    options.push({
      id: `${start}-${end}`,
      label: `${faYear(start)} تا ${faYear(end)}`,
      from: start,
      to: end,
    });
    end = start - 1;
  }
  options.push({
    id: 'before-1980',
    label: 'قبل از ۱۹۸۰',
    from: null,
    to: 1979,
  });
  return options;
}

export const yearFilterOptions = buildYearFilterOptions();

export function browseFilterActive(meta: BrowseMetaFilter) {
  return meta.genres.length > 0 || meta.yearId != null || meta.ratingId != null;
}

export function activeBrowseChips(meta: BrowseMetaFilter): ActiveBrowseChip[] {
  const chips: ActiveBrowseChip[] = meta.genres.map((genre) => ({
    id: `genre:${genre}`,
    label: genre,
  }));
  const year = yearFilterOptions.find((option) => option.id === meta.yearId);
  if (year) chips.push({ id: 'year', label: year.label });
  const rating = ratingFilterOptions.find((option) => option.id === meta.ratingId);
  if (rating) chips.push({ id: 'rating', label: rating.label });
  return chips;
}

export function withoutBrowseChip(meta: BrowseMetaFilter, id: string): BrowseMetaFilter {
  if (id.startsWith('genre:')) {
    const genre = id.slice('genre:'.length);
    return { ...meta, genres: meta.genres.filter((item) => item !== genre) };
  }
  if (id === 'year') return { ...meta, yearId: null };
  if (id === 'rating') return { ...meta, ratingId: null };
  return meta;
}

const SHEET_OFFSET = 720;

export function useBrowseSheetMotion(open: boolean) {
  const [mounted, setMounted] = useState(open);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(SHEET_OFFSET)).current;

  useEffect(() => {
    if (open) {
      if (!mounted) {
        opacity.setValue(0);
        translateY.setValue(SHEET_OFFSET);
        setMounted(true);
      }
      return;
    }
    if (!mounted) return;
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: SHEET_OFFSET,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => animation.stop();
  }, [mounted, open, opacity, translateY]);

  useEffect(() => {
    if (!open || !mounted) return;
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [mounted, open, opacity, translateY]);

  return {
    mounted,
    backdropStyle: { opacity },
    sheetStyle: { transform: [{ translateY }] },
  };
}

export function useBrowseFilter(genreNames: string[]) {
  const [meta, setMeta] = useState<BrowseMetaFilter>(emptyBrowseFilter);
  const [open, setOpenState] = useState(false);
  const [menu, setMenu] = useState<BrowseFilterMenu>(null);
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (!next) setMenu(null);
  }, []);
  const toggleMenu = useCallback((next: Exclude<BrowseFilterMenu, null>) => {
    setMenu((prev) => (prev === next ? null : next));
  }, []);
  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);
  const options = useMemo<BrowseFilterOptions>(() => ({ genres: genreNames }), [genreNames]);
  const chips = useMemo(() => activeBrowseChips(meta), [meta]);
  const filterKey = useMemo(() => JSON.stringify(meta), [meta]);
  const toggleGenre = (genre: string) => {
    setMeta((prev) => ({
      ...prev,
      genres: prev.genres.includes(genre)
        ? prev.genres.filter((item) => item !== genre)
        : [...prev.genres, genre],
    }));
  };
  const clear = () => {
    setMeta(emptyBrowseFilter);
    setMenu(null);
  };
  return {
    meta,
    setMeta,
    open,
    setOpen,
    menu,
    toggleMenu,
    closeMenu,
    options,
    active: chips.length > 0,
    chips,
    filterKey,
    toggleGenre,
    clear,
  };
}

function pageQuery(
  source: CatalogBrowseSource,
  meta: BrowseMetaFilter,
  query: string,
  offset: number,
): CatalogPageQuery {
  const year = yearFilterOptions.find((option) => option.id === meta.yearId);
  const rating = ratingFilterOptions.find((option) => option.id === meta.ratingId);
  return {
    offset,
    limit: CATALOG_PAGE_SIZE,
    type: source.kind === 'favorites' ? undefined : source.kind,
    q: query,
    genres: meta.genres,
    yearFrom: year?.from,
    yearTo: year?.to,
    ratingMin: rating?.min,
    ratingMax: rating?.max,
    ids: source.kind === 'favorites' ? source.ids : undefined,
  };
}

export function useCatalogBrowse(source: CatalogBrowseSource, query: string, showFilters: boolean) {
  const [genreNames, setGenreNames] = useState<string[]>([]);
  const filter = useBrowseFilter(genreNames);
  const [items, setItems] = useState<IndexedCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pageStatus, setPageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const tokenRef = useRef(0);
  const itemsRef = useRef(items);
  const loadingRef = useRef(false);
  itemsRef.current = items;
  const sourceRef = useRef(source);
  const metaRef = useRef(filter.meta);
  const queryTextRef = useRef(debouncedQuery);
  sourceRef.current = source;
  metaRef.current = filter.meta;
  queryTextRef.current = debouncedQuery;
  const idsKey = source.kind === 'favorites' ? source.ids.join(',') : '';

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!showFilters || source.kind === 'favorites') return;
    let cancelled = false;
    void fetchCatalogGenres(source.kind)
      .then((names) => {
        if (!cancelled) setGenreNames(names);
      })
      .catch(() => {
        if (!cancelled) setGenreNames([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showFilters, source.kind]);

  const queryKey = `${source.kind}|${idsKey}|${debouncedQuery}|${filter.filterKey}`;

  useEffect(() => {
    const token = ++tokenRef.current;
    if (source.kind === 'favorites' && source.ids.length === 0) {
      setItems([]);
      setTotal(0);
      setPageStatus('ready');
      return;
    }
    setPageStatus('loading');
    loadingRef.current = true;
    void fetchCatalogPage(pageQuery(sourceRef.current, metaRef.current, debouncedQuery, 0))
      .then((page) => {
        if (token !== tokenRef.current) return;
        setItems(page.items);
        setTotal(page.total);
        setPageStatus('ready');
      })
      .catch(() => {
        if (token !== tokenRef.current) return;
        setItems([]);
        setTotal(0);
        setPageStatus('error');
      })
      .finally(() => {
        if (token === tokenRef.current) loadingRef.current = false;
      });
  }, [queryKey, debouncedQuery, source.kind, idsKey]);

  const reload = useCallback(() => {
    const token = ++tokenRef.current;
    if (source.kind === 'favorites' && source.ids.length === 0) {
      setItems([]);
      setTotal(0);
      setPageStatus('ready');
      return;
    }
    setPageStatus(itemsRef.current.length > 0 ? 'ready' : 'loading');
    loadingRef.current = true;
    void fetchCatalogPage(pageQuery(sourceRef.current, metaRef.current, queryTextRef.current, 0))
      .then((page) => {
        if (token !== tokenRef.current) return;
        setItems(page.items);
        setTotal(page.total);
        setPageStatus('ready');
      })
      .catch(() => {
        if (token !== tokenRef.current) return;
        if (itemsRef.current.length === 0) setPageStatus('error');
      })
      .finally(() => {
        if (token === tokenRef.current) loadingRef.current = false;
      });
  }, [source.kind, idsKey]);

  const loadMore = useCallback(() => {
    if (loadingRef.current) return;
    const offset = itemsRef.current.length;
    if (offset === 0 || offset >= total) return;
    const token = tokenRef.current;
    loadingRef.current = true;
    void fetchCatalogPage(pageQuery(sourceRef.current, metaRef.current, queryTextRef.current, offset))
      .then((page) => {
        if (token !== tokenRef.current) return;
        setItems((prev) => (prev.length === offset ? [...prev, ...page.items] : prev));
        setTotal(page.total);
      })
      .catch(() => undefined)
      .finally(() => {
        if (token === tokenRef.current) loadingRef.current = false;
      });
  }, [total]);

  return {
    ...filter,
    items,
    total,
    pageStatus,
    reload,
    loadMore,
  };
}
