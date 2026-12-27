import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFloatingTabBarPadding } from '../../lib/tabBarInset';
import { BrandLogo } from '../../components/BrandLogo';
import { Glass } from '../../components/Glass';
import { NotificationBell } from '../../components/NotificationBell';
import { FreshCarousel } from '../../components/FreshCarousel';
import { HomeCarousel } from '../../components/HomeCarousel';
import { HomeTitleCard } from '../../components/HomeTitleCard';
import { SupportReminderModal } from '../../components/SupportReminderModal';
import { ConfirmModal } from '../../components/ConfirmModal';
import {
  continueWatchingRouteParams,
  useConfirmRemoveWatching,
  useContinueCards,
  useHomeShelves,
  type WatchingRow,
} from './index.logical';
import { strings } from '../../constants/strings';
import { colors, fonts, radii, spacing } from '../../constants/theme';
import { useCatalog } from '../../context/CatalogContext';
import { GlassScreen } from '../../context/GlassContext';
import { useLayout } from '../../lib/layout';
import {
  markSupportReminderSeen,
  shouldShowSupportReminder,
} from '../../lib/supportReminder';
import { fetchFresh, type FreshItem } from '../../lib/catalog/fresh';
import { isSeriesItem, type IndexedCatalogItem } from '../../lib/catalog/types';
import { useIsTv } from '../../lib/tv';

const FAVORITE_CAROUSEL_LIMIT = 5;

