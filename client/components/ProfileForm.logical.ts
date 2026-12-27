import { useCallback, useEffect, useState } from 'react';
import { strings } from '../constants/strings';
import { fetchUserProfile, saveUserProfile } from '../lib/auth/profile';
import { persianGenre } from '../lib/catalog/genres';
import { fetchCatalogGenres, fetchCatalogPage } from '../lib/catalog/remoteCatalog';
import type { IndexedCatalogItem } from '../lib/catalog/types';
import type { ProfileFormState, ProfileFormStatus } from './ProfileForm.type';

const FALLBACK_GENRES = [
  'اکشن',
  'ماجراجویی',
  'انیمیشن',
  'کمدی',
  'جنایی',
  'مستند',
  'درام',
  'خانوادگی',
  'فانتزی',
  'تاریخی',
  'ترسناک',
  'موسیقی',
  'معمایی',
  'عاشقانه',
  'علمی‌تخیلی',
  'هیجان‌انگیز',
  'جنگی',
  'وسترن',
];

const TITLE_LIMIT = 5;
const GENRE_LIMIT = 5;

function englishDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function parseAge(value: string) {
  const digits = englishDigits(value).replace(/\D/g, '');
  if (!digits) return null;
  const age = Number(digits);
  if (!Number.isInteger(age) || age < 1 || age > 120) return null;
  return age;
}

function mergeGenres(available: string[], selected: string[]) {
  const next = [...available];
  for (const genre of selected) {
    if (!next.includes(genre)) next.push(genre);
  }
  return next;
}

export function useProfileForm(): ProfileFormState {
  const [status, setStatus] = useState<ProfileFormStatus>('loading');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>([]);
  const [titles, setTitles] = useState<IndexedCatalogItem[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<IndexedCatalogItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [genres, setGenres] = useState<string[]>([]);

  const reload = useCallback(() => {
    setStatus('loading');
    setError('');
    void Promise.all([
      fetchUserProfile(),
      fetchCatalogGenres('movie').catch(() => [] as string[]),
      fetchCatalogGenres('series').catch(() => [] as string[]),
    ]).then(async ([profile, movieGenres, seriesGenres]) => {
      if (!profile) {
        setStatus('error');
        setError(strings.profileLoadFailed);
        return;
      }
      const nextGenres = [...new Set([...movieGenres, ...seriesGenres].map(persianGenre))];
      setGenres(mergeGenres(nextGenres.length ? nextGenres : FALLBACK_GENRES, profile.favoriteGenres));
      setName(profile.name);
      setAge(profile.age ? String(profile.age) : '');
      setFavoriteGenres(profile.favoriteGenres);
      if (profile.favoriteIds.length) {
        const page = await fetchCatalogPage({
          ids: profile.favoriteIds,
          limit: profile.favoriteIds.length,
        }).catch(() => null);
        const byId = new Map((page?.items || []).map((item) => [item.imdbId, item]));
        setTitles(profile.favoriteIds.map((id) => byId.get(id)).filter((item): item is IndexedCatalogItem => !!item));
      } else {
        setTitles([]);
      }
      setStatus('ready');
    });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    const next = query.trim();
    if (next.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void fetchCatalogPage({ q: next, limit: 12 })
        .then((page) => {
          if (!cancelled) setResults(page.items);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const toggleGenre = (genre: string) => {
    setFavoriteGenres((current) => {
      if (current.includes(genre)) return current.filter((item) => item !== genre);
      if (current.length >= GENRE_LIMIT) return current;
      return [...current, genre];
    });
  };

  const addTitle = (item: IndexedCatalogItem) => {
    setTitles((current) => {
      if (current.some((row) => row.imdbId === item.imdbId) || current.length >= TITLE_LIMIT) {
        return current;
      }
      return [...current, item];
    });
    setQuery('');
    setResults([]);
  };

  const removeTitle = (imdbId: string) => {
    setTitles((current) => current.filter((item) => item.imdbId !== imdbId));
  };

  const submit = () => {
    const nextName = name.trim();
    const nextAge = parseAge(age);
    if (nextName.length < 2) {
      setError(strings.profileNeedName);
      return;
    }
    if (nextAge == null) {
      setError(strings.profileNeedAge);
      return;
    }
    if (favoriteGenres.length < 1) {
      setError(strings.profileNeedGenre);
      return;
    }
    if (titles.length !== TITLE_LIMIT) {
      setError(strings.profileNeedTitles);
      return;
    }
    setStatus('saving');
    setError('');
    void saveUserProfile({
      name: nextName,
      age: nextAge,
      favoriteGenres,
      favoriteIds: titles.map((item) => item.imdbId),
    }).then((saved) => {
      if (!saved) {
        setStatus('ready');
        setError(strings.profileFailed);
        return;
      }
      setName(saved.name);
      setAge(saved.age ? String(saved.age) : '');
      setFavoriteGenres(saved.favoriteGenres);
      setStatus('saved');
    });
  };

  return {
    status,
    error,
    name,
    age,
    favoriteGenres,
    titles,
    query,
    results,
    searching,
    genres,
    setName,
    setAge,
    toggleGenre,
    setQuery,
    addTitle,
    removeTitle,
    submit,
    reload,
  };
}
