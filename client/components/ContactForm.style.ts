import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 520,
    gap: spacing.md,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 22,
    textAlign: 'right',
  },
  hint: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlign: 'right',
    lineHeight: 22,
  },
  label: {
    color: colors.textMuted,
    fontFamily: fonts.medium,
    fontSize: 13,
    textAlign: 'right',
  },
  input: {
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontFamily: fonts.medium,
    fontSize: 16,
    textAlign: 'right',
  },
  message: {
    minHeight: 140,
    textAlignVertical: 'top',
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  error: {
    color: colors.accent,
    fontFamily: fonts.medium,
    fontSize: 13,
    textAlign: 'center',
  },
  success: {
    color: colors.dubbed,
    fontFamily: fonts.bold,
    fontSize: 16,
    textAlign: 'center',
  },
});
