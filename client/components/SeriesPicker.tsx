import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Glass } from './Glass';
import { TvPressable } from './TvPressable';
import { styles } from './SeriesPicker.style';
import type { SeriesPickerProps } from './SeriesPicker.type';
import { useSeriesPicker } from './SeriesPicker.logical';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { EDITION_LABELS } from '../lib/catalog/editionLabels';
import { formatFileSizeLabel, formatQualityLabel } from '../lib/catalog/qualityLabel';
import type { CatalogEdition } from '../lib/catalog/types';
import { ltrProps, ltrStyle } from '../lib/rtl';

const EDITION_COLOR: Record<CatalogEdition, string> = {
  SoftSub: colors.softSub,
  Dubbed: colors.dubbed,
  NoSub: colors.noSub,
};

const EDITION_SHORT: Record<CatalogEdition, string> = {
  SoftSub: 'زیرنویس',
  Dubbed: 'دوبله',
  NoSub: 'بدون زیر',
};

export function SeriesPicker({
  seasons,
  activeEpisodeUrl,
  preferredFolderUrl,
  onPlayEpisode,
  onDownloadEpisode,
  onQueue,
}: SeriesPickerProps) {
  const {
    seasonNumber,
    selectedSeason,
    quality,
    episodes,
    loading,
    error,
    selectSeason,
    selectQuality,
    retryEpisodes,
  } = useSeriesPicker(seasons, activeEpisodeUrl, preferredFolderUrl);

  useEffect(() => {
    if (!onQueue || !quality || episodes.length === 0) return;
    const found = episodes.findIndex((episode) => episode.url === activeEpisodeUrl);
    if (found < 0) return;
    onQueue(episodes, found + 1, quality);
  }, [onQueue, quality, episodes, activeEpisodeUrl]);

  return (
    <View style={styles.wrap}>
      <View {...ltrProps} style={[styles.headerRow, ltrStyle]}>
        <Text style={styles.sectionTitle}>{strings.pickEpisode}</Text>
      </View>

      {seasons.length > 1 ? (
        <View {...ltrProps} style={[styles.chipRow, ltrStyle]}>
          {seasons.map((entry) => {
            const active = entry.season === seasonNumber;
            return (
              <TvPressable
                key={entry.season}
                onPress={() => selectSeason(entry.season)}
              >
                <Glass style={[styles.seasonChip, active && styles.seasonChipActive]}>
                  <Text
                    style={[
                      styles.seasonChipText,
                      active && styles.seasonChipTextActive,
                    ]}
                  >
                    {strings.seasonLabel(entry.season)}
                  </Text>
                </Glass>
              </TvPressable>
            );
          })}
        </View>
      ) : null}

      {selectedSeason && selectedSeason.options.length > 1 ? (
        <View {...ltrProps} style={[styles.chipRow, ltrStyle]}>
          {selectedSeason.options.map((option, index) => {
            const active = quality != null && option.folderUrl === quality.folderUrl;
            const accent = EDITION_COLOR[option.edition];
            return (
              <TvPressable
                key={`${option.edition}-${option.quality}-${option.folderUrl}-${index}`}
                onPress={() => selectQuality(option)}
              >
                <Glass
                  style={[
                    styles.seasonChip,
                    active && { borderColor: accent },
                  ]}
                >
                  <Text
                    style={[
                      styles.qualityChipText,
                      active && { color: accent },
                    ]}
                  >
                    {`${EDITION_SHORT[option.edition]} · ${formatQualityLabel(option.quality)}`}
                  </Text>
                </Glass>
              </TvPressable>
            );
          })}
        </View>
      ) : quality ? (
        <Text style={styles.episodeCountLabel}>
          {`${EDITION_LABELS[quality.edition]} · ${formatQualityLabel(quality.quality)}`}
        </Text>
      ) : null}

      <View style={styles.list}>
        {loading ? (
          <Glass style={styles.stateBox}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.stateText}>{strings.loadingEpisodes}</Text>
          </Glass>
        ) : error ? (
          <Glass style={styles.stateBox}>
            <Text style={styles.errorText}>{strings.folderError(error)}</Text>
            {quality ? (
              <TvPressable onPress={retryEpisodes}>
                <Glass style={styles.retryBtn}>
                  <Text style={styles.retryText}>{strings.retryFetch}</Text>
                </Glass>
              </TvPressable>
            ) : null}
          </Glass>
        ) : (
          <View style={styles.episodeList}>
            <Text style={styles.episodeCountLabel}>
              {strings.episodeCount(
                episodes.length > 0 ? episodes.length : quality?.episodeCount ?? 0,
              )}
            </Text>
            {episodes.map((episode, index) => {
              const active = activeEpisodeUrl === episode.url;
              const accent = quality ? EDITION_COLOR[quality.edition] : colors.accent;
              const ready = episode.url.trim().length > 0;
              const place = { index: index + 1, count: episodes.length, episodes };
              return (
                <Glass
                  key={episode.url}
                  {...ltrProps}
                  style={[
                    styles.optionRow,
                    ltrStyle,
                    {
                      borderColor: active ? accent : `${accent}55`,
                    },
                  ]}
                >
                  <View style={styles.actions}>
                    <TvPressable
                      onPress={
                        ready && quality
                          ? () => onPlayEpisode(episode, quality, place)
                          : undefined
                      }
                      disabled={!ready || !quality}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: !ready }}
                      accessibilityLabel={`${strings.tapToPlay} · ${strings.episodeLabel(index + 1)}`}
                      style={({ pressed }) => [
                        styles.iconWrap,
                        { backgroundColor: `${accent}22` },
                        pressed && ready && styles.iconPressed,
                      ]}
                    >
                      <Ionicons
                        name={active ? 'pause' : 'play'}
                        size={18}
                        color={accent}
                      />
                    </TvPressable>
                    <TvPressable
                      onPress={
                        ready && quality
                          ? () => onDownloadEpisode(episode, quality)
                          : undefined
                      }
                      disabled={!ready || !quality}
                      accessibilityRole="button"
                      accessibilityLabel={`${strings.downloadFile} · ${strings.episodeLabel(index + 1)}`}
                      style={({ pressed }) => [
                        styles.iconWrap,
                        { backgroundColor: `${accent}22` },
                        pressed && ready && styles.iconPressed,
                      ]}
                    >
                      <Ionicons
                        name="download-outline"
                        size={18}
                        color={accent}
                      />
                    </TvPressable>
                  </View>
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle} numberOfLines={2}>
                      {strings.episodeLabel(index + 1)}
                    </Text>
                    {episode.size ? (
                      <Text style={styles.optionMeta}>
                        {formatFileSizeLabel(episode.size)}
                      </Text>
                    ) : null}
                  </View>
                </Glass>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}
