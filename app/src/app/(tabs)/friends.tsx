import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BeerPhoto } from '../../components/BeerPhoto';
import { PostCommentsModal } from '../../components/PostCommentsModal';
import { ProfileIcon } from '../../components/ProfileIcon';
import { QrCodeSvg } from '../../components/QrCodeSvg';
import { StarRating } from '../../components/StarRating';
import { useAppAlert } from '../../context/AlertContext';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { useAchievementToast } from '../../context/ToastContext';
import { friendsApi, resolveMediaUrl, socialApi } from '../../services/api';
import {
  DevicePushStatus,
  enableDeviceWebPush,
  getDevicePushStatus,
} from '../../services/pushClient';
import {
  COLORS,
  FONTS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';
import {
  ActivityFeedItem,
  BeerFormat,
  CheerReaction,
  FriendFeedPost,
  FriendItem,
  FriendRankingEntry,
  FriendRequestsResponse,
  UserSearchItem,
} from '../../types/api';

type FriendsTab = 'friends' | 'feed' | 'requests';
type FeedSubTab = 'latest' | 'activity';
type FeedScope = 'all' | 'friends' | 'tabernas';

const FORMAT_LABELS: Record<BeerFormat, string> = {
  lata: 'Lata',
  botellin: 'Botellín',
  litrona: 'Litrona',
};

const CHEER_REACTIONS: Array<{ key: CheerReaction; emoji: string; label: string }> = [
  { key: 'beer', emoji: '🍻', label: 'Brindis' },
  { key: 'fire', emoji: '🔥', label: 'Brutal' },
  { key: 'crown', emoji: '👑', label: 'Leyenda' },
];

function formatActivityText(item: ActivityFeedItem): { headline: string; detail?: string } {
  const p = item.payload || {};
  const beerName = typeof p.beerName === 'string' ? p.beerName : 'una cerveza';
  const brandName = typeof p.brandName === 'string' ? p.brandName : '';
  const achName = typeof p.achievementName === 'string' ? p.achievementName : 'un logro';
  const tabName = typeof p.tabernaName === 'string' ? p.tabernaName : 'su Taberna';
  switch (item.eventType) {
    case 'beer_five_star':
      return {
        headline: `dio 5 ★ a ${beerName}`,
        detail: brandName || undefined,
      };
    case 'brand_completed':
      return {
        headline: `completó la casa ${brandName}`,
        detail: typeof p.totalBeers === 'number' ? `${p.totalBeers} referencias` : undefined,
      };
    case 'achievement_unlocked':
      return {
        headline: `desbloqueó «${achName}»`,
        detail:
          typeof p.rewardChapas === 'number' && p.rewardChapas > 0
            ? `+${p.rewardChapas} Chapas`
            : undefined,
      };
    case 'taberna_milestone':
      return {
        headline: `completó la misión de ${tabName}`,
        detail: typeof p.missionTitle === 'string' ? p.missionTitle : undefined,
      };
    case 'taberna_level_up':
      return {
        headline: `subió ${tabName} al nivel ${p.newLevel ?? ''}`.trim(),
        detail: typeof p.points === 'number' ? `${p.points} pts totales` : undefined,
      };
    default:
      return {
        headline: `registró ${beerName}`,
        detail: brandName || undefined,
      };
  }
}

function formatShortRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min}m`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `hace ${hours}h`;
  const days = Math.floor(hours / 24);
  return `hace ${days}d`;
}

export default function FriendsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { user, meProfile, refreshMe } = useAuth();
  const theme = useAppTheme();
  const { showAlert, showConfirm } = useAppAlert();
  const { showAchievements } = useAchievementToast();

  const [tab, setTab] = useState<FriendsTab>(
    params.tab === 'feed' || params.tab === 'activity'
      ? 'feed'
      : params.tab === 'requests'
        ? 'requests'
        : 'friends'
  );
  const [feedSubTab, setFeedSubTab] = useState<FeedSubTab>('latest');
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [ranking, setRanking] = useState<FriendRankingEntry[]>([]);
  const [requests, setRequests] = useState<FriendRequestsResponse>({
    received: [],
    sent: [],
  });
  const [friendPosts, setFriendPosts] = useState<FriendFeedPost[]>([]);
  const [zoomPost, setZoomPost] = useState<FriendFeedPost | null>(null);
  const [commentsPost, setCommentsPost] = useState<FriendFeedPost | null>(null);
  const [likeBusyIds, setLikeBusyIds] = useState<Record<string, boolean>>({});
  const [feedItems, setFeedItems] = useState<ActivityFeedItem[]>([]);
  const [feedScope, setFeedScope] = useState<FeedScope>('all');
  const [cheerBusyId, setCheerBusyId] = useState<number | null>(null);
  const [qrModalVisible, setQrModalVisible] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState<DevicePushStatus | null>(null);
  const [pushBannerDismissed, setPushBannerDismissed] = useState(false);
  const [pushActivating, setPushActivating] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (params.tab === 'feed') {
      setTab('feed');
      setFeedSubTab('latest');
    } else if (params.tab === 'activity') {
      setTab('feed');
      setFeedSubTab('activity');
    } else if (params.tab === 'requests') {
      setTab('requests');
    }
  }, [params.tab]);

  const loadFeed = useCallback(async (scope: FeedScope) => {
    try {
      const res = await socialApi.getFeed(scope, 30);
      setFeedItems(res.items || []);
    } catch {
      // mantener última vista si falla la red
    }
  }, []);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const [friendsRes, reqRes, latestFeedRes, activityRes, devicePush] =
          await Promise.all([
            friendsApi.getFriends(),
            friendsApi.getRequests(),
            friendsApi.getFeed().catch(() => ({ posts: [] })),
            socialApi.getFeed(feedScope, 30).catch(() => ({ items: [] })),
            getDevicePushStatus(),
          ]);
        setFriends(friendsRes.friends);
        setRanking(friendsRes.ranking || []);
        setRequests(reqRes);
        setFriendPosts(latestFeedRes.posts || []);
        setFeedItems(activityRes.items || []);
        setPushStatus(devicePush);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [feedScope]
  );

  const handleEnablePushFromFeed = async () => {
    if (pushActivating) return;
    setPushActivating(true);
    try {
      const result = await enableDeviceWebPush();
      if (!result.ok) {
        showAlert(result.title, result.message);
        return;
      }
      await refreshMe({ force: true });
      const nextStatus = await getDevicePushStatus();
      setPushStatus(nextStatus);
      showAlert(
        '¡Notificaciones activadas!',
        'Te avisaremos al móvil cuando un amigo registre una nueva cerveza.'
      );
    } catch (err) {
      showAlert(
        'Error al activar Push',
        err instanceof Error ? err.message : 'No se pudieron activar las notificaciones.'
      );
    } finally {
      setPushActivating(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    setSearching(true);
    try {
      const res = await friendsApi.searchUsers(searchQuery.trim());
      setSearchResults(res.users);
      setHasSearched(true);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo buscar.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (username: string) => {
    try {
      await friendsApi.sendRequest(username);
      showAlert('Solicitud enviada', `Has enviado solicitud de amistad a ${username}.`);
      await Promise.all([loadData(), handleSearch()]);
    } catch (err) {
      showAlert('Aviso', err instanceof Error ? err.message : 'Error al enviar solicitud.');
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'reject') => {
    try {
      const res = await friendsApi.respondRequest(requestId, action);
      if (res.newlyUnlocked?.length) {
        showAchievements(res.newlyUnlocked);
        refreshMe();
      }
      await loadData();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo responder.');
    }
  };

  const handleDeleteFriend = (item: FriendItem) => {
    showConfirm(
      'Eliminar amigo',
      `¿Seguro que quieres eliminar a ${item.user.username} de tu lista de amigos?`,
      async () => {
        try {
          await friendsApi.removeFriend(item.friendshipId);
          await loadData();
        } catch (err) {
          showAlert(
            'Error',
            err instanceof Error ? err.message : 'No se pudo eliminar al amigo.'
          );
        }
      },
      { confirmText: 'Eliminar', destructive: true }
    );
  };

  const receivedCount = requests.received.length;
  const inviteCode = meProfile?.user.friendInviteCode || user?.friendInviteCode || '';
  const originUrl =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.origin
      : 'https://beerdex-app-sigma.vercel.app';
  const inviteUrl = inviteCode ? `${originUrl}/invite/friend/${inviteCode}` : '';

  const handleTogglePostLike = async (post: FriendFeedPost) => {
    const id = post.userBeerId;
    if (likeBusyIds[id]) return;

    const prevLiked = post.likedByMe;
    const prevCount = post.likesCount;
    const optimisticLiked = !prevLiked;
    const optimisticCount = Math.max(0, prevCount + (optimisticLiked ? 1 : -1));

    setLikeBusyIds((prev) => ({ ...prev, [id]: true }));
    setFriendPosts((prev) =>
      prev.map((p) =>
        p.userBeerId === id
          ? { ...p, likedByMe: optimisticLiked, likesCount: optimisticCount }
          : p
      )
    );

    try {
      const updated = await friendsApi.toggleFeedLike(id);
      setFriendPosts((prev) =>
        prev.map((p) =>
          p.userBeerId === id
            ? { ...p, likedByMe: updated.liked, likesCount: updated.likesCount }
            : p
        )
      );
    } catch (err) {
      setFriendPosts((prev) =>
        prev.map((p) =>
          p.userBeerId === id
            ? { ...p, likedByMe: prevLiked, likesCount: prevCount }
            : p
        )
      );
      showAlert(
        'Error',
        err instanceof Error ? err.message : 'No se pudo actualizar el corazón.'
      );
    } finally {
      setLikeBusyIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleCommentsCountChange = useCallback(
    (userBeerId: string, nextCount: number) => {
      setFriendPosts((prev) =>
        prev.map((p) =>
          p.userBeerId === userBeerId ? { ...p, commentsCount: nextCount } : p
        )
      );
    },
    []
  );

  const handleToggleCheer = async (eventId: number, reaction: CheerReaction) => {
    if (cheerBusyId !== null) return;
    setCheerBusyId(eventId);
    try {
      const updated = await socialApi.cheerEvent(eventId, reaction);
      setFeedItems((prev) =>
        prev.map((ev) =>
          ev.id === eventId
            ? {
                ...ev,
                myReaction: updated.reaction,
                cheersCount: updated.cheersCount,
              }
            : ev
        )
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo enviar el brindis.');
    } finally {
      setCheerBusyId(null);
    }
  };

  const handleShareQr = async () => {
    if (!inviteUrl) return;
    if (Platform.OS === 'web') {
      try {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.clipboard?.writeText) {
          await nav.clipboard.writeText(inviteUrl);
          showAlert('Enlace copiado', inviteUrl);
          return;
        }
      } catch {
        // continuar al share
      }
    }
    try {
      await Share.share({
        message: `¡Únete a mis amigos en BeerDex! ${inviteUrl}`,
        url: inviteUrl,
      });
    } catch {
      showAlert('Tu enlace QR', inviteUrl);
    }
  };

  const handleRegenerateQr = async () => {
    if (regenBusy) return;
    setRegenBusy(true);
    try {
      await socialApi.regenerateFriendInviteCode();
      await refreshMe({ force: true });
      showAlert('QR renovado', 'Tu código anterior ha sido revocado.');
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo regenerar.');
    } finally {
      setRegenBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      {/* Selector segmentado superior + botón Mi QR */}
      <View style={styles.navbarWrap}>
        <View style={styles.navbarRow}>
          <View style={styles.navbarTrack}>
            <Pressable
              onPress={() => setTab('friends')}
              style={[styles.navTab, tab === 'friends' && styles.navTabActive]}
            >
              <Text
                style={[styles.navText, tab === 'friends' && styles.navTextActive]}
                numberOfLines={1}
              >
                Amigos ({friends.length})
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab('feed')}
              style={[styles.navTab, tab === 'feed' && styles.navTabActive]}
            >
              <Text
                style={[styles.navText, tab === 'feed' && styles.navTextActive]}
                numberOfLines={1}
              >
                Feed
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab('requests')}
              style={[styles.navTab, tab === 'requests' && styles.navTabActive]}
            >
              <View style={styles.navLabelRow}>
                <Text
                  style={[styles.navText, tab === 'requests' && styles.navTextActive]}
                  numberOfLines={1}
                >
                  Solicitudes
                </Text>
                {receivedCount > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{receivedCount}</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setQrModalVisible(true)}
            style={[styles.qrPillBtn, { borderColor: theme.border, backgroundColor: theme.tintBg }]}
            accessibilityLabel="Mi QR de amistad"
          >
            <Ionicons name="qr-code-outline" size={18} color={theme.bright} />
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.amber} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadData(true)}
              tintColor={COLORS.amber}
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {tab === 'friends' ? (
            <View style={styles.friendsStack}>
              {ranking.length > 0 ? (
                <LinearGradient
                  colors={GRADIENTS.hero}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[styles.rankingCard, SHADOWS.card]}
                >
                  <View style={styles.rankingHeader}>
                    <Ionicons name="podium" size={18} color={COLORS.amberBright} />
                    <Text style={styles.sectionTitle}>Ranking del Grupo</Text>
                  </View>
                  {ranking.map((r) => {
                    const medalColor =
                      r.rank === 1
                        ? '#FFD166'
                        : r.rank === 2
                        ? '#D6DCE5'
                        : r.rank === 3
                        ? '#D98F4E'
                        : COLORS.textSecondary;

                    return (
                      <Pressable
                        key={r.id}
                        onPress={() =>
                          r.isSelf
                            ? router.push('/profile')
                            : router.push(`/friend/${r.id}`)
                        }
                        style={[styles.rankRow, r.isSelf && styles.rankRowSelf]}
                      >
                        <View
                          style={[
                            styles.rankBadge,
                            r.rank <= 3 && { borderColor: medalColor },
                          ]}
                        >
                          <Text style={[styles.rankNum, { color: medalColor }]}>
                            #{r.rank}
                          </Text>
                        </View>
                        <ProfileIcon
                          imageUrl={r.equippedIcon.imageUrl}
                          size={38}
                          highlight={r.rank === 1}
                          frameCode={r.equippedFrame?.code}
                          frameMetadata={r.equippedFrame?.metadata}
                        />
                        <View style={styles.rankInfo}>
                          <Text style={styles.rankName} numberOfLines={1}>
                            {r.username}
                            {r.isSelf ? ' (Tú)' : ''}
                          </Text>
                          <Text style={styles.rankMeta}>
                            {r.achievementsUnlocked} logros
                          </Text>
                        </View>
                        <View style={styles.rankScorePill}>
                          <Text style={styles.rankScoreText}>
                            {r.beersCount}/{r.beersTotal}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </LinearGradient>
              ) : null}

              {friends.length === 0 ? (
                <LinearGradient
                  colors={GRADIENTS.card}
                  style={[styles.emptyCard, SHADOWS.card]}
                >
                  <Ionicons name="people-outline" size={44} color={COLORS.textMuted} />
                  <Text style={styles.emptyTitle}>Aún no tienes amigos</Text>
                  <Text style={styles.emptySub}>
                    Busca a tus colegas por su nombre de usuario en la pestaña Solicitudes para comparar vuestra BeerDex.
                  </Text>
                  <Pressable onPress={() => setTab('requests')}>
                    <LinearGradient
                      colors={GRADIENTS.amberBtn}
                      style={[styles.primaryBtn, SHADOWS.amberGlow]}
                    >
                      <Text style={styles.primaryBtnText}>Buscar amigos</Text>
                    </LinearGradient>
                  </Pressable>
                </LinearGradient>
              ) : (
                <View style={styles.list}>
                  {friends.map((item) => (
                    <LinearGradient
                      key={item.friendshipId}
                      colors={GRADIENTS.card}
                      style={[styles.friendCard, SHADOWS.card]}
                    >
                      <Pressable
                        onPress={() => router.push(`/friend/${item.user.id}`)}
                        style={styles.friendMain}
                      >
                        <ProfileIcon
                          imageUrl={item.user.equippedIcon.imageUrl}
                          size={50}
                          frameCode={item.user.equippedFrame?.code}
                          frameMetadata={item.user.equippedFrame?.metadata}
                        />
                        <View style={styles.friendInfo}>
                          <Text style={styles.friendName}>{item.user.username}</Text>
                          <Text style={styles.friendTitle}>
                            {item.user.equippedTitle.name}
                          </Text>
                          <Text style={styles.friendStats}>
                            {item.user.beersCount} / {item.user.beersTotal ?? 675} cervezas
                          </Text>
                        </View>
                      </Pressable>
                      <Pressable
                        onPress={() => handleDeleteFriend(item)}
                        style={styles.deleteBtn}
                        accessibilityLabel={`Eliminar a ${item.user.username}`}
                      >
                        <Ionicons name="trash-outline" size={19} color={COLORS.danger} />
                      </Pressable>
                    </LinearGradient>
                  ))}
                </View>
              )}
            </View>
          ) : tab === 'feed' ? (
            <View style={styles.friendsStack}>
              {/* Sub-selector: Últimas subidas vs Hitos y Brindis */}
              <View style={styles.subTabsRow}>
                <Pressable
                  onPress={() => setFeedSubTab('latest')}
                  style={[
                    styles.subTabBtn,
                    feedSubTab === 'latest' && {
                      backgroundColor: theme.tintBg,
                      borderColor: theme.bright,
                    },
                  ]}
                >
                  <Ionicons
                    name="camera-outline"
                    size={15}
                    color={feedSubTab === 'latest' ? theme.bright : COLORS.textSecondary}
                  />
                  <Text
                    style={[
                      styles.subTabText,
                      feedSubTab === 'latest' && { color: theme.bright, fontWeight: '800' },
                    ]}
                  >
                    Publicaciones
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setFeedSubTab('activity')}
                  style={[
                    styles.subTabBtn,
                    feedSubTab === 'activity' && {
                      backgroundColor: theme.tintBg,
                      borderColor: theme.bright,
                    },
                  ]}
                >
                  <Ionicons
                    name="sparkles-outline"
                    size={15}
                    color={feedSubTab === 'activity' ? theme.bright : COLORS.textSecondary}
                  />
                  <Text
                    style={[
                      styles.subTabText,
                      feedSubTab === 'activity' && { color: theme.bright, fontWeight: '800' },
                    ]}
                  >
                    Hitos y Brindis
                  </Text>
                </Pressable>
              </View>

              {/* Banner discreto para activar avisos push en el dispositivo */}
              {Platform.OS === 'web' &&
              !pushBannerDismissed &&
              pushStatus &&
              !pushStatus.hasActiveSubscription &&
              (pushStatus.supported || pushStatus.isIosBrowserNotStandalone) ? (
                <View style={[styles.pushPromoBanner, { borderColor: theme.border }]}>
                  <Ionicons name="notifications-outline" size={20} color={theme.bright} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pushPromoTitle}>
                      Avisos al instante de tus amigos
                    </Text>
                    <Text style={styles.pushPromoSub}>
                      {pushStatus.isIosBrowserNotStandalone
                        ? 'En iPhone: pulsa Compartir → Añadir a pantalla de inicio para recibir alertas cuando un amigo suba una cerveza.'
                        : 'Activa las notificaciones push para enterarte al momento cuando un amigo registre una cerveza.'}
                    </Text>
                  </View>
                  {!pushStatus.isIosBrowserNotStandalone ? (
                    <Pressable
                      onPress={() => void handleEnablePushFromFeed()}
                      disabled={pushActivating}
                      style={[
                        styles.pushPromoBtn,
                        { backgroundColor: theme.tintBg, borderColor: theme.bright },
                      ]}
                    >
                      {pushActivating ? (
                        <ActivityIndicator size="small" color={theme.bright} />
                      ) : (
                        <Text style={[styles.pushPromoBtnText, { color: theme.bright }]}>
                          Activar
                        </Text>
                      )}
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => setPushBannerDismissed(true)}
                    hitSlop={8}
                    style={styles.pushPromoClose}
                  >
                    <Ionicons name="close" size={16} color={COLORS.textMuted} />
                  </Pressable>
                </View>
              ) : null}

              {feedSubTab === 'latest' ? (
                friendPosts.length === 0 ? (
                  <LinearGradient colors={GRADIENTS.card} style={[styles.emptyCard, SHADOWS.card]}>
                    <Ionicons name="beer-outline" size={42} color={COLORS.textMuted} />
                    <Text style={styles.emptyTitle}>
                      {friends.length === 0
                        ? 'Aún no hay publicaciones en tu feed'
                        : 'Todavía no hay cervezas publicadas'}
                    </Text>
                    <Text style={styles.emptySub}>
                      {friends.length === 0
                        ? 'Escanea tu primera cerveza o añade amigos para ver aquí las últimas 5 publicaciones de cada uno.'
                        : 'En cuanto tú o alguno de tus amigos registréis una cerveza aparecerá aquí con foto, nota de cata, corazones y comentarios.'}
                    </Text>
                    {friends.length === 0 ? (
                      <Pressable onPress={() => setTab('requests')}>
                        <LinearGradient
                          colors={GRADIENTS.amberBtn}
                          style={[styles.primaryBtn, SHADOWS.amberGlow]}
                        >
                          <Text style={styles.primaryBtnText}>Buscar amigos</Text>
                        </LinearGradient>
                      </Pressable>
                    ) : null}
                  </LinearGradient>
                ) : (
                  <View style={styles.list}>
                    {friendPosts.map((post) => {
                      const photoUri = resolveMediaUrl(post.photoUrl);
                      return (
                        <LinearGradient
                          key={post.userBeerId}
                          colors={GRADIENTS.card}
                          style={[styles.postCard, SHADOWS.card]}
                        >
                          <Pressable
                            onPress={() =>
                              post.isOwnPost
                                ? router.push('/profile')
                                : router.push(`/friend/${post.user.id}`)
                            }
                            style={styles.postAuthorRow}
                          >
                            <ProfileIcon
                              imageUrl={post.user.equippedIcon.imageUrl}
                              size={42}
                              frameCode={post.user.equippedFrame?.code}
                              frameMetadata={post.user.equippedFrame?.metadata}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.postAuthorName} numberOfLines={1}>
                                {post.user.username}
                                {post.isOwnPost ? ' (Tú)' : ''}
                              </Text>
                              <Text style={styles.postAuthorMeta} numberOfLines={1}>
                                {formatShortRelativeDate(post.registeredAt)}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
                          </Pressable>

                          <Pressable
                            onPress={() => setZoomPost(post)}
                            style={styles.postPhotoWrap}
                          >
                            <BeerPhoto
                              uri={photoUri}
                              format={post.beer.format}
                              style={styles.postPhoto}
                              resizeMode="cover"
                            />
                            <View style={styles.postZoomBadge}>
                              <Ionicons name="expand-outline" size={14} color={COLORS.text} />
                            </View>
                          </Pressable>

                          <View style={styles.postBody}>
                            <View style={styles.postBrandRow}>
                              <Text style={[styles.postBrandName, { color: theme.bright }]} numberOfLines={1}>
                                {post.brand.name}
                              </Text>
                              <View style={styles.postFormatPill}>
                                <Text style={styles.postFormatText}>
                                  {FORMAT_LABELS[post.beer.format] ?? post.beer.format}
                                </Text>
                              </View>
                            </View>

                            <Text style={styles.postBeerName}>{post.beer.name}</Text>

                            <View style={styles.postRatingRow}>
                              <StarRating rating={post.rating} size={17} readonly />
                              <Text style={styles.postRatingText}>{post.rating}/5</Text>
                            </View>

                            {post.tastingNotes ? (
                              <View style={styles.postNoteBox}>
                                <Text style={styles.postNote}>“{post.tastingNotes}”</Text>
                              </View>
                            ) : null}

                            <View style={styles.postActionsRow}>
                              <Pressable
                                onPress={() => void handleTogglePostLike(post)}
                                disabled={Boolean(likeBusyIds[post.userBeerId])}
                                style={[
                                  styles.postActionBtn,
                                  post.likedByMe && styles.postActionBtnLiked,
                                ]}
                                accessibilityLabel={
                                  post.likedByMe ? 'Quitar corazón' : 'Dar corazón'
                                }
                              >
                                <Ionicons
                                  name={post.likedByMe ? 'heart' : 'heart-outline'}
                                  size={18}
                                  color={post.likedByMe ? '#FF5E7E' : COLORS.textSecondary}
                                />
                                <Text
                                  style={[
                                    styles.postActionCount,
                                    post.likedByMe && styles.postActionCountLiked,
                                  ]}
                                >
                                  {post.likesCount}
                                </Text>
                              </Pressable>

                              <Pressable
                                onPress={() => setCommentsPost(post)}
                                style={styles.postActionBtn}
                                accessibilityLabel="Ver y escribir comentarios"
                              >
                                <Ionicons
                                  name="chatbubble-outline"
                                  size={17}
                                  color={COLORS.textSecondary}
                                />
                                <Text style={styles.postActionCount}>
                                  {post.commentsCount}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        </LinearGradient>
                      );
                    })}
                  </View>
                )
              ) : (
                <>
                  <View style={styles.scopeRow}>
                    {(
                      [
                        { key: 'all', label: 'Todo' },
                        { key: 'friends', label: 'Amigos' },
                        { key: 'tabernas', label: 'Tabernas' },
                      ] as const
                    ).map((sc) => {
                      const active = feedScope === sc.key;
                      return (
                        <Pressable
                          key={sc.key}
                          onPress={() => {
                            setFeedScope(sc.key);
                            void loadFeed(sc.key);
                          }}
                          style={[
                            styles.scopeChip,
                            active && {
                              backgroundColor: theme.tintBg,
                              borderColor: theme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.scopeChipText,
                              active && { color: theme.bright, fontWeight: '800' },
                            ]}
                          >
                            {sc.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {feedItems.length === 0 ? (
                    <LinearGradient colors={GRADIENTS.card} style={[styles.emptyCard, SHADOWS.card]}>
                      <Ionicons name="sparkles-outline" size={40} color={COLORS.textMuted} />
                      <Text style={styles.emptyTitle}>Sin hitos recientes</Text>
                      <Text style={styles.emptySub}>
                        Cuando tus amigos o compañeros de Taberna logren hitos (5★, logros o Tabernas) aparecerán aquí para brindar con ellos.
                      </Text>
                    </LinearGradient>
                  ) : (
                    <View style={styles.list}>
                      {feedItems.map((ev) => {
                        const copy = formatActivityText(ev);
                        return (
                          <LinearGradient
                            key={ev.id}
                            colors={GRADIENTS.card}
                            style={[styles.feedCard, SHADOWS.card]}
                          >
                            <View style={styles.feedTopRow}>
                              <ProfileIcon imageUrl={ev.actor.iconUrl} size={40} />
                              <View style={{ flex: 1 }}>
                                <Text style={styles.feedLine}>
                                  <Text style={styles.feedUsername}>{ev.actor.username} </Text>
                                  {copy.headline}
                                </Text>
                                <Text style={styles.feedMeta}>
                                  {formatShortRelativeDate(ev.createdAt)}
                                  {copy.detail ? ` · ${copy.detail}` : ''}
                                </Text>
                              </View>
                            </View>
                            <View style={styles.cheersRow}>
                              {CHEER_REACTIONS.map((rx) => {
                                const active = ev.myReaction === rx.key;
                                return (
                                  <Pressable
                                    key={rx.key}
                                    disabled={cheerBusyId === ev.id}
                                    onPress={() => void handleToggleCheer(ev.id, rx.key)}
                                    style={[
                                      styles.cheerBtn,
                                      active && {
                                        backgroundColor: theme.tintBg,
                                        borderColor: theme.border,
                                      },
                                    ]}
                                  >
                                    <Text style={styles.cheerEmoji}>{rx.emoji}</Text>
                                    <Text
                                      style={[
                                        styles.cheerCount,
                                        active && { color: theme.bright, fontWeight: '900' },
                                      ]}
                                    >
                                      {rx.label}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                              {ev.cheersCount > 0 ? (
                                <View style={styles.cheerBtn}>
                                  <Text style={[styles.cheerCount, { color: theme.bright }]}>
                                    {ev.cheersCount} brindis
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          </LinearGradient>
                        );
                      })}
                    </View>
                  )}
                </>
              )}
            </View>
          ) : (
            <View style={styles.requestsWrap}>
              {/* Buscador por username */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.searchCard, SHADOWS.card]}
              >
                <Text style={styles.sectionTitle}>Buscar por username</Text>
                <View style={styles.searchRow}>
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Nombre de usuario..."
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="none"
                    onSubmitEditing={handleSearch}
                    style={styles.searchInput}
                  />
                  <Pressable onPress={handleSearch}>
                    <LinearGradient
                      colors={GRADIENTS.amberBtn}
                      style={styles.searchBtn}
                    >
                      {searching ? (
                        <ActivityIndicator size="small" color={COLORS.bg} />
                      ) : (
                        <Ionicons name="search" size={20} color={COLORS.bg} />
                      )}
                    </LinearGradient>
                  </Pressable>
                </View>

                {searchResults.length > 0 ? (
                  <View style={styles.searchResults}>
                    {searchResults.map((u) => (
                      <View key={u.id} style={styles.userRow}>
                        <ProfileIcon
                          imageUrl={u.equippedIcon.imageUrl}
                          size={42}
                          frameCode={u.equippedFrame?.code}
                          frameMetadata={u.equippedFrame?.metadata}
                        />
                        <View style={styles.userRowInfo}>
                          <Text style={styles.friendName}>{u.username}</Text>
                          <Text style={styles.friendTitle}>{u.equippedTitle.name}</Text>
                        </View>
                        {u.relationshipStatus === 'accepted' ? (
                          <Text style={styles.statusTag}>Amigo</Text>
                        ) : u.relationshipStatus === 'pending' ? (
                          <Text style={styles.statusTag}>
                            {u.relationshipDirection === 'sent' ? 'Pendiente' : 'Recibida'}
                          </Text>
                        ) : (
                          <Pressable onPress={() => handleSendRequest(u.username)}>
                            <LinearGradient colors={GRADIENTS.amberBtn} style={styles.addBtn}>
                              <Text style={styles.addBtnText}>Añadir</Text>
                            </LinearGradient>
                          </Pressable>
                        )}
                      </View>
                    ))}
                  </View>
                ) : hasSearched && !searching ? (
                  <Text style={styles.emptySmall}>
                    No se encontraron otros usuarios con ese nombre.
                  </Text>
                ) : null}
              </LinearGradient>

              {/* Solicitudes recibidas */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.sectionBox, SHADOWS.card]}
              >
                <Text style={styles.sectionTitle}>
                  Solicitudes recibidas ({requests.received.length})
                </Text>
                {requests.received.length === 0 ? (
                  <Text style={styles.emptySmall}>No tienes solicitudes pendientes.</Text>
                ) : (
                  requests.received.map((req) => (
                    <View key={req.id} style={styles.reqRow}>
                      <ProfileIcon
                        imageUrl={req.user.equippedIcon.imageUrl}
                        size={42}
                        frameCode={req.user.equippedFrame?.code}
                        frameMetadata={req.user.equippedFrame?.metadata}
                      />
                      <View style={styles.userRowInfo}>
                        <Text style={styles.friendName}>{req.user.username}</Text>
                        <Text style={styles.friendTitle}>{req.user.equippedTitle.name}</Text>
                      </View>
                      <View style={styles.reqActions}>
                        <Pressable onPress={() => handleRespond(req.id, 'accept')}>
                          <LinearGradient colors={GRADIENTS.amberBtn} style={styles.acceptBtn}>
                            <Text style={styles.acceptText}>Aceptar</Text>
                          </LinearGradient>
                        </Pressable>
                        <Pressable
                          onPress={() => handleRespond(req.id, 'reject')}
                          style={styles.rejectBtn}
                        >
                          <Text style={styles.rejectText}>Rechazar</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </LinearGradient>

              {/* Solicitudes enviadas */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.sectionBox, SHADOWS.card]}
              >
                <Text style={styles.sectionTitle}>
                  Solicitudes enviadas ({requests.sent.length})
                </Text>
                {requests.sent.length === 0 ? (
                  <Text style={styles.emptySmall}>No has enviado solicitudes pendientes.</Text>
                ) : (
                  requests.sent.map((req) => (
                    <View key={req.id} style={styles.reqRow}>
                      <ProfileIcon
                        imageUrl={req.user.equippedIcon.imageUrl}
                        size={40}
                        frameCode={req.user.equippedFrame?.code}
                        frameMetadata={req.user.equippedFrame?.metadata}
                      />
                      <View style={styles.userRowInfo}>
                        <Text style={styles.friendName}>{req.user.username}</Text>
                        <Text style={styles.friendTitle}>{req.user.equippedTitle.name}</Text>
                      </View>
                      <Text style={styles.statusTag}>Enviada</Text>
                    </View>
                  ))
                )}
              </LinearGradient>
            </View>
          )}
        </ScrollView>
      )}

      {/* Modal de zoom de foto del Feed */}
      <Modal
        visible={Boolean(zoomPost)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomPost(null)}
      >
        <Pressable style={styles.zoomBackdrop} onPress={() => setZoomPost(null)}>
          {zoomPost ? (
            <Pressable style={styles.zoomCard} onPress={(e) => e.stopPropagation()}>
              <View style={styles.zoomHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.postBrandName, { color: theme.bright }]}>
                    {zoomPost.brand.name}
                  </Text>
                  <Text style={styles.zoomTitle} numberOfLines={1}>
                    {zoomPost.beer.name}
                  </Text>
                </View>
                <Pressable onPress={() => setZoomPost(null)} style={styles.qrCloseBtn}>
                  <Ionicons name="close" size={20} color={COLORS.text} />
                </Pressable>
              </View>
              <BeerPhoto
                uri={resolveMediaUrl(zoomPost.photoUrl)}
                format={zoomPost.beer.format}
                style={styles.zoomImage}
                resizeMode="contain"
                allowRetry
              />
              <View style={styles.zoomFooter}>
                <View style={styles.zoomFooterTop}>
                  <Text style={styles.zoomAuthor}>Subida por {zoomPost.user.username}</Text>
                  <View style={styles.postRatingRow}>
                    <StarRating rating={zoomPost.rating} size={18} readonly />
                    <Text style={styles.postRatingText}>{zoomPost.rating}/5</Text>
                  </View>
                </View>
                {zoomPost.tastingNotes ? (
                  <Text style={styles.zoomNote}>“{zoomPost.tastingNotes}”</Text>
                ) : null}
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>

      <PostCommentsModal
        post={commentsPost}
        onClose={() => setCommentsPost(null)}
        onCommentsCountChange={handleCommentsCountChange}
      />

      {/* Modal Mi QR de Amistad */}
      <Modal
        visible={qrModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalVisible(false)}
      >
        <View style={styles.qrBackdrop}>
          <View style={[styles.qrCard, { borderColor: theme.border }, SHADOWS.card]}>
            <View style={styles.qrHeader}>
              <Text style={styles.qrTitle}>Tu QR de Amistad</Text>
              <Pressable onPress={() => setQrModalVisible(false)} style={styles.qrCloseBtn}>
                <Ionicons name="close" size={20} color={COLORS.text} />
              </Pressable>
            </View>
            <Text style={styles.qrSub}>
              Enséñalo o envía tu enlace para añadir amigos en segundos sin buscar por nick.
            </Text>
            {inviteUrl ? (
              <>
                <QrCodeSvg value={inviteUrl} size={172} />
                <Text style={styles.qrCodeLabel}>Código: {inviteCode}</Text>
                <View style={styles.qrActionsRow}>
                  <Pressable
                    onPress={() => void handleShareQr()}
                    style={[
                      styles.qrPrimaryBtn,
                      { backgroundColor: theme.tintBg, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name="share-social-outline" size={16} color={theme.bright} />
                    <Text style={[styles.qrPrimaryText, { color: theme.bright }]}>
                      Copiar / Compartir
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleRegenerateQr()}
                    disabled={regenBusy}
                    style={styles.qrSecondaryBtn}
                  >
                    {regenBusy ? (
                      <ActivityIndicator size="small" color={COLORS.textSecondary} />
                    ) : (
                      <Ionicons name="refresh-outline" size={16} color={COLORS.textSecondary} />
                    )}
                  </Pressable>
                </View>
              </>
            ) : (
              <Text style={styles.emptySmall}>Generando enlace de invitación...</Text>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  navbarWrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  navbarTrack: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    backgroundColor: '#120E0C',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    padding: 4,
    gap: 4,
  },
  navTab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.pill,
  },
  navTabActive: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
  },
  navLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  navTextActive: {
    color: COLORS.amberBright,
    fontWeight: '800',
  },
  badge: {
    backgroundColor: COLORS.amber,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  badgeText: {
    color: COLORS.bg,
    fontSize: 11,
    fontWeight: '900',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: SPACING.xxl,
  },
  emptyCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.md,
  },
  emptyTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '800',
  },
  emptySub: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  primaryBtn: {
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.xl,
    paddingVertical: 12,
    marginTop: SPACING.xs,
  },
  primaryBtnText: {
    color: COLORS.bg,
    fontWeight: '900',
    fontSize: 14,
  },
  list: {
    gap: SPACING.md,
  },
  friendCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  friendMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  friendInfo: {
    flex: 1,
    gap: 2,
  },
  friendName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '800',
  },
  friendTitle: {
    color: COLORS.amber,
    fontSize: 12,
    fontWeight: '700',
  },
  friendStats: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  deleteBtn: {
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  requestsWrap: {
    gap: SPACING.lg,
  },
  searchCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.amberBright,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '800',
  },
  searchRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    backgroundColor: 'rgba(12, 9, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 15,
  },
  searchBtn: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 16,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchResults: {
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: 4,
  },
  userRowInfo: {
    flex: 1,
  },
  addBtn: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addBtnText: {
    color: COLORS.bg,
    fontSize: 13,
    fontWeight: '900',
  },
  statusTag: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  sectionBox: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  emptySmall: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  reqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
  },
  reqActions: {
    flexDirection: 'row',
    gap: 6,
  },
  acceptBtn: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  acceptText: {
    color: COLORS.bg,
    fontSize: 12,
    fontWeight: '900',
  },
  rejectBtn: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rejectText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  friendsStack: {
    gap: SPACING.lg,
  },
  rankingCard: {
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  rankingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    backgroundColor: 'rgba(12, 9, 8, 0.52)',
    borderRadius: RADIUS.md + 2,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
  },
  rankRowSelf: {
    borderColor: COLORS.borderGold,
    backgroundColor: 'rgba(236, 161, 42, 0.1)',
  },
  rankBadge: {
    minWidth: 30,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
  },
  rankNum: {
    fontSize: 12.5,
    fontWeight: '900',
  },
  rankInfo: {
    flex: 1,
  },
  rankName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 14.5,
    fontWeight: '800',
  },
  rankMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  rankScorePill: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  rankScoreText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '900',
  },
  navbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qrPillBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  scopeChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  scopeChipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  feedCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.md,
    gap: SPACING.sm + 2,
  },
  feedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
  },
  feedLine: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 19,
  },
  feedUsername: {
    color: COLORS.text,
    fontWeight: '900',
  },
  feedMeta: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 2,
  },
  cheersRow: {
    flexDirection: 'row',
    gap: 8,
  },
  cheerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  cheerEmoji: {
    fontSize: 13,
  },
  cheerCount: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  qrBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  qrCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  qrHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qrTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '900',
  },
  qrCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  qrCodeLabel: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
  },
  qrActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  qrPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
  },
  qrPrimaryText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  qrSecondaryBtn: {
    width: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  subTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  subTabText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  pushPromoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: 'rgba(18, 14, 12, 0.9)',
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
  },
  pushPromoTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '800',
  },
  pushPromoSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  pushPromoBtn: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pushPromoBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  pushPromoClose: {
    padding: 4,
  },
  postCard: {
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  postAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
  },
  postAuthorName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 15.5,
    fontWeight: '800',
  },
  postAuthorMeta: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 1,
  },
  postPhotoWrap: {
    width: '100%',
    aspectRatio: 4 / 3,
    backgroundColor: '#0A0807',
    position: 'relative',
  },
  postPhoto: {
    width: '100%',
    height: '100%',
  },
  postZoomBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  postBody: {
    padding: SPACING.md,
    gap: 6,
  },
  postBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  postBrandName: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  postFormatPill: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  postFormatText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  postBeerName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '800',
  },
  postRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  postRatingText: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '900',
  },
  postNoteBox: {
    backgroundColor: 'rgba(12, 9, 8, 0.5)',
    borderLeftWidth: 2.5,
    borderLeftColor: COLORS.borderGold,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 4,
  },
  postNote: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
  },
  postActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  postActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  postActionBtnLiked: {
    backgroundColor: 'rgba(255, 94, 126, 0.14)',
    borderColor: 'rgba(255, 94, 126, 0.55)',
  },
  postActionCount: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '800',
  },
  postActionCountLiked: {
    color: '#FF7A95',
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  zoomCard: {
    width: '100%',
    maxWidth: 540,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  zoomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  zoomTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '800',
  },
  zoomImage: {
    width: '100%',
    height: 360,
    backgroundColor: '#050404',
  },
  zoomFooter: {
    gap: 8,
    padding: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  zoomFooterTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  zoomAuthor: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  zoomNote: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 19,
  },
});
