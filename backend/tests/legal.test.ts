import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.JWT_SECRET = 'test_jwt_secret_legal_1234567890';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_legal_1234567890';
process.env.NODE_ENV = 'test';
process.env.EMAIL_VERIFICATION_DEV_BYPASS = 'true';

import { app } from '../src/app';
import { CURRENT_LEGAL_VERSION } from '../src/config/legalPolicies';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { hashPassword } from '../src/utils/password';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

describe('Legal Policies & Mandatory Acceptance Gate Suite', () => {
  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
  });

  afterAll(async () => {
    await closeDb();
  });

  it('1) GET /api/legal/policies es público y expone Privacidad, Términos (+18) y Seguridad', async () => {
    const res = await request(app).get('/api/legal/policies');
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(CURRENT_LEGAL_VERSION);
    expect(res.body.contactEmail).toBe('beerdexoficial@gmail.com');
    expect(Array.isArray(res.body.policies)).toBe(true);
    const ids = res.body.policies.map((p: { id: string }) => p.id);
    expect(ids).toEqual(['privacy', 'terms', 'security']);
  });

  it('2) Rechaza registro sin aceptar políticas vigentes o sin confirmar +18 (400)', async () => {
    const resMissing = await request(app).post('/api/auth/register/request-code').send({
      email: 'sin_legal@beerdex.app',
      username: 'SinLegalUser',
      password: 'password123',
    });
    expect(resMissing.status).toBe(400);

    const resMinor = await request(app).post('/api/auth/register/request-code').send({
      email: 'menor@beerdex.app',
      username: 'MenorUser',
      password: 'password123',
      acceptedLegalVersion: CURRENT_LEGAL_VERSION,
      isAdultConfirmed: false,
    });
    expect(resMinor.status).toBe(400);

    const resWrongVer = await request(app).post('/api/auth/register/request-code').send({
      email: 'oldver@beerdex.app',
      username: 'OldVerUser',
      password: 'password123',
      acceptedLegalVersion: '2020-01-old',
      isAdultConfirmed: true,
    });
    expect(resWrongVer.status).toBe(400);
  });

  it('3) Usuario recién registrado guarda acceptedLegalVersion y puede usar la app', async () => {
    const reg = await registerVerifiedTestUser({
      email: 'legal_ok@beerdex.app',
      username: 'LegalOkUser',
      password: 'password123',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.acceptedLegalVersion).toBe(CURRENT_LEGAL_VERSION);
    expect(reg.body.user.isAdultConfirmed).toBe(true);
    expect(reg.body.user.legalAcceptanceRequired).toBe(false);

    const token = reg.body.accessToken as string;
    const beerdexRes = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${token}`);
    expect(beerdexRes.status).toBe(200);
  });

  it('4) Usuario existente sin políticas aceptadas queda bloqueado con 451 hasta aceptar en POST /api/me/accept-legal', async () => {
    const db = getDb();
    const passwordHash = await hashPassword('password123');
    const [legacy] = await db
      .insert(schema.users)
      .values({
        email: 'legacy_nolegal@beerdex.app',
        username: 'LegacyNoLegal',
        passwordHash,
        chapasBackfilled: true,
        isVerificada: true,
      })
      .returning();

    const loginRes = await request(app).post('/api/auth/login').send({
      username: 'LegacyNoLegal',
      password: 'password123',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.legalAcceptanceRequired).toBe(true);
    expect(loginRes.body.user.acceptedLegalVersion).toBeNull();
    const token = loginRes.body.accessToken as string;

    // GET /api/me sigue accesible para mostrar el gate
    const meRes = await request(app).get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.legalAcceptanceRequired).toBe(true);

    // Rutas funcionales bloqueadas con 451
    const beerdexBlocked = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${token}`);
    expect(beerdexBlocked.status).toBe(451);
    expect(beerdexBlocked.body.legalAcceptanceRequired).toBe(true);

    const friendsBlocked = await request(app)
      .get('/api/friends')
      .set('Authorization', `Bearer ${token}`);
    expect(friendsBlocked.status).toBe(451);

    // Rechaza aceptación sin confirmar +18
    const badAccept = await request(app)
      .post('/api/me/accept-legal')
      .set('Authorization', `Bearer ${token}`)
      .send({ version: CURRENT_LEGAL_VERSION, isAdultConfirmed: false });
    expect(badAccept.status).toBe(400);

    // Acepta políticas vigentes
    const acceptRes = await request(app)
      .post('/api/me/accept-legal')
      .set('Authorization', `Bearer ${token}`)
      .send({ version: CURRENT_LEGAL_VERSION, isAdultConfirmed: true });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.ok).toBe(true);
    expect(acceptRes.body.user.legalAcceptanceRequired).toBe(false);
    expect(acceptRes.body.user.acceptedLegalVersion).toBe(CURRENT_LEGAL_VERSION);

    // Rutas funcionales ahora desbloqueadas
    const beerdexOk = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${token}`);
    expect(beerdexOk.status).toBe(200);

    await db.delete(schema.users).where(eq(schema.users.id, legacy.id));
  });

  it('5) Usuario sin aceptar políticas conserva derecho RGPD a eliminar su cuenta (DELETE /api/me)', async () => {
    const db = getDb();
    const passwordHash = await hashPassword('password123');
    await db.insert(schema.users).values({
      email: 'delete_nolegal@beerdex.app',
      username: 'DeleteNoLegal',
      passwordHash,
      chapasBackfilled: true,
      isVerificada: true,
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      username: 'DeleteNoLegal',
      password: 'password123',
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.accessToken as string;

    const delRes = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'password123' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.ok).toBe(true);
  });
});
