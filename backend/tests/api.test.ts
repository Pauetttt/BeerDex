import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, lte, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Configurar BD en memoria antes de importar app/env
process.env.DATABASE_URL = 'pglite://memory';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_access_secret_key_min_32_chars_api';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_min_32_chars_api';

import { app } from '../src/app';
import { env } from '../src/config/env';
import { AiBindingLike, R2BucketLike, setRuntimeBindings } from '../src/config/runtimeBindings';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { importCatalogEntries, parseCatalogCsv } from '../src/db/importCatalog';
import {
  ACHIEVEMENTS_SEED,
  BARCODE_TO_BEER_NAME,
  BRANDS_SEED,
  EXTRA_BARCODE_TO_BEER_NAME,
  isValidEan,
  isValidEan8,
  isValidEan13,
  seedDatabase,
  TOTAL_SEEDED_BEERS,
} from '../src/db/seedData';
import {
  parseGeminiAntiCheatResponse,
  setAntiCheatAdaptiveForTest,
  setAntiCheatEvaluatorForTest,
  setAntiCheatRandomForTest,
  verifyBeerFrameWithGemini,
} from '../src/services/antiCheatService';
import { backfillUserChapasIfNeeded } from '../src/services/profileService';
import { resolveFromOpenFoodFacts } from '../src/services/barcodeService';
import { deleteStoredPhoto, uploadBeerPhoto } from '../src/services/storageService';
import { mapOffProductToCsvRow } from '../src/scripts/lookupOpenFoodFacts';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

const TINY_JPEG_BASE64 =
  'data:image/jpeg;base64,' +
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString(
    'base64'
  );

let uniqueImgSeq = 0;
function makeUniqueJpegBase64(seed = 'api'): string {
  uniqueImgSeq += 1;
  const marker = Buffer.from(`${seed}-${uniqueImgSeq}`);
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

function makePaddedJpegBase64(seed = 'pad'): string {
  uniqueImgSeq += 1;
  const tag = Buffer.from(`${seed}-${uniqueImgSeq}`);
  const payload = Buffer.concat([tag, Buffer.alloc(1040, 0x20)]);
  const len = payload.length + 2;
  return (
    'data:image/jpeg;base64,' +
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from([0xff, 0xfe, (len >> 8) & 0xff, len & 0xff]),
      payload,
      Buffer.from([0xff, 0xd9]),
    ]).toString('base64')
  );
}

async function getScanToken(
  token: string,
  barcode: string,
  frameBase64?: string
): Promise<string> {
  const res = await request(app)
    .post('/api/beers/verify-scan')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: barcode, frameBase64: frameBase64 ?? makeUniqueJpegBase64('scan') });
  expect(res.status).toBe(200);
  expect(res.body.scanVerificationToken).toBeTypeOf('string');
  return res.body.scanVerificationToken as string;
}

const createdLocalUploads: string[] = [];

function trackUploadUrl(url: string | undefined): void {
  if (url && url.startsWith('/uploads/')) {
    createdLocalUploads.push(path.resolve(__dirname, '..', `.${url}`));
  }
}

