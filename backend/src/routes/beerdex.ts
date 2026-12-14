import { and, asc, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AppDatabase, getDb, schema } from '../db';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { requireLegalAccepted } from '../middleware/legalMiddleware';
import {
  evaluateAchievements,
  getAcceptedFriendIds,
} from '../services/achievementEngine';
import {
  assertFrameNotReused,
  assertNotAntiCheatPenalized,
  consumeScanVerificationTokenByJti,
  decideAdaptiveAntiCheat,
  extractBase64Image,
  issueScanVerificationToken,
  peekScanVerificationToken,
  recordScanActivity,
  releaseScanVerificationTokenByJti,
  resetAntiCheatFailures,
  throwAntiCheatBlockedError,
  verifyBeerFrameWithGemini,
} from '../services/antiCheatService';
import {
  EXTRA_BARCODE_TO_BEER_NAME,
  isValidEan13,
} from '../services/barcodeCatalog';
import {
  buildBarcodeCandidates,
  getScopedBrandBeers,
  resolveBeerByBarcode,
} from '../services/barcodeService';
import { getCachedBeers, getCachedBrands } from '../services/catalogCache';
import { recordActivityEvent } from '../services/activityService';
import { assertDbRateLimit } from '../services/dbRateLimitService';
import { assertEmailVerificationNotExpired } from '../services/emailVerificationService';
import { sendPushToUsers } from '../services/pushService';
import {
  calculateBeerRegistrationChapas,
  getActiveUserRelics,
} from '../services/relicService';
import { deleteStoredPhoto, parseImageInput, uploadBeerPhoto } from '../services/storageService';
import { onBeerRegisteredForTabernas } from '../services/tabernaService';
import { asyncHandler, HttpError } from '../utils/httpError';

const router = Router();
router.use(requireAuth, requireLegalAccepted);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

const registerBeerSchema = z.object({
  beerId: z.coerce.number().int().positive('ID de cerveza inválido.'),
  rating: z.coerce
    .number()
    .int()
    .min(1, 'La valoración mínima es 1 estrella.')
    .max(5, 'La valoración máxima es 5 estrellas.'),
  photoBase64: z.string().optional(),
  tastingNotes: z
    .string()
    .trim()
    .max(280, 'La nota de cata no puede superar los 280 caracteres.')
    .nullable()
    .optional(),
  clientRequestId: z.string().trim().max(64).optional(),
  capturedAt: z.string().trim().max(64).optional(),
  scannedViaPack: z
    .preprocess(
      (v) => v === true || v === 'true' || v === '1' || v === 1,
      z.boolean()
    )
    .optional(),
  scanVerificationToken: z.string().optional(),
});

const updateNoteSchema = z.object({
  tastingNotes: z
    .string()
    .trim()
    .max(280, 'La nota de cata no puede superar los 280 caracteres.')
    .nullable(),
});

const COUNTRY_REGION_MAP: Record<string, string> = {
  España: 'Europa Occidental',
  Portugal: 'Europa Occidental',
  Francia: 'Europa Occidental',
  Italia: 'Europa Occidental',
  Bélgica: 'Europa Occidental',
  'Países Bajos': 'Europa Central y Británica',
  Alemania: 'Europa Central y Británica',
  'República Checa': 'Europa Central y Británica',
  Dinamarca: 'Europa Central y Británica',
  'Reino Unido': 'Europa Central y Británica',
  Irlanda: 'Europa Central y Británica',
  'Estados Unidos': 'América',
  México: 'América',
  Argentina: 'América',
  Perú: 'América',
  Japón: 'Asia y Oceanía',
  China: 'Asia y Oceanía',
  Singapur: 'Asia y Oceanía',
  Tailandia: 'Asia y Oceanía',
  Australia: 'Asia y Oceanía',
};

const verifyScanSchema = z.object({
  code: z.string().trim().min(8, 'Código de barras inválido.').max(20, 'Código de barras inválido.'),
  frameBase64: z
    .string()
    .min(32, 'Falta la captura automática del escáner.')
    .max(2_500_000, 'La captura enviada es demasiado grande.'),
});

