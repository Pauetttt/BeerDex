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
import { GlobalHeader } from '../components/GlobalHeader';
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
  LAYOUT,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../theme/tokens';
import { BeerFormat, CollectorHighlightsResponse } from '../types/api';

interface MenuTileItem {
  key: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  fullWidth?: boolean;
  href:
    | '/(tabs)/beerdex'
    | '/(tabs)/achievements'
    | '/atlas'
    | '/treasury'
    | '/tabernas'
    | '/(tabs)/friends'
    | '/(tabs)/shop'
    | '/admin/suggestions';
}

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
  const beersPct = beersTotal > 0 ? Math.min(100, Math.round((beersRegistered / beersTotal) * 100)) : 0;
  const achPct = achTotal > 0 ? Math.min(100, Math.round((achUnlocked / achTotal) * 100)) : 0;
  const relicsOwned = meProfile?.cosmetics.relics.filter((r) => r.unlocked).length ?? 0;
  const relicsTotal = meProfile?.cosmetics.relics.length ?? 16;
  const activeRelicsCount =
    meProfile?.activeRelicsSummary?.activeCount ??
    user?.showcaseRelics?.filter(Boolean).length ??
    0;
  const isAdmin = Boolean(meProfile?.user.isAdmin ?? user?.isAdmin);

  const isDesktop = width >= LAYOUT.desktopBreakpoint;
  const isTwoColTiles = width >= LAYOUT.compactGridMinWidth;
  const isHorizontalTile = width >= 580;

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
      ? ((conquestBrandIdx % almostBrands.length) + almostBrands.length) % almostBrands.length
      : 0;
  const activeBrand = almostBrands[safeBrandIdx] ?? null;

  const collectionItems: MenuTileItem[] = [
    {
      key: 'beerdex',
      title: 'BeerDex',
      subtitle: `${beersRegistered}/${beersTotal} · ${beersPct}%`,
      icon: 'beer',
      href: '/(tabs)/beerdex',
    },
    {
      key: 'achievements',
      title: 'Logros',
      subtitle: `${achUnlocked}/${achTotal} desbloqueados`,
      icon: 'trophy',
      href: '/(tabs)/achievements',
    },
    {
      key: 'atlas',
      title: 'Atlas Cervecero',
      subtitle: '20 países del catálogo',
      icon: 'globe',
      href: '/atlas',
    },
    {
      key: 'treasury',
      title: 'Tesorería',
      subtitle: `${relicsOwned}/${relicsTotal} · ${activeRelicsCount}/3 activas`,
      icon: 'diamond',
      href: '/treasury',
    },
  ];

  const communityItems: MenuTileItem[] = [
    {
      key: 'tabernas',
      title: 'Tabernas',
      subtitle: myTabernasCount !== null ? `${myTabernasCount}/5 activas` : 'Hermandades',
      icon: 'shield-half',
      href: '/tabernas',
    },
    {
      key: 'friends',
      title: 'Amigos',
      subtitle: 'Ranking y vitrinas',
      icon: 'people',
      href: '/(tabs)/friends',
    },
    {
      key: 'shop',
      title: 'La Bodega',
      subtitle: 'Cosméticos y reliquias',
      icon: 'storefront',
      fullWidth: !isAdmin,
      href: '/(tabs)/shop',
    },
    ...(isAdmin
      ? [
          {
            key: 'admin',
            title: 'Moderación Admin',
            subtitle: 'Sugerencias EAN',
            icon: 'shield-checkmark' as const,
            href: '/admin/suggestions' as const,
          },
        ]
      : []),
  ];

  const handleOpenScan = () => {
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
  };

  const renderTileGroup = (label: string, items: MenuTileItem[]) => (
    <View style={styles.sectionBlock}>
      <Text style={styles.sectionEyebrow}>{label}</Text>
      <View style={[styles.tileGrid, isTwoColTiles && styles.tileGridTwoCol]}>
        {items.map((item) => {
          const useHorizontal = isHorizontalTile || Boolean(item.fullWidth);
          return (
          <Pressable
            key={item.key}
            onPress={() => router.push(item.href)}
            style={({ pressed }) => [
              isTwoColTiles && !item.fullWidth ? styles.tileHalf : styles.tileFull,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={GRADIENTS.card}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.tileCard, !useHorizontal && styles.tileCardStacked]}
            >
              {useHorizontal ? (
                <>
                  <View
                    style={[
                      styles.tileIconBox,
                      { backgroundColor: theme.tintBg, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name={item.icon} size={19} color={theme.bright} />
                  </View>
                  <View style={styles.tileTextCol}>
                    <Text style={styles.tileTitle}>{item.title}</Text>
                    <Text style={styles.tileSub}>{item.subtitle}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
                </>
              ) : (
                <>
                  <View style={styles.tileStackedTop}>
                    <View
                      style={[
                        styles.tileIconBox,
                        { backgroundColor: theme.tintBg, borderColor: theme.border },
                      ]}
                    >
                      <Ionicons name={item.icon} size={18} color={theme.bright} />
                    </View>
                    <Ionicons name="chevron-forward" size={15} color={COLORS.textMuted} />
                  </View>
                  <View style={styles.tileTextCol}>
                    <Text style={styles.tileTitle}>{item.title}</Text>
                    <Text style={styles.tileSub}>{item.subtitle}</Text>
                  </View>
                </>
              )}
            </LinearGradient>
          </Pressable>
          );
        })}
      </View>
    </View>
  );

  const offlineQueueNode =
    offlineItems.length > 0 ? (
      <View style={styles.offlineQueueBanner}>
        <View style={styles.offlineQueueTop}>
          <Ionicons name="cloud-upload-outline" size={18} color={COLORS.amberBright} />
          <View style={{ flex: 1 }}>
            <Text style={styles.offlineQueueTitle}>
              Cola sin conexión ({offlineItems.length}{' '}
              {offlineItems.length === 1 ? 'registro pendiente' : 'registros pendientes'})
            </Text>
            <Text style={styles.offlineQueueSub} numberOfLines={2}>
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
            style={[
              styles.offlineSyncBtn,
              { borderColor: theme.border, backgroundColor: theme.tintBg },
            ]}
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
    ) : null;

  const conquestCardNode =
    almostBrands.length > 0 || closestAch ? (
      <LinearGradient
        colors={GRADIENTS.card}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.conquestCard, { borderColor: theme.border }, SHADOWS.card]}
      >
        <View style={styles.conquestTopBar}>
          <View style={styles.conquestEyebrowWrap}>
            <Ionicons name="flag" size={13} color={theme.bright} />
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
              <BrandLogo logoUrl={activeBrand.logoUrl} name={activeBrand.name} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={styles.conquestTitle} numberOfLines={1}>
                  {activeBrand.name}
                </Text>
                <Text style={styles.conquestSub} numberOfLines={1}>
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
                    <Ionicons name="chevron-back" size={15} color={COLORS.text} />
                  </Pressable>
                  <Text style={styles.conquestPagerCount}>
                    {safeBrandIdx + 1}/{almostBrands.length}
                  </Text>
                  <Pressable
                    onPress={() => setConquestBrandIdx((idx) => idx + 1)}
                    style={styles.conquestPagerBtn}
                    accessibilityLabel="Siguiente marca"
                  >
                    <Ionicons name="chevron-forward" size={15} color={COLORS.text} />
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
                <Ionicons name="arrow-forward" size={13} color={theme.bright} />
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
                <Ionicons name="trophy" size={19} color={theme.bright} />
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
                <Ionicons name="arrow-forward" size={13} color={theme.bright} />
              </Pressable>
            </View>
          </>
        ) : null}
      </LinearGradient>
    ) : null;

  return (
    <View style={styles.root}>
      <GlobalHeader />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Franja superior compacta (sin duplicar avatar ni Chapas del header) */}
        <LinearGradient
          colors={GRADIENTS.hero}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.topStrip,
            isDesktop && styles.topStripDesktop,
            { borderColor: theme.border },
            SHADOWS.card,
          ]}
        >
          <View style={styles.stripIdentity}>
            <Text style={styles.welcomeTitle} numberOfLines={1}>
              ¡Salud, {user?.username || 'Cervecero'}!
            </Text>
            <View
              style={[
                styles.titlePill,
                { backgroundColor: theme.tintBg, borderColor: theme.border },
              ]}
            >
              <Ionicons name="ribbon" size={12} color={theme.bright} />
              <Text style={[styles.titlePillText, { color: theme.bright }]} numberOfLines={1}>
                {user?.equippedTitle?.name || 'Cervecero Novato'}
              </Text>
            </View>
          </View>

          <View style={[styles.stripKpisAndCta, isDesktop && styles.stripKpisAndCtaDesktop]}>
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
              onPress={handleOpenScan}
              style={({ pressed }) => [
                styles.scanCtaWrap,
                isDesktop && styles.scanCtaWrapDesktop,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={theme.gradientBtn}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[styles.scanCtaBtn, SHADOWS.amberGlow]}
              >
                <Ionicons name="barcode-outline" size={19} color={COLORS.bg} />
                <Text style={styles.scanCtaText}>Registrar Cerveza</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </LinearGradient>

        {isDesktop ? (
          <View style={styles.bentoDesktopRow}>
            <View style={styles.bentoLeftCol}>
              {renderTileGroup('COLECCIÓN', collectionItems)}
              {renderTileGroup('COMUNIDAD Y TIENDA', communityItems)}
            </View>
            <View style={styles.bentoRightCol}>
              {offlineQueueNode}
              {conquestCardNode}
            </View>
          </View>
        ) : (
          <View style={styles.bentoMobileStack}>
            {offlineQueueNode}
            {renderTileGroup('COLECCIÓN', collectionItems)}
            {renderTileGroup('COMUNIDAD Y TIENDA', communityItems)}
            {conquestCardNode}
          </View>
        )}

        <Pressable
          onPress={() => router.push('/legal')}
          style={({ pressed }) => [styles.legalFooter, pressed && styles.pressed]}
        >
          <Text style={styles.legalFooterText}>
            BeerDex · Aviso legal, privacidad y seguridad
          </Text>
        </Pressable>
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
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    maxWidth: LAYOUT.maxWidth,
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.lg,
  },
  pressed: {
    opacity: 0.88,
  },
  topStrip: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  topStripDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.md + 2,
    paddingHorizontal: SPACING.xl,
    gap: SPACING.xl,
  },
  stripIdentity: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 1,
  },
  welcomeTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  titlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  titlePillText: {
    fontSize: 11.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  stripKpisAndCta: {
    gap: SPACING.md,
  },
  stripKpisAndCtaDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    flexShrink: 0,
  },
  miniBarsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  miniBarCard: {
    flex: 1,
    minWidth: 116,
    backgroundColor: 'rgba(12, 9, 8, 0.52)',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 5,
  },
  miniBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniBarLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  miniBarVal: {
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '900',
  },
  miniTrack: {
    height: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  scanCtaWrap: {
    width: '100%',
  },
  scanCtaWrapDesktop: {
    width: 'auto',
    minWidth: 192,
  },
  scanCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: RADIUS.lg,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  scanCtaText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  bentoDesktopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.xl,
  },
  bentoLeftCol: {
    flex: 1.65,
    gap: SPACING.lg,
    minWidth: 0,
  },
  bentoRightCol: {
    flex: 1,
    minWidth: 300,
    maxWidth: 390,
    gap: SPACING.md,
  },
  bentoMobileStack: {
    gap: SPACING.lg,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionEyebrow: {
    color: COLORS.textMuted,
    fontFamily: FONTS.display,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    paddingHorizontal: 2,
  },
  tileGrid: {
    gap: SPACING.sm,
  },
  tileGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 0,
  },
  tileFull: {
    width: '100%',
  },
  tileHalf: {
    width: '49%',
    marginBottom: SPACING.sm,
  },
  tileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 13,
    paddingVertical: 13,
    minHeight: 74,
  },
  tileCardStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 96,
  },
  tileStackedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  tileTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tileTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 14.5,
    fontWeight: '800',
    lineHeight: 18,
  },
  tileSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 15,
  },
  offlineQueueBanner: {
    backgroundColor: 'rgba(236, 161, 42, 0.11)',
    borderWidth: 1,
    borderColor: 'rgba(246, 196, 83, 0.35)',
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  offlineQueueTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  offlineQueueTitle: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '800',
  },
  offlineQueueSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
  },
  offlineQueueActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offlineSyncBtn: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  offlineSyncBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  offlineClearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  offlineClearText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  conquestCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.md + 2,
    gap: SPACING.sm + 2,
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
    gap: 5,
  },
  conquestEyebrow: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 1,
  },
  conquestTabsTrack: {
    flexDirection: 'row',
    gap: 5,
  },
  conquestTabPill: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: 'rgba(12, 9, 8, 0.45)',
  },
  conquestTabText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  conquestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  conquestIconBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  conquestTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '900',
  },
  conquestSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 1,
  },
  conquestBadgesCol: {
    alignItems: 'flex-end',
    gap: 3,
    flexShrink: 0,
  },
  conquestPctBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  conquestPctText: {
    fontFamily: FONTS.display,
    fontSize: 11.5,
    fontWeight: '900',
  },
  conquestRewardPill: {
    backgroundColor: 'rgba(74, 222, 128, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.35)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  conquestRewardText: {
    color: COLORS.success,
    fontSize: 10,
    fontWeight: '800',
  },
  conquestTrack: {
    height: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(12, 9, 8, 0.7)',
    overflow: 'hidden',
  },
  conquestFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  conquestMissingList: {
    gap: 5,
    backgroundColor: 'rgba(12, 9, 8, 0.45)',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  conquestMissingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conquestMissingName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  conquestFormatTag: {
    backgroundColor: COLORS.elevated,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  conquestFormatText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  conquestFooterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conquestPager: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  conquestPagerBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conquestPagerCount: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '800',
    minWidth: 26,
    textAlign: 'center',
  },
  conquestActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  conquestActionText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  legalFooter: {
    alignSelf: 'center',
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.md,
  },
  legalFooterText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
});
