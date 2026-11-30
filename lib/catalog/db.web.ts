import type { IndexedCatalogItem } from './types';

export type PosterRow = {
  imdbId: string;
  remoteUrl: string | null;
  fileUri: string | null;
  updatedAt: number;
};

type Snapshot = {
  items: IndexedCatalogItem[];
  meta: Record<string, string>;
};

const memory: Snapshot = { items: [], meta: {} };
let persist: Promise<IDBDatabase> | null = null;

function canUseIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!persist) {
    persist = new Promise((resolve, reject) => {
      const request = indexedDB.open('dmovie.catalog', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return persist;
}

async function readSnapshot(): Promise<Snapshot> {
  if (!canUseIdb()) return memory;
  try {
    const db = await openDb();
    const items = await new Promise<IndexedCatalogItem[]>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const request = tx.objectStore('kv').get('items');
      request.onsuccess = () => {
        resolve(Array.isArray(request.result) ? request.result : []);
      };
      request.onerror = () => reject(request.error);
    });
    const meta = await new Promise<Record<string, string>>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const request = tx.objectStore('kv').get('meta');
      request.onsuccess = () => {
        const value = request.result;
        resolve(value && typeof value === 'object' ? value : {});
      };
      request.onerror = () => reject(request.error);
    });
    memory.items = items;
    memory.meta = meta;
    return memory;
  } catch {
    return memory;
  }
}

async function writeKey(key: 'items' | 'meta', value: unknown): Promise<void> {
  if (!canUseIdb()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPoster(_imdbId: string): Promise<PosterRow | null> {
  return null;
}

export async function clearPosters(): Promise<void> {}

export async function upsertPoster(
  _imdbId: string,
  _remoteUrl: string | null,
  _fileUri: string | null,
): Promise<void> {}

export async function getItemCount(): Promise<number> {
  const snapshot = await readSnapshot();
  return snapshot.items.length;
}

export async function loadAllItems(): Promise<IndexedCatalogItem[]> {
  const snapshot = await readSnapshot();
  return snapshot.items;
}

export async function getMeta(key: string): Promise<string | null> {
  const snapshot = await readSnapshot();
  return snapshot.meta[key] ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const snapshot = await readSnapshot();
  snapshot.meta = { ...snapshot.meta, [key]: value };
  memory.meta = snapshot.meta;
  try {
    await writeKey('meta', snapshot.meta);
  } catch {
    // Session memory still has the value.
  }
}

export async function replaceAllItems(
  items: IndexedCatalogItem[],
  _meta?: { baseUrl?: string; archiveFingerprint?: string },
): Promise<void> {
  memory.items = items;
  try {
    await writeKey('items', items);
  } catch {
    // Session memory still has the list.
  }
}

export async function clearCatalog(): Promise<void> {
  memory.items = [];
  try {
    await writeKey('items', []);
  } catch {
    // ignore
  }
}
