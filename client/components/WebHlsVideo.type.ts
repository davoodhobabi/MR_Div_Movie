import type { MutableRefObject, RefObject } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { VideoPlayer } from 'expo-video';

export type WebVideoPlayer = VideoPlayer & {
  mountVideoView: (video: HTMLVideoElement) => void;
  unmountVideoView: (video: HTMLVideoElement) => void;
};

export type WebHlsVideoProps = {
  player: VideoPlayer;
  streamUrl: string;
  attachKey: number;
  onReady?: () => void;
  onFatal?: () => void;
  style?: StyleProp<ViewStyle>;
  contentFit?: 'contain' | 'cover' | 'fill';
  pendingSeekRef: MutableRefObject<number>;
};

export type WebHlsVideoHandle = {
  nativeRef: RefObject<HTMLVideoElement | null>;
};