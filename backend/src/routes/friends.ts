import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, schema } from '../db';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';
import { requireLegalAccepted } from '../middleware/legalMiddleware';
import {
  evaluateAchievements,
  getAcceptedFriendIds,
} from '../services/achievementEngine';
import {
  getCachedBeers,
  getCachedCosmetics,
  getCachedIcons,
  getCachedTitles,
} from '../services/catalogCache';
import { assertDbRateLimit } from '../services/dbRateLimitService';
import { getUserAchievementsList, parseCosmeticMetadata } from '../services/profileService';
import { sendPushToUsers } from '../services/pushService';
import { buildRelicPowerDto, clampRelicLevel } from '../services/relicService';
import { getUserStatsSummary } from '../services/statsService';
import { buildSharedUserSummaryMap } from '../services/userSummaryService';
import { asyncHandler, HttpError, isUuid } from '../utils/httpError';

const router = Router();
router.use(requireAuth, requireLegalAccepted);

const sendRequestSchema = z
  .object({
    username: z.string().trim().min(1).optional(),
    addresseeId: z.string().trim().optional(),
  })
  .refine((data) => Boolean(data.username || data.addresseeId), {
    message: 'Debes especificar username o addresseeId.',
  });

const respondRequestSchema = z.object({
  action: z.enum(['accept', 'reject']),
});

const createFeedCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'El comentario no puede estar vacío.')
    .max(280, 'El comentario no puede superar los 280 caracteres.')
    .refine((val) => !val.includes('\u0000'), 'El comentario contiene caracteres no válidos.'),
});

async function buildUserSummaryMap(userIds: string[]) {
  return buildSharedUserSummaryMap(getDb(), userIds);
}

async function isAcceptedFriend(
  db: ReturnType<typeof getDb>,
  userA: string,
  userB: string
): Promise<boolean> {
  if (userA === userB) return false;
  const [friendship] = await db
    .select({ id: schema.friendships.id })
    .from(schema.friendships)
    .where(
      and(
        eq(schema.friendships.status, 'accepted'),
        or(
          and(
            eq(schema.friendships.requesterId, userA),
            eq(schema.friendships.addresseeId, userB)
          ),
          and(
            eq(schema.friendships.requesterId, userB),
            eq(schema.friendships.addresseeId, userA)
          )
        )
      )
    )
    .limit(1);
  return Boolean(friendship);
}

async function assertCanAccessUserBeerPost(
  db: ReturnType<typeof getDb>,
  viewerId: string,
  userBeerId: string
): Promise<{ id: string; userId: string }> {
  const [post] = await db
    .select({
      id: schema.userBeers.id,
      userId: schema.userBeers.userId,
    })
    .from(schema.userBeers)
    .where(eq(schema.userBeers.id, userBeerId))
    .limit(1);

  if (!post) {
    throw new HttpError(404, 'Publicación no encontrada.');
  }

  if (post.userId !== viewerId) {
    const allowed = await isAcceptedFriend(db, viewerId, post.userId);
    if (!allowed) {
      throw new HttpError(403, 'Solo puedes interactuar con publicaciones de tus amigos.');
    }
  }

  return post;
}

