import { and, eq, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, schema } from '../db';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { requireLegalAccepted } from '../middleware/legalMiddleware';
import { evaluateAchievements } from '../services/achievementEngine';
import { getFeedForUser, toggleCheer } from '../services/activityService';
import { assertValidPushEndpoint, getPublicVapidKey, sendPushToUsers } from '../services/pushService';
import {
  getTabernaInvitePreview,
  joinTabernaByInviteCode,
} from '../services/tabernaService';
import { buildSharedUserSummaryMap } from '../services/userSummaryService';
import { asyncHandler, HttpError } from '../utils/httpError';
import { generateInviteCode } from '../utils/inviteCodes';

const router = Router();
router.use(requireAuth, requireLegalAccepted);

router.get(
  '/feed',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rawScope = String(req.query.scope || 'all');
    const scope =
      rawScope === 'friends' || rawScope === 'tabernas' ? rawScope : 'all';
    const limit = Number(req.query.limit || 30);
    const items = await getFeedForUser(
      db,
      req.userId!,
      scope,
      Number.isFinite(limit) ? limit : 30
    );
    res.json({ items });
  })
);

router.post(
  '/feed/:eventId/cheer',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      throw new HttpError(400, 'ID de evento inválido.');
    }
    const parsed = z
      .object({
        reaction: z.enum(['beer', 'fire', 'crown']).optional(),
      })
      .safeParse(req.body || {});
    if (!parsed.success) {
      throw new HttpError(400, 'Reacción inválida.');
    }

    const db = getDb();
    const result = await toggleCheer(
      db,
      req.userId!,
      eventId,
      parsed.data.reaction ?? 'beer'
    );
    res.json(result);
  })
);

router.post(
  '/me/invite-code/regenerate',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const code = generateInviteCode(8);
        await db
          .update(schema.users)
          .set({ friendInviteCode: code })
          .where(eq(schema.users.id, userId));
        res.json({ friendInviteCode: code });
        return;
      } catch {
        // reintentar
      }
    }
    throw new HttpError(500, 'No se pudo regenerar tu código de invitación.');
  })
);

router.get(
  '/invites/friend/:code',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) throw new HttpError(400, 'Código de invitación inválido.');

    const db = getDb();
    const userId = req.userId!;

    const [target] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(sql`upper(${schema.users.friendInviteCode}) = ${code}`);

    if (!target) {
      throw new HttpError(404, 'Enlace de amistad no válido o caducado.');
    }

    const summaryMap = await buildSharedUserSummaryMap(db, [target.id]);
    const summary = summaryMap.get(target.id);
    if (!summary) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    let relationshipStatus: 'self' | 'none' | 'pending' | 'accepted' =
      target.id === userId ? 'self' : 'none';

    if (target.id !== userId) {
      const [rel] = await db
        .select({ status: schema.friendships.status })
        .from(schema.friendships)
        .where(
          or(
            and(
              eq(schema.friendships.requesterId, userId),
              eq(schema.friendships.addresseeId, target.id)
            ),
            and(
              eq(schema.friendships.requesterId, target.id),
              eq(schema.friendships.addresseeId, userId)
            )
          )
        );
      if (rel?.status === 'accepted') relationshipStatus = 'accepted';
      else if (rel?.status === 'pending') relationshipStatus = 'pending';
    }

    res.json({
      user: summary,
      relationshipStatus,
    });
  })
);

