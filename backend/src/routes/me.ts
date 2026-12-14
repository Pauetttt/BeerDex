import { and, eq, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { CURRENT_LEGAL_VERSION } from '../config/legalPolicies';
import { AppDatabase, getDb, schema } from '../db';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { requireLegalAccepted } from '../middleware/legalMiddleware';
import { evaluateAchievements } from '../services/achievementEngine';
import { assertDbRateLimit } from '../services/dbRateLimitService';
import {
  createAndSendVerificationCode,
  verifyAndConsumeCode,
} from '../services/emailVerificationService';
import { getFullUserProfile } from '../services/profileService';
import { getUserHighlights, getUserStatsSummary } from '../services/statsService';
import { deleteStoredPhoto } from '../services/storageService';
import { asyncHandler, HttpError } from '../utils/httpError';
import { hashPassword, verifyPassword } from '../utils/password';

const router = Router();
router.use(requireAuth);

const patchMeSchema = z.object({
  equippedIconId: z.number().int().positive().optional(),
  equippedTitleId: z.number().int().positive().optional(),
  equippedFrameId: z.number().int().positive().optional(),
  equippedCardStyleId: z.number().int().positive().optional(),
  equippedColorThemeId: z.number().int().positive().optional(),
  showcaseSlot1Id: z.number().int().positive().nullable().optional(),
  showcaseSlot2Id: z.number().int().positive().nullable().optional(),
  showcaseSlot3Id: z.number().int().positive().nullable().optional(),
});

async function assertAchievementOrShopOwnership(
  db: AppDatabase,
  userId: string,
  params: {
    unlockAchievementId: number | null;
    source: string;
    priceChapas: number | null;
    hasPurchased: boolean;
  }
): Promise<void> {
  if (params.hasPurchased) return;

  if (params.unlockAchievementId) {
    const [ach] = await db
      .select()
      .from(schema.achievements)
      .where(eq(schema.achievements.id, params.unlockAchievementId));
    const achName = ach?.name || 'un logro especial';

    const [ua] = await db
      .select()
      .from(schema.userAchievements)
      .where(
        and(
          eq(schema.userAchievements.userId, userId),
          eq(schema.userAchievements.achievementId, params.unlockAchievementId)
        )
      );

    if (ua?.unlocked) return;

    throw new HttpError(403, `Se desbloquea al completar: ${achName}`, {
      unlockAchievementName: achName,
    });
  }

  if (params.source === 'shop') {
    throw new HttpError(
      403,
      `Disponible en La Bodega por ${params.priceChapas ?? 0} Chapas.`
    );
  }

  throw new HttpError(403, 'Aún no has desbloqueado este artículo.');
}

async function verifyCosmeticForUser(
  db: AppDatabase,
  userId: string,
  cosmeticId: number,
  expectedType: 'frame' | 'card_style' | 'relic' | 'color_theme'
) {
  const [cosmetic] = await db
    .select()
    .from(schema.cosmetics)
    .where(eq(schema.cosmetics.id, cosmeticId));

  if (!cosmetic || cosmetic.type !== expectedType) {
    throw new HttpError(404, 'Cosmético no encontrado.');
  }

  if (cosmetic.source === 'default') {
    return cosmetic;
  }

  const [owned] = await db
    .select({ cosmeticId: schema.userCosmetics.cosmeticId })
    .from(schema.userCosmetics)
    .where(
      and(
        eq(schema.userCosmetics.userId, userId),
        eq(schema.userCosmetics.cosmeticId, cosmeticId)
      )
    );

  await assertAchievementOrShopOwnership(db, userId, {
    unlockAchievementId: cosmetic.unlockAchievementId,
    source: cosmetic.source,
    priceChapas: cosmetic.priceChapas,
    hasPurchased: Boolean(owned),
  });

  return cosmetic;
}

router.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const profile = await getFullUserProfile(db, req.userId!);
    if (!profile) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }
    res.json(profile);
  })
);

