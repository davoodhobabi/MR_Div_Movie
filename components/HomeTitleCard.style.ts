import { I18nManager, Platform, StyleSheet } from 'react-native';
import { colors, fonts } from '../constants/theme';
import '../lib/rtl';

const markOnPhysicalRight =
  Platform.OS === 'web' || !I18nManager.isRTL ? { right: 8 } : { left: 8 };

export const homeTitleCardStyles = StyleSheet.create({
  genreTags: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'flex-end',
    alignSelf: 'flex-start',
    gap: 4,
  },
  markEdge: {
    position: 'absolute',
    top: 8,
    zIndex: 2,
    ...markOnPhysicalRight,
  },
  actions: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 5,
    backgroundColor: 'rgba(7, 8, 12, 0.78)',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 12,
  },
  actionButton: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: colors.accent,
  },
  actionButtonAlt: {
    backgroundColor: colors.surfaceElevated,
  },
  watchCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  watchPoster: {
    height: '100%',
    overflow: 'hidden',
    backgroundColor: colors.backgroundSoft,
  },
  watchCopy: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  watchKicker: {
    color: colors.gold,
    fontSize: 11,
    fontFamily: fonts.bold,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  watchTitle: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: fonts.bold,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  watchMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
  },
  watchStatus: {
    color: colors.text,
    fontSize: 12,
    fontFamily: fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  watchProgress: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  watchProgressFill: {
    height: '100%',
    backgroundColor: colors.gold,
    borderRadius: 2,
  },
  watchActions: {
    width: 56,
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: colors.borderSoft,
  },
  watchResume: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  watchRemove: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
  },
});
