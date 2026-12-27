import type { IndexedCatalogItem } from '../lib/catalog/types';

export type BrowseFilterMenu = 'genre' | 'year' | 'rating' | null;

export type YearFilterOption = {
  id: string;
  label: string;
  from: number | null;
  to: number | null;
};

export type RatingFilterOption = {
  id: string;
  label: string;
  min: number | null;
  max: number | null;
};

export type BrowseMetaFilter = {
  genres: string[];
  yearId: string | null;
  ratingId: string | null;
};

export type ActiveBrowseChip = {
  id: string;
  label: string;
};

export type BrowseFilterOptions = {
  genres: string[];
};

export type CatalogBrowseSource =
  | { kind: 'movie' | 'series' }
  | { kind: 'favorites'; ids: string[] };

export type BrowseState = {
  meta: BrowseMetaFilter;
  setMeta: (next: BrowseMetaFilter | ((prev: BrowseMetaFilter) => BrowseMetaFilter)) => void;
  open: boolean;
  setOpen: (next: boolean) => void;
  menu: BrowseFilterMenu;
  toggleMenu: (next: Exclude<BrowseFilterMenu, null>) => void;
  closeMenu: () => void;
  options: BrowseFilterOptions;
  active: boolean;
  chips: ActiveBrowseChip[];
  filterKey: string;
  toggleGenre: (genre: string) => void;
  clear: () => void;
  items: IndexedCatalogItem[];
  total: number;
  pageStatus: 'loading' | 'ready' | 'error';
  reload: () => void;
  loadMore: () => void;
};
