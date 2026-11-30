export const CATALOG_EDITIONS = ['SoftSub', 'Dubbed', 'NoSub'] as const;

export type CatalogEdition = (typeof CATALOG_EDITIONS)[number];

export type CatalogSource = {
  title: string;
  url: string;
  size: string;
  edition: CatalogEdition;
};

export type SeriesQualityOption = {
  edition: CatalogEdition;
  quality: string;
  folderUrl: string;
  episodeCount?: number;
  avgSizeLabel?: string;
  /** Filled by the catalog crawl so the episode page does not wait on the folder. */
  episodes?: FolderEpisode[];
};

export type SeriesSeason = {
  season: number;
  options: SeriesQualityOption[];
};

export type FolderEpisode = {
  name: string;
  url: string;
  size?: string;
};

export type CatalogCredit = {
  name: string;
  character?: string | null;
  profileUrl?: string | null;
};

export type CatalogDetails = {
  overview?: string | null;
  runtime?: number | null;
  genres?: string[];
  director?: CatalogCredit | null;
  cast?: CatalogCredit[];
  backdropUrl?: string | null;
};

export type CatalogItem = {
  index: number;
  title: string;
  titleFa?: string;
  year?: number;
  imdbId: string;
  type: string;
  imdbVotes: number | null;
  imdbRating: number | null;
  urls: CatalogSource[];
  seasons?: SeriesSeason[];
  posterUrl?: string | null;
  /** False on the list payload; true after `/api/catalog/title`. */
  sourcesLoaded?: boolean;
  /** When this title first entered our catalog. */
  addedAt?: string | null;
  /** When its download links last changed in our catalog. */
  updatedAt?: string | null;
  details?: CatalogDetails | null;
  genres?: string[];
  runtime?: number | null;
};

export type IndexedCatalogItem = CatalogItem & {
  searchKey: string;
};

export function isSeriesItem(item: CatalogItem): boolean {
  return item.type === 'series' || (item.seasons?.length ?? 0) > 0;
}
