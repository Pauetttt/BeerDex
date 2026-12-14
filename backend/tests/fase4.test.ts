import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_f4';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_f4';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { isValidEan13, seedDatabase } from '../src/db/seedData';
import { setAntiCheatEvaluatorForTest } from '../src/services/antiCheatService';
import { buildRecoveryEmailHtml, escapeHtml } from '../src/services/emailService';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

const TINY_JPEG_BASE64 =
  'data:image/jpeg;base64,' +
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString(
    'base64'
  );

let uniqueF4ImgSeq = 0;
function makeUniqueF4Jpeg(seed = 'f4'): string {
  uniqueF4ImgSeq += 1;
  const marker = Buffer.from(`${seed}-${uniqueF4ImgSeq}`);
  return (
    'data:image/jpeg;base64,' +
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from([0xff, 0xfe, 0x00, marker.length + 2]),
      marker,
      Buffer.from([0xff, 0xd9]),
    ]).toString('base64')
  );
}

async function getScanTokenF4(token: string, barcode: string): Promise<string> {
  const res = await request(app)
    .post('/api/beers/verify-scan')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: barcode, frameBase64: makeUniqueF4Jpeg('f4-scan') });
  expect(res.status).toBe(200);
  expect(res.body.scanVerificationToken).toBeTypeOf('string');
  return res.body.scanVerificationToken as string;
}

