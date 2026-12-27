import type { FolderEpisode, SeriesQualityOption, SeriesSeason } from '../lib/catalog/types';

export type SeriesPickerProps = {
  seasons: SeriesSeason[];
  activeEpisodeUrl: string | null;
  preferredFolderUrl: string | null;
  onPlayEpisode: (
    episode: FolderEpisode,
    option: SeriesQualityOption,
    place: { index: number; count: number; episodes: FolderEpisode[] },
  ) => void;
  onDownloadEpisode: (episode: FolderEpisode, option: SeriesQualityOption) => void;
  onQueue?: (
    episodes: FolderEpisode[],
    index: number,
    option: SeriesQualityOption,
  ) => void;
};

export type EpisodePlace = {
  index: number;
  count: number;
  episodes: FolderEpisode[];
};
