import { catalogApiUrl } from '../catalog/webProxy';
import {
  coerceContinueEntries,
  type ContinueWatchingEntry,
} from '../catalog/continueWatching';
import { authorizedFetch } from './http';

export function mergeContinue(
  local: ContinueWatchingEntry[],
  remote: ContinueWatchingEntry[],
): ContinueWatchingEntry[] {
  const map = new Map<string, ContinueWatchingEntry>();
  for (const entry of [...local, ...remote]) {
    const previous = map.get(entry.imdbId);
    if (!previous || entry.updatedAt >= previous.updatedAt) map.set(entry.imdbId, entry);
  }
  return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
}

export async function fetchRemoteProgress(): Promise<ContinueWatchingEntry[]> {
  const response = await authorizedFetch(catalogApiUrl('/api/progress'));
  if (!response.ok) return [];
  return coerceContinueEntries(await response.json());
}

export async function pushRemoteProgress(entry: ContinueWatchingEntry): Promise<void> {
  await authorizedFetch(catalogApiUrl('/api/progress'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
}

export async function deleteRemoteProgress(imdbId: string): Promise<void> {
  await authorizedFetch(catalogApiUrl(`/api/progress/${encodeURIComponent(imdbId)}`), {
    method: 'DELETE',
  });
}
