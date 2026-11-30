import { Platform } from 'react-native';
import type { IosFullscreenVideo } from './VideoPlayer.type';

function enterFn(video: IosFullscreenVideo) {
  return video.webkitEnterFullscreen || video.webkitEnterFullScreen;
}

function exitFn(video: IosFullscreenVideo) {
  return video.webkitExitFullscreen || video.webkitExitFullScreen;
}

export function videoElementIn(node: unknown): IosFullscreenVideo | null {
  const root = node as { querySelector?: (selector: string) => IosFullscreenVideo | null } | null;
  return root?.querySelector?.('video') ?? null;
}

function iphoneBrowser() {
  return typeof navigator !== 'undefined' && /iPhone|iPod/.test(navigator.userAgent);
}

export function canNativeIosFullscreen(video: IosFullscreenVideo | null): video is IosFullscreenVideo {
  if (Platform.OS !== 'web' || !video || typeof enterFn(video) !== 'function') return false;
  if (video.webkitSupportsFullscreen === false) return false;
  if (iphoneBrowser()) return true;
  return typeof document !== 'undefined' && document.fullscreenEnabled === false;
}

export function isNativeIosFullscreen(video: IosFullscreenVideo | null) {
  return Boolean(video?.webkitDisplayingFullscreen);
}

export function enterNativeIosFullscreen(video: IosFullscreenVideo) {
  const enter = enterFn(video);
  if (!enter) return false;
  try {
    enter.call(video);
    return true;
  } catch {
    return false;
  }
}

export function exitNativeIosFullscreen(video: IosFullscreenVideo) {
  const exit = exitFn(video);
  if (!exit) return;
  try {
    exit.call(video);
  } catch {
    return;
  }
}