router.get(
  '/beerdex',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;

    const [allBrands, allBeers, userBeers] = await Promise.all([
      getCachedBrands(db),
      getCachedBeers(db),
      db
        .select()
        .from(schema.userBeers)
        .where(eq(schema.userBeers.userId, userId)),
    ]);

    const userBeerMap = new Map(userBeers.map((ub) => [ub.beerId, ub]));

    const ratingStatsMap = new Map<number, { average: number; count: number }>();
    if (userBeers.length > 0) {
      const unlockedBeerIds = userBeers.map((ub) => ub.beerId);
      const statsRows = await db
        .select({
          beerId: schema.userBeers.beerId,
          avgRating: sql<string>`ROUND(AVG(${schema.userBeers.rating})::numeric, 1)`,
          ratingsCount: sql<number>`COUNT(*)::int`,
        })
        .from(schema.userBeers)
        .where(inArray(schema.userBeers.beerId, unlockedBeerIds))
        .groupBy(schema.userBeers.beerId);

      for (const row of statsRows) {
        ratingStatsMap.set(row.beerId, {
          average: Number(row.avgRating),
          count: Number(row.ratingsCount),
        });
      }
    }

    const beersByBrand = new Map<number, typeof allBeers>();
    for (const beer of allBeers) {
      let arr = beersByBrand.get(beer.brandId);
      if (!arr) {
        arr = [];
        beersByBrand.set(beer.brandId, arr);
      }
      arr.push(beer);
    }

    const brandsPayload = allBrands.map((brand) => {
      const brandBeers = beersByBrand.get(brand.id) ?? [];
      let registeredInBrand = 0;

      const beersPayload = brandBeers.map((beer) => {
        const ub = userBeerMap.get(beer.id);
        if (ub) {
          registeredInBrand += 1;
          return {
            id: beer.id,
            brandId: beer.brandId,
            name: beer.name,
            format: beer.format,
            unlocked: true,
            shortHistory: beer.shortHistory,
            style: beer.style,
            abv: Number(beer.abv),
            country: beer.country,
            userBeer: {
              id: ub.id,
              photoUrl: ub.photoUrl,
              rating: ub.rating,
              tastingNotes: ub.tastingNotes ?? null,
              registeredAt: new Date(ub.registeredAt).toISOString(),
            },
            communityRating: ratingStatsMap.get(beer.id) ?? {
              average: ub.rating,
              count: 1,
            },
          };
        }

        return {
          id: beer.id,
          brandId: beer.brandId,
          name: beer.name,
          format: beer.format,
          style: beer.style,
          abv: Number(beer.abv),
          country: beer.country,
          unlocked: false,
        };
      });

      return {
        id: brand.id,
        name: brand.name,
        logoUrl: brand.logoUrl,
        history: brand.history,
        registeredCount: registeredInBrand,
        totalCount: brandBeers.length,
        beers: beersPayload,
      };
    });

    res.json({
      global: {
        registeredCount: userBeers.length,
        totalCount: allBeers.length,
      },
      brands: brandsPayload,
    });
  })
);

router.get(
  '/beerdex/atlas',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;

    const [allBrands, allBeers, userBeers] = await Promise.all([
      getCachedBrands(db),
      getCachedBeers(db),
      db
        .select({ beerId: schema.userBeers.beerId })
        .from(schema.userBeers)
        .where(eq(schema.userBeers.userId, userId)),
    ]);

    const brandNameById = new Map(allBrands.map((b) => [b.id, b.name]));
    const unlockedIds = new Set(userBeers.map((u) => u.beerId));

    const countryMap = new Map<
      string,
      {
        country: string;
        region: string;
        registeredCount: number;
        totalCount: number;
        brandIds: Set<number>;
        missingSample: Array<{ id: number; name: string; brandName: string; format: string }>;
      }
    >();

    for (const beer of allBeers) {
      const entry = countryMap.get(beer.country) ?? {
        country: beer.country,
        region: COUNTRY_REGION_MAP[beer.country] ?? 'Otras regiones',
        registeredCount: 0,
        totalCount: 0,
        brandIds: new Set<number>(),
        missingSample: [],
      };
      entry.totalCount += 1;
      entry.brandIds.add(beer.brandId);
      if (unlockedIds.has(beer.id)) {
        entry.registeredCount += 1;
      } else if (entry.missingSample.length < 3) {
        entry.missingSample.push({
          id: beer.id,
          name: beer.name,
          brandName: brandNameById.get(beer.brandId) ?? '',
          format: beer.format,
        });
      }
      countryMap.set(beer.country, entry);
    }

    const countries = Array.from(countryMap.values())
      .map((entry) => ({
        country: entry.country,
        region: entry.region,
        registeredCount: entry.registeredCount,
        totalCount: entry.totalCount,
        pct: entry.totalCount > 0 ? Math.round((entry.registeredCount / entry.totalCount) * 100) : 0,
        completed: entry.totalCount > 0 && entry.registeredCount >= entry.totalCount,
        brandsCount: entry.brandIds.size,
        missingSample: entry.missingSample,
      }))
      .sort((a, b) => b.pct - a.pct || b.totalCount - a.totalCount || a.country.localeCompare(b.country));

    const countriesVisitedCount = countries.filter((c) => c.registeredCount > 0).length;
    const countriesCompletedCount = countries.filter((c) => c.completed).length;

    res.json({
      summary: {
        countriesVisitedCount,
        countriesCompletedCount,
        countriesTotal: countries.length,
      },
      countries,
    });
  })
);

