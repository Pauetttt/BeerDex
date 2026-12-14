import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_w4';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_w4';

import { app } from '../src/app';
import { closeDb, initDb } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Security Wave 4 — Web HttpOnly Cookie Auth & Native Dual Mode', () => {
  const email = 'w4_cookie@beerdex.app';
  const username = 'Wave4Cookie';

  beforeAll(async () => {
    const db = await initDb();
    await seedDatabase(db);
    const reg = await registerVerifiedTestUser({
      email,
      username,
      password: 'password123',
    });
    expect(reg.status).toBe(201);
  });

  afterAll(async () => {
    await closeDb();
  });

  it('1) Con X-Auth-Transport: cookie fija beerdex_refresh HttpOnly/SameSite=Lax y omite refreshToken del JSON', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('X-Auth-Transport', 'cookie')
      .send({ username, password: 'password123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.accessToken).toBeTruthy();
    expect(loginRes.body.refreshToken).toBeUndefined();

    const setCookie = loginRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(Array.isArray(setCookie)).toBe(true);
    const refreshCookieLine = (setCookie ?? []).find((c) => c.startsWith('beerdex_refresh='));
    expect(refreshCookieLine).toBeTruthy();
    expect(refreshCookieLine).toContain('HttpOnly');
    expect(refreshCookieLine).toContain('SameSite=Lax');
    expect(refreshCookieLine).toContain('Path=/api/auth');

    const cookiePair = refreshCookieLine!.split(';')[0];

    // Refresh usando solo la cookie HttpOnly
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Auth-Transport', 'cookie')
      .set('Cookie', cookiePair)
      .send({});
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();
    expect(refreshRes.body.refreshToken).toBeUndefined();

    const rotatedCookies = refreshRes.headers['set-cookie'] as unknown as string[] | undefined;
    const rotatedPair = (rotatedCookies ?? [])
      .find((c) => c.startsWith('beerdex_refresh='))!
      .split(';')[0];
    expect(rotatedPair).not.toBe(cookiePair);

    // Cookie antigua ya revocada -> 401
    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .set('X-Auth-Transport', 'cookie')
      .set('Cookie', cookiePair)
      .send({});
    expect(replayRes.status).toBe(401);

    // Logout revoca la cookie activa y limpia beerdex_refresh
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('X-Auth-Transport', 'cookie')
      .set('Cookie', rotatedPair)
      .send({});
    expect(logoutRes.status).toBe(200);

    const postLogoutRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('X-Auth-Transport', 'cookie')
      .set('Cookie', rotatedPair)
      .send({});
    expect(postLogoutRefresh.status).toBe(401);

    const noCookieRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('X-Auth-Transport', 'cookie')
      .send({});
    expect(noCookieRefresh.status).toBe(401);
  });

  it('2) Clientes nativos (sin X-Auth-Transport: cookie) siguen recibiendo y enviando refreshToken en JSON', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username, password: 'password123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.accessToken).toBeTruthy();
    expect(loginRes.body.refreshToken).toBeTruthy();
    expect(loginRes.headers['set-cookie']).toBeUndefined();
  });
});
