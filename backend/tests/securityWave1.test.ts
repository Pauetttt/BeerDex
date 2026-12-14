import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_w1';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_w1';

import { app } from '../src/app';
import { env } from '../src/config/env';
import { setRuntimeBindings } from '../src/config/runtimeBindings';
import { closeDb, getDb, initDb } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { peekScanVerificationToken } from '../src/services/antiCheatService';
import { sendPasswordRecoveryEmail } from '../src/services/emailService';

describe('Security Wave 1 — JWT fail-closed, HS256, CORS & Recovery Email', () => {
  beforeAll(async () => {
    const db = await initDb();
    await seedDatabase(db);
  });

  afterAll(async () => {
    setRuntimeBindings(null);
    await closeDb();
  });

  it('1) Falla cerrado en NODE_ENV=production si JWT_SECRET o JWT_REFRESH_SECRET son débiles o por defecto', () => {
    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: 'production',
        JWT_SECRET: 'dev_beerdex_access_secret_change_me',
        JWT_REFRESH_SECRET: 'short',
      }),
    });

    try {
      expect(() => env.jwtSecret).toThrow(/JWT_SECRET/);
      expect(() => env.jwtRefreshSecret).toThrow(/JWT_REFRESH_SECRET/);
    } finally {
      setRuntimeBindings(null);
    }
  });

  it('2) Rechaza JWTs firmados con algoritmo distinto de HS256 en requireAuth y peekScanVerificationToken', async () => {
    const hs384Token = jwt.sign(
      { sub: crypto.randomUUID(), type: 'access' },
      env.jwtSecret,
      { algorithm: 'HS384', expiresIn: '1h' }
    );
    const res = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${hs384Token}`);
    expect(res.status).toBe(401);

    const hs384Scan = jwt.sign(
      {
        purpose: 'beerdex_scan_verified',
        scope: 'personal',
        jti: crypto.randomUUID(),
        sub: crypto.randomUUID(),
        allowedBrandIds: [1],
        allowedBeerId: 1,
        barcode: '8410000000001',
      },
      env.jwtSecret,
      { algorithm: 'HS384', expiresIn: '10m' }
    );
    const scanCheck = await peekScanVerificationToken(getDb(), hs384Scan, {
      userId: crypto.randomUUID(),
      purpose: 'personal',
      beerId: 1,
      brandId: 1,
    });
    expect(scanCheck.valid).toBe(false);
  });

  it('3) CORS nunca refleja "*" con credentials=true y en producción rechaza orígenes no autorizados', async () => {
    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: 'production',
        FRONTEND_URL: '*',
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
      }),
    });

    try {
      const evilRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil.example.com');
      expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(evilRes.headers['access-control-allow-credentials']).toBeUndefined();

      const allowedProdRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://beerdex-app-sigma.vercel.app');
      expect(allowedProdRes.headers['access-control-allow-origin']).toBe(
        'https://beerdex-app-sigma.vercel.app'
      );
      expect(allowedProdRes.headers['access-control-allow-credentials']).toBeUndefined();
    } finally {
      setRuntimeBindings(null);
    }
  });

  it('4) sendPasswordRecoveryEmail falla cerrado (503) en producción sin proveedor y no imprime el código', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: 'production',
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
      }),
    });

    try {
      await expect(
        sendPasswordRecoveryEmail({
          to: 'user@example.com',
          username: 'TestUser',
          resetCode: 'SECRET99',
        })
      ).rejects.toMatchObject({ status: 503 });
      expect(logSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      setRuntimeBindings(null);
    }
  });
});
