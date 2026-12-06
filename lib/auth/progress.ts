import { catalogApiUrl } from '../catalog/webProxy';
import {
  coerceContinueEntries,
  type ContinueWatchingEntry,
} from '../catalog/continueWatching';
import { authorizedFetch } from './http';

export async function fetchRemoteProgress(): Promise<ContinueWatchingEntry[]> {
  const response = await authorizedFetch(catalogApiUrl('/api/progress'));
  if (!response.ok) return [];
  return coerceContinueEntries(await response.json());
}

export async function pushRemoteProgress(entry: ContinueWatchingEntry): Promise<boolean> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/progress'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function deleteRemoteProgress(imdbId: string): Promise<boolean> {
  try {
    const response = await authorizedFetch(
      catalogApiUrl(`/api/progress/${encodeURIComponent(imdbId)}`),
      { method: 'DELETE' },
    );
    return response.ok;
  } catch {
    return false;
  }
}
