import {
  AchievementsResponse,
  ActivityFeedItem,
  AdminSuggestionItem,
  AuthResponse,
  BarcodeLookupResponse,
  BeerDexAtlasResponse,
  BeerDexResponse,
  BeerFormat,
  BeerSuggestionItem,
  CheerReaction,
  CollectorHighlightsResponse,
  CollectorStatsResponse,
  FeedCommentItem,
  FeedCommentsResponse,
  FeedLikeToggleResponse,
  FriendFeedResponse,
  FriendItem,
  FriendRankingEntry,
  FriendRequestsResponse,
  FriendUserSummary,
  LegalPoliciesResponse,
  MeProfileResponse,
  NewlyUnlockedItem,
  PublicProfileResponse,
  RegisterBeerResponse,
  RelicUpgradeResponse,
  ShopBuyResponse,
  ShopItemType,
  ShopResponse,
  TabernaDetailResponse,
  TabernaExploreItem,
  TabernaMissionDto,
  TabernaRankingResponse,
  TabernaRequestItem,
  TabernaScanResponse,
  TabernaSummary,
  TabernaVisibility,
  TabernaWallMessage,
  UserSearchItem,
} from '../types/api';
import { Platform } from 'react-native';
import {
  clearTokens,
  consumeLegacyWebRefreshToken,
  getTokens,
  setTokens,
} from './tokenStorage';

function resolveRawApiUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location?.hostname?.endsWith('.vercel.app')
  ) {
    return '/api';
  }
  const configured = (process.env.EXPO_PUBLIC_API_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (
    typeof window !== 'undefined' &&
    window.location?.hostname &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    return '/api';
  }
  return 'http://localhost:3001/api';
}

const RAW_API_URL = resolveRawApiUrl();

export const API_BASE_URL = RAW_API_URL;
export const API_ORIGIN = RAW_API_URL.replace(/\/api$/, '');

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('//')) return '';
  if (trimmed.startsWith('/')) {
    return `${API_ORIGIN}${trimmed}`;
  }
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    /^file:\/\//i.test(trimmed) ||
    /^content:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return '';
}

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;

  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function isNetworkOrServerError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0 || err.status >= 500 || Boolean(err.data?.networkError);
  }
  return err instanceof Error;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;
const AI_REQUEST_TIMEOUT_MS = 25_000;
const REFRESH_TIMEOUT_MS = 10_000;

type RefreshOutcome =
  | { status: 'ok'; accessToken: string }
  | { status: 'invalid' }
  | { status: 'network_error' };

let refreshInFlight: Promise<RefreshOutcome> | null = null;
let authSessionEpoch = 0;
let onUnauthorizedCallback: (() => void) | null = null;

export function invalidateAuthSession(): void {
  authSessionEpoch += 1;
  refreshInFlight = null;
}