const acceptLegalSchema = z.object({
  version: z
    .string()
    .trim()
    .refine(
      (v) => v === CURRENT_LEGAL_VERSION,
      'La versión de las políticas no coincide con la vigente. Recarga la página e inténtalo de nuevo.'
    ),
  isAdultConfirmed: z
    .boolean()
    .refine((v) => v === true, 'Debes confirmar que eres mayor de 18 años para usar BeerDex.'),
});

router.post(
  '/accept-legal',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = acceptLegalSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Debes aceptar las políticas vigentes.');
    }

    const db = getDb();
    const userId = req.userId!;
    const [updated] = await db
      .update(schema.users)
      .set({
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        acceptedLegalAt: new Date(),
        isAdultConfirmed: true,
      })
      .where(eq(schema.users.id, userId))
      .returning({ id: schema.users.id });

    if (!updated) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    const profile = await getFullUserProfile(db, userId);
    res.json({
      ok: true,
      acceptedLegalVersion: CURRENT_LEGAL_VERSION,
      ...profile,
    });
  })
);

router.get(
  '/stats',
  requireLegalAccepted,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const stats = await getUserStatsSummary(db, req.userId!);
    res.json(stats);
  })
);

router.get(
  '/highlights',
  requireLegalAccepted,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const highlights = await getUserHighlights(db, req.userId!);
    res.json(highlights);
  })
);

