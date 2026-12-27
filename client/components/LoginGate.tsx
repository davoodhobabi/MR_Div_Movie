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
      <Text style={styles.title}>
        {gate.mode === 'register' ? strings.loginRegisterTitle : strings.loginTitle}
      </Text>
      <Text style={styles.label}>{strings.loginEmailLabel}</Text>
      <TextInput
        value={gate.email}
        onChangeText={gate.setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={strings.loginEmailPlaceholder}
        placeholderTextColor={colors.textDim}
        style={styles.input}
        editable={!gate.sending}
      />
      <Text style={styles.label}>{strings.loginPasswordLabel}</Text>
      <View style={styles.passwordWrap}>
        <TextInput
          value={gate.password}
          onChangeText={gate.setPassword}
          secureTextEntry={!gate.passwordVisible}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={strings.loginPasswordPlaceholder}
          placeholderTextColor={colors.textDim}
          style={[styles.input, styles.passwordInput]}
          editable={!gate.sending}
        />
        <Pressable
          onPress={gate.togglePasswordVisible}
          accessibilityRole="button"
          accessibilityLabel={gate.passwordVisible ? strings.loginPasswordHide : strings.loginPasswordShow}
          style={styles.passwordToggle}
        >
          <Ionicons
            name={gate.passwordVisible ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={colors.textMuted}
          />
        </Pressable>
      </View>
      {gate.mode === 'register' ? (
        <>
          <Text style={styles.label}>{strings.loginConfirmLabel}</Text>
          <View style={styles.passwordWrap}>
            <TextInput
              value={gate.confirm}
              onChangeText={gate.setConfirm}
              secureTextEntry={!gate.confirmVisible}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={strings.loginConfirmPlaceholder}
              placeholderTextColor={colors.textDim}
              style={[styles.input, styles.passwordInput]}
              editable={!gate.sending}
            />
            <Pressable
              onPress={gate.toggleConfirmVisible}
              accessibilityRole="button"
              accessibilityLabel={gate.confirmVisible ? strings.loginPasswordHide : strings.loginPasswordShow}
              style={styles.passwordToggle}
            >
              <Ionicons
                name={gate.confirmVisible ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={colors.textMuted}
              />
            </Pressable>
          </View>
        </>
      ) : null}
      <TvPressable
        onPress={gate.submit}
        disabled={gate.sending}
        accessibilityRole="button"
        style={[styles.button, gate.sending && styles.buttonDisabled]}
      >
        <Text style={styles.buttonText}>
          {gate.mode === 'register' ? strings.loginRegisterSubmit : strings.loginSubmit}
        </Text>
      </TvPressable>
      <TvPressable
        onPress={gate.mode === 'register' ? gate.showLogin : gate.showRegister}
        accessibilityRole="button"
        style={styles.ghost}
      >
        <Text style={styles.ghostText}>
          {gate.mode === 'register' ? strings.loginHaveAccount : strings.loginNeedAccount}
        </Text>
      </TvPressable>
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
