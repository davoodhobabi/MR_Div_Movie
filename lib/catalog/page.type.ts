import type { IndexedCatalogItem } from './types';

export const CATALOG_PAGE_SIZE = 20;

export type CatalogPageQuery = {
  offset?: number;
  limit?: number;
  type?: 'movie' | 'series';
  q?: string;
  genres?: string[];
  yearFrom?: number | null;
  yearTo?: number | null;
  ratingMin?: number | null;
  ratingMax?: number | null;
  sort?: 'index' | 'rating';
  ids?: string[];
};

export type CatalogPage = {
  total: number;
  items: IndexedCatalogItem[];
};
