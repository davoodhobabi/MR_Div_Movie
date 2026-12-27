import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { useContactForm } from './ContactForm.logical';
import { styles } from './ContactForm.style';
import { TvPressable } from './TvPressable';

export function ContactForm() {
  const form = useContactForm();
  const busy = form.status === 'sending';
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.title}>{strings.contactTitle}</Text>
          <Text style={styles.hint}>{strings.contactHint}</Text>
          <Text style={styles.label}>{strings.contactMessageLabel}</Text>
          <TextInput
            value={form.message}
            onChangeText={form.setMessage}
            placeholder={strings.contactMessagePlaceholder}
            placeholderTextColor={colors.textDim}
            style={[styles.input, styles.message]}
            multiline
            editable={!busy && form.status !== 'done'}
          />
          {form.status === 'done' ? (
            <Text style={styles.success}>{strings.contactSent}</Text>
          ) : (
            <TvPressable
              onPress={form.submit}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={strings.contactSubmit}
              style={[styles.button, busy && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>{strings.contactSubmit}</Text>
            </TvPressable>
          )}
          {form.error ? <Text style={styles.error}>{form.error}</Text> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
