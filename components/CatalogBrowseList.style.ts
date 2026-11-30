import { StyleSheet } from 'react-native';
import { colors, fonts, radii, spacing } from '../constants/theme';
import { glassBorder } from './Glass';

export const browseFilterStyles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    zIndex: 'auto',
  },
  searchFlex: {
    flex: 1,
    minWidth: 240,
  },
  inline: {
    flex: 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    zIndex: 'auto',
  },
  open: {
    width: 58,
    height: 58,
    borderRadius: radii.search,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shell: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(7, 8, 12, 0.72)',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    width: '100%',
    maxHeight: '78%',
    zIndex: 1,
    overflow: 'visible',
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: glassBorder,
    backgroundColor: colors.surfaceElevated,
  },
  handle: {
    alignSelf: 'center',
    width: spacing.xxl,
    height: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.border,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    gap: spacing.sm,
    marginBottom: spacing.md,
    zIndex: 'auto',
  },
  sectionInline: {
    marginBottom: 0,
    zIndex: 'auto',
  },
  menuWrap: {
    position: 'relative',
    zIndex: 'auto',
  },
  menuWrapInline: {
    width: 180,
  },
  menuWrapOpen: {
    zIndex: 50,
  },
  menuButtonLayer: {
    position: 'relative',
    zIndex: 25,
  },
  menuDismiss: {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
  },
  menuDismissSheet: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
  },
  menuSheetBody: {
    position: 'relative',
    zIndex: 'auto',
  },
  menuButton: {
    minHeight: 48,
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: glassBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  menuButtonInline: {
    width: 180,
  },
  menuLabel: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    textAlign: 'right',
  },
  menu: {
    borderRadius: radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: glassBorder,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  menuFloat: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 50,
  },
  menuFloatDown: {
    top: '100%',
    marginTop: spacing.xs,
  },
  menuFloatUp: {
    bottom: '100%',
    marginBottom: spacing.xs,
  },
  menuScroll: {
    maxHeight: 280,
  },
  menuRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  menuRowOn: {
    backgroundColor: colors.accentSoft,
  },
});