router.patch(
  '/',
  requireLegalAccepted,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = patchMeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const {
      equippedIconId,
      equippedTitleId,
      equippedFrameId,
      equippedCardStyleId,
      equippedColorThemeId,
      showcaseSlot1Id,
      showcaseSlot2Id,
      showcaseSlot3Id,
    } = parsed.data;

    if (
      equippedIconId === undefined &&
      equippedTitleId === undefined &&
      equippedFrameId === undefined &&
      equippedCardStyleId === undefined &&
      equippedColorThemeId === undefined &&
      showcaseSlot1Id === undefined &&
      showcaseSlot2Id === undefined &&
      showcaseSlot3Id === undefined
    ) {
      throw new HttpError(400, 'Debes indicar al menos un cosmético o ajuste para equipar.');
    }

    const db = getDb();
    const userId = req.userId!;
    await evaluateAchievements(db, userId);

    const [currentUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, userId));

    if (!currentUser) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    const updates: Partial<typeof schema.users.$inferInsert> = {};

    if (equippedIconId !== undefined) {
      const [icon] = await db
        .select()
        .from(schema.icons)
        .where(eq(schema.icons.id, equippedIconId));

      if (!icon) {
        throw new HttpError(404, 'Icono no encontrado.');
      }

      if (!icon.isDefault) {
        const [ownedIcon] = await db
          .select({ iconId: schema.userIcons.iconId })
          .from(schema.userIcons)
          .where(
            and(
              eq(schema.userIcons.userId, userId),
              eq(schema.userIcons.iconId, icon.id)
            )
          );

        await assertAchievementOrShopOwnership(db, userId, {
          unlockAchievementId: icon.unlockAchievementId,
          source: icon.source,
          priceChapas: icon.priceChapas,
          hasPurchased: Boolean(ownedIcon),
        });
      }

      updates.equippedIconId = icon.id;
      if (icon.id !== 1) {
        updates.hasChangedIcon = true;
      }
    }

    if (equippedTitleId !== undefined) {
      const [title] = await db
        .select()
        .from(schema.titles)
        .where(eq(schema.titles.id, equippedTitleId));

      if (!title) {
        throw new HttpError(404, 'Título no encontrado.');
      }

      if (!title.isDefault) {
        const [ownedTitle] = await db
          .select({ titleId: schema.userTitles.titleId })
          .from(schema.userTitles)
          .where(
            and(
              eq(schema.userTitles.userId, userId),
              eq(schema.userTitles.titleId, title.id)
            )
          );

        await assertAchievementOrShopOwnership(db, userId, {
          unlockAchievementId: title.unlockAchievementId,
          source: title.source,
          priceChapas: title.priceChapas,
          hasPurchased: Boolean(ownedTitle),
        });

        updates.hasEquippedUnlockedTitle = true;
      }

      updates.equippedTitleId = title.id;
    }

    if (equippedFrameId !== undefined) {
      const frame = await verifyCosmeticForUser(db, userId, equippedFrameId, 'frame');
      updates.equippedFrameId = frame.id;
    }

    if (equippedCardStyleId !== undefined) {
      const cardStyle = await verifyCosmeticForUser(
        db,
        userId,
        equippedCardStyleId,
        'card_style'
      );
      updates.equippedCardStyleId = cardStyle.id;
    }

    if (equippedColorThemeId !== undefined) {
      const colorTheme = await verifyCosmeticForUser(
        db,
        userId,
        equippedColorThemeId,
        'color_theme'
      );
      updates.equippedColorThemeId = colorTheme.id;
    }

    // Gestión de vitrina de 3 huecos evitando duplicados
    const slotUpdates = [
      { key: 'showcaseSlot1Id' as const, val: showcaseSlot1Id },
      { key: 'showcaseSlot2Id' as const, val: showcaseSlot2Id },
      { key: 'showcaseSlot3Id' as const, val: showcaseSlot3Id },
    ];

    let slotsState = {
      showcaseSlot1Id: currentUser.showcaseSlot1Id,
      showcaseSlot2Id: currentUser.showcaseSlot2Id,
      showcaseSlot3Id: currentUser.showcaseSlot3Id,
    };

    let touchedSlots = false;
    for (const slot of slotUpdates) {
      if (slot.val === undefined) continue;
      touchedSlots = true;
      if (slot.val === null) {
        slotsState[slot.key] = null;
      } else {
        const relic = await verifyCosmeticForUser(db, userId, slot.val, 'relic');
        // Si esta reliquia ya estaba en otro hueco, limpiarla de allí
        if (slotsState.showcaseSlot1Id === relic.id) slotsState.showcaseSlot1Id = null;
        if (slotsState.showcaseSlot2Id === relic.id) slotsState.showcaseSlot2Id = null;
        if (slotsState.showcaseSlot3Id === relic.id) slotsState.showcaseSlot3Id = null;
        slotsState[slot.key] = relic.id;
      }
    }

    if (touchedSlots) {
      updates.showcaseSlot1Id = slotsState.showcaseSlot1Id;
      updates.showcaseSlot2Id = slotsState.showcaseSlot2Id;
      updates.showcaseSlot3Id = slotsState.showcaseSlot3Id;
    }

    await db.update(schema.users).set(updates).where(eq(schema.users.id, userId));

    const newlyUnlocked = await evaluateAchievements(db, userId);
    const profile = await getFullUserProfile(db, userId);

    res.json({
      ...profile,
      newlyUnlocked,
    });
  })
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Introduce tu contraseña actual.'),
  newPassword: z
    .string()
    .min(6, 'La nueva contraseña debe tener al menos 6 caracteres.')
    .max(100, 'La contraseña es demasiado larga.'),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Introduce tu contraseña para confirmar el borrado.'),
});

const requestEmailVerifySchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.'),
});

const confirmEmailVerifySchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.'),
  code: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Introduce el código de verificación de 4 cifras.'),
  verificationId: z.string().uuid().optional(),
});

