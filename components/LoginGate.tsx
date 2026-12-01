import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { strings } from '../constants/strings';
import { colors, spacing } from '../constants/theme';
import { BrandLogo } from './BrandLogo';
import { useLoginGate } from './LoginGate.logical';
import { styles } from './LoginGate.style';
import { PairQr } from './PairQr';
import { TvPressable } from './TvPressable';

export function LoginGate() {
  const gate = useLoginGate();
  const insets = useSafeAreaInsets();
  const form = (
    <View style={styles.card}>
      <Text style={styles.title}>{strings.loginTitle}</Text>
      {gate.phase === 'phone' ? (
        <>
          <Text style={styles.label}>{strings.loginPhoneLabel}</Text>
          <TextInput
            value={gate.phone}
            onChangeText={gate.setPhone}
            keyboardType="phone-pad"
            placeholder={strings.loginPhonePlaceholder}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            maxLength={14}
            editable={!gate.sending}
          />
          <TvPressable
            onPress={gate.sendCode}
            disabled={gate.sending}
            accessibilityRole="button"
            style={[styles.button, gate.sending && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>{strings.loginSendCode}</Text>
          </TvPressable>
        </>
      ) : (
        <>
          <Text style={styles.label}>{strings.loginCodeLabel}</Text>
          <TextInput
            value={gate.code}
            onChangeText={gate.setCode}
            keyboardType="number-pad"
            placeholder={strings.loginCodePlaceholder}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            maxLength={5}
            editable={!gate.sending}
          />
          <TvPressable
            onPress={gate.verifyCode}
            disabled={gate.sending}
            accessibilityRole="button"
            style={[styles.button, gate.sending && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>{strings.loginVerify}</Text>
          </TvPressable>
          <TvPressable
            onPress={gate.resendIn > 0 ? undefined : gate.sendCode}
            disabled={gate.sending || gate.resendIn > 0}
            accessibilityRole="button"
            style={styles.ghost}
          >
            <Text style={styles.ghostText}>
              {gate.resendIn > 0
                ? `${strings.loginResend} ${gate.resendIn}`
                : strings.loginResend}
            </Text>
          </TvPressable>
          <TvPressable onPress={gate.changePhone} accessibilityRole="button" style={styles.ghost}>
            <Text style={styles.ghostText}>{strings.loginChangePhone}</Text>
          </TvPressable>
        </>
      )}
      {gate.error ? <Text style={styles.error}>{gate.error}</Text> : null}
      {gate.split ? null : (
        <TvPressable onPress={gate.openEasy} accessibilityRole="button" style={styles.easy}>
          <Text style={styles.easyText}>{strings.loginQrTitle}</Text>
        </TvPressable>
      )}
    </View>
  );
  const qr = (showTitle: boolean) =>
    gate.pairUrl ? (
      <PairQr value={gate.pairUrl} code={gate.pairCode} size={gate.qrSize} showTitle={showTitle} />
    ) : null;
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={gate.split ? styles.splitContent : styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <BrandLogo size="sm" />
        {gate.split ? (
          <View style={styles.split}>
            <View style={styles.splitPane}>{form}</View>
            <View style={styles.splitRule} />
            <View style={styles.splitPane}>{qr(true)}</View>
          </View>
        ) : (
          form
        )}
      </ScrollView>
      {gate.split ? null : (
        <Modal
          visible={gate.sheetMounted}
          transparent
          animationType="none"
          statusBarTranslucent
          onRequestClose={gate.closeEasy}
        >
          <View style={styles.sheetShell}>
            <Animated.View pointerEvents="none" style={[styles.sheetScrim, gate.sheetBackdropStyle]} />
            <KeyboardAvoidingView
              style={styles.sheetBackdrop}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <Pressable style={styles.sheetTap} onPress={gate.closeEasy} />
              <Animated.View
                style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }, gate.sheetStyle]}
              >
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>{strings.loginQrTitle}</Text>
                  <Pressable
                    onPress={gate.closeEasy}
                    accessibilityRole="button"
                    accessibilityLabel={strings.cancel}
                    style={styles.sheetClose}
                  >
                    <Ionicons name="close" size={22} color={colors.text} />
                  </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
                  {qr(false)}
                </ScrollView>
              </Animated.View>
            </KeyboardAvoidingView>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}
