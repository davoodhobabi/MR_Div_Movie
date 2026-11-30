import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { PosterImage } from './PosterImage';
import { TvPressable } from './TvPressable';
import { strings } from '../constants/strings';
import { colors, fonts, radii, spacing } from '../constants/theme';
import { persianGenre } from '../lib/catalog/genres';
import type { CatalogCredit, CatalogDetails } from '../lib/catalog/types';
import { resolveProfilePhotoUrl } from '../lib/catalog/webProxy';

type TitleCreditsProps = {
  details: CatalogDetails;
  isSeries: boolean;
};

function CreditPhoto({
  person,
  size,
}: {
  person: CatalogCredit;
  size: number;
}) {
  const [failed, setFailed] = useState(false);
  const photo = resolveProfilePhotoUrl(person.profileUrl, person.name);
  const frame = { width: size, height: size, borderRadius: size / 2 };
  if (!photo || failed) {
    return (
      <View style={[styles.avatarFallback, frame]}>
        <Text style={[styles.avatarLetter, { fontSize: Math.round(size * 0.32) }]}>
          {person.name.slice(0, 1)}
        </Text>
      </View>
    );
  }
  return (
    <PosterImage
      uri={photo}
      style={[styles.avatar, frame]}
      priority="low"
      recyclingKey={photo}
      onError={() => setFailed(true)}
    />
  );
}

function openPerson(router: ReturnType<typeof useRouter>, name: string) {
  router.push({ pathname: '/person/[id]', params: { id: name } });
}

export function TitleCredits({ details, isSeries }: TitleCreditsProps) {
  const router = useRouter();
  const overview = details.overview?.trim();
  const genres = (details.genres ?? []).filter(Boolean).map(persianGenre);
  const runtime =
    details.runtime != null && details.runtime > 0
      ? isSeries
        ? strings.episodeRuntime(details.runtime)
        : strings.runtimeMinutes(details.runtime)
      : null;
  const director = details.director;
  const hasPills = genres.length > 0 || Boolean(runtime);

  if (!overview && !hasPills && !director) return null;

  return (
    <View style={styles.wrap}>
      {hasPills ? (
        <View style={styles.pills}>
          {genres.map((genre) => (
            <View key={genre} style={styles.pill}>
              <Text style={styles.pillText}>{genre}</Text>
            </View>
          ))}
          {runtime ? (
            <View style={styles.pill}>
              <Text style={styles.pillText}>{runtime}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {overview ? (
        <View style={styles.plotCard}>
          <Text style={styles.label}>{strings.plot}</Text>
          <Text style={styles.overview}>{overview}</Text>
        </View>
      ) : null}

      {director ? (
        <TvPressable
          onPress={() => openPerson(router, director.name)}
          accessibilityRole="button"
          accessibilityLabel={director.name}
          style={({ pressed }) => [styles.directorCard, pressed && styles.pressed]}
        >
          <CreditPhoto person={director} size={64} />
          <View style={styles.directorText}>
            <Text style={styles.label}>{strings.director}</Text>
            <Text style={styles.personName}>{director.name}</Text>
          </View>
        </TvPressable>
      ) : null}
    </View>
  );
}

export function TitleCast({ details }: { details: CatalogDetails }) {
  const router = useRouter();
  const cast = details.cast ?? [];
  if (cast.length === 0) return null;

  return (
    <View style={styles.block}>
      <Text style={styles.label}>{strings.cast}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.castRow}
      >
        {cast.map((person) => (
          <TvPressable
            key={`${person.name}:${person.character ?? ''}`}
            onPress={() => openPerson(router, person.name)}
            accessibilityRole="button"
            accessibilityLabel={person.name}
            style={({ pressed }) => [styles.castItem, pressed && styles.pressed]}
          >
            <CreditPhoto person={person} size={76} />
            <Text style={styles.castName} numberOfLines={2}>
              {person.name}
            </Text>
            {person.character ? (
              <Text style={styles.castRole} numberOfLines={2}>
                {person.character}
              </Text>
            ) : null}
          </TvPressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.lg,
  },
  block: {
    gap: spacing.sm,
  },
  label: {
    color: colors.textDim,
    fontSize: 12,
    fontFamily: fonts.medium,
    textAlign: 'right',
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  pillText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: fonts.medium,
  },
  plotCard: {
    gap: spacing.sm,
    borderRadius: radii.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  overview: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 28,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  pressed: {
    opacity: 0.82,
  },
  directorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  directorText: {
    flex: 1,
    gap: 2,
    alignItems: 'flex-start',
  },
  personName: {
    color: colors.text,
    fontSize: 16,
    fontFamily: fonts.bold,
    textAlign: 'right',
  },
  castRow: {
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  castItem: {
    width: 92,
    alignItems: 'center',
    gap: 8,
  },
  avatar: {
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
  },
  avatarFallback: {
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: colors.text,
    fontFamily: fonts.bold,
  },
  castName: {
    color: colors.text,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.medium,
    textAlign: 'center',
  },
  castRole: {
    color: colors.textDim,
    fontSize: 11,
    lineHeight: 16,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
});
