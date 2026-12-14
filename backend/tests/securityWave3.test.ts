import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_w3';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_w3';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Security Wave 3 — SSRF Web Push, Taberna IDOR, Admin Race & ILIKE', () => {
  let tokenA = '';
  let userIdA = '';
  let tokenB = '';
  let tokenAdmin = '';
  let userIdAdmin = '';

  beforeAll(async () => {
    const db = await initDb();
    await seedDatabase(db);

    const regA = await registerVerifiedTestUser({
      email: 'w3_a@beerdex.app',
      username: 'Wave3UserA',
      password: 'password123',
    });
    tokenA = regA.body.accessToken;
    userIdA = regA.body.user.id;

    const regB = await registerVerifiedTestUser({
      email: 'w3_b@beerdex.app',
      username: 'Wave3UserB',
      password: 'password123',
    });
    tokenB = regB.body.accessToken;

    const regAdm = await registerVerifiedTestUser({
      email: 'w3_admin@beerdex.app',
      username: 'Wave3Admin',
      password: 'password123',
    });
    tokenAdmin = regAdm.body.accessToken;
    userIdAdmin = regAdm.body.user.id;

    await db.update(schema.users).set({ chapas: 1000 }).where(eq(schema.users.id, userIdA));
    await db
      .update(schema.users)
      .set({ isAdmin: true })
      .where(eq(schema.users.id, userIdAdmin));
  });

  afterAll(async () => {
    await closeDb();
  });

  it('1) Bloquea SSRF en POST /api/push/subscribe y protege contra secuestro de endpoint (409)', async () => {
    const ssrfUrls = [
      'http://127.0.0.1:8080/internal',
      'https://169.254.169.254/latest/meta-data/',
      'https://evil.example.com/push',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
    ];
    for (const endpoint of ssrfUrls) {
      const bad = await request(app)
        .post('/api/push/subscribe')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ endpoint, keys: { p256dh: 'abcdefgh12345678', auth: 'auth12345678' } });
      expect(bad.status).toBe(400);
    }

    const validEndpoint = 'https://fcm.googleapis.com/fcm/send/unique-w3-token-1';
    const ok = await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        endpoint: validEndpoint,
        keys: { p256dh: 'abcdefgh12345678', auth: 'auth12345678' },
      });
    expect(ok.status).toBe(201);

    const hijack = await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        endpoint: validEndpoint,
        keys: { p256dh: 'hijack1234567890', auth: 'auth12345678' },
      });
    expect(hijack.status).toBe(409);
  });

  it('2) Oculta miembros y misión en Tabernas privadas para no miembros (IDOR)', async () => {
    const createRes = await request(app)
      .post('/api/tabernas')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Secreta W3',
        description: 'Privada',
        visibility: 'private',
        minBeers: 0,
      });
    expect(createRes.status).toBe(201);
    const tabernaId = createRes.body.taberna.id as string;

    const detailStranger = await request(app)
      .get(`/api/tabernas/${tabernaId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(detailStranger.status).toBe(200);
    expect(detailStranger.body.members).toEqual([]);
    expect(detailStranger.body.mission).toBeNull();
    expect(detailStranger.body.taberna.inviteCode).toBeNull();

    const missionStranger = await request(app)
      .get(`/api/tabernas/${tabernaId}/mission`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(missionStranger.status).toBe(403);
  });

  it('3) Aprobación concurrente en Admin no duplica chapas ni devuelve 500', async () => {
    const sugRes = await request(app)
      .post('/api/beers/suggestions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        barcode: '8411090000122',
        brandName: 'Estrella Galicia',
        beerName: 'Nueva W3',
        format: 'lata',
      });
    expect(sugRes.status).toBe(201);
    const sugId = sugRes.body.suggestion.id as string;

    const [a1, a2] = await Promise.all([
      request(app)
        .post(`/api/admin/suggestions/${sugId}/approve`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ mode: 'attach_to_beer', targetBeerId: 1 }),
      request(app)
        .post(`/api/admin/suggestions/${sugId}/approve`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ mode: 'attach_to_beer', targetBeerId: 1 }),
    ]);

    expect([a1.status, a2.status].sort((a, b) => a - b)).toEqual([200, 409]);
  });

  it('4) Rechaza comodines "%" en POST /api/friends/request (404)', async () => {
    const res = await request(app)
      .post('/api/friends/request')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ username: '%' });
    expect(res.status).toBe(404);
  });
});
