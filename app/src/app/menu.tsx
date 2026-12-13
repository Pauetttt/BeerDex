import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { BrandLogo } from '../components/BrandLogo';
import { ChapaCoinIcon } from '../components/ChapaCoinIcon';
import { GlobalHeader } from '../components/GlobalHeader';
import { ProfileIcon } from '../components/ProfileIcon';
import { useAppAlert } from '../context/AlertContext';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { meApi, tabernasApi } from '../services/api';
import {
  clearOfflineQueue,
  getOfflineQueue,
  PendingOfflineScan,
  syncOfflineQueue,
} from '../services/offlineQueue';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../theme/tokens';
import { BeerFormat, CollectorHighlightsResponse } from '../types/api';

export default function MenuScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, meProfile, loading, offlineMode, refreshMe } = useAuth();
  const { showConfirm } = useAppAlert();
  const userId = user?.id ?? null;
  const theme = useAppTheme();
  const [myTabernasCount, setMyTabernasCount] = useState<number | null>(null);
  const [highlights, setHighlights] = useState<CollectorHighlightsResponse | null>(null);
  const [conquestTab, setConquestTab] = useState<'brand' | 'achievement'>('brand');
  const [conquestBrandIdx, setConquestBrandIdx] = useState(0);
  const [offlineItems, setOfflineItems] = useState<PendingOfflineScan[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const handleManualSync = useCallback(async () => {
    if (syncingQueue) return;
    setSyncingQueue(true);
    try {
      const outcome = await syncOfflineQueue({ manual: true });
      setOfflineItems(outcome.remaining);
      if (outcome.syncedCount > 0) {
        await refreshMe({ force: true });
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [refreshMe, syncingQueue]);

  useFocusEffect(
    useCallback(() => {
      if (userId) {
        refreshMe({ force: false });
        tabernasApi
          .getMine()
          .then((res) => setMyTabernasCount(res.tabernas.length))
          .catch(() => {});
        meApi
          .getHighlights()
          .then(setHighlights)
          .catch(() => {});
        getOfflineQueue()
          .then(async (items) => {
            setOfflineItems(items);
            const hasRetryable = items.some((q) => q.status !== 'failed');
            if (hasRetryable && !offlineMode) {
              setSyncingQueue(true);
              try {
                const outcome = await syncOfflineQueue({ manual: false });
                setOfflineItems(outcome.remaining);
                if (outcome.syncedCount > 0) {
                  await refreshMe({ force: true });
                }
              } finally {
                setSyncingQueue(false);
              }
            }
          })
          .catch(() => {});
      }
    }, [userId, refreshMe, offlineMode])
  );

  if (!loading && !user) {
    return <Redirect href="/auth/login" />;
  }

  const beersRegistered = meProfile?.stats.beersRegistered ?? 0;
  const beersTotal = meProfile?.stats.beersTotal ?? 675;
  const achUnlocked = meProfile?.stats.achievementsUnlocked ?? 0;
  const achTotal = meProfile?.stats.achievementsTotal ?? 200;
  const chapasBalance = user?.chapas ?? 0;
  const beersPct = beersTotal > 0 ? Math.min(100, Math.round((beersRegistered / beersTotal) * 100)) : 0;
  const achPct = achTotal > 0 ? Math.min(100, Math.round((achUnlocked / achTotal) * 100)) : 0;
  const relicsOwned = meProfile?.cosmetics.relics.filter((r) => r.unlocked).length ?? 0;
  const relicsTotal = meProfile?.cosmetics.relics.length ?? 16;
  const activeRelicsCount =
    meProfile?.activeRelicsSummary?.activeCount ??
    user?.showcaseRelics?.filter(Boolean).length ??
    0;
  const isTwoCol = width >= 620;

  const almostBrands = highlights?.almostCompletedBrands ?? [];
  const closestAch = highlights?.closestAchievement ?? null;
  const activeConquestTab: 'brand' | 'achievement' =
    conquestTab === 'brand' && almostBrands.length > 0
      ? 'brand'
      : closestAch
        ? 'achievement'
        : 'brand';
  const safeBrandIdx =
    almostBrands.length > 0
      ? ((conquestBrandIdx % almostBrands.length) + almostBrands.length) %
        almostBrands.length
      : 0;
  const activeBrand = almostBrands[safeBrandIdx] ?? null;

  return (
    <View style={styles.root}>
      <GlobalHeader />
      <ScrollView contentContainerStyle={styles.content}>
        <LinearGradient
          colors={GRADIENTS.hero}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.heroCard, { borderColor: theme.border }, SHADOWS.card]}
        >
          <View style={styles.heroTopRow}>
            <ProfileIcon
              imageUrl={user?.equippedIcon?.imageUrl}
              size={64}
              highlight
              frameCode={user?.equippedFrame?.code}
              frameMetadata={user?.equippedFrame?.metadata}
            />
            <View style={styles.heroTextCol}>
              <Text style={[styles.welcomeEyebrow, { color: theme.primary }]}>
                PANEL DE COLECCIONISTA
              </Text>
              <Text style={styles.welcomeTitle} numberOfLines={1}>
                ¡Salud, {user?.username || 'Cervecero'}!
              </Text>
              <View style={styles.badgesRow}>
                <View
                  style={[
                    styles.equippedTitleBadge,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="ribbon" size={12} color={theme.bright} />
                  <Text style={[styles.equippedTitleText, { color: theme.bright }]} numberOfLines={1}>
                    {user?.equippedTitle?.name || 'Cervecero Novato'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.equippedTitleBadge,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <ChapaCoinIcon size={13} />
                  <Text style={[styles.equippedTitleText, { color: theme.bright }]}>
                    {chapasBalance.toLocaleString('es-ES')} Chapas
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.miniBarsRow}>
            <View style={styles.miniBarCard}>
              <View style={styles.miniBarHeader}>
                <Text style={styles.miniBarLabel}>BEERDEX</Text>
                <Text style={[styles.miniBarVal, { color: theme.bright }]}>
                  {beersRegistered}/{beersTotal}
                </Text>
              </View>
              <View style={styles.miniTrack}>
                <LinearGradient
                  colors={theme.gradientBtn}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.miniFill, { width: `${beersPct}%` }]}
                />
              </View>
            </View>

            <View style={styles.miniBarCard}>
              <View style={styles.miniBarHeader}>
                <Text style={styles.miniBarLabel}>LOGROS</Text>
                <Text style={[styles.miniBarVal, { color: theme.bright }]}>
                  {achUnlocked}/{achTotal}
                </Text>
              </View>
              <View style={styles.miniTrack}>
                <LinearGradient
                  colors={theme.gradientBtn}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.miniFill, { width: `${achPct}%` }]}
                />
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => {
              if (user?.isVerificada === false && user?.verificationExpired) {
                showConfirm(
                  'Verificación obligatoria',
                  'Debes de verificar tu cuenta primero. Ves a ajustes -> perfil -> verificar correo',
                  () => router.push('/profile'),
                  { confirmText: 'Ir a Perfil', cancelText: 'Cerrar' }
                );
                return;
              }
              router.push('/scan');
            }}
            style={({ pressed }) => [styles.heroScanWrap, pressed && styles.pressed]}
          >
            <LinearGradient
              colors={theme.gradientBtn}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.heroScanBtn, SHADOWS.amberGlow]}
            >
              <Ionicons name="barcode-outline" size={21} color={COLORS.bg} />
              <Text style={styles.heroScanText}>Registrar Cerveza</Text>
            </LinearGradient>
          </Pressable>
        </LinearGradient>

        {offlineItems.length > 0 ? (
          <View style={styles.offlineQueueBanner}>
            <View style={styles.offlineQueueTop}>
              <Ionicons name="cloud-upload-outline" size={20} color={COLORS.amberBright} />
              <View style={{ flex: 1 }}>
                <Text style={styles.offlineQueueTitle}>
                  Cola sin conexión ({offlineItems.length}{' '}
                  {offlineItems.length === 1 ? 'registro pendiente' : 'registros pendientes'})
                </Text>
                <Text style={styles.offlineQueueSub}>
                  {(() => {
                    const failedItem = offlineItems.find((q) => q.status === 'failed');
                    if (failedItem) {
                      return failedItem.errorMessage
                        ? `Error al sincronizar: ${failedItem.errorMessage}`
                        : 'Algunos escaneos fallaron al validar. Puedes reintentar o descartarlos.';
                    }
                    return 'Se enviarán automáticamente cuando haya red disponible.';
                  })()}
                </Text>
              </View>
            </View>
            <View style={styles.offlineQueueActions}>
              <Pressable
                onPress={() => void handleManualSync()}
                disabled={syncingQueue}
                style={[styles.offlineSyncBtn, { borderColor: theme.border, backgroundColor: theme.tintBg }]}
              >
                {syncingQueue ? (
                  <ActivityIndicator size="small" color={theme.bright} />
                ) : (
                  <Text style={[styles.offlineSyncBtnText, { color: theme.bright }]}>
                    Sincronizar ahora
                  </Text>
                )}
              </Pressable>
              <Pressable
                onPress={() => {
                  void clearOfflineQueue().then(() => setOfflineItems([]));
                }}
                style={styles.offlineClearBtn}
              >
                <Text style={styles.offlineClearText}>Descartar</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {almostBrands.length > 0 || closestAch ? (
          <LinearGradient
            colors={GRADIENTS.card}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.conquestCard, { borderColor: theme.border }, SHADOWS.card]}
          >
            <View style={styles.conquestTopBar}>
              <View style={styles.conquestEyebrowWrap}>
                <Ionicons name="flag" size={14} color={theme.bright} />
                <Text style={[styles.conquestEyebrow, { color: theme.primary }]}>
                  PRÓXIMA CONQUISTA
                </Text>
              </View>

              {almostBrands.length > 0 && closestAch ? (
                <View style={styles.conquestTabsTrack}>
                  <Pressable
                    onPress={() => setConquestTab('brand')}
                    style={[
                      styles.conquestTabPill,
                      activeConquestTab === 'brand' && {
                        backgroundColor: theme.tintBg,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.conquestTabText,
                        activeConquestTab === 'brand' && {
                          color: theme.bright,
                          fontWeight: '900',
                        },
                      ]}
                    >
                      Marca
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setConquestTab('achievement')}
                    style={[
                      styles.conquestTabPill,
                      activeConquestTab === 'achievement' && {
                        backgroundColor: theme.tintBg,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.conquestTabText,
                        activeConquestTab === 'achievement' && {
                          color: theme.bright,
                          fontWeight: '900',
                        },
                      ]}
                    >
                      Logro
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            {activeConquestTab === 'brand' && activeBrand ? (
              <>
                <View style={styles.conquestHeader}>
                  <BrandLogo
                    logoUrl={activeBrand.logoUrl}
                    name={activeBrand.name}
                    size={46}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.conquestTitle} numberOfLines={1}>
                      {activeBrand.name}
                    </Text>
                    <Text style={styles.conquestSub} numberOfLines={2}>
                      {activeBrand.remaining === 1
                        ? 'Falta 1 cerveza para el 100 %'
                        : `Faltan ${activeBrand.remaining} cervezas para el 100 %`}
                    </Text>
                  </View>
                  <View style={styles.conquestBadgesCol}>
                    <View
                      style={[
                        styles.conquestPctBadge,
                        { borderColor: theme.border, backgroundColor: theme.tintBg },
                      ]}
                    >
                      <Text style={[styles.conquestPctText, { color: theme.bright }]}>
                        {activeBrand.registeredCount}/{activeBrand.totalCount}
                      </Text>
                    </View>
                    <View style={styles.conquestRewardPill}>
                      <Text style={styles.conquestRewardText}>+50 Chapas</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.conquestTrack}>
                  <LinearGradient
                    colors={theme.gradientBtn}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.conquestFill, { width: `${activeBrand.pct}%` }]}
                  />
                </View>

                {activeBrand.missingBeersSample.length > 0 ? (
                  <View style={styles.conquestMissingList}>
                    {activeBrand.missingBeersSample.map((b) => (
                      <View key={b.id} style={styles.conquestMissingItem}>
                        <Text style={styles.conquestMissingName} numberOfLines={1}>
                          • {b.name}
                        </Text>
                        <View style={styles.conquestFormatTag}>
                          <Text style={styles.conquestFormatText}>
                            {FORMAT_LABELS[b.format as BeerFormat] ?? b.format}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}

                <View style={styles.conquestFooterRow}>
                  {almostBrands.length > 1 ? (
                    <View style={styles.conquestPager}>
                      <Pressable
                        onPress={() => setConquestBrandIdx((idx) => idx - 1)}
                        style={styles.conquestPagerBtn}
                        accessibilityLabel="Marca anterior"
                      >
                        <Ionicons name="chevron-back" size={16} color={COLORS.text} />
                      </Pressable>
                      <Text style={styles.conquestPagerCount}>
                        {safeBrandIdx + 1}/{almostBrands.length}
                      </Text>
                      <Pressable
                        onPress={() => setConquestBrandIdx((idx) => idx + 1)}
                        style={styles.conquestPagerBtn}
                        accessibilityLabel="Siguiente marca"
                      >
                        <Ionicons name="chevron-forward" size={16} color={COLORS.text} />
                      </Pressable>
                    </View>
                  ) : (
                    <View />
                  )}

                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/(tabs)/beerdex',
                        params: {
                          brandId: String(activeBrand.brandId),
                          filter: 'locked',
                        },
                      })
                    }
                    style={[
                      styles.conquestActionBtn,
                      { borderColor: theme.border, backgroundColor: theme.tintBg },
                    ]}
                  >
                    <Text style={[styles.conquestActionText, { color: theme.bright }]}>
                      Ver marca en BeerDex
                    </Text>
                    <Ionicons name="arrow-forward" size={14} color={theme.bright} />
                  </Pressable>
                </View>
              </>
            ) : closestAch ? (
              <>
                <View style={styles.conquestHeader}>
                  <View
                    style={[
                      styles.conquestIconBox,
                      { borderColor: theme.border, backgroundColor: theme.tintBg },
                    ]}
                  >
                    <Ionicons name="trophy" size={21} color={theme.bright} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.conquestTitle} numberOfLines={1}>
                      {closestAch.name}
                    </Text>
                    <Text style={styles.conquestSub} numberOfLines={2}>
                      {closestAch.description}
                    </Text>
                  </View>
                  <View style={styles.conquestBadgesCol}>
                    <View
                      style={[
                        styles.conquestPctBadge,
                        { borderColor: theme.border, backgroundColor: theme.tintBg },
                      ]}
                    >
                      <Text style={[styles.conquestPctText, { color: theme.bright }]}>
                        {closestAch.currentProgress}/{closestAch.targetValue}
                      </Text>
                    </View>
                    {closestAch.rewardChapas > 0 ? (
                      <View style={styles.conquestRewardPill}>
                        <Text style={styles.conquestRewardText}>
                          +{closestAch.rewardChapas} Chapas
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <View style={styles.conquestTrack}>
                  <LinearGradient
                    colors={theme.gradientBtn}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.conquestFill, { width: `${closestAch.pct}%` }]}
                  />
                </View>

                <View style={[styles.conquestFooterRow, { justifyContent: 'flex-end' }]}>
                  <Pressable
                    onPress={() => router.push('/(tabs)/achievements')}
                    style={[
                      styles.conquestActionBtn,
                      { borderColor: theme.border, backgroundColor: theme.tintBg },
                    ]}
                  >
                    <Text style={[styles.conquestActionText, { color: theme.bright }]}>
                      Ver en Logros
                    </Text>
                    <Ionicons name="arrow-forward" size={14} color={theme.bright} />
                  </Pressable>
                </View>
              </>
            ) : null}
          </LinearGradient>
        ) : null}

        <View style={[styles.menuGrid, isTwoCol && styles.menuGridTwoCol]}>
          <Pressable
            onPress={() => router.push('/(tabs)/beerdex')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="beer" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>BeerDex</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Explora 100 marcas reales, gira fichas 3D y amplía tus fotos
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    {beersRegistered} / {beersTotal} registradas ({beersPct}%)
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/tabernas')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="shield-half" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>Tabernas</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Hermandades de hasta 10 jugadores, minijuegos mensuales y ranking
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    {myTabernasCount !== null
                      ? `${myTabernasCount} / 5 Tabernas`
                      : 'Multijugador mensual'}
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(tabs)/shop')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="storefront" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>La Bodega</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Canjea tus Chapas por cosméticos, marcos y reliquias
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    Saldo: {chapasBalance.toLocaleString('es-ES')} Chapas
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(tabs)/achievements')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="trophy" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>Logros</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Completa misiones y gana Chapas, títulos e iconos
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    {achUnlocked} / {achTotal} completados
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(tabs)/friends')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="people" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>Amigos</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Compite en el ranking del grupo y compara colecciones
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    Comunidad y vitrinas
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/treasury')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="diamond" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>Tesorería</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Mejora tus reliquias del Nv. 1 al Nv. 5 y multiplica tus Chapas
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    {relicsOwned} / {relicsTotal} reliquias · {activeRelicsCount}/3 activas
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => router.push('/atlas')}
            style={({ pressed }) => [
              isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={[styles.iconBox, { borderColor: theme.border }]}>
                <Ionicons name="globe" size={26} color={theme.bright} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>Atlas Cervecero</Text>
                <Text style={styles.cardDesc} numberOfLines={2}>
                  Explora tu progreso por los 20 países del catálogo mundial
                </Text>
                <View
                  style={[
                    styles.statPill,
                    { backgroundColor: theme.tintBg, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.statPillText, { color: theme.bright }]}>
                    Mapa y regiones
                  </Text>
                </View>
              </View>
              <View style={styles.chevronCircle}>
                <Ionicons name="chevron-forward" size={20} color={theme.bright} />
              </View>
            </LinearGradient>
          </Pressable>

          {meProfile?.user.isAdmin ? (
            <Pressable
              onPress={() => router.push('/admin/suggestions')}
              style={({ pressed }) => [
                isTwoCol ? styles.menuItemHalf : styles.menuItemFull,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={GRADIENTS.card}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.menuCard, { borderColor: theme.border }, SHADOWS.card]}
              >
                <View style={[styles.iconBox, { borderColor: theme.border }]}>
                  <Ionicons name="shield-checkmark" size={26} color={theme.bright} />
                </View>
                <View style={styles.cardBody}>
                  <Text style={styles.cardTitle}>Moderación Admin</Text>
                  <Text style={styles.cardDesc} numberOfLines={2}>
                    Revisa sugerencias de códigos EAN enviadas por la comunidad
                  </Text>
                  <View
                    style={[
                      styles.statPill,
                      { backgroundColor: theme.tintBg, borderColor: theme.border },
                    ]}
                  >
                    <Text style={[styles.statPillText, { color: theme.bright }]}>
                      Panel de catálogo
                    </Text>
                  </View>
                </View>
                <View style={styles.chevronCircle}>
                  <Ionicons name="chevron-forward" size={20} color={theme.bright} />
                </View>
              </LinearGradient>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.lg,
    paddingBottom: SPACING.xxl,
  },
  heroCard: {
    borderRadius: RADIUS.xl + 4,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    padding: SPACING.xl,
    gap: SPACING.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
  },
  heroTextCol: {
    flex: 1,
    gap: 4,
  },
  welcomeEyebrow: {
    color: COLORS.amber,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  welcomeTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 25,
    fontWeight: '900',
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  equippedTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  equippedTitleText: {
    color: COLORS.amberBright,
    fontSize: 11.5,
    fontWeight: '800',
  },
  miniBarsRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  miniBarCard: {
    flex: 1,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: 6,
  },
  miniBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  miniBarLabel: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  miniBarVal: {
    color: COLORS.amberBright,
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '900',
  },
  miniTrack: {
    height: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(255, 224, 180, 0.08)',
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  heroScanWrap: {
    width: '100%',
  },
  heroScanBtn: {
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  heroScanText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  menuGrid: {
    gap: SPACING.md,
  },
  menuGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  menuItemFull: {
    width: '100%',
  },
  menuItemHalf: {
    width: '48.8%',
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
    minHeight: 112,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  iconBox: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    flex: 1,
    gap: 3,
  },
  cardTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '900',
  },
  cardDesc: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 17,
  },
  statPill: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: 'rgba(236, 161, 42, 0.25)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 2.5,
  },
  statPillText: {
    color: COLORS.amberBright,
    fontSize: 11,
    fontWeight: '800',
  },
  chevronCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineQueueBanner: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: RADIUS.xl,
    padding: SPACING.md + 2,
    gap: SPACING.sm,
  },
  offlineQueueTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  offlineQueueTitle: {
    color: COLORS.amberBright,
    fontSize: 13.5,
    fontWeight: '800',
  },
  offlineQueueSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  offlineQueueActions: {
    flexDirection: 'row',
    gap: 8,
  },
  offlineSyncBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineSyncBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  offlineClearBtn: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  offlineClearText: {
    color: COLORS.textMuted,
    fontSize: 12.5,
    fontWeight: '700',
  },
  conquestCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.md + 4,
    gap: SPACING.sm + 4,
  },
  conquestTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conquestEyebrowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  conquestTabsTrack: {
    flexDirection: 'row',
    backgroundColor: 'rgba(12, 9, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    padding: 3,
    gap: 3,
  },
  conquestTabPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  conquestTabText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  conquestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 4,
  },
  conquestIconBox: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md + 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conquestEyebrow: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  conquestTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '900',
  },
  conquestSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 1,
  },
  conquestBadgesCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  conquestPctBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  conquestPctText: {
    fontSize: 11.5,
    fontWeight: '900',
  },
  conquestRewardPill: {
    backgroundColor: COLORS.goldBg,
    borderWidth: 1,
    borderColor: 'rgba(245, 200, 76, 0.35)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  conquestRewardText: {
    color: COLORS.gold,
    fontSize: 10,
    fontWeight: '900',
  },
  conquestTrack: {
    height: 6,
    backgroundColor: 'rgba(12, 9, 8, 0.7)',
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  conquestFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  conquestMissingList: {
    gap: 6,
    backgroundColor: 'rgba(12, 9, 8, 0.45)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: 9,
  },
  conquestMissingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conquestMissingName: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  conquestFormatTag: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  conquestFormatText: {
    color: COLORS.amberBright,
    fontSize: 10.5,
    fontWeight: '800',
  },
  conquestFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conquestPager: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  conquestPagerBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conquestPagerCount: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    minWidth: 26,
    textAlign: 'center',
  },
  conquestActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  conquestActionText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
});