export function setOnUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      ...(Platform.OS === 'web' ? { credentials: 'include' as RequestCredentials } : {}),
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (typeof err === 'object' && err !== null && 'name' in err && (err as { name?: unknown }).name === 'AbortError');
    if (isAbort) {
      throw new ApiError(0, 'Tiempo de espera agotado al conectar con el servidor.', {
        networkError: true,
        timeout: true,
      });
    }
    throw new ApiError(0, 'No se pudo conectar con el servidor. Comprueba tu conexión.', {
      networkError: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function performRefresh(): Promise<RefreshOutcome> {
  const epoch = authSessionEpoch;
  const isWeb = Platform.OS === 'web';
  const legacyWebRefresh = isWeb ? consumeLegacyWebRefreshToken() : null;
  const { refreshToken } = isWeb ? { refreshToken: legacyWebRefresh } : await getTokens();

  if (!isWeb && !refreshToken) {
    if (epoch === authSessionEpoch) {
      await clearTokens();
      onUnauthorizedCallback?.();
    }
    return { status: 'invalid' };
  }

  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/auth/refresh`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(isWeb ? { 'X-Auth-Transport': 'cookie' } : {}),
        },
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      },
      REFRESH_TIMEOUT_MS
    );
    if (epoch !== authSessionEpoch) {
      return { status: 'invalid' };
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      if (epoch === authSessionEpoch) {
        await clearTokens();
        onUnauthorizedCallback?.();
      }
      return { status: 'invalid' };
    }
    if (!res.ok) {
      return { status: 'network_error' };
    }
    const data = (await res.json()) as { accessToken: string; refreshToken?: string };
    if (epoch !== authSessionEpoch) {
      return { status: 'invalid' };
    }
    await setTokens(data.accessToken, data.refreshToken ?? null);
    return { status: 'ok', accessToken: data.accessToken };
  } catch {
    return { status: 'network_error' };
  }
}

async function refreshAccessToken(): Promise<RefreshOutcome> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    auth?: boolean;
    retryOn401?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    headers: extraHeaders,
    auth = true,
    retryOn401 = true,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = options;

  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  if (!isFormData && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const { accessToken } = await getTokens();
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
  }

  const res = await fetchWithTimeout(
    `${API_BASE_URL}${path}`,
    {
      method,
      headers,
      body: isFormData ? (body as FormData) : body !== undefined ? JSON.stringify(body) : undefined,
    },
    timeoutMs
  );

  if (res.status === 401 && auth && retryOn401) {
    const refreshOutcome = await refreshAccessToken();
    if (refreshOutcome.status === 'ok') {
      return request<T>(path, { method, body, auth, retryOn401: false, timeoutMs });
    }
    if (refreshOutcome.status === 'network_error') {
      throw new ApiError(0, 'No se pudo renovar la sesión por un problema de red.', {
        networkError: true,
      });
    }
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const message =
      typeof parsed.error === 'string'
        ? parsed.error
        : `Error de servidor (${res.status})`;
    throw new ApiError(res.status, message, parsed);
  }

  return parsed as unknown as T;
}

export const legalApi = {
  getPolicies() {
    return request<LegalPoliciesResponse>('/legal/policies', {
      auth: false,
    });
  },
};

export const authApi = {
  requestRegisterCode(payload: {
    email: string;
    username: string;
    password: string;
    acceptedLegalVersion: string;
    isAdultConfirmed: boolean;
  }) {
    return request<{
      ok: boolean;
      sent: boolean;
      verificationId: string;
      email: string;
      expiresInSeconds: number;
      message: string;
      devCode?: string;
    }>('/auth/register/request-code', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },
  register(payload: {
    email: string;
    username: string;
    password: string;
    verificationCode: string;
    verificationId?: string;
    acceptedLegalVersion: string;
    isAdultConfirmed: boolean;
  }) {
    return request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: payload,
      headers: Platform.OS === 'web' ? { 'X-Auth-Transport': 'cookie' } : undefined,
      auth: false,
    });
  },
  login(payload: { username: string; password: string }) {
    return request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: payload,
      headers: Platform.OS === 'web' ? { 'X-Auth-Transport': 'cookie' } : undefined,
      auth: false,
    });
  },
  logout(refreshToken: string | null) {
    return request<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: { refreshToken },
      headers: Platform.OS === 'web' ? { 'X-Auth-Transport': 'cookie' } : undefined,
      auth: false,
    });
  },
  forgotPassword(email: string) {
    return request<{
      ok: boolean;
      message: string;
      devResetCode?: string;
      devUsername?: string;
    }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
      auth: false,
    });
  },
  resetPassword(payload: { token: string; newPassword: string }) {
    return request<{ ok: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },
};

export const meApi = {
  getProfile() {
    return request<MeProfileResponse>('/me');
  },
  getStats() {
    return request<CollectorStatsResponse>('/me/stats');
  },
  getHighlights() {
    return request<CollectorHighlightsResponse>('/me/highlights');
  },
  equip(payload: {
    equippedIconId?: number;
    equippedTitleId?: number;
    equippedFrameId?: number;
    equippedCardStyleId?: number;
    equippedColorThemeId?: number;
    showcaseSlot1Id?: number | null;
    showcaseSlot2Id?: number | null;
    showcaseSlot3Id?: number | null;
  }) {
    return request<MeProfileResponse>('/me', {
      method: 'PATCH',
      body: payload,
    });
  },
  changePassword(payload: { currentPassword: string; newPassword: string }) {
    return request<{ ok: boolean; message: string }>('/me/password', {
      method: 'PATCH',
      body: payload,
    });
  },
  requestEmailVerification(email: string) {
    return request<{
      ok: boolean;
      sent: boolean;
      verificationId: string;
      email: string;
      expiresInSeconds: number;
      message: string;
      devCode?: string;
    }>('/me/email-verification/request', {
      method: 'POST',
      body: { email },
    });
  },
  confirmEmailVerification(payload: {
    email: string;
    code: string;
    verificationId?: string;
  }) {
    return request<MeProfileResponse & { ok: boolean; message: string }>(
      '/me/email-verification/confirm',
      {
        method: 'POST',
        body: payload,
      }
    );
  },
  acceptLegal(payload: { version: string; isAdultConfirmed: boolean }) {
    return request<MeProfileResponse & { ok: boolean; acceptedLegalVersion: string }>(
      '/me/accept-legal',
      {
        method: 'POST',
        body: payload,
      }
    );
  },
  deleteAccount(password: string) {
    return request<{ ok: boolean }>('/me', {
      method: 'DELETE',
      body: { password },
    });
  },
};

export const beerdexApi = {
  getDex() {
    return request<BeerDexResponse>('/beerdex');
  },
  getAtlas() {
    return request<BeerDexAtlasResponse>('/beerdex/atlas');
  },
  updateNote(beerId: number, tastingNotes: string | null) {
    return request<{ beerId: number; tastingNotes: string | null }>(
      `/beerdex/${beerId}/note`,
      {
        method: 'PATCH',
        body: { tastingNotes },
      }
    );
  },
  lookupBarcode(code: string) {
    return request<BarcodeLookupResponse>(
      `/beers/barcode/${encodeURIComponent(code.trim())}`
    );
  },
  verifyScan(payload: { code: string; frameBase64: string }) {
    return request<BarcodeLookupResponse>('/beers/verify-scan', {
      method: 'POST',
      body: payload,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    });
  },
  registerBeer(payload: {
    beerId: number;
    rating: number;
    photoBase64?: string;
    photoUri?: string;
    tastingNotes?: string | null;
    clientRequestId?: string;
    capturedAt?: string;
    scannedViaPack?: boolean;
    scanVerificationToken?: string;
  }) {
    if (payload.photoBase64) {
      return request<RegisterBeerResponse>('/beers/register', {
        method: 'POST',
        body: {
          beerId: payload.beerId,
          rating: payload.rating,
          photoBase64: payload.photoBase64,
          tastingNotes: payload.tastingNotes ?? undefined,
          clientRequestId: payload.clientRequestId,
          capturedAt: payload.capturedAt,
          scannedViaPack: Boolean(payload.scannedViaPack),
          scanVerificationToken: payload.scanVerificationToken,
        },
        timeoutMs: AI_REQUEST_TIMEOUT_MS,
      });
    }

    const formData = new FormData();
    formData.append('beerId', String(payload.beerId));
    formData.append('rating', String(payload.rating));
    if (payload.tastingNotes) {
      formData.append('tastingNotes', payload.tastingNotes);
    }
    if (payload.clientRequestId) {
      formData.append('clientRequestId', payload.clientRequestId);
    }
    if (payload.capturedAt) {
      formData.append('capturedAt', payload.capturedAt);
    }
    if (payload.scannedViaPack) {
      formData.append('scannedViaPack', 'true');
    }
    if (payload.scanVerificationToken) {
      formData.append('scanVerificationToken', payload.scanVerificationToken);
    }
    formData.append('photo', {
      uri: payload.photoUri,
      name: 'beer.jpg',
      type: 'image/jpeg',
    } as unknown as Blob);

    return request<RegisterBeerResponse>('/beers/register', {
      method: 'POST',
      body: formData,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    });
  },
  recordFlip(beerId: number) {
    return request<{ flipsReadCount: number; newlyUnlocked: NewlyUnlockedItem[] }>(
      `/beers/${beerId}/flip`,
      { method: 'POST' }
    );
  },
  createSuggestion(payload: {
    barcode: string;
    brandName: string;
    beerName: string;
    format: BeerFormat;
    notes?: string;
  }) {
    return request<{
      suggestion: BeerSuggestionItem;
      newlyUnlocked?: NewlyUnlockedItem[];
    }>('/beers/suggestions', {
      method: 'POST',
      body: payload,
    });
  },
  getMySuggestions() {
    return request<{ suggestions: BeerSuggestionItem[] }>('/beers/suggestions/mine');
  },
};

export const achievementsApi = {
  getAll() {
    return request<AchievementsResponse>('/achievements');
  },
};

export const shopApi = {
  getShop() {
    return request<ShopResponse>('/shop');
  },
  buy(payload: { itemType: ShopItemType; itemId: number }) {
    return request<ShopBuyResponse>('/shop/buy', {
      method: 'POST',
      body: payload,
    });
  },
  upgradeRelic(relicId: number) {
    return request<RelicUpgradeResponse>(`/shop/relics/${relicId}/upgrade`, {
      method: 'POST',
    });
  },
};

export const friendsApi = {
  getFriends() {
    return request<{ friends: FriendItem[]; ranking: FriendRankingEntry[] }>(
      '/friends'
    );
  },
  getFeed() {
    return request<FriendFeedResponse>('/friends/feed');
  },
  toggleFeedLike(userBeerId: string) {
    return request<FeedLikeToggleResponse>(
      `/friends/feed/${encodeURIComponent(userBeerId)}/like`,
      { method: 'POST' }
    );
  },
  getFeedComments(userBeerId: string) {
    return request<FeedCommentsResponse>(
      `/friends/feed/${encodeURIComponent(userBeerId)}/comments`
    );
  },
  addFeedComment(userBeerId: string, body: string) {
    return request<{ comment: FeedCommentItem; commentsCount: number }>(
      `/friends/feed/${encodeURIComponent(userBeerId)}/comments`,
      {
        method: 'POST',
        body: { body },
      }
    );
  },
  deleteFeedComment(userBeerId: string, commentId: string) {
    return request<{ ok: boolean; commentId: string; commentsCount: number }>(
      `/friends/feed/${encodeURIComponent(userBeerId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'DELETE',
      }
    );
  },
  getRequests() {
    return request<FriendRequestsResponse>('/friends/requests');
  },
  searchUsers(q: string) {
    return request<{ users: UserSearchItem[] }>(
      `/users/search?q=${encodeURIComponent(q.trim())}`
    );
  },
  sendRequest(username: string) {
    return request<{ friendship: { id: string } }>('/friends/request', {
      method: 'POST',
      body: { username },
    });
  },
  respondRequest(requestId: string, action: 'accept' | 'reject') {
    return request<{
      friendship: { id: string; status: string };
      newlyUnlocked: NewlyUnlockedItem[];
    }>(`/friends/request/${requestId}`, {
      method: 'PATCH',
      body: { action },
    });
  },
  removeFriend(friendshipId: string) {
    return request<{ ok: boolean }>(`/friends/${friendshipId}`, {
      method: 'DELETE',
    });
  },
  getUserProfile(userId: string) {
    return request<PublicProfileResponse>(`/users/${encodeURIComponent(userId)}/profile`);
  },
  getUserStats(userId: string) {
    return request<CollectorStatsResponse>(`/users/${encodeURIComponent(userId)}/stats`);
  },
};

export const tabernasApi = {
  getMine() {
    return request<{ tabernas: TabernaSummary[] }>('/tabernas');
  },
  explore(q = '') {
    const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return request<{ tabernas: TabernaExploreItem[] }>(`/tabernas/explore${query}`);
  },
  create(payload: {
    name: string;
    description: string;
    visibility: TabernaVisibility;
    minBeers: number;
  }) {
    return request<{
      taberna: TabernaSummary;
      newBalance: number;
      newlyUnlocked: NewlyUnlockedItem[];
    }>('/tabernas', {
      method: 'POST',
      body: payload,
    });
  },
  getDetail(tabernaId: string) {
    return request<TabernaDetailResponse>(`/tabernas/${tabernaId}`);
  },
  update(
    tabernaId: string,
    payload: {
      description?: string;
      visibility?: TabernaVisibility;
      minBeers?: number;
    }
  ) {
    return request<{ taberna: TabernaSummary }>(`/tabernas/${tabernaId}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  remove(tabernaId: string) {
    return request<{ ok: boolean }>(`/tabernas/${tabernaId}`, {
      method: 'DELETE',
    });
  },
  join(tabernaId: string) {
    return request<{
      joined: boolean;
      requested: boolean;
      requestId?: string;
      newlyUnlocked: NewlyUnlockedItem[];
    }>(`/tabernas/${tabernaId}/join`, {
      method: 'POST',
    });
  },
  leave(tabernaId: string) {
    return request<{
      ok: boolean;
      deletedTaberna: boolean;
      newLeaderId: string | null;
    }>(`/tabernas/${tabernaId}/leave`, {
      method: 'POST',
    });
  },
  getRequests(tabernaId: string) {
    return request<{ requests: TabernaRequestItem[] }>(`/tabernas/${tabernaId}/requests`);
  },
  acceptRequest(tabernaId: string, requestId: string) {
    return request<{ ok: boolean; status: 'accepted' }>(
      `/tabernas/${tabernaId}/requests/${requestId}/accept`,
      { method: 'POST' }
    );
  },
  rejectRequest(tabernaId: string, requestId: string) {
    return request<{ ok: boolean; status: 'rejected' }>(
      `/tabernas/${tabernaId}/requests/${requestId}/reject`,
      { method: 'POST' }
    );
  },
  kickMember(tabernaId: string, targetUserId: string) {
    return request<{ ok: boolean }>(`/tabernas/${tabernaId}/members/${targetUserId}`, {
      method: 'DELETE',
    });
  },
  getMission(tabernaId: string) {
    return request<{ mission: TabernaMissionDto }>(`/tabernas/${tabernaId}/mission`);
  },
  scan(
    tabernaId: string,
    payload: {
      code?: string;
      beerId?: number;
      frameBase64?: string;
      scanVerificationToken?: string;
    }
  ) {
    return request<TabernaScanResponse>(`/tabernas/${tabernaId}/scan`, {
      method: 'POST',
      body: payload,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
    });
  },
  getRanking(scope: 'global' | 'monthly' = 'global') {
    return request<TabernaRankingResponse>(`/tabernas/ranking?scope=${scope}`);
  },
  regenerateInviteCode(tabernaId: string) {
    return request<{ inviteCode: string }>(`/tabernas/${tabernaId}/invite-code/regenerate`, {
      method: 'POST',
    });
  },
  getMessages(tabernaId: string) {
    return request<{ messages: TabernaWallMessage[] }>(`/tabernas/${tabernaId}/messages`);
  },
  postMessage(tabernaId: string, message: string) {
    return request<{ message: TabernaWallMessage }>(`/tabernas/${tabernaId}/messages`, {
      method: 'POST',
      body: { message },
    });
  },
  deleteMessage(tabernaId: string, messageId: number) {
    return request<{ ok: boolean }>(`/tabernas/${tabernaId}/messages/${messageId}`, {
      method: 'DELETE',
    });
  },
  pinMessage(tabernaId: string, messageId: number) {
    return request<{ id: number; pinned: boolean }>(
      `/tabernas/${tabernaId}/messages/${messageId}/pin`,
      { method: 'PATCH' }
    );
  },
};

export const socialApi = {
  getFeed(scope: 'all' | 'friends' | 'tabernas' = 'all', limit = 30) {
    return request<{ items: ActivityFeedItem[] }>(
      `/feed?scope=${scope}&limit=${limit}`
    );
  },
  cheerEvent(eventId: number, reaction: CheerReaction = 'beer') {
    return request<{
      eventId: number;
      cheered: boolean;
      reaction: CheerReaction | null;
      cheersCount: number;
    }>(`/feed/${eventId}/cheer`, {
      method: 'POST',
      body: { reaction },
    });
  },
  regenerateFriendInviteCode() {
    return request<{ friendInviteCode: string }>('/me/invite-code/regenerate', {
      method: 'POST',
    });
  },
  getFriendInvite(code: string) {
    return request<{
      user: FriendUserSummary;
      relationshipStatus: 'self' | 'none' | 'pending' | 'accepted';
    }>(`/invites/friend/${encodeURIComponent(code)}`);
  },
  acceptFriendInvite(code: string) {
    return request<{
      ok: boolean;
      alreadyFriends: boolean;
      friendUsername: string;
      friendId: string;
      newlyUnlocked: NewlyUnlockedItem[];
    }>(`/invites/friend/${encodeURIComponent(code)}/accept`, {
      method: 'POST',
    });
  },
  getTabernaInvite(code: string) {
    return request<{ taberna: TabernaSummary }>(
      `/invites/taberna/${encodeURIComponent(code)}`
    );
  },
  joinTabernaInvite(code: string) {
    return request<{
      joined: boolean;
      tabernaId: string;
      tabernaName: string;
      newlyUnlocked: NewlyUnlockedItem[];
    }>(`/invites/taberna/${encodeURIComponent(code)}/join`, {
      method: 'POST',
    });
  },
  getVapidKey() {
    return request<{ configured: boolean; publicKey: string | null }>('/push/vapid-key');
  },
  subscribePush(sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    return request<{ ok: boolean; pushEnabled: boolean }>('/push/subscribe', {
      method: 'POST',
      body: sub,
    });
  },
  unsubscribePush(endpoint?: string) {
    return request<{ ok: boolean }>('/push/subscribe', {
      method: 'DELETE',
      body: endpoint ? { endpoint } : {},
    });
  },
  setPushEnabled(pushEnabled: boolean) {
    return request<{ ok: boolean; pushEnabled: boolean }>('/me/push-preferences', {
      method: 'PATCH',
      body: { pushEnabled },
    });
  },
};

export const adminApi = {
  getSuggestions(status: 'pending' | 'approved' | 'rejected' = 'pending') {
    return request<{ suggestions: AdminSuggestionItem[] }>(
      `/admin/suggestions?status=${status}`
    );
  },
  approveSuggestion(
    id: string,
    payload:
      | {
          mode: 'attach_to_beer';
          targetBeerId: number;
          isPack?: boolean;
          adminNotes?: string;
        }
      | {
          mode: 'create_beer';
          brandId?: number;
          brandName?: string;
          beerName: string;
          format: BeerFormat;
          style: string;
          abv: number;
          country: string;
          shortHistory: string;
          adminNotes?: string;
        }
  ) {
    return request<{
      suggestion: AdminSuggestionItem;
      resolvedBeerId: number;
      resolvedBeerName: string;
      rewardChapas: number;
    }>(`/admin/suggestions/${id}/approve`, {
      method: 'POST',
      body: payload,
    });
  },
  rejectSuggestion(id: string, adminNotes?: string) {
    return request<{ suggestion: AdminSuggestionItem }>(
      `/admin/suggestions/${id}/reject`,
      {
        method: 'POST',
        body: { adminNotes },
      }
    );
  },
};
