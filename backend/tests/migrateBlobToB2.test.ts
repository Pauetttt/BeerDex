import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = 'pglite://memory';
process.env.JWT_SECRET = 'test_jwt_secret_migrate_1234567890';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_migrate_1234567890';
process.env.NODE_ENV = 'test';
process.env.EMAIL_VERIFICATION_DEV_BYPASS = 'true';

import { app } from '../src/app';
import { closeDb, getDb, initDb, schema } from '../src/db';
import { seedDatabase } from '../src/db/seedData';
import {
  MigrationB2Adapter,
  runBlobToB2Migration,
} from '../src/scripts/migrateBlobToB2';
import { registerVerifiedTestUser } from './helpers/authTestHelper';

function makeValidJpeg(tag: string): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from(tag),
    Buffer.alloc(128, 7),
    Buffer.from([0xff, 0xd9]),
  ]);
}

describe('Vercel Blob -> Backblaze B2 Migration & Proxy Suite', () => {
  let userId = '';
  let allBeers: Array<typeof schema.beers.$inferSelect> = [];
  let tempDir = '';

  beforeAll(async () => {
    const db = await initDb('pglite://memory');
    await seedDatabase(db);
    allBeers = await db.select().from(schema.beers);
    const reg = await registerVerifiedTestUser({
      email: 'migrate_blob@beerdex.app',
      username: 'MigrateUser',
      password: 'password123',
    });
    userId = reg.body.user.id;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'beerdex-mig-'));
  });

  afterAll(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
    await closeDb();
  });

  it('1) dry-run no muta Neon ni sube a B2', async () => {
    const db = getDb();
    const img = makeValidJpeg('dry-run-1');
    const [inserted] = await db
      .insert(schema.userBeers)
      .values({
        userId,
        beerId: allBeers[0].id,
        photoUrl: 'https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/dry1.jpg',
        rating: 5,
      })
      .returning();

    let putCalls = 0;
    const b2: MigrationB2Adapter = {
      headObject: async () => ({ exists: false }),
      putObject: async () => {
        putCalls += 1;
        return '/api/media/b2/beerdex/photos/x.jpg';
      },
      buildUrl: (k) => `/api/media/b2/${k}`,
    };

    const report = await runBlobToB2Migration(db, {
      execute: false,
      probe: false,
      concurrency: 2,
      delayMs: 0,
      backfillSha256: true,
      reportPath: path.join(tempDir, 'dry.json'),
      onlyIds: [inserted.id],
      b2,
      fetcher: async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => img.buffer.slice(img.byteOffset, img.byteOffset + img.byteLength),
      }),
    });

    expect(putCalls).toBe(0);
    expect(report.totals.dryRunOk).toBe(1);
    const [after] = await db
      .select()
      .from(schema.userBeers)
      .where(eq(schema.userBeers.id, inserted.id));
    expect(after.photoUrl).toContain('blob.vercel-storage.com');
  });

  it('2) execute migra a B2, verifica HEAD, rellena photoSha256 y maneja colisión 23505 sin fallar', async () => {
    const db = getDb();
    const sharedImg = makeValidJpeg('shared-collision');
    const [row1, row2] = await db
      .insert(schema.userBeers)
      .values([
        {
          userId,
          beerId: allBeers[1].id,
          photoUrl: 'https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/r1.jpg',
          rating: 4,
        },
        {
          userId,
          beerId: allBeers[2].id,
          photoUrl: 'https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/r2.jpg',
          rating: 5,
        },
      ])
      .returning();

    const store = new Map<string, Buffer>();
    const b2: MigrationB2Adapter = {
      headObject: async (k) => {
        const b = store.get(k);
        return b ? { exists: true, contentLength: b.length } : { exists: false };
      },
      putObject: async ({ key, body }) => {
        store.set(key, body);
        return `/api/media/b2/${key}`;
      },
      buildUrl: (k) => `/api/media/b2/${k}`,
    };

    const report = await runBlobToB2Migration(db, {
      execute: true,
      probe: false,
      concurrency: 1,
      delayMs: 0,
      backfillSha256: true,
      reportPath: path.join(tempDir, 'exec.json'),
      onlyIds: [row1.id, row2.id],
      b2,
      fetcher: async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () =>
          sharedImg.buffer.slice(sharedImg.byteOffset, sharedImg.byteOffset + sharedImg.byteLength),
      }),
    });

    expect(report.totals.migrated).toBe(2);
    expect(report.totals.sha256Backfilled).toBe(1);
    expect(report.totals.sha256CollisionSkipped).toBe(1);
    expect(report.totals.failed).toBe(0);

    const [u1] = await db.select().from(schema.userBeers).where(eq(schema.userBeers.id, row1.id));
    const [u2] = await db.select().from(schema.userBeers).where(eq(schema.userBeers.id, row2.id));
    expect(u1.photoUrl).toBe(`/api/media/b2/beerdex/photos/${row1.id}.jpg`);
    expect(u2.photoUrl).toBe(`/api/media/b2/beerdex/photos/${row2.id}.jpg`);
    const expectedSha = crypto.createHash('sha256').update(sharedImg).digest('hex');
    expect([u1.photoSha256, u2.photoSha256].sort()).toEqual([expectedSha, null].sort());
  });

  it('3) rechaza HTML disfrazado de 200 y activa circuit breaker tras 5x 403 consecutivos', async () => {
    const db = getDb();
    const htmlRow = await db
      .insert(schema.userBeers)
      .values({
        userId,
        beerId: allBeers[3].id,
        photoUrl: 'https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/html.jpg',
        rating: 3,
      })
      .returning();

    const b2: MigrationB2Adapter = {
      headObject: async () => ({ exists: false }),
      putObject: async ({ key }) => `/api/media/b2/${key}`,
      buildUrl: (k) => `/api/media/b2/${k}`,
    };

    const htmlReport = await runBlobToB2Migration(db, {
      execute: true,
      probe: false,
      concurrency: 1,
      delayMs: 0,
      backfillSha256: true,
      reportPath: path.join(tempDir, 'html.json'),
      onlyIds: [htmlRow[0].id],
      b2,
      fetcher: async () => {
        const buf = Buffer.from('<html>403</html>');
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        };
      },
    });
    expect(htmlReport.totals.failed).toBe(1);
    expect(htmlReport.failures[0].stage).toBe('validate');

    const blockedRows = await db
      .insert(schema.userBeers)
      .values(
        Array.from({ length: 6 }, (_, i) => ({
          userId,
          beerId: allBeers[4 + i].id,
          photoUrl: `https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/b${i}.jpg`,
          rating: 4,
        }))
      )
      .returning();

    const cbReport = await runBlobToB2Migration(db, {
      execute: true,
      probe: false,
      concurrency: 1,
      delayMs: 0,
      backfillSha256: true,
      reportPath: path.join(tempDir, 'cb.json'),
      onlyIds: blockedRows.map((r) => r.id),
      b2,
      fetcher: async () => ({
        ok: false,
        status: 403,
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    });
    expect(cbReport.abortedByCircuitBreaker).toBe(true);
    expect(cbReport.totals.failed).toBe(5);
  });

  it('4) proxy /api/media/b2/* devuelve 400/404 ante % malformado o .. sin lanzar 500', async () => {
    const resMalformed = await request(app).get('/api/media/b2/%E0%A4%A');
    expect(resMalformed.status).toBeLessThan(500);

    const resTraversal = await request(app).get('/api/media/b2/beerdex/photos/..%2Fsecret');
    expect(resTraversal.status).toBeLessThan(500);
  });
});
