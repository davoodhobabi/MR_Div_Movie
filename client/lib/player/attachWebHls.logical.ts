import type { BufferedRange, HlsFragState } from './attachWebHls.type';

export function unexpectedPlaybackReset(
  previous: number,
  current: number,
  seeking: boolean,
): boolean {
  return !seeking && previous > 8 && Number.isFinite(current) && current < 1;
}

export function unexpectedPlaybackJump(
  previous: number,
  current: number,
  seeking: boolean,
  elapsedSeconds = 0,
): boolean {
  const allowed = Math.max(2.5, (Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0) + 1.25);
  return (
    !seeking &&
    Number.isFinite(previous) &&
    Number.isFinite(current) &&
    previous > 1 &&
    current - previous > allowed
  );
}

export function playheadIsBuffered(ranges: BufferedRange[], time: number): boolean {
  if (!Number.isFinite(time)) return false;
  return ranges.some((range) => time >= range.start - 0.35 && time <= range.end + 0.15);
}

export function playbackNeedsReload(
  ranges: BufferedRange[],
  current: number,
  lastKnownTime: number,
  seeking: boolean,
): boolean {
  if (seeking || lastKnownTime < 1) return false;
  return !playheadIsBuffered(ranges, current);
}

export function playbackResumeLoadPosition(
  current: number,
  lastKnownTime: number,
): number {
  if (Number.isFinite(current) && current > 0.05) return current;
  if (Number.isFinite(lastKnownTime) && lastKnownTime > 0.05) return lastKnownTime;
  return -1;
}

export function hlsResumeLoadPosition(
  video: HTMLVideoElement,
  hls: HlsFragState,
  lastKnownTime: number,
): number {
  if (lastKnownTime > 0.05) return lastKnownTime;
  const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  if (current > 0.05) return current;
  const fragStart = hls.streamController?.fragCurrent?.start;
  if (Number.isFinite(fragStart) && (fragStart as number) > 0.05) {
    return fragStart as number;
  }
  return -1;
}

export function useNativeHlsPlayback(video: HTMLVideoElement): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/\b(CriOS|FxiOS|EdgA|EdgiOS)\b/.test(ua)) return false;
  const isChromium =
    /\b(Chrome|Chromium|Edg)\//.test(ua) && !/\b(OPR|Opera)\b/.test(ua);
  if (isChromium) return false;
  const level = video.canPlayType('application/vnd.apple.mpegurl');
  return level === 'probably' || level === 'maybe';
}