router.get(
  '/friends',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;

    const [friendships, totalBeers] = await Promise.all([
      db
        .select()
        .from(schema.friendships)
        .where(
          and(
            eq(schema.friendships.status, 'accepted'),
            or(
              eq(schema.friendships.requesterId, userId),
              eq(schema.friendships.addresseeId, userId)
            )
          )
        ),
      getCachedBeers(db),
    ]);

    const friendIds = friendships.map((f) =>
      f.requesterId === userId ? f.addresseeId : f.requesterId
    );
    const rankingUserIds = Array.from(new Set([userId, ...friendIds]));

    const [summaryMap, unlockedAchRows] = await Promise.all([
      buildUserSummaryMap(rankingUserIds),
      db
        .select({ userId: schema.userAchievements.userId })
        .from(schema.userAchievements)
        .where(
          and(
            inArray(schema.userAchievements.userId, rankingUserIds),
            eq(schema.userAchievements.unlocked, true)
          )
        ),
    ]);

    const achCounts = new Map<string, number>();
    for (const row of unlockedAchRows) {
      achCounts.set(row.userId, (achCounts.get(row.userId) || 0) + 1);
    }

    const friends = friendships
      .map((f) => {
        const friendId = f.requesterId === userId ? f.addresseeId : f.requesterId;
        const summary = summaryMap.get(friendId);
        if (!summary) return null;
        return {
          friendshipId: f.id,
          since: new Date(f.createdAt).toISOString(),
          user: {
            ...summary,
            beersTotal: totalBeers.length,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const ranking = rankingUserIds
      .map((uid) => {
        const summary = summaryMap.get(uid);
        if (!summary) return null;
        return {
          ...summary,
          beersTotal: totalBeers.length,
          achievementsUnlocked: achCounts.get(uid) || 0,
          isSelf: uid === userId,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        if (b.beersCount !== a.beersCount) return b.beersCount - a.beersCount;
        if (b.achievementsUnlocked !== a.achievementsUnlocked) {
          return b.achievementsUnlocked - a.achievementsUnlocked;
        }
        return a.username.localeCompare(b.username);
      })
      .map((entry, idx) => ({
        rank: idx + 1,
        ...entry,
      }));

    res.json({ friends, ranking });
  })
);

router.get(
  '/friends/feed',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;

    const friendIds = await getAcceptedFriendIds(db, userId);
    const authorIds = Array.from(new Set([userId, ...friendIds]));

    const rankedPosts = db.$with('ranked_posts').as(
      db
        .select({
          userBeerId: schema.userBeers.id,
          userId: schema.userBeers.userId,
          beerId: schema.userBeers.beerId,
          photoUrl: schema.userBeers.photoUrl,
          rating: schema.userBeers.rating,
          tastingNotes: schema.userBeers.tastingNotes,
          registeredAt: schema.userBeers.registeredAt,
          rn: sql<number>`ROW_NUMBER() OVER (PARTITION BY ${schema.userBeers.userId} ORDER BY ${schema.userBeers.registeredAt} DESC, ${schema.userBeers.id} DESC)`.as(
            'rn'
          ),
        })
        .from(schema.userBeers)
        .where(inArray(schema.userBeers.userId, authorIds))
    );

    const latestRows = await db
      .with(rankedPosts)
      .select({
        userBeerId: rankedPosts.userBeerId,
        userId: rankedPosts.userId,
        beerId: rankedPosts.beerId,
        photoUrl: rankedPosts.photoUrl,
        rating: rankedPosts.rating,
        tastingNotes: rankedPosts.tastingNotes,
        registeredAt: rankedPosts.registeredAt,
        beerName: schema.beers.name,
        beerFormat: schema.beers.format,
        beerStyle: schema.beers.style,
        beerAbv: schema.beers.abv,
        brandId: schema.brands.id,
        brandName: schema.brands.name,
        brandLogoUrl: schema.brands.logoUrl,
      })
      .from(rankedPosts)
      .innerJoin(schema.beers, eq(rankedPosts.beerId, schema.beers.id))
      .innerJoin(schema.brands, eq(schema.beers.brandId, schema.brands.id))
      .where(sql`${rankedPosts.rn} <= 5`)
      .orderBy(desc(rankedPosts.registeredAt), desc(rankedPosts.userBeerId))
      .limit(100);

    if (latestRows.length === 0) {
      res.json({ posts: [] });
      return;
    }

    const postIds = latestRows.map((row) => row.userBeerId);
    const presentAuthorIds = Array.from(new Set(latestRows.map((row) => row.userId)));

    const [summaryMap, likeAggRows, commentAggRows] = await Promise.all([
      buildUserSummaryMap(presentAuthorIds),
      db
        .select({
          userBeerId: schema.userBeerLikes.userBeerId,
          likesCount: sql<number>`count(*)::int`,
          likedByMe: sql<boolean>`bool_or(${schema.userBeerLikes.userId} = ${userId})`,
        })
        .from(schema.userBeerLikes)
        .where(inArray(schema.userBeerLikes.userBeerId, postIds))
        .groupBy(schema.userBeerLikes.userBeerId),
      db
        .select({
          userBeerId: schema.userBeerComments.userBeerId,
          commentsCount: sql<number>`count(*)::int`,
        })
        .from(schema.userBeerComments)
        .where(inArray(schema.userBeerComments.userBeerId, postIds))
        .groupBy(schema.userBeerComments.userBeerId),
    ]);

    const likesByPost = new Map(
      likeAggRows.map((row) => [
        row.userBeerId,
        {
          likesCount: Number(row.likesCount ?? 0),
          likedByMe: Boolean(row.likedByMe),
        },
      ])
    );
    const commentsByPost = new Map(
      commentAggRows.map((row) => [row.userBeerId, Number(row.commentsCount ?? 0)])
    );

    const posts = latestRows
      .map((row) => {
        const summary = summaryMap.get(row.userId);
        if (!summary) return null;
        const likeInfo = likesByPost.get(row.userBeerId);
        return {
          userBeerId: row.userBeerId,
          registeredAt: new Date(row.registeredAt).toISOString(),
          rating: row.rating,
          photoUrl: row.photoUrl,
          tastingNotes: row.tastingNotes ?? null,
          likesCount: likeInfo?.likesCount ?? 0,
          likedByMe: likeInfo?.likedByMe ?? false,
          commentsCount: commentsByPost.get(row.userBeerId) ?? 0,
          isOwnPost: row.userId === userId,
          user: {
            id: summary.id,
            username: summary.username,
            equippedIcon: summary.equippedIcon,
            equippedTitle: summary.equippedTitle,
            equippedFrame: summary.equippedFrame,
          },
          beer: {
            id: row.beerId,
            name: row.beerName,
            format: row.beerFormat,
            style: row.beerStyle,
            abv: Number(row.beerAbv),
          },
          brand: {
            id: row.brandId,
            name: row.brandName,
            logoUrl: row.brandLogoUrl ?? null,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    res.json({ posts });
  })
);

router.post(
  '/friends/feed/:userBeerId/like',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userBeerId = String(req.params.userBeerId || '');
    if (!isUuid(userBeerId)) {
      throw new HttpError(400, 'ID de publicación inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;
    const post = await assertCanAccessUserBeerPost(db, viewerId, userBeerId);

    await assertDbRateLimit(db, {
      scope: 'feed_like',
      subjectKey: viewerId,
      req,
      rules: [
        {
          limit: 60,
          windowMs: 60 * 1000,
          message: 'Demasiados corazones en poco tiempo. Espera un momento.',
        },
      ],
    });

    const deleted = await db
      .delete(schema.userBeerLikes)
      .where(
        and(
          eq(schema.userBeerLikes.userBeerId, userBeerId),
          eq(schema.userBeerLikes.userId, viewerId)
        )
      )
      .returning({ userId: schema.userBeerLikes.userId });

    let liked = false;
    let newlyInserted = false;
    if (deleted.length === 0) {
      const inserted = await db
        .insert(schema.userBeerLikes)
        .values({ userBeerId, userId: viewerId })
        .onConflictDoNothing()
        .returning({ userId: schema.userBeerLikes.userId });
      liked = true;
      newlyInserted = inserted.length > 0;
    }

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.userBeerLikes)
      .where(eq(schema.userBeerLikes.userBeerId, userBeerId));

    const likesCount = Number(countRow?.count ?? 0);

    if (liked && newlyInserted && post.userId !== viewerId) {
      try {
        const [actor] = await db
          .select({ username: schema.users.username })
          .from(schema.users)
          .where(eq(schema.users.id, viewerId))
          .limit(1);
        await sendPushToUsers(db, [post.userId], {
          title: 'BeerDex',
          body: `¡A ${actor?.username || 'Un amigo'} le ha gustado tu cerveza!`,
          url: '/friends?tab=feed',
          tag: `feed-like-${userBeerId}-${viewerId}`,
        });
      } catch {
        // No bloquear el toggle de corazón si falla el push
      }
    }

    res.json({ userBeerId, liked, likesCount });
  })
);

router.get(
  '/friends/feed/:userBeerId/comments',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userBeerId = String(req.params.userBeerId || '');
    if (!isUuid(userBeerId)) {
      throw new HttpError(400, 'ID de publicación inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;
    const post = await assertCanAccessUserBeerPost(db, viewerId, userBeerId);

    const rows = await db
      .select({
        id: schema.userBeerComments.id,
        userBeerId: schema.userBeerComments.userBeerId,
        userId: schema.userBeerComments.userId,
        body: schema.userBeerComments.body,
        createdAt: schema.userBeerComments.createdAt,
      })
      .from(schema.userBeerComments)
      .where(eq(schema.userBeerComments.userBeerId, userBeerId))
      .orderBy(asc(schema.userBeerComments.createdAt), asc(schema.userBeerComments.id))
      .limit(200);

    if (rows.length === 0) {
      res.json({ comments: [], totalCount: 0 });
      return;
    }

    const authorIds = Array.from(new Set(rows.map((r) => r.userId)));
    const [summaryMap, totalCountRow] = await Promise.all([
      buildUserSummaryMap(authorIds),
      rows.length === 200
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(schema.userBeerComments)
            .where(eq(schema.userBeerComments.userBeerId, userBeerId))
        : Promise.resolve(null),
    ]);

    const comments = rows
      .map((row) => {
        const summary = summaryMap.get(row.userId);
        if (!summary) return null;
        return {
          id: row.id,
          userBeerId: row.userBeerId,
          body: row.body,
          createdAt: new Date(row.createdAt).toISOString(),
          canDelete: row.userId === viewerId || post.userId === viewerId,
          user: {
            id: summary.id,
            username: summary.username,
            equippedIcon: summary.equippedIcon,
            equippedTitle: summary.equippedTitle,
            equippedFrame: summary.equippedFrame,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    res.json({
      comments,
      totalCount: totalCountRow ? Number(totalCountRow[0]?.count ?? comments.length) : comments.length,
    });
  })
);

router.post(
  '/friends/feed/:userBeerId/comments',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userBeerId = String(req.params.userBeerId || '');
    if (!isUuid(userBeerId)) {
      throw new HttpError(400, 'ID de publicación inválido.');
    }

    const parsed = createFeedCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Comentario inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;
    const post = await assertCanAccessUserBeerPost(db, viewerId, userBeerId);

    await assertDbRateLimit(db, {
      scope: 'feed_comment',
      subjectKey: viewerId,
      req,
      rules: [
        {
          limit: 10,
          windowMs: 60 * 1000,
          message: 'Demasiados comentarios en el último minuto. Espera un momento.',
        },
        {
          limit: 60,
          windowMs: 60 * 60 * 1000,
          message: 'Has alcanzado el límite horario de comentarios.',
        },
      ],
    });

    const [created] = await db
      .insert(schema.userBeerComments)
      .values({
        userBeerId,
        userId: viewerId,
        body: parsed.data.body,
      })
      .returning({
        id: schema.userBeerComments.id,
        userBeerId: schema.userBeerComments.userBeerId,
        userId: schema.userBeerComments.userId,
        body: schema.userBeerComments.body,
        createdAt: schema.userBeerComments.createdAt,
      });

    const [summaryMap, countRows] = await Promise.all([
      buildUserSummaryMap([viewerId]),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.userBeerComments)
        .where(eq(schema.userBeerComments.userBeerId, userBeerId)),
    ]);

    const authorSummary = summaryMap.get(viewerId);
    const commentsCount = Number(countRows[0]?.count ?? 1);

    if (post.userId !== viewerId) {
      try {
        await sendPushToUsers(db, [post.userId], {
          title: 'BeerDex',
          body: `¡${authorSummary?.username || 'Un amigo'} ha comentado en tu publicación!`,
          url: '/friends?tab=feed',
          tag: `feed-comment-${created.id}`,
        });
      } catch {
        // No bloquear la publicación del comentario si falla el push
      }
    }

    res.status(201).json({
      comment: {
        id: created.id,
        userBeerId: created.userBeerId,
        body: created.body,
        createdAt: new Date(created.createdAt).toISOString(),
        canDelete: true,
        user: authorSummary
          ? {
              id: authorSummary.id,
              username: authorSummary.username,
              equippedIcon: authorSummary.equippedIcon,
              equippedTitle: authorSummary.equippedTitle,
              equippedFrame: authorSummary.equippedFrame,
            }
          : {
              id: viewerId,
              username: 'Usuario',
              equippedIcon: { id: 1, name: 'Jarra Clásica', imageUrl: 'icon://mug-classic' },
              equippedTitle: { id: 1, name: 'Cervecero Novato' },
              equippedFrame: null,
            },
      },
      commentsCount,
    });
  })
);

router.delete(
  '/friends/feed/:userBeerId/comments/:commentId',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userBeerId = String(req.params.userBeerId || '');
    const commentId = String(req.params.commentId || '');
    if (!isUuid(userBeerId) || !isUuid(commentId)) {
      throw new HttpError(400, 'ID inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;

    const [row] = await db
      .select({
        id: schema.userBeerComments.id,
        commentUserId: schema.userBeerComments.userId,
        postUserId: schema.userBeers.userId,
      })
      .from(schema.userBeerComments)
      .innerJoin(schema.userBeers, eq(schema.userBeerComments.userBeerId, schema.userBeers.id))
      .where(
        and(
          eq(schema.userBeerComments.id, commentId),
          eq(schema.userBeerComments.userBeerId, userBeerId)
        )
      )
      .limit(1);

    if (!row) {
      throw new HttpError(404, 'Comentario no encontrado.');
    }

    if (row.commentUserId !== viewerId && row.postUserId !== viewerId) {
      throw new HttpError(403, 'No tienes permiso para borrar este comentario.');
    }

    await db.delete(schema.userBeerComments).where(eq(schema.userBeerComments.id, commentId));

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.userBeerComments)
      .where(eq(schema.userBeerComments.userBeerId, userBeerId));

    res.json({
      ok: true,
      commentId,
      commentsCount: Number(countRow?.count ?? 0),
    });
  })
);

router.get(
  '/friends/requests',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.userId!;

    const pending = await db
      .select()
      .from(schema.friendships)
      .where(
        and(
          eq(schema.friendships.status, 'pending'),
          or(
            eq(schema.friendships.requesterId, userId),
            eq(schema.friendships.addresseeId, userId)
          )
        )
      );

    const otherIds = Array.from(
      new Set(
        pending.map((f) => (f.requesterId === userId ? f.addresseeId : f.requesterId))
      )
    );
    const summaryMap = await buildUserSummaryMap(otherIds);

    const received = pending
      .filter((f) => f.addresseeId === userId)
      .map((f) => ({
        id: f.id,
        createdAt: new Date(f.createdAt).toISOString(),
        user: summaryMap.get(f.requesterId) || null,
      }))
      .filter((r) => r.user !== null);

    const sent = pending
      .filter((f) => f.requesterId === userId)
      .map((f) => ({
        id: f.id,
        createdAt: new Date(f.createdAt).toISOString(),
        user: summaryMap.get(f.addresseeId) || null,
      }))
      .filter((s) => s.user !== null);

    res.json({ received, sent });
  })
);

router.get(
  '/users/search',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 1) {
      res.json({ users: [] });
      return;
    }

    const db = getDb();
    const userId = req.userId!;

    const safeQ = q.replace(/[\\%_]/g, '\\$&');
    const matchedUsers = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(ne(schema.users.id, userId), ilike(schema.users.username, `%${safeQ}%`)))
      .limit(20);

    const targetIds = matchedUsers.map((u) => u.id);
    if (targetIds.length === 0) {
      res.json({ users: [] });
      return;
    }

    const [summaryMap, relations] = await Promise.all([
      buildUserSummaryMap(targetIds),
      db
        .select()
        .from(schema.friendships)
        .where(
          or(
            and(
              eq(schema.friendships.requesterId, userId),
              inArray(schema.friendships.addresseeId, targetIds)
            ),
            and(
              eq(schema.friendships.addresseeId, userId),
              inArray(schema.friendships.requesterId, targetIds)
            )
          )
        ),
    ]);

    const relationByUserId = new Map<
      string,
      { friendshipId: string; status: string; direction: 'sent' | 'received' }
    >();
    for (const rel of relations) {
      const otherId = rel.requesterId === userId ? rel.addresseeId : rel.requesterId;
      relationByUserId.set(otherId, {
        friendshipId: rel.id,
        status: rel.status,
        direction: rel.requesterId === userId ? 'sent' : 'received',
      });
    }

    const users = targetIds
      .map((id) => {
        const summary = summaryMap.get(id);
        if (!summary) return null;
        const rel = relationByUserId.get(id);
        return {
          ...summary,
          relationshipStatus: rel ? rel.status : 'none',
          relationshipDirection: rel?.direction ?? null,
          friendshipId: rel?.friendshipId ?? null,
        };
      })
      .filter((u): u is NonNullable<typeof u> => u !== null);

    res.json({ users });
  })
);

