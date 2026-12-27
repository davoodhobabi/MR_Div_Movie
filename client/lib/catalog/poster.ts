import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { clearPosters, getMeta, getPoster, setMeta, upsertPoster } from './db';
import type { CatalogItem } from './types';
import { imdbPosterProxyUrl } from './webProxy';
export const POSTER_USER_AGENT =
  'Mozilla/5.0 (compatible; MrDivMovie/1.0; IMDb poster lookup)';

const MISS_TTL_MS = 1000 * 60 * 60 * 24;
const POSTER_GEN = '9';
const IMDB_ID_RE = /^tt\d{5,}$/;

export type PosterQuery = {
  imdbId: string;
  title: string;
  titleFa?: string;
  year?: number;
  isSeries?: boolean;
};

const memory = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();
let appliedGen: string | null = null;

function normalizeImdbId(raw: string): string {
  return raw.trim().toLowerCase();
}

function fileId(imdbId: string): string {
  return imdbId.replace(/[^a-z0-9]/gi, '');
}

function localPosterFile(imdbId: string): File {
  return new File(Paths.cache, 'posters', `${fileId(imdbId)}.jpg`);
}

function ensurePosterDir() {
  const dir = new Directory(Paths.cache, 'posters');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
}

async function lookupRemotePoster(_query: PosterQuery): Promise<string | null> {
  return null;
}

async function cachePosterFile(
  imdbId: string,
  remoteUrl: string,
): Promise<string | null> {
  if (Platform.OS === 'web') return remoteUrl;
  try {
    ensurePosterDir();
    const dest = localPosterFile(imdbId);
    const file = await File.downloadFileAsync(remoteUrl, dest, {
      idempotent: true,
      headers: {
        Accept: 'image/*',
        'User-Agent': POSTER_USER_AGENT,
        Referer: 'https://www.imdb.com/',
      },
    });
    return file.exists ? file.uri : dest.exists ? dest.uri : null;
  } catch {
    return null;
  }
}

function usableFileUri(uri: string | null | undefined): string | null {
  if (!uri || Platform.OS === 'web') return null;
  try {
    return new File(uri).exists ? uri : null;
  } catch {
    return null;
  }
}

function bumpPosterGen() {
  if (appliedGen === POSTER_GEN) return;
  memory.clear();
  inflight.clear();
  appliedGen = POSTER_GEN;
}

export async function getPosterUrl(query: PosterQuery): Promise<string | null> {
  const imdbId = normalizeImdbId(query.imdbId);
  if (!IMDB_ID_RE.test(imdbId)) return null;
  bumpPosterGen();

  if (memory.has(imdbId)) return memory.get(imdbId) ?? null;

  const pending = inflight.get(imdbId);
  if (pending) return pending;

  const request = (async () => {
    const remote = await lookupRemotePoster(query);
    if (!remote) {
      memory.set(imdbId, null);
      return null;
    }
    const cached = await getPoster(imdbId);
    const cachedGen = await getMeta('poster_gen');
    if (cached?.fileUri && cachedGen === POSTER_GEN) {
      const fileUri = usableFileUri(cached.fileUri);
      if (fileUri) {
        memory.set(imdbId, fileUri);
        return fileUri;
      }
    }
    const fileUri = await cachePosterFile(imdbId, remote);
    const resolved = fileUri || remote;
    memory.set(imdbId, resolved);
    await upsertPoster(imdbId, remote, fileUri);
    await setMeta('poster_gen', POSTER_GEN);
    return resolved;
  })();

  inflight.set(imdbId, request);
  try {
    return await request;
  } finally {
    inflight.delete(imdbId);
  }
}

export async function resetPosterCache() {
  memory.clear();
  inflight.clear();
  await clearPosters();
  await setMeta('poster_gen', POSTER_GEN);
}

/**
 * Resolve a poster URL. Pass `enabled: false` until the card is near the
 * viewport so shelves/grids do not stampede the network on first paint.
 */
export function usePosterUrl(
  item: CatalogItem,
  enabled: boolean = true,
): string | null {
  const stored = typeof item.posterUrl === 'string' && item.posterUrl ? item.posterUrl : null;
  const resolved = stored || imdbPosterProxyUrl(item.imdbId);
  const [url, setUrl] = useState<string | null>(enabled ? resolved : stored);

  useEffect(() => {
    if (!enabled) return;
    setUrl(resolved);
  }, [enabled, resolved]);

  return enabled ? url : stored;
}
