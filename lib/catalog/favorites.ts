import AsyncStorage from '@react-native-async-storage/async-storage';

const FAVORITES_KEY = 'dmovie.favorites.v1';

export async function forgetStoredFavorites(): Promise<void> {
  try {
    await AsyncStorage.removeItem(FAVORITES_KEY);
  } catch {
    return;
  }
}