describe('BeerDex Fase 4 — Atlas, Stats, Social Feed, QR, Muro, Push, Offline y Admin', () => {
  let adminToken = '';
  let adminId = '';
  let adminInviteCode = '';

  let userToken = '';
  let userId = '';

  let strangerToken = '';
  let strangerId = '';

  let allBeers: Array<typeof schema.beers.$inferSelect> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);

    const regA = await registerVerifiedTestUser({
      email: 'f4_admin@beerdex.app',
      username: 'Fase4Admin',
      password: 'password123',
    });
    expect(regA.status).toBe(201);
    adminToken = regA.body.accessToken;
    adminId = regA.body.user.id;
    adminInviteCode = regA.body.user.friendInviteCode;
    expect(adminInviteCode).toBeTruthy();

    await db
      .update(schema.users)
      .set({ isAdmin: true, chapas: 500 })
      .where(eq(schema.users.id, adminId));

    const regB = await registerVerifiedTestUser({
      email: 'f4_user@beerdex.app',
      username: 'Fase4Colega',
      password: 'password123',
    });
    expect(regB.status).toBe(201);
    userToken = regB.body.accessToken;
    userId = regB.body.user.id;
    await db.update(schema.users).set({ chapas: 500 }).where(eq(schema.users.id, userId));

    const regC = await registerVerifiedTestUser({
      email: 'f4_stranger@beerdex.app',
      username: 'Fase4Extrano',
      password: 'password123',
    });
    expect(regC.status).toBe(201);
    strangerToken = regC.body.accessToken;
    strangerId = regC.body.user.id;
  });

  afterAll(async () => {
    setAntiCheatEvaluatorForTest(null);
    await closeDb();
  });

  it('Bloque 1: expone country/abv bloqueados, guarda y edita notas de cata y sirve atlas/stats/highlights', async () => {
    const beer1 = allBeers[0];
    expect(beer1).toBeTruthy();

    // 1) Locked beer incluye country & abv pero oculta shortHistory & communityRating
    const dexBefore = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dexBefore.status).toBe(200);
    const lockedBeer = dexBefore.body.brands
      .flatMap((b: { beers: Array<Record<string, unknown>> }) => b.beers)
      .find((x: Record<string, unknown>) => x.id === beer1.id);
    expect(lockedBeer.unlocked).toBe(false);
    expect(typeof lockedBeer.country).toBe('string');
    expect(typeof lockedBeer.abv).toBe('number');
    expect(lockedBeer.shortHistory).toBeUndefined();
    expect(lockedBeer.communityRating).toBeUndefined();

    // 2) Registrar con nota de cata
    const tok1 = await getScanTokenF4(adminToken, beer1.barcode);
    const regRes = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        beerId: beer1.id,
        rating: 5,
        tastingNotes: 'Muy fresca, espuma densa y final amargo.',
        photoBase64: makeUniqueF4Jpeg('b1'),
        scanVerificationToken: tok1,
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.userBeer.tastingNotes).toBe('Muy fresca, espuma densa y final amargo.');

    // 3) Actualizar y limpiar nota + validar límite 280 chars
    const overLimit = await request(app)
      .patch(`/api/beerdex/${beer1.id}/note`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tastingNotes: 'a'.repeat(285) });
    expect(overLimit.status).toBe(400);

    const updNote = await request(app)
      .patch(`/api/beerdex/${beer1.id}/note`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tastingNotes: 'Cata actualizada: excelente equilibrio.' });
    expect(updNote.status).toBe(200);
    expect(updNote.body.tastingNotes).toBe('Cata actualizada: excelente equilibrio.');

    const clearNote = await request(app)
      .patch(`/api/beerdex/${beer1.id}/note`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tastingNotes: null });
    expect(clearNote.status).toBe(200);
    expect(clearNote.body.tastingNotes).toBeNull();

    // 4) Atlas Cervecero
    const atlasRes = await request(app)
      .get('/api/beerdex/atlas')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(atlasRes.status).toBe(200);
    expect(atlasRes.body.summary.countriesTotal).toBeGreaterThanOrEqual(20);
    expect(atlasRes.body.summary.countriesVisitedCount).toBeGreaterThanOrEqual(1);
    const matchingCountry = atlasRes.body.countries.find(
      (c: { country: string }) => c.country === beer1.country
    );
    expect(matchingCountry.registeredCount).toBeGreaterThanOrEqual(1);

    // 5) Stats y Highlights
    const [statsRes, highlightsRes] = await Promise.all([
      request(app).get('/api/me/stats').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/me/highlights').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.totalRegistered).toBe(1);
    expect(statsRes.body.averageRating).toBe(5);
    expect(Array.isArray(statsRes.body.monthlyActivity)).toBe(true);
    expect(statsRes.body.monthlyActivity.length).toBe(6);

    expect(highlightsRes.status).toBe(200);
    expect(highlightsRes.body.nextConquest).toBeTruthy();

    // Usuario sin logros desbloqueados: tanto nextConquest como closestAchievement deben priorizar «Primer Sorbo»
    const freshHighlightsRes = await request(app)
      .get('/api/me/highlights')
      .set('Authorization', `Bearer ${userToken}`);
    expect(freshHighlightsRes.status).toBe(200);
    expect(freshHighlightsRes.body.nextConquest?.achievementId).toBe(1);
    expect(freshHighlightsRes.body.closestAchievement?.id).toBe(1);
    expect(freshHighlightsRes.body.closestAchievement?.name).toBe('Primer Sorbo');
  });

  it('Bloque 2: QR amistad, Feed de actividad + Brindis, Taberna privada vía QR + Muro + Rate limit y Web Push', async () => {
    // 1) Invitación de amistad QR + regeneración
    const previewRes = await request(app)
      .get(`/api/invites/friend/${adminInviteCode}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.relationshipStatus).toBe('none');

    const acceptRes = await request(app)
      .post(`/api/invites/friend/${adminInviteCode}/accept`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.ok).toBe(true);

    const regenFriend = await request(app)
      .post('/api/me/invite-code/regenerate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(regenFriend.status).toBe(200);
    expect(regenFriend.body.friendInviteCode).toBeTruthy();
    expect(regenFriend.body.friendInviteCode).not.toBe(adminInviteCode);

    const oldPreview = await request(app)
      .get(`/api/invites/friend/${adminInviteCode}`)
      .set('Authorization', `Bearer ${strangerToken}`);
    expect(oldPreview.status).toBe(404);

    // 2) Actividad y Brindis con aislamiento de privacidad
    const beerB = allBeers[1];
    const tokB = await getScanTokenF4(userToken, beerB.barcode);
    const regB = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        beerId: beerB.id,
        rating: 5,
        photoBase64: makeUniqueF4Jpeg('b2'),
        scanVerificationToken: tokB,
      });
    expect(regB.status).toBe(201);

    const feedA = await request(app)
      .get('/api/feed?scope=friends')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(feedA.status).toBe(200);
    const friendEvent = feedA.body.items.find(
      (ev: { actor: { id: string }; eventType: string }) =>
        ev.actor.id === userId && ev.eventType === 'beer_five_star'
    );
    expect(friendEvent).toBeTruthy();

    // El extraño no debe ver eventos de Fase4Colega
    const feedStranger = await request(app)
      .get('/api/feed?scope=friends')
      .set('Authorization', `Bearer ${strangerToken}`);
    expect(feedStranger.status).toBe(200);
    expect(
      feedStranger.body.items.some((ev: { actor: { id: string } }) => ev.actor.id === userId)
    ).toBe(false);

    // Stranger no puede brindar al evento de B
    const strangerCheer = await request(app)
      .post(`/api/feed/${friendEvent.id}/cheer`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ reaction: 'beer' });
    expect(strangerCheer.status).toBe(403);

    // Amigo A brinda con 'fire', luego desmarca con 'fire'
    const cheerOn = await request(app)
      .post(`/api/feed/${friendEvent.id}/cheer`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reaction: 'fire' });
    expect(cheerOn.status).toBe(200);
    expect(cheerOn.body.cheered).toBe(true);
    expect(cheerOn.body.cheersCount).toBe(1);

    const cheerOff = await request(app)
      .post(`/api/feed/${friendEvent.id}/cheer`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reaction: 'fire' });
    expect(cheerOff.status).toBe(200);
    expect(cheerOff.body.cheered).toBe(false);
    expect(cheerOff.body.cheersCount).toBe(0);

    // 3) Taberna privada unida por QR + Muro + Pin + Rate Limit
    const createTab = await request(app)
      .post('/api/tabernas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Logia Secreta Fase4',
        description: 'Taberna privada para pruebas QR',
        visibility: 'private',
        minBeers: 0,
      });
    expect(createTab.status).toBe(201);
    const tabernaId = createTab.body.taberna.id as string;
    const tabernaInviteCode = createTab.body.taberna.inviteCode as string;
    expect(tabernaInviteCode).toBeTruthy();

    // B entra directamente a Taberna privada usando el enlace QR
    const joinTab = await request(app)
      .post(`/api/invites/taberna/${tabernaInviteCode}/join`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(joinTab.status).toBe(200);
    expect(joinTab.body.joined).toBe(true);

    // C (no miembro) no puede leer ni publicar en el muro
    const cWall = await request(app)
      .get(`/api/tabernas/${tabernaId}/messages`)
      .set('Authorization', `Bearer ${strangerToken}`);
    expect(cWall.status).toBe(403);

    // B publica mensaje, líder A lo fija, y probamos rate limit (10/5m -> 11º da 429)
    const msg1 = await request(app)
      .post(`/api/tabernas/${tabernaId}/messages`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ message: '¡Primera ronda de prueba en el muro!' });
    expect(msg1.status).toBe(201);
    const msgId = msg1.body.message.id as number;

    const pinRes = await request(app)
      .patch(`/api/tabernas/${tabernaId}/messages/${msgId}/pin`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.pinned).toBe(true);

    for (let i = 2; i <= 10; i += 1) {
      const mRes = await request(app)
        .post(`/api/tabernas/${tabernaId}/messages`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ message: `Mensaje ${i}` });
      expect(mRes.status).toBe(201);
    }
    const rateLimited = await request(app)
      .post(`/api/tabernas/${tabernaId}/messages`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ message: 'Mensaje 11 rate limit' });
    expect(rateLimited.status).toBe(429);

    // 4) Push endpoints
    const vapidRes = await request(app)
      .get('/api/push/vapid-key')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(vapidRes.status).toBe(200);

    const subRes = await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        endpoint: 'https://fcm.googleapis.com/fcm/send/fase4-test',
        keys: {
          p256dh: 'BOr7fakeKeyBase64ValueForTesting123456',
          auth: 'fakeAuthSecret12',
        },
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.pushEnabled).toBe(true);

    const prefOff = await request(app)
      .patch('/api/me/push-preferences')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ pushEnabled: false });
    expect(prefOff.status).toBe(200);
    expect(prefOff.body.pushEnabled).toBe(false);

    const unsubRes = await request(app)
      .delete('/api/push/subscribe')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/fase4-test' });
    expect(unsubRes.status).toBe(200);
  });

  it('Bloque 3: idempotencia offline (clientRequestId + capturedAt) y Moderación Admin de sugerencias', async () => {
    const db = getDb();
    const beerOffline = allBeers[2];
    const captured24hAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [beforeUser] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, adminId));

    const tokOffline = await getScanTokenF4(adminToken, beerOffline.barcode);
    const offlinePhoto = makeUniqueF4Jpeg('offline-photo');
    const firstOffline = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        beerId: beerOffline.id,
        rating: 4,
        clientRequestId: 'offline-uuid-f4-001',
        capturedAt: captured24hAgo,
        photoBase64: offlinePhoto,
        scanVerificationToken: tokOffline,
      });
    expect(firstOffline.status).toBe(201);
    const earnedFirst = firstOffline.body.chapasEarned as number;
    expect(Math.abs(new Date(firstOffline.body.userBeer.registeredAt).getTime() - new Date(captured24hAgo).getTime())).toBeLessThan(
      5000
    );

    // Reintento idempotente con mismo clientRequestId no duplica registro ni Chapas
    const replayOffline = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        beerId: beerOffline.id,
        rating: 4,
        clientRequestId: 'offline-uuid-f4-001',
        capturedAt: captured24hAgo,
        photoBase64: offlinePhoto,
        scanVerificationToken: tokOffline,
      });
    expect(replayOffline.status).toBe(200);
    expect(replayOffline.body.idempotentReplay).toBe(true);
    expect(replayOffline.body.chapasEarned).toBe(0);

    const [afterUser] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, adminId));
    expect(afterUser.chapas).toBe(beforeUser.chapas + earnedFirst);

    // capturedAt demasiado antiguo (> 7 días) se ajusta a ahora
    const beerTooOld = allBeers[3];
    const tokTooOld = await getScanTokenF4(adminToken, beerTooOld.barcode);
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const clampedRes = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        beerId: beerTooOld.id,
        rating: 4,
        capturedAt: tenDaysAgo,
        photoBase64: makeUniqueF4Jpeg('too-old'),
        scanVerificationToken: tokTooOld,
      });
    expect(clampedRes.status).toBe(201);
    expect(Date.now() - new Date(clampedRes.body.userBeer.registeredAt).getTime()).toBeLessThan(60_000);

    // Sugerencias de códigos de barras + Moderación Admin
    const eanAttach = '8499990000015';
    const eanCreate = '8499990000022';
    const eanReject = '8499990000039';
    expect(isValidEan13(eanAttach)).toBe(true);
    expect(isValidEan13(eanCreate)).toBe(true);
    expect(isValidEan13(eanReject)).toBe(true);

    const [s1, s2, s3] = await Promise.all([
      request(app).post('/api/beers/suggestions').set('Authorization', `Bearer ${userToken}`).send({
        barcode: eanAttach,
        brandName: 'Marca Pack',
        beerName: 'Pack Lata Test',
        format: 'lata',
      }),
      request(app).post('/api/beers/suggestions').set('Authorization', `Bearer ${userToken}`).send({
        barcode: eanCreate,
        brandName: 'Cervecera Nueva F4',
        beerName: 'IPA Experimental F4',
        format: 'botellin',
      }),
      request(app).post('/api/beers/suggestions').set('Authorization', `Bearer ${userToken}`).send({
        barcode: eanReject,
        brandName: 'Marca Duplicada',
        beerName: 'No válida',
        format: 'litrona',
      }),
    ]);
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    expect(s3.status).toBe(201);

    const id1 = s1.body.suggestion.id as string;
    const id2 = s2.body.suggestion.id as string;
    const id3 = s3.body.suggestion.id as string;

    // Usuario normal recibe 403 en endpoints Admin
    const nonAdminList = await request(app)
      .get('/api/admin/suggestions')
      .set('Authorization', `Bearer ${userToken}`);
    expect(nonAdminList.status).toBe(403);

    const [bBefore] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, userId));

    // Aprobar #1 en modo attach_to_beer
    const approveAttach = await request(app)
      .post(`/api/admin/suggestions/${id1}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'attach_to_beer',
        targetBeerId: allBeers[0].id,
        isPack: true,
        adminNotes: 'Añadido como EAN de pack',
      });
    expect(approveAttach.status).toBe(200);
    expect(approveAttach.body.rewardChapas).toBe(50);

    // El nuevo EAN extra ya resuelve al instante en /api/barcode/:code
    const lookupExtra = await request(app)
      .get(`/api/beers/barcode/${eanAttach}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(lookupExtra.status).toBe(200);
    expect(lookupExtra.body.beer.id).toBe(allBeers[0].id);

    // Aprobar #2 en modo create_beer
    const shortHistory =
      'Cerveza artesanal de perfil lupulado y notas cítricas elaborada especialmente para validar altas dinámicas desde moderación admin.';
    expect(shortHistory.length).toBeGreaterThanOrEqual(120);
    expect(shortHistory.length).toBeLessThanOrEqual(150);

    const approveCreate = await request(app)
      .post(`/api/admin/suggestions/${id2}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'create_beer',
        brandName: 'Cervecera Nueva F4',
        beerName: 'IPA Experimental F4',
        format: 'botellin',
        style: 'IPA',
        abv: 6.2,
        country: 'España',
        shortHistory,
      });
    expect(approveCreate.status).toBe(200);

    const lookupCreated = await request(app)
      .get(`/api/beers/barcode/${eanCreate}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(lookupCreated.status).toBe(200);
    expect(lookupCreated.body.beer.name).toBe('IPA Experimental F4');

    // Rechazar #3 sin dar Chapas
    const rejectRes = await request(app)
      .post(`/api/admin/suggestions/${id3}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminNotes: 'Foto borrosa / EAN incorrecto' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.suggestion.status).toBe('rejected');

    const [bAfter] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    expect(bAfter.chapas).toBe(bBefore.chapas + 100); // +50 por s1 + 50 por s2 + 0 por s3
  });

  it('escapa HTML en correos de recuperación para prevenir inyección', () => {
    expect(escapeHtml(`<script>alert("xss")</script>'&`)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&#39;&amp;'
    );
    const html = buildRecoveryEmailHtml({
      username: '<script>alert("xss")</script>',
      resetCode: '123&<>456',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).toContain('123&amp;&lt;&gt;456');
  });
});