router.patch(
  '/beerdex/:beerId/note',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const beerId = Number(req.params.beerId);
    if (!Number.isInteger(beerId) || beerId <= 0) {
      throw new HttpError(400, 'ID de cerveza inválido.');
    }
    const parsed = updateNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Nota de cata inválida.');
    }

    const db = getDb();
    const userId = req.userId!;
    const nextNote =
      parsed.data.tastingNotes && parsed.data.tastingNotes.length > 0
        ? parsed.data.tastingNotes
        : null;

    const updated = await db
      .update(schema.userBeers)
      .set({ tastingNotes: nextNote })
      .where(
        and(eq(schema.userBeers.userId, userId), eq(schema.userBeers.beerId, beerId))
      )
      .returning({
        beerId: schema.userBeers.beerId,
        tastingNotes: schema.userBeers.tastingNotes,
      });

    if (updated.length === 0) {
      throw new HttpError(404, 'Primero debes registrar esta cerveza en tu BeerDex.');
    }

    res.json({
      beerId: updated[0].beerId,
      tastingNotes: updated[0].tastingNotes ?? null,
    });
  })
);

async function resolveBarcodeLookupForUser(
  db: AppDatabase,
  userId: string,
  rawCode: string
) {
  const code = rawCode.trim();
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) {
    throw new HttpError(
      400,
      'Código de barras inválido. Debe ser un código EAN-13, EAN-8, UPC-A, UPC-E o GTIN-14 válido.'
    );
  }

  const resolved = await resolveBeerByBarcode(db, code);

  if (!resolved) {
    throw new HttpError(
      404,
      'Cerveza no encontrada en el catálogo oficial de BeerDex (se admiten envases individuales y packs/cajas de nuestras 100 marcas).'
    );
  }

  const [allBrandBeers, userBeers] = await Promise.all([
    getScopedBrandBeers(db, resolved),
    db
      .select({ beerId: schema.userBeers.beerId })
      .from(schema.userBeers)
      .where(eq(schema.userBeers.userId, userId)),
  ]);

  const registeredIds = new Set(userBeers.map((u) => u.beerId));
  let beerRow = resolved.beer;

  if (registeredIds.has(beerRow.id)) {
    if (resolved.needsVarietyConfirm) {
      const firstUnregistered = allBrandBeers.find((b) => !registeredIds.has(b.id));
      if (firstUnregistered) {
        beerRow = firstUnregistered;
      } else {
        throw new HttpError(409, 'Ya has registrado todas las cervezas de esta marca en tu BeerDex.');
      }
    } else {
      throw new HttpError(409, 'Ya has registrado esta cerveza en tu BeerDex.');
    }
  }

  const allowedBrandIds = Array.from(new Set(allBrandBeers.map((b) => b.brandId)));

  return {
    allowedBrandIds,
    payload: {
      valid: true,
      needsVarietyConfirm: resolved.needsVarietyConfirm,
      isPack: Boolean(resolved.isPack),
      beer: {
        ...beerRow,
        abv: Number(beerRow.abv),
      },
      brandBeers: allBrandBeers.map((b) => ({
        ...b,
        abv: Number(b.abv),
        alreadyRegistered: registeredIds.has(b.id),
      })),
    },
  };
}

router.get(
  '/beers/barcode/:code',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    await assertEmailVerificationNotExpired(db, req.userId!);
    await assertNotAntiCheatPenalized(db, req.userId!);
    const { payload } = await resolveBarcodeLookupForUser(
      db,
      req.userId!,
      String(req.params.code || '')
    );
    res.json(payload);
  })
);

