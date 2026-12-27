import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SeriesQualityOption, SeriesSeason } from '../catalog/types';
import type { PlayAdEpisode, PlayAdWindowStore } from './playAdWindow.type';

const STORAGE_KEY = 'dmovie.playAd.v1';
const WINDOW_MS = 2 * 60 * 60 * 1000;

export function titlePlayAdKey(imdbId: string, episode?: PlayAdEpisode) {
  if (!episode) return `title:${imdbId}`;
  return `title:${imdbId}:s${episode.season}:e${episode.index}`;
}

export function mediaPlayAdKey(uri: string) {
  return `media:${uri}`;
}

export function seasonNumberForOption(
  seasons: SeriesSeason[],
  option: SeriesQualityOption,
) {
  const found = seasons.find((season) =>
    season.options.some((entry) => entry.folderUrl === option.folderUrl),
  );
  return found?.season ?? 0;
}

async function readStore(): Promise<PlayAdWindowStore> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PlayAdWindowStore;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

export async function playAdIsDue(contentKey: string) {
  const store = await readStore();
  const at = store[contentKey] ?? 0;
  if (!Number.isFinite(at) || at <= 0) return true;
  return Date.now() - at >= WINDOW_MS;
}

export async function markPlayAdShown(contentKey: string) {
  try {
    const store = await readStore();
    const now = Date.now();
    const next: PlayAdWindowStore = {};
    for (const [key, at] of Object.entries(store)) {
      if (Number.isFinite(at) && now - at < WINDOW_MS) next[key] = at;
    }
    next[contentKey] = now;
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}
