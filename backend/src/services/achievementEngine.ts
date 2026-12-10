import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { AppDatabase, schema } from '../db';
import {
  getCachedAchievements,
  getCachedBeers,
  getCachedBrands,
  getCachedCosmetics,
  getCachedIcons,
  getCachedTitles,
} from './catalogCache';
import {
  ActiveRelicInstance,
  calculateAchievementRewardChapas,
  clampRelicLevel,
  getActiveUserRelics,
} from './relicService';

export interface NewlyUnlockedAchievement {
  id: number;
  code: string;
  name: string;
  description: string;
  rewardChapas: number;
  rewardTitle: { id: number; name: string } | null;
  rewardIcon: { id: number; name: string; imageUrl: string } | null;
  rewardCosmetic: {
    id: number;
    code: string;
    type: 'frame' | 'card_style' | 'relic' | 'color_theme';
    name: string;
    previewKey: string;
  } | null;
}

const ARTISANAL_ES_BRANDS = new Set([
  'La Virgen',
  'La Sagra',
  "DouGall's",
  'Arriaca',
  'La Cibeles',
  'Tyris',
  'Basqueland',
  'La Salve',
]);

const TRAPPIST_ABBEY_BRANDS = new Set([
  'Leffe',
  'Grimbergen',
  'Chimay',
  'Affligem',
  'Tripel Karmeliet',
  'Pauwel Kwak',
  'Westmalle',
  'Rochefort',
]);

const ASIAN_COUNTRIES = new Set(['japon', 'china', 'singapur', 'tailandia']);
const LATAM_COUNTRIES = new Set(['mexico', 'argentina', 'peru']);

export function computeMaxConsecutiveDays(dates: Date[]): number {
  if (dates.length === 0) return 0;

  const uniqueDayMillis = Array.from(
    new Set(
      dates.map((d) =>
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
      )
    )
  ).sort((a, b) => a - b);

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  let maxStreak = 1;
  let currentStreak = 1;

  for (let i = 1; i < uniqueDayMillis.length; i += 1) {
    if (uniqueDayMillis[i] - uniqueDayMillis[i - 1] === ONE_DAY_MS) {
      currentStreak += 1;
      if (currentStreak > maxStreak) {
        maxStreak = currentStreak;
      }
    } else {
      currentStreak = 1;
    }
  }

  return maxStreak;
}

function computeMaxInSameIsoWeek(dates: Date[]): number {
  if (dates.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const dt of dates) {
    const d = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    const key = `${d.getUTCFullYear()}-W${weekNo}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(...counts.values());
}

function computeMaxInSameMonth(dates: Date[]): number {
  if (dates.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const dt of dates) {
    const key = `${dt.getUTCFullYear()}-${dt.getUTCMonth() + 1}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(...counts.values());
}

export async function ensureUserAchievements(db: AppDatabase, userId: string): Promise<void> {
  const [userExists, allAchievements] = await Promise.all([
    db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, userId)),
    getCachedAchievements(db),
  ]);
  if (userExists.length === 0 || allAchievements.length === 0) return;

  await db
    .insert(schema.userAchievements)
    .values(
      allAchievements.map((ach) => ({
        userId,
        achievementId: ach.id,
        currentProgress: 0,
        unlocked: false,
        unlockedAt: null,
      }))
    )
    .onConflictDoNothing();
}

export async function getAcceptedFriendIds(db: AppDatabase, userId: string): Promise<string[]> {
  const rows = await db
    .select({
      requesterId: schema.friendships.requesterId,
      addresseeId: schema.friendships.addresseeId,
    })
    .from(schema.friendships)
    .where(
      and(
        eq(schema.friendships.status, 'accepted'),
        or(
          eq(schema.friendships.requesterId, userId),
          eq(schema.friendships.addresseeId, userId)
        )
      )
    );

  return rows.map((row) =>
    row.requesterId === userId ? row.addresseeId : row.requesterId
  );
}

