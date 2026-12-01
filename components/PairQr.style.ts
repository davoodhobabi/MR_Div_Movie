import { StyleSheet } from 'react-native';
import { colors, fonts, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    alignItems: 'center',
    gap: spacing.sm,
  },
  frame: {
    backgroundColor: '#FFFFFF',
    padding: spacing.sm,
    borderRadius: 16,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 18,
    textAlign: 'center',
  },
  hint: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
  },
  code: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 32,
    textAlign: 'center',
    letterSpacing: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
});
