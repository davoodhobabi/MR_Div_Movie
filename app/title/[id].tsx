import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { EditionDivider } from '../../components/EditionDivider';
import { Glass } from '../../components/Glass';
import { PosterImage } from '../../components/PosterImage';
import { SeriesPicker } from '../../components/SeriesPicker';
import { nextSeasonQuality } from '../../components/SeriesPicker.logical';
import { SourceButton } from '../../components/SourceButton';
import { TitleCast, TitleCredits } from '../../components/TitleCredits';
import { TvPressable } from '../../components/TvPressable';
import { strings } from '../../constants/strings';
import { colors, fonts, radii, spacing } from '../../constants/theme';
import { useCatalog } from '../../context/CatalogContext';
import { GlassScreen } from '../../context/GlassContext';
import { fetchFolderListing } from '../../lib/catalog/fetchFolderListing';
import { usePosterUrl } from '../../lib/catalog/poster';
import { useLayout } from '../../lib/layout';
import { ltrProps, ltrStyle } from '../../lib/rtl';
import { encodeMediaUrl } from '../../lib/catalog/videoSource';
import { formatQualityLabel } from '../../lib/catalog/qualityLabel';
import {
  CATALOG_EDITIONS,
  type CatalogEdition,
  type CatalogSource,
  type FolderEpisode,
  type IndexedCatalogItem,
  type SeriesQualityOption,
} from '../../lib/catalog/types';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VideoPlayer from '../../components/VideoPlayer';

// Keep player behind Suspense for loading fallback; static import avoids Metro HMR
// breaking dynamic chunk ids on web (`Requiring unknown module`).

function groupSources(sources: CatalogSource[]) {
  return CATALOG_EDITIONS.map((edition) => ({
    edition,
    items: sources.filter((source) => source.edition === edition),
  })).filter((group) => group.items.length > 0);
}

function sourceKey(source: CatalogSource, index: number) {
  return `${source.edition}:${source.title}:${source.url}:${index}`;
}

function paramString(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

function WebTitleBackButton() {
  const router = useRouter();
  return (
    <TvPressable
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)');
      }}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={strings.backStep}
      style={styles.webBackBtn}
    >
      <Ionicons name="chevron-forward" size={28} color={colors.text} />
    </TvPressable>
  );
}

type ActivePlayback = {
  uri: string;
  referer?: string;
  title: string;
  edition: CatalogEdition;
  key: string;
  resumeAt?: number;
  episodeIndex?: number;
  episodeCount?: number;
};

