import AsyncStorage from '@react-native-async-storage/async-storage';

const FAVORITES_KEY = 'dmovie.favorites.v1';

export type FavoriteStore = {
  ids: string[];
  seen: string[];
};

function cleanIds(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const ids: string[] = [];
  const used = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const id = value.trim();
    if (!id || used.has(id)) continue;
    used.add(id);
    ids.push(id);
  }
  return ids;
}

function parseStore(raw: string | null): FavoriteStore {
  if (!raw) return { ids: [], seen: [] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return { ids: cleanIds(parsed), seen: [] };
    if (!parsed || typeof parsed !== 'object') return { ids: [], seen: [] };
    const row = parsed as { ids?: unknown; seen?: unknown };
    return { ids: cleanIds(row.ids), seen: cleanIds(row.seen) };
  } catch {
    return { ids: [], seen: [] };
  }
}

export async function loadFavoriteStore(): Promise<FavoriteStore> {
  try {
    return parseStore(await AsyncStorage.getItem(FAVORITES_KEY));
  } catch {
    return { ids: [], seen: [] };
  }
}

export async function persistFavoriteStore(store: FavoriteStore): Promise<void> {
  try {
    await AsyncStorage.setItem(
      FAVORITES_KEY,
      JSON.stringify({ ids: cleanIds(store.ids), seen: cleanIds(store.seen) }),
    );
  } catch {
    /* the screen still has the in-memory list */
  }
}
