import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, schema } from '../db';
import { requireAdmin } from '../middleware/adminMiddleware';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { EXTRA_BARCODE_TO_BEER_NAME, isValidEan } from '../services/barcodeCatalog';
import { buildBarcodeCandidates } from '../services/barcodeService';
import { getCachedBeers, getCachedBrands, invalidateCatalogCache } from '../services/catalogCache';
import { sendPushToUsers } from '../services/pushService';
import { asyncHandler, HttpError, isUuid } from '../utils/httpError';

const router = Router();
router.use(requireAuth, requireAdmin);

const approveSuggestionSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('attach_to_beer'),
    targetBeerId: z.coerce.number().int().positive('Debes elegir una cerveza del catálogo.'),
    isPack: z.boolean().optional(),
    adminNotes: z.string().trim().max(300).optional(),
  }),
  z.object({
    mode: z.literal('create_beer'),
    brandId: z.coerce.number().int().positive().optional(),
    brandName: z.string().trim().min(2).max(120).optional(),
    beerName: z.string().trim().min(2, 'Nombre de cerveza obligatorio.').max(150),
    format: z.enum(['lata', 'botellin', 'litrona']),
    style: z.string().trim().min(2, 'Estilo obligatorio.').max(80),
    abv: z.coerce.number().min(0).max(25),
    country: z.string().trim().min(2, 'País obligatorio.').max(80),
    shortHistory: z
      .string()
      .trim()
      .min(120, 'La crónica debe tener entre 120 y 150 caracteres.')
      .max(150, 'La crónica debe tener entre 120 y 150 caracteres.'),
    adminNotes: z.string().trim().max(300).optional(),
  }),
]);

const rejectSuggestionSchema = z.object({
  adminNotes: z.string().trim().max(300).optional(),
});

router.get(
  '/suggestions',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rawStatus = String(req.query.status || 'pending');
    const statusFilter = ['pending', 'approved', 'rejected'].includes(rawStatus)
      ? rawStatus
      : undefined;

    const rows = await db
      .select({
        id: schema.beerSuggestions.id,
        userId: schema.beerSuggestions.userId,
        username: schema.users.username,
        barcode: schema.beerSuggestions.barcode,
        brandName: schema.beerSuggestions.brandName,
        beerName: schema.beerSuggestions.beerName,
        format: schema.beerSuggestions.format,
        notes: schema.beerSuggestions.notes,
        status: schema.beerSuggestions.status,
        adminNotes: schema.beerSuggestions.adminNotes,
        resolvedBeerId: schema.beerSuggestions.resolvedBeerId,
        reviewedAt: schema.beerSuggestions.reviewedAt,
        createdAt: schema.beerSuggestions.createdAt,
      })
      .from(schema.beerSuggestions)
      .innerJoin(schema.users, eq(schema.beerSuggestions.userId, schema.users.id))
      .where(statusFilter ? eq(schema.beerSuggestions.status, statusFilter) : undefined)
      .orderBy(desc(schema.beerSuggestions.createdAt))
      .limit(100);

    res.json({
      suggestions: rows.map((r) => ({
        ...r,
        reviewedAt: r.reviewedAt ? new Date(r.reviewedAt).toISOString() : null,
        createdAt: new Date(r.createdAt).toISOString(),
      })),
    });
  })
);