router.post(
  '/beers/verify-scan',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = verifyScanSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos de escaneo inválidos.');
    }

    const db = getDb();
    const userId = req.userId!;
    const cleanCode = parsed.data.code.trim();

    // 0) Comprobar verificación de correo (gracia 1 mes), penalización 1h y rate-limit persistente en BD (0 IA)
    await assertEmailVerificationNotExpired(db, userId);
    await assertNotAntiCheatPenalized(db, userId);
    await assertDbRateLimit(db, {
      scope: 'verify_scan',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 10,
          windowMs: 10 * 60 * 1000,
          message: 'Demasiados escaneos en poco tiempo. Espera unos minutos antes de escanear más.',
        },
        {
          limit: 25,
          windowMs: 60 * 60 * 1000,
          message: 'Has alcanzado el límite horario de escaneos.',
        },
      ],
    });

    // 1) Validar formato, catálogo y duplicados antes de consumir cuota de IA
    const { payload, allowedBrandIds } = await resolveBarcodeLookupForUser(
      db,
      userId,
      cleanCode
    );

    // 2) Validar captura por magic bytes y evitar reutilizar exactamente el mismo frame en códigos distintos
    const frameInfo = extractBase64Image(parsed.data.frameBase64);
    await assertFrameNotReused(db, userId, cleanCode, frameInfo.sha256);

    const allowedBeerId = payload.needsVarietyConfirm ? null : payload.beer.id;

    // 3) Decisión adaptativa (en producción ANTI_CHEAT_ADAPTIVE=false por defecto -> 100 % IA)
    const decision = await decideAdaptiveAntiCheat(db, userId, 'verify_scan');
    if (!decision.shouldRunAi) {
      await recordScanActivity(db, userId);
      const scanVerificationToken = await issueScanVerificationToken(db, {
        userId,
        purpose: 'personal',
        allowedBrandIds,
        allowedBeerId,
        barcode: cleanCode,
        frameSha256: frameInfo.sha256,
      });

      res.json({
        ...payload,
        scanVerificationToken,
        antiCheat: {
          verified: false,
          skipped: true,
          adaptiveSkip: true,
          reason: decision.reason,
          es_pantalla: false,
          tipo_detectado: 'otro',
          motivo: 'Verificación omitida por cuenta fiable.',
        },
      });
      return;
    }

    // 4) Validación visual antitrampas (fail-closed cuando ANTI_CHEAT_STRICT=true)
    const antiCheat = await verifyBeerFrameWithGemini({
      base64: parsed.data.frameBase64,
    });

    if (!antiCheat.allowed) {
      await throwAntiCheatBlockedError(db, userId, antiCheat);
    }

    if (!antiCheat.skipped) {
      await resetAntiCheatFailures(db, userId);
    }
    await recordScanActivity(db, userId);

    const scanVerificationToken = await issueScanVerificationToken(db, {
      userId,
      purpose: 'personal',
      allowedBrandIds,
      allowedBeerId,
      barcode: cleanCode,
      frameSha256: frameInfo.sha256,
    });

    res.json({
      ...payload,
      scanVerificationToken,
      antiCheat: {
        verified: !antiCheat.skipped,
        skipped: Boolean(antiCheat.skipped),
        reason: decision.reason,
        es_pantalla: false,
        tipo_detectado: antiCheat.tipo_detectado,
        motivo: antiCheat.motivo,
      },
    });
  })
);

