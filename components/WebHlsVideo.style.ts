import { StyleSheet } from 'react-native';

export const webHlsVideoStyles = StyleSheet.create({
  host: {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
});