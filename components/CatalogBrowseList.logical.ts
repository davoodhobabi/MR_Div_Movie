import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { persianGenre } from '../lib/catalog/genres';
import { catalogScores } from '../lib/catalog/rating';
import { filterCatalog } from '../lib/catalog/search';
import type { IndexedCatalogItem } from '../lib/catalog/types';
import type {
  ActiveBrowseChip,
  BrowseFilterMenu,
  BrowseFilterOptions,
  BrowseMetaFilter,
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

function normalizedGenres(genres: string[] | undefined) {
  const names: string[] = [];
  for (const genre of genres ?? []) {
    const label = persianGenre(genre);
    if (!label || names.includes(label)) continue;
    names.push(label);
  }
  return names;
}

function matchesYear(year: number | undefined, yearId: string | null) {
  if (!yearId) return true;
  const option = yearFilterOptions.find((item) => item.id === yearId);
  if (!option) return true;
  if (year == null) return false;
  if (option.from != null && year < option.from) return false;
  if (option.to != null && year > option.to) return false;
  return true;
}

function matchesRating(rating: number | null, ratingId: string | null) {
  if (!ratingId) return true;
  const option = ratingFilterOptions.find((item) => item.id === ratingId);
  if (!option) return true;
  if (rating == null) return false;
  if (option.min != null && rating < option.min) return false;
  if (option.max != null && rating >= option.max) return false;
  return true;
}

function includesAll(genres: string[] | undefined, selected: string[]) {
  if (selected.length === 0) return true;
  const have = genres ?? [];
  return selected.every((genre) => have.includes(genre));
}

export function matchesBrowseFilter(item: IndexedCatalogItem, meta: BrowseMetaFilter) {
  if (!includesAll(normalizedGenres(item.genres), meta.genres)) return false;
  if (!matchesYear(item.year, meta.yearId)) return false;
  if (!matchesRating(catalogScores(item).rating, meta.ratingId)) return false;
  return true;
}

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

export function useBrowseFilter(items: IndexedCatalogItem[], query: string) {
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
  const options = useMemo<BrowseFilterOptions>(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const genre of normalizedGenres(item.genres)) {
        counts.set(genre, (counts.get(genre) ?? 0) + 1);
      }
    }
    const genres = [...counts.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'fa'))
      .map(([name]) => name);
    return { genres };
  }, [items]);
  const visible = useMemo(() => {
    const filtered = browseFilterActive(meta)
      ? items.filter((item) => matchesBrowseFilter(item, meta))
      : items;
    return query.trim() ? filterCatalog(filtered, query) : filtered;
  }, [items, meta, query]);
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
    visible,
    active: chips.length > 0,
    chips,
    filterKey,
    toggleGenre,
    clear,
  };
}
