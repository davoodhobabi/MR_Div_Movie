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
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: colors.accent,
  },
  actionButtonAlt: {
    backgroundColor: colors.surfaceElevated,
  },
  actionLabel: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.bold,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
});
