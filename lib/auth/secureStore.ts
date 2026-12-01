import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

async function readSecure(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return AsyncStorage.getItem(key);
  }
}

async function writeSecure(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
    await AsyncStorage.removeItem(key);
  } catch {
    await AsyncStorage.setItem(key, value);
  }
}

async function deleteSecure(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    /* fall through to async storage */
  }
  await AsyncStorage.removeItem(key);
}

export async function readSecret(key: string): Promise<string | null> {
  return readSecure(key);
}

export async function writeSecret(key: string, value: string): Promise<void> {
  await writeSecure(key, value);
}

export async function deleteSecret(key: string): Promise<void> {
  await deleteSecure(key);
}
