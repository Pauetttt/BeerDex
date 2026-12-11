import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BeerCard } from '../../components/BeerCard';
import { BrandLogo } from '../../components/BrandLogo';
import { useAppAlert } from '../../context/AlertContext';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { useAchievementToast } from '../../context/ToastContext';
import { beerdexApi } from '../../services/api';
import { loadCachedBeerDex, saveCachedBeerDex } from '../../services/offlineCache';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';
import { BeerDexItem, BeerDexResponse, BeerFormat, BrandDexItem } from '../../types/api';

type FilterMode = 'all' | 'unlocked' | 'locked';
type FormatFilter = 'all' | BeerFormat;
type AbvFilter = 'all' | 'zero' | 'light' | 'standard' | 'strong' | 'extreme';
type RatingFilter = 'all' | '5' | '4plus' | 'low';
type SortMode = 'default' | 'almost_done' | 'high_abv' | 'top_rated';
type ViewModeOverride = 'auto' | 'brands' | 'beers';
type ActiveViewMode = 'brands' | 'beers';

interface VisibleBrandEntry {
  brand: BrandDexItem;
  filteredBeers: BeerDexItem[];
}

type BeerDexListRow =
  | { type: 'brand'; key: string; entry: VisibleBrandEntry }
  | { type: 'beer_row'; key: string; items: Array<{ beer: BeerDexItem; brandName: string }> };

const BEERDEX_STALE_TTL_MS = 15_000;
const STYLE_OPTIONS = ['all', 'Lager', 'Tostada', 'IPA', 'Negra', '0,0%', 'Trigo'] as const;

const ABV_OPTIONS: Array<{ key: AbvFilter; label: string; shortLabel: string }> = [
  { key: 'all', label: 'Todos', shortLabel: 'Todos' },
  { key: 'zero', label: '0,0% (≤0,5%)', shortLabel: '0,0%' },
  { key: 'light', label: 'Suave (<4,5%)', shortLabel: '<4,5%' },
  { key: 'standard', label: 'Media (4,5–6%)', shortLabel: '4,5–6%' },
  { key: 'strong', label: 'Fuerte (6–8%)', shortLabel: '6–8%' },
  { key: 'extreme', label: 'Alta (>8%)', shortLabel: '>8%' },
];

const RATING_OPTIONS: Array<{ key: RatingFilter; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: '5', label: '5 ★' },
  { key: '4plus', label: '≥ 4 ★' },
  { key: 'low', label: '≤ 2 ★' },
];

const SORT_OPTIONS: Array<{ key: SortMode; label: string }> = [
  { key: 'default', label: 'Por defecto' },
  { key: 'almost_done', label: 'Casi completas' },
  { key: 'high_abv', label: 'Mayor ABV' },
  { key: 'top_rated', label: 'Mejor valoradas' },
];

const ABV_SHORT_LABELS: Record<Exclude<AbvFilter, 'all'>, string> = {
  zero: '0,0%',
  light: '<4,5%',
  standard: '4,5–6%',
  strong: '6–8%',
  extreme: '>8%',
};

const RATING_LABELS: Record<Exclude<RatingFilter, 'all'>, string> = {
  '5': '5 ★',
  '4plus': '≥ 4 ★',
  low: '≤ 2 ★',
};

