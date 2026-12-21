import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const tapsellBannerHeight = 50;

export const styles = StyleSheet.create({
  slot: {
    height: tapsellBannerHeight,
    width: '100%',
  },
  webBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  webCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  webTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'right',
  },
  webDescription: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlign: 'right',
  },
  webImage: {
    width: 96,
    height: 54,
    borderRadius: radii.chip,
    backgroundColor: colors.backgroundSoft,
  },
  webLogo: {
    width: 28,
    height: 28,
    borderRadius: radii.chip,
    backgroundColor: colors.backgroundSoft,
  },
  webCta: {
    backgroundColor: colors.accent,
    borderRadius: radii.button,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  webCtaText: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
});