router.post(
  '/beers/register',
  upload.single('photo'),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = registerBeerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const {
      beerId,
      rating,
      photoBase64,
      tastingNotes,
      clientRequestId,
      capturedAt,
      scannedViaPack,
      scanVerificationToken,
    } = parsed.data;
    const db = getDb();
    const userId = req.userId!;
    const normalizedNotes =
      tastingNotes && tastingNotes.trim().length > 0 ? tastingNotes.trim() : null;
    const cleanClientReqId =
      clientRequestId && clientRequestId.trim().length > 0
        ? clientRequestId.trim()
        : null;

    if (cleanClientReqId) {
      const [replayRow] = await db
        .select()
        .from(schema.userBeers)
        .where(
          and(
            eq(schema.userBeers.userId, userId),
            eq(schema.userBeers.clientRequestId, cleanClientReqId)
          )
        );
      if (replayRow) {
        const [uRow] = await db
          .select({ chapas: schema.users.chapas })
          .from(schema.users)
          .where(eq(schema.users.id, userId));
        res.status(200).json({
          idempotentReplay: true,
          userBeer: {
            id: replayRow.id,
            beerId: replayRow.beerId,
            photoUrl: replayRow.photoUrl,
            rating: replayRow.rating,
            tastingNotes: replayRow.tastingNotes ?? null,
            registeredAt: new Date(replayRow.registeredAt).toISOString(),
          },
          newlyUnlocked: [],
          chapasEarned: 0,
          totalChapas: uRow?.chapas ?? 0,
        });
        return;
      }
    }

    await assertEmailVerificationNotExpired(db, userId);
    await assertNotAntiCheatPenalized(db, userId);
    await assertDbRateLimit(db, {
      scope: 'beer_register',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 5,
          windowMs: 10 * 60 * 1000,
          message:
            'Has registrado demasiadas cervezas en 10 minutos. Disfruta con calma e inténtalo más tarde.',
        },
        {
          limit: 15,
          windowMs: 60 * 60 * 1000,
          message: 'Has alcanzado el límite de 15 registros por hora.',
        },
        {
          limit: 30,
          windowMs: 24 * 60 * 60 * 1000,
          message: 'Has alcanzado el límite diario de 30 registros.',
        },
      ],
    });

    const allBeers = await getCachedBeers(db);
    const beer = allBeers.find((b) => b.id === beerId);

    if (!beer) {
      throw new HttpError(404, 'La cerveza indicada no existe en el catálogo.');
    }

    const [alreadyRegistered] = await db
      .select({ id: schema.userBeers.id })
      .from(schema.userBeers)
      .where(
        and(eq(schema.userBeers.userId, userId), eq(schema.userBeers.beerId, beerId))
      );

    if (alreadyRegistered) {
      throw new HttpError(409, 'Ya has registrado esta cerveza en tu BeerDex.');
    }

    // 1) Validar imagen real por magic bytes y evitar reutilizar la misma foto entre cervezas
    const parsedImg = parseImageInput({
      buffer: req.file?.buffer,
      mimetype: req.file?.mimetype,
      base64: photoBase64,
    });

    const [dupPhoto] = await db
      .select({ id: schema.userBeers.id })
      .from(schema.userBeers)
      .where(
        and(
          eq(schema.userBeers.userId, userId),
          eq(schema.userBeers.photoSha256, parsedImg.sha256)
        )
      )
      .limit(1);

    if (dupPhoto) {
      throw new HttpError(
        409,
        'Ya has utilizado esta misma foto en otra cerveza. Haz una foto nueva de esta cerveza.',
        { duplicatePhoto: true }
      );
    }

    // 2) Exigir token de escaneo en vivo válido, de un solo uso y acorde a la marca/cerveza
    const tokenCheck = await peekScanVerificationToken(db, scanVerificationToken, {
      userId,
      purpose: 'personal',
      beerId: beer.id,
      brandId: beer.brandId,
    });

    if (!tokenCheck.valid) {
      throw new HttpError(
        403,
        'Debes escanear el código de barras en vivo antes de registrar la cerveza (o tu verificación ha caducado).',
        { scanTokenRequired: true }
      );
    }

    // 3) La foto personal guardada en el paso 2 NO se evalúa ni contabiliza con la IA:
    // la verificación visual antitrampas solo ocurre una vez en /api/beers/verify-scan.
    // Aquí se mantienen intactos el scanVerificationToken de un solo uso, magic bytes y deduplicación photoSha256.

    // 4) Consumir atómicamente el token de escaneo antes de subir foto e insertar en BD
    const consumed = await consumeScanVerificationTokenByJti(
      db,
      tokenCheck.jti,
      userId,
      'personal'
    );
    if (!consumed) {
      throw new HttpError(
        403,
        'Este escaneo ya fue utilizado o ha expirado. Vuelve a escanear el código de barras.',
        { scanTokenRequired: true }
      );
    }

    let photoUrl: string;
    try {
      photoUrl = await uploadBeerPhoto({
        buffer: parsedImg.buffer,
        mimetype: parsedImg.mimeType,
      });
    } catch (err) {
      await releaseScanVerificationTokenByJti(
        db,
        tokenCheck.jti,
        userId,
        'personal'
      ).catch(() => {});
      throw err;
    }

    let resolvedRegisteredAt = new Date();
    if (capturedAt) {
      const parsedCaptured = new Date(capturedAt);
      const nowMs = Date.now();
      if (
        Number.isFinite(parsedCaptured.getTime()) &&
        parsedCaptured.getTime() >= nowMs - 7 * 24 * 60 * 60 * 1000 &&
        parsedCaptured.getTime() <= nowMs + 5 * 60 * 1000
      ) {
        resolvedRegisteredAt = parsedCaptured;
      }
    }

    let created: typeof schema.userBeers.$inferSelect;
    try {
      const [inserted] = await db
        .insert(schema.userBeers)
        .values({
          userId,
          beerId,
          photoUrl,
          photoSha256: parsedImg.sha256,
          rating,
          tastingNotes: normalizedNotes,
          clientRequestId: cleanClientReqId,
          registeredAt: resolvedRegisteredAt,
        })
        .returning();
      created = inserted;
    } catch (err) {
      await deleteStoredPhoto(photoUrl).catch(() => {});
      const pgCode =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : '';
      if (pgCode === '23505' || msg.includes('duplicate key')) {
        if (msg.includes('photo_sha256')) {
          throw new HttpError(
            409,
            'Ya has utilizado esta misma foto en otra cerveza. Haz una foto nueva de esta cerveza.',
            { duplicatePhoto: true }
          );
        }
        throw new HttpError(409, 'Ya has registrado esta cerveza en tu BeerDex.');
      }
      await releaseScanVerificationTokenByJti(
        db,
        tokenCheck.jti,
        userId,
        'personal'
      ).catch(() => {});
      throw err;
    }

    // Comprobar si completó el 100 % de la marca para bonus idempotente de +50 Chapas
    const brandTotalCount = allBeers.reduce(
      (sum, b) => sum + (b.brandId === beer.brandId ? 1 : 0),
      0
    );
    const userBrandRows = await db
      .select({ id: schema.userBeers.id })
      .from(schema.userBeers)
      .innerJoin(schema.beers, eq(schema.userBeers.beerId, schema.beers.id))
      .where(
        and(
          eq(schema.userBeers.userId, userId),
          eq(schema.beers.brandId, beer.brandId)
        )
      );

    const brandCompletedNow =
      brandTotalCount > 0 && userBrandRows.length >= brandTotalCount;

    let completedBrandBonus = 0;
    if (brandCompletedNow) {
      const insertedBrandReward = await db
        .insert(schema.userCompletedBrands)
        .values({ userId, brandId: beer.brandId })
        .onConflictDoNothing()
        .returning({ brandId: schema.userCompletedBrands.brandId });
      if (insertedBrandReward.length > 0) {
        completedBrandBonus = 50;
      }
    }

    const startOfTodayUtc = new Date();
    startOfTodayUtc.setUTCHours(0, 0, 0, 0);

    const baseChapas = 10;
    const [priorTodayRows, activeRelics] = await Promise.all([
      db
        .select({ id: schema.userBeers.id })
        .from(schema.userBeers)
        .where(
          and(
            eq(schema.userBeers.userId, userId),
            gte(schema.userBeers.registeredAt, startOfTodayUtc),
            ne(schema.userBeers.id, created.id)
          )
        )
        .limit(1),
      getActiveUserRelics(db, userId),
    ]);

    const isFirstBeerToday = priorTodayRows.length === 0;
    const relicCalc = calculateBeerRegistrationChapas({
      baseChapas,
      completedBrandBase: completedBrandBonus,
      beer,
      rating,
      scannedViaPack: Boolean(scannedViaPack),
      isFirstBeerToday,
      activeRelics,
    });

    const directChapas = relicCalc.totalDirectChapas;
    await db
      .update(schema.users)
      .set({
        chapas: sql`${schema.users.chapas} + ${directChapas}`,
        ...(scannedViaPack ? { hasRegisteredPack: true } : {}),
      })
      .where(eq(schema.users.id, userId));

    const newlyUnlocked = await evaluateAchievements(db, userId, { activeRelics });
    const tabernaHook = await onBeerRegisteredForTabernas(db, userId, beer.id);

    const unlockedMap = new Map(newlyUnlocked.map((a) => [a.id, a]));
    for (const a of tabernaHook.newlyUnlocked) {
      if (!unlockedMap.has(a.id)) {
        unlockedMap.set(a.id, a);
      }
    }
    const mergedUnlocked = Array.from(unlockedMap.values());

    const achievementChapas = newlyUnlocked.reduce(
      (sum, item) => sum + (item.rewardChapas || 0),
      0
    );
    const tabernaChapas = tabernaHook.totalChapasEarned;

    const [updatedUserRows, communityRatingRows] = await Promise.all([
      db
        .select({ chapas: schema.users.chapas, username: schema.users.username })
        .from(schema.users)
        .where(eq(schema.users.id, userId)),
      db
        .select({
          avgRating: sql<string>`ROUND(AVG(${schema.userBeers.rating})::numeric, 1)`,
          ratingsCount: sql<number>`COUNT(*)::int`,
        })
        .from(schema.userBeers)
        .where(eq(schema.userBeers.beerId, beerId)),
    ]);
    const updatedUser = updatedUserRows[0];
    const communityRow = communityRatingRows[0];
    const communityRating = {
      average: communityRow?.avgRating ? Number(communityRow.avgRating) : rating,
      count: communityRow?.ratingsCount ? Number(communityRow.ratingsCount) : 1,
    };

    // Obtener amigos aceptados una sola vez para logros compartidos y notificación push
    let acceptedFriendIds: string[] = [];
    try {
      acceptedFriendIds = await getAcceptedFriendIds(db, userId);
    } catch (err) {
      console.error('[BeerDex] Error obteniendo amigos aceptados:', err);
    }

    // Solo reevaluar amigos (Rivalidad Sana) si el usuario acaba de completar el 100 % de esta marca
    if (brandCompletedNow && acceptedFriendIds.length > 0) {
      try {
        await Promise.all(acceptedFriendIds.map((fid) => evaluateAchievements(db, fid)));
      } catch (err) {
        console.error('[BeerDex] Error reevaluando logros de amigos:', err);
      }
    }

    // Enviar notificación Push a amigos aceptados (await acotado para compatibilidad serverless)
    if (acceptedFriendIds.length > 0 && updatedUser?.username) {
      try {
        await sendPushToUsers(db, acceptedFriendIds, {
          title: 'BeerDex',
          body: `¡${updatedUser.username} ha registrado una nueva cerveza!`,
          url: '/friends?tab=feed',
          tag: `friend-beer-${userId}-${created.id}`,
        });
      } catch (err) {
        console.error('[BeerDex] Error enviando notificación push a amigos:', err);
      }
    }

    // Registrar eventos relevantes en el feed social (no bloqueante)
    try {
      const brandObj = (await getCachedBrands(db)).find((b) => b.id === beer.brandId);
      if (brandCompletedNow && brandObj) {
        await recordActivityEvent(db, {
          userId,
          eventType: 'brand_completed',
          payload: {
            brandId: brandObj.id,
            brandName: brandObj.name,
            totalBeers: brandTotalCount,
          },
        });
      } else if (rating === 5) {
        await recordActivityEvent(db, {
          userId,
          eventType: 'beer_five_star',
          payload: {
            beerId: beer.id,
            beerName: beer.name,
            brandName: brandObj?.name ?? '',
            format: beer.format,
          },
        });
      }
      const notableAch = mergedUnlocked.find(
        (a) => a.rewardCosmetic || a.rewardIcon || a.rewardTitle || a.id === 200
      );
      if (notableAch) {
        await recordActivityEvent(db, {
          userId,
          eventType: 'achievement_unlocked',
          payload: {
            achievementId: notableAch.id,
            achievementName: notableAch.name,
            rewardChapas: notableAch.rewardChapas,
          },
        });
      }
    } catch (err) {
      console.error('[BeerDex] Error registrando evento social:', err);
    }

    res.status(201).json({
      userBeer: {
        id: created.id,
        beerId: created.beerId,
        photoUrl: created.photoUrl,
        rating: created.rating,
        tastingNotes: created.tastingNotes ?? null,
        registeredAt: new Date(created.registeredAt).toISOString(),
      },
      communityRating,
      newlyUnlocked: mergedUnlocked,
      chapasEarned: directChapas + achievementChapas + tabernaChapas,
      baseChapas,
      completedBrandBonus,
      relicBonusChapas: relicCalc.relicBonusChapas,
      relicBonuses: relicCalc.appliedBonuses,
      achievementChapas,
      tabernaChapas,
      tabernaUpdates: tabernaHook.updates,
      totalChapas: updatedUser?.chapas ?? directChapas + achievementChapas + tabernaChapas,
    });
  })
);

