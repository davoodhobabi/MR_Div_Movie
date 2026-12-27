import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { usePosterUrl } from '../lib/catalog/poster';
import { isSeriesItem, type IndexedCatalogItem } from '../lib/catalog/types';
import { PosterImage } from './PosterImage';
import { useProfileForm } from './ProfileForm.logical';
import { styles } from './ProfileForm.style';
import { TvPressable } from './TvPressable';

function titleLabel(item: IndexedCatalogItem) {
  return item.titleFa || item.title;
}

function ProfilePoster({ item }: { item: IndexedCatalogItem }) {
  const posterUrl = usePosterUrl(item);
  if (!posterUrl) return <View style={styles.poster} />;
  return <PosterImage uri={posterUrl} style={styles.poster} recyclingKey={item.imdbId} />;
}

export function ProfileForm() {
  const form = useProfileForm();
  const busy = form.status === 'saving' || form.status === 'loading';

  if (form.status === 'loading') {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.loading}>
          <ActivityIndicator color={colors.text} />
        </View>
      </SafeAreaView>
    );
  }

  if (form.status === 'error' && !form.name && form.titles.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.card}>
          <Text style={styles.error}>{form.error || strings.profileLoadFailed}</Text>
          <TvPressable
            onPress={form.reload}
            accessibilityRole="button"
            accessibilityLabel={strings.profileRetry}
            style={styles.button}
          >
            <Text style={styles.buttonText}>{strings.profileRetry}</Text>
          </TvPressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.title}>{strings.profileTitle}</Text>
          <Text style={styles.hint}>{strings.profileHint}</Text>

          <Text style={styles.label}>{strings.profileNameLabel}</Text>
          <TextInput
            value={form.name}
            onChangeText={form.setName}
            placeholder={strings.profileNamePlaceholder}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            editable={!busy}
          />

          <Text style={styles.label}>{strings.profileAgeLabel}</Text>
          <TextInput
            value={form.age}
            onChangeText={form.setAge}
            placeholder={strings.profileAgePlaceholder}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            keyboardType="number-pad"
            editable={!busy}
          />

          <Text style={styles.label}>{strings.profileGenreLabel}</Text>
          <Text style={styles.count}>
            {strings.profileGenresCount(form.favoriteGenres.length.toLocaleString('fa-IR'))}
          </Text>
          <Text style={styles.hint}>{strings.profileGenreHint}</Text>
          <View style={styles.chips}>
            {form.genres.map((genre) => {
              const on = form.favoriteGenres.includes(genre);
              return (
                <TvPressable
                  key={genre}
                  onPress={() => form.toggleGenre(genre)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={genre}
                  accessibilityState={{ selected: on }}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={styles.chipText}>{genre}</Text>
                </TvPressable>
              );
            })}
          </View>

          <Text style={styles.label}>{strings.profileTitlesLabel}</Text>
          <Text style={styles.count}>
            {strings.profileTitlesCount(form.titles.length.toLocaleString('fa-IR'))}
          </Text>
          <Text style={styles.hint}>{strings.profileTitlesHint}</Text>
          <View style={styles.selected}>
            {form.titles.map((item) => (
              <View key={item.imdbId} style={styles.selectedRow}>
                <ProfilePoster item={item} />
                <View style={styles.selectedCopy}>
                  <Text style={styles.selectedTitle}>{titleLabel(item)}</Text>
                  <Text style={styles.selectedMeta}>
                    {isSeriesItem(item) ? strings.series : strings.movie}
                    {item.year ? ` · ${item.year.toLocaleString('fa-IR', { useGrouping: false })}` : ''}
                  </Text>
                </View>
                <TvPressable
                  onPress={() => form.removeTitle(item.imdbId)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={strings.profileRemoveTitle}
                  style={styles.remove}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.accent} />
                </TvPressable>
              </View>
            ))}
          </View>

          {form.titles.length < 5 ? (
            <>
              <TextInput
                value={form.query}
                onChangeText={form.setQuery}
                placeholder={strings.profileSearchPlaceholder}
                placeholderTextColor={colors.textDim}
                style={styles.input}
                editable={!busy}
              />
              {form.searching ? <ActivityIndicator color={colors.textMuted} /> : null}
              {form.results.map((item) => (
                <TvPressable
                  key={item.imdbId}
                  onPress={() => form.addTitle(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={titleLabel(item)}
                  style={styles.resultRow}
                >
                  <ProfilePoster item={item} />
                  <View style={styles.selectedCopy}>
                    <Text style={styles.selectedTitle}>{titleLabel(item)}</Text>
                    <Text style={styles.selectedMeta}>
                      {isSeriesItem(item) ? strings.series : strings.movie}
                      {item.year ? ` · ${item.year.toLocaleString('fa-IR', { useGrouping: false })}` : ''}
                    </Text>
                  </View>
                </TvPressable>
              ))}
            </>
          ) : null}

          {form.status === 'saved' ? <Text style={styles.success}>{strings.profileSaved}</Text> : null}
          {form.error ? <Text style={styles.error}>{form.error}</Text> : null}

          <TvPressable
            onPress={form.submit}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={strings.profileSave}
            style={[styles.button, busy && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>{strings.profileSave}</Text>
          </TvPressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
