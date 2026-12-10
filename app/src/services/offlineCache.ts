import AsyncStorage from '@react-native-async-storage/async-storage';
import { BeerDexResponse, MeProfileResponse } from '../types/api';

const ME_CACHE_KEY = 'beerdex_cache_me_v1';
const LEGACY_DEX_CACHE_KEY = 'beerdex_cache_v1';
const DEX_CACHE_PREFIX = 'beerdex_cache_dex_v2_';

interface CachedEnvelope<T> {
  payload: T;
  cachedAt: string;
}

export async function saveCachedProfile(profile: MeProfileResponse): Promise<void> {
  try {
    const entry: CachedEnvelope<MeProfileResponse> = {
      payload: profile,
      cachedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(ME_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignorar errores de cuota de almacenamiento local
  }
}

export async function loadCachedProfile(): Promise<{
  profile: MeProfileResponse;
  cachedAt: string;
} | null> {
  try {
    const raw = await AsyncStorage.getItem(ME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedEnvelope<MeProfileResponse>>;
    if (!parsed?.payload?.user?.id) return null;
    return {
      profile: parsed.payload,
      cachedAt:
        typeof parsed.cachedAt === 'string'
          ? parsed.cachedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveCachedBeerDex(
  userId: string,
  dex: BeerDexResponse
): Promise<void> {
  try {
    const entry: CachedEnvelope<BeerDexResponse> = {
      payload: dex,
      cachedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(`${DEX_CACHE_PREFIX}${userId}`, JSON.stringify(entry));
  } catch {
    // Ignorar errores de almacenamiento local
  }
}

export async function loadCachedBeerDex(
  userId: string
): Promise<{ dex: BeerDexResponse; cachedAt: string } | null> {
  try {
    const raw = await AsyncStorage.getItem(`${DEX_CACHE_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedEnvelope<BeerDexResponse>>;
      if (parsed?.payload?.brands && parsed?.payload?.global) {
        return {
          dex: parsed.payload,
          cachedAt:
            typeof parsed.cachedAt === 'string'
              ? parsed.cachedAt
              : new Date().toISOString(),
        };
      }
    }

    const legacyRaw = await AsyncStorage.getItem(LEGACY_DEX_CACHE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as BeerDexResponse;
      if (legacy?.brands && legacy?.global) {
        return {
          dex: legacy,
          cachedAt: new Date().toISOString(),
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearOfflineCaches(userId?: string | null): Promise<void> {
  const keys = [ME_CACHE_KEY, LEGACY_DEX_CACHE_KEY];
  if (userId) {
    keys.push(`${DEX_CACHE_PREFIX}${userId}`);
  }
  await Promise.all(keys.map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}
