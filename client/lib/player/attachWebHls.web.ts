import Hls from 'hls.js';
import type { AttachWebHlsHooks, HlsFragState } from './attachWebHls.type';
import {
  hlsResumeLoadPosition,
  unexpectedPlaybackReset,
  useNativeHlsPlayback,
} from './attachWebHls.logical';

const hlsByVideo = new WeakMap<HTMLVideoElement, Hls>();

export function seekWebHls(video: HTMLVideoElement, time: number) {
  const target = Math.max(0, time);
  const hls = hlsByVideo.get(video);
  if (hls) {
    hls.stopLoad();
    hls.startLoad(target > 0.05 ? target : -1);
  }
  try {
    video.currentTime = target;
  } catch {
    // Seek can race teardown.
  }
}

function safePlay(video: HTMLVideoElement) {
  const pending = video.play();
  if (pending && typeof pending.catch === 'function') {
    pending.catch(() => {});
  }
}

export async function attachWebHls(
  video: HTMLVideoElement,
  url: string,
  seekTo: number,
  hooks?: AttachWebHlsHooks,
): Promise<() => void> {
  let disposed = false;
  if (useNativeHlsPlayback(video)) {
    video.src = url;
    const onNativeReady = () => {
      if (disposed) return;
      if (seekTo > 1) video.currentTime = seekTo;
      hooks?.onReady?.();
    };
    const onPlaying = () => {
      if (disposed) return;
      onNativeReady();
    };
    video.addEventListener('loadedmetadata', onNativeReady, { once: true });
    video.addEventListener('playing', onPlaying, { once: true });
    safePlay(video);
    return () => {
      disposed = true;
      video.removeEventListener('loadedmetadata', onNativeReady);
      video.removeEventListener('playing', onPlaying);
      try {
        video.pause();
      } catch {
        // The element may already be torn down.
      }
    };
  }
  if (!Hls.isSupported()) return () => {};

  try {
    video.pause();
  } catch {
    // The element may already be torn down.
  }
  video.removeAttribute('src');
  if (video.src) {
    video.src = '';
  }

  const startPosition = seekTo > 1 ? seekTo : -1;
  const hls = new Hls({
    startPosition,
    maxBufferHole: 1,
    maxBufferLength: 30,
    maxMaxBufferLength: 60,
    nudgeMaxRetry: 2,
    fragLoadingTimeOut: 120000,
    manifestLoadingTimeOut: 30000,
    fragLoadingMaxRetry: 8,
    levelLoadingMaxRetry: 4,
    stretchShortVideoTrack: false,
    backBufferLength: 30,
  });
  hlsByVideo.set(video, hls);
  let fatal = false;
  let readySent = false;
  let lastKnownTime = seekTo > 1 ? seekTo : 0;
  let mediaRecoveries = 0;
  let restoring = false;
  let userSeeking = false;

  const restore = (time: number) => {
    if (disposed || restoring || time < 1) return;
    restoring = true;
    try {
      hls.stopLoad();
      hls.startLoad(time);
      video.currentTime = time;
    } catch {
      // Seek can race teardown.
    }
    window.setTimeout(() => {
      restoring = false;
    }, 1200);
  };

  const sendReady = () => {
    if (disposed || fatal || readySent) return;
    readySent = true;
    hooks?.onReady?.();
  };

  hls.attachMedia(video);
  hls.loadSource(url);

  const onClock = () => {
    const current = video.currentTime;
    if (!Number.isFinite(current)) return;
    if (userSeeking || video.seeking) {
      lastKnownTime = current;
      return;
    }
    if (unexpectedPlaybackReset(lastKnownTime, current, false)) {
      restore(lastKnownTime);
      return;
    }
    lastKnownTime = current;
  };
  const onSeeking = () => {
    userSeeking = true;
  };
  const onSeeked = () => {
    userSeeking = false;
    if (Number.isFinite(video.currentTime)) lastKnownTime = video.currentTime;
  };
  video.addEventListener('timeupdate', onClock);
  video.addEventListener('seeking', onSeeking);
  video.addEventListener('seeked', onSeeked);

  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    if (disposed || fatal) return;
    if (seekTo > 1 && Math.abs(video.currentTime - seekTo) > 0.5) {
      video.currentTime = seekTo;
    }
    sendReady();
    safePlay(video);
  });

  video.addEventListener(
    'playing',
    () => {
      sendReady();
    },
    { once: true },
  );

  hls.on(Hls.Events.ERROR, (_, data) => {
    if (disposed) return;
    if (!data.fatal) {
      if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
        safePlay(video);
      }
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      const resume = hlsResumeLoadPosition(video, hls as unknown as HlsFragState, lastKnownTime);
      hls.startLoad(resume);
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      if (mediaRecoveries < 2) {
        mediaRecoveries += 1;
        const resume = lastKnownTime;
        hls.recoverMediaError();
        if (resume > 1) restore(resume);
        return;
      }
    }
    if (fatal) return;
    fatal = true;
    hooks?.onFatal?.();
    try {
      video.pause();
    } catch {
      // The element may already be torn down.
    }
    hls.destroy();
  });

  return () => {
    disposed = true;
    fatal = true;
    hlsByVideo.delete(video);
    video.removeEventListener('timeupdate', onClock);
    video.removeEventListener('seeking', onSeeking);
    video.removeEventListener('seeked', onSeeked);
    try {
      video.pause();
    } catch {
      // The element may already be torn down.
    }
    hls.destroy();
  };
}