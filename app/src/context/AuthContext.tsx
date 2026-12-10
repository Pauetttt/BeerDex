import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  authApi,
  invalidateAuthSession,
  isNetworkOrServerError,
  meApi,
  setOnUnauthorizedHandler,
} from '../services/api';
import {
  clearOfflineCaches,
  loadCachedProfile,
  saveCachedProfile,
} from '../services/offlineCache';
import {
  clearTokens,
  getAgeVerified,
  getTokens,
  setAgeVerified,
  setTokens,
} from '../services/tokenStorage';
import { AuthUser, MeProfileResponse } from '../types/api';

const ME_STALE_TTL_MS = 8_000;

interface AuthContextValue {
  user: AuthUser | null;
  meProfile: MeProfileResponse | null;
  loading: boolean;
  startupError: string | null;
  offlineMode: boolean;
  offlineCachedAt: string | null;
  retryStartup: () => Promise<void>;
  ageVerified: boolean;
  confirmAge: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: (options?: { force?: boolean }) => Promise<MeProfileResponse | null>;
  applyMeProfile: (profile: MeProfileResponse) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [meProfile, setMeProfile] = useState<MeProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [offlineCachedAt, setOfflineCachedAt] = useState<string | null>(null);
  const [ageVerified, setAgeVerifiedState] = useState(false);
  const sessionGenRef = useRef(0);
  const isMountedRef = useRef(true);
  const meProfileRef = useRef<MeProfileResponse | null>(null);
  const lastFetchedAtRef = useRef(0);
  const inFlightRefreshRef = useRef<Promise<MeProfileResponse | null> | null>(null);

  const handleForcedLogout = useCallback(() => {
    const prevUserId = meProfileRef.current?.user.id;
    sessionGenRef.current += 1;
    meProfileRef.current = null;
    lastFetchedAtRef.current = 0;
    inFlightRefreshRef.current = null;
    setStartupError(null);
    setOfflineMode(false);
    setOfflineCachedAt(null);
    setUser(null);
    setMeProfile(null);
    void clearOfflineCaches(prevUserId);
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(handleForcedLogout);
    return () => setOnUnauthorizedHandler(null);
  }, [handleForcedLogout]);

  const refreshMe = useCallback(
    async (options?: { force?: boolean }): Promise<MeProfileResponse | null> => {
      const force = options?.force ?? true;
      if (
        !force &&
        meProfileRef.current &&
        Date.now() - lastFetchedAtRef.current < ME_STALE_TTL_MS
      ) {
        return meProfileRef.current;
      }
      if (!force && inFlightRefreshRef.current) {
        return inFlightRefreshRef.current;
      }

      const gen = sessionGenRef.current;
      const run = (async (): Promise<MeProfileResponse | null> => {
        const { accessToken, refreshToken } = await getTokens();
        if (!accessToken && !refreshToken) {
          return null;
        }
        try {
          const profile = await meApi.getProfile();
          if (sessionGenRef.current !== gen) {
            return null;
          }
          meProfileRef.current = profile;
          lastFetchedAtRef.current = Date.now();
          setMeProfile(profile);
          setUser(profile.user);
          setOfflineMode(false);
          setOfflineCachedAt(null);
          void saveCachedProfile(profile);
          return profile;
        } catch (err) {
          if (sessionGenRef.current === gen && isNetworkOrServerError(err) && meProfileRef.current) {
            setOfflineMode(true);
          }
          return null;
        }
      })();

      inFlightRefreshRef.current = run;
      try {
        return await run;
      } finally {
        if (inFlightRefreshRef.current === run) {
          inFlightRefreshRef.current = null;
        }
      }
    },
    []
  );

