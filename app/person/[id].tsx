import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { PosterImage } from '../../components/PosterImage';
import { TvPressable } from '../../components/TvPressable';
import { strings } from '../../constants/strings';
import { colors, fonts, radii, spacing } from '../../constants/theme';
import { GlassScreen } from '../../context/GlassContext';
import { usePosterUrl } from '../../lib/catalog/poster';
import {
  fetchPerson,
  personCreditItem,
  type PersonCredit,
  type PersonPage,
} from '../../lib/catalog/people';
import { resolveProfilePhotoUrl } from '../../lib/catalog/webProxy';
import { ltrProps } from '../../lib/rtl';

const PERSIAN_RE = /[\u0600-\u06FF]/;

function paramString(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] || '';
  return '';
}

function WebBackButton() {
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
      style={styles.backBtn}
    >
      <Ionicons name="chevron-forward" size={28} color={colors.text} />
    </TvPressable>
  );
}

function PersonPhoto({ name, profileUrl }: { name: string; profileUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  const photo = resolveProfilePhotoUrl(profileUrl, name);
  if (!photo || failed) {
    return (
      <View style={styles.avatarFallback}>
        <Text style={styles.avatarLetter}>{name.slice(0, 1)}</Text>
      </View>
    );
  }
  return (
    <PosterImage
      uri={photo}
      style={styles.avatar}
      priority="high"
      recyclingKey={photo}
      onError={() => setFailed(true)}
    />
  );
}

function roleLine(credit: PersonCredit): string {
  const parts: string[] = [];
  if (credit.year != null) {
    parts.push(credit.year.toLocaleString('fa-IR', { useGrouping: false }));
  }
  if (credit.asDirector) parts.push(strings.director);
  if (credit.character) parts.push(strings.personRole(credit.character));
  else if (!credit.asDirector) parts.push(strings.personActor);
  return parts.join('  ·  ');
}

function PersonFilmRow({ credit }: { credit: PersonCredit }) {
  const router = useRouter();
  const poster = usePosterUrl(personCreditItem(credit));
  const [failed, setFailed] = useState(false);
  const title = credit.titleFa || credit.title;
  return (
    <TvPressable
      onPress={() =>
        router.push({ pathname: '/title/[id]', params: { id: credit.imdbId } })
      }
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.filmRow, pressed && styles.pressed]}
    >
      {poster && !failed ? (
        <PosterImage
          uri={poster}
          style={styles.filmPoster}
          recyclingKey={poster}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={styles.filmPosterFallback}>
          <Ionicons name="film-outline" size={18} color={colors.textDim} />
        </View>
      )}
      <View style={styles.filmText}>
        <Text style={styles.filmTitle} numberOfLines={2}>
          {title}
        </Text>
        {credit.titleFa && credit.title !== credit.titleFa ? (
          <Text style={styles.filmOriginal} numberOfLines={1}>
            {credit.title}
          </Text>
        ) : null}
        <Text style={styles.filmRole} numberOfLines={2}>
          {roleLine(credit)}
        </Text>
      </View>
    </TvPressable>
  );
}

export default function PersonScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const name = paramString(params.id).trim();
  const [person, setPerson] = useState<PersonPage | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!name) {
      setState('error');
      return;
    }
    let cancelled = false;
    setState('loading');
    setPerson(null);
    fetchPerson(name).then(
      (next) => {
        if (cancelled) return;
        setPerson(next);
        setState('ready');
      },
      () => {
        if (!cancelled) setState('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [name, attempt]);

  const heading = person?.name || name || strings.personFilms;

  return (
    <GlassScreen>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: Platform.OS !== 'web',
          headerTitleAlign: 'center',
          headerStyle: { backgroundColor: colors.background },
          headerLeft: Platform.OS === 'web' ? () => <WebBackButton /> : undefined,
          headerTitle: () => (
            <Text style={styles.navTitle} numberOfLines={1}>
              {heading}
            </Text>
          ),
        }}
      />
      {state === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : state === 'error' || !person ? (
        <View style={styles.center}>
          <Text style={styles.muted}>{strings.personMissing}</Text>
          <TvPressable
            onPress={() => setAttempt((value) => value + 1)}
            accessibilityRole="button"
            accessibilityLabel={strings.catalogRetry}
          >
            <Text style={styles.retry}>{strings.catalogRetry}</Text>
          </TvPressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.column}>
            <View style={styles.identity}>
              <PersonPhoto name={person.name} profileUrl={person.profileUrl} />
              <View style={styles.identityText}>
                <Text style={styles.name}>{person.name}</Text>
                <Text style={styles.count}>
                  {strings.personFilmCount(person.credits.length.toLocaleString('fa-IR'))}
                </Text>
              </View>
            </View>

            {person.biography ? (
              <View style={styles.bioCard}>
                <Text style={styles.section}>{strings.plot}</Text>
                <View {...(PERSIAN_RE.test(person.biography) ? {} : ltrProps)}>
                  <Text
                    style={[
                      styles.bio,
                      PERSIAN_RE.test(person.biography) ? null : styles.bioEn,
                    ]}
                  >
                    {person.biography}
                  </Text>
                </View>
              </View>
            ) : null}

            <Text style={styles.section}>{strings.personFilms}</Text>
            <View style={styles.films}>
              {person.credits.map((credit) => (
                <PersonFilmRow
                  key={`${credit.imdbId}:${credit.asDirector ? 'd' : 'c'}`}
                  credit={credit}
                />
              ))}
            </View>
          </View>
        </ScrollView>
      )}
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  backBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    color: colors.text,
    fontSize: 17,
    fontFamily: fonts.bold,
    textAlign: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  muted: {
    color: colors.textMuted,
    fontSize: 15,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  retry: {
    color: colors.accent,
    fontSize: 14,
    fontFamily: fonts.medium,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: 96,
  },
  column: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    gap: spacing.lg,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
  },
  avatarFallback: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: colors.text,
    fontSize: 32,
    fontFamily: fonts.bold,
  },
  identityText: {
    flex: 1,
    gap: 4,
    alignItems: 'flex-start',
  },
  name: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 34,
    fontFamily: fonts.bold,
    textAlign: 'right',
  },
  count: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.medium,
    textAlign: 'right',
  },
  section: {
    color: colors.textDim,
    fontSize: 12,
    fontFamily: fonts.medium,
    textAlign: 'right',
  },
  bioCard: {
    gap: spacing.sm,
    borderRadius: radii.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  bio: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 28,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  bioEn: {
    textAlign: 'left',
  },
  films: {
    gap: spacing.sm,
  },
  filmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.card,
    padding: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  pressed: {
    opacity: 0.82,
  },
  filmPoster: {
    width: 52,
    height: 78,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
  },
  filmPosterFallback: {
    width: 52,
    height: 78,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
  },
  filmText: {
    flex: 1,
    gap: 2,
    alignItems: 'flex-start',
  },
  filmTitle: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 24,
    fontFamily: fonts.bold,
    textAlign: 'right',
  },
  filmOriginal: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: fonts.regular,
    textAlign: 'right',
  },
  filmRole: {
    color: colors.textDim,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: fonts.medium,
    textAlign: 'right',
  },
});
