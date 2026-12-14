import { eq } from 'drizzle-orm';
import { AppDatabase, schema } from '../db';
import { computeMaxConsecutiveDays } from './achievementEngine';
import { getCachedAchievements, getCachedBeers, getCachedBrands } from './catalogCache';

export interface CollectorStatsDto {
  totalRegistered: number;
  totalCatalog: number;
  completionPct: number;
  averageRating: number | null;
  averageAbv: number | null;
  maxStreakDays: number;
  currentStreakDays: number;
  favoriteStyle: { name: string; count: number } | null;
  favoriteCountry: { name: string; count: number } | null;
  favoriteBrand: {
    brandId: number;
    name: string;
    count: number;
    total: number;
    avgRating: number;
  } | null;
  dominantFormat: { format: 'botellin' | 'lata' | 'litrona'; count: number } | null;
  formatBreakdown: Array<{ format: 'botellin' | 'lata' | 'litrona'; count: number; total: number }>;
  styleBreakdown: Array<{ style: string; count: number; total: number }>;
  monthlyActivity: Array<{ month: string; label: string; count: number }>;
}

export interface HighlightItemDto {
  kind: 'brand' | 'achievement';
  title: string;
  subtitle: string;
  progress: number;
  target: number;
  remaining: number;
  pct: number;
  brandId?: number;
  brandName?: string;
  achievementId?: number;
  missingBeersSample?: Array<{ id: number; name: string; format: string }>;
}

export interface CollectorHighlightsDto {
  nextConquest: HighlightItemDto | null;
  almostCompletedBrands: Array<{
    brandId: number;
    name: string;
    logoUrl: string | null;
    registeredCount: number;
    totalCount: number;
    remaining: number;
    pct: number;
    missingBeersSample: Array<{ id: number; name: string; format: string }>;
  }>;
  closestAchievement: {
    id: number;
    name: string;
    description: string;
    category: string;
    currentProgress: number;
    targetValue: number;
    pct: number;
    rewardChapas: number;
  } | null;
}

const MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function computeCurrentStreakDays(dates: Date[]): number {
  if (dates.length === 0) return 0;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const dayMillis = Array.from(
    new Set(
      dates.map((d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
    )
  ).sort((a, b) => b - a);

  const now = new Date();
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (todayMs - dayMillis[0] > ONE_DAY_MS) {
    return 0;
  }

  let streak = 1;
  for (let i = 1; i < dayMillis.length; i += 1) {
    if (dayMillis[i - 1] - dayMillis[i] === ONE_DAY_MS) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

function getLastNMonthKeys(n: number): Array<{ key: string; label: string }> {
  const now = new Date();
  const out: Array<{ key: string; label: string }> = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    out.push({ key, label: MONTH_LABELS[m] });
  }
  return out;
}

export async function getUserStatsSummary(
  db: AppDatabase,
  userId: string
): Promise<CollectorStatsDto> {
  const [allBrands, allBeers, userBeers] = await Promise.all([
    getCachedBrands(db),
    getCachedBeers(db),
    db
      .select({
        beerId: schema.userBeers.beerId,
        rating: schema.userBeers.rating,
        registeredAt: schema.userBeers.registeredAt,
        brandId: schema.beers.brandId,
        format: schema.beers.format,
        style: schema.beers.style,
        abv: schema.beers.abv,
        country: schema.beers.country,
      })
      .from(schema.userBeers)
      .innerJoin(schema.beers, eq(schema.userBeers.beerId, schema.beers.id))
      .where(eq(schema.userBeers.userId, userId)),
  ]);

  const brandNameById = new Map(allBrands.map((b) => [b.id, b.name]));
  const totalByBrand = new Map<number, number>();
  const totalByFormat = new Map<'botellin' | 'lata' | 'litrona', number>();
  const totalByStyle = new Map<string, number>();

  for (const b of allBeers) {
    totalByBrand.set(b.brandId, (totalByBrand.get(b.brandId) ?? 0) + 1);
    totalByFormat.set(b.format, (totalByFormat.get(b.format) ?? 0) + 1);
    totalByStyle.set(b.style, (totalByStyle.get(b.style) ?? 0) + 1);
  }

  let ratingSum = 0;
  let abvSum = 0;
  const regByStyle = new Map<string, number>();
  const regByCountry = new Map<string, number>();
  const regByFormat = new Map<'botellin' | 'lata' | 'litrona', number>();
  const regByBrand = new Map<number, { count: number; ratingSum: number }>();
  const regByMonth = new Map<string, number>();
  const regDates: Date[] = [];

  for (const ub of userBeers) {
    ratingSum += ub.rating;
    abvSum += Number(ub.abv);
    regByStyle.set(ub.style, (regByStyle.get(ub.style) ?? 0) + 1);
    regByCountry.set(ub.country, (regByCountry.get(ub.country) ?? 0) + 1);
    regByFormat.set(ub.format, (regByFormat.get(ub.format) ?? 0) + 1);

    const bStats = regByBrand.get(ub.brandId) ?? { count: 0, ratingSum: 0 };
    bStats.count += 1;
    bStats.ratingSum += ub.rating;
    regByBrand.set(ub.brandId, bStats);

    const dt = new Date(ub.registeredAt);
    regDates.push(dt);
    const mKey = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    regByMonth.set(mKey, (regByMonth.get(mKey) ?? 0) + 1);
  }

  const pickTop = <K>(map: Map<K, number>): { key: K; count: number } | null => {
    let best: { key: K; count: number } | null = null;
    for (const [key, count] of map.entries()) {
      if (!best || count > best.count) {
        best = { key, count };
      }
    }
    return best;
  };

  const topStyle = pickTop(regByStyle);
  const topCountry = pickTop(regByCountry);
  const topFormat = pickTop(regByFormat);

  let favoriteBrand: CollectorStatsDto['favoriteBrand'] = null;
  for (const [brandId, st] of regByBrand.entries()) {
    const avg = Math.round((st.ratingSum / st.count) * 10) / 10;
    if (
      !favoriteBrand ||
      st.count > favoriteBrand.count ||
      (st.count === favoriteBrand.count && avg > favoriteBrand.avgRating)
    ) {
      favoriteBrand = {
        brandId,
        name: brandNameById.get(brandId) ?? 'Marca',
        count: st.count,
        total: totalByBrand.get(brandId) ?? st.count,
        avgRating: avg,
      };
    }
  }

  const formatsOrder: Array<'botellin' | 'lata' | 'litrona'> = [
    'botellin',
    'lata',
    'litrona',
  ];
  const formatBreakdown = formatsOrder.map((format) => ({
    format,
    count: regByFormat.get(format) ?? 0,
    total: totalByFormat.get(format) ?? 0,
  }));

  const styleBreakdown = Array.from(totalByStyle.entries())
    .map(([style, total]) => ({
      style,
      count: regByStyle.get(style) ?? 0,
      total,
    }))
    .sort((a, b) => b.count - a.count || b.total - a.total);

  const months = getLastNMonthKeys(6);
  const monthlyActivity = months.map((m) => ({
    month: m.key,
    label: m.label,
    count: regByMonth.get(m.key) ?? 0,
  }));

  const totalCatalog = allBeers.length;
  const totalRegistered = userBeers.length;

  return {
    totalRegistered,
    totalCatalog,
    completionPct: totalCatalog > 0 ? Math.round((totalRegistered / totalCatalog) * 100) : 0,
    averageRating:
      totalRegistered > 0 ? Math.round((ratingSum / totalRegistered) * 10) / 10 : null,
    averageAbv:
      totalRegistered > 0 ? Math.round((abvSum / totalRegistered) * 10) / 10 : null,
    maxStreakDays: computeMaxConsecutiveDays(regDates),
    currentStreakDays: computeCurrentStreakDays(regDates),
    favoriteStyle: topStyle ? { name: topStyle.key, count: topStyle.count } : null,
    favoriteCountry: topCountry ? { name: topCountry.key, count: topCountry.count } : null,
    favoriteBrand,
    dominantFormat: topFormat ? { format: topFormat.key, count: topFormat.count } : null,
    formatBreakdown,
    styleBreakdown,
    monthlyActivity,
  };
}

export async function getUserHighlights(
  db: AppDatabase,
  userId: string
): Promise<CollectorHighlightsDto> {
  const [allBrands, allBeers, allAchievements, userBeers, userAchs] = await Promise.all([
    getCachedBrands(db),
    getCachedBeers(db),
    getCachedAchievements(db),
    db
      .select({ beerId: schema.userBeers.beerId })
      .from(schema.userBeers)
      .where(eq(schema.userBeers.userId, userId)),
    db
      .select()
      .from(schema.userAchievements)
      .where(eq(schema.userAchievements.userId, userId)),
  ]);

  const unlockedBeerIds = new Set(userBeers.map((u) => u.beerId));
  const beersByBrand = new Map<number, typeof allBeers>();
  for (const beer of allBeers) {
    const arr = beersByBrand.get(beer.brandId) ?? [];
    arr.push(beer);
    beersByBrand.set(beer.brandId, arr);
  }

  const inProgressBrands = allBrands
    .map((brand) => {
      const beers = beersByBrand.get(brand.id) ?? [];
      const registeredCount = beers.filter((b) => unlockedBeerIds.has(b.id)).length;
      const totalCount = beers.length;
      const remaining = Math.max(0, totalCount - registeredCount);
      const pct = totalCount > 0 ? Math.round((registeredCount / totalCount) * 100) : 0;
      const missingBeersSample = beers
        .filter((b) => !unlockedBeerIds.has(b.id))
        .slice(0, 3)
        .map((b) => ({ id: b.id, name: b.name, format: b.format }));
      return {
        brandId: brand.id,
        name: brand.name,
        logoUrl: brand.logoUrl ?? null,
        registeredCount,
        totalCount,
        remaining,
        pct,
        missingBeersSample,
      };
    })
    .filter((b) => b.totalCount > 0 && b.registeredCount > 0 && b.remaining > 0)
    .sort((a, b) => a.remaining - b.remaining || b.pct - a.pct);

  const almostCompletedBrands = inProgressBrands.slice(0, 3);

  const uaMap = new Map(userAchs.map((ua) => [ua.achievementId, ua]));
  const pendingAchievements = allAchievements
    .filter((a) => a.id >= 1 && a.id <= 174 && a.targetValue > 0)
    .map((ach) => {
      const ua = uaMap.get(ach.id);
      const unlocked = Boolean(ua?.unlocked);
      const currentProgress = ua?.currentProgress ?? 0;
      const pct = Math.min(99, Math.round((currentProgress / ach.targetValue) * 100));
      return {
        ach,
        unlocked,
        currentProgress,
        remaining: Math.max(1, ach.targetValue - currentProgress),
        ratio: currentProgress / ach.targetValue,
        pct,
      };
    })
    .filter((item) => !item.unlocked)
    .sort((a, b) => b.ratio - a.ratio || a.remaining - b.remaining || b.ach.rewardChapas - a.ach.rewardChapas);

  const hasAnyUnlockedAchievement = userAchs.some((ua) => ua.unlocked);
  const firstSipAch = pendingAchievements.find((item) => item.ach.id === 1) ?? null;

  const topAch =
    !hasAnyUnlockedAchievement && firstSipAch
      ? firstSipAch
      : (pendingAchievements[0] ?? null);
  const closestAchievement: CollectorHighlightsDto['closestAchievement'] = topAch
    ? {
        id: topAch.ach.id,
        name: topAch.ach.name,
        description: topAch.ach.description,
        category: topAch.ach.category,
        currentProgress: topAch.currentProgress,
        targetValue: topAch.ach.targetValue,
        pct: topAch.pct,
        rewardChapas: topAch.ach.rewardChapas,
      }
    : null;

  let nextConquest: HighlightItemDto | null = null;
  const hotBrand = inProgressBrands.find((b) => b.remaining <= 3);

  if (!hasAnyUnlockedAchievement && firstSipAch) {
    nextConquest = {
      kind: 'achievement',
      title: `Siguiente objetivo: «${firstSipAch.ach.name}»`,
      subtitle: `${firstSipAch.ach.description} (+${firstSipAch.ach.rewardChapas} Chapas)`,
      progress: firstSipAch.currentProgress,
      target: firstSipAch.ach.targetValue,
      remaining: firstSipAch.remaining,
      pct: firstSipAch.pct,
      achievementId: firstSipAch.ach.id,
    };
  } else if (hotBrand) {
    nextConquest = {
      kind: 'brand',
      title:
        hotBrand.remaining === 1
          ? `¡A 1 cerveza de completar ${hotBrand.name}!`
          : `¡A ${hotBrand.remaining} cervezas de completar ${hotBrand.name}!`,
      subtitle: 'Completa la marca para ganar +50 Chapas extra y avanzar en tus logros.',
      progress: hotBrand.registeredCount,
      target: hotBrand.totalCount,
      remaining: hotBrand.remaining,
      pct: hotBrand.pct,
      brandId: hotBrand.brandId,
      brandName: hotBrand.name,
      missingBeersSample: hotBrand.missingBeersSample,
    };
  } else if (topAch && topAch.ratio >= 0.5) {
    nextConquest = {
      kind: 'achievement',
      title: `Casi desbloqueas «${topAch.ach.name}»`,
      subtitle: `${topAch.ach.description} (+${topAch.ach.rewardChapas} Chapas)`,
      progress: topAch.currentProgress,
      target: topAch.ach.targetValue,
      remaining: topAch.remaining,
      pct: topAch.pct,
      achievementId: topAch.ach.id,
    };
  } else if (inProgressBrands[0]) {
    const b = inProgressBrands[0];
    nextConquest = {
      kind: 'brand',
      title: `Continúa ${b.name} (${b.registeredCount}/${b.totalCount})`,
      subtitle: `Te faltan ${b.remaining} cervezas para el 100 % (+50 Chapas).`,
      progress: b.registeredCount,
      target: b.totalCount,
      remaining: b.remaining,
      pct: b.pct,
      brandId: b.brandId,
      brandName: b.name,
      missingBeersSample: b.missingBeersSample,
    };
  } else if (topAch) {
    nextConquest = {
      kind: 'achievement',
      title: `Siguiente objetivo: «${topAch.ach.name}»`,
      subtitle: `${topAch.ach.description} (+${topAch.ach.rewardChapas} Chapas)`,
      progress: topAch.currentProgress,
      target: topAch.ach.targetValue,
      remaining: topAch.remaining,
      pct: topAch.pct,
      achievementId: topAch.ach.id,
    };
  }

  return {
    nextConquest,
    almostCompletedBrands,
    closestAchievement,
  };
}
