import { useEffect, useRef } from 'react';
import { formatQualityLabel } from '../../lib/catalog/qualityLabel';
import type { CatalogEdition } from '../../lib/catalog/types';
import { sameMediaUri } from '../../lib/catalog/videoSource';
import type {
  ActivePlayback,
  ResumeAtForSourceChange,
  SavedResume,
  TitleResumeParams,
} from './[id].type';

export function paramString(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

function parseEdition(value: string | undefined): CatalogEdition {
  if (value === 'Dubbed' || value === 'NoSub') return value;
  return 'SoftSub';
}

function positiveInt(value: string | undefined): number | undefined {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return undefined;
  return n;
}

export function savedResumeFromParams(params: TitleResumeParams): SavedResume | null {
  const uri = paramString(params.resumeUri);
  const at = Number(paramString(params.resumeAt));
  if (!uri || !Number.isFinite(at) || at <= 1) return null;
  return { uri, at };
}

export function resumeAtForUri(saved: SavedResume | null, uri: string) {
  if (!saved || !sameMediaUri(saved.uri, uri)) return undefined;
  return saved.at;
}

export function livePlaybackTime(fallback: number) {
  if (typeof document !== 'undefined') {
    const video = document.querySelector('video');
    const time = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    if (time > 1) return time;
  }
  return Number.isFinite(fallback) && fallback > 1 ? fallback : 0;
}

export function resumeAtForSourceChange(input: ResumeAtForSourceChange) {
  if (input.playing && input.keepPosition && input.currentTime > 1) {
    return input.currentTime;
  }
  return resumeAtForUri(input.saved, input.nextUri);
}

export function continuePlaybackFromParams(
  params: TitleResumeParams,
): ActivePlayback | null {
  const uri = paramString(params.resumeUri)?.trim();
  if (!uri) return null;
  const saved = savedResumeFromParams(params);
  const title = paramString(params.resumeTitle)?.trim();
  const key = paramString(params.resumeKey)?.trim() || uri;
  const referer = paramString(params.resumeReferer)?.trim();
  return {
    uri,
    referer: referer || undefined,
    title: title ? formatQualityLabel(title) : uri,
    edition: parseEdition(paramString(params.resumeEdition)),
    key,
    resumeAt: saved?.at,
    episodeIndex: positiveInt(paramString(params.resumeEpisodeIndex)),
    episodeCount: positiveInt(paramString(params.resumeEpisodeCount)),
  };
}

export function wantsContinueAutoplay(params: TitleResumeParams) {
  return paramString(params.autoplay) === '1';
}

export function useTitleAutoplay(input: {
  enabled: boolean;
  ready: boolean;
  resetKey: string | undefined;
  resume: ActivePlayback | null;
  startPlayback: (next: ActivePlayback) => void;
}) {
  const started = useRef<string | null>(null);

  useEffect(() => {
    started.current = null;
  }, [input.resetKey]);

  useEffect(() => {
    if (!input.enabled || !input.ready || !input.resume) return;
    const key = `${input.resetKey ?? ''}:${input.resume.uri}:${input.resume.resumeAt ?? 0}`;
    if (started.current === key) return;
    started.current = key;
    input.startPlayback(input.resume);
  }, [
    input.enabled,
    input.ready,
    input.resetKey,
    input.resume,
    input.startPlayback,
  ]);
}