router.post(
  '/friends/request',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = sendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const userId = req.userId!;

    let targetUser: typeof schema.users.$inferSelect | undefined;
    if (parsed.data.addresseeId) {
      if (!isUuid(parsed.data.addresseeId)) {
        throw new HttpError(400, 'ID de usuario inválido.');
      }
      const [found] = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, parsed.data.addresseeId));
      targetUser = found;
    } else if (parsed.data.username) {
      const [found] = await db
        .select()
        .from(schema.users)
        .where(sql`LOWER(${schema.users.username}) = LOWER(${parsed.data.username})`);
      targetUser = found;
    }

    if (!targetUser) {
      throw new HttpError(404, 'No existe ningún usuario con ese nombre.');
    }
    if (targetUser.id === userId) {
      throw new HttpError(400, 'No puedes enviarte una solicitud de amistad a ti mismo.');
    }

    const [existing] = await db
      .select()
      .from(schema.friendships)
      .where(
        or(
          and(
            eq(schema.friendships.requesterId, userId),
            eq(schema.friendships.addresseeId, targetUser.id)
          ),
          and(
            eq(schema.friendships.requesterId, targetUser.id),
            eq(schema.friendships.addresseeId, userId)
          )
        )
      );

    if (existing) {
      if (existing.status === 'accepted') {
        throw new HttpError(409, 'Este usuario ya forma parte de tu lista de amigos.');
      }
      if (existing.status === 'pending') {
        if (existing.requesterId === userId) {
          throw new HttpError(409, 'Ya has enviado una solicitud pendiente a este usuario.');
        }
        throw new HttpError(
          409,
          'Este usuario ya te ha enviado una solicitud. Acéptala en la pestaña Solicitudes.'
        );
      }

      // Si fue rechazada anteriormente, permitir reenviarla
      const [reopened] = await db
        .update(schema.friendships)
        .set({
          requesterId: userId,
          addresseeId: targetUser.id,
          status: 'pending',
          createdAt: new Date(),
        })
        .where(eq(schema.friendships.id, existing.id))
        .returning();

      res.status(201).json({ friendship: reopened });
      return;
    }

    const [created] = await db
      .insert(schema.friendships)
      .values({
        requesterId: userId,
        addresseeId: targetUser.id,
        status: 'pending',
      })
      .returning();

    const [sender] = await db
      .select({ username: schema.users.username })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    await sendPushToUsers(db, [targetUser.id], {
      title: 'Nueva solicitud de amistad',
      body: `${sender?.username || 'Un cervecero'} quiere conectar contigo en BeerDex.`,
      url: '/friends',
      tag: `friend-req-${created.id}`,
    });

    res.status(201).json({ friendship: created });
  })
);

