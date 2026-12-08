import type { VideoPlayer as ExpoVideoPlayer, SubtitleTrack } from 'expo-video';
import { Platform } from 'react-native';
import { authorizedFetch } from '../auth/http';
import { webCatalogApiUrl } from '../catalog/webProxy';
import { pickPreferredSubtitle } from './subtitlePicker';
import {
  extractMkvTextSubtitles,
  setMkvRequestUrlRewriter,
  type ExtractedSubtitleTrack,
} from './mkvSubtitles';

if (Platform.OS === 'web') {
  setMkvRequestUrlRewriter((url) => webCatalogApiUrl('/api/media-range', url));
}

const trackCache = new Map<string, Promise<ExtractedSubtitleTrack[]>>();

const TRACK_ATTR = 'data-dmovie-sub';
const STYLE_ID = 'dmovie-web-cues';
const SIDECAR_EXT = ['.vtt', '.srt', '.ass'];

type WebPlayer = {
  _mountedVideos?: Set<HTMLVideoElement>;
};

function videoFromPlayer(player: ExpoVideoPlayer): HTMLVideoElement | null {
  const videos = (player as unknown as WebPlayer)._mountedVideos;
  if (!videos || videos.size === 0) return null;
  return [...videos][0] ?? null;
}

function waitForVideo(
  player: ExpoVideoPlayer,
  signal?: AbortSignal,
): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const video = videoFromPlayer(player);
      if (video) {
        resolve(video);
        return;
      }
      if (Date.now() - start > 15_000) {
        reject(new Error('video element missing'));
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

function ensureCueStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
video::cue {
  visibility: hidden !important;
  opacity: 0 !important;
  color: transparent !important;
  background: transparent !important;
}
[data-dmovie-sub-overlay] {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 3;
  display: flex;
  justify-content: center;
  pointer-events: none;
  padding: 0 8%;
  box-sizing: border-box;
}
[data-dmovie-sub-overlay] span {
  color: #f5f7fb;
  background-color: rgba(0, 0, 0, 0.58);
  font-family: Tahoma, "Vazirmatn", "Segoe UI", sans-serif;
  font-size: 1.05em;
  line-height: 1.35;
  white-space: pre-line;
  text-align: center;
}
`;
  document.head.appendChild(style);
}

function srtToVtt(srt: string) {
  const normalized = srt.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (/^WEBVTT/i.test(normalized)) return normalized;
  const blocks = normalized.split(/\n\n+/);
  const lines = ['WEBVTT', ''];
  for (const block of blocks) {
    const rows = block.split('\n').filter(Boolean);
    if (!rows.length) continue;
    const timeIndex = rows.findIndex((row) => row.includes('-->'));
    if (timeIndex < 0) continue;
    const stamp = rows[timeIndex]
      .replace(/,/g, '.')
      .replace(/(\.\d{3})\d+/g, '$1');
    const text = rows
      .slice(timeIndex + 1)
      .join('\n')
      .replace(/<\/?[^>]+>/g, '')
      .trim();
    if (!text) continue;
    lines.push(stamp);
    lines.push(text);
    lines.push('');
  }
  return lines.join('\n');
}

function assToVtt(ass: string) {
  const lines = ['WEBVTT', ''];
  for (const raw of ass.replace(/\r\n/g, '\n').split('\n')) {
    if (!/^dialogue:/i.test(raw)) continue;
    const payload = raw.slice(raw.indexOf(':') + 1);
    const parts = payload.split(',');
    if (parts.length < 10) continue;
    const start = assTime(parts[1] ?? '');
    const end = assTime(parts[2] ?? '');
    const text = parts
      .slice(9)
      .join(',')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[nNh]/gi, '\n')
      .trim();
    if (!text || start == null || end == null) continue;
    lines.push(`${start} --> ${end}`);
    lines.push(text);
    lines.push('');
  }
  return lines.join('\n');
}

function assTime(value: string) {
  const match = value.trim().match(/(\d+):(\d{2}):(\d{2})[.:](\d{1,3})/);
  if (!match) return null;
  const h = match[1]?.padStart(2, '0');
  const m = match[2];
  const s = match[3];
  const f = (match[4] ?? '0').padEnd(3, '0').slice(0, 3);
  return `${h}:${m}:${s}.${f}`;
}

async function fetchText(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { method: 'GET', signal });
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  return response.text();
}

function pathnameOf(url: string) {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
}

function fileNameOf(url: string) {
  const path = pathnameOf(url);
  return path.split('/').filter(Boolean).pop() || path;
}

function isCatalogHost(url: string) {
  try {
    return /^dls\d*\.(?:aparatchi-dlcenter|irankala-dlhost-th|fardadkhodro-host)\.top$/i.test(
      new URL(url).hostname,
    );
  } catch {
    return false;
  }
}

function findRedirectedResource(original: string) {
  if (typeof performance === 'undefined') return null;
  const originalPath = pathnameOf(original);
  const originalName = fileNameOf(original);
  for (const entry of performance.getEntriesByType('resource')) {
    if (entry.name === original || isCatalogHost(entry.name)) continue;
    const path = pathnameOf(entry.name);
    if (path.endsWith(originalPath) || originalPath.endsWith(path)) {
      return entry.name;
    }
    if (
      originalName &&
      fileNameOf(entry.name) === originalName &&
      /\.(mkv|mp4|m4v|avi|webm)(?:$|\?)/i.test(entry.name)
    ) {
      return entry.name;
    }
  }
  return null;
}

function waitForFetchableUrl(original: string, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const existing = findRedirectedResource(original);
    if (existing) {
      resolve(existing);
      return;
    }
    const started = Date.now();
    const finish = (url: string) => {
      cleanup();
      resolve(url);
    };
    const onAbort = () => {
      cleanup();
      reject(new Error('Aborted'));
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer =
      typeof PerformanceObserver === 'function'
        ? new PerformanceObserver(() => {
            const hit = findRedirectedResource(original);
            if (hit) finish(hit);
          })
        : null;
    const poll = () => {
      if (signal?.aborted) {
        onAbort();
        return;
      }
      const hit = findRedirectedResource(original);
      if (hit) {
        finish(hit);
        return;
      }
      if (Date.now() - started > 20_000) {
        cleanup();
        reject(new Error('NO_FETCHABLE_URL'));
        return;
      }
      timer = setTimeout(poll, 150);
    };
    const cleanup = () => {
      observer?.disconnect();
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort);
    try {
      observer?.observe({ type: 'resource', buffered: true });
    } catch {
      observer?.observe({ entryTypes: ['resource'] });
    }
    poll();
  });
}

async function resolveViaProxy(original: string, signal?: AbortSignal) {
  const response = await authorizedFetch(webCatalogApiUrl('/api/media-resolve', original), {
    method: 'GET',
    signal,
  });
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const data = (await response.json()) as { url?: string };
  if (
    typeof data?.url === 'string' &&
    data.url.startsWith('https://') &&
    !isCatalogHost(data.url)
  ) {
    return data.url;
  }
  throw new Error('BAD_RESOLVE');
}

async function resolveFetchableMediaUrl(original: string, signal?: AbortSignal) {
  const already = findRedirectedResource(original);
  if (already) return already;

  const fromTiming = waitForFetchableUrl(original, signal);
  const fromProxy = resolveViaProxy(original, signal).catch(() => null);

  const raced = await Promise.race([
    fromTiming,
    fromProxy.then((url) => {
      if (url) return url;
      return fromTiming;
    }),
  ]);
  if (raced && !isCatalogHost(raced)) return raced;

  try {
    const probe = await fetch(original, {
      method: 'GET',
      headers: { Range: 'bytes=0-15' },
      signal,
    });
    if ((probe.ok || probe.status === 206) && !isCatalogHost(original)) {
      return original;
    }
  } catch {
    // Catalog hosts redirect without CORS; the storage URL is CORS-enabled.
  }
  return fromTiming;
}

function sidecarUrls(videoUrl: string) {
  try {
    const url = new URL(videoUrl);
    const match = url.pathname.match(/\.(mkv|mp4|m4v|avi|webm)$/i);
    if (!match) return [];
    return SIDECAR_EXT.map((ext) => {
      const next = new URL(url.toString());
      next.pathname = url.pathname.replace(/\.(mkv|mp4|m4v|avi|webm)$/i, ext);
      return next.toString();
    });
  } catch {
    return [];
  }
}

function guessSidecarMeta(url: string): ExtractedSubtitleTrack | null {
  const lower = url.toLowerCase();
  const isVtt = lower.endsWith('.vtt');
  const isAss = lower.endsWith('.ass') || lower.endsWith('.ssa');
  return {
    id: 'sidecar',
    language: 'fa',
    label: 'فارسی',
    name: 'فارسی',
    vtt: isVtt ? 'vtt' : isAss ? 'ass' : 'srt',
  };
}

async function loadSidecarTracks(
  videoUrl: string,
  signal?: AbortSignal,
): Promise<ExtractedSubtitleTrack[]> {
  for (const url of sidecarUrls(videoUrl)) {
    try {
      const body = await fetchText(url, signal);
      if (!body || body.length < 16) continue;
      if (/<html/i.test(body.slice(0, 80))) continue;
      const kind = guessSidecarMeta(url);
      if (!kind) continue;
      const vtt =
        kind.vtt === 'vtt'
          ? srtToVtt(body)
          : kind.vtt === 'ass'
            ? assToVtt(body)
            : srtToVtt(body);
      if (!vtt.includes('-->')) continue;
      return [{ ...kind, vtt }];
    } catch {
      // Try the next extension.
    }
  }
  return [];
}

function revokeBlobSrc(el: HTMLTrackElement) {
  const src = el.getAttribute('src');
  if (src && src.startsWith('blob:')) URL.revokeObjectURL(src);
}

const OVERLAY_ATTR = 'data-dmovie-sub-overlay';
const subtitleClocks = new WeakMap<HTMLVideoElement, () => void>();
const subtitlePainters = new WeakMap<HTMLVideoElement, () => void>();
const subtitleLifts = new WeakMap<HTMLVideoElement, number | null>();
const subtitleOverlays = new WeakMap<HTMLVideoElement, HTMLDivElement>();

function activeTrackElement(video: HTMLVideoElement) {
  const activeId = chosenSubtitleId(video, null);
  if (!activeId) return null;
  const nodes = video.querySelectorAll(`track[${TRACK_ATTR}]`);
  for (let index = 0; index < nodes.length; index += 1) {
    const el = nodes[index] as HTMLTrackElement;
    if (el.getAttribute(TRACK_ATTR) === activeId) return el;
  }
  return null;
}

function cueTextAt(video: HTMLVideoElement, time: number) {
  const cues = activeTrackElement(video)?.track?.cues;
  if (!cues || !Number.isFinite(time)) return '';
  const lines: string[] = [];
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index] as VTTCue | undefined;
    if (!cue || time < cue.startTime || time >= cue.endTime) continue;
    const text = cue.text?.trim();
    if (text) lines.push(text);
  }
  return lines.join('\n');
}

function ensureOverlay(video: HTMLVideoElement) {
  const parent = video.parentElement;
  if (!parent) return null;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  let overlay = subtitleOverlays.get(video) ?? null;
  if (overlay && overlay.parentElement !== parent) {
    overlay.remove();
    overlay = null;
  }
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.setAttribute(OVERLAY_ATTR, '1');
    overlay.appendChild(document.createElement('span'));
    subtitleOverlays.set(video, overlay);
  }
  if (overlay.parentElement !== parent || parent.lastElementChild !== overlay) {
    parent.appendChild(overlay);
  }
  const lift = subtitleLifts.get(video);
  overlay.style.bottom = lift == null ? '28px' : `${lift}px`;
  const fontSize = getComputedStyle(video).fontSize;
  if (fontSize) overlay.style.fontSize = fontSize;
  return overlay;
}

function paintSubtitle(video: HTMLVideoElement, time: number, visible: boolean) {
  const overlay = ensureOverlay(video);
  if (!overlay) return;
  const span = overlay.querySelector('span');
  const text = visible ? cueTextAt(video, time) : '';
  if (!text) {
    overlay.style.display = 'none';
    if (span) span.textContent = '';
    return;
  }
  overlay.style.display = 'flex';
  if (span && span.textContent !== text) span.textContent = text;
}

function bindSubtitleClock(video: HTMLVideoElement) {
  subtitleClocks.get(video)?.();
  let presented = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  let frameId = 0;
  let stopped = false;

  const acceptPresented = (mediaTime: number) => {
    const current = video.currentTime;
    if (!Number.isFinite(mediaTime) || !Number.isFinite(current)) return;
    if (mediaTime < 8 && current > mediaTime + 8) return;
    presented = mediaTime;
  };

  const paint = () => {
    if (stopped) return;
    const visible =
      !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    paintSubtitle(video, presented, visible);
  };

  const onSeeking = () => {
    presented = Number.isFinite(video.currentTime) ? video.currentTime : presented;
    paint();
  };

  const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
    if (stopped) return;
    acceptPresented(meta.mediaTime);
    paint();
    frameId = video.requestVideoFrameCallback(onFrame);
  };

  video.addEventListener('seeking', onSeeking);
  video.addEventListener('seeked', onSeeking);
  video.addEventListener('emptied', onSeeking);
  video.addEventListener('waiting', paint);
  video.addEventListener('playing', paint);
  video.addEventListener('timeupdate', paint);
  subtitlePainters.set(video, paint);
  if (typeof video.requestVideoFrameCallback === 'function') {
    frameId = video.requestVideoFrameCallback(onFrame);
  }
  paint();

  const stop = () => {
    if (stopped) return;
    stopped = true;
    video.removeEventListener('seeking', onSeeking);
    video.removeEventListener('seeked', onSeeking);
    video.removeEventListener('emptied', onSeeking);
    video.removeEventListener('waiting', paint);
    video.removeEventListener('playing', paint);
    video.removeEventListener('timeupdate', paint);
    if (frameId) video.cancelVideoFrameCallback(frameId);
    subtitlePainters.delete(video);
    paintSubtitle(video, 0, false);
  };
  subtitleClocks.set(video, stop);
}

function removeOverlay(video: HTMLVideoElement) {
  subtitleOverlays.get(video)?.remove();
  subtitleOverlays.delete(video);
}

function clearTracks(video: HTMLVideoElement) {
  subtitleClocks.get(video)?.();
  subtitleClocks.delete(video);
  for (let index = 0; index < video.textTracks.length; index += 1) {
    const track = video.textTracks[index];
    if (track) track.mode = 'disabled';
  }
  video.querySelectorAll(`track[${TRACK_ATTR}]`).forEach((node) => {
    revokeBlobSrc(node as HTMLTrackElement);
    node.remove();
  });
  removeOverlay(video);
}

export function silenceWebSubtitles(video: HTMLVideoElement) {
  for (let index = 0; index < video.textTracks.length; index += 1) {
    const track = video.textTracks[index];
    if (track) track.mode = 'disabled';
  }
  subtitlePainters.get(video)?.();
  requestAnimationFrame(() => {
    applyTrackModes(video, null);
    subtitlePainters.get(video)?.();
  });
}

function blobUrlFor(vtt: string) {
  const blob = new Blob([vtt], { type: 'text/vtt' });
  return URL.createObjectURL(blob);
}

function asPickerTracks(tracks: ExtractedSubtitleTrack[]): SubtitleTrack[] {
  return tracks.map((track) => ({
    id: track.id,
    language: track.language,
    label: track.label,
    name: track.name,
  }));
}

const SELECTED_ATTR = 'data-dmovie-sub-on';

function chosenSubtitleId(
  video: HTMLVideoElement,
  preferredId: string | null,
): string | null {
  const chosen = video.getAttribute(SELECTED_ATTR);
  if (chosen === 'off') return null;
  if (chosen) return chosen;
  return preferredId;
}

function applyTrackModes(
  video: HTMLVideoElement,
  preferredId: string | null,
) {
  const activeId = chosenSubtitleId(video, preferredId);
  const nodes = [
    ...video.querySelectorAll(`track[${TRACK_ATTR}]`),
  ] as HTMLTrackElement[];
  nodes.forEach((el) => {
    if (!el.track) return;
    const show = activeId != null && el.getAttribute(TRACK_ATTR) === activeId;
    el.track.mode = show ? 'hidden' : 'disabled';
  });
  subtitlePainters.get(video)?.();
}

export type WebSubtitleOption = { id: string; label: string };

export function readWebSubtitles(video: HTMLVideoElement): {
  options: WebSubtitleOption[];
  activeId: string | null;
} {
  const nodes = [
    ...video.querySelectorAll(`track[${TRACK_ATTR}]`),
  ] as HTMLTrackElement[];
  const options = nodes.map((el, index) => ({
    id: el.getAttribute(TRACK_ATTR) || `sub-${index}`,
    label: el.label || `زیرنویس ${(index + 1).toLocaleString('fa-IR')}`,
  }));
  const active = nodes.find((el) => el.track?.mode === 'hidden' || el.track?.mode === 'showing');
  return {
    options,
    activeId: active?.getAttribute(TRACK_ATTR) ?? null,
  };
}

export function selectWebSubtitle(
  video: HTMLVideoElement,
  id: string | null,
) {
  video.setAttribute(SELECTED_ATTR, id ?? 'off');
  applyTrackModes(video, null);
}

/** Keep the active subtitle above the control bar. `liftPx` is the bar's height inside the video. */
export function placeWebSubtitles(video: HTMLVideoElement, liftPx: number | null) {
  subtitleLifts.set(video, liftPx);
  const overlay = subtitleOverlays.get(video);
  if (!overlay) return;
  overlay.style.bottom = liftPx == null ? '28px' : `${liftPx}px`;
}

function attachTracks(video: HTMLVideoElement, tracks: ExtractedSubtitleTrack[]) {
  ensureCueStyle();
  clearTracks(video);
  const preferred = pickPreferredSubtitle(asPickerTracks(tracks));
  const preferredId = preferred?.id ?? tracks[0]?.id ?? null;
  if (!video.getAttribute(SELECTED_ATTR) && preferredId) {
    video.setAttribute(SELECTED_ATTR, preferredId);
  }
  for (const track of tracks) {
    const el = document.createElement('track');
    el.setAttribute(TRACK_ATTR, track.id);
    el.kind = 'subtitles';
    el.srclang = track.language || 'fa';
    el.label = track.label;
    el.src = blobUrlFor(track.vtt);
    video.appendChild(el);
  }
  const reveal = () => applyTrackModes(video, preferredId);
  video.querySelectorAll(`track[${TRACK_ATTR}]`).forEach((node) => {
    node.addEventListener('load', reveal);
    node.addEventListener('cuechange', reveal);
  });
  reveal();
  requestAnimationFrame(reveal);
  bindSubtitleClock(video);
}

function isMkvUrl(url: string) {
  return /\.mkv(?:$|\?)/i.test(url);
}

async function loadHostTracks(
  videoUrl: string,
  signal?: AbortSignal,
): Promise<ExtractedSubtitleTrack[]> {
  const response = await authorizedFetch(webCatalogApiUrl('/api/subtitles', videoUrl), {
    method: 'GET',
    signal,
  });
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  const data = (await response.json()) as { tracks?: ExtractedSubtitleTrack[] };
  const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
  return tracks.filter(
    (track) =>
      track &&
      typeof track.vtt === 'string' &&
      track.vtt.includes('-->'),
  );
}

function tracksFor(videoUrl: string, signal?: AbortSignal): Promise<ExtractedSubtitleTrack[]> {
  const cached = trackCache.get(videoUrl);
  if (cached) return cached;
  const pending = (async () => {
    if (isMkvUrl(videoUrl)) {
      const hosted = await loadHostTracks(videoUrl, signal).catch(() => []);
      if (hosted.length) return hosted;
      const extracted = await extractMkvTextSubtitles(videoUrl, signal);
      if (extracted.length) return extracted;
    }
    const fetchUrl = await resolveFetchableMediaUrl(videoUrl, signal).catch(
      () => videoUrl,
    );
    if (fetchUrl !== videoUrl && isMkvUrl(fetchUrl)) {
      const extracted = await extractMkvTextSubtitles(fetchUrl, signal);
      if (extracted.length) return extracted;
    }
    const sidecar = await loadSidecarTracks(fetchUrl);
    if (sidecar.length) return sidecar;
    if (!isMkvUrl(fetchUrl) && !isMkvUrl(videoUrl)) {
      return extractMkvTextSubtitles(fetchUrl, signal);
    }
    return [];
  })().catch((err) => {
    trackCache.delete(videoUrl);
    throw err;
  });
  trackCache.set(videoUrl, pending);
  return pending;
}

export async function loadWebVideoSubtitles(
  player: ExpoVideoPlayer,
  videoUrl: string,
  signal?: AbortSignal,
) {
  if (typeof document === 'undefined') return;
  const video = await waitForVideo(player, signal);
  const tracks = await tracksFor(videoUrl, signal);
  if (!tracks.length || signal?.aborted) return;
  attachTracks(video, tracks);
}

export function disposeWebVideoSubtitles(player: ExpoVideoPlayer) {
  if (typeof document === 'undefined') return;
  const video = videoFromPlayer(player);
  if (video) clearTracks(video);
}
