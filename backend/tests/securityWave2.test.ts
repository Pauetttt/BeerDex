import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_w2';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_w2';

import { app } from '../src/app';
import { closeDb, initDb } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Security Wave 2 — Rate Limit Anti-Spoofing & Atomic Token/Reset Rotation', () => {
  let token = '';
  let refreshToken = '';
  const userEmail = 'w2_user@beerdex.app';
  const username = 'Wave2User';

  beforeAll(async () => {
    const db = await initDb();
    await seedDatabase(db);

    const reg = await registerVerifiedTestUser({
      email: userEmail,
      username,
      password: 'password123',
    });
    expect(reg.status).toBe(201);
    token = reg.body.accessToken;
    refreshToken = reg.body.refreshToken;
  });

  afterAll(async () => {
    await closeDb();
  });

  it('1) Ignora CF-Connecting-IP falsificado en Vercel y bloquea ráfaga de login con 429', async () => {
    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = '1';
    try {
      for (let i = 0; i < 10; i += 1) {
        const res = await request(app)
          .post('/api/auth/login')
          .set('cf-connecting-ip', `198.51.100.${i + 1}`)
          .set('x-vercel-forwarded-for', '203.0.113.50')
          .set('x-enable-rate-limit-test', 'true')
          .send({ username, password: 'wrongpassword' });
        expect(res.status).toBe(401);
      }

      const blocked = await request(app)
        .post('/api/auth/login')
        .set('cf-connecting-ip', '198.51.100.250')
        .set('x-vercel-forwarded-for', '203.0.113.50')
        .set('x-enable-rate-limit-test', 'true')
        .send({ username, password: 'wrongpassword' });
      expect(blocked.status).toBe(429);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it('2) Rotación atómica de refreshToken: 2 peticiones concurrentes solo permiten 1 éxito (200) y 1 rechazo (401)', async () => {
    const [r1, r2] = await Promise.all([
      request(app).post('/api/auth/refresh').send({ refreshToken }),
      request(app).post('/api/auth/refresh').send({ refreshToken }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    const winner = r1.status === 200 ? r1 : r2;
    refreshToken = winner.body.refreshToken;
    token = winner.body.accessToken;
  });

  it('3) forgot-password revoca códigos previos y reset-password consume atómicamente bajo concurrencia', async () => {
    const req1 = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: userEmail });
    expect(req1.status).toBe(200);
    const oldCode = req1.body.devResetCode as string;

    const req2 = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: userEmail });
    expect(req2.status).toBe(200);
    const newCode = req2.body.devResetCode as string;
    expect(newCode).not.toBe(oldCode);

    // Código antiguo revocado
    const oldUse = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: userEmail, token: oldCode, newPassword: 'newpassword123' });
    expect(oldUse.status).toBe(400);

    // Email incorrecto no consume el código válido
    const wrongEmailUse = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'other@beerdex.app', token: newCode, newPassword: 'newpassword123' });
    expect(wrongEmailUse.status).toBe(400);

    // Concurrencia con el código nuevo: solo 1 debe tener éxito
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/auth/reset-password')
        .send({ email: userEmail, token: newCode, newPassword: 'newpassword123' }),
      request(app)
        .post('/api/auth/reset-password')
        .send({ email: userEmail, token: newCode, newPassword: 'newpassword123' }),
    ]);
    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 400]);
  });

  it('4) Aplica rate limiting en PATCH /api/me/password, DELETE /api/me y POST /api/beers/suggestions', async () => {
    const u = await registerVerifiedTestUser({
      email: 'w2_rl@beerdex.app',
      username: 'Wave2RateLimit',
      password: 'password123',
    });
    expect(u.status).toBe(201);
    const rlTok = u.body.accessToken as string;

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .patch('/api/me/password')
        .set('Authorization', `Bearer ${rlTok}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({ currentPassword: 'wrong', newPassword: 'password456' });
      expect(res.status).toBe(401);
    }
    const blockedPwd = await request(app)
      .patch('/api/me/password')
      .set('Authorization', `Bearer ${rlTok}`)
      .set('x-enable-rate-limit-test', 'true')
      .send({ currentPassword: 'wrong', newPassword: 'password456' });
    expect(blockedPwd.status).toBe(429);

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .delete('/api/me')
        .set('Authorization', `Bearer ${rlTok}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({ password: 'wrong' });
      expect(res.status).toBe(401);
    }
    const blockedDel = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${rlTok}`)
      .set('x-enable-rate-limit-test', 'true')
      .send({ password: 'wrong' });
    expect(blockedDel.status).toBe(429);

    for (let i = 0; i < 10; i += 1) {
      const ean = `8499900000${String(i).padStart(2, '0')}1`;
      const res = await request(app)
        .post('/api/beers/suggestions')
        .set('Authorization', `Bearer ${rlTok}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({
          barcode: ean,
          brandName: 'Marca Test',
          beerName: `Cerveza Test ${i}`,
          format: 'lata',
        });
      expect(res.status).toBe(201);
    }
    const blockedSug = await request(app)
      .post('/api/beers/suggestions')
      .set('Authorization', `Bearer ${rlTok}`)
      .set('x-enable-rate-limit-test', 'true')
      .send({
        barcode: '8499900000991',
        brandName: 'Marca Test',
        beerName: 'Cerveza Test 99',
        format: 'lata',
      });
    expect(blockedSug.status).toBe(429);
  });
});