const SORT_LABELS: Record<Exclude<SortMode, 'default'>, string> = {
  almost_done: 'Casi completas',
  high_abv: 'Mayor ABV',
  top_rated: 'Mejor valoradas',
};

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const BrandAccordionItem = React.memo(function BrandAccordionItem({
  brand,
  filteredBeers,
  hasFilteringActive,
  isExpanded,
  onToggle,
  onFlipToBack,
  onNoteUpdated,
}: {
  brand: BrandDexItem;
  filteredBeers: BeerDexItem[];
  hasFilteringActive: boolean;
  isExpanded: boolean;
  onToggle: (brandId: number) => void;
  onFlipToBack: (beerId: number) => void;
  onNoteUpdated?: (beerId: number, tastingNotes: string | null) => void;
}) {
  const completed = brand.totalCount > 0 && brand.registeredCount >= brand.totalCount;
  const brandPct =
    brand.totalCount > 0 ? Math.round((brand.registeredCount / brand.totalCount) * 100) : 0;

  return (
    <LinearGradient
      colors={completed ? GRADIENTS.unlocked : GRADIENTS.card}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.brandSection,
        SHADOWS.card,
        completed && styles.brandCompleted,
      ]}
    >
      <Pressable onPress={() => onToggle(brand.id)} style={styles.brandHeader}>
        <BrandLogo logoUrl={brand.logoUrl} name={brand.name} size={54} />
        <View style={styles.brandInfo}>
          <View style={styles.brandTitleRow}>
            <Text style={styles.brandName} numberOfLines={1}>
              {brand.name}
            </Text>
            <View
              style={[
                styles.brandCountBadge,
                completed && styles.brandCountCompleted,
              ]}
            >
              {completed ? <Ionicons name="trophy" size={11} color={COLORS.gold} /> : null}
              <Text
                style={[
                  styles.brandCountText,
                  completed && styles.brandCountTextCompleted,
                ]}
              >
                {brand.registeredCount} / {brand.totalCount}
              </Text>
            </View>
          </View>
          <View style={styles.brandMiniTrack}>
            <LinearGradient
              colors={GRADIENTS.progress}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.brandMiniFill, { width: `${brandPct}%` }]}
            />
          </View>
          {hasFilteringActive ? (
            <Text style={styles.brandMatchText}>
              {filteredBeers.length}{' '}
              {filteredBeers.length === 1 ? 'coincidencia' : 'coincidencias'}
            </Text>
          ) : null}
        </View>
        <View style={styles.chevronWrap}>
          <Ionicons
            name={isExpanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={COLORS.amberBright}
          />
        </View>
      </Pressable>

      {brand.history ? (
        <View style={styles.brandHistoryBox}>
          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator
            style={[
              styles.brandHistoryScroll,
              isExpanded && styles.brandHistoryScrollExpanded,
            ]}
          >
            <Text style={styles.brandHistory}>{brand.history}</Text>
          </ScrollView>
        </View>
      ) : null}

      {isExpanded ? (
        <View style={styles.brandBody}>
          {filteredBeers.length === 0 ? (
            <Text style={styles.emptyBrandFilter}>
              No hay cervezas en esta categoría para {brand.name}.
            </Text>
          ) : (
            <View style={styles.grid}>
              {filteredBeers.map((beer) => (
                <BeerCard
                  key={beer.id}
                  beer={beer}
                  onFlipToBack={onFlipToBack}
                  onNoteUpdated={onNoteUpdated}
                />
              ))}
            </View>
          )}
        </View>
      ) : null}
    </LinearGradient>
  );
});