router.post(
  '/invites/friend/:code/accept',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) throw new HttpError(400, 'Código de invitación inválido.');

    const db = getDb();
    const userId = req.userId!;

    const [target] = await db
      .select({ id: schema.users.id, username: schema.users.username })
      .from(schema.users)
      .where(sql`upper(${schema.users.friendInviteCode}) = ${code}`);

    if (!target) {
      throw new HttpError(404, 'Enlace de amistad no válido o caducado.');
    }
    if (target.id === userId) {
      throw new HttpError(400, 'No puedes aceptarte a ti mismo como amigo.');
    }

    const [existing] = await db
      .select()
      .from(schema.friendships)
      .where(
        or(
          and(
            eq(schema.friendships.requesterId, userId),
            eq(schema.friendships.addresseeId, target.id)
          ),
          and(
            eq(schema.friendships.requesterId, target.id),
            eq(schema.friendships.addresseeId, userId)
          )
        )
      );

    let alreadyFriends = false;
    if (existing) {
      if (existing.status === 'accepted') {
        alreadyFriends = true;
      } else {
        await db
          .update(schema.friendships)
          .set({ status: 'accepted' })
          .where(eq(schema.friendships.id, existing.id));
      }
    } else {
      await db.insert(schema.friendships).values({
        requesterId: target.id,
        addresseeId: userId,
        status: 'accepted',
      });
    }

    const newlyUnlocked = alreadyFriends
      ? []
      : (
          await Promise.all([
            evaluateAchievements(db, userId),
            evaluateAchievements(db, target.id),
          ])
        )[0];

    if (!alreadyFriends) {
      const [meRow] = await db
        .select({ username: schema.users.username })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      await sendPushToUsers(db, [target.id], {
        title: '¡Nuevo amigo vía QR!',
        body: `${meRow?.username || 'Un cervecero'} se ha unido a tu lista de amigos.`,
        url: '/friends',
        tag: `friend-qr-${userId}`,
      });
    }

    res.json({
      ok: true,
      alreadyFriends,
      friendUsername: target.username,
      friendId: target.id,
      newlyUnlocked,
    });
  })
);

router.get(
  '/invites/taberna/:code',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim();
    if (!code) throw new HttpError(400, 'Código de invitación inválido.');
    const db = getDb();
    const preview = await getTabernaInvitePreview(db, code, req.userId!);
    res.json(preview);
  })
);

router.post(
  '/invites/taberna/:code/join',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim();
    if (!code) throw new HttpError(400, 'Código de invitación inválido.');
    const db = getDb();
    const result = await joinTabernaByInviteCode(db, code, req.userId!);
    res.json(result);
  })
);

router.get(
  '/push/vapid-key',
  asyncHandler(async (_req, res) => {
    const publicKey = getPublicVapidKey();
    res.json({
      configured: Boolean(publicKey),
      publicKey,
    });
  })
);

router.post(
  '/push/subscribe',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const subSchema = z.object({
      endpoint: z.string().url('Endpoint Push inválido.'),
      keys: z.object({
        p256dh: z.string().min(8),
        auth: z.string().min(8),
      }),
    });
    const parsed = subSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Suscripción Push inválida.');
    }

    assertValidPushEndpoint(parsed.data.endpoint);

    const db = getDb();
    const userId = req.userId!;
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 240)
        : null;

    const [existingEndpoint] = await db
      .select({ userId: schema.pushSubscriptions.userId })
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.endpoint, parsed.data.endpoint));

    if (existingEndpoint && existingEndpoint.userId !== userId) {
      throw new HttpError(409, 'Este endpoint Push ya está registrado por otra cuenta.');
    }

    if (!existingEndpoint) {
      const userSubs = await db
        .select({ id: schema.pushSubscriptions.id })
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.userId, userId));
      if (userSubs.length >= 10) {
        throw new HttpError(400, 'Has alcanzado el límite máximo de 10 dispositivos Push.');
      }
    }

    await db
      .insert(schema.pushSubscriptions)
      .values({
        userId,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
      })
      .onConflictDoUpdate({
        target: schema.pushSubscriptions.endpoint,
        set: {
          userId,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          userAgent,
        },
      });

    await db
      .update(schema.users)
      .set({ pushEnabled: true })
      .where(eq(schema.users.id, userId));

    res.status(201).json({ ok: true, pushEnabled: true });
  })
);

router.delete(
  '/push/subscribe',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;
    const endpoint =
      typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';

    if (endpoint) {
      await db
        .delete(schema.pushSubscriptions)
        .where(
          and(
            eq(schema.pushSubscriptions.userId, userId),
            eq(schema.pushSubscriptions.endpoint, endpoint)
          )
        );
    } else {
      await db
        .delete(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.userId, userId));
    }

    res.json({ ok: true });
  })
);

router.patch(
  '/me/push-preferences',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({ pushEnabled: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'Preferencia inválida.');
    }
    const db = getDb();
    await db
      .update(schema.users)
      .set({ pushEnabled: parsed.data.pushEnabled })
      .where(eq(schema.users.id, req.userId!));

    res.json({ ok: true, pushEnabled: parsed.data.pushEnabled });
  })
);

export default router;
