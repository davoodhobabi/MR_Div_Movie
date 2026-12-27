import type { VideoViewProps } from 'expo-video';

export type NativeHlsSubtitleOption = {
  id: string;
  label: string;
};

export type VideoPlayerProps = {
  uri: string;
  initialTime?: number;
  onFullscreenChange?: (fullscreen: boolean) => void;
  onProgress?: (progress: { currentTime: number; duration: number }) => void;
  onNextEpisode?: () => void;
  nextEpisodeEnabled?: boolean;
  nextEpisodeLabel?: string;
};

export type LiftedVideoViewProps = VideoViewProps & {
  subtitleLift?: number;
};

export type IosFullscreenVideo = HTMLVideoElement & {
  webkitSupportsFullscreen?: boolean;
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitEnterFullScreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitExitFullScreen?: () => void;
};
