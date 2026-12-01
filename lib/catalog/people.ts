import { authorizedFetch } from '../auth/http';
import type { CatalogItem } from './types';
import { catalogApiUrl, imdbPosterProxyUrl, profileImageProxyUrl } from './webProxy';

export type PersonCredit = {
  imdbId: string;
  title: string;
  titleFa: string | null;
  year: number | null;
  type: string;
  imdbRating: number | null;
  posterUrl: string | null;
  asDirector: boolean;
  character: string | null;
};

export type PersonPage = {
  name: string;
  profileUrl: string | null;
  biography: string | null;
  credits: PersonCredit[];
};

function asCredit(raw: unknown): PersonCredit | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<PersonCredit>;
  if (typeof row.imdbId !== 'string' || typeof row.title !== 'string') return null;
  return {
    imdbId: row.imdbId,
    title: row.title,
    titleFa: typeof row.titleFa === 'string' && row.titleFa ? row.titleFa : null,
    year: typeof row.year === 'number' ? row.year : null,
    type: typeof row.type === 'string' && row.type ? row.type : 'movie',
    imdbRating: typeof row.imdbRating === 'number' ? row.imdbRating : null,
    posterUrl: imdbPosterProxyUrl(row.imdbId),
    asDirector: row.asDirector === true,
    character: typeof row.character === 'string' && row.character ? row.character : null,
  };
}

export function personCreditItem(credit: PersonCredit): CatalogItem {
  return {
    index: 0,
    title: credit.title,
    titleFa: credit.titleFa ?? undefined,
    year: credit.year ?? undefined,
    imdbId: credit.imdbId,
    type: credit.type,
    imdbVotes: null,
    imdbRating: credit.imdbRating,
    urls: [],
    posterUrl: credit.posterUrl,
  };
}

export async function fetchPerson(name: string): Promise<PersonPage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await authorizedFetch(
      catalogApiUrl(`/api/catalog/person?name=${encodeURIComponent(name)}`),
      { signal: controller.signal },
    );
    if (response.status === 404) throw new Error('NOT_FOUND');
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    const body = (await response.json()) as Partial<PersonPage>;
    if (!body || typeof body.name !== 'string') throw new Error('BAD_PERSON');
    const credits = Array.isArray(body.credits)
      ? body.credits
          .map((row) => asCredit(row))
          .filter((row): row is PersonCredit => row != null)
      : [];
    return {
      name: body.name,
      profileUrl: profileImageProxyUrl(body.name),
      biography: typeof body.biography === 'string' && body.biography ? body.biography : null,
      credits,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('TIMEOUT');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
