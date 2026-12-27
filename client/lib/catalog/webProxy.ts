import { Platform } from 'react-native';
import { withMediaToken } from '../auth/memory';

function versionedApi(path: string): string {
  if (path.startsWith('/api/v2/')) return path;
  if (path.startsWith('/api/')) return `/api/v2${path.slice(4)}`;
  return path;
}

function mediaPath(pathWithQuery: string): string {
  const rel = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  return withMediaToken(versionedApi(rel));
}

export const WEB_DEV_HOST_PORT = 3000;

/** Production Iran Node host that runs ffmpeg remux (must not go through Vercel). */
const IRAN_STREAM_ORIGIN = (
  typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_STREAM_ORIGIN
    ? process.env.EXPO_PUBLIC_STREAM_ORIGIN
    : 'https://movie.mr-div.ir'
).replace(/\/$/, '');

function isIranAppHost(hostname: string) {
  return (
    hostname === 'movie.mr-div.ir' ||
    hostname === 'www.movie.mr-div.ir' ||
    hostname.endsWith('.mr-div.ir')
  );
}

/** Same-origin (or local sidecar in Expo web) helper for catalog hosts that lack CORS. */
export function webCatalogApiUrl(path: string, targetUrl: string): string {
  const rel = mediaPath(`${path}?url=${encodeURIComponent(targetUrl)}`);
  if (Platform.OS !== 'web') return `${IRAN_STREAM_ORIGIN}${rel}`;
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    typeof window !== 'undefined'
  ) {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
  }
  return rel;
}

/** Catalog JSON. Local host in web dev, same origin on the Iran host, otherwise the stream origin. */
export function catalogApiUrl(path: string): string {
  const rel = versionedApi(path.startsWith('/') ? path : `/${path}`);
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    isIranAppHost(window.location.hostname)
  ) {
    return rel;
  }
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    Platform.OS === 'web' &&
    typeof window !== 'undefined'
  ) {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
  }
  return `${IRAN_STREAM_ORIGIN}${rel}`;
}

/**
 * Image bytes are always loaded from our host. Browsers in Iran cannot
 * reach image.tmdb.org or Amazon, and a failed direct URL hides the poster.
 */
export function proxiedImageUrl(pathWithQuery: string): string {
  const rel = mediaPath(pathWithQuery);
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
    }
    if (isIranAppHost(hostname)) return rel;
  }
  return `${IRAN_STREAM_ORIGIN}${rel}`;
}

const IMDB_ID_RE = /^tt\d{5,}$/i;
const STORED_IMAGE_HOST =
  /(?:^|\.)(?:media-amazon\.com|ssl-images-amazon\.com|wikimedia\.org|wikipedia\.org|media-imdb\.com)$/i;

export function storedMediaProxyUrl(remoteUrl: string | null | undefined): string | null {
  const raw = typeof remoteUrl === 'string' ? remoteUrl.trim() : '';
  if (!/^https:\/\//i.test(raw)) return null;
  if (/\/api\/(?:poster-image|profile-image)\?/i.test(raw)) return raw;
  try {
    if (!STORED_IMAGE_HOST.test(new URL(raw).hostname)) return null;
  } catch {
    return null;
  }
  return proxiedImageUrl(`/api/poster-image?url=${encodeURIComponent(raw)}`);
}

/** Title posters — always IMDb bytes via our host (never TMDB). */
export function imdbPosterProxyUrl(imdbId: string | null | undefined): string | null {
  const id = typeof imdbId === 'string' ? imdbId.trim() : '';
  if (!IMDB_ID_RE.test(id)) return null;
  return proxiedImageUrl(`/api/poster-image?id=${encodeURIComponent(id)}`);
}

/** Cast/director headshots (Wikipedia thumbnail on our host). */
export function profileImageProxyUrl(name: string | null | undefined): string | null {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value) return null;
  return proxiedImageUrl(`/api/profile-image?name=${encodeURIComponent(value)}`);
}

export function resolveProfilePhotoUrl(
  profileUrl: string | null | undefined,
  name: string,
): string | null {
  const raw = typeof profileUrl === 'string' ? profileUrl.trim() : '';
  if (/^https?:\/\//i.test(raw) && /\/api\/(?:poster-image|profile-image)\?/i.test(raw)) {
    return raw;
  }
  if (raw.startsWith('/api/profile-image?') || raw.startsWith('/api/poster-image?')) {
    return proxiedImageUrl(raw);
  }
  return storedMediaProxyUrl(raw) || profileImageProxyUrl(name);
}

