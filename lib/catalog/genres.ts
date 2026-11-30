/** TMDB English genre names, translated for display. Unknown names pass through. */
const GENRE_FA: Record<string, string> = {
  Action: 'اکشن',
  Adventure: 'ماجراجویی',
  Animation: 'انیمیشن',
  Comedy: 'کمدی',
  Crime: 'جنایی',
  Documentary: 'مستند',
  Drama: 'درام',
  Family: 'خانوادگی',
  Fantasy: 'فانتزی',
  History: 'تاریخی',
  Horror: 'ترسناک',
  Music: 'موسیقی',
  Mystery: 'معمایی',
  Romance: 'عاشقانه',
  'Science Fiction': 'علمی‌تخیلی',
  'TV Movie': 'تله‌فیلم',
  Thriller: 'هیجان‌انگیز',
  War: 'جنگی',
  Western: 'وسترن',
  'Action & Adventure': 'اکشن و ماجراجویی',
  Kids: 'کودکان',
  News: 'اخبار',
  Reality: 'واقع‌نما',
  'Sci-Fi & Fantasy': 'علمی‌تخیلی و فانتزی',
  Soap: 'ملودرام',
  Talk: 'گفتگو',
  'War & Politics': 'جنگ و سیاست',
};

export function persianGenre(name: string): string {
  const key = name.trim();
  return GENRE_FA[key] ?? key;
}
