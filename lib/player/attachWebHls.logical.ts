type HlsFragState = {
  streamController?: { fragCurrent?: { start?: number } };
};

export function unexpectedPlaybackReset(
  previous: number,
  current: number,
  seeking: boolean,
): boolean {
  return !seeking && previous > 8 && Number.isFinite(current) && current < 1;
}

export function hlsResumeLoadPosition(
  video: HTMLVideoElement,
  hls: HlsFragState,
  lastKnownTime: number,
): number {
  const fragStart = hls.streamController?.fragCurrent?.start;
  if (Number.isFinite(fragStart) && (fragStart as number) > 0.05) {
    return fragStart as number;
  }
  if (lastKnownTime > 0.05) return lastKnownTime;
  const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  if (current > 0.05) return current;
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