/** Turn a TMDB image URL into our proxy. Other http(s) URLs pass through. */
export function tmdbImageProxyUrl(
  remoteUrl: string | null | undefined,
  imdbId?: string | null,
): string | null {
  if (!remoteUrl || typeof remoteUrl !== 'string') return null;
  let url: URL;
  try {
    url = new URL(remoteUrl);
  } catch {
    return null;
  }
  if (!/^image\.tmdb\.org$/i.test(url.hostname)) {
    if (/media-amazon\.com|media-imdb\.com/i.test(url.hostname)) return null;
    if (/^https?:$/i.test(url.protocol)) return remoteUrl;
    return null;
  }
  const match = url.pathname.match(/^\/t\/p\/([A-Za-z0-9]+)(\/[A-Za-z0-9._~-]+)$/);
  if (!match) return null;
  let query = `/api/tmdb-image?size=${encodeURIComponent(match[1])}&path=${encodeURIComponent(match[2])}`;
  const id = typeof imdbId === 'string' ? imdbId.trim() : '';
  if (/^tt\d{5,}$/i.test(id)) {
    query += `&imdb=${encodeURIComponent(id)}`;
  }
  return proxiedImageUrl(query);
}

/**
 * Long-lived MKV→fMP4 remux stream. Always targets the Iran Node process
 * (or local sidecar in dev) — never a buffered Vercel serverless function.
 */
export function webMediaStreamUrl(targetUrl: string): string {
  const rel = mediaPath(`/api/media-stream?url=${encodeURIComponent(targetUrl)}`);
  if (Platform.OS !== 'web') return rel;
  if (typeof window === 'undefined') return rel;

  const { protocol, hostname } = window.location;
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
  }
  if (isIranAppHost(hostname)) {
    return rel;
  }
  return `${IRAN_STREAM_ORIGIN}${rel}`;
}

/** Header probe: last Persian subtitle time, used as the credits mark. */
export function mediaCreditsUrl(targetUrl: string): string {
  const rel = mediaPath(`/api/media-credits?url=${encodeURIComponent(targetUrl)}`);
  if (Platform.OS !== 'web') return `${IRAN_STREAM_ORIGIN}${rel}`;
  if (typeof window === 'undefined') return rel;

  const { protocol, hostname } = window.location;
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
  }
  if (isIranAppHost(hostname)) return rel;
  return `${IRAN_STREAM_ORIGIN}${rel}`;
}

function mediaHlsPath(targetUrl: string, audioIndex = 0): string {
  const audio =
    Number.isFinite(audioIndex) && audioIndex > 0 ? `&audio=${audioIndex}` : '';
  return mediaPath(`/api/media-hls.m3u8?url=${encodeURIComponent(targetUrl)}${audio}`);
}

/** HLS playlist for clients that cannot play MKV (web + Android ExoPlayer). */
export function webMediaHlsUrl(targetUrl: string, audioIndex = 0): string {
  const rel = mediaHlsPath(targetUrl, audioIndex);
  if (Platform.OS !== 'web') {
    return `${IRAN_STREAM_ORIGIN}${rel}`;
  }
  if (typeof window === 'undefined') return `${IRAN_STREAM_ORIGIN}${rel}`;

  const { protocol, hostname } = window.location;
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return `${protocol}//${hostname}:${WEB_DEV_HOST_PORT}${rel}`;
  }
  if (isIranAppHost(hostname)) {
    return rel;
  }
  return `${IRAN_STREAM_ORIGIN}${rel}`;
}

export function webMediaHlsMetaUrl(targetUrl: string): string {
  return `${webMediaHlsUrl(targetUrl)}&meta=1`;
}

/** `{ ffmpeg: true }` only when this host can actually run ffmpeg. */
export function webMediaStreamProbeUrl(): string {
  const sample = webMediaStreamUrl('https://dls6.aparatchi-dlcenter.top/probe.mkv');
  return sample.replace(/([?&])url=[^&]*/, '$1probe=1');
}
