import { useEventListener } from 'expo';
import * as ScreenOrientation from 'expo-screen-orientation';
import {
  useVideoPlayer,
  VideoView,
  type AudioTrack,
  type SubtitleTrack,
} from 'expo-video';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { strings } from '../constants/strings';
import { colors, fonts, radii, spacing } from '../constants/theme';
import {
  audioTrackLabels,
  type RemoteAudioTrack,
} from '../lib/catalog/audioLabel';
import {
  encodeMediaUrl,
  isHtml5UnsupportedMediaUrl,
} from '../lib/catalog/videoSource';
import { webMediaHlsMetaUrl, webMediaHlsUrl } from '../lib/catalog/webProxy';
import { authorizedFetch } from '../lib/auth/http';
import { sameMediaStream, withoutMediaToken } from '../lib/auth/memory';
import { isAndroidTv } from '../lib/tv';
import {
  loadNativeHlsSubtitles,
  nativeHlsCueText,
  pickNativeHlsSubtitle,
} from '../lib/player/nativeHlsSubtitles';
import type { NativeHlsSubtitleTrack } from '../lib/player/nativeHlsSubtitles.type';
import { videoPlayerOverlayStyles } from './VideoPlayer.style';
import type { LiftedVideoViewProps, VideoPlayerProps } from './VideoPlayer.type';

const LiftedVideoView = VideoView as unknown as ForwardRefExoticComponent<
  LiftedVideoViewProps & RefAttributes<VideoView>
>;

function lockForOrientation(
  orientation: ScreenOrientation.Orientation,
): ScreenOrientation.OrientationLock {
  switch (orientation) {
    case ScreenOrientation.Orientation.PORTRAIT_DOWN:
      return ScreenOrientation.OrientationLock.PORTRAIT_DOWN;
    case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_LEFT;
    case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT;
    default:
      return ScreenOrientation.OrientationLock.PORTRAIT_UP;
  }
}
import { fetchCreditsAt } from '../lib/player/creditsCue';
import {
  pickPreferredSubtitle,
  subtitleLabel,
} from '../lib/player/subtitlePicker';
import {
  disposeWebVideoSubtitles,
  loadWebVideoSubtitles,
  readWebSubtitles,
  selectWebSubtitle,
} from '../lib/player/webSubtitleTracks';
import { seekWebHls } from '../lib/player/attachWebHls';
import {
  canNativeIosFullscreen,
  enterNativeIosFullscreen,
  exitNativeIosFullscreen,
  isNativeIosFullscreen,
  playbackSource,
  resumeSeekTime,
  retrySeekTime,
  videoElementIn,
} from './VideoPlayer.logical';
import { WebPlayerControls } from './WebPlayerControls';
import { WebHlsVideo, webHlsPlayerSource } from './WebHlsVideo';

const useCustomControls = Platform.OS === 'web' || Platform.OS === 'android';

function nativeAudioAsRemote(tracks: AudioTrack[]): RemoteAudioTrack[] {
  return tracks.map((track, index) => ({
    index,
    language: track.language,
    title: track.name || track.label,
    default: track.isDefault,
  }));
}

function trackKey(track: { id?: string; language?: string; label?: string; name?: string }) {
  return track.id || `${track.language || ''}:${track.label || track.name || ''}`;
}

function needsServerHls(uri: string) {
  if (!isHtml5UnsupportedMediaUrl(uri)) return false;
  return Platform.OS === 'web' || Platform.OS === 'android';
}

function playbackErrorLabel(message: string) {
  const raw = String(message || '').trim();
  if (!raw) return strings.playbackFailed;
  if (/playback exception|playbackexception|source error|ioexception/i.test(raw)) {
    return strings.playbackFailed;
  }
  return isCodecError(raw) ? strings.playbackCodecUnsupported : raw;
}

