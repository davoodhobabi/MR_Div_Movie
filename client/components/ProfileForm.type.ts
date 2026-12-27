import type { IndexedCatalogItem } from '../lib/catalog/types';

export type ProfileFormStatus = 'loading' | 'ready' | 'saving' | 'saved' | 'error';

export type ProfileFormState = {
  status: ProfileFormStatus;
  error: string;
  name: string;
  age: string;
  favoriteGenres: string[];
  titles: IndexedCatalogItem[];
  query: string;
  results: IndexedCatalogItem[];
  searching: boolean;
  genres: string[];
  setName: (value: string) => void;
  setAge: (value: string) => void;
  toggleGenre: (value: string) => void;
  setQuery: (value: string) => void;
  addTitle: (item: IndexedCatalogItem) => void;
  removeTitle: (imdbId: string) => void;
  submit: () => void;
  reload: () => void;
};
