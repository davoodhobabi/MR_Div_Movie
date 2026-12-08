import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CatalogEdition } from './types';

const CONTINUE_KEY = 'dmovie.continueWatching.v1';
const MAX_ENTRIES = 30;
const MIN_SECONDS = 20;
const MIN_RATIO = 0.02;
const COMPLETE_RATIO = 0.92;

export type ContinueWatchingEntry = {
  imdbId: string;
  uri: string;
  key: string;
  sourceTitle: string;
  edition: CatalogEdition;
  referer?: string;
  position: number;
  duration: number;
  updatedAt: number;
  episodeIndex?: number;
  episodeCount?: number;
};

export function isPrematureProgress(position: number, duration: number): boolean {
  if (!Number.isFinite(position) || position < MIN_SECONDS) return true;
  if (Number.isFinite(duration) && duration > 30) {
    const ratio = position / duration;
    return ratio < MIN_RATIO && position < 45;
  }
  return false;
}

export function isUnfinished(position: number, duration: number): boolean {
  if (isPrematureProgress(position, duration)) return false;
  if (Number.isFinite(duration) && duration > 30 && position / duration >= COMPLETE_RATIO) {
    return false;
  }
  return true;
}

function positiveInt(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < 1) return undefined;
  return n;
}

function parseEntries(raw: string | null): ContinueWatchingEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: ContinueWatchingEntry[] = [];
    const seen = new Set<string>();
    for (const value of parsed) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<ContinueWatchingEntry>;
      const imdbId = typeof item.imdbId === 'string' ? item.imdbId.trim() : '';
      const uri = typeof item.uri === 'string' ? item.uri.trim() : '';
      if (!imdbId || !uri || seen.has(imdbId)) continue;
      const position = Number(item.position);
      const duration = Number(item.duration);
      if (!isUnfinished(position, duration)) continue;
      seen.add(imdbId);
      entries.push({
        imdbId,
        uri,
        key: typeof item.key === 'string' && item.key.trim() ? item.key : uri,
        sourceTitle:
          typeof item.sourceTitle === 'string' ? item.sourceTitle : '',
        edition:
          item.edition === 'Dubbed' || item.edition === 'NoSub'
            ? item.edition
            : 'SoftSub',
        referer:
          typeof item.referer === 'string' && item.referer.trim()
            ? item.referer
            : undefined,
        position,
        duration: Number.isFinite(duration) ? duration : 0,
        updatedAt:
          typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
        episodeIndex: positiveInt(item.episodeIndex),
        episodeCount: positiveInt(item.episodeCount),
      });
    }
    return entries;
  } catch {
    return [];
  }
}

export function coerceContinueEntries(value: unknown): ContinueWatchingEntry[] {
  try {
    return parseEntries(JSON.stringify(value));
  } catch {
    return [];
  }
}

export async function forgetStoredContinue(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CONTINUE_KEY);
  } catch {
    return;
  }
}

export function upsertContinueWatching(
  entries: ContinueWatchingEntry[],
  next: ContinueWatchingEntry,
): ContinueWatchingEntry[] {
  const previous = entries.find((item) => item.imdbId === next.imdbId);
  const rest = entries.filter((item) => item.imdbId !== next.imdbId);
  if (!isUnfinished(next.position, next.duration)) {
    if (previous && isPrematureProgress(next.position, next.duration)) return entries;
    const moreEpisodes =
      typeof next.episodeIndex === 'number' &&
      typeof next.episodeCount === 'number' &&
      next.episodeIndex < next.episodeCount;
    if (previous && moreEpisodes) return entries;
    return rest;
  }
  const episodeIndex = next.episodeIndex ?? previous?.episodeIndex;
  const episodeCount = next.episodeCount ?? previous?.episodeCount;
  return [
    {
      ...next,
      episodeIndex,
      episodeCount:
        episodeIndex && episodeCount && episodeIndex <= episodeCount
          ? episodeCount
          : undefined,
    },
    ...rest,
  ].slice(0, MAX_ENTRIES);
}

export function removeContinueWatching(
  entries: ContinueWatchingEntry[],
  imdbId: string,
): ContinueWatchingEntry[] {
  const id = imdbId.trim();
  if (!id) return entries;
  const next = entries.filter((item) => item.imdbId !== id);
  return next.length === entries.length ? entries : next;
}
