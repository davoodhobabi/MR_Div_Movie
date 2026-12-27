import type { CatalogItem } from '../lib/catalog/types';

export type HomeTitleCardProps = {
  item: CatalogItem;
  onPress: () => void;
  progress?: number;
  subtitle?: string;
  variant?: 'favorite' | 'watching';
  width?: number;
  favorited?: boolean;
  onToggleFavorite?: () => void;
  onRemoveWatching?: () => void;
  lite?: boolean;
  active?: boolean;
  genreTags?: boolean;
};

export type TvCardActionMode = 'watching' | 'favorite';

export type HomeTitleCardActionIcon = 'play' | 'trash-outline' | 'arrow-back-circle' | 'heart' | 'heart-outline';