function isCodecError(message: string) {
  return /mediacodec|videorenderer|x-matroska|matroska|decoder|hevc|h\.?265|format is not supported|no supported sources|demuxer|-11828|cannot open|empty src|ffmpeg/i.test(
    message,
  );
}

export function VideoPlayer({
  uri,
  initialTime = 0,
  onFullscreenChange,
  onProgress,
  onNextEpisode,
  nextEpisodeEnabled = false,
  nextEpisodeLabel,
}: VideoPlayerProps) {
  const originalUrl = useMemo(() => encodeMediaUrl(uri), [uri]);
  const webHls = needsServerHls(uri);
  const [audioIndex, setAudioIndex] = useState(0);
  const [audioTracks, setAudioTracks] = useState<RemoteAudioTrack[]>([]);
  const [nativeAudioTracks, setNativeAudioTracks] = useState<AudioTrack[]>([]);
  const [playing, setPlaying] = useState(true);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [clock, setClock] = useState({ currentTime: 0, duration: 0 });
  const [subtitles, setSubtitles] = useState<{ id: string; label: string }[]>([]);
  const [subtitleId, setSubtitleId] = useState<string | null>(null);
  const [hlsAttachKey, setHlsAttachKey] = useState(0);
  const hlsStreamUrl = webHls
    ? webMediaHlsUrl(originalUrl, audioIndex)
    : originalUrl;
  const hlsStreamIdentity = withoutMediaToken(hlsStreamUrl);
  const expoPlayerSource = useMemo(() => {
    if (webHls && Platform.OS === 'web') {
      return webHlsPlayerSource(originalUrl);
    }
    return playbackSource(hlsStreamUrl, webHls);
  }, [originalUrl, webHls, audioIndex, hlsStreamIdentity]);
  const nativeHls = webHls && Platform.OS === 'android';
  const [overlayTracks, setOverlayTracks] = useState<NativeHlsSubtitleTrack[]>([]);
  const [overlayCue, setOverlayCue] = useState('');
  const labeledAudioTracks = useMemo(
    () =>
      webHls
        ? audioTracks
        : nativeAudioAsRemote(nativeAudioTracks),
    [webHls, audioTracks, nativeAudioTracks],
  );
  const audioLabels = useMemo(
    () => audioTrackLabels(labeledAudioTracks),
    [labeledAudioTracks],
  );
  const selectedRef = useRef(false);
  const didSeekRef = useRef(false);
  const startedRef = useRef(false);
  const pendingSeekRef = useRef(resumeSeekTime(initialTime));
  const seekSeedRef = useRef(`${uri}:${resumeSeekTime(initialTime)}`);
  if (seekSeedRef.current !== `${uri}:${resumeSeekTime(initialTime)}`) {
    seekSeedRef.current = `${uri}:${resumeSeekTime(initialTime)}`;
    pendingSeekRef.current = resumeSeekTime(initialTime);
    didSeekRef.current = false;
  }
  const boxRef = useRef<View>(null);
  const viewRef = useRef<VideoView>(null);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const orientationBeforeFullscreen = useRef<ScreenOrientation.OrientationLock | null>(
    null,
  );
  const [subtitleLift, setSubtitleLift] = useState(0);
  const [creditsAt, setCreditsAt] = useState<number | null>(null);

  const wantsCredits = Boolean(onNextEpisode);
  useEffect(() => {
    let cancelled = false;
    setCreditsAt(null);
    if (!wantsCredits) return;
    void fetchCreditsAt(originalUrl).then((at) => {
      if (!cancelled) setCreditsAt(at);
    });
    return () => {
      cancelled = true;
    };
  }, [originalUrl, wantsCredits]);

  const player = useVideoPlayer(expoPlayerSource, (instance) => {
    instance.loop = false;
    if (Platform.OS === 'android') {
      instance.bufferOptions = {
        preferredForwardBufferDuration: 30,
        minBufferForPlayback: 4,
        prioritizeTimeOverSizeThreshold: true,
      };
    }
    if (!(Platform.OS === 'web' && webHls)) {
      instance.play();
    }
  });
  const lastProgressRef = useRef({ currentTime: 0, duration: 0 });

  useEffect(() => {
    setFullscreen(false);
    onFullscreenChange?.(false);
    didSeekRef.current = false;
    lastProgressRef.current = { currentTime: 0, duration: 0 };
    startedRef.current = false;
    pendingSeekRef.current = resumeSeekTime(initialTime);
    setAudioIndex(0);
    setAudioTracks([]);
    setNativeAudioTracks([]);
    setSubtitles([]);
    setSubtitleId(null);
    setPlaying(true);
    setRate(1);
    setVolume(1);
    setMuted(false);
    setLoading(true);
    setError(null);
    setOverlayTracks([]);
    setOverlayCue('');
  }, [uri, onFullscreenChange, initialTime]);

  const hookedSourceRef = useRef(hlsStreamUrl);
  useEffect(() => {
    if (sameMediaStream(hookedSourceRef.current, hlsStreamUrl)) {
      hookedSourceRef.current = hlsStreamUrl;
      return;
    }
    hookedSourceRef.current = hlsStreamUrl;
    if (webHls && Platform.OS === 'web') {
      setError(null);
      return;
    }
    try {
      if (Platform.OS === 'android') {
        player.subtitleTrack = null;
      }
      player.replace(playbackSource(hlsStreamUrl, webHls));
      player.play();
    } catch {
      // Playback can still start from the source passed to useVideoPlayer.
    }
  }, [player, hlsStreamUrl, hlsStreamIdentity, webHls]);

  useEffect(() => {
    if (!webHls) return;
    let cancelled = false;
    void authorizedFetch(webMediaHlsMetaUrl(originalUrl))
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { audioTracks?: RemoteAudioTrack[] } | null) => {
        if (cancelled || !Array.isArray(body?.audioTracks)) return;
        setAudioTracks(body.audioTracks.filter((track) => Number.isFinite(track.index)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [originalUrl, webHls]);

  // Safari never reaches canplay on a raw MKV, so expo-video stays "loading".
  // Clear our overlay from the real <video> element as soon as HLS actually plays.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const markStarted = () => {
      startedRef.current = true;
      setLoading(false);
    };
    const bound = new Set<HTMLVideoElement>();
    const bind = (video: HTMLVideoElement) => {
      if (bound.has(video)) return;
      bound.add(video);
      video.addEventListener('loadedmetadata', markStarted);
      video.addEventListener('canplay', markStarted);
      video.addEventListener('playing', markStarted);
    };
    document.querySelectorAll('video').forEach((node) => bind(node));
    const observer = new MutationObserver(() => {
      document.querySelectorAll('video').forEach((node) => bind(node));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      bound.forEach((video) => {
        video.removeEventListener('loadedmetadata', markStarted);
        video.removeEventListener('canplay', markStarted);
        video.removeEventListener('playing', markStarted);
      });
    };
  }, [hlsStreamIdentity]);

  // setup() often runs before <video> mounts, so play() is a no-op; retry after mount.
  useEffect(() => {
    if (Platform.OS !== 'web' || webHls) return;
    const timer = setTimeout(() => {
      try {
        player.play();
      } catch {
        // Autoplay may still be blocked until the user hits native controls.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [player, webHls]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const controller = new AbortController();
    const mounted = player;
    // Subtitles always extract from the original MKV URL, not the remux pipe.
    void loadWebVideoSubtitles(mounted, originalUrl, controller.signal).catch(
      () => {
        // Keep playback going if SoftSub extract fails.
      },
    );
    return () => {
      controller.abort();
      disposeWebVideoSubtitles(mounted);
    };
  }, [originalUrl, player]);

  useEffect(() => {
    if (!nativeHls) {
      setOverlayTracks([]);
      setOverlayCue('');
      return;
    }
    let cancelled = false;
    void loadNativeHlsSubtitles(originalUrl).then((tracks) => {
      if (cancelled) return;
      setOverlayTracks(tracks);
      const preferred = pickNativeHlsSubtitle(tracks);
      setSubtitles(tracks.map((track) => ({ id: track.id, label: track.label })));
      if (preferred) {
        selectedRef.current = true;
        setSubtitleId(preferred.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [nativeHls, originalUrl]);

  useEffect(() => {
    if (!nativeHls) return;
    const timer = setInterval(() => {
      try {
        setOverlayCue(nativeHlsCueText(overlayTracks, subtitleId, player.currentTime || 0));
      } catch {
        setOverlayCue('');
      }
    }, 250);
    return () => clearInterval(timer);
  }, [nativeHls, overlayTracks, subtitleId, player]);

  useEffect(() => {
    let alive = true;
    const timer = setInterval(() => {
      if (!alive) return;
      try {
        const currentTime = player.currentTime;
        const duration = player.duration;
        if (!Number.isFinite(currentTime)) return;
        lastProgressRef.current = {
          currentTime,
          duration: Number.isFinite(duration) ? duration : 0,
        };
        onProgressRef.current?.(lastProgressRef.current);
      } catch {
        // Player may already be released while leaving the screen.
      }
    }, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
      const last = lastProgressRef.current;
      if (last.currentTime > 0) {
        onProgressRef.current?.(last);
      }
    };
  }, [player]);

  useEffect(() => {
    if (!useCustomControls) return;
    try {
      player.playbackRate = rate;
      player.volume = muted ? 0 : volume;
      player.muted = muted || volume === 0;
    } catch {
      // The element may not be mounted yet.
    }
  }, [player, rate, volume, muted, hlsStreamIdentity]);

  useEffect(() => {
    if (!useCustomControls) return;
    try {
      // TV remotes don't need sub-second seek-bar ticks; slower updates cut JS work.
      player.timeUpdateEventInterval = isAndroidTv() ? 1 : 0.5;
    } catch {
      // Older builds may ignore the interval.
    }
  }, [player]);

  // Web VTT tracks are not exposed through the same events; poll lightly.
  useEffect(() => {
    if (!useCustomControls || Platform.OS !== 'web') return;
    const timer = setInterval(() => {
      try {
        const node = boxRef.current as unknown as {
          querySelector?: (selector: string) => HTMLVideoElement | null;
        };
        const video = node?.querySelector?.('video');
        if (!video) return;
        const snapshot = readWebSubtitles(video);
        setSubtitles((prev) =>
          prev.length === snapshot.options.length &&
          prev.every(
            (track, index) =>
              track.id === snapshot.options[index]?.id &&
              track.label === snapshot.options[index]?.label,
          )
            ? prev
            : snapshot.options,
        );
        setSubtitleId((prev) =>
          prev === snapshot.activeId ? prev : snapshot.activeId,
        );
      } catch {
        // Player may already be released.
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [player, hlsStreamIdentity]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const sync = () => {
      const mine = boxRef.current as unknown as HTMLElement | null;
      const active = document.fullscreenElement;
      const on = Boolean(mine && active && (active === mine || mine.contains(active)));
      setFullscreen(on);
      onFullscreenChange?.(on);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync as EventListener);
    };
  }, [onFullscreenChange]);

  useEffect(() => {
    if (!fullscreen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isAndroidTv()) {
        setFullscreen(false);
        onFullscreenChange?.(false);
        return true;
      }
      void viewRef.current?.exitFullscreen();
      return true;
    });
    return () => sub.remove();
  }, [fullscreen, onFullscreenChange]);

  const selectPreferredSubtitle = (tracks?: SubtitleTrack[]) => {
    if (selectedRef.current) return;
    const list =
      tracks && tracks.length > 0 ? tracks : player.availableSubtitleTracks;
    const track = pickPreferredSubtitle(list);
    if (!track) return;
    player.subtitleTrack = track;
    selectedRef.current = true;
  };

  const onWebHlsReady = useCallback(() => {
    startedRef.current = true;
    setLoading(false);
    setError(null);
    const target = resumeSeekTime(initialTime);
    if (!didSeekRef.current && target > 1) {
      const video = videoElementIn(boxRef.current);
      const current =
        video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (video && Math.abs(current - target) > 1.5) {
        seekWebHls(video, target);
      }
      didSeekRef.current = true;
    }
    pendingSeekRef.current = 0;
  }, [initialTime]);

  const onWebHlsFatal = useCallback(() => {
    setLoading(false);
    setError(strings.playbackWebRemuxFailed);
  }, []);

  const syncSubtitleOptions = (tracks: SubtitleTrack[] | undefined) => {
    if (Platform.OS === 'web') return;
    const next = (tracks || []).map((track) => ({
      id: trackKey(track),
      label: subtitleLabel(track) || strings.playerSubtitlesOn,
    }));
    setSubtitles((prev) =>
      prev.length === next.length &&
      prev.every(
        (track, index) =>
          track.id === next[index]?.id && track.label === next[index]?.label,
      )
        ? prev
        : next,
    );
  };

  useEventListener(
    player,
    'sourceLoad',
    ({
      availableSubtitleTracks,
      availableAudioTracks,
    }: {
      availableSubtitleTracks: SubtitleTrack[];
      availableAudioTracks: AudioTrack[];
    }) => {
      selectedRef.current = false;
      if (!nativeHls) selectPreferredSubtitle(availableSubtitleTracks);
      if (Platform.OS !== 'web') {
        setNativeAudioTracks(availableAudioTracks || []);
        if (!nativeHls) syncSubtitleOptions(availableSubtitleTracks);
      }
    },
  );

  useEventListener(
    player,
    'availableSubtitleTracksChange',
    ({
      availableSubtitleTracks,
    }: {
      availableSubtitleTracks: SubtitleTrack[];
    }) => {
      if (nativeHls) return;
      selectPreferredSubtitle(availableSubtitleTracks);
      syncSubtitleOptions(availableSubtitleTracks);
    },
  );

  useEventListener(
    player,
    'availableAudioTracksChange',
    ({ availableAudioTracks }: { availableAudioTracks: AudioTrack[] }) => {
      if (Platform.OS === 'web') return;
      setNativeAudioTracks(availableAudioTracks || []);
    },
  );

  useEventListener(
    player,
    'subtitleTrackChange',
    ({ subtitleTrack }: { subtitleTrack: SubtitleTrack | null }) => {
      if (Platform.OS === 'web') return;
      const next = subtitleTrack ? trackKey(subtitleTrack) : null;
      setSubtitleId((prev) => (prev === next ? prev : next));
    },
  );

  useEventListener(
    player,
    'timeUpdate',
    ({ currentTime }: { currentTime: number }) => {
      if (!useCustomControls) return;
      const duration = Number.isFinite(player.duration) ? player.duration : 0;
      const time = Number.isFinite(currentTime) ? currentTime : 0;
      setClock((prev) => {
        if (
          Math.abs(prev.currentTime - time) < 0.2 &&
          Math.abs(prev.duration - duration) < 0.2
        ) {
          return prev;
        }
        return { currentTime: time, duration };
      });
    },
  );

  useEventListener(player, 'statusChange', ({ status, error: playerError }) => {
    if (status === 'loading') {
      if (startedRef.current) return;
      setLoading(true);
      setError(null);
      selectedRef.current = false;
      return;
    }
    if (status === 'readyToPlay') {
      setLoading(false);
      setError(null);
      const webHlsActive = webHls && Platform.OS === 'web';
      if (!webHlsActive && pendingSeekRef.current > 1) {
        try {
          player.currentTime = pendingSeekRef.current;
        } catch {
          // The browser HLS helper seeks on its own metadata event.
        }
        pendingSeekRef.current = 0;
      }
      selectPreferredSubtitle();
      if (!webHlsActive && !didSeekRef.current && initialTime > 1) {
        try {
          player.currentTime = initialTime;
        } catch {
          // Ignore seek failures; playback can still start from the beginning.
        }
        didSeekRef.current = true;
      }
      return;
    }
    if (status === 'error') {
      if (Platform.OS === 'web' && webHls) {
        return;
      }
      setLoading(false);
      const message = playerError?.message || strings.playbackFailed;
      setError(playbackErrorLabel(message));
    }
  });

  const openExternal = () => {
    void Linking.openURL(originalUrl);
  };

  useEventListener(player, 'playingChange', ({ isPlaying }: { isPlaying: boolean }) => {
    setPlaying(isPlaying);
  });

  const togglePlay = () => {
    try {
      if (player.playing) player.pause();
      else player.play();
    } catch {
      // Ignore play calls before the media element exists.
    }
  };

  const changeVolume = (value: number) => {
    const next = Math.min(1, Math.max(0, value));
    setVolume(next);
    setMuted(next === 0);
    try {
      player.volume = next;
      player.muted = next === 0;
    } catch {
      // Ignore until the element is mounted.
    }
  };

  const changeRate = (next: number) => {
    setRate(next);
    try {
      player.playbackRate = next;
    } catch {
      // Ignore until the element is mounted.
    }
  };

  const changeSubtitle = (id: string | null) => {
    selectedRef.current = true;
    if (Platform.OS === 'web') {
      const node = boxRef.current as unknown as {
        querySelector?: (selector: string) => HTMLVideoElement | null;
      };
      const video = node?.querySelector?.('video');
      if (video) selectWebSubtitle(video, id);
      setSubtitleId(id);
      return;
    }
    if (nativeHls) {
      setSubtitleId(id);
      return;
    }
    try {
      if (id == null) {
        player.subtitleTrack = null;
        setSubtitleId(null);
        return;
      }
      const track = (player.availableSubtitleTracks || []).find(
        (item) => trackKey(item) === id,
      );
      if (!track) return;
      player.subtitleTrack = track;
      setSubtitleId(id);
    } catch {
      // Ignore until tracks are ready.
    }
  };

  const rememberOrientation = async () => {
    if (Platform.OS !== 'android' || isAndroidTv()) return;
    try {
      const current = await ScreenOrientation.getOrientationAsync();
      orientationBeforeFullscreen.current = lockForOrientation(current);
    } catch {
      orientationBeforeFullscreen.current =
        ScreenOrientation.OrientationLock.PORTRAIT_UP;
    }
  };

  const restoreOrientation = () => {
    if (Platform.OS !== 'android' || isAndroidTv()) return;
    const lock =
      orientationBeforeFullscreen.current ??
      ScreenOrientation.OrientationLock.PORTRAIT_UP;
    orientationBeforeFullscreen.current = null;
    void ScreenOrientation.lockAsync(lock);
  };

  useEffect(() => {
    return () => {
      const lock = orientationBeforeFullscreen.current;
      if (!lock || Platform.OS !== 'android' || isAndroidTv()) return;
      void ScreenOrientation.lockAsync(lock);
    };
  }, []);

  const toggleFullscreen = () => {
    if (isAndroidTv()) {
      const next = !fullscreen;
      setFullscreen(next);
      onFullscreenChange?.(next);
      return;
    }
    if (Platform.OS !== 'web') {
      if (fullscreen) {
        void viewRef.current?.exitFullscreen();
        return;
      }
      void rememberOrientation().finally(() => {
        void viewRef.current?.enterFullscreen();
      });
      return;
    }
    const mine = boxRef.current as unknown as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const video = videoElementIn(mine);
    if (canNativeIosFullscreen(video)) {
      if (isNativeIosFullscreen(video)) {
        exitNativeIosFullscreen(video);
        return;
      }
      if (enterNativeIosFullscreen(video)) return;
    }
    const active =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element | null })
        .webkitFullscreenElement;
    if (active) {
      void document.exitFullscreen?.();
      return;
    }
    if (fullscreen) {
      setFullscreen(false);
      onFullscreenChange?.(false);
      return;
    }
    const request = mine?.requestFullscreen?.bind(mine) || mine?.webkitRequestFullscreen?.bind(mine);
    if (!request) {
      setFullscreen(true);
      onFullscreenChange?.(true);
      return;
    }
    void Promise.resolve(request()).catch(() => {
      setFullscreen(true);
      onFullscreenChange?.(true);
    });
  };

  const selectAudio = (position: number) => {
    if (webHls) {
      const track = audioTracks[position];
      if (!track || track.index === audioIndex) return;
      try {
        pendingSeekRef.current = player.currentTime || 0;
      } catch {
        pendingSeekRef.current = 0;
      }
      startedRef.current = false;
      setError(null);
      setLoading(true);
      setAudioIndex(track.index);
      return;
    }
    const track = nativeAudioTracks[position];
    if (!track) return;
    try {
      const kept = player.subtitleTrack;
      player.subtitleTrack = null;
      player.audioTrack = track;
      setAudioIndex(position);
      if (kept) {
        requestAnimationFrame(() => {
          try {
            player.subtitleTrack = kept;
          } catch {
            // The player may have moved on to another title.
          }
        });
      }
    } catch {
      // Ignore until tracks are ready.
    }
  };

  return (
    <View
      ref={boxRef}
      style={fullscreen ? styles.wrapperFullscreen : styles.wrapper}
    >
      {fullscreen ? (
        <StatusBar
          hidden
          animated
          translucent={Platform.OS === 'android'}
          backgroundColor="#000000"
          barStyle="light-content"
        />
      ) : null}
      {webHls && Platform.OS === 'web' ? (
        <WebHlsVideo
          player={player}
          streamUrl={hlsStreamUrl}
          attachKey={hlsAttachKey}
          pendingSeekRef={pendingSeekRef}
          onReady={onWebHlsReady}
          onFatal={onWebHlsFatal}
          style={styles.video}
          contentFit="contain"
        />
      ) : (
        <LiftedVideoView
          ref={viewRef}
          style={styles.video}
          player={player}
          nativeControls={!useCustomControls}
          playsInline
          fullscreenOptions={{ enable: !isAndroidTv(), orientation: 'landscape' }}
          allowsPictureInPicture={false}
          contentFit="contain"
          surfaceType="textureView"
          useExoShutter
          subtitleLift={subtitleLift}
          onFullscreenEnter={() => {
            setFullscreen(true);
            onFullscreenChange?.(true);
          }}
          onFullscreenExit={() => {
            setFullscreen(false);
            onFullscreenChange?.(false);
            restoreOrientation();
          }}
        />
      )}
      {nativeHls && overlayCue && !error ? (
        <View
          pointerEvents="none"
          style={[
            videoPlayerOverlayStyles.subtitleWrap,
            { bottom: subtitleLift > 0 ? subtitleLift : fullscreen ? 88 : 56 },
          ]}
        >
          <Text style={videoPlayerOverlayStyles.subtitleText}>{overlayCue}</Text>
        </View>
      ) : null}
      {loading && !error ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.overlayText}>
            {webHls
              ? Platform.OS === 'web'
                ? strings.playbackWebRemuxing
                : strings.playbackLoading
              : strings.playbackLoading}
          </Text>
        </View>
      ) : null}
      {useCustomControls && !error ? (
        <WebPlayerControls
          playing={playing}
          onTogglePlay={togglePlay}
          volume={volume}
          muted={muted}
          onVolume={changeVolume}
          audioLabels={audioLabels}
          audioIndex={
            webHls
              ? Math.max(
                  0,
                  audioTracks.findIndex((track) => track.index === audioIndex),
                )
              : audioIndex
          }
          onSelectAudio={selectAudio}
          subtitles={subtitles}
          subtitleId={subtitleId}
          onSelectSubtitle={changeSubtitle}
          rate={rate}
          onRate={changeRate}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
          currentTime={clock.currentTime}
          duration={clock.duration}
          onSubtitleInset={
            isAndroidTv()
              ? (px) =>
                  setSubtitleLift((prev) => (prev === px ? prev : px))
              : undefined
          }
          onSeek={(time) => {
            try {
              if (webHls && Platform.OS === 'web') {
                const video = videoElementIn(boxRef.current);
                if (video) seekWebHls(video, time);
                else player.currentTime = time;
              } else {
                player.currentTime = time;
              }
              setClock((prev) => ({ ...prev, currentTime: time }));
            } catch {
              // Seek can fail before metadata arrives.
            }
          }}
          onNextEpisode={onNextEpisode}
          nextEpisodeEnabled={nextEpisodeEnabled}
          nextEpisodeLabel={nextEpisodeLabel}
          creditsAt={creditsAt}
          onSeekBy={(delta) => {
            const capDuration =
              Number.isFinite(clock.duration) && clock.duration > 0
                ? clock.duration
                : Number.POSITIVE_INFINITY;
            const next = Math.min(
              capDuration,
              Math.max(0, (clock.currentTime || 0) + delta),
            );
            try {
              if (webHls && Platform.OS === 'web') {
                const video = videoElementIn(boxRef.current);
                if (video) seekWebHls(video, next);
                else player.currentTime = next;
              } else {
                player.seekBy(delta);
              }
              setClock((prev) => ({ ...prev, currentTime: next }));
            } catch {
              try {
                if (webHls && Platform.OS === 'web') {
                  const video = videoElementIn(boxRef.current);
                  if (video) seekWebHls(video, next);
                } else {
                  player.currentTime = next;
                }
                setClock((prev) => ({ ...prev, currentTime: next }));
              } catch {
                // Seek can fail before metadata arrives.
              }
            }
          }}
        />
      ) : null}
      {error ? (
        <View style={styles.overlay}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={() => {
              setError(null);
              setLoading(true);
              const resumeAt = retrySeekTime(
                initialTime,
                lastProgressRef.current.currentTime,
              );
              pendingSeekRef.current = resumeAt;
              didSeekRef.current = resumeAt <= 1;
              startedRef.current = false;
              if (webHls && Platform.OS === 'web') {
                setHlsAttachKey((value) => value + 1);
                return;
              }
              try {
                player.replace(playbackSource(hlsStreamUrl, webHls));
                player.play();
              } catch {
                setLoading(false);
                setError(strings.playbackFailed);
              }
            }}
            style={({ pressed }) => [
              styles.retryBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={strings.retryFetch}
          >
            <Text style={styles.retryBtnText}>{strings.retryFetch}</Text>
          </Pressable>
          {Platform.OS === 'web' ? (
            <Pressable
              onPress={openExternal}
              style={({ pressed }) => [
                styles.retryBtn,
                styles.retryBtnSecondary,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={strings.openExternalFile}
            >
              <Text style={styles.retryBtnText}>{strings.openExternalFile}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: colors.backgroundSoft,
    borderRadius: radii.card,
    // On TV, clipping the TextureView detaches its surface and the picture freezes.
    overflow: isAndroidTv() ? 'visible' : 'hidden',
  },
  wrapperFullscreen: {
    width: '100%',
    flex: 1,
    height: '100%',
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: spacing.md,
    backgroundColor: 'rgba(7, 8, 12, 0.82)',
  },
  overlayText: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  errorText: {
    color: colors.text,
    fontSize: 13,
    fontFamily: fonts.medium,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.button,
  },
  retryBtnSecondary: {
    backgroundColor: colors.backgroundSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  retryBtnText: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.75,
  },
});

export default VideoPlayer;
