import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { usePairCodeEntry } from './PairCodeEntry.logical';
import { styles } from './PairCodeEntry.style';
import { TvPressable } from './TvPressable';

export function PairCodeEntry() {
  const entry = usePairCodeEntry();
  const busy = entry.status === 'sending';
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.hint}>{strings.loginPairPageHint}</Text>
          <TextInput
            value={entry.code}
            onChangeText={entry.setCode}
            placeholder={strings.loginPairPlaceholder}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            keyboardType="number-pad"
            maxLength={6}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy && entry.status !== 'done'}
          />
          {entry.status === 'done' ? (
            <Text style={styles.success}>{strings.loginPairSuccess}</Text>
          ) : (
            <TvPressable
              onPress={entry.submit}
              disabled={busy}
              accessibilityRole="button"
              style={[styles.button, busy && styles.disabled]}
            >
              <Text style={styles.buttonText}>{strings.loginPairSubmit}</Text>
            </TvPressable>
          )}
          {entry.error ? <Text style={styles.error}>{entry.error}</Text> : null}
          <TvPressable onPress={entry.scan} accessibilityRole="button" style={styles.ghost}>
            <Text style={styles.ghostText}>{strings.loginPairScan}</Text>
          </TvPressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
