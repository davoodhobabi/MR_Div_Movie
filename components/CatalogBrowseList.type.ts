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
