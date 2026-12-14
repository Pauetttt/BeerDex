import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.JWT_SECRET = 'test_jwt_secret_feed_1234567890';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_feed_1234567890';
process.env.NODE_ENV = 'test';
process.env.EMAIL_VERIFICATION_DEV_BYPASS = 'true';
process.env.ANTI_CHEAT_ENABLED = 'false';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { CapturedPushDelivery, setPushSenderForTest } from '../src/services/pushService';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Social Friends Feed, Interactions & Friend Collector Stats Suite', () => {
  let tokenViewer = '';
  let tokenFriendA = '';
  let tokenFriendB = '';
  let tokenPending = '';
  let tokenRejected = '';
  let tokenStranger = '';

  let viewerId = '';
  let friendAId = '';
  let friendBId = '';
  let pendingId = '';
  let rejectedId = '';
  let strangerId = '';

  let friendALatestPostId = '';
  let friendAOldestPostId = '';
  let viewerLatestPostId = '';
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);

    const [v, a, b, p, r, s] = await Promise.all([
      registerVerifiedTestUser({
        email: 'viewer_feed@beerdex.app',
        username: 'FeedViewer',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'frienda_feed@beerdex.app',
        username: 'FriendA',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'friendb_feed@beerdex.app',
        username: 'FriendB',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'pending_feed@beerdex.app',
        username: 'PendingUser',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'rejected_feed@beerdex.app',
        username: 'RejectedUser',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'stranger_feed@beerdex.app',
        username: 'StrangerUser',
        password: 'password123',
      }),
    ]);

    expect(v.status).toBe(201);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(p.status).toBe(201);
    expect(r.status).toBe(201);
    expect(s.status).toBe(201);

    tokenViewer = v.body.accessToken;
    tokenFriendA = a.body.accessToken;
    tokenFriendB = b.body.accessToken;
    tokenPending = p.body.accessToken;
    tokenRejected = r.body.accessToken;
    tokenStranger = s.body.accessToken;

    viewerId = v.body.user.id;
    friendAId = a.body.user.id;
    friendBId = b.body.user.id;
    pendingId = p.body.user.id;
    rejectedId = r.body.user.id;
    strangerId = s.body.user.id;

    // FriendA <-> Viewer (accepted), FriendB <-> Viewer (accepted), FriendA <-> FriendB (accepted)
    // Pending <-> Viewer (pending), Rejected <-> Viewer (rejected)
    await db.insert(schema.friendships).values([
      { requesterId: viewerId, addresseeId: friendAId, status: 'accepted' },
      { requesterId: friendBId, addresseeId: viewerId, status: 'accepted' },
      { requesterId: friendAId, addresseeId: friendBId, status: 'accepted' },
      { requesterId: viewerId, addresseeId: pendingId, status: 'pending' },
      { requesterId: viewerId, addresseeId: rejectedId, status: 'rejected' },
    ]);

    // Suscripciones push activas para comprobar notificaciones en likes y comentarios
    await db.insert(schema.pushSubscriptions).values([
      {
        userId: viewerId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/viewer-feed-sub',
        p256dh: 'p256dh-viewer',
        auth: 'auth-viewer',
      },
      {
        userId: friendAId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/frienda-feed-sub',
        p256dh: 'p256dh-frienda',
        auth: 'auth-frienda',
      },
    ]);

    // Friend A: 6 cervezas (solo deben salir las 5 más recientes; la más antigua queda fuera)
    const friendABeers = await db
      .insert(schema.userBeers)
      .values([
        {
          userId: friendAId,
          beerId: allBeers[0].id,
          photoUrl: '/uploads/a-1-oldest.jpg',
          rating: 2,
          tastingNotes: 'La sexta mas antigua',
          registeredAt: new Date('2026-04-01T10:00:00Z'),
        },
        {
          userId: friendAId,
          beerId: allBeers[1].id,
          photoUrl: '/uploads/a-2.jpg',
          rating: 3,
          registeredAt: new Date('2026-04-02T10:00:00Z'),
        },
        {
          userId: friendAId,
          beerId: allBeers[2].id,
          photoUrl: '/uploads/a-3.jpg',
          rating: 4,
          registeredAt: new Date('2026-04-03T10:00:00Z'),
        },
        {
          userId: friendAId,
          beerId: allBeers[3].id,
          photoUrl: '/uploads/a-4.jpg',
          rating: 4,
          registeredAt: new Date('2026-04-04T10:00:00Z'),
        },
        {
          userId: friendAId,
          beerId: allBeers[4].id,
          photoUrl: '/uploads/a-5.jpg',
          rating: 5,
          registeredAt: new Date('2026-04-05T10:00:00Z'),
        },
        {
          userId: friendAId,
          beerId: allBeers[5].id,
          photoUrl: '/uploads/a-6-latest.jpg',
          rating: 5,
          tastingNotes: 'Brutal bien fría',
          registeredAt: new Date('2026-04-12T10:00:00Z'),
        },
      ])
      .returning({ id: schema.userBeers.id, photoUrl: schema.userBeers.photoUrl });

    friendAOldestPostId = friendABeers.find((r) => r.photoUrl === '/uploads/a-1-oldest.jpg')!.id;
    friendALatestPostId = friendABeers.find((r) => r.photoUrl === '/uploads/a-6-latest.jpg')!.id;

    // Friend B: 1 cerveza
    await db.insert(schema.userBeers).values({
      userId: friendBId,
      beerId: allBeers[6].id,
      photoUrl: '/uploads/b-latest.jpg',
      rating: 4,
      registeredAt: new Date('2026-04-11T10:00:00Z'),
    });

    // Viewer propio: 2 cervezas (SÍ deben aparecer con isOwnPost: true)
    const viewerBeers = await db
      .insert(schema.userBeers)
      .values([
        {
          userId: viewerId,
          beerId: allBeers[7].id,
          photoUrl: '/uploads/self-1.jpg',
          rating: 3,
          tastingNotes: 'Suave para aperitivo',
          registeredAt: new Date('2026-04-06T10:00:00Z'),
        },
        {
          userId: viewerId,
          beerId: allBeers[8].id,
          photoUrl: '/uploads/self-2-latest.jpg',
          rating: 5,
          tastingNotes: 'Mi favorita de la semana',
          registeredAt: new Date('2026-04-13T10:00:00Z'),
        },
      ])
      .returning({ id: schema.userBeers.id, photoUrl: schema.userBeers.photoUrl });

    viewerLatestPostId = viewerBeers.find((r) => r.photoUrl === '/uploads/self-2-latest.jpg')!.id;

    // Pending, Rejected y Stranger (NO deben aparecer)
    await db.insert(schema.userBeers).values([
      {
        userId: pendingId,
        beerId: allBeers[9].id,
        photoUrl: '/uploads/pending.jpg',
        rating: 5,
        registeredAt: new Date('2026-04-14T10:00:00Z'),
      },
      {
        userId: rejectedId,
        beerId: allBeers[10].id,
        photoUrl: '/uploads/rejected.jpg',
        rating: 5,
        registeredAt: new Date('2026-04-14T11:00:00Z'),
      },
      {
        userId: strangerId,
        beerId: allBeers[11].id,
        photoUrl: '/uploads/stranger.jpg',
        rating: 5,
        registeredAt: new Date('2026-04-14T12:00:00Z'),
      },
    ]);

    // Escaneo de Taberna (NO debe aparecer en el feed)
    const [taberna] = await db
      .insert(schema.tabernas)
      .values({
        name: 'Taberna Feed Test',
        inviteCode: 'TFEED1',
        leaderId: friendAId,
        founderId: friendAId,
      })
      .returning({ id: schema.tabernas.id });
    const [mission] = await db
      .insert(schema.tabernaMissions)
      .values({
        tabernaId: taberna.id,
        month: '2026-04',
        gameType: 'bingo',
      })
      .returning({ id: schema.tabernaMissions.id });
    await db.insert(schema.tabernaContributions).values({
      missionId: mission.id,
      userId: friendAId,
      beerId: allBeers[12].id,
      slotKey: 'slot-1',
    });
  });

  afterAll(async () => {
    setPushSenderForTest(null);
    await closeDb();
  });

  it('devuelve hasta las últimas 5 publicaciones por persona (incluyendo propias), ordenadas por fecha DESC, excluyendo la 6.ª, no amigos y Tabernas', async () => {
    const res = await request(app)
      .get('/api/friends/feed')
      .set('Authorization', `Bearer ${tokenViewer}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.posts)).toBe(true);
    // 5 de FriendA + 1 de FriendB + 2 de Viewer = 8
    expect(res.body.posts).toHaveLength(8);

    const postIds = res.body.posts.map((p: { userBeerId: string }) => p.userBeerId);
    expect(postIds).not.toContain(friendAOldestPostId);

    const usernames = new Set(res.body.posts.map((p: { user: { username: string } }) => p.user.username));
    expect(usernames.has('PendingUser')).toBe(false);
    expect(usernames.has('RejectedUser')).toBe(false);
    expect(usernames.has('StrangerUser')).toBe(false);

    // El más reciente es viewerLatestPostId (2026-04-13), seguido de friendALatestPostId (2026-04-12) y FriendB (2026-04-11)
    const [first, second, third] = res.body.posts;
    expect(first.userBeerId).toBe(viewerLatestPostId);
    expect(first.isOwnPost).toBe(true);
    expect(first.tastingNotes).toBe('Mi favorita de la semana');
    expect(first.likesCount).toBe(0);
    expect(first.likedByMe).toBe(false);
    expect(first.commentsCount).toBe(0);

    expect(second.userBeerId).toBe(friendALatestPostId);
    expect(second.isOwnPost).toBe(false);
    expect(second.user.username).toBe('FriendA');
    expect(second.tastingNotes).toBe('Brutal bien fría');
    expect(second.rating).toBe(5);
    expect(second.beer.id).toBe(allBeers[5].id);

    expect(third.user.username).toBe('FriendB');
    expect(third.isOwnPost).toBe(false);
  });

  it('devuelve posts: [] si un usuario no tiene amigos ni publicaciones propias', async () => {
    const solo = await registerVerifiedTestUser({
      email: 'solo_feed@beerdex.app',
      username: 'SoloFeedUser',
      password: 'password123',
    });
    expect(solo.status).toBe(201);

    const res = await request(app)
      .get('/api/friends/feed')
      .set('Authorization', `Bearer ${solo.body.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.posts).toEqual([]);
  });

  it('permite toggle de corazón en post de amigo (con push solo al activar), en post propio (sin auto-push) y bloquea IDOR a no amigos', async () => {
    const deliveries: CapturedPushDelivery[] = [];
    setPushSenderForTest(async (delivery) => {
      deliveries.push(delivery);
    });

    try {
      // 1. Like en publicación de amigo -> push al dueño
      const likeOn = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/like`)
        .set('Authorization', `Bearer ${tokenViewer}`);

      expect(likeOn.status).toBe(200);
      expect(likeOn.body).toEqual({
        userBeerId: friendALatestPostId,
        liked: true,
        likesCount: 1,
      });
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].userId).toBe(friendAId);
      expect(deliveries[0].payload.body).toBe('¡A FeedViewer le ha gustado tu cerveza!');
      expect(deliveries[0].payload.url).toBe('/friends?tab=feed');

      // 2. El feed refleja likesCount=1 y likedByMe=true
      const feedAfterLike = await request(app)
        .get('/api/friends/feed')
        .set('Authorization', `Bearer ${tokenViewer}`);
      const targetPost = feedAfterLike.body.posts.find(
        (p: { userBeerId: string }) => p.userBeerId === friendALatestPostId
      );
      expect(targetPost.likesCount).toBe(1);
      expect(targetPost.likedByMe).toBe(true);

      // 3. Unlike -> NO envía push
      const likeOff = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/like`)
        .set('Authorization', `Bearer ${tokenViewer}`);
      expect(likeOff.status).toBe(200);
      expect(likeOff.body).toEqual({
        userBeerId: friendALatestPostId,
        liked: false,
        likesCount: 0,
      });
      expect(deliveries).toHaveLength(1);

      // 4. Auto-like en publicación propia -> permitido, SIN auto-push
      const selfLike = await request(app)
        .post(`/api/friends/feed/${viewerLatestPostId}/like`)
        .set('Authorization', `Bearer ${tokenViewer}`);
      expect(selfLike.status).toBe(200);
      expect(selfLike.body).toEqual({
        userBeerId: viewerLatestPostId,
        liked: true,
        likesCount: 1,
      });
      expect(deliveries).toHaveLength(1);

      // 5. Bloqueo IDOR a usuario pending y desconocido
      const pendingLike = await request(app)
        .post(`/api/friends/feed/${viewerLatestPostId}/like`)
        .set('Authorization', `Bearer ${tokenPending}`);
      expect(pendingLike.status).toBe(403);

      const strangerLike = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/like`)
        .set('Authorization', `Bearer ${tokenStranger}`);
      expect(strangerLike.status).toBe(403);

      // 6. UUID inválido -> 400; inexistente -> 404
      const badUuid = await request(app)
        .post('/api/friends/feed/not-a-uuid/like')
        .set('Authorization', `Bearer ${tokenViewer}`);
      expect(badUuid.status).toBe(400);

      const missing = await request(app)
        .post('/api/friends/feed/00000000-0000-4000-8000-000000000000/like')
        .set('Authorization', `Bearer ${tokenViewer}`);
      expect(missing.status).toBe(404);
    } finally {
      setPushSenderForTest(null);
    }
  });

  it('aplica rate limit persistente en feed_like (60/min -> 429)', async () => {
    const db = getDb();
    await db.insert(schema.rateLimitEvents).values(
      Array.from({ length: 60 }, () => ({
        scope: 'feed_like',
        subjectKey: friendBId,
      }))
    );

    const limited = await request(app)
      .post(`/api/friends/feed/${friendALatestPostId}/like`)
      .set('Authorization', `Bearer ${tokenFriendB}`)
      .set('x-enable-rate-limit-test', 'true');

    expect(limited.status).toBe(429);
  });

  it('permite comentar en posts de amigos (con push), comentar en posts propios (sin auto-push), valida longitudes, rate limit y controla permisos de borrado', async () => {
    const deliveries: CapturedPushDelivery[] = [];
    setPushSenderForTest(async (delivery) => {
      deliveries.push(delivery);
    });

    try {
      // Validaciones 400 (vacío / >280 chars)
      const emptyRes = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .send({ body: '   ' });
      expect(emptyRes.status).toBe(400);

      const longRes = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .send({ body: 'a'.repeat(281) });
      expect(longRes.status).toBe(400);

      // Comentar en publicación de amigo -> 201 + push al dueño
      const c1 = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .send({ body: '  ¡Pintaza espectacular!  ' });

      expect(c1.status).toBe(201);
      expect(c1.body.commentsCount).toBe(1);
      expect(c1.body.comment.body).toBe('¡Pintaza espectacular!');
      expect(c1.body.comment.canDelete).toBe(true);
      expect(c1.body.comment.user.username).toBe('FeedViewer');
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].userId).toBe(friendAId);
      expect(deliveries[0].payload.body).toBe('¡FeedViewer ha comentado en tu publicación!');
      expect(deliveries[0].payload.url).toBe('/friends?tab=feed');

      // Comentar en publicación propia -> 201 sin auto-push
      const selfComment = await request(app)
        .post(`/api/friends/feed/${viewerLatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenViewer}`)
        .send({ body: 'Me encantó repetirla' });

      expect(selfComment.status).toBe(201);
      expect(selfComment.body.commentsCount).toBe(1);
      expect(selfComment.body.comment.canDelete).toBe(true);
      expect(deliveries).toHaveLength(1);

      // FriendB (tercero amigo) comenta también en post de FriendA
      const c2 = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenFriendB}`)
        .send({ body: 'Me apunto a la próxima' });
      expect(c2.status).toBe(201);
      expect(c2.body.commentsCount).toBe(2);
      expect(deliveries).toHaveLength(2);

      // GET comentarios orden cronológico + flags canDelete para FriendB
      const listAsFriendB = await request(app)
        .get(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenFriendB}`);
      expect(listAsFriendB.status).toBe(200);
      expect(listAsFriendB.body.totalCount).toBe(2);
      expect(listAsFriendB.body.comments[0].id).toBe(c1.body.comment.id);
      expect(listAsFriendB.body.comments[0].canDelete).toBe(false);
      expect(listAsFriendB.body.comments[1].id).toBe(c2.body.comment.id);
      expect(listAsFriendB.body.comments[1].canDelete).toBe(true);

      // Tercero NO puede borrar comentario ajeno -> 403
      const forbiddenDelete = await request(app)
        .delete(`/api/friends/feed/${friendALatestPostId}/comments/${c1.body.comment.id}`)
        .set('Authorization', `Bearer ${tokenFriendB}`);
      expect(forbiddenDelete.status).toBe(403);

      // Desconocido no puede leer ni comentar -> 403
      const strangerList = await request(app)
        .get(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenStranger}`);
      expect(strangerList.status).toBe(403);

      const strangerPost = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenStranger}`)
        .send({ body: 'Intruso' });
      expect(strangerPost.status).toBe(403);

      // Dueño del post (FriendA) SÍ puede borrar comentario de Viewer -> 200
      const ownerDelete = await request(app)
        .delete(`/api/friends/feed/${friendALatestPostId}/comments/${c1.body.comment.id}`)
        .set('Authorization', `Bearer ${tokenFriendA}`);
      expect(ownerDelete.status).toBe(200);
      expect(ownerDelete.body.ok).toBe(true);
      expect(ownerDelete.body.commentsCount).toBe(1);

      // Autor del comentario (FriendB) puede borrar su propio comentario -> 200
      const authorDelete = await request(app)
        .delete(`/api/friends/feed/${friendALatestPostId}/comments/${c2.body.comment.id}`)
        .set('Authorization', `Bearer ${tokenFriendB}`);
      expect(authorDelete.status).toBe(200);
      expect(authorDelete.body.commentsCount).toBe(0);

      // Rate limit feed_comment (10/min -> 429)
      const db = getDb();
      await db.insert(schema.rateLimitEvents).values(
        Array.from({ length: 10 }, () => ({
          scope: 'feed_comment',
          subjectKey: friendBId,
        }))
      );
      const commentLimited = await request(app)
        .post(`/api/friends/feed/${friendALatestPostId}/comments`)
        .set('Authorization', `Bearer ${tokenFriendB}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({ body: 'Spam' });
      expect(commentLimited.status).toBe(429);
    } finally {
      setPushSenderForTest(null);
    }
  });

  it('elimina likes y comentarios en cascada cuando se borra la publicación', async () => {
    const db = getDb();
    const [tempPost] = await db
      .insert(schema.userBeers)
      .values({
        userId: friendAId,
        beerId: allBeers[15].id,
        photoUrl: '/uploads/cascade-test.jpg',
        rating: 4,
      })
      .returning({ id: schema.userBeers.id });

    await db.insert(schema.userBeerLikes).values({
      userBeerId: tempPost.id,
      userId: viewerId,
    });
    await db.insert(schema.userBeerComments).values({
      userBeerId: tempPost.id,
      userId: viewerId,
      body: 'Se borrará en cascada',
    });

    await db.delete(schema.userBeers).where(eq(schema.userBeers.id, tempPost.id));

    const [likesLeft, commentsLeft] = await Promise.all([
      db
        .select()
        .from(schema.userBeerLikes)
        .where(eq(schema.userBeerLikes.userBeerId, tempPost.id)),
      db
        .select()
        .from(schema.userBeerComments)
        .where(eq(schema.userBeerComments.userBeerId, tempPost.id)),
    ]);

    expect(likesLeft).toHaveLength(0);
    expect(commentsLeft).toHaveLength(0);
  });

  it('expone GET /api/users/:id/stats para amigos aceptados y self, bloqueando no amigos (403) y validando UUID/404', async () => {
    // 1. Amigo aceptado -> 200 con las 6 cervezas de FriendA
    const friendStatsRes = await request(app)
      .get(`/api/users/${friendAId}/stats`)
      .set('Authorization', `Bearer ${tokenViewer}`);
    expect(friendStatsRes.status).toBe(200);
    expect(friendStatsRes.body.totalRegistered).toBe(6);
    expect(friendStatsRes.body.totalCatalog).toBe(allBeers.length);
    expect(typeof friendStatsRes.body.averageRating).toBe('number');
    expect(Array.isArray(friendStatsRes.body.formatBreakdown)).toBe(true);
    expect(Array.isArray(friendStatsRes.body.monthlyActivity)).toBe(true);

    // 2. Propias estadísticas vía /api/users/:selfId/stats === /api/me/stats
    const [selfViaUsers, selfViaMe] = await Promise.all([
      request(app)
        .get(`/api/users/${viewerId}/stats`)
        .set('Authorization', `Bearer ${tokenViewer}`),
      request(app).get('/api/me/stats').set('Authorization', `Bearer ${tokenViewer}`),
    ]);
    expect(selfViaUsers.status).toBe(200);
    expect(selfViaMe.status).toBe(200);
    expect(selfViaUsers.body).toEqual(selfViaMe.body);

    // 3. Pending, Rejected y Stranger -> 403
    const [pendingStats, rejectedStats, strangerStats] = await Promise.all([
      request(app)
        .get(`/api/users/${pendingId}/stats`)
        .set('Authorization', `Bearer ${tokenViewer}`),
      request(app)
        .get(`/api/users/${rejectedId}/stats`)
        .set('Authorization', `Bearer ${tokenViewer}`),
      request(app)
        .get(`/api/users/${strangerId}/stats`)
        .set('Authorization', `Bearer ${tokenViewer}`),
    ]);
    expect(pendingStats.status).toBe(403);
    expect(rejectedStats.status).toBe(403);
    expect(strangerStats.status).toBe(403);

    // 4. UUID inválido -> 400; usuario inexistente -> 404
    const badId = await request(app)
      .get('/api/users/no-es-uuid/stats')
      .set('Authorization', `Bearer ${tokenViewer}`);
    expect(badId.status).toBe(400);

    const notFound = await request(app)
      .get('/api/users/00000000-0000-4000-8000-000000000000/stats')
      .set('Authorization', `Bearer ${tokenViewer}`);
    expect(notFound.status).toBe(404);

    // 5. Tras eliminar la amistad con FriendB -> 403
    const unfriend = await request(app)
      .delete(`/api/friends/${friendBId}`)
      .set('Authorization', `Bearer ${tokenViewer}`);
    expect(unfriend.status).toBe(200);

    const afterUnfriend = await request(app)
      .get(`/api/users/${friendBId}/stats`)
      .set('Authorization', `Bearer ${tokenViewer}`);
    expect(afterUnfriend.status).toBe(403);
  });
});
