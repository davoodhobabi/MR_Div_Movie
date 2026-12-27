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
  count: {
    color: colors.textDim,
    fontFamily: fonts.regular,
    fontSize: 12,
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
  chips: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  chipText: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  selected: {
    gap: spacing.sm,
  },
  selectedRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  poster: {
    width: 42,
    height: 62,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated,
  },
  selectedCopy: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  selectedTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'right',
  },
  selectedMeta: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlign: 'right',
  },
  remove: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 8,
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
  loading: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
});