function normalizeCountry(country: string): string {
  return country
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function normalizeCanonicalStyle(styleRaw: string, abvNum: number): string {
  const s = styleRaw.toLowerCase().trim();
  if (abvNum === 0 || s.includes('0,0') || s.includes('0.0') || s.includes('sin alcohol')) {
    return '0,0%';
  }
  if (s.includes('ipa')) return 'IPA';
  if (s.includes('negra')) return 'Negra';
  if (s.includes('tostada')) return 'Tostada';
  if (s.includes('trigo')) return 'Trigo';
  if (s.includes('lager')) return 'Lager';
  return styleRaw.trim();
}

function buildNewlyUnlockedItem(
  ach: {
    id: number;
    code: string;
    name: string;
    description: string;
    rewardTitleId: number | null;
    rewardIconId: number | null;
    rewardCosmeticId: number | null;
  },
  rewardChapas: number,
  titleById: Map<number, { id: number; name: string }>,
  iconById: Map<number, { id: number; name: string; imageUrl: string }>,
  cosmeticById: Map<
    number,
    {
      id: number;
      code: string;
      type: 'frame' | 'card_style' | 'relic' | 'color_theme';
      name: string;
      previewKey: string;
    }
  >
): NewlyUnlockedAchievement {
  const rTitle = ach.rewardTitleId ? titleById.get(ach.rewardTitleId) : undefined;
  const rIcon = ach.rewardIconId ? iconById.get(ach.rewardIconId) : undefined;
  const rCosmetic = ach.rewardCosmeticId
    ? cosmeticById.get(ach.rewardCosmeticId)
    : undefined;
  return {
    id: ach.id,
    code: ach.code,
    name: ach.name,
    description: ach.description,
    rewardChapas,
    rewardTitle: rTitle ? { id: rTitle.id, name: rTitle.name } : null,
    rewardIcon: rIcon
      ? { id: rIcon.id, name: rIcon.name, imageUrl: rIcon.imageUrl }
      : null,
    rewardCosmetic: rCosmetic
      ? {
          id: rCosmetic.id,
          code: rCosmetic.code,
          type: rCosmetic.type,
          name: rCosmetic.name,
          previewKey: rCosmetic.previewKey,
        }
      : null,
  };
}

export async function evaluateAchievements(
  db: AppDatabase,
  userId: string,
  options?: { activeRelics?: ActiveRelicInstance[] }
): Promise<NewlyUnlockedAchievement[]> {
  const [
    userRows,
    allAchievements,
    allTitles,
    allIcons,
    allCosmetics,
    allBrands,
    allCatalogBeers,
    userBeerRows,
    existingRows,
    flipRows,
    visitRows,
    userIconRows,
    userTitleRows,
    userCosmeticRows,
    acceptedFriendIds,
  ] = await Promise.all([
    db.select().from(schema.users).where(eq(schema.users.id, userId)),
    getCachedAchievements(db),
    getCachedTitles(db),
    getCachedIcons(db),
    getCachedCosmetics(db),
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
    db
      .select()
      .from(schema.userAchievements)
      .where(eq(schema.userAchievements.userId, userId)),
    db
      .select({ beerId: schema.userBeerFlips.beerId })
      .from(schema.userBeerFlips)
      .where(eq(schema.userBeerFlips.userId, userId)),
    db
      .select({ visitedUserId: schema.userProfileVisits.visitedUserId })
      .from(schema.userProfileVisits)
      .where(eq(schema.userProfileVisits.visitorId, userId)),
    db
      .select({ iconId: schema.userIcons.iconId })
      .from(schema.userIcons)
      .where(eq(schema.userIcons.userId, userId)),
    db
      .select({ titleId: schema.userTitles.titleId })
      .from(schema.userTitles)
      .where(eq(schema.userTitles.userId, userId)),
    db
      .select({
        cosmeticId: schema.userCosmetics.cosmeticId,
        level: schema.userCosmetics.level,
      })
      .from(schema.userCosmetics)
      .where(eq(schema.userCosmetics.userId, userId)),
    getAcceptedFriendIds(db, userId),
  ]);

  const userRow = userRows[0];
  if (!userRow) {
    return [];
  }

  let resolvedExistingRows = existingRows;
  if (resolvedExistingRows.length < allAchievements.length) {
    await ensureUserAchievements(db, userId);
    resolvedExistingRows = await db
      .select()
      .from(schema.userAchievements)
      .where(eq(schema.userAchievements.userId, userId));
  }

  const titleById = new Map(allTitles.map((t) => [t.id, t]));
  const iconById = new Map(allIcons.map((i) => [i.id, i]));
  const cosmeticById = new Map(allCosmetics.map((c) => [c.id, c]));
  const brandNameById = new Map(allBrands.map((b) => [b.id, b.name]));
  const existingByAchId = new Map(resolvedExistingRows.map((r) => [r.achievementId, r]));

  // Totales del catálogo por marca
  const totalBeersByBrand = new Map<number, number>();
  for (const beer of allCatalogBeers) {
    totalBeersByBrand.set(beer.brandId, (totalBeersByBrand.get(beer.brandId) ?? 0) + 1);
  }

  // Métricas de colección del usuario
  const totalUserBeers = userBeerRows.length;
  const registeredByBrand = new Map<number, number>();
  let lataCount = 0;
  let botellinCount = 0;
  let litronaCount = 0;
  let alcoholFreeCount = 0;
  let lagerCount = 0;
  let tostadaCount = 0;
  let negraCount = 0;
  let ipaCount = 0;
  let trigoCount = 0;
  let highAbv7Count = 0;
  let highAbv8Count = 0;
  let highAbv10Count = 0;
  let lowAbvLightCount = 0;

  let spainCount = 0;
  let portugalCount = 0;
  let belgiumCount = 0;
  let germanyCount = 0;
  let ukIrelandCount = 0;
  let italyCount = 0;
  let franceCount = 0;
  let beneluxNordicCount = 0;
  let czechCount = 0;
  let usaCount = 0;
  let mexicoCount = 0;
  let latamCount = 0;
  let japanCount = 0;

  const styleCounts = new Map<string, number>();
  const asianCountriesSet = new Set<string>();
  const distinctCountriesSet = new Set<string>();

  let fiveStarCount = 0;
  let oneStarCount = 0;
  let ratedBeersCount = 0;
  const distinctRatingsSet = new Set<number>();
  const registeredDates: Date[] = [];

  for (const ub of userBeerRows) {
    registeredByBrand.set(ub.brandId, (registeredByBrand.get(ub.brandId) ?? 0) + 1);

    if (ub.format === 'lata') lataCount += 1;
    else if (ub.format === 'botellin') botellinCount += 1;
    else if (ub.format === 'litrona') litronaCount += 1;

    const abvNum = Number(ub.abv);
    const canonicalStyle = normalizeCanonicalStyle(ub.style, abvNum);
    styleCounts.set(canonicalStyle, (styleCounts.get(canonicalStyle) ?? 0) + 1);

    if (canonicalStyle === '0,0%') alcoholFreeCount += 1;
    else if (canonicalStyle === 'Lager') lagerCount += 1;
    else if (canonicalStyle === 'Tostada') tostadaCount += 1;
    else if (canonicalStyle === 'Negra') negraCount += 1;
    else if (canonicalStyle === 'IPA') ipaCount += 1;
    else if (canonicalStyle === 'Trigo') trigoCount += 1;

    if (Number.isFinite(abvNum)) {
      if (abvNum >= 7) highAbv7Count += 1;
      if (abvNum >= 8) highAbv8Count += 1;
      if (abvNum >= 10) highAbv10Count += 1;
      if (abvNum > 0 && abvNum <= 3.5) lowAbvLightCount += 1;
    }

    const normCountry = normalizeCountry(ub.country);
    if (normCountry) distinctCountriesSet.add(normCountry);

    if (normCountry === 'espana') spainCount += 1;
    else if (normCountry === 'portugal') portugalCount += 1;
    else if (normCountry === 'belgica') belgiumCount += 1;
    else if (normCountry === 'alemania') germanyCount += 1;
    else if (normCountry === 'reino unido' || normCountry === 'irlanda') ukIrelandCount += 1;
    else if (normCountry === 'italia') italyCount += 1;
    else if (normCountry === 'francia') franceCount += 1;
    else if (normCountry === 'paises bajos' || normCountry === 'dinamarca') beneluxNordicCount += 1;
    else if (normCountry === 'republica checa') czechCount += 1;
    else if (normCountry === 'estados unidos') usaCount += 1;
    else if (normCountry === 'mexico') mexicoCount += 1;
    else if (normCountry === 'japon') japanCount += 1;

    if (LATAM_COUNTRIES.has(normCountry)) latamCount += 1;
    if (ASIAN_COUNTRIES.has(normCountry)) asianCountriesSet.add(normCountry);

    if (typeof ub.rating === 'number' && ub.rating >= 1 && ub.rating <= 5) {
      ratedBeersCount += 1;
      const rounded = Math.round(ub.rating);
      if (rounded >= 1 && rounded <= 5) {
        distinctRatingsSet.add(rounded);
      }
      if (ub.rating === 5) fiveStarCount += 1;
      if (ub.rating === 1) oneStarCount += 1;
    }

    registeredDates.push(new Date(ub.registeredAt));
  }

  let completedBrandsCount = 0;
  let completedArtisanalEsBrandsCount = 0;
  let registeredTrappistBrandsCount = 0;

  for (const [brandId, count] of registeredByBrand.entries()) {
    const brandName = brandNameById.get(brandId) ?? '';
    if (count >= 1 && TRAPPIST_ABBEY_BRANDS.has(brandName)) {
      registeredTrappistBrandsCount += 1;
    }
    const total = totalBeersByBrand.get(brandId) ?? 0;
    if (total > 0 && count >= total) {
      completedBrandsCount += 1;
      if (ARTISANAL_ES_BRANDS.has(brandName)) {
        completedArtisanalEsBrandsCount += 1;
      }
    }
  }

  const registeredBrandsCount = registeredByBrand.size;
  const maxInSameWeek = computeMaxInSameIsoWeek(registeredDates);
  const maxInSameMonth = computeMaxInSameMonth(registeredDates);
  const maxStreak = computeMaxConsecutiveDays(registeredDates);
  const flipsCount = flipRows.length;

  const formatBalanceProgress =
    (lataCount >= 10 ? 1 : 0) +
    (botellinCount >= 10 ? 1 : 0) +
    (litronaCount >= 5 ? 1 : 0);

  const canonicalStyleKeys = ['0,0%', 'Lager', 'Tostada', 'Negra', 'IPA', 'Trigo'];
  const distinctStylesCount = canonicalStyleKeys.filter(
    (k) => (styleCounts.get(k) ?? 0) >= 1
  ).length;
  const stylesWith5Count = canonicalStyleKeys.filter(
    (k) => (styleCounts.get(k) ?? 0) >= 5
  ).length;

  // Amigos, visitas y vitrinas visitadas
  const acceptedFriendSet = new Set(acceptedFriendIds);
  const visitedFriendIds = visitRows
    .map((v) => v.visitedUserId)
    .filter((id) => acceptedFriendSet.has(id));
  const visitedFriendsCount = visitedFriendIds.length;

  let friendsWithCompletedBrandCount = 0;
  let friendsWith10BeersCount = 0;
  let friendsWith50BeersCount = 0;
  let surpassedFriendCount = 0;
  let maxFriendBeers = -1;
  let visitedFriendsWithFullShowcaseCount = 0;

  if (acceptedFriendIds.length > 0) {
    const [friendBeers, visitedFriendUsers] = await Promise.all([
      db
        .select({
          userId: schema.userBeers.userId,
          brandId: schema.beers.brandId,
        })
        .from(schema.userBeers)
        .innerJoin(schema.beers, eq(schema.userBeers.beerId, schema.beers.id))
        .where(inArray(schema.userBeers.userId, acceptedFriendIds)),
      visitedFriendIds.length > 0
        ? db
            .select({
              id: schema.users.id,
              slot1: schema.users.showcaseSlot1Id,
              slot2: schema.users.showcaseSlot2Id,
              slot3: schema.users.showcaseSlot3Id,
            })
            .from(schema.users)
            .where(inArray(schema.users.id, visitedFriendIds))
        : Promise.resolve([]),
    ]);

    const friendTotalBeersMap = new Map<string, number>();
    const friendBrandCountsMap = new Map<string, Map<number, number>>();

    for (const row of friendBeers) {
      friendTotalBeersMap.set(
        row.userId,
        (friendTotalBeersMap.get(row.userId) ?? 0) + 1
      );
      let brandMap = friendBrandCountsMap.get(row.userId);
      if (!brandMap) {
        brandMap = new Map<number, number>();
        friendBrandCountsMap.set(row.userId, brandMap);
      }
      brandMap.set(row.brandId, (brandMap.get(row.brandId) ?? 0) + 1);
    }

    for (const friendId of acceptedFriendIds) {
      const fTotal = friendTotalBeersMap.get(friendId) ?? 0;
      if (fTotal > maxFriendBeers) maxFriendBeers = fTotal;
      if (fTotal >= 10) friendsWith10BeersCount += 1;
      if (fTotal >= 50) friendsWith50BeersCount += 1;
      if (totalUserBeers > fTotal) surpassedFriendCount = 1;

      const fBrands = friendBrandCountsMap.get(friendId);
      if (fBrands) {
        let hasCompleted = false;
        for (const [brandId, cnt] of fBrands.entries()) {
          const total = totalBeersByBrand.get(brandId) ?? 0;
          if (total > 0 && cnt >= total) {
            hasCompleted = true;
            break;
          }
        }
        if (hasCompleted) friendsWithCompletedBrandCount += 1;
      }
    }

    for (const u of visitedFriendUsers) {
      if (
        u.slot1 !== null &&
        u.slot2 !== null &&
        u.slot3 !== null &&
        new Set([u.slot1, u.slot2, u.slot3]).size === 3
      ) {
        visitedFriendsWithFullShowcaseCount += 1;
      }
    }
  }

  const isGroupLeader =
    acceptedFriendIds.length >= 3 && totalUserBeers > maxFriendBeers ? 1 : 0;

  // Primer bloque de progresos (#1–#118 y #139–#174) antes de evaluar La Bodega y Reliquias (#119–#138)
  const rawProgressById: Record<number, number> = {
    // 1. Colección de Cervezas (1–24)
    1: totalUserBeers,
    2: totalUserBeers,
    3: totalUserBeers,
    4: totalUserBeers,
    5: totalUserBeers,
    6: totalUserBeers,
    7: totalUserBeers,
    8: totalUserBeers,
    9: totalUserBeers,
    10: totalUserBeers,
    11: totalUserBeers,
    12: totalUserBeers,
    13: totalUserBeers,
    14: totalUserBeers,
    15: totalUserBeers,
    16: totalUserBeers,
    17: totalUserBeers,
    18: totalUserBeers,
    19: totalUserBeers,
    20: totalUserBeers,
    21: totalUserBeers,
    22: totalUserBeers,
    23: maxInSameWeek,
    24: maxInSameMonth,

    // 2. Marcas y Descubrimiento (25–46)
    25: completedBrandsCount,
    26: completedBrandsCount,
    27: completedBrandsCount,
    28: completedBrandsCount,
    29: completedBrandsCount,
    30: completedBrandsCount,
    31: completedBrandsCount,
    32: completedBrandsCount,
    33: completedBrandsCount,
    34: completedBrandsCount,
    35: completedBrandsCount,
    36: completedBrandsCount,
    37: registeredBrandsCount,
    38: registeredBrandsCount,
    39: registeredBrandsCount,
    40: registeredBrandsCount,
    41: registeredBrandsCount,
    42: registeredBrandsCount,
    43: registeredBrandsCount,
    44: registeredBrandsCount,
    45: completedArtisanalEsBrandsCount,
    46: registeredTrappistBrandsCount,

    // 3. Formatos (47–66)
    47: lataCount,
    48: lataCount,
    49: lataCount,
    50: lataCount,
    51: lataCount,
    52: lataCount,
    53: lataCount,
    54: botellinCount,
    55: botellinCount,
    56: botellinCount,
    57: botellinCount,
    58: botellinCount,
    59: botellinCount,
    60: botellinCount,
    61: botellinCount,
    62: litronaCount,
    63: litronaCount,
    64: litronaCount,
    65: litronaCount,
    66: formatBalanceProgress,

    // 4. Estilos y Graduación (67–94)
    67: alcoholFreeCount,
    68: alcoholFreeCount,
    69: alcoholFreeCount,
    70: alcoholFreeCount,
    71: alcoholFreeCount,
    72: negraCount + tostadaCount + ipaCount,
    73: lagerCount,
    74: lagerCount,
    75: lagerCount,
    76: tostadaCount,
    77: tostadaCount,
    78: tostadaCount,
    79: negraCount,
    80: negraCount,
    81: negraCount,
    82: ipaCount,
    83: ipaCount,
    84: ipaCount,
    85: trigoCount,
    86: trigoCount,
    87: trigoCount,
    88: distinctStylesCount,
    89: stylesWith5Count,
    90: highAbv7Count,
    91: highAbv7Count,
    92: highAbv8Count,
    93: highAbv10Count,
    94: lowAbvLightCount,

    // 5. Geografía y Rutas (95–118)
    95: spainCount,
    96: spainCount,
    97: spainCount,
    98: portugalCount,
    99: portugalCount,
    100: belgiumCount,
    101: belgiumCount,
    102: germanyCount,
    103: germanyCount,
    104: ukIrelandCount,
    105: ukIrelandCount,
    106: italyCount,
    107: franceCount,
    108: beneluxNordicCount,
    109: czechCount,
    110: usaCount,
    111: mexicoCount,
    112: latamCount,
    113: japanCount,
    114: asianCountriesSet.size,
    115: distinctCountriesSet.size,
    116: distinctCountriesSet.size,
    117: distinctCountriesSet.size,
    118: distinctCountriesSet.size,

    // 7. Social y Amigos (139–152)
    139: acceptedFriendIds.length,
    140: acceptedFriendIds.length,
    141: acceptedFriendIds.length,
    142: acceptedFriendIds.length,
    143: acceptedFriendIds.length,
    144: visitedFriendsCount,
    145: visitedFriendsCount,
    146: friendsWithCompletedBrandCount,
    147: friendsWithCompletedBrandCount,
    148: surpassedFriendCount,
    149: isGroupLeader,
    150: friendsWith10BeersCount,
    151: friendsWith50BeersCount,
    152: visitedFriendsWithFullShowcaseCount,

    // 8. Perfil y Constancia (153–174)
    153: fiveStarCount,
    154: fiveStarCount,
    155: oneStarCount,
    156: distinctRatingsSet.size,
    157: ratedBeersCount,
    158: ratedBeersCount,
    159: ratedBeersCount,
    160: ratedBeersCount,
    161: userRow.hasChangedIcon ? 1 : 0,
    162: userRow.hasEquippedUnlockedTitle ? 1 : 0,
    163: flipsCount,
    164: flipsCount,
    165: flipsCount,
    166: flipsCount,
    167: flipsCount,
    168: maxStreak,
    169: maxStreak,
    170: maxStreak,
    171: maxStreak,
    172: maxStreak,
    173: userRow.hasRegisteredPack ? 1 : 0,
    174: userRow.hasSubmittedSuggestion ? 1 : 0,
  };

  // Determinar logros desbloqueados de forma efectiva (#1–#118 y previos) para contabilizar reliquias por logro
  const achById = new Map(allAchievements.map((a) => [a.id, a]));
  const effectiveUnlockedAchIds = new Set<number>(
    resolvedExistingRows.filter((r) => r.unlocked).map((r) => r.achievementId)
  );
  for (const [idStr, val] of Object.entries(rawProgressById)) {
    const id = Number(idStr);
    const ach = achById.get(id);
    if (ach && val >= ach.targetValue) {
      effectiveUnlockedAchIds.add(id);
    }
  }

  // 6. La Bodega y Reliquias (119–138)
  const activeRelics = options?.activeRelics ?? (await getActiveUserRelics(db, userId));

  const shopPurchasesCount =
    userIconRows.filter((r) => iconById.get(r.iconId)?.source === 'shop').length +
    userTitleRows.filter((r) => titleById.get(r.titleId)?.source === 'shop').length +
    userCosmeticRows.filter((r) => cosmeticById.get(r.cosmeticId)?.source === 'shop')
      .length;

  const ownedCosmeticLevelMap = new Map(
    userCosmeticRows.map((r) => [r.cosmeticId, clampRelicLevel(r.level)])
  );

  let ownedRelicsCount = 0;
  let maxRelicLevel = 0;
  for (const cos of allCosmetics) {
    if (cos.type !== 'relic') continue;
    const isOwned =
      ownedCosmeticLevelMap.has(cos.id) ||
      (cos.unlockAchievementId !== null &&
        effectiveUnlockedAchIds.has(cos.unlockAchievementId));
    if (isOwned) {
      ownedRelicsCount += 1;
      const lvl = clampRelicLevel(ownedCosmeticLevelMap.get(cos.id) ?? 1);
      if (lvl > maxRelicLevel) maxRelicLevel = lvl;
    }
  }

  const activeRelicsAtMaxLevelCount = activeRelics.filter((r) => r.level >= 5).length;
  const hasRoyalCrownSynergy =
    activeRelics.length === 3 && activeRelics.some((r) => r.code === 'relic_royal_crown')
      ? 1
      : 0;

  const defaultIconIds = new Set(allIcons.filter((i) => i.isDefault).map((i) => i.id));
  const defaultTitleIds = new Set(allTitles.filter((t) => t.isDefault).map((t) => t.id));
  const defaultFrameIds = new Set(
    allCosmetics.filter((c) => c.type === 'frame' && c.source === 'default').map((c) => c.id)
  );
  const defaultCardStyleIds = new Set(
    allCosmetics
      .filter((c) => c.type === 'card_style' && c.source === 'default')
      .map((c) => c.id)
  );
  const defaultColorThemeIds = new Set(
    allCosmetics
      .filter((c) => c.type === 'color_theme' && c.source === 'default')
      .map((c) => c.id)
  );

  const hasCustomIcon = !defaultIconIds.has(userRow.equippedIconId);
  const hasCustomTitle = !defaultTitleIds.has(userRow.equippedTitleId);
  const hasCustomFrame =
    userRow.equippedFrameId !== null && !defaultFrameIds.has(userRow.equippedFrameId);
  const hasCustomCardStyle =
    userRow.equippedCardStyleId !== null &&
    !defaultCardStyleIds.has(userRow.equippedCardStyleId);
  const hasCustomColorTheme =
    userRow.equippedColorThemeId !== null &&
    !defaultColorThemeIds.has(userRow.equippedColorThemeId);

  const galaCustomPartsCount =
    (hasCustomIcon ? 1 : 0) +
    (hasCustomTitle ? 1 : 0) +
    (hasCustomFrame ? 1 : 0) +
    (hasCustomCardStyle ? 1 : 0) +
    (hasCustomColorTheme ? 1 : 0) +
    (activeRelics.length === 3 ? 1 : 0);

  rawProgressById[119] = shopPurchasesCount;
  rawProgressById[120] = shopPurchasesCount;
  rawProgressById[121] = shopPurchasesCount;
  rawProgressById[122] = shopPurchasesCount;
  rawProgressById[123] = ownedRelicsCount;
  rawProgressById[124] = ownedRelicsCount;
  rawProgressById[125] = ownedRelicsCount;
  rawProgressById[126] = ownedRelicsCount;
  rawProgressById[127] = ownedRelicsCount;
  rawProgressById[128] = activeRelics.length;
  rawProgressById[129] = activeRelics.length;
  rawProgressById[130] = maxRelicLevel;
  rawProgressById[131] = maxRelicLevel;
  rawProgressById[132] = maxRelicLevel;
  rawProgressById[133] = activeRelicsAtMaxLevelCount;
  rawProgressById[134] = hasRoyalCrownSynergy;
  rawProgressById[135] = hasCustomFrame ? 1 : 0;
  rawProgressById[136] = hasCustomCardStyle ? 1 : 0;
  rawProgressById[137] = hasCustomColorTheme ? 1 : 0;
  rawProgressById[138] = galaCustomPartsCount;

  const now = new Date();
  const newlyUnlocked: NewlyUnlockedAchievement[] = [];
  let unlockedIndividualCount = 0;
  let totalChapasAwarded = 0;

  // Sólo los 174 logros individuales (#1–#174) cuentan para «Dios de la BeerDex» (#200).
  // Los logros #175–#199 (Tabernas y Hermandad) los gestiona tabernaMissionEngine.
  const individualAchs = allAchievements
    .filter((a) => a.id >= 1 && a.id <= 174)
    .sort((a, b) => a.id - b.id);
  const ultimateAch = allAchievements.find((a) => a.id === 200);
  const rowsToUpsert: Array<{
    userId: string;
    achievementId: number;
    currentProgress: number;
    unlocked: boolean;
    unlockedAt: Date | null;
  }> = [];

  for (const ach of individualAchs) {
    const existing = existingByAchId.get(ach.id);
    const raw = rawProgressById[ach.id] ?? 0;
    const wasUnlocked = existing?.unlocked ?? false;
    const isNowUnlocked = wasUnlocked || raw >= ach.targetValue;
    const clampedProgress = isNowUnlocked
      ? ach.targetValue
      : Math.min(raw, ach.targetValue);
    const unlockedAt = wasUnlocked
      ? existing?.unlockedAt ?? now
      : isNowUnlocked
      ? now
      : null;

    if (isNowUnlocked) {
      unlockedIndividualCount += 1;
    }

    if (
      !existing ||
      existing.currentProgress !== clampedProgress ||
      existing.unlocked !== isNowUnlocked
    ) {
      rowsToUpsert.push({
        userId,
        achievementId: ach.id,
        currentProgress: clampedProgress,
        unlocked: isNowUnlocked,
        unlockedAt,
      });
    }

    if (!wasUnlocked && isNowUnlocked) {
      const rewardCalc = calculateAchievementRewardChapas(
        ach.rewardChapas,
        ach.category,
        activeRelics
      );
      totalChapasAwarded += rewardCalc.totalRewardChapas;
      newlyUnlocked.push(
        buildNewlyUnlockedItem(
          ach,
          rewardCalc.totalRewardChapas,
          titleById,
          iconById,
          cosmeticById
        )
      );
    }
  }

  if (ultimateAch) {
    const existing = existingByAchId.get(200);
    const wasUnlocked = existing?.unlocked ?? false;
    const isNowUnlocked =
      wasUnlocked || unlockedIndividualCount >= ultimateAch.targetValue;
    const clampedProgress = isNowUnlocked
      ? ultimateAch.targetValue
      : Math.min(unlockedIndividualCount, ultimateAch.targetValue);
    const unlockedAt = wasUnlocked
      ? existing?.unlockedAt ?? now
      : isNowUnlocked
      ? now
      : null;

    if (
      !existing ||
      existing.currentProgress !== clampedProgress ||
      existing.unlocked !== isNowUnlocked
    ) {
      rowsToUpsert.push({
        userId,
        achievementId: 200,
        currentProgress: clampedProgress,
        unlocked: isNowUnlocked,
        unlockedAt,
      });
    }

    if (!wasUnlocked && isNowUnlocked) {
      const rewardCalc = calculateAchievementRewardChapas(
        ultimateAch.rewardChapas,
        ultimateAch.category,
        activeRelics
      );
      totalChapasAwarded += rewardCalc.totalRewardChapas;
      newlyUnlocked.push(
        buildNewlyUnlockedItem(
          ultimateAch,
          rewardCalc.totalRewardChapas,
          titleById,
          iconById,
          cosmeticById
        )
      );
    }
  }

  if (rowsToUpsert.length > 0) {
    await db
      .insert(schema.userAchievements)
      .values(rowsToUpsert)
      .onConflictDoUpdate({
        target: [schema.userAchievements.userId, schema.userAchievements.achievementId],
        set: {
          currentProgress: sql`CASE WHEN ${schema.userAchievements.unlocked} THEN ${schema.userAchievements.currentProgress} ELSE excluded.current_progress END`,
          unlocked: sql`${schema.userAchievements.unlocked} OR excluded.unlocked`,
          unlockedAt: sql`COALESCE(${schema.userAchievements.unlockedAt}, excluded.unlocked_at)`,
        },
      });
  }

  if (totalChapasAwarded > 0) {
    await db
      .update(schema.users)
      .set({
        chapas: sql`${schema.users.chapas} + ${totalChapasAwarded}`,
      })
      .where(eq(schema.users.id, userId));
  }

  return newlyUnlocked;
}

/**
 * Actualiza de forma monótona e idempotente un subconjunto de logros (p. ej. 175-199)
 * otorgando sus recompensas exactamente una vez.
 */
export async function applyAchievementProgressUpdates(
  db: AppDatabase,
  userId: string,
  achievementIds: number[],
  rawProgressById: Record<number, number>
): Promise<NewlyUnlockedAchievement[]> {
  if (achievementIds.length === 0) return [];

  const targetIdSet = new Set(achievementIds);
  const [
    allAchievements,
    allTitles,
    allIcons,
    allCosmetics,
    existingRows,
    activeRelics,
  ] = await Promise.all([
    getCachedAchievements(db),
    getCachedTitles(db),
    getCachedIcons(db),
    getCachedCosmetics(db),
    db
      .select()
      .from(schema.userAchievements)
      .where(
        and(
          eq(schema.userAchievements.userId, userId),
          inArray(schema.userAchievements.achievementId, achievementIds)
        )
      ),
    getActiveUserRelics(db, userId),
  ]);

  const targetAchievements = allAchievements.filter((a) => targetIdSet.has(a.id));
  if (targetAchievements.length === 0) return [];

  let resolvedExistingRows = existingRows;
  if (resolvedExistingRows.length < targetAchievements.length) {
    await ensureUserAchievements(db, userId);
    resolvedExistingRows = await db
      .select()
      .from(schema.userAchievements)
      .where(
        and(
          eq(schema.userAchievements.userId, userId),
          inArray(schema.userAchievements.achievementId, achievementIds)
        )
      );
  }

  const titleById = new Map(allTitles.map((t) => [t.id, t]));
  const iconById = new Map(allIcons.map((i) => [i.id, i]));
  const cosmeticById = new Map(allCosmetics.map((c) => [c.id, c]));
  const existingByAchId = new Map(resolvedExistingRows.map((r) => [r.achievementId, r]));

  const now = new Date();
  const newlyUnlocked: NewlyUnlockedAchievement[] = [];
  let totalChapasAwarded = 0;
  const progressRowsToUpsert: Array<{
    userId: string;
    achievementId: number;
    currentProgress: number;
    unlocked: boolean;
    unlockedAt: Date | null;
  }> = [];

  for (const ach of targetAchievements.sort((a, b) => a.id - b.id)) {
    const existing = existingByAchId.get(ach.id);
    const prevProgress = existing?.currentProgress ?? 0;
    const raw = Math.max(prevProgress, rawProgressById[ach.id] ?? 0);
    const wasUnlocked = existing?.unlocked ?? false;
    const isNowUnlocked = wasUnlocked || raw >= ach.targetValue;
    const clampedProgress = isNowUnlocked
      ? ach.targetValue
      : Math.min(raw, ach.targetValue);
    const unlockedAt = wasUnlocked
      ? existing?.unlockedAt ?? now
      : isNowUnlocked
      ? now
      : null;

    if (!wasUnlocked && isNowUnlocked) {
      // Actualización condicional para evitar doble premio bajo concurrencia
      const updatedRows = await db
        .update(schema.userAchievements)
        .set({
          currentProgress: clampedProgress,
          unlocked: true,
          unlockedAt,
        })
        .where(
          and(
            eq(schema.userAchievements.userId, userId),
            eq(schema.userAchievements.achievementId, ach.id),
            eq(schema.userAchievements.unlocked, false)
          )
        )
        .returning({ achievementId: schema.userAchievements.achievementId });

      if (updatedRows.length > 0) {
        const rewardCalc = calculateAchievementRewardChapas(
          ach.rewardChapas,
          ach.category,
          activeRelics
        );
        totalChapasAwarded += rewardCalc.totalRewardChapas;
        newlyUnlocked.push(
          buildNewlyUnlockedItem(
            ach,
            rewardCalc.totalRewardChapas,
            titleById,
            iconById,
            cosmeticById
          )
        );
      }
    } else if (!wasUnlocked && (!existing || existing.currentProgress !== clampedProgress)) {
      progressRowsToUpsert.push({
        userId,
        achievementId: ach.id,
        currentProgress: clampedProgress,
        unlocked: false,
        unlockedAt: null,
      });
    }
  }

  if (progressRowsToUpsert.length > 0) {
    await db
      .insert(schema.userAchievements)
      .values(progressRowsToUpsert)
      .onConflictDoUpdate({
        target: [schema.userAchievements.userId, schema.userAchievements.achievementId],
        set: {
          currentProgress: sql`CASE WHEN ${schema.userAchievements.unlocked} THEN ${schema.userAchievements.currentProgress} ELSE GREATEST(${schema.userAchievements.currentProgress}, excluded.current_progress) END`,
        },
      });
  }

  if (totalChapasAwarded > 0) {
    await db
      .update(schema.users)
      .set({
        chapas: sql`${schema.users.chapas} + ${totalChapasAwarded}`,
      })
      .where(eq(schema.users.id, userId));
  }

  return newlyUnlocked;
}