export default function TitleScreen() {
  const params = useLocalSearchParams<{
    id: string;
    resumeUri?: string;
    resumeKey?: string;
    resumeAt?: string;
    resumeTitle?: string;
    resumeEdition?: string;
    resumeReferer?: string;
  }>();
  const id = paramString(params.id);
  const { findById, isFavorite, toggleFavorite, recordProgress, loadTitle, status } =
    useCatalog();
  const indexItem = id ? findById(id) : undefined;
  const [detail, setDetail] = useState<IndexedCatalogItem | null>(null);
  const [detailState, setDetailState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [detailAttempt, setDetailAttempt] = useState(0);
  const item = detail ?? indexItem;
  const favorited = item ? isFavorite(item.imdbId) : false;
  const [playback, setPlayback] = useState<ActivePlayback | null>(null);
  const [playerFullscreen, setPlayerFullscreen] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const resumeStarted = useRef(false);
  const scrollRef = useRef<ScrollView>(null);
  const episodeQueue = useRef<{
    episodes: FolderEpisode[];
    index: number;
    option: SeriesQualityOption;
  } | null>(null);
  const seasons = item?.seasons ?? [];
  const [nextKind, setNextKind] = useState<'episode' | 'season' | 'none'>('none');
  const nextJump = useRef(false);
  const rememberQueue = useCallback(
    (episodes: FolderEpisode[], index: number, option: SeriesQualityOption) => {
      episodeQueue.current = { episodes, index, option };
      if (index < episodes.length) {
        setNextKind('episode');
        return;
      }
      setNextKind(nextSeasonQuality(seasons, option) ? 'season' : 'none');
    },
    [seasons],
  );
  const { width: windowWidth, height: windowHeight, isTablet, isDesktop, isTv, gutter } =
    useLayout();
  // Leave room for the back button without crushing the two-line title.
  const navTitleWidth = Math.max(160, windowWidth - 120);
  const posterUrl = usePosterUrl(
    item ?? {
      index: 0,
      title: '',
      imdbId: id && /^tt\d/i.test(id) ? id : 'tt0000000',
      type: 'movie',
      imdbVotes: null,
      imdbRating: null,
      urls: [],
    },
  );
  const showPoster = Boolean(posterUrl) && !posterFailed;
  const idle = !playback;

  useEffect(() => {
    setPosterFailed(false);
  }, [posterUrl]);
  const wide = isTablet || isDesktop || isTv;
  const wideIdle = idle && wide;
  const playingWide = wide && !idle && !playerFullscreen;
  // Mobile sticky band — 60% of viewport so posters crop less.
  const posterHeight = Math.round(windowHeight * 0.6);
  const POSTER_W_OVER_H = 2 / 3;
  // Full 2:3 poster size; sticky box clips whatever hangs below.
  const stickyPosterImageHeight = Math.round(windowWidth / POSTER_W_OVER_H);
  const desktopPosterWidth = Math.min(
    320,
    Math.max(220, Math.round(windowWidth * 0.26)),
  );
  const desktopPosterHeight = Math.round(desktopPosterWidth / POSTER_W_OVER_H);

  const sourcesReady = item?.sourcesLoaded === true;
  const isSeries = item?.type === 'series' && sourcesReady && seasons.length > 0;
  const groups = useMemo(
    () => (item && !isSeries ? groupSources(item.urls) : []),
    [item, isSeries],
  );

  useEffect(() => {
    setPlayback(null);
    setPlayerFullscreen(false);
    setPosterFailed(false);
    resumeStarted.current = false;
    episodeQueue.current = null;
    nextJump.current = false;
    setNextKind('none');
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setDetail(null);
    setDetailState('loading');
    loadTitle(id).then(
      (next) => {
        if (cancelled) return;
        setDetail(next);
        setDetailState('ready');
      },
      () => {
        if (!cancelled) setDetailState('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id, detailAttempt, loadTitle]);

  const startPlayback = (next: ActivePlayback) => {
    setPlayerFullscreen(false);
    setPlayback(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  useEffect(() => {
    if (!item || resumeStarted.current) return;
    const resumeUri = paramString(params.resumeUri);
    if (!resumeUri) return;
    resumeStarted.current = true;
    const edition = paramString(params.resumeEdition);
    const resumeAt = Number(paramString(params.resumeAt));
    startPlayback({
      uri: resumeUri,
      referer: paramString(params.resumeReferer),
      title: paramString(params.resumeTitle) || resumeUri,
      edition:
        edition === 'Dubbed' || edition === 'NoSub' || edition === 'SoftSub'
          ? edition
          : 'SoftSub',
      key: paramString(params.resumeKey) || resumeUri,
      resumeAt: Number.isFinite(resumeAt) && resumeAt > 1 ? resumeAt : undefined,
    });
  }, [
    item,
    params.resumeUri,
    params.resumeKey,
    params.resumeTitle,
    params.resumeEdition,
    params.resumeReferer,
    params.resumeAt,
  ]);

  if (!item) {
    const waiting = status === 'loading' || detailState === 'loading';
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ title: strings.titleFallback }} />
        {waiting ? <ActivityIndicator color={colors.accent} /> : null}
        <Text style={styles.muted}>
          {waiting ? strings.catalogLoading : strings.titleNotFound}
        </Text>
      </View>
    );
  }

  const imdbUrl = `https://www.imdb.com/title/${item.imdbId}/`;
  const kind = isSeries ? strings.series : strings.movie;
  const votes =
    item.imdbVotes != null ? item.imdbVotes.toLocaleString('fa-IR') : '—';
  const rating =
    item.imdbRating != null
      ? item.imdbRating.toLocaleString('fa-IR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : '—';
  const yearLabel =
    item.year != null ? item.year.toLocaleString('fa-IR', { useGrouping: false }) : null;
  const persian = item.titleFa?.trim();

  const onSourcePress = (source: CatalogSource, key: string) => {
    if (!source.url.trim()) {
      Alert.alert(formatQualityLabel(source.title), strings.sourceUnavailable);
      return;
    }
    startPlayback({
      uri: source.url,
      title: formatQualityLabel(source.title),
      edition: source.edition,
      key,
    });
  };

  const onSourceDownload = (source: CatalogSource) => {
    if (!source.url.trim()) {
      Alert.alert(formatQualityLabel(source.title), strings.sourceUnavailable);
      return;
    }
    void Linking.openURL(encodeMediaUrl(source.url));
  };

  const onPlayEpisode = (
    episode: FolderEpisode,
    option: SeriesQualityOption,
    place: { index: number; count: number; episodes: FolderEpisode[] },
  ) => {
    rememberQueue(place.episodes, place.index, option);
    startPlayback({
      uri: episode.url,
      referer: option.folderUrl,
      title: episode.name,
      edition: option.edition,
      key: episode.url,
      episodeIndex: place.index,
      episodeCount: place.count,
    });
  };

  const playNextEpisode = () => {
    const queue = episodeQueue.current;
    if (!queue || nextJump.current) return;
    const next = queue.episodes[queue.index];
    if (next) {
      const nextIndex = queue.index + 1;
      rememberQueue(queue.episodes, nextIndex, queue.option);
      startPlayback({
        uri: next.url,
        referer: queue.option.folderUrl,
        title: next.name,
        edition: queue.option.edition,
        key: next.url,
        episodeIndex: nextIndex,
        episodeCount: queue.episodes.length,
      });
      return;
    }
    const option = nextSeasonQuality(seasons, queue.option);
    if (!option) return;
    nextJump.current = true;
    const stored = option.episodes;
    const ready =
      stored && stored.length > 0
        ? Promise.resolve(stored)
        : fetchFolderListing(option.folderUrl);
    void ready
      .then((list) => {
        const first = list[0];
        if (!first) return;
        rememberQueue(list, 1, option);
        startPlayback({
          uri: first.url,
          referer: option.folderUrl,
          title: first.name,
          edition: option.edition,
          key: first.url,
          episodeIndex: 1,
          episodeCount: list.length,
        });
      })
      .finally(() => {
        nextJump.current = false;
      });
  };

  const onDownloadEpisode = (episode: FolderEpisode) => {
    if (!episode.url.trim()) {
      Alert.alert(episode.name, strings.sourceUnavailable);
      return;
    }
    void Linking.openURL(encodeMediaUrl(episode.url));
  };

  return (
    <GlassScreen>
      {/* Keep player outside ScrollView — heavy episode lists remount/detach VideoView and force-pause. */}
      <Stack.Screen
        options={{
          headerShown: !playerFullscreen,
          headerBackVisible: Platform.OS !== 'web',
          headerTitleAlign: 'center',
          headerStyle: {
            backgroundColor: colors.background,
          },
          headerLeft: Platform.OS === 'web' ? () => <WebTitleBackButton /> : undefined,
          headerLeftContainerStyle:
            Platform.OS === 'web'
              ? styles.webBackWrap
              : undefined,
          headerTitleContainerStyle:
            Platform.OS === 'web'
              ? styles.webTitleWrap
              : {
                  width: navTitleWidth,
                  maxWidth: navTitleWidth,
                  paddingVertical: 8,
                  alignItems: 'center',
                },
          headerTitle: () => (
            <View
              style={[
                styles.navTitleWrap,
                Platform.OS === 'web' ? styles.webNavTitle : { width: navTitleWidth },
              ]}
            >
              {persian ? (
                <Text style={styles.navTitleFa} numberOfLines={1}>
                  {persian}
                </Text>
              ) : null}
              <Text
                style={[
                  styles.navTitleEn,
                  !persian && styles.navTitleEnSolo,
                ]}
                numberOfLines={1}
              >
                {item.title}
              </Text>
            </View>
          ),
        }}
      />

      <View
        style={[
          styles.split,
          (playback || wideIdle) && wide && styles.splitWide,
        ]}
      >
        {playback ? (
          <View
            style={[
              styles.playerDock,
              { paddingHorizontal: playerFullscreen ? 0 : gutter },
              playingWide && styles.playerDockPlaying,
              !playingWide && wide && !playerFullscreen && styles.playerDockWide,
              playerFullscreen && styles.playerDockFullscreen,
            ]}
          >
            <Suspense
              fallback={
                <View style={styles.playerLoading}>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={styles.placeholderTitle}>
                    {strings.playbackLoading}
                  </Text>
                </View>
              }
            >
              <VideoPlayer
                key={playback.key}
                uri={playback.uri}
                initialTime={playback.resumeAt ?? 0}
                onFullscreenChange={setPlayerFullscreen}
                onNextEpisode={isSeries && nextKind !== 'none' ? playNextEpisode : undefined}
                nextEpisodeEnabled={nextKind !== 'none'}
                nextEpisodeLabel={
                  nextKind === 'season' ? strings.nextSeason : strings.nextEpisode
                }
                onProgress={({ currentTime, duration }) => {
                  recordProgress({
                    imdbId: item.imdbId,
                    uri: playback.uri,
                    key: playback.key,
                    sourceTitle: playback.title,
                    edition: playback.edition,
                    referer: playback.referer,
                    position: currentTime,
                    duration,
                    episodeIndex: playback.episodeIndex,
                    episodeCount: playback.episodeCount,
                  });
                }}
              />
            </Suspense>
            {playerFullscreen ? null : (
              <Glass {...ltrProps} style={[styles.nowPlaying, ltrStyle]}>
                <View style={styles.liveDot} />
                <Text style={styles.nowPlayingLabel}>
                  {strings.nowPlayingLabel}
                </Text>
                <Text style={styles.nowPlayingTitle} numberOfLines={1}>
                  {playback.title}
                </Text>
              </Glass>
            )}
          </View>
        ) : wideIdle ? (
          <View
            style={[
              styles.desktopPosterWrap,
              {
                paddingStart: gutter,
                paddingEnd: spacing.md,
                paddingVertical: spacing.lg,
              },
            ]}
          >
            <View
              style={[
                styles.desktopPosterPane,
                { width: desktopPosterWidth, height: desktopPosterHeight },
              ]}
            >
              {showPoster ? (
                <PosterImage
                  uri={posterUrl as string}
                  style={styles.desktopPosterImage}
                  resizeMode="cover"
                  recyclingKey={`hero-${item?.imdbId ?? 'desktop'}`}
                  priority="high"
                  onError={() => setPosterFailed(true)}
                />
              ) : (
                <View style={styles.desktopPosterFallback}>
                  <Ionicons
                    name={isSeries ? 'tv-outline' : 'film-outline'}
                    size={40}
                    color={colors.textDim}
                  />
                </View>
              )}
              <LinearGradient
                colors={['transparent', 'rgba(7,8,12,0.35)', colors.background]}
                locations={[0.55, 0.82, 1]}
                style={styles.parallaxPosterShade}
                pointerEvents="none"
              />
            </View>
          </View>
        ) : (
          <View
            pointerEvents="none"
            style={[styles.stickyPoster, { height: posterHeight }]}
          >
            {showPoster ? (
              <PosterImage
                uri={posterUrl as string}
                style={[
                  styles.stickyPosterImage,
                  {
                    width: windowWidth,
                    height: stickyPosterImageHeight,
                  },
                ]}
                resizeMode="cover"
                recyclingKey={`hero-${item?.imdbId ?? 'mobile'}`}
                priority="high"
                onError={() => setPosterFailed(true)}
              />
            ) : (
              <View style={styles.parallaxPosterFallback}>
                <Ionicons
                  name={isSeries ? 'tv-outline' : 'film-outline'}
                  size={36}
                  color={colors.textDim}
                />
              </View>
            )}
          </View>
        )}

        <ScrollView
          ref={scrollRef}
          style={
            playingWide ? styles.infoPane : styles.screen
          }
          contentContainerStyle={[
            styles.content,
            wideIdle
              ? { paddingHorizontal: gutter, paddingTop: spacing.lg }
              : idle
                ? { paddingTop: posterHeight - 20 }
                : { paddingHorizontal: gutter },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {playerFullscreen ? null : (
          <View
            style={[
              styles.sheet,
              idle && !wideIdle && styles.sheetOverPoster,
              idle && !wideIdle && { minHeight: windowHeight - posterHeight + 48 },
              idle && !wideIdle && styles.sheetPadded,
              wideIdle && styles.sheetDesktop,
            ]}
          >
            <View style={styles.hero}>
              <View {...ltrProps} style={[styles.chips, ltrStyle]}>
                <Glass style={[styles.chip, styles.ratingChip]}>
                  <Ionicons name="star" size={14} color={colors.gold} />
                  <Text style={styles.ratingChipText}>{rating}</Text>
                </Glass>
                {item.imdbVotes != null ? (
                  <Glass style={styles.chip}>
                    <Text style={styles.chipText}>
                      {votes} {strings.votes}
                    </Text>
                  </Glass>
                ) : null}
                {yearLabel ? (
                  <Glass style={styles.chip}>
                    <Text style={styles.chipText}>{yearLabel}</Text>
                  </Glass>
                ) : null}
                <Glass style={styles.chip}>
                  <Text style={styles.chipText}>{kind}</Text>
                </Glass>
                <TvPressable
                  onPress={() => toggleFavorite(item.imdbId)}
                  style={({ pressed }) => [pressed && styles.linkPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    favorited ? strings.unfavoriteA11y : strings.favoriteA11y
                  }
                >
                  <Glass
                    style={[
                      styles.chip,
                      styles.favoriteChip,
                      favorited && styles.favoriteChipOn,
                    ]}
                  >
                    <Ionicons
                      name={favorited ? 'heart' : 'heart-outline'}
                      size={16}
                      color={favorited ? colors.accent : colors.textMuted}
                    />
                  </Glass>
                </TvPressable>
              </View>
              <TvPressable
                onPress={() => Linking.openURL(imdbUrl)}
                style={({ pressed }) => [
                  styles.imdbLink,
                  pressed && styles.linkPressed,
                ]}
                accessibilityRole="link"
                accessibilityLabel={strings.openImdb}
              >
                <Ionicons name="open-outline" size={14} color={colors.accent} />
                <Text style={styles.imdbLinkText}>{strings.openImdb}</Text>
              </TvPressable>
            </View>

            {item.details ? (
              <TitleCredits
                details={item.details}
                isSeries={item.type === 'series'}
              />
            ) : null}

            {!sourcesReady ? (
              <Glass style={styles.emptySources}>
                <Text style={styles.muted}>
                  {detailState === 'error'
                    ? strings.titleDetailError
                    : strings.titleDetailLoading}
                </Text>
                {detailState === 'error' ? (
                  <TvPressable
                    onPress={() => setDetailAttempt((attempt) => attempt + 1)}
                    accessibilityRole="button"
                    accessibilityLabel={strings.catalogRetry}
                  >
                    <Text style={styles.retryText}>{strings.catalogRetry}</Text>
                  </TvPressable>
                ) : null}
              </Glass>
            ) : isSeries ? (
              seasons.length === 0 ? (
                <Glass style={styles.emptySources}>
                  <Text style={styles.muted}>{strings.noSources}</Text>
                </Glass>
              ) : (
                <SeriesPicker
                  seasons={seasons}
                  activeEpisodeUrl={playback?.uri ?? paramString(params.resumeUri) ?? null}
                  preferredFolderUrl={
                    playback?.referer ?? paramString(params.resumeReferer) ?? null
                  }
                  onPlayEpisode={onPlayEpisode}
                  onDownloadEpisode={onDownloadEpisode}
                  onQueue={rememberQueue}
                />
              )
            ) : groups.length === 0 ? (
              <Glass style={styles.emptySources}>
                <Text style={styles.muted}>{strings.noSources}</Text>
              </Glass>
            ) : (
              groups.map((group) => (
                <View key={group.edition} style={styles.group}>
                  <EditionDivider edition={group.edition as CatalogEdition} />
                  {group.items.map((source, index) => {
                    const key = sourceKey(source, index);
                    return (
                      <SourceButton
                        key={key}
                        source={source}
                        active={playback?.key === key}
                        onPlay={() => onSourcePress(source, key)}
                        onDownload={() => onSourceDownload(source)}
                      />
                    );
                  })}
                </View>
              ))
            )}

            {item.details ? <TitleCast details={item.details} /> : null}
          </View>
          )}
        </ScrollView>
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  split: {
    flex: 1,
  },
  splitWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 0,
    overflow: 'hidden',
  },
  screen: {
    flex: 1,
    minWidth: 0,
    zIndex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    paddingBottom: 96,
    flexGrow: 1,
  },
  sheet: {
    gap: spacing.md,
    paddingTop: spacing.lg,
  },
  sheetPadded: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  sheetDesktop: {
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'flex-start',
    gap: spacing.md,
  },
  sheetOverPoster: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: spacing.xl,
    zIndex: 1,
    // Soft lift shadow cast upward onto the poster (not a fill overlay).
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -22 },
    shadowOpacity: 0.85,
    shadowRadius: 43,
    elevation: 29,
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 -29px 72px rgba(0,0,0,0.85)' } as object)
      : null),
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.lg,
    gap: spacing.md,
    justifyContent: 'center',
  },
  playerDock: {
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  playerDockWide: {
    flex: 1,
    minWidth: 0,
  },
  playerDockPlaying: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
  },
  infoPane: {
    width: 400,
    flexGrow: 0,
    flexShrink: 0,
    alignSelf: 'stretch',
  },
  playerDockFullscreen: {
    ...StyleSheet.absoluteFill,
    zIndex: 50,
    elevation: 8,
    padding: 0,
    backgroundColor: '#000',
  },
  playerLoading: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radii.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.backgroundSoft,
  },
  stickyPoster: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    zIndex: 0,
    overflow: 'hidden',
    backgroundColor: colors.backgroundSoft,
  },
  desktopPosterWrap: {
    flexShrink: 0,
    alignSelf: 'stretch',
    justifyContent: 'flex-start',
  },
  desktopPosterPane: {
    alignSelf: 'center',
    flexShrink: 0,
    overflow: 'hidden',
    backgroundColor: colors.backgroundSoft,
    borderRadius: radii.card,
  },
  desktopPosterImage: {
    width: '100%',
    height: '100%',
  },
  desktopPosterFallback: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundSoft,
  },
  stickyPosterImage: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  parallaxPosterFallback: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundSoft,
  },
  parallaxPosterShade: {
    ...StyleSheet.absoluteFill,
  },
  placeholderTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.regular,
    textAlign: 'center',
    lineHeight: 22,
  },
  nowPlaying: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.chip,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  nowPlayingLabel: {
    color: colors.accent,
    fontSize: 12,
    fontFamily: fonts.medium,
  },
  nowPlayingTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'right',
    writingDirection: 'ltr',
  },
  hero: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  navTitleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingTop: 4,
    paddingBottom: 2,
    paddingHorizontal: 4,
  },
  webBackWrap: {
    zIndex: 4,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webBackBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webTitleWrap: {
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: '72%',
    paddingVertical: 8,
    alignItems: 'center',
  },
  webNavTitle: {
    width: '100%',
    maxWidth: 520,
  },
  navTitleFa: {
    color: colors.text,
    fontSize: 20,
    fontFamily: fonts.bold,
    textAlign: 'center',
    width: '100%',
  },
  navTitleEn: {
    color: colors.textMuted,
    fontSize: 14,
    fontFamily: fonts.regular,
    textAlign: 'center',
    width: '100%',
  },
  navTitleEnSolo: {
    color: colors.text,
    fontSize: 20,
    fontFamily: fonts.bold,
  },
  chips: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: 8,
    width: '100%',
  },
  chip: {
    borderRadius: radii.chip,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: fonts.medium,
  },
  ratingChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  ratingChipText: {
    color: colors.gold,
    fontSize: 12,
    fontFamily: fonts.bold,
    writingDirection: 'ltr',
  },
  favoriteChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  favoriteChipOn: {
    borderColor: `${colors.accent}88`,
  },
  imdbLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingVertical: 2,
  },
  imdbLinkText: {
    color: colors.accent,
    fontSize: 13,
    fontFamily: fonts.medium,
  },
  linkPressed: {
    opacity: 0.85,
  },
  group: {
    gap: spacing.sm,
  },
  emptySources: {
    borderRadius: radii.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  muted: {
    color: colors.textMuted,
    fontSize: 15,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  retryText: {
    color: colors.accent,
    fontSize: 14,
    fontFamily: fonts.medium,
    textAlign: 'center',
  },
});
