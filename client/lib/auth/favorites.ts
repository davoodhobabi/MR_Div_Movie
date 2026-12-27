import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from './http';

const IMDB = /^tt\d{5,}$/i;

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
