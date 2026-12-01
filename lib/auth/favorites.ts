import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from './http';

const IMDB = /^tt\d{5,}$/i;

export function reconcileFavorites(
  local: string[],
  seen: string[],
  remote: string[],
): { ids: string[]; push: string[]; drop: string[] } {
  const remoteSet = new Set(remote);
  const seenSet = new Set(seen);
  const localSet = new Set(local);
  const removedElsewhere = new Set(local.filter((id) => seenSet.has(id) && !remoteSet.has(id)));
  const push = local.filter((id) => IMDB.test(id) && !seenSet.has(id) && !remoteSet.has(id));
  const drop = seen.filter((id) => IMDB.test(id) && !localSet.has(id) && remoteSet.has(id));
  const addedElsewhere = remote.filter((id) => !localSet.has(id) && !seenSet.has(id));
  const ids: string[] = [];
  const used = new Set<string>();
  for (const id of [...addedElsewhere, ...local]) {
    if (removedElsewhere.has(id) || used.has(id)) continue;
    used.add(id);
    ids.push(id);
    if (ids.length >= 500) break;
  }
  return { ids, push: push.slice(0, 500), drop };
}

export async function fetchRemoteFavorites(): Promise<string[] | null> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/favorites'));
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) return null;
    const ids: string[] = [];
    for (const row of payload) {
      const imdbId =
        row && typeof row === 'object' && typeof (row as { imdbId?: unknown }).imdbId === 'string'
          ? (row as { imdbId: string }).imdbId.trim()
          : '';
      if (!IMDB.test(imdbId) || ids.includes(imdbId)) continue;
      ids.push(imdbId);
    }
    return ids;
  } catch {
    return null;
  }
}

export async function addRemoteFavorite(imdbId: string): Promise<boolean> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/favorites'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imdbId }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function deleteRemoteFavorite(imdbId: string): Promise<boolean> {
  try {
    const response = await authorizedFetch(
      catalogApiUrl(`/api/favorites/${encodeURIComponent(imdbId)}`),
      { method: 'DELETE' },
    );
    return response.ok;
  } catch {
    return false;
  }
}