describe('BeerDex Backend API & Achievement Engine', () => {
  let accessTokenA = '';
  let refreshTokenA = '';
  let userIdA = '';

  let accessTokenB = '';
  let userIdB = '';

  let estrellaBeers: Array<{ id: number; barcode: string; name: string }> = [];
  let mahouLitrona: { id: number; barcode: string } | undefined;
  let allSeededBeers: Array<{ id: number; barcode: string }> = [];

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    const summary1 = await seedDatabase(db);
    const summary2 = await seedDatabase(db); // Verificar idempotencia

    expect(summary1).toEqual(summary2);
    expect(summary1.brands).toBe(100);
    expect(summary1.beers).toBe(TOTAL_SEEDED_BEERS);
    expect(summary1.achievements).toBe(200);
    expect(summary1.titles).toBe(64);
    expect(summary1.icons).toBe(45);
    expect(summary1.cosmetics).toBe(65);

    const beers = await db.select().from(schema.beers);
    allSeededBeers = beers.map((b) => ({ id: b.id, barcode: b.barcode }));
    const estrellaBrand = await db
      .select()
      .from(schema.brands)
      .where(eq(schema.brands.name, 'Estrella Galicia'));

    estrellaBeers = beers
      .filter((b) => b.brandId === estrellaBrand[0].id)
      .map((b) => ({ id: b.id, barcode: b.barcode, name: b.name }));

    const litrona = beers.find((b) => b.name.includes('Mahou Clásica Litrona'));
    if (litrona) {
      mahouLitrona = { id: litrona.id, barcode: litrona.barcode };
    }
  });

  afterAll(async () => {
    for (const filePath of createdLocalUploads) {
      await fs.unlink(filePath).catch(() => {});
    }
    await closeDb();
  });

  it('valida todas las reglas del catálogo semilla (EAN-13 válidos e historias 120-150 chars)', async () => {
    const db = getDb();
    const beers = await db.select().from(schema.beers);
    expect(beers.length).toBe(TOTAL_SEEDED_BEERS);
    for (const beer of beers) {
      expect(isValidEan13(beer.barcode) || isValidEan8(beer.barcode)).toBe(true);
      expect(beer.shortHistory.length).toBeGreaterThanOrEqual(120);
      expect(beer.shortHistory.length).toBeLessThanOrEqual(150);
    }
    expect(BRANDS_SEED.length).toBe(100);

    const requiredNewBrands = [
      'El Águila',
      'Turia',
      'Estrella de Levante',
      'Victoria',
      'Amstel',
      'Dorada',
      'Tropical',
      'Moritz',
      'Keler',
      'La Salve',
      'El Alcázar',
      'La Sagra',
      'Voll-Damm',
      '1906',
      'Budweiser',
      'Stella Artois',
      'Carlsberg',
      'Franziskaner',
      'Desperados',
      'Delirium Tremens',
      'Pilsner Urquell',
      'Modelo',
      'Asahi',
      'Sapporo',
      'Super Bock',
      'Sagres',
      'Buckler',
      'Rosa Blanca',
      '18/70',
      "DouGall's",
      'Arriaca',
      'La Cibeles',
      'Tyris',
      'Grimbergen',
      'Hoegaarden',
      'Chimay',
      'Duvel',
      'La Chouffe',
      'Erdinger',
      'Weihenstephaner',
      'Warsteiner',
      "Beck's",
      'Birra Moretti',
      'Ichnusa',
      '1664',
      'Grolsch',
      "Murphy's",
      "Fuller's",
      'Budweiser Budvar',
      'Founders',
      'Lagunitas',
      'Blue Moon',
      'Sol',
      'Quilmes',
      'Kirin',
      'Tsingtao',
      'Steinburg',
      'Argus',
      'Estrella del Sur',
      'Skol',
      'Basqueland',
      'Affligem',
      'Tripel Karmeliet',
      'Pauwel Kwak',
      'Westmalle',
      'Rochefort',
      'Lindemans',
      'Hofbräu München',
      'Augustiner',
      'Spaten',
      'Löwenbräu',
      'Krombacher',
      'Bitburger',
      'Kilkenny',
      'Samuel Smith',
      'Kozel',
      'Menabrea',
      "Foster's",
      'Sierra Nevada',
      'Coors',
      'Miller',
      'Dos Equis',
      'Cusqueña',
      'Tiger',
      'Singha',
    ];
    const seedNames = new Set(BRANDS_SEED.map((b) => b.name));
    for (const name of requiredNewBrands) {
      expect(seedNames.has(name)).toBe(true);
    }

    const estrellaGalicia = BRANDS_SEED.find((b) => b.name === 'Estrella Galicia');
    const estrellaDamm = BRANDS_SEED.find((b) => b.name === 'Estrella Damm');
    expect(estrellaGalicia?.beers.some((b) => b.name.includes('1906'))).toBe(false);
    expect(estrellaDamm?.beers.some((b) => b.name.includes('Voll-Damm'))).toBe(false);

    const elAguila = BRANDS_SEED.find((b) => b.name === 'El Águila');
    expect(elAguila?.beers.length).toBe(8);
    expect(BARCODE_TO_BEER_NAME['8411090115093']?.brandName).toBe('El Águila');
    expect(BARCODE_TO_BEER_NAME['8411090617269']?.brandName).toBe('El Águila');

    expect(TOTAL_SEEDED_BEERS).toBe(675);
    const allCodes = new Set<string>();
    let totalExtraCount = 0;
    let lataCount = 0;
    let botellinCount = 0;
    let litronaCount = 0;
    let zeroAlcoholCount = 0;
    let styleExplorerCount = 0;
    let lagerCount = 0;
    let tostadaCount = 0;
    let negraCount = 0;
    let ipaCount = 0;
    let trigoCount = 0;
    let abvHigh7Count = 0;
    let abvHigh8Count = 0;
    let abvHigh10Count = 0;
    let abvLightCount = 0;

    for (const brand of BRANDS_SEED) {
      for (const beer of brand.beers) {
        expect(isValidEan13(beer.barcode) || isValidEan8(beer.barcode)).toBe(true);
        expect(allCodes.has(beer.barcode)).toBe(false);
        allCodes.add(beer.barcode);
        for (const extra of beer.extraBarcodes ?? []) {
          expect(isValidEan(extra)).toBe(true);
          expect(allCodes.has(extra)).toBe(false);
          allCodes.add(extra);
          totalExtraCount += 1;
        }
        const abvNum = Number(beer.abv);
        if (beer.format === 'lata') lataCount += 1;
        if (beer.format === 'botellin') botellinCount += 1;
        if (beer.format === 'litrona') litronaCount += 1;
        if (abvNum === 0 || /0[,.]0|sin alcohol/i.test(beer.style)) zeroAlcoholCount += 1;
        if (/negra|tostada|ipa/i.test(beer.style)) styleExplorerCount += 1;
        if (/lager/i.test(beer.style)) lagerCount += 1;
        if (/tostada/i.test(beer.style)) tostadaCount += 1;
        if (/negra|stout|porter/i.test(beer.style)) negraCount += 1;
        if (/ipa/i.test(beer.style)) ipaCount += 1;
        if (/trigo|weizen|wheat/i.test(beer.style)) trigoCount += 1;
        if (abvNum >= 7) abvHigh7Count += 1;
        if (abvNum >= 8) abvHigh8Count += 1;
        if (abvNum >= 10) abvHigh10Count += 1;
        if (abvNum > 0 && abvNum <= 3.5) abvLightCount += 1;
      }
    }

    expect(Object.keys(EXTRA_BARCODE_TO_BEER_NAME).length).toBe(totalExtraCount);

    for (const ach of ACHIEVEMENTS_SEED) {
      if (ach.id >= 1 && ach.id <= 22) expect(ach.targetValue).toBeLessThanOrEqual(TOTAL_SEEDED_BEERS);
      if (ach.id >= 47 && ach.id <= 53) expect(ach.targetValue).toBeLessThanOrEqual(lataCount);
      if (ach.id >= 54 && ach.id <= 61) expect(ach.targetValue).toBeLessThanOrEqual(botellinCount);
      if (ach.id >= 62 && ach.id <= 65) expect(ach.targetValue).toBeLessThanOrEqual(litronaCount);
      if (ach.id >= 67 && ach.id <= 71) expect(ach.targetValue).toBeLessThanOrEqual(zeroAlcoholCount);
      if (ach.id === 72) expect(ach.targetValue).toBeLessThanOrEqual(styleExplorerCount);
      if (ach.id >= 73 && ach.id <= 75) expect(ach.targetValue).toBeLessThanOrEqual(lagerCount);
      if (ach.id >= 76 && ach.id <= 78) expect(ach.targetValue).toBeLessThanOrEqual(tostadaCount);
      if (ach.id >= 79 && ach.id <= 81) expect(ach.targetValue).toBeLessThanOrEqual(negraCount);
      if (ach.id >= 82 && ach.id <= 84) expect(ach.targetValue).toBeLessThanOrEqual(ipaCount);
      if (ach.id >= 85 && ach.id <= 87) expect(ach.targetValue).toBeLessThanOrEqual(trigoCount);
      if (ach.id >= 90 && ach.id <= 91) expect(ach.targetValue).toBeLessThanOrEqual(abvHigh7Count);
      if (ach.id === 92) expect(ach.targetValue).toBeLessThanOrEqual(abvHigh8Count);
      if (ach.id === 93) expect(ach.targetValue).toBeLessThanOrEqual(abvHigh10Count);
      if (ach.id === 94) expect(ach.targetValue).toBeLessThanOrEqual(abvLightCount);
    }
  });

  it('bloquea rutas privadas sin JWT', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
  });

  it('permite registro, login con username, refresh y recuperación de contraseña', async () => {
    const regA = await registerVerifiedTestUser({
      email: 'pau@beerdex.app',
      username: 'PauBeer',
      password: 'password123',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.accessToken).toBeTruthy();
    expect(regA.body.refreshToken).toBeTruthy();
    expect(regA.body.user.equippedTitle.name).toBe('Cervecero Novato');
    expect(regA.body.user.equippedIcon.id).toBe(1);
    expect(regA.body.user.isVerificada).toBe(true);

    accessTokenA = regA.body.accessToken;
    refreshTokenA = regA.body.refreshToken;
    userIdA = regA.body.user.id;

    // Registro duplicado
    const dup = await registerVerifiedTestUser({
      email: 'pau@beerdex.app',
      username: 'OtroUser',
      password: 'password123',
    });
    expect(dup.status).toBe(409);

    // Segundo usuario para pruebas sociales
    const regB = await registerVerifiedTestUser({
      email: 'amigo@beerdex.app',
      username: 'AmigoLupulo',
      password: 'password123',
    });
    expect(regB.status).toBe(201);
    accessTokenB = regB.body.accessToken;
    userIdB = regB.body.user.id;

    // Login con username (case-insensitive)
    const loginRes = await request(app).post('/api/auth/login').send({
      username: 'paubeer',
      password: 'password123',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.accessToken).toBeTruthy();

    // Refresh token rotation
    const refreshRes = await request(app).post('/api/auth/refresh').send({
      refreshToken: refreshTokenA,
    });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();
    expect(refreshRes.body.refreshToken).not.toBe(refreshTokenA);

    // Viejo refresh token revocado
    const oldRefreshRes = await request(app).post('/api/auth/refresh').send({
      refreshToken: refreshTokenA,
    });
    expect(oldRefreshRes.status).toBe(401);

    // Forgot & reset password
    const forgotRes = await request(app).post('/api/auth/forgot-password').send({
      email: 'pau@beerdex.app',
    });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.devResetCode).toBeTruthy();

    const resetRes = await request(app).post('/api/auth/reset-password').send({
      token: forgotRes.body.devResetCode,
      newPassword: 'newpassword456',
    });
    expect(resetRes.status).toBe(200);

    const badLogin = await request(app).post('/api/auth/login').send({
      username: 'PauBeer',
      password: 'password123',
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post('/api/auth/login').send({
      username: 'PauBeer',
      password: 'newpassword456',
    });
    expect(goodLogin.status).toBe(200);
    accessTokenA = goodLogin.body.accessToken;
  });

  it('gestiona perfil, bloqueos de títulos/iconos y logro Cambio de Look', async () => {
    const meRes = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.icons.filter((i: { unlocked: boolean }) => i.unlocked)).toHaveLength(5);
    expect(meRes.body.titles.filter((t: { unlocked: boolean }) => t.unlocked)).toHaveLength(1);

    // Intentar equipar título bloqueado
    const lockedTitleRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ equippedTitleId: 2 });
    expect(lockedTitleRes.status).toBe(403);
    expect(lockedTitleRes.body.unlockAchievementName).toBe('Primer Sorbo');

    // Equipar icono default 2 -> desbloquea Cambio de Look (#161)
    const equipIconRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ equippedIconId: 2 });
    expect(equipIconRes.status).toBe(200);
    expect(equipIconRes.body.user.equippedIconId).toBe(2);
    expect(
      equipIconRes.body.newlyUnlocked.some((a: { id: number }) => a.id === 161)
    ).toBe(true);
    expect(equipIconRes.body.user.chapas).toBe(15);
  });

  it('valida códigos de barras, registra cervezas, evalúa logros y completa marca', async () => {
    // BeerDex inicial
    const dexInit = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(dexInit.status).toBe(200);
    expect(dexInit.body.global).toEqual({
      registeredCount: 0,
      totalCount: TOTAL_SEEDED_BEERS,
    });
    expect(dexInit.body.brands[0].beers[0].unlocked).toBe(false);
    expect(dexInit.body.brands[0].beers[0].shortHistory).toBeUndefined();
    expect(dexInit.body.brands[0].beers[0].communityRating).toBeUndefined();

    // Resolver códigos de barras alternativos reales (EAN-8 y variantes EAN-13 comerciales)
    const coronaEan8 = await request(app)
      .get('/api/beers/barcode/75041670')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(coronaEan8.status).toBe(200);
    expect(coronaEan8.body.beer.name).toContain('Corona Extra');

    const ambarEan8 = await request(app)
      .get('/api/beers/barcode/84107091')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(ambarEan8.status).toBe(200);
    expect(ambarEan8.body.beer.name).toContain('Ámbar Export');

    const mahouAlt = await request(app)
      .get('/api/beers/barcode/8411327002721')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(mahouAlt.status).toBe(200);
    expect(mahouAlt.body.beer.name).toContain('Mahou 0,0 Tostada');

    // Resolver códigos de packs/cajas, UPC-A (12 dígitos), UPC-E (8 dígitos) y GTIN-14
    const packAndFormatCases: Array<[string, string]> = [
      ['8413681021820', 'Alhambra Reserva 1925 Botellín'],
      ['8712000011079', 'Heineken Original Lata'],
      ['8410793226433', 'Victoria Málaga Clásica Lata'],
      ['8410590111086', 'El Águila Sin Filtrar Botellín'],
      ['8410590111109', 'El Águila Sin Filtrar Lata'],
      ['8412598005121', '1906 Reserva Especial Botellín'],
      ['8410793033840', 'Voll-Damm Doble Malta Botellín'],
      ['8411090106251', 'Cruzcampo Pilsen Botellín'],
      ['8411090310139', 'Cruzcampo 0,0 Lata'],
      // 018200001819 corresponde a pack/lata 355ml según la auditoría de Budweiser
      ['018200001819', 'Budweiser Original Lata'],
      // 08780936 es UPC-E verificado de Coors Original Botellín (07289440 correspondía a 4x6x355ml retirada de Amstel Light)
      ['08780936', 'Coors Original Botellín'],
      ['01840623', 'Budweiser Select Botellín'],
      ['08412598004964', '1906 Reserva Especial Botellín'],
      ['8410793173119', 'Keler 18 Litrona'],
      ['8410793181947', 'Keler 18 Botellín'],
      ['8410700005052', 'Moritz Radler Limón Lata'],
      ['8410700005021', 'Moritz Radler Limón Botellín'],
      ['8414161000007', 'Dorada Sin con Limón 0,0 Lata'],
      ['8414161000052', 'Dorada Sin con Limón 0,0 Botellín'],
      ['5601164115606', 'Super Bock Original Litrona'],
      ['8410569037577', 'Amstel Clásica Litrona'],
      ['8008440246004', 'Asahi Super Dry Botellín'],
      ['0080157175240', 'Paulaner Oktoberfest Bier Litrona'],
      ['5410228201236', 'Leffe Brune Lata'],
      // Regresión auditoría 1x1 de códigos de barras
      ['8412598005831', 'Estrella Galicia Especial Botellín'],
      ['8412598000089', 'Estrella Galicia Especial Lata'],
      ['8412598008801', 'Estrella Galicia Sin Gluten Lata'],
      ['8413681300864', 'Alhambra Reserva 1925 Botellín'],
      ['8413681308655', 'Alhambra Reserva 1925 Lata'],
      ['8410655006890', 'San Miguel Radler Limón Lata'],
      ['8411090101331', 'Cruzcampo Pilsen Lata'],
      ['8411090614350', 'Cruzcampo Radler Limón Lata'],
      ['8008440210920', 'Peroni Original Etiqueta Roja Botellín'],
      ['8008440249012', 'Kozel Dark Tmavý Botellín'],
      ['4072700001089', 'Spaten Oktoberfestbier Botellín'],
      ['54004207', 'Guinness Special Export Stout Botellín'],
      ['84107282', 'Moritz Epidor Tostada Botellín'],
      ['4002103000037', 'Erdinger Weißbier Dunkel Botellín'],
      ['5000213008232', 'Guinness Foreign Extra Stout Botellín'],
      ['8480000664631', 'Steinburg Clásica Lata'],
      ['8411090115277', 'El Águila Sin Filtrar Lata'],
      ['8411090115116', 'El Águila Sin Filtrar Lata'],
      ['8411090101393', 'El Águila Sin Filtrar Botellín'],
    ];

    for (const [code, expectedName] of packAndFormatCases) {
      const lookupRes = await request(app)
        .get(`/api/beers/barcode/${code}`)
        .set('Authorization', `Bearer ${accessTokenA}`);
      expect(lookupRes.status).toBe(200);
      expect(lookupRes.body.beer.name).toBe(expectedName);
      expect(lookupRes.body.needsVarietyConfirm).toBe(false);
    }

    // Prefijo compartido GS1 Etapa 4 -> solicita confirmación y devuelve marcas relacionadas
    const dammFallback = await request(app)
      .get('/api/beers/barcode/8410793999992')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(dammFallback.status).toBe(200);
    expect(dammFallback.body.needsVarietyConfirm).toBe(true);
    const returnedBrands = new Set(
      dammFallback.body.brandBeers.map((b: { brandName: string }) => b.brandName)
    );
    expect(returnedBrands.has('Estrella Damm')).toBe(true);
    expect(returnedBrands.has('Voll-Damm')).toBe(true);
    expect(returnedBrands.has('Victoria')).toBe(true);
    expect(returnedBrands.has('Keler')).toBe(true);

    // Sub-prefijo 8411090115 -> sugiere El Águila directamente (sin caer a Cruzcampo Pilsen)
    const aguilaSubPrefix = await request(app)
      .get('/api/beers/barcode/8411090115994')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(aguilaSubPrefix.status).toBe(200);
    expect(aguilaSubPrefix.body.beer.brandName).toBe('El Águila');
    expect(aguilaSubPrefix.body.needsVarietyConfirm).toBe(true);

    // Prefijo compartido Heineken España 8411090 -> devuelve las marcas hermanas completas
    const heinekenEsFallback = await request(app)
      .get('/api/beers/barcode/8411090999990')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(heinekenEsFallback.status).toBe(200);
    expect(heinekenEsFallback.body.needsVarietyConfirm).toBe(true);
    const heinekenBrands = new Set(
      heinekenEsFallback.body.brandBeers.map((b: { brandName: string }) => b.brandName)
    );
    expect(heinekenBrands.has('Cruzcampo')).toBe(true);
    expect(heinekenBrands.has('El Águila')).toBe(true);
    expect(heinekenBrands.has('El Alcázar')).toBe(true);
    expect(heinekenBrands.has('Desperados')).toBe(true);
    expect(heinekenBrands.has('Heineken')).toBe(true);
    expect(heinekenBrands.has('Amstel')).toBe(true);

    // Código inválido y código inexistente
    const badBarcode = await request(app)
      .get('/api/beers/barcode/123')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(badBarcode.status).toBe(400);

    const notFoundBarcode = await request(app)
      .get('/api/beers/barcode/8400000000001')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(notFoundBarcode.status).toBe(404);

    // Código válido Estrella #1
    const firstBeer = estrellaBeers[0];
    const validBarcode = await request(app)
      .get(`/api/beers/barcode/${firstBeer.barcode}`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(validBarcode.status).toBe(200);
    expect(validBarcode.body.beer.id).toBe(firstBeer.id);

    // Registrar con 5 estrellas via multipart/form-data tras verify-scan
    const scanToken1 = await getScanToken(accessTokenA, firstBeer.barcode);
    const jpegBuf = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
    ]);
    const regBeer1 = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .field('beerId', String(firstBeer.id))
      .field('rating', '5')
      .field('scanVerificationToken', scanToken1)
      .attach('photo', jpegBuf, 'beer.jpg');

    expect(regBeer1.status).toBe(201);
    trackUploadUrl(regBeer1.body.userBeer.photoUrl);
    expect(regBeer1.body.communityRating).toEqual({ average: 5, count: 1 });
    expect(regBeer1.body.baseChapas).toBe(10);
    expect(regBeer1.body.completedBrandBonus).toBe(0);
    const unlockedIds1 = regBeer1.body.newlyUnlocked.map((a: { id: number }) => a.id);
    expect(unlockedIds1).toContain(1); // Primer Sorbo -> título Aprendiz de Barra (+20)
    expect(unlockedIds1).toContain(153); // Obra Maestra (+15)
    expect(unlockedIds1.includes(47) || unlockedIds1.includes(54)).toBe(true); // Primera Lata o Primer Botellín (+15)
    expect(regBeer1.body.chapasEarned).toBeGreaterThanOrEqual(40);

    // Validar que el mismo código ahora devuelve 409
    const dupBarcode = await request(app)
      .get(`/api/beers/barcode/${firstBeer.barcode}`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(dupBarcode.status).toBe(409);

    // Equipar título desbloqueado "Aprendiz de Barra" (id 2) -> Con Honores (#162)
    const equipTitleRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ equippedTitleId: 2 });
    expect(equipTitleRes.status).toBe(200);
    expect(
      equipTitleRes.body.newlyUnlocked.some((a: { id: number }) => a.id === 162)
    ).toBe(true);

    // Registrar las otras cervezas de Estrella Galicia (una con 1 estrella, incluye 0,0%)
    let lastEstrellaRes;
    for (let i = 1; i < estrellaBeers.length; i += 1) {
      const b = estrellaBeers[i];
      const rating = i === 1 ? 1 : 4;
      const scanToken = await getScanToken(accessTokenA, b.barcode);
      const res = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          beerId: b.id,
          rating,
          photoBase64: makeUniqueJpegBase64('estrella'),
          scanVerificationToken: scanToken,
        });
      expect(res.status).toBe(201);
      trackUploadUrl(res.body.userBeer.photoUrl);
      lastEstrellaRes = res;
    }
    expect(lastEstrellaRes?.body.completedBrandBonus).toBe(50);

    // Registrar Mahou Clásica Litrona para tener los 3 formatos (Primera Litrona #62)
    expect(mahouLitrona).toBeDefined();
    const litronaToken = await getScanToken(accessTokenA, mahouLitrona!.barcode);
    const regLitrona = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        beerId: mahouLitrona!.id,
        rating: 3,
        photoBase64: makeUniqueJpegBase64('litrona'),
        scanVerificationToken: litronaToken,
      });
    expect(regLitrona.status).toBe(201);
    trackUploadUrl(regLitrona.body.userBeer.photoUrl);

    const achRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(achRes.status).toBe(200);
    expect(achRes.body.totalCount).toBe(200);
    const unlockedSet = new Set(
      achRes.body.achievements
        .filter((a: { unlocked: boolean }) => a.unlocked)
        .map((a: { id: number }) => a.id)
    );

    expect(unlockedSet.has(1)).toBe(true); // Primer Sorbo
    expect(unlockedSet.has(2)).toBe(true); // Ronda de Cinco
    expect(unlockedSet.has(25)).toBe(true); // Primera Casa (100% Estrella Galicia)
    expect(unlockedSet.has(62)).toBe(true); // Primera Litrona
    expect(unlockedSet.has(67)).toBe(true); // Sin Remordimientos (Estrella 0,0)
    expect(unlockedSet.has(153)).toBe(true); // Obra Maestra
    expect(unlockedSet.has(155)).toBe(true); // Paladar Exigente
    expect(unlockedSet.has(161)).toBe(true); // Cambio de Look
    expect(unlockedSet.has(162)).toBe(true); // Con Honores
  });

  it('controla flips únicos, Primer Flip (#163), Historiador Cervecero (#164) y Racha de Tres (#168)', async () => {
    // Flip en cerveza bloqueada -> 403
    const lockedBeer = allSeededBeers.find(
      (b) => !estrellaBeers.some((e) => e.id === b.id) && b.id !== mahouLitrona?.id
    )!;
    const forbiddenFlip = await request(app)
      .post(`/api/beers/${lockedBeer.id}/flip`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(forbiddenFlip.status).toBe(403);

    // Desbloquear las cervezas necesarias para llegar a 10 en A y hacer flip en 10 distintas
    const neededExtra = Math.max(0, 10 - (estrellaBeers.length + 1));
    const extraBeers = allSeededBeers
      .filter((b) => !estrellaBeers.some((e) => e.id === b.id) && b.id !== mahouLitrona?.id)
      .slice(0, neededExtra);

    for (const eb of extraBeers) {
      const ebToken = await getScanToken(accessTokenA, eb.barcode);
      const r = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          beerId: eb.id,
          rating: 4,
          photoBase64: makeUniqueJpegBase64('extra'),
          scanVerificationToken: ebToken,
        });
      expect(r.status).toBe(201);
      trackUploadUrl(r.body.userBeer.photoUrl);
    }

    const unlockedForA = [
      ...estrellaBeers.map((b) => b.id),
      mahouLitrona!.id,
      ...extraBeers.map((b) => b.id),
    ].slice(0, 10);
    expect(unlockedForA.length).toBe(10);

    // Hacer flip repetido en la primera no sube de 1 y desbloquea Primer Flip (#163)
    const firstFlip = await request(app)
      .post(`/api/beers/${unlockedForA[0]}/flip`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(
      firstFlip.body.newlyUnlocked.some((a: { id: number }) => a.id === 163)
    ).toBe(true);
    const dupFlip = await request(app)
      .post(`/api/beers/${unlockedForA[0]}/flip`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(dupFlip.body.flipsReadCount).toBe(1);

    let lastFlipRes;
    for (let i = 1; i < unlockedForA.length; i += 1) {
      lastFlipRes = await request(app)
        .post(`/api/beers/${unlockedForA[i]}/flip`)
        .set('Authorization', `Bearer ${accessTokenA}`);
    }
    expect(lastFlipRes?.body.flipsReadCount).toBe(10);
    expect(
      lastFlipRes?.body.newlyUnlocked.some((a: { id: number }) => a.id === 164)
    ).toBe(true);

    // Racha de 3 días consecutivos (#168) para usuario B
    const db = getDb();
    const now = new Date();
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);

    await db.insert(schema.userBeers).values([
      {
        userId: userIdB,
        beerId: allSeededBeers[0].id,
        photoUrl: 'data:image/jpeg;base64,/9j/',
        rating: 4,
        registeredAt: twoDaysAgo,
      },
      {
        userId: userIdB,
        beerId: allSeededBeers[1].id,
        photoUrl: 'data:image/jpeg;base64,/9j/',
        rating: 5,
        registeredAt: oneDayAgo,
      },
    ]);

    const regTodayToken = await getScanToken(accessTokenB, allSeededBeers[2].barcode);
    const regTodayB = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${accessTokenB}`)
      .send({
        beerId: allSeededBeers[2].id,
        rating: 4,
        photoBase64: makeUniqueJpegBase64('streak'),
        scannedViaPack: true,
        scanVerificationToken: regTodayToken,
      });
    expect(regTodayB.status).toBe(201);
    trackUploadUrl(regTodayB.body.userBeer.photoUrl);
    expect(
      regTodayB.body.newlyUnlocked.some((a: { id: number }) => a.id === 168)
    ).toBe(true);
    expect(
      regTodayB.body.newlyUnlocked.some((a: { id: number }) => a.id === 173)
    ).toBe(true);

    // Media global solo visible en cervezas registradas (nunca en bloqueadas)
    const dexA = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(dexA.status).toBe(200);
    const sharedBeerA = dexA.body.brands
      .flatMap((br: { beers: Array<{ id: number; unlocked: boolean; communityRating?: { average: number; count: number } }> }) => br.beers)
      .find((b: { id: number }) => b.id === allSeededBeers[0].id);
    expect(sharedBeerA?.unlocked).toBe(true);
    expect(sharedBeerA?.communityRating).toEqual({ average: 4.5, count: 2 });

    const dexB = await request(app)
      .get('/api/beerdex')
      .set('Authorization', `Bearer ${accessTokenB}`);
    expect(dexB.status).toBe(200);
    const lockedBeerB = dexB.body.brands
      .flatMap((br: { beers: Array<{ unlocked: boolean; communityRating?: unknown }> }) => br.beers)
      .find((b: { unlocked: boolean }) => !b.unlocked);
    expect(lockedBeerB?.communityRating).toBeUndefined();
  });

  it('gestiona amigos, solicitudes, visita de perfil y Rivalidad Sana (#81)', async () => {
    // Buscar usuario B desde A
    const searchRes = await request(app)
      .get('/api/users/search?q=Amigo')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.users[0].username).toBe('AmigoLupulo');

    // Enviar solicitud A -> B
    const reqFriend = await request(app)
      .post('/api/friends/request')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ username: 'AmigoLupulo' });
    expect(reqFriend.status).toBe(201);
    const friendshipId = reqFriend.body.friendship.id;

    // Ver solicitudes en B
    const pendingB = await request(app)
      .get('/api/friends/requests')
      .set('Authorization', `Bearer ${accessTokenB}`);
    expect(pendingB.status).toBe(200);
    expect(pendingB.body.received).toHaveLength(1);

    // B acepta -> desbloquea ¡Salud! (#139) y Rivalidad Sana (#146, porque A completó Estrella Galicia)
    const acceptRes = await request(app)
      .patch(`/api/friends/request/${friendshipId}`)
      .set('Authorization', `Bearer ${accessTokenB}`)
      .send({ action: 'accept' });
    expect(acceptRes.status).toBe(200);
    const bUnlocked = acceptRes.body.newlyUnlocked.map((a: { id: number }) => a.id);
    expect(bUnlocked).toContain(139);
    expect(bUnlocked).toContain(146);

    // A visita perfil de B -> incrementa profilesVisitedCount y devuelve comparativa + cosméticos
    const visitRes = await request(app)
      .get(`/api/users/${userIdB}/profile`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(visitRes.status).toBe(200);
    expect(visitRes.body.isFriend).toBe(true);
    expect(visitRes.body.achievements).toHaveLength(200);
    expect(visitRes.body.user.equippedFrame).toBeDefined();
    expect(visitRes.body.user.showcaseRelics).toHaveLength(3);
    expect(visitRes.body.comparison).toBeDefined();
    expect(visitRes.body.comparison.commonBeersCount).toBeGreaterThanOrEqual(1);

    // Verificar ranking de amigos en GET /api/friends
    const friendsListRes = await request(app)
      .get('/api/friends')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(friendsListRes.status).toBe(200);
    expect(friendsListRes.body.ranking).toHaveLength(2);
    expect(friendsListRes.body.ranking[0].username).toBe('PauBeer');
    expect(friendsListRes.body.ranking[0].isSelf).toBe(true);
    expect(friendsListRes.body.ranking[0].rank).toBe(1);
    expect(friendsListRes.body.ranking[1].username).toBe('AmigoLupulo');
    expect(friendsListRes.body.ranking[1].rank).toBe(2);

    const meAfterVisit = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(meAfterVisit.body.user.profilesVisitedCount).toBe(1);

    // Eliminar amigo
    const delRes = await request(app)
      .delete(`/api/friends/${friendshipId}`)
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(delRes.status).toBe(200);

    const friendsAfter = await request(app)
      .get('/api/friends')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(friendsAfter.body.friends).toHaveLength(0);

    // Rechazar solicitud de amistad
    const reqFriend2 = await request(app)
      .post('/api/friends/request')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ username: 'AmigoLupulo' });
    expect(reqFriend2.status).toBe(201);
    const rejectRes = await request(app)
      .patch(`/api/friends/request/${reqFriend2.body.friendship.id}`)
      .set('Authorization', `Bearer ${accessTokenB}`)
      .send({ action: 'reject' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.friendship.status).toBe('rejected');
  });

  it('desbloquea Dios de la BeerDex (#200) al completar los 174 logros individuales y habilita icono 13, título 10 y carta Oro Imperial', async () => {
    const db = getDb();
    // Marcar los logros individuales 1..174 como desbloqueados para userIdB y #200 bloqueado
    await db
      .update(schema.userAchievements)
      .set({ unlocked: true, currentProgress: 1, unlockedAt: new Date() })
      .where(
        and(
          eq(schema.userAchievements.userId, userIdB),
          lte(schema.userAchievements.achievementId, 174)
        )
      );
    await db
      .update(schema.userAchievements)
      .set({ unlocked: false, currentProgress: 0, unlockedAt: null })
      .where(
        and(
          eq(schema.userAchievements.userId, userIdB),
          eq(schema.userAchievements.achievementId, 200)
        )
      );

    const achRes = await request(app)
      .get('/api/achievements')
      .set('Authorization', `Bearer ${accessTokenB}`);
    expect(achRes.status).toBe(200);
    const ach200 = achRes.body.achievements.find((a: { id: number }) => a.id === 200);
    expect(ach200.unlocked).toBe(true);
    expect(ach200.currentProgress).toBe(174);
    const ach175 = achRes.body.achievements.find((a: { id: number }) => a.id === 175);
    expect(ach175.unlocked).toBe(false);

    // Equipar el icono exclusivo 13, título exclusivo 10 y carta 3D Oro Imperial (20)
    const equipExclusive = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenB}`)
      .send({ equippedIconId: 13, equippedTitleId: 10, equippedCardStyleId: 20 });
    expect(equipExclusive.status).toBe(200);
    expect(equipExclusive.body.user.equippedIcon.name).toBe('Cáliz Dorado BeerDex');
    expect(equipExclusive.body.user.equippedTitle.name).toBe('Leyenda BeerDex');
    expect(equipExclusive.body.user.equippedCardStyle.name).toBe('Oro Imperial');
  });

  it('importa catálogo CSV/JSON validando EAN-13 y longitud de short_history', async () => {
    const templatePath = path.resolve(__dirname, '../data/catalog_template.csv');
    const csvText = await fs.readFile(templatePath, 'utf8');
    const parsed = parseCatalogCsv(csvText);
    expect(parsed.length).toBe(2);

    const db = getDb();
    const res = await importCatalogEntries(db, parsed);
    expect(res).toEqual({ brandsProcessed: 2, beersUpserted: 2 });

    expect(() =>
      parseCatalogCsv(
        'brand_name,beer_name,format,barcode,short_history,style,abv,country\n' +
          'Marca,Mala,lata,1234567890123,Demasiado corta,Lager,5.0,España\n'
      )
    ).toThrow();
  });

  it('aplica rate limiting (HTTP 429) en endpoints de recuperación al superar el límite', async () => {
    for (let i = 0; i < 5; i += 1) {
      const okRes = await request(app)
        .post('/api/auth/forgot-password')
        .set('x-enable-rate-limit-test', 'true')
        .send({ email: 'noexiste@beerdex.app' });
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await request(app)
      .post('/api/auth/forgot-password')
      .set('x-enable-rate-limit-test', 'true')
      .send({ email: 'noexiste@beerdex.app' });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.error).toContain('Demasiados intentos');
  });

  it('gestiona sugerencias de catálogo (POST/GET) y helper de Open Food Facts', async () => {
    const dupRes = await request(app)
      .post('/api/beers/suggestions')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        barcode: estrellaBeers[0].barcode,
        brandName: 'Estrella Galicia',
        beerName: 'Duplicada',
        format: 'botellin',
      });
    expect(dupRes.status).toBe(409);

    const sugRes = await request(app)
      .post('/api/beers/suggestions')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        barcode: '8499999000018',
        brandName: 'Cerveza Regional',
        beerName: 'Artesana del Norte Lata',
        format: 'lata',
        notes: 'Comprada en supermercado local',
      });
    expect(sugRes.status).toBe(201);
    expect(sugRes.body.suggestion.status).toBe('pending');
    expect(
      sugRes.body.newlyUnlocked.some((a: { id: number }) => a.id === 174)
    ).toBe(true);

    const mineRes = await request(app)
      .get('/api/beers/suggestions/mine')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.suggestions).toHaveLength(1);
    expect(mineRes.body.suggestions[0].barcode).toBe('8499999000018');

    const mapped = mapOffProductToCsvRow('8410521001011', {
      product_name_es: 'Estrella Galicia Especial',
      brands: 'Estrella Galicia',
      quantity: '33 cl',
      countries: 'España',
      nutriments: { alcohol_value: 5.5 },
    });
    expect(mapped.brand_name).toBe('Estrella Galicia');
    expect(mapped.abv).toBe('5.50');
    expect(mapped.short_history.length).toBeGreaterThanOrEqual(120);
    expect(mapped.short_history.length).toBeLessThanOrEqual(150);
  });

  it('permite cambiar contraseña autenticado (PATCH /me/password) y borrar cuenta con sus fotos (DELETE /me)', async () => {
    const regC = await registerVerifiedTestUser({
      email: 'borrame@beerdex.app',
      username: 'DeleteMeUser',
      password: 'oldpass123',
    });
    expect(regC.status).toBe(201);
    const tokenC = regC.body.accessToken;

    const tokenCScan = await getScanToken(tokenC, allSeededBeers[0].barcode);
    const beerReg = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({
        beerId: allSeededBeers[0].id,
        rating: 4,
        photoBase64: makeUniqueJpegBase64('delete-me'),
        scanVerificationToken: tokenCScan,
      });
    expect(beerReg.status).toBe(201);
    const photoUrl: string = beerReg.body.userBeer.photoUrl;
    const localPhotoPath = path.resolve(__dirname, '..', `.${photoUrl}`);
    await expect(fs.stat(localPhotoPath)).resolves.toBeDefined();

    // Cambio de contraseña fallido con contraseña incorrecta
    const badPw = await request(app)
      .patch('/api/me/password')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ currentPassword: 'wrong', newPassword: 'newpass456' });
    expect(badPw.status).toBe(401);

    // Cambio de contraseña válido
    const okPw = await request(app)
      .patch('/api/me/password')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ currentPassword: 'oldpass123', newPassword: 'newpass456' });
    expect(okPw.status).toBe(200);

    const loginNew = await request(app).post('/api/auth/login').send({
      username: 'DeleteMeUser',
      password: 'newpass456',
    });
    expect(loginNew.status).toBe(200);
    const tokenC2 = loginNew.body.accessToken;

    // Borrar cuenta con contraseña incorrecta -> 401
    const badDel = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${tokenC2}`)
      .send({ password: 'wrong' });
    expect(badDel.status).toBe(401);

    // Borrar cuenta con contraseña correcta -> 200 y elimina foto local
    const okDel = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${tokenC2}`)
      .send({ password: 'newpass456' });
    expect(okDel.status).toBe(200);

    await expect(fs.stat(localPhotoPath)).rejects.toThrow();

    const loginDeleted = await request(app).post('/api/auth/login').send({
      username: 'DeleteMeUser',
      password: 'newpass456',
    });
    expect(loginDeleted.status).toBe(401);
  });

  it('gestiona La Bodega (compra atómica, saldo insuficiente, doble compra) y equipamiento de cosméticos y vitrina', async () => {
    const db = getDb();

    // Acreditar Chapas extra al usuario A para probar compras de reliquias reequilibradas
    await db
      .update(schema.users)
      .set({ chapas: sql`${schema.users.chapas} + 2000` })
      .where(eq(schema.users.id, userIdA));

    // Consultar tienda con usuario A
    const shopBefore = await request(app)
      .get('/api/shop')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(shopBefore.status).toBe(200);
    expect(shopBefore.body.chapas).toBeGreaterThan(2000);
    expect(shopBefore.body.categories.icons).toHaveLength(14);
    expect(shopBefore.body.categories.titles).toHaveLength(12);
    expect(shopBefore.body.categories.frames).toHaveLength(6);
    expect(shopBefore.body.categories.cardStyles).toHaveLength(5);
    expect(shopBefore.body.categories.relics).toHaveLength(10);
    expect(shopBefore.body.categories.colorThemes).toHaveLength(2);

    const initialChapas = shopBefore.body.chapas;

    // Intentar equipar marco/tema bloqueado -> 403
    const lockedFrameRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ equippedFrameId: 8 });
    expect(lockedFrameRes.status).toBe(403);

    // Comprar Reliquia "Posavasos de Múnich" (id 32, 1200 Chapas) -> desbloquea #119 (+25) y #123 (+40)
    const buyRelic = await request(app)
      .post('/api/shop/buy')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ itemType: 'relic', itemId: 32 });
    expect(buyRelic.status).toBe(200);
    const buyUnlockedIds = buyRelic.body.newlyUnlocked.map((a: { id: number }) => a.id);
    expect(buyUnlockedIds).toContain(119);
    expect(buyUnlockedIds).toContain(123);
    expect(buyRelic.body.newBalance).toBe(initialChapas - 1200 + 65);
    expect(buyRelic.body.item.owned).toBe(true);
    expect(buyRelic.body.item.relicPower?.level).toBe(1);

    // Doble compra -> 409 y no descuenta saldo
    const dupBuy = await request(app)
      .post('/api/shop/buy')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ itemType: 'relic', itemId: 32 });
    expect(dupBuy.status).toBe(409);

    const meAfterDup = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`);
    expect(meAfterDup.body.user.chapas).toBe(initialChapas - 1200 + 65);

    // Comprar un icono de tienda (Barril de Roble, id 24, 150 Chapas) y equiparlo
    const buyIcon = await request(app)
      .post('/api/shop/buy')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ itemType: 'icon', itemId: 24 });
    expect(buyIcon.status).toBe(200);

    // Intentar artículo caro (> saldo -> 400)
    const tooExpensive = await request(app)
      .post('/api/shop/buy')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ itemType: 'relic', itemId: 41 }); // 15000 Chapas
    expect(tooExpensive.status).toBe(400);

    // Equipar marco desbloqueado por logro (#7 Bronce Clásico id 2 -> usuario A completó 1 marca así que #17 Primera Casa sí, pero #7 requiere 150 cervezas -> usar Marco Estándar id 1 y reliquia comprada en vitrina hueco 1)
    const equipRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({
        equippedIconId: 24,
        equippedFrameId: 1,
        showcaseSlot1Id: 32,
      });
    expect(equipRes.status).toBe(200);
    expect(equipRes.body.user.equippedIconId).toBe(24);
    expect(equipRes.body.user.showcaseRelics[0]?.id).toBe(32);

    // Mover la misma reliquia al hueco 2 limpia automáticamente el hueco 1
    const moveSlotRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ showcaseSlot2Id: 32 });
    expect(moveSlotRes.status).toBe(200);
    expect(moveSlotRes.body.user.showcaseRelics[0]).toBeNull();
    expect(moveSlotRes.body.user.showcaseRelics[1]?.id).toBe(32);

    // Verificar idempotencia del backfill retroactivo
    await db
      .update(schema.users)
      .set({ chapasBackfilled: false })
      .where(eq(schema.users.id, userIdA));
    const chapasBeforeBackfill = moveSlotRes.body.user.chapas;
    await backfillUserChapasIfNeeded(db, userIdA);
    // Nota: backfillUserChapasIfNeeded está diseñado para cuentas de Fase 1 -> Fase 2 con chapas=0, pero llamar segunda vez con chapasBackfilled=true debe ser no-op
    const [afterFirst] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, userIdA));
    await backfillUserChapasIfNeeded(db, userIdA);
    const [afterSecond] = await db
      .select({ chapas: schema.users.chapas })
      .from(schema.users)
      .where(eq(schema.users.id, userIdA));
    expect(afterFirst.chapas).toBeGreaterThan(chapasBeforeBackfill);
    expect(afterSecond.chapas).toBe(afterFirst.chapas);
  });

  it('valida antitrampas con Gemini en POST /api/beers/verify-scan y protege POST /api/beers/register', async () => {
    // 1) Parser unitario de respuestas Gemini Flash
    const blockedParsed = parseGeminiAntiCheatResponse(
      '```json\n{"es_pantalla":true,"tipo_detectado":"pantalla","confianza":0.97,"motivo":"Bordes de monitor visibles"}\n```'
    );
    expect(blockedParsed.allowed).toBe(false);
    expect(blockedParsed.es_pantalla).toBe(true);
    expect(blockedParsed.tipo_detectado).toBe('pantalla');

    const paperParsed = parseGeminiAntiCheatResponse(
      JSON.stringify({
        es_pantalla: false,
        tipo_detectado: 'papel_plano',
        confianza: 0.91,
        motivo: 'Impresión en folio plano',
      })
    );
    expect(paperParsed.allowed).toBe(false);
    expect(paperParsed.es_pantalla).toBe(true);

    const realParsed = parseGeminiAntiCheatResponse(
      JSON.stringify({
        es_pantalla: false,
        tipo_detectado: 'lata',
        confianza: 0.95,
        motivo: 'Lata real sobre mesa',
      })
    );
    expect(realParsed.allowed).toBe(true);
    expect(realParsed.es_pantalla).toBe(false);

    // 2) Construcción real de llamada REST a Google AI Studio (mock de fetch)
    const prevNodeEnv = process.env.NODE_ENV;
    const prevGeminiKey = env.gemini.apiKey;
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    es_pantalla: true,
                    tipo_detectado: 'pantalla',
                    confianza: 0.99,
                    motivo: 'Se observan píxeles de portátil',
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);
    const prevAntiCheatEnabled = process.env.ANTI_CHEAT_ENABLED;
    try {
      process.env.NODE_ENV = 'production';
      process.env.ANTI_CHEAT_ENABLED = 'true';
      env.gemini.apiKey = 'fake_google_ai_studio_key';
      const restResult = await verifyBeerFrameWithGemini({
        base64: makePaddedJpegBase64('gemini-rest'),
      });
      expect(restResult.allowed).toBe(false);
      expect(restResult.es_pantalla).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = mockFetch.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toContain('gemini-2.5-flash:generateContent');
      expect((calledInit.headers as Record<string, string>)['x-goog-api-key']).toBe(
        'fake_google_ai_studio_key'
      );
      const parsedBody = JSON.parse(String(calledInit.body));
      expect(parsedBody.generationConfig.thinkingConfig).toBeDefined();
      expect(parsedBody.generationConfig.responseMimeType).toBe('application/json');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevAntiCheatEnabled === undefined) {
        delete process.env.ANTI_CHEAT_ENABLED;
      } else {
        process.env.ANTI_CHEAT_ENABLED = prevAntiCheatEnabled;
      }
      env.gemini.apiKey = prevGeminiKey;
      vi.unstubAllGlobals();
    }

    // Buscar dos cervezas aún no registradas por el usuario A
    const db = getDb();
    const userBeersRows = await db
      .select({ beerId: schema.userBeers.beerId })
      .from(schema.userBeers)
      .where(eq(schema.userBeers.userId, userIdA));
    const ownedSet = new Set(userBeersRows.map((r) => r.beerId));
    const availableBeers = allSeededBeers.filter((b) => !ownedSet.has(b.id));
    expect(availableBeers.length).toBeGreaterThanOrEqual(2);
    const targetBeer1 = availableBeers[0];
    const targetBeer2 = availableBeers[1];

    let evalCalls = 0;
    try {
      // 3) Código inexistente -> 404 sin consumir llamada a Gemini
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'lata',
          confianza: 0.9,
          motivo: 'ok',
        };
      });
      const notFoundVerify = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ code: '8400000000001', frameBase64: TINY_JPEG_BASE64 });
      expect(notFoundVerify.status).toBe(404);
      expect(evalCalls).toBe(0);

      // 4) Pantalla detectada -> HTTP 422 antiCheatBlocked: true
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'pantalla',
          confianza: 0.96,
          motivo: 'Bordes de portátil visibles alrededor del código de barras',
        };
      });
      const blockedScreen = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ code: targetBeer1.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(blockedScreen.status).toBe(422);
      expect(blockedScreen.body.antiCheatBlocked).toBe(true);
      expect(blockedScreen.body.es_pantalla).toBe(true);
      expect(evalCalls).toBe(1);

      // 5) Folio / papel plano -> HTTP 422 antiCheatBlocked: true
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'papel_plano',
          confianza: 0.9,
          motivo: 'Folio impreso sobre escritorio',
        };
      });
      const blockedPaper = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ code: targetBeer1.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(blockedPaper.status).toBe(422);
      expect(blockedPaper.body.antiCheatBlocked).toBe(true);
      expect(blockedPaper.body.tipo_detectado).toBe('papel_plano');

      // 6) Envase real (lata/botella/pack) -> HTTP 200 con scanVerificationToken y registro sin re-evaluar
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'lata',
          confianza: 0.98,
          motivo: 'Lata real sostenida en mano',
        };
      });
      const realCanFrame = makeUniqueJpegBase64('real-can');
      const verifiedRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ code: targetBeer1.barcode, frameBase64: realCanFrame });
      expect(verifiedRes.status).toBe(200);
      expect(verifiedRes.body.scanVerificationToken).toBeTypeOf('string');
      expect(verifiedRes.body.antiCheat.es_pantalla).toBe(false);

      const callsBeforeRegister = evalCalls;
      const regWithToken = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          beerId: verifiedRes.body.beer.id,
          rating: 5,
          photoBase64: realCanFrame,
          scanVerificationToken: verifiedRes.body.scanVerificationToken,
        });
      expect(regWithToken.status).toBe(201);
      trackUploadUrl(regWithToken.body.userBeer.photoUrl);
      expect(evalCalls).toBe(callsBeforeRegister);

      // 7) Registro directo sin token -> 403 scanTokenRequired; con token pero foto paso 2 de pantalla -> 422 bloqueado
      const missingTokenRegister = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          beerId: targetBeer2.id,
          rating: 4,
          photoBase64: makeUniqueJpegBase64('no-token'),
        });
      expect(missingTokenRegister.status).toBe(403);
      expect(missingTokenRegister.body.scanTokenRequired).toBe(true);

      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'lata',
          confianza: 0.98,
          motivo: 'Paso 1 OK',
        };
      });
      const step1Token = await getScanToken(
        accessTokenA,
        targetBeer2.barcode,
        makeUniqueJpegBase64('step1-real')
      );

      const callsAfterStep1 = evalCalls;
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'pantalla',
          confianza: 0.94,
          motivo: 'No debe evaluarse en paso 2',
        };
      });
      const step2Register = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({
          beerId: targetBeer2.id,
          rating: 4,
          photoBase64: makeUniqueJpegBase64('step2-personal-photo'),
          scanVerificationToken: step1Token,
        });
      expect(step2Register.status).toBe(201);
      trackUploadUrl(step2Register.body.userBeer.photoUrl);
      expect(evalCalls).toBe(callsAfterStep1);
    } finally {
      setAntiCheatEvaluatorForTest(null);
    }
  });

  it('usa PBKDF2-SHA256 en nuevos registros y migra automáticamente hashes bcrypt legados al iniciar sesión', async () => {
    const db = getDb();
    const bcryptMod = await import('bcryptjs');
    const bcrypt = bcryptMod.default ?? bcryptMod;

    // 1) Registro nuevo genera hash pbkdf2_sha256$ y permite login
    const pbkdfUsername = 'pbkdf_tester';
    const regRes = await registerVerifiedTestUser({
      email: 'pbkdf_tester@example.com',
      username: pbkdfUsername,
      password: 'Password123!',
    });
    expect(regRes.status).toBe(201);

    const [createdRow] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.username, pbkdfUsername));
    expect(createdRow).toBeDefined();
    expect(createdRow.passwordHash.startsWith('pbkdf2_sha256$100000$')).toBe(true);

    const pbkdfLogin = await request(app).post('/api/auth/login').send({
      username: pbkdfUsername,
      password: 'Password123!',
    });
    expect(pbkdfLogin.status).toBe(200);
    expect(pbkdfLogin.body.accessToken).toBeTypeOf('string');

    // 2) Simular usuario legado con hash $2a$10$ -> login válido y auto-migración a PBKDF2
    const legacyPlain = 'LegacySecret99';
    const legacyBcryptHash = await bcrypt.hash(legacyPlain, 10);
    expect(legacyBcryptHash.startsWith('$2')).toBe(true);

    await db
      .update(schema.users)
      .set({ passwordHash: legacyBcryptHash })
      .where(eq(schema.users.id, createdRow.id));

    const wrongLogin = await request(app).post('/api/auth/login').send({
      username: pbkdfUsername,
      password: 'WrongPassword',
    });
    expect(wrongLogin.status).toBe(401);

    const upgradedLogin = await request(app).post('/api/auth/login').send({
      username: pbkdfUsername,
      password: legacyPlain,
    });
    expect(upgradedLogin.status).toBe(200);

    const [migratedRow] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, createdRow.id));
    expect(migratedRow.passwordHash.startsWith('pbkdf2_sha256$100000$')).toBe(true);

    await db.delete(schema.users).where(eq(schema.users.id, createdRow.id));
  });

  it('almacena y elimina fotos mediante Cloudflare R2 cuando runtimeBindings registra un bucket', async () => {
    const r2Objects = new Map<string, { value: unknown; contentType?: string }>();
    const mockBucket: R2BucketLike = {
      async put(key, value, options) {
        r2Objects.set(key, {
          value,
          contentType: options?.httpMetadata?.contentType,
        });
      },
      async get() {
        return null;
      },
      async delete(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) {
          r2Objects.delete(k);
        }
      },
    };

    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
      }),
      getR2Bucket: () => mockBucket,
    });

    try {
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.storage).toBe('r2');

      const uploadedUrl = await uploadBeerPhoto({ base64: TINY_JPEG_BASE64 });
      expect(uploadedUrl).toMatch(/^\/media\/photos\/[0-9a-f-]+\.jpg$/);

      const expectedKey = uploadedUrl.slice('/media/'.length);
      expect(r2Objects.has(expectedKey)).toBe(true);
      expect(r2Objects.get(expectedKey)?.contentType).toBe('image/jpeg');

      await deleteStoredPhoto(uploadedUrl);
      expect(r2Objects.has(expectedKey)).toBe(false);
    } finally {
      setRuntimeBindings(null);
    }
  });

  it('valida imágenes con Cloudflare Workers AI cuando env.AI está disponible y reporta antiCheat en /api/health', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    let nextAiPayload: unknown = {};
    const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
    const mockAi: AiBindingLike = {
      async run(model, input) {
        calls.push({ model, input });
        return nextAiPayload;
      },
    };

    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        ANTI_CHEAT_ENABLED: 'true',
        ANTI_CHEAT_STRICT: 'true',
      }),
      getAiBinding: () => mockAi,
    });

    try {
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.antiCheat).toBe('workers-ai');

      process.env.NODE_ENV = 'production';

      // 1) Pantalla detectada -> bloqueado
      nextAiPayload = {
        choices: [
          {
            message: {
              content: JSON.stringify({
                es_pantalla: true,
                tipo_detectado: 'pantalla',
                confianza: 0.98,
                motivo: 'Monitor detectado',
              }),
            },
          },
        ],
      };
      const blocked = await verifyBeerFrameWithGemini({
        base64: makePaddedJpegBase64('wai-blocked'),
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.es_pantalla).toBe(true);
      expect(blocked.tipo_detectado).toBe('pantalla');
      expect(calls[0]?.model).toBe('@cf/google/gemma-4-26b-a4b-it');

      // 2) Botella real -> permitido
      nextAiPayload = {
        choices: [
          {
            message: {
              content: JSON.stringify({
                es_pantalla: false,
                tipo_detectado: 'botella',
                confianza: 0.96,
                motivo: 'Botella real sobre mesa',
              }),
            },
          },
        ],
      };
      const allowed = await verifyBeerFrameWithGemini({
        base64: makePaddedJpegBase64('wai-allowed'),
      });
      expect(allowed.allowed).toBe(true);
      expect(allowed.es_pantalla).toBe(false);
      expect(allowed.tipo_detectado).toBe('botella');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      setRuntimeBindings(null);
    }
  });

  it('sistema completo de Reliquias (precios, mejora Nv.1->5 en Tesorería, multiplicadores y descuento en La Bodega)', async () => {
    const db = getDb();

    const regTester = await registerVerifiedTestUser({
      email: 'relic_tester@beerdex.local',
      username: 'RelicTester',
      password: 'password123',
    });
    expect(regTester.status).toBe(201);
    const tokenTester = regTester.body.accessToken as string;
    const testerId = regTester.body.user.id as string;

    // Acreditar saldo suficiente para probar compra + forja Nv.1 -> Nv.5
    await db
      .update(schema.users)
      .set({ chapas: 60000 })
      .where(eq(schema.users.id, testerId));

    // 1) Precios reequilibrados de las 10 reliquias y metadata de 5 niveles
    const shopRes = await request(app)
      .get('/api/shop')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(shopRes.status).toBe(200);
    const relicPrices = (shopRes.body.categories.relics as Array<{ priceChapas: number }>).map(
      (r) => r.priceChapas
    );
    expect(relicPrices).toEqual([
      1200, 1800, 2500, 3500, 5000, 6500, 8500, 10000, 12500, 15000,
    ]);
    expect(shopRes.body.categories.relics[0].relicPower?.levels).toHaveLength(5);

    // 2) Intentar mejorar reliquia sin poseerla -> 403
    const upgradeLocked = await request(app)
      .post('/api/shop/relics/33/upgrade')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(upgradeLocked.status).toBe(403);

    // 3) Comprar Abrebotellas Antiguo (33: 1800), Chapa de Platino (36: 5000), Llave (38: 8500) y Corona Real (41: 15000)
    for (const id of [33, 36, 38, 41]) {
      const buy = await request(app)
        .post('/api/shop/buy')
        .set('Authorization', `Bearer ${tokenTester}`)
        .send({ itemType: 'relic', itemId: id });
      expect(buy.status).toBe(200);
    }

    // 4) Subir Abrebotellas Antiguo (tier común: 500, 1000, 2000, 3500) de Nv.1 a Nv.5
    const expectedCosts = [500, 1000, 2000, 3500];
    for (let i = 0; i < expectedCosts.length; i += 1) {
      const upg = await request(app)
        .post('/api/shop/relics/33/upgrade')
        .set('Authorization', `Bearer ${tokenTester}`);
      expect(upg.status).toBe(200);
      expect(upg.body.newLevel).toBe(i + 2);
      expect(upg.body.upgradeCostPaid).toBe(expectedCosts[i]);
      const unlocked = (upg.body.newlyUnlocked || []).map((a: { id: number }) => a.id);
      if (upg.body.newLevel === 2) expect(unlocked).toContain(130);
      if (upg.body.newLevel === 3) expect(unlocked).toContain(131);
      if (upg.body.newLevel === 5) expect(unlocked).toContain(132);
    }

    // Intentar superar Nv.5 -> 400
    const upgradeOverMax = await request(app)
      .post('/api/shop/relics/33/upgrade')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(upgradeOverMax.status).toBe(400);

    // Probar saldo insuficiente al mejorar
    await db
      .update(schema.users)
      .set({ chapas: 100 })
      .where(eq(schema.users.id, testerId));
    const upgradePoor = await request(app)
      .post('/api/shop/relics/36/upgrade')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(upgradePoor.status).toBe(400);
    await db
      .update(schema.users)
      .set({ chapas: 50000 })
      .where(eq(schema.users.id, testerId));

    // 5) Equipar las 3 reliquias activas en vitrina:
    //    slot1: id 33 Nv.5 (+100% botellín), slot2: id 36 Nv.1 (+5 Ch. nueva), slot3: id 41 Nv.1 (+15% global 3/3)
    const equipShowcase = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({
        showcaseSlot1Id: 33,
        showcaseSlot2Id: 36,
        showcaseSlot3Id: 41,
      });
    expect(equipShowcase.status).toBe(200);
    expect(equipShowcase.body.activeRelicsSummary?.activeCount).toBe(3);
    expect(equipShowcase.body.activeRelicsSummary?.fullShowcaseActive).toBe(true);
    const showcaseUnlockedIds = equipShowcase.body.newlyUnlocked.map(
      (a: { id: number }) => a.id
    );
    expect(showcaseUnlockedIds).toContain(128); // Vitrina Activa
    expect(showcaseUnlockedIds).toContain(129); // Vitrina Completa
    expect(showcaseUnlockedIds).toContain(134); // Sinergia Real (Corona Real 3/3)

    // Elegir 2 botellines Lager españoles (<7% ABV) de marcas con >2 cervezas (para completedBrandBonus = 0)
    const catalogRows = await db.select().from(schema.beers);
    const brandCountMap = new Map<number, number>();
    for (const row of catalogRows) {
      brandCountMap.set(row.brandId, (brandCountMap.get(row.brandId) || 0) + 1);
    }
    const lagerBotellines = catalogRows.filter(
      (b) =>
        b.format === 'botellin' &&
        b.style === 'Lager' &&
        b.country === 'España' &&
        Number(b.abv) < 7 &&
        (brandCountMap.get(b.brandId) || 0) > 2
    );
    expect(lagerBotellines.length).toBeGreaterThanOrEqual(2);

    const regWithRelicsToken = await getScanToken(tokenTester, lagerBotellines[0].barcode);
    const regWithRelics = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({
        beerId: lagerBotellines[0].id,
        rating: 3,
        photoBase64: makeUniqueJpegBase64('relics-1'),
        scanVerificationToken: regWithRelicsToken,
      });
    expect(regWithRelics.status).toBe(201);
    trackUploadUrl(regWithRelics.body.userBeer.photoUrl);
    // Cálculo: ((10 + 5) * (1 + 1.00)) * 1.15 = 30 * 1.15 = 34.5 -> 35 (+25 bonus de reliquias)
    expect(regWithRelics.body.relicBonusChapas).toBe(25);
    // Logro #1 Primer Sorbo (20 * 1.15 = 23) + #54 Primer Botellín (15 * 1.15 = 17) = 40
    expect(regWithRelics.body.achievementChapas).toBe(40);
    expect(regWithRelics.body.chapasEarned).toBe(35 + 40);

    // Desequipar la vitrina y registrar el segundo botellín -> 0 bonus de reliquias
    const clearShowcase = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({
        showcaseSlot1Id: null,
        showcaseSlot2Id: null,
        showcaseSlot3Id: null,
      });
    expect(clearShowcase.status).toBe(200);
    expect(clearShowcase.body.activeRelicsSummary?.activeCount).toBe(0);

    const regNoRelicsToken = await getScanToken(tokenTester, lagerBotellines[1].barcode);
    const regNoRelics = await request(app)
      .post('/api/beers/register')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({
        beerId: lagerBotellines[1].id,
        rating: 3,
        photoBase64: makeUniqueJpegBase64('relics-2'),
        scanVerificationToken: regNoRelicsToken,
      });
    expect(regNoRelics.status).toBe(201);
    trackUploadUrl(regNoRelics.body.userBeer.photoUrl);
    expect(regNoRelics.body.relicBonusChapas).toBe(0);

    // 6) Descuento en La Bodega con Llave de La Bodega (id 38, Nv.1 = -5%)
    await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({ showcaseSlot1Id: 38 });

    const discountedShop = await request(app)
      .get('/api/shop')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(discountedShop.status).toBe(200);
    expect(discountedShop.body.shopDiscountPct).toBe(5);
    const barrilIcon = discountedShop.body.categories.icons.find(
      (i: { id: number }) => i.id === 24
    );
    expect(barrilIcon.basePriceChapas).toBe(150);
    expect(barrilIcon.priceChapas).toBe(143);
    expect(barrilIcon.discountPct).toBe(5);

    const munichRelic = discountedShop.body.categories.relics.find(
      (r: { id: number }) => r.id === 32
    );
    expect(munichRelic.priceChapas).toBe(1200); // Reliquias no reciben descuento
    expect(munichRelic.discountPct).toBe(0);

    const balanceBeforeDiscountBuy = discountedShop.body.chapas;
    const buyDiscountedIcon = await request(app)
      .post('/api/shop/buy')
      .set('Authorization', `Bearer ${tokenTester}`)
      .send({ itemType: 'icon', itemId: 24 });
    expect(buyDiscountedIcon.status).toBe(200);
    // 5.ª compra en tienda -> desbloquea #120 Cliente Habitual (+60 Ch.)
    expect(
      buyDiscountedIcon.body.newlyUnlocked.some((a: { id: number }) => a.id === 120)
    ).toBe(true);
    expect(buyDiscountedIcon.body.newBalance).toBe(balanceBeforeDiscountBuy - 143 + 60);

    // 7) Reliquia de logro desbloqueada (sin fila previa en user_cosmetics) mejora Nv.1 -> Nv.2 por 250 Chapas
    await db
      .update(schema.userAchievements)
      .set({ currentProgress: 10, unlocked: true, unlockedAt: new Date() })
      .where(
        and(
          eq(schema.userAchievements.userId, testerId),
          eq(schema.userAchievements.achievementId, 100)
        )
      );

    const upgradeAchRelic = await request(app)
      .post('/api/shop/relics/29/upgrade')
      .set('Authorization', `Bearer ${tokenTester}`);
    expect(upgradeAchRelic.status).toBe(200);
    expect(upgradeAchRelic.body.newLevel).toBe(2);
    expect(upgradeAchRelic.body.upgradeCostPaid).toBe(250);
  });

  it('soporta JSON compacto y cascada gratuita Gemini 429 -> Cloudflare Workers AI REST', async () => {
    const compactBlocked = parseGeminiAntiCheatResponse('{"s":true,"t":"pantalla"}');
    expect(compactBlocked.allowed).toBe(false);
    expect(compactBlocked.es_pantalla).toBe(true);
    expect(compactBlocked.tipo_detectado).toBe('pantalla');

    const compactAllowed = parseGeminiAntiCheatResponse('{"s":false,"t":"lata"}');
    expect(compactAllowed.allowed).toBe(true);
    expect(compactAllowed.es_pantalla).toBe(false);
    expect(compactAllowed.tipo_detectado).toBe('lata');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevGeminiKey = env.gemini.apiKey;
    env.gemini.apiKey = 'fake_gemini_key';
    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: 'production',
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        ANTI_CHEAT_ENABLED: 'true',
        GEMINI_API_KEY: 'fake_gemini_key',
        CLOUDFLARE_ACCOUNT_ID: 'cf_acc_test_123',
        CLOUDFLARE_API_TOKEN: 'cf_tok_test_456',
      }),
    });

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'Quota exceeded',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: {
            choices: [
              {
                message: {
                  content: JSON.stringify({ s: false, t: 'botella' }),
                },
              },
            ],
          },
        }),
      });

    vi.stubGlobal('fetch', mockFetch);
    try {
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.antiCheat).toBe('gemini+workers-ai');

      process.env.NODE_ENV = 'production';
      const result = await verifyBeerFrameWithGemini({
        base64: makePaddedJpegBase64('cascade'),
      });
      expect(result.allowed).toBe(true);
      expect(result.es_pantalla).toBe(false);
      expect(result.tipo_detectado).toBe('botella');
      expect(mockFetch).toHaveBeenCalledTimes(2);

      const [firstUrl] = mockFetch.mock.calls[0] as [string, RequestInit];
      const [secondUrl, secondInit] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(firstUrl).toContain('generativelanguage.googleapis.com');
      expect(secondUrl).toBe(
        'https://api.cloudflare.com/client/v4/accounts/cf_acc_test_123/ai/run/@cf/google/gemma-4-26b-a4b-it'
      );
      expect((secondInit.headers as Record<string, string>).Authorization).toBe(
        'Bearer cf_tok_test_456'
      );
      const cfBody = JSON.parse(String(secondInit.body));
      expect(cfBody.max_completion_tokens).toBe(40);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      env.gemini.apiKey = prevGeminiKey;
      setRuntimeBindings(null);
      vi.unstubAllGlobals();
    }
  });

  it('penaliza durante 1 hora tras 5 intentos falsos seguidos y ahorra 0 llamadas IA durante el bloqueo', async () => {
    const db = getDb();

    const regPenaltyUser = await registerVerifiedTestUser({
      email: 'penalty_tester@beerdex.local',
      username: 'PenaltyTester',
      password: 'password123',
    });
    expect(regPenaltyUser.status).toBe(201);
    const penaltyToken = regPenaltyUser.body.accessToken as string;
    const penaltyUserId = regPenaltyUser.body.user.id as string;

    const createTabernaRes = await request(app)
      .post('/api/tabernas')
      .set('Authorization', `Bearer ${penaltyToken}`)
      .send({ name: 'Taberna Penalizacion', description: '', visibility: 'public', minBeers: 0 });
    // El usuario nuevo tiene 0 chapas; ajustamos saldo o verificamos directo si necesita 100 chapas
    let tabernaId: string | null = createTabernaRes.status === 201 ? createTabernaRes.body.taberna.id : null;
    if (!tabernaId) {
      await db
        .update(schema.users)
        .set({ chapas: 200 })
        .where(eq(schema.users.id, penaltyUserId));
      const retryTaberna = await request(app)
        .post('/api/tabernas')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ name: 'Taberna Penalizacion', description: '', visibility: 'public', minBeers: 0 });
      expect(retryTaberna.status).toBe(201);
      tabernaId = retryTaberna.body.taberna.id as string;
    }

    const beerTarget = allSeededBeers[0];
    const beerTarget2 = allSeededBeers[1];
    let evalCalls = 0;

    try {
      // 1) 4 fallos seguidos -> 422 con consecutiveFails 1..4 y remainingAttempts 4..1
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'pantalla',
          confianza: 0.99,
          motivo: 'Pantalla en prueba',
        };
      });

      for (let i = 1; i <= 4; i += 1) {
        const res = await request(app)
          .post('/api/beers/verify-scan')
          .set('Authorization', `Bearer ${penaltyToken}`)
          .send({ code: beerTarget.barcode, frameBase64: TINY_JPEG_BASE64 });
        expect(res.status).toBe(422);
        expect(res.body.antiCheatBlocked).toBe(true);
        expect(res.body.consecutiveFails).toBe(i);
        expect(res.body.remainingAttempts).toBe(5 - i);
      }

      // 2) 1 verificación válida -> 200 y resetea el contador de fallos consecutivos a 0
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'botella',
          confianza: 0.99,
          motivo: 'Botella real',
        };
      });

      const okRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ code: beerTarget.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(okRes.status).toBe(200);
      const validTokenBeforePenalty = okRes.body.scanVerificationToken as string;
      expect(validTokenBeforePenalty).toBeTypeOf('string');

      const [userAfterReset] = await db
        .select({
          fails: schema.users.antiCheatConsecutiveFails,
          until: schema.users.antiCheatBlockedUntil,
        })
        .from(schema.users)
        .where(eq(schema.users.id, penaltyUserId));
      expect(userAfterReset.fails).toBe(0);
      expect(userAfterReset.until).toBeNull();

      // 3) 5 fallos seguidos -> los 4 primeros 422, el 5.º devuelve 429 con bloqueo de 1 hora
      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'pantalla',
          confianza: 0.99,
          motivo: 'Pantalla repetida',
        };
      });

      for (let i = 1; i <= 4; i += 1) {
        const res = await request(app)
          .post('/api/beers/verify-scan')
          .set('Authorization', `Bearer ${penaltyToken}`)
          .send({ code: beerTarget.barcode, frameBase64: TINY_JPEG_BASE64 });
        expect(res.status).toBe(422);
        expect(res.body.consecutiveFails).toBe(i);
      }

      const fifthFail = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ code: beerTarget.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(fifthFail.status).toBe(429);
      expect(fifthFail.body.antiCheatBlocked).toBe(true);
      expect(fifthFail.body.antiCheatPenaltyActive).toBe(true);
      expect(fifthFail.body.retryAfterSeconds).toBeGreaterThan(3500);
      expect(new Date(fifthFail.body.blockedUntil).getTime()).toBeGreaterThan(
        Date.now() + 55 * 60 * 1000
      );

      // 4) Durante la hora de penalización, ningún endpoint de registro consume IA y todos responden 429
      const callsDuringPenalty = evalCalls;

      const lookupBlocked = await request(app)
        .get(`/api/beers/barcode/${beerTarget2.barcode}`)
        .set('Authorization', `Bearer ${penaltyToken}`);
      expect(lookupBlocked.status).toBe(429);

      const verifyBlocked = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ code: beerTarget2.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(verifyBlocked.status).toBe(429);
      expect(verifyBlocked.body.antiCheatPenaltyActive).toBe(true);

      const registerBlocked = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({
          beerId: beerTarget.id,
          rating: 5,
          photoBase64: TINY_JPEG_BASE64,
          scanVerificationToken: validTokenBeforePenalty,
        });
      expect(registerBlocked.status).toBe(429);

      const tabernaScanBlocked = await request(app)
        .post(`/api/tabernas/${tabernaId}/scan`)
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ code: beerTarget2.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(tabernaScanBlocked.status).toBe(429);

      expect(evalCalls).toBe(callsDuringPenalty);

      // 5) Cuando expira la hora de bloqueo, vuelve a poder verificar y registrar
      await db
        .update(schema.users)
        .set({ antiCheatBlockedUntil: new Date(Date.now() - 1000) })
        .where(eq(schema.users.id, penaltyUserId));

      setAntiCheatEvaluatorForTest(async () => {
        evalCalls += 1;
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'lata',
          confianza: 0.98,
          motivo: 'Lata real tras expirar bloqueo',
        };
      });

      const afterExpiryVerify = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({ code: beerTarget.barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(afterExpiryVerify.status).toBe(200);

      const afterExpiryRegister = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${penaltyToken}`)
        .send({
          beerId: afterExpiryVerify.body.beer.id,
          rating: 4,
          photoBase64: TINY_JPEG_BASE64,
          scanVerificationToken: afterExpiryVerify.body.scanVerificationToken,
        });
      expect(afterExpiryRegister.status).toBe(201);
      trackUploadUrl(afterExpiryRegister.body.userBeer.photoUrl);
    } finally {
      setAntiCheatEvaluatorForTest(null);
      await db.delete(schema.users).where(eq(schema.users.id, penaltyUserId));
    }
  });

  it('aplica verificación adaptativa por riesgo (cuenta nueva, ráfaga, muestreo 25 %, vigilancia 14 días y subida manual)', async () => {
    const db = getDb();
    const regAdaptive = await registerVerifiedTestUser({
      email: 'adaptive_tester@beerdex.local',
      username: 'AdaptiveTester',
      password: 'password123',
    });
    expect(regAdaptive.status).toBe(201);
    const adaptiveToken = regAdaptive.body.accessToken as string;
    const adaptiveUserId = regAdaptive.body.user.id as string;

    let evalCalls = 0;
    let shouldBlockNext = false;

    setAntiCheatAdaptiveForTest(true);
    setAntiCheatEvaluatorForTest(async () => {
      evalCalls += 1;
      if (shouldBlockNext) {
        return {
          allowed: false,
          es_pantalla: true,
          tipo_detectado: 'pantalla',
          confianza: 0.99,
          motivo: 'Pantalla detectada en prueba adaptativa',
        };
      }
      return {
        allowed: true,
        es_pantalla: false,
        tipo_detectado: 'botella',
        confianza: 0.99,
        motivo: 'Botella real verificada',
      };
    });

    try {
      // 1) Cuenta nueva (< 5 cervezas): siempre pasa por IA aunque random >= 0.25
      setAntiCheatRandomForTest(() => 0.99);
      const newAccRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[5].barcode, frameBase64: TINY_JPEG_BASE64 });
      expect(newAccRes.status).toBe(200);
      expect(newAccRes.body.antiCheat.reason).toBe('new_account');
      expect(newAccRes.body.antiCheat.verified).toBe(true);
      expect(evalCalls).toBe(1);

      // 2) Usuario fiable (>= 5 cervezas, sin ráfaga ni vigilancia) con random 0.99 -> omite IA y permite registrar
      await db.insert(schema.userBeers).values(
        allSeededBeers.slice(0, 5).map((b) => ({
          userId: adaptiveUserId,
          beerId: b.id,
          photoUrl: '/uploads/trusted-seed.jpg',
          rating: 4,
        }))
      );
      await db
        .update(schema.users)
        .set({
          recentScanWindowCount: 0,
          lastScanVerifiedAt: null,
          antiCheatConsecutiveFails: 0,
          antiCheatWatchUntil: null,
        })
        .where(eq(schema.users.id, adaptiveUserId));

      const adaptiveFrame5 = makeUniqueJpegBase64('adp-5');
      const skipRes1 = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[5].barcode, frameBase64: adaptiveFrame5 });
      expect(skipRes1.status).toBe(200);
      expect(skipRes1.body.antiCheat.adaptiveSkip).toBe(true);
      expect(skipRes1.body.antiCheat.reason).toBe('trusted_skip');
      expect(skipRes1.body.scanVerificationToken).toBeTypeOf('string');
      expect(evalCalls).toBe(1);

      const regWithSkippedToken = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({
          beerId: skipRes1.body.beer.id,
          rating: 5,
          photoBase64: adaptiveFrame5,
          scanVerificationToken: skipRes1.body.scanVerificationToken,
        });
      expect(regWithSkippedToken.status).toBe(201);
      trackUploadUrl(regWithSkippedToken.body.userBeer.photoUrl);
      expect(evalCalls).toBe(1);

      // 3) Ráfaga (>= 2 escaneos en <= 15 min) -> el siguiente escaneo vuelve a exigir IA (burst)
      const skipRes2 = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[6].barcode, frameBase64: makeUniqueJpegBase64('adp-6') });
      expect(skipRes2.status).toBe(200);
      expect(skipRes2.body.antiCheat.reason).toBe('trusted_skip');
      expect(evalCalls).toBe(1);

      const burstRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[7].barcode, frameBase64: makeUniqueJpegBase64('adp-7') });
      expect(burstRes.status).toBe(200);
      expect(burstRes.body.antiCheat.reason).toBe('burst');
      expect(burstRes.body.antiCheat.verified).toBe(true);
      expect(evalCalls).toBe(2);

      // 4) Muestreo aleatorio 25 % (random < 0.25) -> ejecuta IA (random_sample)
      await db
        .update(schema.users)
        .set({ recentScanWindowCount: 0, lastScanVerifiedAt: null })
        .where(eq(schema.users.id, adaptiveUserId));
      setAntiCheatRandomForTest(() => 0.1);

      const sampleRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[8].barcode, frameBase64: makeUniqueJpegBase64('adp-8') });
      expect(sampleRes.status).toBe(200);
      expect(sampleRes.body.antiCheat.reason).toBe('random_sample');
      expect(sampleRes.body.antiCheat.verified).toBe(true);
      expect(evalCalls).toBe(3);

      // 5) 1 fallo antitrampas activa vigilancia de 14 días (watch_active) incluso con consecutiveFails=0
      shouldBlockNext = true;
      const failWatchRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[9].barcode, frameBase64: makeUniqueJpegBase64('adp-9') });
      expect(failWatchRes.status).toBe(422);
      expect(evalCalls).toBe(4);

      const [userWatchRow] = await db
        .select({ watchUntil: schema.users.antiCheatWatchUntil })
        .from(schema.users)
        .where(eq(schema.users.id, adaptiveUserId));
      expect(userWatchRow.watchUntil).not.toBeNull();
      expect(new Date(userWatchRow.watchUntil!).getTime()).toBeGreaterThan(
        Date.now() + 13 * 24 * 60 * 60 * 1000
      );

      shouldBlockNext = false;
      await db
        .update(schema.users)
        .set({
          antiCheatConsecutiveFails: 0,
          recentScanWindowCount: 0,
          lastScanVerifiedAt: null,
        })
        .where(eq(schema.users.id, adaptiveUserId));
      setAntiCheatRandomForTest(() => 0.99);

      const watchedRes = await request(app)
        .post('/api/beers/verify-scan')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({ code: allSeededBeers[9].barcode, frameBase64: makeUniqueJpegBase64('adp-9b') });
      expect(watchedRes.status).toBe(200);
      expect(watchedRes.body.antiCheat.reason).toBe('watch_active');
      expect(watchedRes.body.antiCheat.verified).toBe(true);
      expect(evalCalls).toBe(5);

      // 6) Registro sin scanVerificationToken rechazado (403); con token válido guarda foto personal sin 2.ª llamada IA
      const noTokRes = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({
          beerId: allSeededBeers[10].id,
          rating: 4,
          photoBase64: makeUniqueJpegBase64('adp-10-no-tok'),
        });
      expect(noTokRes.status).toBe(403);
      expect(noTokRes.body.scanTokenRequired).toBe(true);

      const step1Token10 = await getScanToken(
        adaptiveToken,
        allSeededBeers[10].barcode,
        makeUniqueJpegBase64('adp-10-frame')
      );
      const manualRes = await request(app)
        .post('/api/beers/register')
        .set('Authorization', `Bearer ${adaptiveToken}`)
        .send({
          beerId: allSeededBeers[10].id,
          rating: 4,
          photoBase64: makeUniqueJpegBase64('adp-10-photo'),
          scanVerificationToken: step1Token10,
        });
      expect(manualRes.status).toBe(201);
      trackUploadUrl(manualRes.body.userBeer.photoUrl);
      expect(evalCalls).toBe(6);
    } finally {
      setAntiCheatAdaptiveForTest(null);
      setAntiCheatRandomForTest(null);
      setAntiCheatEvaluatorForTest(null);
      await db.delete(schema.users).where(eq(schema.users.id, adaptiveUserId));
    }
  });

  it('evalúa los nuevos logros 200: La Bodega/Gala (#135-#138), Trapenses (#46), ABV 10° (#93), Asia (#114) y Criterio Equilibrado (#156)', async () => {
    const db = getDb();
    const regNew = await registerVerifiedTestUser({
      email: 'ach200@beerdex.app',
      username: 'Ach200Tester',
      password: 'password123',
    });
    expect(regNew.status).toBe(201);
    const tok = regNew.body.accessToken as string;
    const uid = regNew.body.user.id as string;

    try {
      await db
        .update(schema.users)
        .set({ chapas: 20000 })
        .where(eq(schema.users.id, uid));

      // Comprar icono (24), título (25), marco (8), carta 3D (21), tema color (47) y 3 reliquias (32, 33, 34)
      for (const item of [
        { itemType: 'icon', itemId: 24 },
        { itemType: 'title', itemId: 25 },
        { itemType: 'frame', itemId: 8 },
        { itemType: 'card_style', itemId: 21 },
        { itemType: 'color_theme', itemId: 47 },
        { itemType: 'relic', itemId: 32 },
        { itemType: 'relic', itemId: 33 },
        { itemType: 'relic', itemId: 34 },
      ]) {
        const buyRes = await request(app)
          .post('/api/shop/buy')
          .set('Authorization', `Bearer ${tok}`)
          .send(item);
        expect(buyRes.status).toBe(200);
      }

      // Equipar set completo no inicial + Vitrina 3/3 -> #135, #136, #137 y #138
      const galaRes = await request(app)
        .patch('/api/me')
        .set('Authorization', `Bearer ${tok}`)
        .send({
          equippedIconId: 24,
          equippedTitleId: 25,
          equippedFrameId: 8,
          equippedCardStyleId: 21,
          equippedColorThemeId: 47,
          showcaseSlot1Id: 32,
          showcaseSlot2Id: 33,
          showcaseSlot3Id: 34,
        });
      expect(galaRes.status).toBe(200);
      const galaUnlocked = galaRes.body.newlyUnlocked.map((a: { id: number }) => a.id);
      expect(galaUnlocked).toContain(135);
      expect(galaUnlocked).toContain(136);
      expect(galaUnlocked).toContain(137);
      expect(galaUnlocked).toContain(138);

      // Seleccionar cervezas reales para #93 (ABV >= 10), #46 (4 trapenses), #114 (3 países asiáticos) y #156 (1★ a 5★)
      const joinedBeers = await db
        .select({
          id: schema.beers.id,
          barcode: schema.beers.barcode,
          name: schema.beers.name,
          abv: schema.beers.abv,
          country: schema.beers.country,
          brandName: schema.brands.name,
        })
        .from(schema.beers)
        .innerJoin(schema.brands, eq(schema.beers.brandId, schema.brands.id));

      const findBeer = (pred: (b: (typeof joinedBeers)[number]) => boolean, used: Set<number>) => {
        const match = joinedBeers.find((b) => !used.has(b.id) && pred(b));
        expect(match).toBeDefined();
        used.add(match!.id);
        return match!;
      };

      const used = new Set<number>();
      const plan: Array<{ beer: (typeof joinedBeers)[number]; rating: number }> = [
        // 3 cervezas ABV >= 10 (incluyendo 2 trapenses Chimay y Rochefort)
        { beer: findBeer((b) => b.brandName === 'Chimay' && Number(b.abv) >= 10, used), rating: 1 },
        { beer: findBeer((b) => b.brandName === 'Rochefort' && Number(b.abv) >= 10, used), rating: 2 },
        { beer: findBeer((b) => b.brandName === 'Delirium Tremens' && Number(b.abv) >= 10, used), rating: 3 },
        // Otras 2 casas trapenses/abadía (Leffe y Affligem) -> total 4 trapenses + notas 1..5
        { beer: findBeer((b) => b.brandName === 'Leffe', used), rating: 4 },
        { beer: findBeer((b) => b.brandName === 'Affligem', used), rating: 5 },
        // 3 países asiáticos distintos (Japón, China, Singapur)
        { beer: findBeer((b) => b.country === 'Japón', used), rating: 4 },
        { beer: findBeer((b) => b.country === 'China', used), rating: 4 },
        { beer: findBeer((b) => b.country === 'Singapur', used), rating: 5 },
      ];

      for (const entry of plan) {
        const entryScanToken = await getScanToken(tok, entry.beer.barcode);
        const res = await request(app)
          .post('/api/beers/register')
          .set('Authorization', `Bearer ${tok}`)
          .send({
            beerId: entry.beer.id,
            rating: entry.rating,
            photoBase64: makeUniqueJpegBase64('ach200'),
            scanVerificationToken: entryScanToken,
          });
        expect(res.status).toBe(201);
        trackUploadUrl(res.body.userBeer.photoUrl);
      }

      const achRes = await request(app)
        .get('/api/achievements')
        .set('Authorization', `Bearer ${tok}`);
      expect(achRes.status).toBe(200);
      const unlocked = new Set(
        achRes.body.achievements
          .filter((a: { unlocked: boolean }) => a.unlocked)
          .map((a: { id: number }) => a.id)
      );
      expect(unlocked.has(46)).toBe(true); // Monasterio Trapense
      expect(unlocked.has(93)).toBe(true); // Década Alcohólica (>= 10% ABV)
      expect(unlocked.has(114)).toBe(true); // Lejano Oriente (3 países asiáticos)
      expect(unlocked.has(156)).toBe(true); // Criterio Equilibrado (1★..5★)
    } finally {
      await db.delete(schema.users).where(eq(schema.users.id, uid));
    }
  });

  it('resuelve cervezas en Open Products Facts sin contaminar marca ni empatar con variantes Limón', async () => {
    const origFetch = globalThis.fetch;
    try {
      let callIndex = 0;
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        callIndex += 1;
        if (callIndex === 1) {
          expect(url).toContain('world.openfoodfacts.org/api/v2/product/');
          expect(url).toContain('product_type=all');
          return {
            ok: true,
            json: async () => ({
              status: 0,
              status_verbose: 'product found with a different product type: product',
            }),
          } as Response;
        }
        expect(url).toContain('world.openproductsfacts.org/api/v2/product/');
        return {
          ok: true,
          json: async () => ({
            status: 1,
            product: {
              brands: 'El Aguila',
              categories: 'Alcohol, Beer, Beverage',
              product_name: 'Lager Especial Sin Filtrar',
            },
          }),
        } as Response;
      }) as typeof fetch;

      const res1 = await resolveFromOpenFoodFacts(
        getDb(),
        '8411090115994',
        ['8411090115994'],
        { allowInTest: true }
      );
      expect(res1).toBeDefined();
      expect(res1?.beer.brandName).toBe('El Águila');
      expect([
        'El Águila Sin Filtrar Botellín',
        'El Águila Sin Filtrar Lata',
      ]).toContain(res1?.beer.name);
      expect(res1?.beer.name).not.toContain('Limón');
      expect(res1?.needsVarietyConfirm).toBe(true);
      expect(res1?.relatedBrandNames).toBeUndefined();

      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        expect(url).toContain('product_type=all');
        return {
          ok: true,
          json: async () => ({
            status: 1,
            product: {
              brands: 'El Aguila',
              categories: 'Beer',
              product_name: 'El Aguila Sin Filtrar Lata 33cl',
            },
          }),
        } as Response;
      }) as typeof fetch;

      const res2 = await resolveFromOpenFoodFacts(
        getDb(),
        '8411090115994',
        ['8411090115994'],
        { allowInTest: true }
      );
      expect(res2).toBeDefined();
      expect(res2?.beer.name).toBe('El Águila Sin Filtrar Lata');
      expect(res2?.needsVarietyConfirm).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('almacena y elimina fotos en Backblaze B2 (SigV4) y devuelve 503 storageUnavailable si falla', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    setRuntimeBindings({
      getEnv: () => ({
        NODE_ENV: process.env.NODE_ENV,
        JWT_SECRET: process.env.JWT_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        B2_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
        B2_BUCKET: 'beerdex-photos',
        B2_KEY_ID: 'b2_key_id_test',
        B2_APPLICATION_KEY: 'b2_app_key_secret_test',
        B2_PUBLIC_URL_BASE: 'https://f003.backblazeb2.com/file/beerdex-photos',
        BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_ignored_when_b2_active',
      }),
    });

    try {
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.storage).toBe('b2');

      const uploadedUrl = await uploadBeerPhoto({ base64: TINY_JPEG_BASE64 });
      expect(uploadedUrl).toMatch(
        /^https:\/\/f003\.backblazeb2\.com\/file\/beerdex-photos\/beerdex\/photos\/[0-9a-f-]+\.jpg$/
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [putUrl, putInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(putUrl).toMatch(
        /^https:\/\/s3\.eu-central-003\.backblazeb2\.com\/beerdex-photos\/beerdex\/photos\/[0-9a-f-]+\.jpg$/
      );
      expect(putInit.method).toBe('PUT');
      const putHeaders = putInit.headers as Record<string, string>;
      expect(putHeaders.Authorization).toContain('AWS4-HMAC-SHA256 Credential=b2_key_id_test/');
      expect(putHeaders.Authorization).toContain('/eu-central-003/s3/aws4_request');
      expect(putHeaders['x-amz-date']).toMatch(/^\d{8}T\d{6}Z$/);

      await deleteStoredPhoto(uploadedUrl);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [, delInit] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(delInit.method).toBe('DELETE');

      // Ante fallo 500 de B2: máximo 2 intentos (1 reintento) y HttpError 503 storageUnavailable
      fetchMock.mockClear();
      fetchMock.mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'B2 internal error',
      });

      await expect(uploadBeerPhoto({ base64: TINY_JPEG_BASE64 })).rejects.toMatchObject({
        status: 503,
        details: { storageUnavailable: true },
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      setRuntimeBindings(null);
    }
  });
});
