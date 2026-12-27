import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';

export const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  headerWrap: {
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  content: {
    gap: spacing.lg,
    paddingTop: spacing.sm,
  },
  contentWide: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 720,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: 4,
  },
  headerCopy: {
    flex: 1,
    alignItems: 'stretch',
    gap: spacing.xs,
  },
  pageTitle: {
    color: colors.text,
    fontSize: 28,
    fontFamily: fonts.bold,
    textAlign: 'right',
    width: '100%',
  },
  count: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
  },
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.medium,
    textAlign: 'right',
    paddingHorizontal: 4,
  },
  group: {
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSoft,
  },
  pressed: {
    opacity: 0.82,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDanger: {
    backgroundColor: colors.accentSoft,
  },
  copy: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 15,
    fontFamily: fonts.bold,
    textAlign: 'right',
    width: '100%',
  },
  rowTitleDanger: {
    color: colors.accent,
  },
  rowHint: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: fonts.regular,
    textAlign: 'right',
    width: '100%',
  },
  goalWrap: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 4,
  },
});
