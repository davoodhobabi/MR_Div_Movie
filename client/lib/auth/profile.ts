import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from './http';
import type { UserProfile, UserProfileInput } from './profile.type';

const IMDB = /^tt\d{5,}$/i;

function asGenres(value: unknown, fallback: unknown) {
  const source = Array.isArray(value) ? value : typeof fallback === 'string' && fallback.trim() ? [fallback] : [];
  const genres: string[] = [];
  for (const item of source) {
    if (typeof item !== 'string') continue;
    const genre = item.replace(/\s+/g, ' ').trim();
    if (!genre || genres.includes(genre)) continue;
    genres.push(genre);
    if (genres.length >= 5) break;
  }
  return genres;
}

function asProfile(value: unknown): UserProfile | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<UserProfile> & { favoriteGenre?: unknown };
  const favoriteIds = Array.isArray(row.favoriteIds)
    ? row.favoriteIds.filter((id): id is string => typeof id === 'string' && IMDB.test(id)).slice(0, 5)
    : [];
  const age = typeof row.age === 'number' && Number.isInteger(row.age) ? row.age : null;
  return {
    name: typeof row.name === 'string' ? row.name : '',
    age,
    favoriteGenres: asGenres(row.favoriteGenres, row.favoriteGenre),
    favoriteIds,
  };
}

export async function fetchUserProfile(): Promise<UserProfile | null> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/profile'));
    if (!response.ok) return null;
    return asProfile(await response.json());
  } catch {
    return null;
  }
}

export async function saveUserProfile(input: UserProfileInput): Promise<UserProfile | null> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/profile'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!response.ok) return null;
    return asProfile(await response.json());
  } catch {
    return null;
  }
}
