import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontFamily: fonts.medium,
    textAlign: 'center',
  },
  emptyHint: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  card: {
    borderRadius: radii.card,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 6,
  },
  cardUnread: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentSoft,
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontFamily: fonts.bold,
    textAlign: 'right',
    width: '100%',
  },
  body: {
    color: colors.textMuted,
    fontSize: 14,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
    lineHeight: 22,
  },
  time: {
    color: colors.textDim,
    fontSize: 12,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
  },
});
