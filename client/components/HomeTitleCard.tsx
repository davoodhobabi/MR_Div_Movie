import { BlurTargetView, BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '../constants/strings';
import { colors, fonts, radii } from '../constants/theme';
import { useLayout } from '../lib/layout';
import { usePosterUrl } from '../lib/catalog/poster';
import { catalogScores } from '../lib/catalog/rating';
import { isSeriesItem } from '../lib/catalog/types';
import { ltrProps, ltrStyle } from '../lib/rtl';
import { useIsTv, useTvFocus } from '../lib/tv';
import {
  homeTitleCardActionIcons,
  homeTitleCardActionLabels,
  homeTitleCardFrame,
  homeTitleGenreTags,
  useHomeTitleCardActions,
  watchingCardSize,
} from './HomeTitleCard.logical';
import { homeTitleCardStyles } from './HomeTitleCard.style';
import type { HomeTitleCardProps } from './HomeTitleCard.type';
import { PosterImage } from './PosterImage';
import { TvPressable } from './TvPressable';

const POSTER_WIDTH = 140;
const POSTER_RADIUS = 12;

function HomeTitleCardInner({
  item,
  onPress,
  progress,
  subtitle,
  variant = 'favorite',
  width = POSTER_WIDTH,
  favorited = false,
  onToggleFavorite,
  onRemoveWatching,
  lite = true,
  active = true,
  genreTags = false,
}: HomeTitleCardProps) {
  const posterUrl = usePosterUrl(item, active);
  const posterTargetRef = useRef<View | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [posterAttempt, setPosterAttempt] = useState(0);
  const showPoster = Boolean(posterUrl) && !posterFailed;
  const posterSourceUri =
    posterUrl && posterAttempt > 0
      ? `${posterUrl}${posterUrl.includes('?') ? '&' : '?'}r=${posterAttempt}`
      : posterUrl;
  const persian = item.titleFa?.trim();
  const kind = isSeriesItem(item) ? strings.series : strings.movie;
  const tags = genreTags ? homeTitleGenreTags(item) : [];
  const year =
    item.year != null
      ? item.year.toLocaleString('fa-IR', { useGrouping: false })
      : null;
  const score = catalogScores(item).rating;
  const rating =
    score != null
      ? score.toLocaleString('fa-IR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : null;
  const watching = variant === 'watching';
  const isTv = useIsTv();
  const actions = useHomeTitleCardActions({
    isTv,
    watching,
    onPress,
    onToggleFavorite,
    onRemoveWatching,
  });
  const { frameWidth, frameHeight } = homeTitleCardFrame(width, isTv && watching);
  const actionLabels =
    actions.open && actions.mode
      ? homeTitleCardActionLabels(actions.mode, favorited)
      : null;
  const actionIcons =
    actions.open && actions.mode
      ? homeTitleCardActionIcons(actions.mode, favorited)
      : null;
  const percent =
    typeof progress === 'number'
      ? Math.round(Math.max(0, Math.min(1, progress)) * 100)
      : null;
  const useLite = lite || isTv;
  const tvFocus = useTvFocus({ enabled: !actions.open });

  useEffect(() => {
    setPosterFailed(false);
    setPosterAttempt(0);
  }, [item.imdbId, posterUrl]);

  const retryPoster = () => {
    if (posterAttempt < 2) {
      setPosterAttempt((n) => n + 1);
      return;
    }
    setPosterFailed(true);
  };

  const screen = useLayout();
  if (watching) {
    const card = watchingCardSize(screen.width, screen.gutter, isTv);
    const displayTitle = persian || item.title;
    return (
      <View style={[homeTitleCardStyles.watchCard, { width: card.width, height: card.height }]}>
        <Pressable
          onPress={onPress}
          style={[homeTitleCardStyles.watchPoster, { width: card.posterWidth }]}
          accessibilityRole="button"
          accessibilityLabel={strings.resumePlayback}
        >
          {showPoster ? (
            <PosterImage
              uri={posterSourceUri as string}
              style={styles.fill}
              resizeMode="cover"
              recyclingKey={item.imdbId}
              onError={retryPoster}
            />
          ) : (
            <View style={[styles.fill, styles.placeholder]}>
              <Ionicons
                name={isSeriesItem(item) ? 'tv-outline' : 'film-outline'}
                size={28}
                color={colors.textDim}
              />
            </View>
          )}
        </Pressable>
        <Pressable
          onPress={onPress}
          style={homeTitleCardStyles.watchCopy}
          accessibilityRole="button"
          accessibilityLabel={`${displayTitle}، ${subtitle ?? strings.resumePlayback}`}
        >
          <Text style={homeTitleCardStyles.watchKicker}>{strings.continueWatchingKicker}</Text>
          <Text style={homeTitleCardStyles.watchTitle} numberOfLines={1}>
            {displayTitle}
          </Text>
          <View style={homeTitleCardStyles.watchMeta}>
            {rating ? (
              <View style={styles.rating}>
                <Ionicons name="star" size={11} color={colors.gold} />
                <Text style={styles.ratingText}>{rating}</Text>
              </View>
            ) : null}
            {year ? <Text style={styles.metaText}>{year}</Text> : null}
          </View>
          {subtitle ? (
            <Text style={homeTitleCardStyles.watchStatus} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          <View style={homeTitleCardStyles.watchProgress}>
            <View
              style={[
                homeTitleCardStyles.watchProgressFill,
                { width: `${Math.max(6, Math.min(100, percent ?? 0))}%` },
              ]}
            />
          </View>
        </Pressable>
        <View style={homeTitleCardStyles.watchActions}>
          <TvPressable
            onPress={onPress}
            hasTVPreferredFocus={isTv}
            style={homeTitleCardStyles.watchResume}
            accessibilityRole="button"
            accessibilityLabel={strings.resumePlayback}
          >
            <Ionicons name="play" size={20} color={colors.text} />
          </TvPressable>
          <TvPressable
            onPress={onRemoveWatching}
            disabled={!onRemoveWatching}
            style={homeTitleCardStyles.watchRemove}
            accessibilityRole="button"
            accessibilityLabel={strings.removeFromPlayback}
          >
            <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
          </TvPressable>
        </View>
      </View>
    );
  }

  const mark = watching ? (
    isTv ? null : (
      <Pressable
        onPress={onRemoveWatching}
        hitSlop={10}
        disabled={!onRemoveWatching}
        style={[styles.mark, styles.markWatch, homeTitleCardStyles.markEdge]}
        accessibilityRole="button"
        accessibilityLabel={strings.removeFromNowPlayingA11y}
      >
        <Ionicons name="close" size={14} color={colors.gold} />
      </Pressable>
    )
  ) : (
    <Pressable
      onPress={onToggleFavorite}
      hitSlop={10}
      disabled={!onToggleFavorite}
      focusable={!isTv}
      style={[styles.mark, styles.markFav, homeTitleCardStyles.markEdge]}
      accessibilityRole={onToggleFavorite ? 'button' : undefined}
    >
      <Ionicons
        name={favorited ? 'heart' : 'heart-outline'}
        size={12}
        color={colors.accent}
      />
    </Pressable>
  );

  const poster = showPoster ? (
    useLite ? (
      <PosterImage
        uri={posterSourceUri as string}
        style={styles.fill}
        resizeMode="cover"
        recyclingKey={item.imdbId}
        onError={retryPoster}
      />
    ) : (
      <>
        <PosterImage
          uri={posterSourceUri as string}
          style={styles.fill}
          resizeMode="cover"
          recyclingKey={`${item.imdbId}-bg`}
        />
        <PosterImage
          uri={posterSourceUri as string}
          style={styles.fill}
          resizeMode="contain"
          recyclingKey={item.imdbId}
          onError={retryPoster}
        />
      </>
    )
  ) : (
    <View style={[styles.fill, styles.placeholder]}>
      <Ionicons
        name={isSeriesItem(item) ? 'tv-outline' : 'film-outline'}
        size={28}
        color={colors.textDim}
      />
    </View>
  );

  return (
    <View style={{ width: frameWidth, height: frameHeight }}>
      <Pressable
        onPress={actions.onCardPress}
        {...(actions.open ? { focusable: false as const } : tvFocus.props)}
        hasTVPreferredFocus={actions.cardPreferred}
        style={({ pressed }) => [styles.frame, styles.fill, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        {useLite ? (
          <View collapsable={false} style={styles.fill}>
            {poster}
          </View>
        ) : (
          <BlurTargetView ref={posterTargetRef} collapsable={false} style={styles.fill}>
            {poster}
          </BlurTargetView>
        )}

        <View style={styles.overlay} pointerEvents="box-none">
          <View style={styles.badges} pointerEvents="box-none">
            <View style={styles.markSpacer} />
            {genreTags && tags.length > 0 ? (
              <View style={homeTitleCardStyles.genreTags}>
                {tags.map((tag) =>
                  useLite ? (
                    <View key={tag} style={[styles.kindChip, styles.kindChipLite]}>
                      <Text style={styles.kindText}>{tag}</Text>
                    </View>
                  ) : (
                    <BlurView
                      key={tag}
                      blurTarget={posterTargetRef}
                      intensity={40}
                      tint="dark"
                      blurMethod="dimezisBlurView"
                      style={styles.kindChip}
                    >
                      <Text style={styles.kindText}>{tag}</Text>
                    </BlurView>
                  ),
                )}
              </View>
            ) : useLite ? (
              <View style={[styles.kindChip, styles.kindChipLite]}>
                <Text style={styles.kindText}>{kind}</Text>
              </View>
            ) : (
              <BlurView
                blurTarget={posterTargetRef}
                intensity={40}
                tint="dark"
                blurMethod="dimezisBlurView"
                style={styles.kindChip}
              >
                <Text style={styles.kindText}>{kind}</Text>
              </BlurView>
            )}
          </View>

          <View style={styles.copyWrap}>
            {useLite ? (
              <View style={[styles.copyBlur, styles.copyLite]}>
                <View {...ltrProps} style={[styles.copyInner, ltrStyle]}>
                  {persian ? (
                    <Text style={styles.titleFa} numberOfLines={2}>
                      {persian}
                    </Text>
                  ) : null}
                  <Text
                    style={[styles.titleEn, !persian && styles.titleEnSolo]}
                    numberOfLines={persian ? 1 : 2}
                  >
                    {item.title}
                  </Text>
                  <View {...ltrProps} style={[styles.meta, ltrStyle]}>
                    {rating ? (
                      <View style={styles.rating}>
                        <Ionicons name="star" size={11} color={colors.gold} />
                        <Text style={styles.ratingText}>{rating}</Text>
                      </View>
                    ) : null}
                    {year ? <Text style={styles.metaText}>{year}</Text> : null}
                  </View>
                  {watching && subtitle ? (
                    <Text style={styles.subtitle} numberOfLines={1}>
                      {subtitle}
                    </Text>
                  ) : null}
                  {watching ? (
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${Math.max(6, Math.min(100, percent ?? 0))}%`,
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            ) : (
              <BlurView
                blurTarget={posterTargetRef}
                intensity={50}
                tint="dark"
                blurMethod="dimezisBlurView"
                style={styles.copyBlur}
              >
                <View {...ltrProps} style={[styles.copyInner, ltrStyle]}>
                  {persian ? (
                    <Text style={styles.titleFa} numberOfLines={2}>
                      {persian}
                    </Text>
                  ) : null}
                  <Text
                    style={[styles.titleEn, !persian && styles.titleEnSolo]}
                    numberOfLines={persian ? 1 : 2}
                  >
                    {item.title}
                  </Text>
                  <View {...ltrProps} style={[styles.meta, ltrStyle]}>
                    {rating ? (
                      <View style={styles.rating}>
                        <Ionicons name="star" size={11} color={colors.gold} />
                        <Text style={styles.ratingText}>{rating}</Text>
                      </View>
                    ) : null}
                    {year ? <Text style={styles.metaText}>{year}</Text> : null}
                  </View>
                  {watching && subtitle ? (
                    <Text style={styles.subtitle} numberOfLines={1}>
                      {subtitle}
                    </Text>
                  ) : null}
                  {watching ? (
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${Math.max(6, Math.min(100, percent ?? 0))}%`,
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>
              </BlurView>
            )}
          </View>
        </View>
      </Pressable>
      {tvFocus.focused ? (
        <View pointerEvents="none" style={styles.tvFocusRing} />
      ) : null}
      {mark}
      {actionLabels && actionIcons ? (
        <View style={homeTitleCardStyles.actions}>
          <TvPressable
            hasTVPreferredFocus
            onPress={actions.onPrimary}
            onFocus={actions.onActionFocus}
            onBlur={actions.onActionBlur}
            style={homeTitleCardStyles.actionButton}
            accessibilityRole="button"
            accessibilityLabel={actionLabels.primary}
          >
            <Ionicons name={actionIcons.primary} size={26} color={colors.text} />
          </TvPressable>
          <TvPressable
            onPress={actions.onSecondary}
            onFocus={actions.onActionFocus}
            onBlur={actions.onActionBlur}
            style={[homeTitleCardStyles.actionButton, homeTitleCardStyles.actionButtonAlt]}
            accessibilityRole="button"
            accessibilityLabel={actionLabels.secondary}
          >
            <Ionicons
              name={actionIcons.secondary}
              size={26}
              color={actionIcons.secondary === 'heart' ? colors.accent : colors.text}
            />
          </TvPressable>
        </View>
      ) : null}
    </View>
  );
}

export const HomeTitleCard = memo(HomeTitleCardInner);

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.92,
  },
  frame: {
    borderRadius: POSTER_RADIUS,
    overflow: 'hidden',
    backgroundColor: colors.backgroundSoft,
  },
  tvFocusRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3,
    borderWidth: 3,
    borderColor: '#E50914',
    borderRadius: POSTER_RADIUS,
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundSoft,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-between',
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 8,
  },
  mark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markSpacer: {
    width: 24,
    height: 24,
  },
  markFav: {
    backgroundColor: colors.accentSoft,
  },
  markWatch: {
    backgroundColor: colors.goldSoft,
  },
  kindChip: {
    overflow: 'hidden',
    borderRadius: radii.chip,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  kindChipLite: {
    backgroundColor: 'rgba(7, 8, 12, 0.72)',
  },
  copyLite: {
    backgroundColor: 'rgba(7, 8, 12, 0.78)',
  },
  kindText: {
    color: colors.text,
    fontSize: 11,
    fontFamily: fonts.medium,
  },
  copyWrap: {
    alignSelf: 'stretch',
    width: '100%',
    overflow: 'hidden',
    borderTopLeftRadius: POSTER_RADIUS,
    borderTopRightRadius: POSTER_RADIUS,
  },
  copyBlur: {
    overflow: 'hidden',
    width: '100%',
  },
  copyInner: {
    width: '100%',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 3,
  },
  titleFa: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.bold,
    textAlign: 'right',
    writingDirection: 'rtl',
    width: '100%',
    lineHeight: 20,
  },
  titleEn: {
    color: colors.text,
    fontSize: 11,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
  },
  titleEnSolo: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.bold,
    textAlign: 'right',
    width: '100%',
    lineHeight: 20,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: '100%',
    gap: 8,
    marginTop: 2,
  },
  metaText: {
    color: colors.text,
    fontSize: 11,
    fontFamily: fonts.regular,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: {
    color: colors.gold,
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  subtitle: {
    color: colors.text,
    fontSize: 11,
    fontFamily: fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
    width: '100%',
  },
  progressTrack: {
    height: 3,
    alignSelf: 'stretch',
    width: '100%',
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.gold,
    borderRadius: 2,
  },
});
