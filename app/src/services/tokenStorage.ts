import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const ACCESS_TOKEN_KEY = 'beerdex_access_token';
const REFRESH_TOKEN_KEY = 'beerdex_refresh_token';
const AGE_VERIFIED_KEY = 'beerdex_age_verified';

let webMemoryAccessToken: string | null = null;

function clearLegacyWebStorage(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  }
}

export function consumeLegacyWebRefreshToken(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  const legacy = window.localStorage.getItem(REFRESH_TOKEN_KEY);
  clearLegacyWebStorage();
  return legacy && legacy.trim() ? legacy.trim() : null;
}

export async function getTokens(): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
}> {
  if (Platform.OS === 'web') {
    return { accessToken: webMemoryAccessToken, refreshToken: null };
  }
  const [accessToken, refreshToken] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
  ]);
  return { accessToken, refreshToken };
}

export async function setTokens(accessToken: string, refreshToken?: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    webMemoryAccessToken = accessToken;
    clearLegacyWebStorage();
    return;
  }
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken),
    refreshToken
      ? SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken)
      : SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}

export async function clearTokens(): Promise<void> {
  if (Platform.OS === 'web') {
    webMemoryAccessToken = null;
    clearLegacyWebStorage();
    return;
  }
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}

export async function getAgeVerified(): Promise<boolean> {
  const val = await AsyncStorage.getItem(AGE_VERIFIED_KEY);
  return val === 'true';
}

export async function setAgeVerified(): Promise<void> {
  await AsyncStorage.setItem(AGE_VERIFIED_KEY, 'true');
}
