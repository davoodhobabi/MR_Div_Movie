import { authorizedFetch } from '../auth/http';
import { catalogApiUrl } from '../catalog/webProxy';
import { rewriteSubtitleText } from './subtitleText';
import type { ExtractedSubtitleTrack } from './mkvSubtitles';
import type { NativeHlsCue, NativeHlsSubtitleTrack } from './nativeHlsSubtitles.type';

const cache = new Map<string, Promise<NativeHlsSubtitleTrack[]>>();

function parseTimestamp(raw: string): number {
  const parts = raw.trim().replace(',', '.').split(':');
  if (parts.length < 2) return Number.NaN;
  const seconds = Number(parts[parts.length - 1]);
  const minutes = Number(parts[parts.length - 2]);
  const hours = parts.length > 2 ? Number(parts[parts.length - 3]) : 0;
  if (![hours, minutes, seconds].every(Number.isFinite)) return Number.NaN;
  return hours * 3600 + minutes * 60 + seconds;
}

export function parseVttCues(vtt: string): NativeHlsCue[] {
  const cues: NativeHlsCue[] = [];
  const blocks = String(vtt || '')
    .replace(/^\uFEFF/, '')
    .split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trimEnd());
    const timeLine = lines.find((line) => line.includes('-->'));
    if (!timeLine) continue;
    const [startRaw, endRaw] = timeLine.split('-->');
    const start = parseTimestamp(startRaw || '');
    const end = parseTimestamp((endRaw || '').trim().split(/\s+/)[0] || '');
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const text = rewriteSubtitleText(
      lines
        .slice(lines.indexOf(timeLine) + 1)
        .join('\n')
        .replace(/<[^>]+>/g, '')
        .trim(),
    );
    if (!text) continue;
    cues.push({ start, end, text });
  }
  return cues;
}

function cueAt(cues: NativeHlsCue[], time: number): string {
  for (const cue of cues) {
    if (time >= cue.start && time <= cue.end) return cue.text;
  }
  return '';
}

export function nativeHlsCueText(
  tracks: NativeHlsSubtitleTrack[],
  trackId: string | null,
  time: number,
): string {
  if (!trackId) return '';
  const track = tracks.find((entry) => entry.id === trackId);
  if (!track) return '';
  return cueAt(track.cues, time);
}

async function loadTracks(videoUrl: string): Promise<NativeHlsSubtitleTrack[]> {
  const response = await authorizedFetch(
    catalogApiUrl(`/api/subtitles?url=${encodeURIComponent(videoUrl)}`),
  );
  if (!response.ok) return [];
  const body = (await response.json()) as { tracks?: ExtractedSubtitleTrack[] };
  const tracks = Array.isArray(body.tracks) ? body.tracks : [];
  return tracks
    .map((track, index) => ({
      id: track.id || `sub-${index}`,
      label: track.label || track.name || track.language || 'Sub',
      language: track.language || '',
      cues: parseVttCues(track.vtt || ''),
    }))
    .filter((track) => track.cues.length > 0);
}

export function loadNativeHlsSubtitles(videoUrl: string): Promise<NativeHlsSubtitleTrack[]> {
  const key = videoUrl.trim();
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = loadTracks(key).catch(() => []);
  cache.set(key, pending);
  return pending;
}

export function pickNativeHlsSubtitle(
  tracks: NativeHlsSubtitleTrack[],
): NativeHlsSubtitleTrack | null {
  if (!tracks.length) return null;
  const hay = (track: NativeHlsSubtitleTrack) =>
    `${track.language} ${track.label}`.toLowerCase();
  return (
    tracks.find((track) => /fa|per|فارسی|farsi|persian/.test(hay(track))) ||
    tracks.find((track) => /en|eng|english|انگلیسی/.test(hay(track))) ||
    tracks[0]
  );
}
