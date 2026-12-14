import { eq } from 'drizzle-orm';
import { Request } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_ev';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_ev';

import { app } from '../src/app';
import { CURRENT_LEGAL_VERSION } from '../src/config/legalPolicies';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { extractClientIpKey } from '../src/services/dbRateLimitService';
import {
  OutgoingEmailMessage,
  sendVerificationCodeEmail,
  setEmailSenderForTest,
} from '../src/services/emailService';
import { EMAIL_VERIFICATION_BLOCK_MESSAGE } from '../src/services/emailVerificationService';
import { hashPassword } from '../src/utils/password';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

let imgSeq = 0;
function makeJpegBase64(seed = 'ev'): string {
  imgSeq += 1;
  const tag = Buffer.from(`${seed}-${imgSeq}`);
  return (
    'data:image/jpeg;base64,' +
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from([0xff, 0xfe, 0x00, tag.length + 2]),
      tag,
      Buffer.from([0xff, 0xd9]),
    ]).toString('base64')
  );
}

describe('Email Verification Flow & 1-Month Grace Enforcement', () => {
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);
  });

  afterAll(async () => {
    setEmailSenderForTest(null);
    await closeDb();
  });

  it('1) Rechaza /api/auth/register sin código de verificación de 4 cifras (400)', async () => {
    const res = await request(app).post('/api/auth/register').send({
      email: 'nocode@beerdex.app',
      username: 'NoCodeUser',
      password: 'password123',
    });
    expect(res.status).toBe(400);
  });

  it('2) Flujo completo de registro en 2 pasos vía beerdexoficial@gmail.com, límite de intentos y bloqueo 429', async () => {
    const sentEmails: OutgoingEmailMessage[] = [];
    setEmailSenderForTest(async (mail) => {
      sentEmails.push(mail);
    });

    try {
      const reqCode = await request(app)
        .post('/api/auth/register/request-code')
        .send({
          email: 'nuevo@beerdex.app',
          username: 'NuevoVerificado',
          password: 'password123',
          acceptedLegalVersion: CURRENT_LEGAL_VERSION,
          isAdultConfirmed: true,
        });
      expect(reqCode.status).toBe(200);
      expect(reqCode.body.sent).toBe(true);
      expect(reqCode.body.verificationId).toBeTypeOf('string');
      expect(reqCode.body.devCode).toBeUndefined();
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].from).toContain('beerdexoficial@gmail.com');
      expect(sentEmails[0].to).toBe('nuevo@beerdex.app');

      const codeMatch = sentEmails[0].text.match(/\b(\d{4})\b/);
      expect(codeMatch).toBeTruthy();
      const firstCode = codeMatch![1];
      const wrongCode = firstCode === '0000' ? '9999' : '0000';

      // 4 intentos fallidos -> 400; 5.º intento fallido -> 429 e invalida código
      for (let i = 1; i <= 4; i += 1) {
        const failRes = await request(app).post('/api/auth/register').send({
          email: 'nuevo@beerdex.app',
          username: 'NuevoVerificado',
          password: 'password123',
          acceptedLegalVersion: CURRENT_LEGAL_VERSION,
          isAdultConfirmed: true,
          verificationCode: wrongCode,
          verificationId: reqCode.body.verificationId,
        });
        expect(failRes.status).toBe(400);
      }

      const fifthFail = await request(app).post('/api/auth/register').send({
        email: 'nuevo@beerdex.app',
        username: 'NuevoVerificado',
        password: 'password123',
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        isAdultConfirmed: true,
        verificationCode: wrongCode,
        verificationId: reqCode.body.verificationId,
      });
      expect(fifthFail.status).toBe(429);

      // Solicitar un código nuevo y completar registro -> isVerificada = true
      const reqCode2 = await request(app)
        .post('/api/auth/register/request-code')
        .send({
          email: 'nuevo@beerdex.app',
          username: 'NuevoVerificado',
          password: 'password123',
          acceptedLegalVersion: CURRENT_LEGAL_VERSION,
          isAdultConfirmed: true,
        });
      expect(reqCode2.status).toBe(200);
      expect(sentEmails).toHaveLength(2);
      const secondCode = sentEmails[1].text.match(/\b(\d{4})\b/)![1];

      const regOk = await request(app).post('/api/auth/register').send({
        email: 'nuevo@beerdex.app',
        username: 'NuevoVerificado',
        password: 'password123',
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        isAdultConfirmed: true,
        verificationCode: secondCode,
        verificationId: reqCode2.body.verificationId,
      });
      expect(regOk.status).toBe(201);
      expect(regOk.body.user.isVerificada).toBe(true);
      expect(regOk.body.user.verificationDeadline).toBeNull();
      expect(regOk.body.user.verificationExpired).toBe(false);
    } finally {
      setEmailSenderForTest(null);
    }
  });

  it('3) Permite login sin código a cuentas previas sin verificar y permite registrar cervezas durante 1 mes de gracia', async () => {
    const db = getDb();
    const passwordHash = await hashPassword('password123');
    const in20Days = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);

    const [legacyUser] = await db
      .insert(schema.users)
      .values({
        email: 'legacy_grace@beerdex.app',
        username: 'LegacyGrace',
        passwordHash,
        chapasBackfilled: true,
        isVerificada: false,
        verificationDeadline: in20Days,
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        acceptedLegalAt: new Date(),
        isAdultConfirmed: true,
      })
      .returning();

    const loginRes = await request(app).post('/api/auth/login').send({
      username: 'LegacyGrace',
      password: 'password123',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.isVerificada).toBe(false);
    expect(loginRes.body.user.verificationExpired).toBe(false);
    expect(loginRes.body.user.verificationDaysLeft).toBeGreaterThanOrEqual(19);

    const token = loginRes.body.accessToken as string;
    const targetBeer = allBeers[0];

    const verifyRes = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: targetBeer.barcode, frameBase64: makeJpegBase64('grace-f') });
    expect(verifyRes.status).toBe(200);

    const regBeer = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${token}`)
      .send({
        beerId: targetBeer.id,
        rating: 4,
        photoBase64: makeJpegBase64('grace-p'),
        scanVerificationToken: verifyRes.body.scanVerificationToken,
      });
    expect(regBeer.status).toBe(201);

    await db.delete(schema.users).where(eq(schema.users.id, legacyUser.id));
  });

  it('4) Bloquea escaneo/registro en personal y Tabernas al pasar 1 mes sin verificar y desbloquea al verificar correo en Perfil', async () => {
    const db = getDb();
    const otherReg = await registerVerifiedTestUser({
      email: 'otro_ocupado@beerdex.app',
      username: 'OtroOcupado',
      password: 'password123',
    });
    expect(otherReg.status).toBe(201);
    const otherUserId = otherReg.body.user.id as string;

    const sentEmails: OutgoingEmailMessage[] = [];
    setEmailSenderForTest(async (mail) => {
      sentEmails.push(mail);
    });

    const passwordHash = await hashPassword('password123');
    const expiredDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [expiredUser] = await db
      .insert(schema.users)
      .values({
        email: 'expired_legacy@beerdex.app',
        username: 'ExpiredLegacy',
        passwordHash,
        chapas: 500,
        chapasBackfilled: true,
        isVerificada: false,
        verificationDeadline: expiredDate,
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        acceptedLegalAt: new Date(),
        isAdultConfirmed: true,
      })
      .returning();

    try {
      const loginRes = await request(app).post('/api/auth/login').send({
        username: 'ExpiredLegacy',
        password: 'password123',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.user.isVerificada).toBe(false);
      expect(loginRes.body.user.verificationExpired).toBe(true);
      const token = loginRes.body.accessToken as string;

      // Crear taberna para probar bloqueo en /api/tabernas/:id/scan también
      const tabRes = await request(app)
        .post('/api/tabernas')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Taberna Bloqueo', description: '', visibility: 'public', minBeers: 0 });
      expect(tabRes.status).toBe(201);
      const tabernaId = tabRes.body.taberna.id as string;

      const beerTarget = allBeers[1];

      const lookupBlocked = await request(app)
        .get(`/api/beers/barcode/${beerTarget.barcode}`)
        .set('Authorization', `Bearer ${token}`);
      expect(lookupBlocked.status).toBe(403);
      expect(lookupBlocked.body.emailVerificationRequired).toBe(true);
      expect(lookupBlocked.body.error).toBe(EMAIL_VERIFICATION_BLOCK_MESSAGE);

      const verifyScanBlocked = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: beerTarget.barcode, frameBase64: makeJpegBase64('exp-1') });
      expect(verifyScanBlocked.status).toBe(403);
      expect(verifyScanBlocked.body.emailVerificationRequired).toBe(true);
      expect(verifyScanBlocked.body.error).toBe(EMAIL_VERIFICATION_BLOCK_MESSAGE);

      const registerBlocked = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${token}`)
        .send({
          beerId: beerTarget.id,
          rating: 5,
          photoBase64: makeJpegBase64('exp-2'),
          scanVerificationToken: 'dummy',
        });
      expect(registerBlocked.status).toBe(403);
      expect(registerBlocked.body.emailVerificationRequired).toBe(true);

      const tabScanBlocked = await request(app)
        .post(`/api/tabernas/${tabernaId}/scan`)
        .set('Authorization', `Bearer ${token}`)
        .send({ code: beerTarget.barcode, frameBase64: makeJpegBase64('exp-3') });
      expect(tabScanBlocked.status).toBe(403);
      expect(tabScanBlocked.body.emailVerificationRequired).toBe(true);

      // No permite verificar con correo de otro usuario -> 409
      const dupReq = await request(app)
        .post('/api/me/email-verification/request')
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'otro_ocupado@beerdex.app' });
      expect(dupReq.status).toBe(409);

      // Verifica con nuevo correo propio desde Perfil -> pasa isVerificada a true y actualiza email
      const newEmail = 'expired_verified@beerdex.app';
      const reqVerif = await request(app)
        .post('/api/me/email-verification/request')
        .set('Authorization', `Bearer ${token}`)
        .send({ email: newEmail });
      expect(reqVerif.status).toBe(200);
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].from).toContain('beerdexoficial@gmail.com');
      expect(sentEmails[0].to).toBe(newEmail);

      const code = sentEmails[0].text.match(/\b(\d{4})\b/)![1];
      const confirmRes = await request(app)
        .post('/api/me/email-verification/confirm')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: newEmail,
          code,
          verificationId: reqVerif.body.verificationId,
        });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.user.email).toBe(newEmail);
      expect(confirmRes.body.user.isVerificada).toBe(true);
      expect(confirmRes.body.user.verificationExpired).toBe(false);
      expect(confirmRes.body.user.verificationDeadline).toBeNull();

      // Desbloqueado inmediatamente para escanear y registrar
      const verifyOk = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: beerTarget.barcode, frameBase64: makeJpegBase64('unblocked-f') });
      expect(verifyOk.status).toBe(200);

      const registerOk = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${token}`)
        .send({
          beerId: beerTarget.id,
          rating: 5,
          photoBase64: makeJpegBase64('unblocked-p'),
          scanVerificationToken: verifyOk.body.scanVerificationToken,
        });
      expect(registerOk.status).toBe(201);
    } finally {
      setEmailSenderForTest(null);
      await db.delete(schema.users).where(eq(schema.users.id, expiredUser.id));
      await db.delete(schema.users).where(eq(schema.users.id, otherUserId));
    }
  });

  it('5) Falla cerrado (503) en producción si Gmail/Resend no está configurado y protege envíos por IP', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;
    try {
      process.env.NODE_ENV = 'production';
      await expect(
        sendVerificationCodeEmail({
          to: 'prodcheck@beerdex.app',
          code: '1234',
          purpose: 'register',
        })
      ).rejects.toMatchObject({ status: 503 });

      process.env.VERCEL = '1';
      const fakeReq1 = {
        headers: {
          'cf-connecting-ip': '1.1.1.1',
          'x-vercel-forwarded-for': '203.0.113.10',
        },
      } as unknown as Request;
      const fakeReq2 = {
        headers: {
          'cf-connecting-ip': '9.9.9.9',
          'x-vercel-forwarded-for': '203.0.113.10',
        },
      } as unknown as Request;
      expect(extractClientIpKey(fakeReq1)).toBe(extractClientIpKey(fakeReq2));
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }

    const sendIp = '198.51.100.88';
    for (let i = 1; i <= 5; i += 1) {
      const r = await request(app)
        .post('/api/auth/register/request-code')
        .set('x-forwarded-for', sendIp)
        .set('x-enable-rate-limit-test', 'true')
        .send({
          email: `sendrl_${i}@beerdex.app`,
          username: `SendRl${i}`,
          password: 'password123',
          acceptedLegalVersion: CURRENT_LEGAL_VERSION,
          isAdultConfirmed: true,
        });
      expect(r.status).toBe(200);
    }
    const blockedSend = await request(app)
      .post('/api/auth/register/request-code')
      .set('x-forwarded-for', sendIp)
      .set('x-enable-rate-limit-test', 'true')
      .send({
        email: 'sendrl_6@beerdex.app',
        username: 'SendRl6',
        password: 'password123',
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        isAdultConfirmed: true,
      });
    expect(blockedSend.status).toBe(429);
    expect(blockedSend.body.rateLimited).toBe(true);
  });
});
