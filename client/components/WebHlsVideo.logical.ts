import type { MutableRefObject } from 'react';
import type { VideoPlayer } from 'expo-video';
import { withoutMediaToken } from '../lib/auth/memory';
import { attachWebHls } from '../lib/player/attachWebHls';
import type { AttachWebHlsHooks } from '../lib/player/attachWebHls.type';
import { silenceWebSubtitles } from '../lib/player/webSubtitleTracks';
import type { WebVideoPlayer } from './WebHlsVideo.type';

export function domVideoStyle(contentFit: 'contain' | 'cover' | 'fill') {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    objectFit: contentFit,
  } as Record<string, unknown>;
}

export function webHlsStreamIdentity(streamUrl: string) {
  return withoutMediaToken(streamUrl);
}

export function rememberPlaybackTime(
  video: HTMLVideoElement,
  pendingSeekRef: MutableRefObject<number>,
) {
  const current = video.currentTime;
  if (Number.isFinite(current) && current > 1 && current > pendingSeekRef.current) {
    pendingSeekRef.current = current;
  }
}

export function bindWebHlsStream(
  player: VideoPlayer,
  video: HTMLVideoElement,
  streamUrl: string,
  seekAt: number,
  hooks: AttachWebHlsHooks,
): () => void {
  silenceWebSubtitles(video);
  const webPlayer = player as WebVideoPlayer;
  webPlayer.mountVideoView(video);
  let stopHls = () => {};
  let cancelled = false;
  void attachWebHls(video, streamUrl, seekAt, {
    onReady: () => {
      if (!cancelled) hooks.onReady?.();
    },
    onFatal: () => {
      if (!cancelled) hooks.onFatal?.();
    },
  }).then((stop) => {
    if (cancelled) stop();
    else stopHls = stop;
  });
  return () => {
    cancelled = true;
    stopHls();
    webPlayer.unmountVideoView(video);
  };
}