router.post(
  '/beers/:id/flip',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const beerId = Number(req.params.id);
    if (!Number.isInteger(beerId) || beerId <= 0) {
      throw new HttpError(400, 'ID de cerveza inválido.');
    }

    const db = getDb();
    const userId = req.userId!;

    const [unlockedBeer] = await db
      .select({ id: schema.userBeers.id })
      .from(schema.userBeers)
      .where(
        and(eq(schema.userBeers.userId, userId), eq(schema.userBeers.beerId, beerId))
      );

    if (!unlockedBeer) {
      throw new HttpError(
        403,
        'Solo puedes hacer flip en cervezas que ya hayas desbloqueado.'
      );
    }

    await db
      .insert(schema.userBeerFlips)
      .values({ userId, beerId })
      .onConflictDoNothing();

    const flips = await db
      .select({ beerId: schema.userBeerFlips.beerId })
      .from(schema.userBeerFlips)
      .where(eq(schema.userBeerFlips.userId, userId));

    await db
      .update(schema.users)
      .set({ flipsReadCount: flips.length })
      .where(eq(schema.users.id, userId));

    const newlyUnlocked = await evaluateAchievements(db, userId);

    res.json({
      flipsReadCount: flips.length,
      newlyUnlocked,
    });
  })
);

const createSuggestionSchema = z.object({
  barcode: z
    .string()
    .trim()
    .regex(
      /^\d{8}$|^\d{12,14}$/,
      'El código de barras debe ser EAN-8, EAN-13, UPC-A, UPC-E o GTIN-14.'
    ),
  brandName: z
    .string()
    .trim()
    .min(2, 'Indica el nombre de la marca.')
    .max(120),
  beerName: z
    .string()
    .trim()
    .min(2, 'Indica el nombre de la cerveza.')
    .max(150),
  format: z.enum(['lata', 'botellin', 'litrona']),
  notes: z.string().trim().max(400).optional(),
});

