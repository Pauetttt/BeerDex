import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { beerdexApi } from '../services/api';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
  WEB_GLASS,
} from '../theme/tokens';
import { AtlasCountryEntry, BeerDexAtlasResponse, BeerFormat } from '../types/api';

const COUNTRY_FLAGS: Record<string, string> = {
  España: '🇪🇸',
  Portugal: '🇵🇹',
  Francia: '🇫🇷',
  Italia: '🇮🇹',
  Bélgica: '🇧🇪',
  'Países Bajos': '🇳🇱',
  Alemania: '🇩🇪',
  'República Checa': '🇨🇿',
  Dinamarca: '🇩🇰',
  'Reino Unido': '🇬🇧',
  Irlanda: '🇮🇪',
  'Estados Unidos': '🇺🇸',
  México: '🇲🇽',
  Argentina: '🇦🇷',
  Perú: '🇵🇪',
  Japón: '🇯🇵',
  China: '🇨🇳',
  Singapur: '🇸🇬',
  Tailandia: '🇹🇭',
  Australia: '🇦🇺',
};

const REGION_FILTERS = [
  'Todas',
  'Europa Occidental',
  'Europa Central y Británica',
  'América',
  'Asia y Oceanía',
] as const;

export default function AtlasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, loading: authLoading } = useAuth();
  const theme = useAppTheme();

  const [atlas, setAtlas] = useState<BeerDexAtlasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [regionFilter, setRegionFilter] = useState<string>('Todas');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAtlas = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const res = await beerdexApi.getAtlas();
      setAtlas(res);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo cargar el Atlas Cervecero.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (user) {
        void loadAtlas();
      }
    }, [loadAtlas, user])
  );

  const visibleCountries = useMemo<AtlasCountryEntry[]>(() => {
    if (!atlas) return [];
    if (regionFilter === 'Todas') return atlas.countries;
    return atlas.countries.filter((c) => c.region === regionFilter);
  }, [atlas, regionFilter]);

  if (!authLoading && !user) {
    return <Redirect href="/auth/login" />;
  }

  return (
    <View style={styles.root}>
      <View style={[styles.topHeaderOuter, { paddingTop: Math.max(insets.top, 8) + 8 }]}>
        <View style={styles.topHeader}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={20} color={theme.bright} />
            <Text style={[styles.backText, { color: theme.bright }]}>Volver</Text>
          </Pressable>
          <Text style={styles.headerTitle}>Atlas Cervecero</Text>
          <View style={styles.backPlaceholder} />
        </View>
      </View>

      {loading && !atlas ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={styles.loadingText}>Cartografiando orígenes cerveceros...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadAtlas(true)}
              tintColor={theme.primary}
            />
          }
        >
          {errorMsg ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {atlas ? (
            <LinearGradient
              colors={GRADIENTS.hero}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.summaryCard, { borderColor: theme.border }, SHADOWS.card]}
            >
              <View style={styles.summaryRow}>
                <View style={styles.summaryItem}>
                  <Text style={[styles.summaryVal, { color: theme.bright }]}>
                    {atlas.summary.countriesVisitedCount} / {atlas.summary.countriesTotal}
                  </Text>
                  <Text style={styles.summaryLabel}>Países visitados</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryItem}>
                  <Text style={[styles.summaryVal, { color: theme.bright }]}>
                    {atlas.summary.countriesCompletedCount}
                  </Text>
                  <Text style={styles.summaryLabel}>Países al 100%</Text>
                </View>
              </View>
              <Text style={styles.summaryHint}>
                Pulsa cualquier país para filtrar directamente tus cartas en BeerDex.
              </Text>
            </LinearGradient>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.regionChipsScroll}
          >
            {REGION_FILTERS.map((region) => {
              const active = regionFilter === region;
              return (
                <Pressable
                  key={region}
                  onPress={() => setRegionFilter(region)}
                  style={[
                    styles.regionChip,
                    active && {
                      backgroundColor: theme.tintBg,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.regionChipText,
                      active && { color: theme.bright, fontWeight: '800' },
                    ]}
                  >
                    {region}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.cardsGrid}>
            {visibleCountries.map((entry) => {
              const flag = COUNTRY_FLAGS[entry.country] ?? '🌍';
              return (
                <Pressable
                  key={entry.country}
                  onPress={() =>
                    router.push({
                      pathname: '/(tabs)/beerdex',
                      params: { country: entry.country },
                    })
                  }
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <LinearGradient
                    colors={entry.completed ? GRADIENTS.unlocked : GRADIENTS.card}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[
                      styles.countryCard,
                      SHADOWS.card,
                      entry.completed && { borderColor: COLORS.gold, borderWidth: 1.5 },
                    ]}
                  >
                    <View style={styles.countryHeader}>
                      <View style={styles.countryTitleWrap}>
                        <Text style={styles.flag}>{flag}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.countryName} numberOfLines={1}>
                            {entry.country}
                          </Text>
                          <Text style={styles.countryRegion}>
                            {entry.region} · {entry.brandsCount}{' '}
                            {entry.brandsCount === 1 ? 'marca' : 'marcas'}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.pctPill,
                          entry.completed
                            ? styles.pctPillCompleted
                            : { backgroundColor: theme.tintBg, borderColor: theme.border },
                        ]}
                      >
                        {entry.completed ? (
                          <Ionicons name="trophy" size={12} color={COLORS.gold} />
                        ) : null}
                        <Text
                          style={[
                            styles.pctText,
                            entry.completed
                              ? { color: COLORS.gold }
                              : { color: theme.bright },
                          ]}
                        >
                          {entry.registeredCount}/{entry.totalCount} ({entry.pct}%)
                        </Text>
                      </View>
                    </View>

                    <View style={styles.progressTrack}>
                      <LinearGradient
                        colors={theme.gradientBtn}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={[styles.progressFill, { width: `${entry.pct}%` }]}
                      />
                    </View>

                    {entry.missingSample.length > 0 ? (
                      <View style={styles.missingRow}>
                        <Text style={styles.missingLabel}>Pendientes:</Text>
                        <View style={styles.missingChips}>
                          {entry.missingSample.map((m) => (
                            <View key={m.id} style={styles.missingChip}>
                              <Text style={styles.missingChipText} numberOfLines={1}>
                                {m.name} ({FORMAT_LABELS[m.format as BeerFormat] ?? m.format})
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : (
                      <Text style={styles.completedTag}>
                        ¡País conquistado al 100%!
                      </Text>
                    )}
                  </LinearGradient>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  topHeaderOuter: {
    backgroundColor: COLORS.surfaceGlass,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    ...WEB_GLASS,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 80,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
  },
  headerTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '900',
  },
  backPlaceholder: {
    minWidth: 80,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 13,
    flex: 1,
  },
  summaryCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  summaryVal: {
    fontFamily: FONTS.display,
    fontSize: 22,
    fontWeight: '900',
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  summaryDivider: {
    width: 1,
    height: 36,
    backgroundColor: COLORS.borderStrong,
  },
  summaryHint: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
  regionChipsScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  regionChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  regionChipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  cardsGrid: {
    gap: SPACING.md,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  countryCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.sm + 2,
  },
  countryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  countryTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    flex: 1,
  },
  flag: {
    fontSize: 28,
  },
  countryName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '900',
  },
  countryRegion: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
  pctPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pctPillCompleted: {
    backgroundColor: COLORS.goldBg,
    borderColor: COLORS.gold,
  },
  pctText: {
    fontSize: 11.5,
    fontWeight: '900',
  },
  progressTrack: {
    height: 7,
    backgroundColor: 'rgba(12, 9, 8, 0.7)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  missingRow: {
    gap: 5,
  },
  missingLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  missingChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  missingChip: {
    backgroundColor: 'rgba(12, 9, 8, 0.6)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
    maxWidth: '100%',
  },
  missingChipText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  completedTag: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: '800',
  },
});
