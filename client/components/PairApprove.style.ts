import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    zIndex: 80,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 20,
    textAlign: 'center',
  },
  body: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 24,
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
  disabled: {
    opacity: 0.55,
  },
});
