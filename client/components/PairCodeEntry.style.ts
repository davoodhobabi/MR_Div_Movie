import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    gap: spacing.md,
  },
  hint: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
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
    fontSize: 28,
    textAlign: 'center',
    letterSpacing: 6,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  ghost: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  ghostText: {
    color: colors.textMuted,
    fontFamily: fonts.medium,
    fontSize: 14,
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
  disabled: {
    opacity: 0.55,
  },
});
