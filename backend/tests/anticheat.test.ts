import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_anticheat';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_anticheat';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import { setRuntimeBindings } from '../src/config/runtimeBindings';
import {
  parseGeminiAntiCheatResponse,
  setAntiCheatAdaptiveForTest,
  setAntiCheatEnabledForTest,
  setAntiCheatEvaluatorForTest,
  setAntiCheatStrictForTest,
} from '../src/services/antiCheatService';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

let seq = 0;
function uniqueJpeg(seed = 'ac'): string {
  seq += 1;
  const tag = Buffer.from(`${seed}-${seq}`);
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

describe('Anti-cheat Hardening Suite', () => {
  let tokenA = '';
  let userIdA = '';
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);

    const reg = await registerVerifiedTestUser({
      email: 'ac_tester@beerdex.app',
      username: 'AntiCheatTester',
      password: 'password123',
    });
    expect(reg.status).toBe(201);
    tokenA = reg.body.accessToken;
    userIdA = reg.body.user.id;
    await db
      .update(schema.users)
      .set({ chapas: 1000 })
      .where(eq(schema.users.id, userIdA));
  });

  afterAll(async () => {
    setAntiCheatEvaluatorForTest(null);
    setAntiCheatStrictForTest(null);
    setAntiCheatAdaptiveForTest(null);
    await closeDb();
  });

  it('1) Fail-closed: ante error de proveedor IA (429/500/timeout) devuelve 503 y nunca aprueba', async () => {
    setAntiCheatStrictForTest(true);
    setAntiCheatEvaluatorForTest(async () => {
      throw new Error('HTTP 429 Quota exceeded');
    });

    try {
      const res = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: allBeers[0].barcode, frameBase64: uniqueJpeg('fail-closed') });
      expect(res.status).toBe(503);
      expect(res.body.antiCheatUnavailable).toBe(true);
      expect(res.body.scanVerificationToken).toBeUndefined();
    } finally {
      setAntiCheatEvaluatorForTest(null);
      setAntiCheatStrictForTest(null);
    }
  });

  it('2) Magic bytes estrictos: rechaza payloads corruptos con cabecera image/jpeg falsificada (400)', async () => {
    const fakeJpeg = 'data:image/jpeg;base64,' + Buffer.from('NOT_A_REAL_JPEG_BYTES_12345').toString('base64');

    const badVerify = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: allBeers[0].barcode, frameBase64: fakeJpeg });
    expect(badVerify.status).toBe(400);

    const badRegister = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: allBeers[0].id,
        rating: 4,
        photoBase64: fakeJpeg,
      });
    expect(badRegister.status).toBe(400);
  });

  it('3) Bloquea tipo_detectado="otro" incluso cuando IA responde s=false', () => {
    const parsedOtro = parseGeminiAntiCheatResponse(
      JSON.stringify({ s: false, t: 'otro' })
    );
    expect(parsedOtro.allowed).toBe(false);
    expect(parsedOtro.es_pantalla).toBe(true);
    expect(parsedOtro.tipo_detectado).toBe('otro');

    const parsedBottle = parseGeminiAntiCheatResponse(
      JSON.stringify({ s: false, t: 'botella' })
    );
    expect(parsedBottle.allowed).toBe(true);
    expect(parsedBottle.es_pantalla).toBe(false);
  });

  it('4) Token obligatorio, vinculado a cerveza/marca y de un solo uso incluso bajo concurrencia', async () => {
    const beer1 = allBeers[0];
    const beerOther = allBeers.find((b) => b.brandId !== beer1.brandId)!;

    // Sin token -> 403
    const noToken = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ beerId: beer1.id, rating: 4, photoBase64: uniqueJpeg('no-tok') });
    expect(noToken.status).toBe(403);
    expect(noToken.body.scanTokenRequired).toBe(true);

    // Emitir token para beer1
    const vRes = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: beer1.barcode, frameBase64: uniqueJpeg('one-time') });
    expect(vRes.status).toBe(200);
    const tokenForBeer1 = vRes.body.scanVerificationToken as string;

    // Token personal NO sirve para beerOther -> 403
    const wrongBeerRes = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: beerOther.id,
        rating: 4,
        photoBase64: uniqueJpeg('wrong-beer'),
        scanVerificationToken: tokenForBeer1,
      });
    expect(wrongBeerRes.status).toBe(403);

    // Token personal NO sirve en /api/tabernas/:id/scan -> 403
    const tabRes = await request(app)
      .post('/api/tabernas')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Taberna AntiCheat Test', description: '', visibility: 'public', minBeers: 0 });
    expect(tabRes.status).toBe(201);
    const tid = tabRes.body.taberna.id as string;

    const crossPurpose = await request(app)
      .post(`/api/tabernas/${tid}/scan`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ beerId: beer1.id, scanVerificationToken: tokenForBeer1 });
    expect(crossPurpose.status).toBe(403);

    // Carrera concurrente con el mismo token y distinta foto para 2 endpoints/llamadas -> solo 1 se consume
    const sameBeerRace = await Promise.all([
      request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          beerId: beer1.id,
          rating: 5,
          photoBase64: uniqueJpeg('race-1'),
          scanVerificationToken: tokenForBeer1,
        }),
      request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          beerId: beer1.id,
          rating: 5,
          photoBase64: uniqueJpeg('race-2'),
          scanVerificationToken: tokenForBeer1,
        }),
    ]);
    const statuses = sameBeerRace.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect([403, 409]).toContain(statuses[1]);

    // Reutilizar el token después en otra cerveza -> 403
    const reuseRes = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: allBeers[1].id,
        rating: 4,
        photoBase64: uniqueJpeg('reuse-after'),
        scanVerificationToken: tokenForBeer1,
      });
    expect(reuseRes.status).toBe(403);
  });

  it('5) Deduplicación SHA-256: bloquea reutilizar la misma foto o el mismo frame entre cervezas distintas (409)', async () => {
    const beer2 = allBeers[2];
    const beer3 = allBeers[3];
    const sharedPhoto = uniqueJpeg('shared-photo');

    const v2 = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: beer2.barcode, frameBase64: uniqueJpeg('frame-b2') });
    expect(v2.status).toBe(200);

    const reg2 = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: beer2.id,
        rating: 4,
        photoBase64: sharedPhoto,
        scanVerificationToken: v2.body.scanVerificationToken,
      });
    expect(reg2.status).toBe(201);

    // Intentar reutilizar el mismo frame en otro código -> 409
    const reusedFrame = uniqueJpeg('shared-frame');
    const vf1 = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: beer3.barcode, frameBase64: reusedFrame });
    expect(vf1.status).toBe(200);

    const beer4 = allBeers[4];
    const vf2 = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: beer4.barcode, frameBase64: reusedFrame });
    expect(vf2.status).toBe(409);
    expect(vf2.body.duplicateFrame).toBe(true);

    // Intentar registrar beer3 con sharedPhoto -> 409 duplicatePhoto
    const reg3DupPhoto = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: beer3.id,
        rating: 4,
        photoBase64: sharedPhoto,
        scanVerificationToken: vf1.body.scanVerificationToken,
      });
    expect(reg3DupPhoto.status).toBe(409);
    expect(reg3DupPhoto.body.duplicatePhoto).toBe(true);
  });

  it('6) Paso 2 (/beers/register) valida con IA la foto si difiere del frame escaneado y bloquea pantalla (422)', async () => {
    const beer5 = allBeers[5];
    let mode: 'ok' | 'screen' = 'ok';
    setAntiCheatEvaluatorForTest(async () =>
      mode === 'ok'
        ? { allowed: true, es_pantalla: false, tipo_detectado: 'lata', confianza: 0.99, motivo: 'OK' }
        : { allowed: false, es_pantalla: true, tipo_detectado: 'pantalla', confianza: 0.99, motivo: 'Pantalla en paso 2' }
    );

    try {
      const v5 = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: beer5.barcode, frameBase64: uniqueJpeg('step1-ok') });
      expect(v5.status).toBe(200);

      mode = 'screen';
      const r5 = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          beerId: beer5.id,
          rating: 4,
          photoBase64: uniqueJpeg('step2-bad'),
          scanVerificationToken: v5.body.scanVerificationToken,
        });
      expect(r5.status).toBe(422);
      expect(r5.body.antiCheatBlocked).toBe(true);
    } finally {
      setAntiCheatEvaluatorForTest(null);
    }
  });

  it('7) Bloquea bypass en /tabernas/:id/scan al enviar { beerId } sin frameBase64 ni token (400)', async () => {
    const db = getDb();
    const [tab] = await db
      .select({ id: schema.tabernas.id })
      .from(schema.tabernas)
      .where(eq(schema.tabernas.leaderId, userIdA));
    expect(tab).toBeDefined();

    const bypassRes = await request(app)
      .post(`/api/tabernas/${tab.id}/scan`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ beerId: allBeers[6].id });
    expect(bypassRes.status).toBe(400);
    expect(bypassRes.body.frameRequired).toBe(true);
  });

  it('8) Rate limit persistente en PostgreSQL bloquea ráfagas en registro de cervezas, altas de cuenta y tabernas (429)', async () => {
    const db = getDb();
    const rlUserReg = await registerVerifiedTestUser({
      email: 'rl_user@beerdex.app',
      username: 'RateLimitUser',
      password: 'password123',
    });
    expect(rlUserReg.status).toBe(201);
    const rlToken = rlUserReg.body.accessToken as string;
    const rlUserId = rlUserReg.body.user.id as string;
    await db
      .update(schema.users)
      .set({ chapas: 1000 })
      .where(eq(schema.users.id, rlUserId));

    // A) Límite 5 registros de cerveza cada 10 min -> el 6.º devuelve 429
    for (let i = 10; i < 15; i += 1) {
      const b = allBeers[i];
      const v = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${rlToken}`)
        .send({ code: b.barcode, frameBase64: uniqueJpeg('rl-v') });
      expect(v.status).toBe(200);
      const r = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${rlToken}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({
          beerId: b.id,
          rating: 4,
          photoBase64: uniqueJpeg('rl-p'),
          scanVerificationToken: v.body.scanVerificationToken,
        });
      expect(r.status).toBe(201);
    }

    const v6 = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${rlToken}`)
      .send({ code: allBeers[15].barcode, frameBase64: uniqueJpeg('rl-v6') });
    expect(v6.status).toBe(200);
    const blocked6 = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${rlToken}`)
      .set('x-enable-rate-limit-test', 'true')
      .send({
        beerId: allBeers[15].id,
        rating: 4,
        photoBase64: uniqueJpeg('rl-p6'),
        scanVerificationToken: v6.body.scanVerificationToken,
      });
    expect(blocked6.status).toBe(429);
    expect(blocked6.body.rateLimited).toBe(true);

    // B) Límite 2 Tabernas cada 24h -> la 3.ª devuelve 429
    for (let i = 1; i <= 2; i += 1) {
      const tRes = await request(app)
        .post('/api/tabernas')
        .set('Authorization', `Bearer ${rlToken}`)
        .set('x-enable-rate-limit-test', 'true')
        .send({ name: `RL Taberna ${i}`, description: '', visibility: 'public', minBeers: 0 });
      expect(tRes.status).toBe(201);
    }
    const t3 = await request(app)
      .post('/api/tabernas')
      .set('Authorization', `Bearer ${rlToken}`)
      .set('x-enable-rate-limit-test', 'true')
      .send({ name: 'RL Taberna 3', description: '', visibility: 'public', minBeers: 0 });
    expect(t3.status).toBe(429);

    // C) Límite 5 altas de cuenta por IP/1h -> la 6.ª devuelve 429
    const testIp = '198.51.100.77';
    for (let i = 1; i <= 5; i += 1) {
      const aRes = await registerVerifiedTestUser({
        email: `rl_ip_${i}@beerdex.app`,
        username: `RlIpUser${i}`,
        password: 'password123',
        headers: {
          'x-forwarded-for': testIp,
          'x-enable-rate-limit-test': 'true',
        },
      });
      expect(aRes.status).toBe(201);
    }
    const a6 = await registerVerifiedTestUser({
      email: 'rl_ip_6@beerdex.app',
      username: 'RlIpUser6',
      password: 'password123',
      headers: {
        'x-forwarded-for': testIp,
        'x-enable-rate-limit-test': 'true',
      },
    });
    expect(a6.status).toBe(429);
    expect(a6.body.rateLimited).toBe(true);
  });

  it('9) ANTI_CHEAT_ENABLED=false omite llamadas IA manteniendo tokens, magic bytes y deduplicación SHA-256', async () => {
    let aiCalls = 0;
    setAntiCheatEnabledForTest(false);
    setAntiCheatEvaluatorForTest(async () => {
      aiCalls += 1;
      return {
        allowed: false,
        es_pantalla: true,
        tipo_detectado: 'pantalla',
        confianza: 0.99,
        motivo: 'No debe ejecutarse con ANTI_CHEAT_ENABLED=false',
      };
    });

    try {
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.antiCheat).toBe('disabled');
      expect(healthRes.body.antiCheatEnabled).toBe(false);

      const beer = allBeers[16];
      // Magic bytes inválidos siguen bloqueados incluso con IA apagada
      const badImg = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: beer.barcode, frameBase64: 'data:image/jpeg;base64,bm90LWpwZWc=' });
      expect(badImg.status).toBe(400);

      // Escaneo en vivo válido emite token sin llamar al proveedor IA
      const verify = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: beer.barcode, frameBase64: uniqueJpeg('ia-off-v') });
      expect(verify.status).toBe(200);
      expect(verify.body.antiCheat.skipped).toBe(true);
      expect(verify.body.scanVerificationToken).toBeTruthy();
      expect(aiCalls).toBe(0);

      // Sin token sigue bloqueado (403)
      const noTok = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          beerId: beer.id,
          rating: 4,
          photoBase64: uniqueJpeg('ia-off-p-notok'),
        });
      expect(noTok.status).toBe(403);

      // Con token válido registra correctamente sin llamar a IA
      const reg = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          beerId: beer.id,
          rating: 5,
          photoBase64: uniqueJpeg('ia-off-p'),
          scanVerificationToken: verify.body.scanVerificationToken,
        });
      expect(reg.status).toBe(201);
      expect(aiCalls).toBe(0);
    } finally {
      setAntiCheatEnabledForTest(null);
      setAntiCheatEvaluatorForTest(async () => ({
        allowed: true,
        es_pantalla: false,
        tipo_detectado: 'botella',
        confianza: 0.96,
        motivo: 'Botella real',
      }));
    }
  });

  it('10) POST /api/beers/register libera el scanVerificationToken si falla uploadBeerPhoto (503) permitiendo reintento válido', async () => {
    const beer = allBeers[17];
    const verify = await request(app)
      .post('/api/beers/verify-scan')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: beer.barcode, frameBase64: uniqueJpeg('rollback-v') });
    expect(verify.status).toBe(200);
    const token = verify.body.scanVerificationToken as string;

    // Simular fallo de B2 -> 503 storageUnavailable
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'B2 down',
    } as Response);
    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        B2_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
        B2_BUCKET: 'beerdex-photos',
        B2_KEY_ID: 'k',
        B2_APPLICATION_KEY: 's',
      }),
    });

    const photo = uniqueJpeg('rollback-p');
    const failedReg = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: beer.id,
        rating: 4,
        photoBase64: photo,
        scanVerificationToken: token,
      });
    expect(failedReg.status).toBe(503);
    expect(failedReg.body.storageUnavailable).toBe(true);

    // Restaurar almacenamiento local y reintentar con EL MISMO token -> debe funcionar (201)
    fetchSpy.mockRestore();
    setRuntimeBindings(null);

    const retryReg = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        beerId: beer.id,
        rating: 4,
        photoBase64: photo,
        scanVerificationToken: token,
      });
    expect(retryReg.status).toBe(201);
  });
});