  const bootstrapSession = useCallback(async () => {
    const gen = sessionGenRef.current;
    setLoading(true);
    setStartupError(null);
    try {
      const [verified, tokens] = await Promise.all([getAgeVerified(), getTokens()]);
      if (!isMountedRef.current || sessionGenRef.current !== gen) return;
      setAgeVerifiedState(verified);
      if (tokens.accessToken || tokens.refreshToken) {
        try {
          const profile = await meApi.getProfile();
          if (!isMountedRef.current || sessionGenRef.current !== gen) return;
          meProfileRef.current = profile;
          lastFetchedAtRef.current = Date.now();
          setMeProfile(profile);
          setUser(profile.user);
          setStartupError(null);
          setOfflineMode(false);
          setOfflineCachedAt(null);
          void saveCachedProfile(profile);
        } catch (err) {
          if (!isMountedRef.current || sessionGenRef.current !== gen) return;
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            await clearTokens();
            await clearOfflineCaches();
          } else if (isNetworkOrServerError(err)) {
            const cached = await loadCachedProfile();
            if (!isMountedRef.current || sessionGenRef.current !== gen) return;
            if (cached) {
              meProfileRef.current = cached.profile;
              setMeProfile(cached.profile);
              setUser(cached.profile.user);
              setOfflineMode(true);
              setOfflineCachedAt(cached.cachedAt);
              setStartupError(null);
            } else {
              setStartupError(
                err instanceof Error && err.message
                  ? err.message
                  : 'No se pudo conectar con el servidor. Comprueba tu conexión.'
              );
            }
          } else {
            await clearTokens();
            await clearOfflineCaches();
          }
        }
      }
    } finally {
      if (isMountedRef.current && sessionGenRef.current === gen) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void bootstrapSession();
    return () => {
      isMountedRef.current = false;
    };
  }, [bootstrapSession]);

  const retryStartup = useCallback(async () => {
    await bootstrapSession();
  }, [bootstrapSession]);

  const confirmAge = useCallback(async () => {
    await setAgeVerified();
    setAgeVerifiedState(true);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      sessionGenRef.current += 1;
      meProfileRef.current = null;
      lastFetchedAtRef.current = 0;
      inFlightRefreshRef.current = null;
      setStartupError(null);
      setOfflineMode(false);
      setOfflineCachedAt(null);
      const gen = sessionGenRef.current;
      const res = await authApi.login({ username, password });
      if (sessionGenRef.current !== gen) return;
      await setTokens(res.accessToken, res.refreshToken);
      setUser(res.user);
      await refreshMe({ force: true });
    },
    [refreshMe]
  );

  const register = useCallback(
    async (email: string, username: string, password: string) => {
      sessionGenRef.current += 1;
      meProfileRef.current = null;
      lastFetchedAtRef.current = 0;
      inFlightRefreshRef.current = null;
      setStartupError(null);
      setOfflineMode(false);
      setOfflineCachedAt(null);
      const gen = sessionGenRef.current;
      const res = await authApi.register({ email, username, password });
      if (sessionGenRef.current !== gen) return;
      await setTokens(res.accessToken, res.refreshToken);
      setUser(res.user);
      await refreshMe({ force: true });
    },
    [refreshMe]
  );

  const logout = useCallback(async () => {
    const prevUserId = meProfileRef.current?.user.id;
    sessionGenRef.current += 1;
    meProfileRef.current = null;
    lastFetchedAtRef.current = 0;
    inFlightRefreshRef.current = null;
    setStartupError(null);
    setOfflineMode(false);
    setOfflineCachedAt(null);
    invalidateAuthSession();
    const { refreshToken } = await getTokens();
    await clearTokens();
    await clearOfflineCaches(prevUserId);
    setUser(null);
    setMeProfile(null);
    if (refreshToken) {
      void authApi.logout(refreshToken).catch(() => {});
    }
  }, []);

  const applyMeProfile = useCallback((profile: MeProfileResponse) => {
    meProfileRef.current = profile;
    lastFetchedAtRef.current = Date.now();
    setMeProfile(profile);
    setUser(profile.user);
    setOfflineMode(false);
    setOfflineCachedAt(null);
    void saveCachedProfile(profile);
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      meProfile,
      loading,
      startupError,
      offlineMode,
      offlineCachedAt,
      retryStartup,
      ageVerified,
      confirmAge,
      login,
      register,
      logout,
      refreshMe,
      applyMeProfile,
    }),
    [
      user,
      meProfile,
      loading,
      startupError,
      offlineMode,
      offlineCachedAt,
      retryStartup,
      ageVerified,
      confirmAge,
      login,
      register,
      logout,
      refreshMe,
      applyMeProfile,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
