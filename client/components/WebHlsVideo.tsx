import { createElement, forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';
import type { VideoSource } from 'expo-video';
import {
  bindWebHlsStream,
  domVideoStyle,
  rememberPlaybackTime,
  webHlsStreamIdentity,
} from './WebHlsVideo.logical';
import { webHlsVideoStyles } from './WebHlsVideo.style';
import type { WebHlsVideoHandle, WebHlsVideoProps } from './WebHlsVideo.type';

export const WebHlsVideo = forwardRef<WebHlsVideoHandle, WebHlsVideoProps>(function WebHlsVideo(
  {
    player,
    streamUrl,
    attachKey,
    onReady,
    onFatal,
    style,
    contentFit = 'contain',
    pendingSeekRef,
  },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamUrlRef = useRef(streamUrl);
  const onReadyRef = useRef(onReady);
  const onFatalRef = useRef(onFatal);
  streamUrlRef.current = streamUrl;
  onReadyRef.current = onReady;
  onFatalRef.current = onFatal;
  const streamIdentity = webHlsStreamIdentity(streamUrl);

  useImperativeHandle(ref, () => ({
    nativeRef: videoRef,
  }));

  useLayoutEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const seekAt = pendingSeekRef.current;
    const stop = bindWebHlsStream(player, video, streamUrlRef.current, seekAt, {
      onReady: () => onReadyRef.current?.(),
      onFatal: () => onFatalRef.current?.(),
    });
    return () => {
      rememberPlaybackTime(video, pendingSeekRef);
      stop();
    };
  }, [player, streamIdentity, attachKey, pendingSeekRef]);

  return (
    <View style={[webHlsVideoStyles.host, style]} pointerEvents="box-none">
      {createElement('video', {
        key: 'dmovie-web-hls',
        ref: (node: HTMLVideoElement | null) => {
          videoRef.current = node;
        },
        playsInline: true,
        controls: false,
        preload: 'auto',
        crossOrigin: 'anonymous',
        style: domVideoStyle(contentFit),
      })}
    </View>
  );
});

export function webHlsPlayerSource(mediaKey: string): VideoSource {
  return { dmovieWebHls: true, mediaKey } as VideoSource;
}