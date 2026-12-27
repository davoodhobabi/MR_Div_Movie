export type UserProfile = {
  name: string;
  age: number | null;
  favoriteGenres: string[];
  favoriteIds: string[];
};

export type UserProfileInput = {
  name: string;
  age: number;
  favoriteGenres: string[];
  favoriteIds: string[];
};
