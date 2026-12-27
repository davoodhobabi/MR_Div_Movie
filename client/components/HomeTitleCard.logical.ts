import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, PixelRatio } from 'react-native';
import { strings } from '../constants/strings';
import { persianGenre } from '../lib/catalog/genres';
import type { CatalogItem } from '../lib/catalog/types';
import type { HomeTitleCardActionIcon, TvCardActionMode } from './HomeTitleCard.type';

const POSTER_ASPECT = 3 / 2;
const TV_WATCH_WIDTH_SCALE = 1.7;
const TV_WATCH_ASPECT = 9 / 16;

export function watchingCardSize(screenWidth: number, gutter: number, isTv: boolean) {
  const width = PixelRatio.roundToNearestPixel(
    Math.min(isTv ? 760 : 520, Math.max(300, screenWidth - gutter * 2)),
  );
  const height = isTv ? 156 : 132;
  const posterWidth = PixelRatio.roundToNearestPixel(height * (2 / 3));
  return { width, height, posterWidth };
}

export function homeTitleCardFrame(width: number, landscape: boolean) {
  const frameWidth = PixelRatio.roundToNearestPixel(
    landscape ? width * TV_WATCH_WIDTH_SCALE : width,
  );
  const frameHeight = PixelRatio.roundToNearestPixel(
    landscape ? frameWidth * TV_WATCH_ASPECT : frameWidth * POSTER_ASPECT,
  );
  return { frameWidth, frameHeight };
}

export function homeTitleCardActionLabels(
  mode: TvCardActionMode,
  favorited: boolean,
) {
  if (mode === 'watching') {
    return {
      primary: strings.tvContinuePlayback,
      secondary: strings.tvRemoveFromList,
    };
  }
  return {
    primary: strings.tvOpenTitle,
    secondary: favorited ? strings.unfavoriteA11y : strings.favoriteA11y,
  };
}

export function homeTitleCardActionIcons(
  mode: TvCardActionMode,
  favorited: boolean,
): { primary: HomeTitleCardActionIcon; secondary: HomeTitleCardActionIcon } {
  if (mode === 'watching') {
    return { primary: 'play', secondary: 'trash-outline' };
  }
  return {
    primary: 'arrow-back-circle',
    secondary: favorited ? 'heart' : 'heart-outline',
  };
}

export function useHomeTitleCardActions(input: {
  isTv: boolean;
  watching: boolean;
  onPress: () => void;
  onToggleFavorite?: () => void;
  onRemoveWatching?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [cardPreferred, setCardPreferred] = useState(false);
  const inside = useRef(0);
  const openedAt = useRef(0);
  const mode: TvCardActionMode | null =
    input.isTv && input.watching && input.onRemoveWatching
      ? 'watching'
      : input.isTv && input.onToggleFavorite
        ? 'favorite'
        : null;

  const dismiss = useCallback((restore: boolean) => {
    inside.current = 0;
    setOpen(false);
    if (restore) setCardPreferred(true);
  }, []);

  useEffect(() => {
    if (!cardPreferred) return;
    const id = setTimeout(() => setCardPreferred(false), 500);
    return () => clearTimeout(id);
  }, [cardPreferred]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss(true);
      return true;
    });
    return () => sub.remove();
  }, [open, dismiss]);

  const onCardPress = useCallback(() => {
    if (!mode) {
      input.onPress();
      return;
    }
    setCardPreferred(false);
    openedAt.current = Date.now();
    setOpen(true);
  }, [mode, input.onPress]);

  const onPrimary = useCallback(() => {
    dismiss(false);
    input.onPress();
  }, [dismiss, input.onPress]);

  const onSecondary = useCallback(() => {
    const restore = mode === 'favorite';
    dismiss(restore);
    if (mode === 'watching') input.onRemoveWatching?.();
    else input.onToggleFavorite?.();
  }, [dismiss, mode, input.onRemoveWatching, input.onToggleFavorite]);

  const onActionFocus = useCallback(() => {
    inside.current += 1;
  }, []);

  const onActionBlur = useCallback(() => {
    inside.current = Math.max(0, inside.current - 1);
    setTimeout(() => {
      if (inside.current === 0 && Date.now() - openedAt.current > 200) {
        dismiss(false);
      }
    }, 80);
  }, [dismiss]);

  return {
    mode,
    open: mode != null && open,
    cardPreferred: mode != null && cardPreferred && !open,
    onCardPress,
    onPrimary,
    onSecondary,
    onActionFocus,
    onActionBlur,
  };
}

export function homeTitleGenreTags(item: CatalogItem): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const name of item.genres ?? []) {
    const label = persianGenre(name);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    tags.push(label);
  }
  return tags;
}