router.post(
  '/suggestions/:id/approve',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const suggestionId = String(req.params.id || '').trim();
    if (!isUuid(suggestionId)) {
      throw new HttpError(400, 'ID de sugerencia inválido.');
    }

    const parsed = approveSuggestionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const adminUserId = req.userId!;

    const [sug] = await db
      .select()
      .from(schema.beerSuggestions)
      .where(eq(schema.beerSuggestions.id, suggestionId));

    if (!sug) {
      throw new HttpError(404, 'Sugerencia no encontrada.');
    }
    if (sug.status !== 'pending') {
      throw new HttpError(409, 'Esta sugerencia ya fue revisada anteriormente.');
    }

    if (!isValidEan(sug.barcode)) {
      throw new HttpError(400, 'El código de barras de la sugerencia no es un EAN/GTIN válido.');
    }

    const candidates = buildBarcodeCandidates(sug.barcode);
    const dbCandidates = candidates.filter((c) => c.length <= 13);

    const [existingPrimary, existingExtra] = await Promise.all([
      dbCandidates.length > 0
        ? db
            .select({ id: schema.beers.id })
            .from(schema.beers)
            .where(inArray(schema.beers.barcode, dbCandidates))
        : Promise.resolve([]),
      candidates.length > 0
        ? db
            .select({ barcode: schema.beerExtraBarcodes.barcode })
            .from(schema.beerExtraBarcodes)
            .where(inArray(schema.beerExtraBarcodes.barcode, candidates))
        : Promise.resolve([]),
    ]);

    if (
      existingPrimary.length > 0 ||
      existingExtra.length > 0 ||
      candidates.some((c) => Boolean(EXTRA_BARCODE_TO_BEER_NAME[c]))
    ) {
      throw new HttpError(409, 'Este código de barras ya está asignado en el catálogo.');
    }

    const [claimed] = await db
      .update(schema.beerSuggestions)
      .set({
        status: 'approved',
        adminNotes: parsed.data.adminNotes ?? null,
        reviewedBy: adminUserId,
        reviewedAt: new Date(),
      })
      .where(
        and(
          eq(schema.beerSuggestions.id, suggestionId),
          eq(schema.beerSuggestions.status, 'pending')
        )
      )
      .returning();

    if (!claimed) {
      throw new HttpError(409, 'Esta sugerencia ya fue revisada anteriormente.');
    }

    let resolvedBeerId: number;
    let resolvedBeerName: string;

    try {
      if (parsed.data.mode === 'attach_to_beer') {
        const [targetBeer] = await db
          .select({ id: schema.beers.id, name: schema.beers.name })
          .from(schema.beers)
          .where(eq(schema.beers.id, parsed.data.targetBeerId));

        if (!targetBeer) {
          throw new HttpError(404, 'La cerveza destino indicada no existe.');
        }

        await db.insert(schema.beerExtraBarcodes).values({
          barcode: sug.barcode,
          beerId: targetBeer.id,
          isPack: Boolean(parsed.data.isPack),
        });

        resolvedBeerId = targetBeer.id;
        resolvedBeerName = targetBeer.name;
      } else {
        const data = parsed.data;
        let targetBrandId = data.brandId ?? null;

        if (targetBrandId) {
          const [brandRow] = await db
            .select({ id: schema.brands.id })
            .from(schema.brands)
            .where(eq(schema.brands.id, targetBrandId));
          if (!brandRow) {
            throw new HttpError(404, 'La marca seleccionada no existe.');
          }
        } else {
          const requestedBrandName = (data.brandName || sug.brandName).trim();
          const [existingBrand] = await db
            .select({ id: schema.brands.id })
            .from(schema.brands)
            .where(sql`lower(${schema.brands.name}) = lower(${requestedBrandName})`);

          if (existingBrand) {
            targetBrandId = existingBrand.id;
          } else {
            const [createdBrand] = await db
              .insert(schema.brands)
              .values({
                name: requestedBrandName,
                history: `Marca cervecera incorporada por sugerencia comunitaria de ${requestedBrandName}.`,
              })
              .returning({ id: schema.brands.id });
            targetBrandId = createdBrand.id;
          }
        }

        if (sug.barcode.length > 13) {
          throw new HttpError(
            400,
            'Un código GTIN-14 solo puede vincularse como código extra de pack sobre una cerveza existente.'
          );
        }

        const [createdBeer] = await db
          .insert(schema.beers)
          .values({
            brandId: targetBrandId,
            name: data.beerName,
            format: data.format,
            barcode: sug.barcode,
            shortHistory: data.shortHistory,
            style: data.style,
            abv: data.abv.toFixed(2),
            country: data.country,
          })
          .returning({ id: schema.beers.id, name: schema.beers.name });

        resolvedBeerId = createdBeer.id;
        resolvedBeerName = createdBeer.name;
      }
    } catch (err) {
      await db
        .update(schema.beerSuggestions)
        .set({
          status: 'pending',
          adminNotes: null,
          reviewedBy: null,
          reviewedAt: null,
        })
        .where(eq(schema.beerSuggestions.id, suggestionId))
        .catch(() => {});
      throw err;
    }

    const [updatedSuggestion] = await db
      .update(schema.beerSuggestions)
      .set({ resolvedBeerId })
      .where(eq(schema.beerSuggestions.id, suggestionId))
      .returning();

    if (!updatedSuggestion) {
      throw new HttpError(409, 'Esta sugerencia ya fue revisada anteriormente.');
    }

    // Recompensa de +50 Chapas al colaborador
    await db
      .update(schema.users)
      .set({ chapas: sql`${schema.users.chapas} + 50` })
      .where(eq(schema.users.id, sug.userId));

    invalidateCatalogCache();
    await Promise.all([getCachedBrands(db), getCachedBeers(db)]);

    await sendPushToUsers(db, [sug.userId], {
      title: '¡Sugerencia aprobada! +50 Chapas',
      body: `Tu código para ${resolvedBeerName} ya forma parte del catálogo BeerDex.`,
      url: '/beerdex',
      tag: `suggestion-approved-${suggestionId}`,
    });

    res.json({
      suggestion: {
        ...updatedSuggestion,
        reviewedAt: updatedSuggestion.reviewedAt
          ? new Date(updatedSuggestion.reviewedAt).toISOString()
          : null,
        createdAt: new Date(updatedSuggestion.createdAt).toISOString(),
      },
      resolvedBeerId,
      resolvedBeerName,
      rewardChapas: 50,
    });
  })
);

router.post(
  '/suggestions/:id/reject',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const suggestionId = String(req.params.id || '').trim();
    if (!isUuid(suggestionId)) {
      throw new HttpError(400, 'ID de sugerencia inválido.');
    }

    const parsed = rejectSuggestionSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const [sug] = await db
      .select()
      .from(schema.beerSuggestions)
      .where(eq(schema.beerSuggestions.id, suggestionId));

    if (!sug) {
      throw new HttpError(404, 'Sugerencia no encontrada.');
    }
    if (sug.status !== 'pending') {
      throw new HttpError(409, 'Esta sugerencia ya fue revisada anteriormente.');
    }

    const [updated] = await db
      .update(schema.beerSuggestions)
      .set({
        status: 'rejected',
        adminNotes: parsed.data.adminNotes ?? null,
        reviewedBy: req.userId!,
        reviewedAt: new Date(),
      })
      .where(eq(schema.beerSuggestions.id, suggestionId))
      .returning();

    res.json({
      suggestion: {
        ...updated,
        reviewedAt: updated.reviewedAt ? new Date(updated.reviewedAt).toISOString() : null,
        createdAt: new Date(updated.createdAt).toISOString(),
      },
    });
  })
);

export default router;
