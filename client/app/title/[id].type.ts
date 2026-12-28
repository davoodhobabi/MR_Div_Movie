import type { CatalogEdition } from '../../lib/catalog/types';

export type ActivePlayback = {
  uri: string;
  referer?: string;
  title: string;
  edition: CatalogEdition;
  key: string;
  resumeAt?: number;
  episodeIndex?: number;
  episodeCount?: number;
};

export type TitleResumeParams = {
  id?: string | string[];
  resumeUri?: string | string[];
  resumeKey?: string | string[];
  resumeAt?: string | string[];
  resumeTitle?: string | string[];
  resumeEdition?: string | string[];
  resumeReferer?: string | string[];
  resumeEpisodeIndex?: string | string[];
  resumeEpisodeCount?: string | string[];
  autoplay?: string | string[];
};

export type SavedResume = {
  uri: string;
  at: number;
};

export type ResumeAtForSourceChange = {
  playing: boolean;
  keepPosition: boolean;
  currentTime: number;
  saved: SavedResume | null;
  nextUri: string;
};