router.patch(
  '/friends/request/:id',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const requestId = String(req.params.id || '');
    if (!isUuid(requestId)) {
      throw new HttpError(400, 'ID de solicitud inválido.');
    }

    const parsed = respondRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, 'La acción debe ser accept o reject.');
    }

    const db = getDb();
    const userId = req.userId!;

    const [friendship] = await db
      .select()
      .from(schema.friendships)
      .where(eq(schema.friendships.id, requestId));

    if (!friendship) {
      throw new HttpError(404, 'Solicitud de amistad no encontrada.');
    }
    if (friendship.addresseeId !== userId) {
      throw new HttpError(403, 'Solo el destinatario puede responder a esta solicitud.');
    }
    if (friendship.status !== 'pending') {
      throw new HttpError(409, 'Esta solicitud ya fue respondida.');
    }

    const newStatus = parsed.data.action === 'accept' ? 'accepted' : 'rejected';
    const [updated] = await db
      .update(schema.friendships)
      .set({ status: newStatus })
      .where(eq(schema.friendships.id, friendship.id))
      .returning();

    let newlyUnlocked: Awaited<ReturnType<typeof evaluateAchievements>> = [];
    if (newStatus === 'accepted') {
      const [userUnlocked] = await Promise.all([
        evaluateAchievements(db, userId),
        evaluateAchievements(db, friendship.requesterId),
      ]);
      newlyUnlocked = userUnlocked;
      const [acceptor] = await db
        .select({ username: schema.users.username })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      await sendPushToUsers(db, [friendship.requesterId], {
        title: '¡Solicitud aceptada!',
        body: `${acceptor?.username || 'Tu amigo'} aceptó tu solicitud de amistad.`,
        url: '/friends',
        tag: `friend-acc-${friendship.id}`,
      });
    }

    res.json({
      friendship: updated,
      newlyUnlocked,
    });
  })
);

