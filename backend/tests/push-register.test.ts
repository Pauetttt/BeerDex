import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.JWT_SECRET = 'test_jwt_secret_push_1234567890';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_push_1234567890';
process.env.NODE_ENV = 'test';
process.env.EMAIL_VERIFICATION_DEV_BYPASS = 'true';
process.env.ANTI_CHEAT_ENABLED = 'false';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { CapturedPushDelivery, setPushSenderForTest } from '../src/services/pushService';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

let seq = 0;
function makeJpeg(tag: string): string {
  seq += 1;
  const payload = Buffer.from(`push-${tag}-${seq}`);
  return (
    'data:image/jpeg;base64,' +
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      payload,
      Buffer.alloc(120, seq % 250),
      Buffer.from([0xff, 0xd9]),
    ]).toString('base64')
  );
}

describe('Friend Beer Registration Push Notification Suite', () => {
  let tokenActor = '';
  let actorId = '';
  let friendEnabledId = '';
  let friendMutedId = '';
  let pendingId = '';
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);

    const [actor, fEnabled, fMuted, pending] = await Promise.all([
      registerVerifiedTestUser({
        email: 'actor_push@beerdex.app',
        username: 'PauCervecero',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'fenabled_push@beerdex.app',
        username: 'AmigoActivo',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'fmuted_push@beerdex.app',
        username: 'AmigoSilenciado',
        password: 'password123',
      }),
      registerVerifiedTestUser({
        email: 'pending_push@beerdex.app',
        username: 'PendientePush',
        password: 'password123',
      }),
    ]);

    tokenActor = actor.body.accessToken;
    actorId = actor.body.user.id;
    friendEnabledId = fEnabled.body.user.id;
    friendMutedId = fMuted.body.user.id;
    pendingId = pending.body.user.id;

    await db
      .update(schema.users)
      .set({ pushEnabled: false })
      .where(eq(schema.users.id, friendMutedId));

    await db.insert(schema.friendships).values([
      { requesterId: actorId, addresseeId: friendEnabledId, status: 'accepted' },
      { requesterId: friendMutedId, addresseeId: actorId, status: 'accepted' },
      { requesterId: actorId, addresseeId: pendingId, status: 'pending' },
    ]);

    await db.insert(schema.pushSubscriptions).values([
      {
        userId: friendEnabledId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/enabled-friend-1',
        p256dh: 'p256dh-enabled',
        auth: 'auth-enabled',
      },
      {
        userId: friendMutedId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/muted-friend-1',
        p256dh: 'p256dh-muted',
        auth: 'auth-muted',
      },
      {
        userId: pendingId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/pending-user-1',
        p256dh: 'p256dh-pending',
        auth: 'auth-pending',
      },
    ]);
  });

  afterAll(async () => {
    setPushSenderForTest(null);
    await closeDb();
  });

  it('envía push con texto exacto solo a amigos aceptados con pushEnabled=true y no reenvía en idempotentReplay', async () => {
    const deliveries: CapturedPushDelivery[] = [];
    setPushSenderForTest(async (delivery) => {
      deliveries.push(delivery);
    });

    try {
      const beer = allBeers[0];
      const verify = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenActor}`)
        .send({ code: beer.barcode, frameBase64: makeJpeg('v1') });
      expect(verify.status).toBe(200);

      const clientRequestId = 'req-push-idempotent-1';
      const photo = makeJpeg('p1');
      const reg = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenActor}`)
        .send({
          beerId: beer.id,
          rating: 5,
          photoBase64: photo,
          clientRequestId,
          scanVerificationToken: verify.body.scanVerificationToken,
        });
      expect(reg.status).toBe(201);

      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].userId).toBe(friendEnabledId);
      expect(deliveries[0].payload.title).toBe('BeerDex');
      expect(deliveries[0].payload.body).toBe(
        '¡PauCervecero ha registrado una nueva cerveza!'
      );
      expect(deliveries[0].payload.url).toBe('/friends?tab=feed');

      // Replay idempotente con mismo clientRequestId -> NO debe reenviar push
      const replay = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenActor}`)
        .send({
          beerId: beer.id,
          rating: 5,
          photoBase64: photo,
          clientRequestId,
          scanVerificationToken: verify.body.scanVerificationToken,
        });
      expect(replay.status).toBe(200);
      expect(replay.body.idempotentReplay).toBe(true);
      expect(deliveries).toHaveLength(1);
    } finally {
      setPushSenderForTest(null);
    }
  });

  it('limpia automáticamente suscripciones expiradas (HTTP 410)', async () => {
    const db = getDb();
    setPushSenderForTest(async () => {
      const err = new Error('Gone') as Error & { statusCode?: number };
      err.statusCode = 410;
      throw err;
    });

    try {
      const beer = allBeers[1];
      const verify = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenActor}`)
        .send({ code: beer.barcode, frameBase64: makeJpeg('v2') });
      expect(verify.status).toBe(200);

      const reg = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenActor}`)
        .send({
          beerId: beer.id,
          rating: 4,
          photoBase64: makeJpeg('p2'),
          scanVerificationToken: verify.body.scanVerificationToken,
        });
      expect(reg.status).toBe(201);

      const remaining = await db
        .select()
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.userId, friendEnabledId));
      expect(remaining).toHaveLength(0);
    } finally {
      setPushSenderForTest(null);
    }
  });
});