router.post(
  '/email-verification/request',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = requestEmailVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Correo electrónico inválido.');
    }

    const db = getDb();
    const userId = req.userId!;
    const email = parsed.data.email.toLowerCase();

    await assertDbRateLimit(db, {
      scope: 'email_verify_account_send',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 3,
          windowMs: 10 * 60 * 1000,
          message: 'Has solicitado demasiados códigos seguidos. Espera unos minutos.',
        },
        {
          limit: 6,
          windowMs: 60 * 60 * 1000,
          message: 'Has alcanzado el límite horario de códigos de verificación.',
        },
      ],
    });

    const [currentUser] = await db
      .select({ id: schema.users.id, username: schema.users.username })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    if (!currentUser) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    const [otherWithEmail] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(
        and(
          ne(schema.users.id, userId),
          sql`LOWER(${schema.users.email}) = LOWER(${email})`
        )
      );
    if (otherWithEmail) {
      throw new HttpError(409, 'Este correo electrónico ya está en uso por otra cuenta.');
    }

    const sent = await createAndSendVerificationCode(db, {
      purpose: 'verify_account',
      userId,
      email,
      username: currentUser.username,
    });

    res.status(200).json({
      ok: true,
      sent: true,
      verificationId: sent.verificationId,
      email: sent.email,
      expiresInSeconds: sent.expiresInSeconds,
      message: `Hemos enviado un código de 4 cifras a ${sent.email} desde ${env.gmail.user}.`,
      ...(sent.devCode ? { devCode: sent.devCode } : {}),
    });
  })
);

router.post(
  '/email-verification/confirm',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = confirmEmailVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const userId = req.userId!;
    const email = parsed.data.email.toLowerCase();

    await assertDbRateLimit(db, {
      scope: 'email_verify_account_check',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 15,
          windowMs: 10 * 60 * 1000,
          message: 'Demasiados intentos de verificación en pocos minutos.',
        },
      ],
    });

    await verifyAndConsumeCode(db, {
      purpose: 'verify_account',
      userId,
      email,
      code: parsed.data.code,
      verificationId: parsed.data.verificationId,
    });

    const [otherWithEmail] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(
        and(
          ne(schema.users.id, userId),
          sql`LOWER(${schema.users.email}) = LOWER(${email})`
        )
      );
    if (otherWithEmail) {
      throw new HttpError(409, 'Este correo electrónico ya está en uso por otra cuenta.');
    }

    await db
      .update(schema.users)
      .set({
        email,
        isVerificada: true,
        verificationDeadline: null,
      })
      .where(eq(schema.users.id, userId));

    const profile = await getFullUserProfile(db, userId);

    res.json({
      ok: true,
      message: 'Correo electrónico verificado correctamente.',
      ...profile,
    });
  })
);

router.patch(
  '/password',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const userId = req.userId!;

    await assertDbRateLimit(db, {
      scope: 'me_password_change',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 5,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos de cambio de contraseña. Espera unos minutos.',
        },
      ],
    });

    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    if (!user) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    const { valid: passwordOk } = await verifyPassword(
      parsed.data.currentPassword,
      user.passwordHash,
      db
    );
    if (!passwordOk) {
      throw new HttpError(401, 'La contraseña actual es incorrecta.');
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(schema.users)
      .set({ passwordHash })
      .where(eq(schema.users.id, userId));

    await db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.refreshTokens.userId, userId));

    res.json({
      ok: true,
      message: 'Contraseña actualizada correctamente.',
    });
  })
);

router.delete(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = deleteAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Contraseña requerida.');
    }

    const db = getDb();
    const userId = req.userId!;

    await assertDbRateLimit(db, {
      scope: 'me_account_delete',
      subjectKey: userId,
      req,
      rules: [
        {
          limit: 5,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos de borrado de cuenta. Espera unos minutos.',
        },
      ],
    });

    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    if (!user) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    const { valid: passwordOk } = await verifyPassword(
      parsed.data.password,
      user.passwordHash,
      db
    );
    if (!passwordOk) {
      throw new HttpError(401, 'La contraseña introducida es incorrecta.');
    }

    const photos = await db
      .select({ photoUrl: schema.userBeers.photoUrl })
      .from(schema.userBeers)
      .where(eq(schema.userBeers.userId, userId));

    await db.delete(schema.users).where(eq(schema.users.id, userId));

    await Promise.all(photos.map((p) => deleteStoredPhoto(p.photoUrl)));

    res.json({ ok: true });
  })
);

export default router;