export default function HomeScreen() {
  const {
    count,
    status,
    refresh,
    favoriteIds,
    continueEntries,
    dismissContinueWatching,
    isFavorite,
    toggleFavorite,
  } = useCatalog();
  const [supportOpen, setSupportOpen] = useState(false);
  const [fresh, setFresh] = useState<FreshItem[]>([]);
  const homeFocused = useIsFocused();
  const tabBarPad = useFloatingTabBarPadding();
  const { isTablet, isDesktop, gutter, posterWidth } = useLayout();
  const isTv = useIsTv();
  const favoriteLimit = isTv
    ? 6
    : isDesktop
      ? 12
      : isTablet
        ? 8
        : FAVORITE_CAROUSEL_LIMIT;
  const shelfLimit = isTv ? 8 : isDesktop ? 20 : isTablet ? 16 : 12;
  const watchingLimit = isTv ? 6 : isDesktop ? 12 : 8;
  const shelves = useHomeShelves(favoriteIds, shelfLimit, favoriteLimit);
  const watchingCards = useContinueCards(continueEntries, watchingLimit);
  const removeWatching = useConfirmRemoveWatching(dismissContinueWatching);
  const { movies2026, topMovies, topSeries } = shelves;
  const favoriteCards = shelves.favorites;
  const tagline =
    status === 'loading' && count === 0
      ? strings.catalogLoading
      : status === 'error' && count === 0
        ? strings.catalogLoadError
        : strings.catalogReady(count.toLocaleString('fa-IR'));

  useEffect(() => {
    if (!homeFocused || count === 0) return;
    let cancelled = false;
    fetchFresh()
      .then((rows) => {
        if (!cancelled) setFresh(rows);
      })
      .catch(() => {
        if (!cancelled) setFresh([]);
      });
    return () => {
      cancelled = true;
    };
  }, [homeFocused, count]);

  useEffect(() => {
    if (!homeFocused) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void shouldShowSupportReminder().then((show) => {
        if (!cancelled && show) setSupportOpen(true);
      });
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [homeFocused]);

  const dismissSupport = () => {
    setSupportOpen(false);
    void markSupportReminderSeen();
  };

  const openTitle = useCallback((item: { imdbId: string }) => {
    router.push({
      pathname: '/title/[id]',
      params: { id: item.imdbId },
    });
  }, []);

  const catalogKey = useCallback(
    (item: IndexedCatalogItem) => `${item.imdbId}-${item.index}`,
    [],
  );

  const renderCatalogCard = useCallback(
    ({ item, active }: { item: IndexedCatalogItem; active: boolean }) => (
      <HomeTitleCard
        item={item}
        width={posterWidth}
        active={active}
        genreTags
        favorited={isFavorite(item.imdbId)}
        onToggleFavorite={() => toggleFavorite(item.imdbId)}
        onPress={() => openTitle(item)}
      />
    ),
    [isFavorite, openTitle, posterWidth, toggleFavorite],
  );

  const renderFavoriteCard = useCallback(
    ({ item, active }: { item: IndexedCatalogItem; active: boolean }) => (
      <HomeTitleCard
        item={item}
        width={posterWidth}
        active={active}
        genreTags
        variant="favorite"
        favorited
        onToggleFavorite={() => toggleFavorite(item.imdbId)}
        onPress={() => openTitle(item)}
      />
    ),
    [openTitle, posterWidth, toggleFavorite],
  );

  const watchingKey = useCallback(
    (row: WatchingRow) => `${row.item.imdbId}-${row.entry.updatedAt}`,
    [],
  );

  const renderWatchingCard = useCallback(
    ({ item: row, active }: { item: WatchingRow; active: boolean }) => {
      const { item, entry } = row;
      const ratio = entry.duration > 0 ? entry.position / entry.duration : 0;
      const percent = Math.round(ratio * 100).toLocaleString('fa-IR');
      const episodeLabel =
        isSeriesItem(item) &&
        entry.episodeIndex &&
        entry.episodeCount &&
        entry.episodeIndex <= entry.episodeCount
          ? strings.continueEpisode(
              entry.episodeIndex.toLocaleString('fa-IR'),
              entry.episodeCount.toLocaleString('fa-IR'),
            )
          : null;
      return (
        <HomeTitleCard
          item={item}
          width={posterWidth}
          active={active}
          genreTags
          variant="watching"
          progress={ratio}
          subtitle={
            episodeLabel ??
            (entry.duration > 0
              ? strings.continuePercent(percent)
              : entry.sourceTitle)
          }
          onRemoveWatching={() => removeWatching.requestRemove(item.imdbId)}
          onPress={() =>
            router.push({
              pathname: '/title/[id]',
              params: continueWatchingRouteParams(item, entry),
            })
          }
        />
      );
    },
    [posterWidth, removeWatching.requestRemove],
  );

  return (
    <GlassScreen captureTabBarBlur>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          style={styles.scroll}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={isTv}
          contentContainerStyle={[styles.content, { paddingBottom: tabBarPad }]}
        >
          <View style={fresh.length > 0 ? styles.hero : undefined}>
            {fresh.length > 0 ? (
              <FreshCarousel items={fresh} onOpen={openTitle} />
            ) : null}
            <View
              style={[
                styles.topBar,
                isTablet && styles.topBarWide,
                fresh.length > 0 && styles.topBarFloat,
                { paddingHorizontal: gutter },
              ]}
            >
              {isTablet ? (
                <>
                  <View style={[styles.brand, styles.brandWide]}>
                    <BrandLogo size="sm" />
                    <Text style={styles.headline}>{strings.homeHeadline}</Text>
                  </View>
                  <View style={styles.topActions}>
                    <Glass style={styles.statusPill}>
                      <Ionicons name="sparkles" size={14} color={colors.gold} />
                      <Text style={styles.tagline}>{tagline}</Text>
                    </Glass>
                    <NotificationBell />
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.topRow}>
                    <View style={styles.topSide} />
                    <View style={styles.brand}>
                      <BrandLogo size="sm" />
                      <Text style={styles.headline}>{strings.homeHeadline}</Text>
                    </View>
                    <NotificationBell />
                  </View>
                  <Glass style={styles.statusPill}>
                    <Ionicons name="sparkles" size={14} color={colors.gold} />
                    <Text style={styles.tagline}>{tagline}</Text>
                  </Glass>
                </>
              )}
            </View>
          </View>

          {count === 0 && status === 'loading' ? (
            <View style={styles.catalogNotice}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.catalogNoticeText}>{strings.catalogLoading}</Text>
            </View>
          ) : null}
          {count === 0 && status === 'error' ? (
            <View style={styles.catalogNotice}>
              <Text style={styles.catalogNoticeText}>{strings.catalogLoadError}</Text>
              <Pressable
                onPress={() => refresh()}
                accessibilityRole="button"
                accessibilityLabel={strings.catalogRetry}
              >
                <Text style={styles.catalogRetry}>{strings.catalogRetry}</Text>
              </Pressable>
            </View>
          ) : null}

          {count > 0 && favoriteCards.length > 0 ? (
            <HomeCarousel
              title={strings.favoritesTitle}
              icon="heart"
              onSeeAll={() => router.push('/favorites')}
              data={favoriteCards}
              keyExtractor={catalogKey}
              renderItem={renderFavoriteCard}
              itemWidth={posterWidth}
            />
          ) : null}

          {watchingCards.length > 0 ? (
            <HomeCarousel
              title={strings.nowPlayingSection}
              icon="play-circle"
              iconColor={colors.gold}
              data={watchingCards as WatchingRow[]}
              keyExtractor={watchingKey}
              renderItem={renderWatchingCard}
              itemWidth={posterWidth}
            />
          ) : null}

          {movies2026.length > 0 ? (
            <HomeCarousel
              title={strings.movies2026Section}
              icon="film"
              iconColor={colors.gold}
              data={movies2026}
              keyExtractor={catalogKey}
              renderItem={renderCatalogCard}
              itemWidth={posterWidth}
            />
          ) : null}

          {count > 0 ? (
            <>
              <HomeCarousel
                title={strings.topMoviesSection}
                icon="star"
                iconColor={colors.gold}
                data={topMovies}
                keyExtractor={catalogKey}
                renderItem={renderCatalogCard}
                itemWidth={posterWidth}
              />

              <HomeCarousel
                title={strings.topSeriesSection}
                icon="trophy"
                iconColor={colors.gold}
                data={topSeries}
                keyExtractor={catalogKey}
                renderItem={renderCatalogCard}
                itemWidth={posterWidth}
              />
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <SupportReminderModal visible={supportOpen} onDismiss={dismissSupport} />
      <ConfirmModal
        visible={removeWatching.confirmOpen}
        title={strings.removeFromPlaybackConfirmTitle}
        body={strings.removeFromPlaybackConfirmBody}
        confirmLabel={strings.removeFromPlaybackConfirm}
        cancelLabel={strings.cancel}
        onConfirm={removeWatching.confirmRemove}
        onCancel={removeWatching.cancelRemove}
      />
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: spacing.xl,
  },
  hero: {
    position: 'relative',
  },
  topBar: {
    paddingTop: spacing.sm,
    alignItems: 'center',
    gap: spacing.sm,
  },
  topBarFloat: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
  },
  topBarWide: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topSide: {
    width: 42,
    height: 42,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brand: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  brandWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headline: {
    fontSize: 22,
    color: colors.text,
    fontFamily: fonts.bold,
    textAlign: 'center',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tagline: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    fontFamily: fonts.regular,
  },
  catalogNotice: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  catalogNoticeText: {
    color: colors.textMuted,
    fontSize: 15,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  catalogRetry: {
    color: colors.accent,
    fontSize: 15,
    fontFamily: fonts.medium,
  },
});
