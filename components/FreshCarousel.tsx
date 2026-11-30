import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  View,
  type ViewToken,
} from 'react-native';
import { strings } from '../constants/strings';
import { colors, fonts, spacing } from '../constants/theme';
import { persianGenre } from '../lib/catalog/genres';
import { freshCatalogItem, type FreshItem } from '../lib/catalog/fresh';
import { usePosterUrl } from '../lib/catalog/poster';
import { useLayout } from '../lib/layout';
import { useFloatingTabBarPadding } from '../lib/tabBarInset';
import { imdbPosterProxyUrl } from '../lib/catalog/webProxy';
import { PosterImage } from './PosterImage';
import { TvPressable } from './TvPressable';

function slideImageUrl(imdbId?: string): string | null {
  return imdbPosterProxyUrl(imdbId);
}

type FreshCarouselProps = {
  items: FreshItem[];
  onOpen: (item: FreshItem) => void;
};

function badgeLabel(item: FreshItem): string {
  if (item.type === 'series' && item.latestSeason != null && item.latestSeason > 1) {
    return strings.freshSeason(item.latestSeason.toLocaleString('fa-IR'));
  }
  return strings.freshNew;
}

function FreshSlide({
  item,
  width,
  height,
  onOpen,
}: {
  item: FreshItem;
  width: number;
  height: number;
  onOpen: (item: FreshItem) => void;
}) {
  const fallbackPoster = usePosterUrl(freshCatalogItem(item));
  const poster = slideImageUrl(item.imdbId) || fallbackPoster;
  const backdrop = slideImageUrl(item.imdbId);
  const [posterFailed, setPosterFailed] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const wide = width >= 840;
  const phoneArt = poster && !posterFailed ? poster : backdrop && !backdropFailed ? backdrop : null;
  const titleSize = wide ? (width >= 1400 ? 46 : 36) : 28;
  const posterHeight = Math.round(
    Math.min(height * (wide ? 0.72 : 0.5), height - (wide ? 150 : 230)),
  );
  const posterWidth = Math.round(posterHeight * (2 / 3));
  const title = item.titleFa || item.title;
  const overview =
    item.overview && /[\u0600-\u06FF]/.test(item.overview) ? item.overview : null;
  const year =
    item.year != null ? item.year.toLocaleString('fa-IR', { useGrouping: false }) : null;
  const genres = item.genres.map(persianGenre).slice(0, 3);
  const meta = [year, ...genres].filter(Boolean).join('  ·  ');
  const rating =
    item.imdbRating != null
      ? item.imdbRating.toLocaleString('fa-IR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null;

  return (
    <TvPressable
      onPress={() => onOpen(item)}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[styles.slide, { width, height }]}
    >
      {wide ? (
        backdrop && !backdropFailed ? (
          <PosterImage
            uri={backdrop}
            style={styles.photo}
            resizeMode="cover"
            priority="high"
            recyclingKey={backdrop}
            blurRadius={2}
            onError={() => setBackdropFailed(true)}
          />
        ) : (
          <View style={styles.photoFallback} />
        )
      ) : phoneArt ? (
        <PosterImage
          uri={phoneArt}
          style={styles.photo}
          resizeMode="cover"
          priority="high"
          recyclingKey={phoneArt}
          onError={() => {
            if (phoneArt === poster) setPosterFailed(true);
            else setBackdropFailed(true);
          }}
        />
      ) : (
        <View style={styles.photoFallback} />
      )}
      <LinearGradient
        colors={
          wide
            ? ['rgba(7,8,12,0.82)', 'rgba(7,8,12,0.34)', 'rgba(7,8,12,0.18)']
            : ['rgba(7,8,12,0.12)', 'rgba(7,8,12,0.08)', 'rgba(7,8,12,0.92)']
        }
        locations={wide ? [0, 0.46, 1] : [0, 0.42, 1]}
        start={wide ? { x: 0, y: 0.5 } : { x: 0.5, y: 0 }}
        end={wide ? { x: 1, y: 0.5 } : { x: 0.5, y: 1 }}
        style={styles.shade}
        pointerEvents="none"
      />
      <View
        style={[
          styles.body,
          wide ? styles.bodyWide : styles.bodyPhone,
          { paddingHorizontal: wide ? Math.max(spacing.xl, width * 0.06) : spacing.lg },
        ]}
      >
        {wide ? (
          <View style={[styles.posterFrame, { width: posterWidth, height: posterHeight }]}>
            {poster && !posterFailed ? (
              <PosterImage
                uri={poster}
                style={styles.poster}
                resizeMode="cover"
                priority="high"
                recyclingKey={poster}
                onError={() => setPosterFailed(true)}
              />
            ) : (
              <View style={styles.poster} />
            )}
          </View>
        ) : null}
        <View style={[styles.copy, wide ? styles.copyWide : styles.copyStack]}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badgeLabel(item)}</Text>
          </View>
          <Text style={[styles.title, { fontSize: titleSize, lineHeight: titleSize + 12 }]} numberOfLines={2}>
            {title}
          </Text>
          {item.titleFa && item.title !== item.titleFa ? (
            <Text style={styles.original} numberOfLines={1}>
              {item.title}
            </Text>
          ) : null}
          {overview ? (
            <Text style={[styles.overview, wide && styles.overviewWide]} numberOfLines={wide ? 4 : 3}>
              {overview}
            </Text>
          ) : null}
          <View style={styles.metaRow}>
            {rating ? (
              <View style={styles.rating}>
                <Ionicons name="star" size={wide ? 18 : 14} color={colors.gold} />
                <Text style={[styles.ratingText, wide && styles.ratingTextWide]}>{rating}</Text>
              </View>
            ) : null}
            {meta ? (
              <Text style={[styles.meta, wide && styles.metaWide]} numberOfLines={1}>
                {meta}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </TvPressable>
  );
}

export function FreshCarousel({ items, onOpen }: FreshCarouselProps) {
  const { width, height } = useLayout();
  const tabPad = useFloatingTabBarPadding();
  const slideHeight = Math.max(460, height - tabPad);
  const listRef = useRef<FlatList<FreshItem>>(null);
  const indexRef = useRef(0);
  const dragging = useRef(false);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const visible = viewableItems.find((token) => token.isViewable && token.index != null);
      if (visible?.index == null) return;
      indexRef.current = visible.index;
    },
  ).current;

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;

  useEffect(() => {
    if (items.length < 2) return;
    const timer = setInterval(() => {
      if (dragging.current) return;
      const next = (indexRef.current + 1) % items.length;
      listRef.current?.scrollToIndex({ index: next, animated: true });
    }, 7000);
    return () => clearInterval(timer);
  }, [items.length]);

  const renderItem = useCallback(
    ({ item }: { item: FreshItem }) => (
      <FreshSlide item={item} width={width} height={slideHeight} onOpen={onOpen} />
    ),
    [onOpen, slideHeight, width],
  );

  return (
    <View style={{ width, height: slideHeight }}>
      <FlatList
        ref={listRef}
        horizontal
        pagingEnabled
        data={items}
        keyExtractor={(item) => item.imdbId}
        renderItem={renderItem}
        showsHorizontalScrollIndicator={false}
        bounces={false}
        decelerationRate="fast"
        snapToInterval={width}
        snapToAlignment="start"
        disableIntervalMomentum
        getItemLayout={(_, itemIndex) => ({
          length: width,
          offset: width * itemIndex,
          index: itemIndex,
        })}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onScrollBeginDrag={() => {
          dragging.current = true;
        }}
        onScrollEndDrag={() => {
          dragging.current = false;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  slide: {
    backgroundColor: colors.background,
  },
  photo: {
    ...StyleSheet.absoluteFill,
  },
  photoFallback: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.backgroundSoft,
  },
  shade: {
    ...StyleSheet.absoluteFill,
  },
  body: {
    flex: 1,
    paddingTop: 84,
    paddingBottom: 28,
  },
  bodyWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 48,
  },
  bodyPhone: {
    justifyContent: 'flex-end',
  },
  posterFrame: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  copy: {
    gap: 8,
    alignItems: 'flex-start',
  },
  copyWide: {
    flex: 1,
    maxWidth: 720,
  },
  copyStack: {
    width: '100%',
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: colors.accent,
  },
  badgeText: {
    color: colors.text,
    fontSize: 12,
    fontFamily: fonts.medium,
  },
  title: {
    color: colors.text,
    fontSize: 32,
    lineHeight: 42,
    fontFamily: fonts.bold,
    textAlign: 'right',
  },
  original: {
    color: 'rgba(245,247,251,0.72)',
    fontSize: 14,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  overview: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 26,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  overviewWide: {
    fontSize: 18,
    lineHeight: 32,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    color: colors.gold,
    fontSize: 14,
    fontFamily: fonts.bold,
  },
  ratingTextWide: {
    fontSize: 18,
  },
  meta: {
    color: 'rgba(245,247,251,0.8)',
    fontSize: 13,
    fontFamily: fonts.medium,
    textAlign: 'right',
    flexShrink: 1,
  },
  metaWide: {
    fontSize: 16,
  },
});