router.delete(
  '/friends/:id',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const paramId = String(req.params.id || '');
    if (!isUuid(paramId)) {
      throw new HttpError(400, 'ID de amistad inválido.');
    }

    const db = getDb();
    const userId = req.userId!;

    const [friendship] = await db
      .select()
      .from(schema.friendships)
      .where(
        or(
          and(
            eq(schema.friendships.id, paramId),
            or(
              eq(schema.friendships.requesterId, userId),
              eq(schema.friendships.addresseeId, userId)
            )
          ),
          and(
            eq(schema.friendships.requesterId, userId),
            eq(schema.friendships.addresseeId, paramId)
          ),
          and(
            eq(schema.friendships.requesterId, paramId),
            eq(schema.friendships.addresseeId, userId)
          )
        )
      );

    if (!friendship) {
      throw new HttpError(404, 'Amistad o solicitud no encontrada.');
    }

    await db.delete(schema.friendships).where(eq(schema.friendships.id, friendship.id));

    res.json({ ok: true });
  })
);

router.get(
  '/users/:id/profile',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const targetUserId = String(req.params.id || '');
    if (!isUuid(targetUserId)) {
      throw new HttpError(400, 'ID de usuario inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;

    const [targetUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, targetUserId));

    if (!targetUser) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    // Comprobar si son amigos aceptados
    const isFriend = await isAcceptedFriend(db, viewerId, targetUserId);

    let newlyUnlocked: Awaited<ReturnType<typeof evaluateAchievements>> = [];
    if (isFriend) {
      await db
        .insert(schema.userProfileVisits)
        .values({ visitorId: viewerId, visitedUserId: targetUserId })
        .onConflictDoNothing();

      const visits = await db
        .select({ visitedUserId: schema.userProfileVisits.visitedUserId })
        .from(schema.userProfileVisits)
        .where(eq(schema.userProfileVisits.visitorId, viewerId));

      await db
        .update(schema.users)
        .set({ profilesVisitedCount: visits.length })
        .where(eq(schema.users.id, viewerId));

      newlyUnlocked = await evaluateAchievements(db, viewerId);
    }

    const [allIcons, allTitles, allCosmetics, targetOwnedCosmetics, targetBeers, viewerBeers, totalBeers, achData] =
      await Promise.all([
        getCachedIcons(db),
        getCachedTitles(db),
        getCachedCosmetics(db),
        db
          .select({ cosmeticId: schema.userCosmetics.cosmeticId, level: schema.userCosmetics.level })
          .from(schema.userCosmetics)
          .where(eq(schema.userCosmetics.userId, targetUserId)),
        db
          .select({
            beerId: schema.beers.id,
            name: schema.beers.name,
            format: schema.beers.format,
            brandName: schema.brands.name,
          })
          .from(schema.userBeers)
          .innerJoin(schema.beers, eq(schema.userBeers.beerId, schema.beers.id))
          .innerJoin(schema.brands, eq(schema.beers.brandId, schema.brands.id))
          .where(eq(schema.userBeers.userId, targetUserId)),
        db
          .select({ beerId: schema.userBeers.beerId })
          .from(schema.userBeers)
          .where(eq(schema.userBeers.userId, viewerId)),
        getCachedBeers(db),
        getUserAchievementsList(db, targetUserId),
      ]);

    const iconRows = allIcons.filter((i) => i.id === targetUser.equippedIconId);
    const titleRows = allTitles.filter((t) => t.id === targetUser.equippedTitleId);

    const cosmeticMap = new Map(allCosmetics.map((c) => [c.id, c]));
    const targetLevelMap = new Map(
      targetOwnedCosmetics.map((r) => [r.cosmeticId, clampRelicLevel(r.level)])
    );
    const serializeCosmetic = (c: typeof allCosmetics[number] | undefined) =>
      c
        ? {
            id: c.id,
            code: c.code,
            type: c.type,
            name: c.name,
            description: c.description,
            previewKey: c.previewKey,
            source: c.source,
            priceChapas: c.priceChapas,
            unlocked: true,
            equipped: true,
            unlockAchievementId: c.unlockAchievementId,
            unlockAchievementName: null,
            metadata: parseCosmeticMetadata(c.metadataJson),
            relicPower:
              c.type === 'relic'
                ? buildRelicPowerDto(c.code, targetLevelMap.get(c.id) ?? 1)
                : null,
          }
        : null;

    const defaultFrame = allCosmetics.find((c) => c.type === 'frame' && c.source === 'default');
    const defaultCardStyle = allCosmetics.find(
      (c) => c.type === 'card_style' && c.source === 'default'
    );
    const defaultColorTheme = allCosmetics.find(
      (c) => c.type === 'color_theme' && c.source === 'default'
    );

    const equippedFrame = serializeCosmetic(
      (targetUser.equippedFrameId ? cosmeticMap.get(targetUser.equippedFrameId) : undefined) ??
        defaultFrame
    );
    const equippedCardStyle = serializeCosmetic(
      (targetUser.equippedCardStyleId
        ? cosmeticMap.get(targetUser.equippedCardStyleId)
        : undefined) ?? defaultCardStyle
    );
    const equippedColorTheme = serializeCosmetic(
      (targetUser.equippedColorThemeId
        ? cosmeticMap.get(targetUser.equippedColorThemeId)
        : undefined) ?? defaultColorTheme
    );
    const showcaseRelics = [
      targetUser.showcaseSlot1Id,
      targetUser.showcaseSlot2Id,
      targetUser.showcaseSlot3Id,
    ].map((cid) => serializeCosmetic(cid ? cosmeticMap.get(cid) : undefined));

    const viewerSet = new Set(viewerBeers.map((b) => b.beerId));
    const targetSet = new Set(targetBeers.map((b) => b.beerId));

    const commonBeers = targetBeers.filter((b) => viewerSet.has(b.beerId));
    const onlyTargetBeers = targetBeers.filter((b) => !viewerSet.has(b.beerId));
    const onlyViewerBeersCount = viewerBeers.filter((b) => !targetSet.has(b.beerId)).length;

    res.json({
      user: {
        id: targetUser.id,
        username: targetUser.username,
        createdAt: new Date(targetUser.createdAt).toISOString(),
        equippedIcon: iconRows[0]
          ? {
              id: iconRows[0].id,
              name: iconRows[0].name,
              imageUrl: iconRows[0].imageUrl,
            }
          : null,
        equippedTitle: titleRows[0]
          ? {
              id: titleRows[0].id,
              name: titleRows[0].name,
            }
          : null,
        equippedFrame,
        equippedCardStyle,
        equippedColorTheme,
        showcaseRelics,
      },
      isFriend,
      beerdexProgress: {
        registeredCount: targetBeers.length,
        totalCount: totalBeers.length,
      },
      comparison: {
        commonBeersCount: commonBeers.length,
        onlyViewerBeersCount,
        onlyTargetBeersCount: onlyTargetBeers.length,
        commonBeers: commonBeers.slice(0, 12),
        onlyTargetBeers: onlyTargetBeers.slice(0, 12),
      },
      achievements: achData.achievements,
      achievementsSummary: {
        unlockedCount: achData.unlockedCount,
        totalCount: achData.totalCount,
      },
      newlyUnlocked,
    });
  })
);

router.get(
  '/users/:id/stats',
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const targetUserId = String(req.params.id || '');
    if (!isUuid(targetUserId)) {
      throw new HttpError(400, 'ID de usuario inválido.');
    }

    const db = getDb();
    const viewerId = req.userId!;

    const [targetUser] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, targetUserId))
      .limit(1);

    if (!targetUser) {
      throw new HttpError(404, 'Usuario no encontrado.');
    }

    if (viewerId !== targetUserId) {
      const allowed = await isAcceptedFriend(db, viewerId, targetUserId);
      if (!allowed) {
        throw new HttpError(403, 'Solo puedes ver las estadísticas de tus amigos.');
      }
    }

    const stats = await getUserStatsSummary(db, targetUserId);
    res.json(stats);
  })
);

export default router;
