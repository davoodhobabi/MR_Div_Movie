import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontFamily: fonts.bold,
    textAlign: 'right',
  },
  chipRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
  },
  seasonChip: {
    borderRadius: radii.chip,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  seasonChipActive: {
    borderColor: colors.accent,
  },
  seasonChipText: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.medium,
  },
  seasonChipTextActive: {
    color: colors.accent,
  },
  qualityChipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: fonts.medium,
  },
  list: {
    gap: spacing.sm,
  },
  episodeList: {
    gap: spacing.sm,
  },
  episodeCountLabel: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
    marginBottom: spacing.xs,
    textAlign: 'right',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.button,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  iconPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: {
    flex: 1,
    gap: 4,
    paddingVertical: 4,
  },
  optionTitle: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.medium,
    textAlign: 'right',
    width: '100%',
  },
  optionMeta: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
  },
  stateBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    borderRadius: radii.card,
  },
  stateText: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  errorText: {
    color: colors.accent,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    marginTop: spacing.xs,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
  },
  retryText: {
    color: colors.accent,
    fontSize: 13,
    fontFamily: fonts.medium,
  },
});
