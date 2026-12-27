import { StyleSheet } from 'react-native';
import { colors, fonts } from '../constants/theme';

export const videoPlayerOverlayStyles = StyleSheet.create({
  subtitleWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
    zIndex: 3,
  },
  subtitleText: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
});
