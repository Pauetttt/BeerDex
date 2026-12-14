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
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Friends Latest-Upload Feed Suite', () => {
  let tokenViewer = '';
  let viewerId = '';
  let friendAId = '';
  let friendBId = '';
  let pendingId = '';
  let strangerId = '';
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);

    const [v, a, b, p, s] = await Promise.all([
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
        email: 'stranger_feed@beerdex.app',
        username: 'StrangerUser',
        password: 'password123',
      }),
    ]);

    expect(v.status).toBe(201);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(p.status).toBe(201);
    expect(s.status).toBe(201);

    tokenViewer = v.body.accessToken;
    viewerId = v.body.user.id;
    friendAId = a.body.user.id;
    friendBId = b.body.user.id;
    pendingId = p.body.user.id;
    strangerId = s.body.user.id;

    await db.insert(schema.friendships).values([
      { requesterId: viewerId, addresseeId: friendAId, status: 'accepted' },
      { requesterId: friendBId, addresseeId: viewerId, status: 'accepted' },
      { requesterId: viewerId, addresseeId: pendingId, status: 'pending' },
    ]);

    const t1 = new Date('2026-04-10T10:00:00Z');
    const t2 = new Date('2026-04-11T10:00:00Z');
    const t3 = new Date('2026-04-12T10:00:00Z');
    const t4 = new Date('2026-04-13T10:00:00Z');

    await db.insert(schema.userBeers).values([
      // Friend A: 2 cervezas (solo debe aparecer la 2.ª, t3)
      {
        userId: friendAId,
        beerId: allBeers[0].id,
        photoUrl: '/uploads/a-old.jpg',
        rating: 2,
        registeredAt: t1,
      },
      {
        userId: friendAId,
        beerId: allBeers[1].id,
        photoUrl: '/uploads/a-latest.jpg',
        rating: 5,
        tastingNotes: 'Brutal bien fría',
        registeredAt: t3,
      },
      // Friend B: 1 cerveza (t2, anterior a Friend A)
      {
        userId: friendBId,
        beerId: allBeers[2].id,
        photoUrl: '/uploads/b-latest.jpg',
        rating: 4,
        registeredAt: t2,
      },
      // Pending user (NO debe aparecer)
      {
        userId: pendingId,
        beerId: allBeers[3].id,
        photoUrl: '/uploads/pending.jpg',
        rating: 5,
        registeredAt: t4,
      },
      // Stranger (NO debe aparecer)
      {
        userId: strangerId,
        beerId: allBeers[4].id,
        photoUrl: '/uploads/stranger.jpg',
        rating: 5,
        registeredAt: t4,
      },
      // Viewer propio (NO debe aparecer)
      {
        userId: viewerId,
        beerId: allBeers[5].id,
        photoUrl: '/uploads/self.jpg',
        rating: 3,
        registeredAt: t4,
      },
    ]);
  });

  afterAll(async () => {
    await closeDb();
  });

  it('devuelve únicamente la última publicación de cada amigo aceptado con valoración, cerveza, marca e imagen', async () => {
    const res = await request(app)
      .get('/api/friends/feed')
      .set('Authorization', `Bearer ${tokenViewer}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.posts)).toBe(true);
    expect(res.body.posts).toHaveLength(2);

    const [first, second] = res.body.posts;
    // Friend A más reciente (t3) que Friend B (t2)
    expect(first.user.username).toBe('FriendA');
    expect(first.photoUrl).toBe('/uploads/a-latest.jpg');
    expect(first.rating).toBe(5);
    expect(first.beer.id).toBe(allBeers[1].id);
    expect(first.beer.name).toBe(allBeers[1].name);
    expect(typeof first.brand.name).toBe('string');
    expect(first.brand.name.length).toBeGreaterThan(0);
    expect(first.tastingNotes).toBe('Brutal bien fría');

    expect(second.user.username).toBe('FriendB');
    expect(second.photoUrl).toBe('/uploads/b-latest.jpg');
    expect(second.rating).toBe(4);
    expect(second.beer.id).toBe(allBeers[2].id);
  });

  it('devuelve posts: [] si el usuario no tiene amigos aceptados', async () => {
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
});