router.post(
  '/beers/suggestions',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = createSuggestionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const userId = req.userId!;
    const { barcode: rawBarcode, brandName, beerName, format, notes } = parsed.data;

    await assertDbRateLimit(db, {
      scope: 'beer_suggestions',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 10,
          windowMs: 24 * 60 * 60 * 1000,
          message: 'Has alcanzado el límite diario de 10 sugerencias de catálogo.',
        },
      ],
    });

    const candidates = buildBarcodeCandidates(rawBarcode);
    const dbCandidates = candidates.filter((c) => c.length <= 13);

    const [existingBeer] =
      dbCandidates.length > 0
        ? await db
            .select({ id: schema.beers.id })
            .from(schema.beers)
            .where(inArray(schema.beers.barcode, dbCandidates))
        : [undefined];

    const [existingExtraDb] =
      candidates.length > 0
        ? await db
            .select({ barcode: schema.beerExtraBarcodes.barcode })
            .from(schema.beerExtraBarcodes)
            .where(inArray(schema.beerExtraBarcodes.barcode, candidates))
        : [undefined];

    if (
      existingBeer ||
      existingExtraDb ||
      candidates.some((cand) => Boolean(EXTRA_BARCODE_TO_BEER_NAME[cand]))
    ) {
      throw new HttpError(
        409,
        'Este código de barras ya existe en el catálogo oficial de BeerDex.'
      );
    }

    let storageBarcode = rawBarcode;
    if (rawBarcode.length === 12 && isValidEan13(`0${rawBarcode}`)) {
      storageBarcode = `0${rawBarcode}`;
    } else if (rawBarcode.length === 14) {
      storageBarcode = rawBarcode.startsWith('0')
        ? rawBarcode.slice(1)
        : rawBarcode.slice(-13);
    }

    const [created] = await db
      .insert(schema.beerSuggestions)
      .values({
        userId,
        barcode: storageBarcode,
        brandName,
        beerName,
        format,
        notes: notes || null,
      })
      .returning();

    await db
      .update(schema.users)
      .set({ hasSubmittedSuggestion: true })
      .where(eq(schema.users.id, userId));

    const newlyUnlocked = await evaluateAchievements(db, userId);

    res.status(201).json({
      suggestion: {
        ...created,
        createdAt: new Date(created.createdAt).toISOString(),
      },
      newlyUnlocked,
    });
  })
);

router.get(
  '/beers/suggestions/mine',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.beerSuggestions)
      .where(eq(schema.beerSuggestions.userId, req.userId!))
      .orderBy(desc(schema.beerSuggestions.createdAt))
      .limit(50);

    res.json({
      suggestions: rows.map((row) => ({
        ...row,
        createdAt: new Date(row.createdAt).toISOString(),
      })),
    });
  })
);

export default router;