export default function BeerDexScreen() {
  const router = useRouter();
  const { country: countryParam, brandId: brandIdParam, filter: filterParam } =
    useLocalSearchParams<{ country?: string; brandId?: string; filter?: string }>();
  const { user, meProfile, offlineMode, refreshMe } = useAuth();
  const { showConfirm } = useAppAlert();
  const theme = useAppTheme();
  const { showAchievements } = useAchievementToast();

  const [data, setData] = useState<BeerDexResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineFallback, setOfflineFallback] = useState(false);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [styleFilter, setStyleFilter] = useState<string>('all');
  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [abvFilter, setAbvFilter] = useState<AbvFilter>('all');
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [focusedBrandId, setFocusedBrandId] = useState<number | null>(null);
  const [expandedBrandIds, setExpandedBrandIds] = useState<Set<number>>(new Set());
  const [viewModeOverride, setViewModeOverride] = useState<ViewModeOverride>('auto');
  const [filtersModalOpen, setFiltersModalOpen] = useState(false);

  useEffect(() => {
    if (typeof countryParam === 'string' && countryParam.trim().length > 0) {
      setCountryFilter(countryParam.trim());
      setViewModeOverride('auto');
    }
  }, [countryParam]);

  useEffect(() => {
    const parsedBrand =
      typeof brandIdParam === 'string' ? Number(brandIdParam) : NaN;
    if (Number.isInteger(parsedBrand) && parsedBrand > 0) {
      setFocusedBrandId(parsedBrand);
      setSearchQuery('');
      setCountryFilter('all');
      setFormatFilter('all');
      setStyleFilter('all');
      setAbvFilter('all');
      setRatingFilter('all');
      setSortMode('default');
      setViewModeOverride('brands');
      setExpandedBrandIds(new Set([parsedBrand]));
      if (
        filterParam === 'locked' ||
        filterParam === 'unlocked' ||
        filterParam === 'all'
      ) {
        setFilter(filterParam);
      }
    }
  }, [brandIdParam, filterParam]);

  const hasLoadedOnceRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const lastSyncedBeersCountRef = useRef<number | null>(null);
  const meBeersCountRef = useRef<number | null>(null);
  meBeersCountRef.current = meProfile?.stats.beersRegistered ?? null;
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;

  const fetchDex = useCallback(async (isRefresh = false) => {
    if (
      !isRefresh &&
      hasLoadedOnceRef.current &&
      Date.now() - lastFetchedAtRef.current < BEERDEX_STALE_TTL_MS &&
      meBeersCountRef.current === lastSyncedBeersCountRef.current
    ) {
      return;
    }
    if (isRefresh) setRefreshing(true);
    try {
      const res = await beerdexApi.getDex();
      setData(res);
      setOfflineFallback(false);
      hasLoadedOnceRef.current = true;
      lastFetchedAtRef.current = Date.now();
      lastSyncedBeersCountRef.current = res.global.registeredCount;
      if (userIdRef.current) {
        await saveCachedBeerDex(userIdRef.current, res);
      }
    } catch {
      if (userIdRef.current) {
        const cached = await loadCachedBeerDex(userIdRef.current);
        if (cached) {
          setData(cached.dex);
          setOfflineFallback(true);
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchDex();
    }, [fetchDex])
  );

  const toggleBrand = useCallback((brandId: number) => {
    setExpandedBrandIds((prev) => {
      const next = new Set(prev);
      if (next.has(brandId)) {
        next.delete(brandId);
      } else {
        next.add(brandId);
      }
      return next;
    });
  }, []);

  const handleFlipToBack = useCallback(
    async (beerId: number) => {
      if (offlineMode) return;
      try {
        const res = await beerdexApi.recordFlip(beerId);
        if (res.newlyUnlocked.length > 0) {
          showAchievements(res.newlyUnlocked);
          refreshMe();
        }
      } catch {
        // Ignorar errores silenciosamente durante flip visual
      }
    },
    [offlineMode, refreshMe, showAchievements]
  );

  const handleNoteUpdated = useCallback(
    (beerId: number, tastingNotes: string | null) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              brands: prev.brands.map((b) => ({
                ...b,
                beers: b.beers.map((beer) =>
                  beer.id === beerId && beer.unlocked
                    ? { ...beer, userBeer: { ...beer.userBeer, tastingNotes } }
                    : beer
                ),
              })),
            }
          : prev
      );
    },
    []
  );

  const progressPct = useMemo(() => {
    if (!data || data.global.totalCount === 0) return 0;
    return Math.round((data.global.registeredCount / data.global.totalCount) * 100);
  }, [data]);

  const countryOptions = useMemo(() => {
    if (!data) return ['all'];
    const set = new Set<string>();
    for (const brand of data.brands) {
      for (const beer of brand.beers) {
        if (beer.country) set.add(beer.country);
      }
    }
    return ['all', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [data]);

  const focusedBrandName = useMemo(() => {
    if (!data || focusedBrandId === null) return null;
    return data.brands.find((b) => b.id === focusedBrandId)?.name ?? null;
  }, [data, focusedBrandId]);

  const hasFilteringActive =
    filter !== 'all' ||
    searchQuery.trim().length > 0 ||
    formatFilter !== 'all' ||
    styleFilter !== 'all' ||
    countryFilter !== 'all' ||
    abvFilter !== 'all' ||
    ratingFilter !== 'all' ||
    focusedBrandId !== null;

  const hasBeerFilter =
    filter !== 'all' ||
    searchQuery.trim().length > 0 ||
    formatFilter !== 'all' ||
    styleFilter !== 'all' ||
    countryFilter !== 'all' ||
    abvFilter !== 'all' ||
    ratingFilter !== 'all' ||
    sortMode === 'high_abv' ||
    sortMode === 'top_rated';

  const advancedFilterCount =
    (formatFilter !== 'all' ? 1 : 0) +
    (styleFilter !== 'all' ? 1 : 0) +
    (countryFilter !== 'all' ? 1 : 0) +
    (abvFilter !== 'all' ? 1 : 0) +
    (ratingFilter !== 'all' ? 1 : 0) +
    (sortMode !== 'default' ? 1 : 0);

  const hasAnyFilterOrSort = hasFilteringActive || sortMode !== 'default';

  const activeViewMode: ActiveViewMode =
    viewModeOverride !== 'auto'
      ? viewModeOverride
      : hasBeerFilter
        ? 'beers'
        : 'brands';

  const resetAdvancedFilters = useCallback(() => {
    setFormatFilter('all');
    setStyleFilter('all');
    setCountryFilter('all');
    setAbvFilter('all');
    setRatingFilter('all');
    setSortMode('default');
    setFocusedBrandId(null);
  }, []);

  const resetAllFilters = useCallback(() => {
    setFilter('all');
    setSearchQuery('');
    resetAdvancedFilters();
    setViewModeOverride('auto');
    setExpandedBrandIds(new Set());
  }, [resetAdvancedFilters]);

  const visibleBrands = useMemo<VisibleBrandEntry[]>(() => {
    if (!data) return [];
    const q = normalizeSearchText(searchQuery.trim());
    const sourceBrands =
      focusedBrandId !== null
        ? data.brands.filter((b) => b.id === focusedBrandId)
        : data.brands;

    const mapped = sourceBrands
      .map((brand) => {
        const brandNameMatch = q ? normalizeSearchText(brand.name).includes(q) : false;
        const filteredBeers = brand.beers.filter((beer) => {
          if (filter === 'unlocked' && !beer.unlocked) return false;
          if (filter === 'locked' && beer.unlocked) return false;
          if (formatFilter !== 'all' && beer.format !== formatFilter) return false;
          if (styleFilter !== 'all') {
            const beerStyle = (beer.style || '').toLowerCase();
            if (beerStyle !== styleFilter.toLowerCase()) return false;
          }
          if (countryFilter !== 'all' && beer.country !== countryFilter) return false;
          if (abvFilter !== 'all') {
            const abv = Number(beer.abv ?? 0);
            if (abvFilter === 'zero' && abv > 0.5) return false;
            if (abvFilter === 'light' && (abv <= 0.5 || abv >= 4.5)) return false;
            if (abvFilter === 'standard' && (abv < 4.5 || abv > 6.0)) return false;
            if (abvFilter === 'strong' && (abv <= 6.0 || abv > 8.0)) return false;
            if (abvFilter === 'extreme' && abv <= 8.0) return false;
          }
          if (ratingFilter !== 'all') {
            if (!beer.unlocked) return false;
            if (ratingFilter === '5' && beer.userBeer.rating !== 5) return false;
            if (ratingFilter === '4plus' && beer.userBeer.rating < 4) return false;
            if (ratingFilter === 'low' && beer.userBeer.rating > 2) return false;
          }
          if (q) {
            const matchesSearch =
              brandNameMatch ||
              normalizeSearchText(beer.name).includes(q) ||
              normalizeSearchText(beer.style || '').includes(q) ||
              normalizeSearchText(beer.country || '').includes(q);
            if (!matchesSearch) return false;
          }
          return true;
        });

        if (sortMode === 'high_abv') {
          filteredBeers.sort((a, b) => Number(b.abv ?? 0) - Number(a.abv ?? 0));
        } else if (sortMode === 'top_rated') {
          filteredBeers.sort((a, b) => {
            const rA = a.unlocked ? a.userBeer.rating : 0;
            const rB = b.unlocked ? b.userBeer.rating : 0;
            if (rB !== rA) return rB - rA;
            const cA = a.unlocked ? (a.communityRating?.average ?? 0) : 0;
            const cB = b.unlocked ? (b.communityRating?.average ?? 0) : 0;
            return cB - cA;
          });
        }

        return { brand, filteredBeers };
      })
      .filter((entry) => !hasFilteringActive || entry.filteredBeers.length > 0);

    return mapped.sort((a, b) => {
      if (sortMode === 'almost_done') {
        const compA = a.brand.registeredCount >= a.brand.totalCount;
        const compB = b.brand.registeredCount >= b.brand.totalCount;
        if (compA !== compB) return compA ? 1 : -1;
        const remA = Math.max(0, a.brand.totalCount - a.brand.registeredCount);
        const remB = Math.max(0, b.brand.totalCount - b.brand.registeredCount);
        const pctA = a.brand.totalCount > 0 ? a.brand.registeredCount / a.brand.totalCount : 0;
        const pctB = b.brand.totalCount > 0 ? b.brand.registeredCount / b.brand.totalCount : 0;
        if (pctB !== pctA) return pctB - pctA;
        if (remA !== remB) return remA - remB;
        return a.brand.id - b.brand.id;
      }
      if (sortMode === 'high_abv') {
        const maxA = Math.max(0, ...a.filteredBeers.map((x) => Number(x.abv ?? 0)));
        const maxB = Math.max(0, ...b.filteredBeers.map((x) => Number(x.abv ?? 0)));
        if (maxB !== maxA) return maxB - maxA;
      }
      if (sortMode === 'top_rated') {
        const avgBrand = (beers: BeerDexItem[]) => {
          const vals = beers
            .filter((x): x is Extract<BeerDexItem, { unlocked: true }> => x.unlocked)
            .map((x) => x.userBeer.rating);
          if (vals.length === 0) return -1;
          return vals.reduce((s, n) => s + n, 0) / vals.length;
        };
        const avB = avgBrand(b.filteredBeers);
        const avA = avgBrand(a.filteredBeers);
        if (avB !== avA) return avB - avA;
      }
      const pctA = a.brand.totalCount > 0 ? a.brand.registeredCount / a.brand.totalCount : 0;
      const pctB = b.brand.totalCount > 0 ? b.brand.registeredCount / b.brand.totalCount : 0;
      if (pctB !== pctA) {
        return pctB - pctA;
      }
      if (b.brand.registeredCount !== a.brand.registeredCount) {
        return b.brand.registeredCount - a.brand.registeredCount;
      }
      return a.brand.id - b.brand.id;
    });
  }, [
    abvFilter,
    countryFilter,
    data,
    filter,
    focusedBrandId,
    formatFilter,
    hasFilteringActive,
    ratingFilter,
    searchQuery,
    sortMode,
    styleFilter,
  ]);

  const flatBeers = useMemo<Array<{ beer: BeerDexItem; brand: BrandDexItem }>>(() => {
    const items: Array<{ beer: BeerDexItem; brand: BrandDexItem }> = [];
    for (const entry of visibleBrands) {
      const beersForBrand =
        sortMode === 'almost_done'
          ? [...entry.filteredBeers].sort((a, b) =>
              a.unlocked === b.unlocked ? 0 : a.unlocked ? 1 : -1
            )
          : entry.filteredBeers;
      for (const beer of beersForBrand) {
        items.push({ beer, brand: entry.brand });
      }
    }
    if (sortMode === 'high_abv') {
      items.sort((a, b) => {
        const diff = Number(b.beer.abv ?? 0) - Number(a.beer.abv ?? 0);
        if (diff !== 0) return diff;
        if (a.beer.unlocked !== b.beer.unlocked) return a.beer.unlocked ? -1 : 1;
        return a.beer.name.localeCompare(b.beer.name, 'es');
      });
    } else if (sortMode === 'top_rated') {
      items.sort((a, b) => {
        const rA = a.beer.unlocked ? a.beer.userBeer.rating : 0;
        const rB = b.beer.unlocked ? b.beer.userBeer.rating : 0;
        if (rB !== rA) return rB - rA;
        const cA = a.beer.unlocked ? (a.beer.communityRating?.average ?? 0) : 0;
        const cB = b.beer.unlocked ? (b.beer.communityRating?.average ?? 0) : 0;
        if (cB !== cA) return cB - cA;
        if (a.beer.unlocked !== b.beer.unlocked) return a.beer.unlocked ? -1 : 1;
        return a.beer.name.localeCompare(b.beer.name, 'es');
      });
    }
    return items;
  }, [sortMode, visibleBrands]);

  const listRows = useMemo<BeerDexListRow[]>(() => {
    if (activeViewMode === 'brands') {
      return visibleBrands.map((entry) => ({
        type: 'brand',
        key: `brand-${entry.brand.id}`,
        entry,
      }));
    }
    const rows: BeerDexListRow[] = [];
    for (let i = 0; i < flatBeers.length; i += 2) {
      const chunk = flatBeers.slice(i, i + 2).map((x) => ({
        beer: x.beer,
        brandName: x.brand.name,
      }));
      rows.push({
        type: 'beer_row',
        key: `row-${chunk.map((x) => x.beer.id).join('-')}`,
        items: chunk,
      });
    }
    return rows;
  }, [activeViewMode, flatBeers, visibleBrands]);

  const filterSignature = `${Boolean(data)}|${activeViewMode}|${filter}|${searchQuery.trim()}|${formatFilter}|${styleFilter}|${countryFilter}|${abvFilter}|${ratingFilter}|${focusedBrandId ?? ''}`;
  useEffect(() => {
    if (
      activeViewMode === 'brands' &&
      hasFilteringActive &&
      visibleBrands.length > 0 &&
      visibleBrands.length <= 15
    ) {
      setExpandedBrandIds(new Set(visibleBrands.map((entry) => entry.brand.id)));
    }
    // Solo auto-expande cuando cambian los filtros o entra el catálogo, permitiendo plegar manualmente después
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSignature]);

  const allVisibleExpanded = useMemo(
    () =>
      visibleBrands.length > 0 &&
      visibleBrands.every((entry) => expandedBrandIds.has(entry.brand.id)),
    [visibleBrands, expandedBrandIds]
  );

  const toggleAllVisibleBrands = useCallback(() => {
    setExpandedBrandIds((prev) => {
      const allOpen =
        visibleBrands.length > 0 &&
        visibleBrands.every((entry) => prev.has(entry.brand.id));
      if (allOpen) return new Set();
      return new Set(visibleBrands.map((entry) => entry.brand.id));
    });
  }, [visibleBrands]);

  const listHeader = useMemo(
    () => (
      <View style={styles.headerContainer}>
        {offlineFallback ? (
          <View style={styles.offlineBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color={COLORS.amberBright} />
            <Text style={styles.offlineText}>
              Modo sin conexión (mostrando última copia guardada)
            </Text>
          </View>
        ) : null}

        {/* Botón superior destacado Registrar Cerveza */}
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
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <LinearGradient
            colors={theme.gradientBtn}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.scanCta, SHADOWS.amberGlow]}
          >
            <Ionicons name="barcode-outline" size={23} color={COLORS.bg} />
            <Text style={styles.scanCtaText}>Registrar Cerveza</Text>
          </LinearGradient>
        </Pressable>

        {/* Contador Global */}
        <LinearGradient
          colors={GRADIENTS.hero}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.globalCard, { borderColor: theme.border }, SHADOWS.card]}
        >
          <View style={styles.globalTopRow}>
            <View>
              <Text style={[styles.globalLabel, { color: theme.primary }]}>PROGRESO GLOBAL</Text>
              <Text style={styles.globalSub}>{data?.brands.length ?? 100} casas cerveceras</Text>
            </View>
            <View style={styles.globalRight}>
              <Pressable
                onPress={() => router.push('/atlas')}
                style={[
                  styles.atlasPillBtn,
                  { backgroundColor: theme.tintBg, borderColor: theme.border },
                ]}
              >
                <Ionicons name="globe-outline" size={14} color={theme.bright} />
                <Text style={[styles.atlasPillText, { color: theme.bright }]}>Atlas</Text>
              </Pressable>
              <Text style={styles.globalCounter}>
                {data?.global.registeredCount ?? 0} / {data?.global.totalCount ?? 0}
              </Text>
              <View
                style={[
                  styles.pctBadge,
                  { backgroundColor: theme.tintBg, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.pctBadgeText, { color: theme.bright }]}>{progressPct}%</Text>
              </View>
            </View>
          </View>
          <View style={styles.progressTrack}>
            <LinearGradient
              colors={theme.gradientBtn}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.progressFill, { width: `${progressPct}%` }]}
            />
          </View>
        </LinearGradient>

        {/* Buscador rápido */}
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Buscar cerveza, marca, estilo o país..."
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            style={styles.searchInput}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={8}
              accessibilityLabel="Limpiar búsqueda"
            >
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Filtros segmentados de estado */}
        <View style={styles.segmentedTrack}>
          {(
            [
              { key: 'all', label: 'Todas' },
              { key: 'unlocked', label: 'Conseguidas' },
              { key: 'locked', label: 'Pendientes' },
            ] as const
          ).map((item) => {
            const active = filter === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setFilter(item.key)}
                style={[styles.segmentPill, active && styles.segmentPillActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Barra compacta de filtros avanzados + selector Marcas / Cervezas */}
        <View style={styles.controlsBar}>
          <Pressable
            onPress={() => setFiltersModalOpen(true)}
            style={[
              styles.filtersBtn,
              advancedFilterCount > 0 && {
                backgroundColor: theme.tintBg,
                borderColor: theme.border,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={16}
              color={advancedFilterCount > 0 ? theme.bright : COLORS.textSecondary}
            />
            <Text
              style={[
                styles.filtersBtnText,
                advancedFilterCount > 0 && { color: theme.bright },
              ]}
            >
              Filtros
            </Text>
            {advancedFilterCount > 0 ? (
              <View style={[styles.filterCountBadge, { backgroundColor: theme.primary }]}>
                <Text style={styles.filterCountBadgeText}>{advancedFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>

          <View style={styles.viewModeTrack}>
            <Pressable
              onPress={() => setViewModeOverride('brands')}
              style={[
                styles.viewModePill,
                activeViewMode === 'brands' && styles.viewModePillActive,
              ]}
            >
              <Ionicons
                name="albums-outline"
                size={14}
                color={activeViewMode === 'brands' ? COLORS.amberBright : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.viewModeText,
                  activeViewMode === 'brands' && styles.viewModeTextActive,
                ]}
              >
                Marcas
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setViewModeOverride('beers')}
              style={[
                styles.viewModePill,
                activeViewMode === 'beers' && styles.viewModePillActive,
              ]}
            >
              <Ionicons
                name="grid-outline"
                size={14}
                color={activeViewMode === 'beers' ? COLORS.amberBright : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.viewModeText,
                  activeViewMode === 'beers' && styles.viewModeTextActive,
                ]}
              >
                Cervezas
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Chips activos eliminables */}
        {focusedBrandId !== null || advancedFilterCount > 0 || hasAnyFilterOrSort ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScroll}
          >
            {focusedBrandId !== null ? (
              <Pressable
                onPress={() => setFocusedBrandId(null)}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  Marca: {focusedBrandName ?? `#${focusedBrandId}`}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {formatFilter !== 'all' ? (
              <Pressable
                onPress={() => setFormatFilter('all')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  Formato: {FORMAT_LABELS[formatFilter]}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {styleFilter !== 'all' ? (
              <Pressable
                onPress={() => setStyleFilter('all')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  Estilo: {styleFilter}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {countryFilter !== 'all' ? (
              <Pressable
                onPress={() => setCountryFilter('all')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  País: {countryFilter}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {abvFilter !== 'all' ? (
              <Pressable
                onPress={() => setAbvFilter('all')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  ABV: {ABV_SHORT_LABELS[abvFilter]}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {ratingFilter !== 'all' ? (
              <Pressable
                onPress={() => setRatingFilter('all')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  Nota: {RATING_LABELS[ratingFilter]}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {sortMode !== 'default' ? (
              <Pressable
                onPress={() => setSortMode('default')}
                style={[styles.chip, styles.chipActive, styles.removableChip]}
              >
                <Text style={[styles.chipText, styles.chipTextActive]}>
                  Orden: {SORT_LABELS[sortMode]}
                </Text>
                <Ionicons name="close-circle" size={14} color={COLORS.amberBright} />
              </Pressable>
            ) : null}
            {hasAnyFilterOrSort ? (
              <Pressable
                onPress={resetAllFilters}
                style={[styles.chip, styles.removableChip]}
              >
                <Ionicons name="close-circle-outline" size={14} color={COLORS.amberBright} />
                <Text style={styles.clearChipsText}>Limpiar todo</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : null}

        {/* Resumen dinámico de resultados y control Abrir/Cerrar todas */}
        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            {flatBeers.length} {flatBeers.length === 1 ? 'cerveza' : 'cervezas'} ·{' '}
            {visibleBrands.length} {visibleBrands.length === 1 ? 'marca' : 'marcas'}
          </Text>
          {activeViewMode === 'brands' && visibleBrands.length > 0 ? (
            <Pressable onPress={toggleAllVisibleBrands} style={styles.expandAllBtn}>
              <Ionicons
                name={allVisibleExpanded ? 'chevron-collapse-outline' : 'chevron-expand-outline'}
                size={14}
                color={COLORS.amberBright}
              />
              <Text style={styles.expandAllText}>
                {allVisibleExpanded ? 'Cerrar todas' : 'Abrir todas'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    ),
    [
      offlineFallback,
      router,
      theme,
      data?.brands.length,
      data?.global.registeredCount,
      data?.global.totalCount,
      progressPct,
      searchQuery,
      filter,
      advancedFilterCount,
      activeViewMode,
      focusedBrandId,
      focusedBrandName,
      formatFilter,
      styleFilter,
      countryFilter,
      abvFilter,
      ratingFilter,
      sortMode,
      hasAnyFilterOrSort,
      resetAllFilters,
      flatBeers.length,
      visibleBrands.length,
      toggleAllVisibleBrands,
      allVisibleExpanded,
    ]
  );

  const listEmpty = useMemo(
    () => (
      <LinearGradient colors={GRADIENTS.card} style={[styles.emptySearchBox, SHADOWS.card]}>
        <Ionicons name="beer-outline" size={34} color={COLORS.textMuted} />
        <Text style={styles.emptyBrandFilter}>
          No encontramos cervezas con esos filtros.
        </Text>
        {hasAnyFilterOrSort ? (
          <Pressable onPress={resetAllFilters} style={styles.clearFiltersBtn}>
            <Text style={styles.clearFiltersText}>Restablecer filtros</Text>
          </Pressable>
        ) : null}
      </LinearGradient>
    ),
    [hasAnyFilterOrSort, resetAllFilters]
  );

  const renderListRow = useCallback(
    ({ item }: { item: BeerDexListRow }) => {
      if (item.type === 'brand') {
        return (
          <BrandAccordionItem
            brand={item.entry.brand}
            filteredBeers={item.entry.filteredBeers}
            hasFilteringActive={hasFilteringActive}
            isExpanded={expandedBrandIds.has(item.entry.brand.id)}
            onToggle={toggleBrand}
            onFlipToBack={handleFlipToBack}
            onNoteUpdated={handleNoteUpdated}
          />
        );
      }
      return (
        <View style={styles.beerPairRow}>
          {item.items.map(({ beer, brandName }) => (
            <BeerCard
              key={beer.id}
              beer={beer}
              brandName={brandName}
              onFlipToBack={handleFlipToBack}
              onNoteUpdated={handleNoteUpdated}
            />
          ))}
        </View>
      );
    },
    [hasFilteringActive, expandedBrandIds, toggleBrand, handleFlipToBack, handleNoteUpdated]
  );

  const keyExtractor = useCallback((item: BeerDexListRow) => item.key, []);

  if (loading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.amber} />
        <Text style={styles.loadingText}>Cargando tu BeerDex...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        style={styles.root}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        data={listRows}
        extraData={expandedBrandIds}
        keyExtractor={keyExtractor}
        renderItem={renderListRow}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchDex(true)}
            tintColor={COLORS.amber}
          />
        }
      />

      <Modal
        visible={filtersModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFiltersModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdropHit}
            onPress={() => setFiltersModalOpen(false)}
          />
          <View style={[styles.modalSheet, SHADOWS.card]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Ionicons name="options-outline" size={20} color={theme.bright} />
                <Text style={styles.modalTitle}>Filtros y orden</Text>
              </View>
              <Pressable
                onPress={() => setFiltersModalOpen(false)}
                hitSlop={8}
                style={styles.modalCloseBtn}
                accessibilityLabel="Cerrar filtros"
              >
                <Ionicons name="close" size={20} color={COLORS.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator
              contentContainerStyle={styles.modalBodyContent}
            >
              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Ordenar por</Text>
                <View style={styles.filterWrapGrid}>
                  {SORT_OPTIONS.map((item) => {
                    const active = sortMode === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => setSortMode(item.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Formato</Text>
                <View style={styles.filterWrapGrid}>
                  {(
                    [
                      { key: 'all', label: 'Todos' },
                      { key: 'lata', label: 'Lata' },
                      { key: 'botellin', label: 'Botellín' },
                      { key: 'litrona', label: 'Litrona' },
                    ] as const
                  ).map((item) => {
                    const active = formatFilter === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => setFormatFilter(item.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Estilo</Text>
                <View style={styles.filterWrapGrid}>
                  {STYLE_OPTIONS.map((st) => {
                    const active = styleFilter === st;
                    return (
                      <Pressable
                        key={st}
                        onPress={() => setStyleFilter(st)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {st === 'all' ? 'Todos' : st}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Graduación (ABV)</Text>
                <View style={styles.filterWrapGrid}>
                  {ABV_OPTIONS.map((item) => {
                    const active = abvFilter === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => setAbvFilter(item.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Tu valoración</Text>
                <View style={styles.filterWrapGrid}>
                  {RATING_OPTIONS.map((item) => {
                    const active = ratingFilter === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => setRatingFilter(item.key)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>País</Text>
                <View style={styles.filterWrapGrid}>
                  {countryOptions.map((ct) => {
                    const active = countryFilter === ct;
                    return (
                      <Pressable
                        key={ct}
                        onPress={() => setCountryFilter(ct)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {ct === 'all' ? 'Todos' : ct}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                onPress={resetAdvancedFilters}
                style={styles.modalClearBtn}
              >
                <Text style={styles.modalClearText}>Limpiar</Text>
              </Pressable>
              <Pressable
                onPress={() => setFiltersModalOpen(false)}
                style={styles.modalApplyWrap}
              >
                <LinearGradient
                  colors={theme.gradientBtn}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.modalApplyBtn}
                >
                  <Text style={styles.modalApplyText}>
                    Ver {flatBeers.length}{' '}
                    {flatBeers.length === 1 ? 'cerveza' : 'cervezas'}
                  </Text>
                </LinearGradient>
              </Pressable>
            </View>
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
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: SPACING.xxl,
  },
  headerContainer: {
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  center: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
  },
  offlineText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '700',
  },
  scanCta: {
    borderRadius: RADIUS.lg + 2,
    paddingVertical: 15,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  scanCtaText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  globalCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.sm + 2,
  },
  globalTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  globalLabel: {
    color: COLORS.amber,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  globalSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  globalRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  globalCounter: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 20,
    fontWeight: '900',
  },
  pctBadge: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  pctBadgeText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '900',
  },
  progressTrack: {
    height: 10,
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
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceGlass,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14.5,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: '#120E0C',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    padding: 4,
    gap: 4,
  },
  segmentPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
  },
  segmentPillActive: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
  },
  filterText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  filterTextActive: {
    color: COLORS.amberBright,
    fontWeight: '800',
  },
  chipsScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.borderGold,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextActive: {
    color: COLORS.amberBright,
  },
  brandSection: {
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    marginBottom: SPACING.md,
  },
  brandCompleted: {
    borderColor: COLORS.gold,
    borderWidth: 1.5,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md + 2,
    gap: SPACING.md,
  },
  brandInfo: {
    flex: 1,
    gap: 5,
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  brandName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '800',
    flexShrink: 1,
  },
  brandCountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  brandCountCompleted: {
    backgroundColor: COLORS.goldBg,
    borderColor: COLORS.gold,
  },
  brandCountText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '800',
  },
  brandCountTextCompleted: {
    color: COLORS.gold,
  },
  brandHistoryBox: {
    paddingHorizontal: SPACING.md + 2,
    paddingBottom: SPACING.md,
  },
  brandHistoryScroll: {
    maxHeight: 58,
  },
  brandHistoryScrollExpanded: {
    maxHeight: 112,
  },
  brandHistory: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  brandMiniTrack: {
    height: 4,
    backgroundColor: 'rgba(255, 224, 180, 0.08)',
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
    marginTop: 2,
  },
  brandMiniFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  chevronWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.amberBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBody: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
    backgroundColor: 'rgba(12, 9, 8, 0.3)',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  emptySearchBox: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyBrandFilter: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: SPACING.sm,
  },
  clearFiltersBtn: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  clearFiltersText: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '800',
  },
  atlasPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  atlasPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  filtersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  filtersBtnText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  filterCountBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  filterCountBadgeText: {
    color: COLORS.bg,
    fontSize: 11,
    fontWeight: '900',
  },
  viewModeTrack: {
    flexDirection: 'row',
    backgroundColor: '#120E0C',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    padding: 3,
    gap: 3,
  },
  viewModePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  viewModePillActive: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
  },
  viewModeText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  viewModeTextActive: {
    color: COLORS.amberBright,
    fontWeight: '800',
  },
  removableChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  clearChipsText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: 2,
  },
  summaryText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  expandAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  expandAllText: {
    color: COLORS.amberBright,
    fontSize: 11.5,
    fontWeight: '800',
  },
  brandMatchText: {
    color: COLORS.amberBright,
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
  },
  beerPairRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 3, 0.78)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  modalBackdropHit: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 680,
    maxHeight: '84%',
    backgroundColor: '#16110E',
    borderTopLeftRadius: RADIUS.xl + 4,
    borderTopRightRadius: RADIUS.xl + 4,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '800',
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBodyContent: {
    padding: SPACING.lg,
    gap: SPACING.lg,
  },
  filterSection: {
    gap: SPACING.sm,
  },
  filterSectionLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  filterWrapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: '#120D0A',
  },
  modalClearBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  modalClearText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  modalApplyWrap: {
    flex: 1,
  },
  modalApplyBtn: {
    borderRadius: RADIUS.lg,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalApplyText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '900',
  },
});
