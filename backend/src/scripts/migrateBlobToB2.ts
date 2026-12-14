import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, inArray, like } from 'drizzle-orm';
import { env, isB2Configured } from '../config/env';
import { AppDatabase, closeDb, initDb, schema } from '../db';
import {
  buildB2PublicUrl,
  headB2Object,
  putB2Object,
} from '../services/b2StorageClient';
import { computeImageSha256, detectMimeFromBuffer } from '../services/storageService';

const MAX_MIGRATION_IMAGE_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_ATTEMPTS = 3;
const CIRCUIT_BREAKER_THRESHOLD = 5;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface BlobRow {
  id: string;
  userId: string;
  beerId: number;
  photoUrl: string;
  photoSha256: string | null;
  registeredAt: Date;
}

export interface MigrationB2Adapter {
  headObject: typeof headB2Object;
  putObject: typeof putB2Object;
  buildUrl: typeof buildB2PublicUrl;
}

export type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

export interface MigrationOptions {
  execute: boolean;
  probe: boolean;
  limit?: number;
  concurrency: number;
  delayMs: number;
  backfillSha256: boolean;
  reportPath: string;
  onlyIds?: string[];
  localDir?: string;
  blobToken?: string;
  b2?: MigrationB2Adapter;
  fetcher?: FetchLike;
}

export interface MigrationItemReport {
  id: string;
  userId: string;
  beerId: number;
  status: 'migrated' | 'dry_run_ok';
  oldPhotoUrl: string;
  newPhotoUrl: string;
  b2Key: string;
  mimeType: string;
  bytes: number;
  sha256: string;
  reusedExistingB2: boolean;
  sha256Action: 'backfilled' | 'preserved' | 'collision_skipped' | 'skipped';
}

export interface MigrationFailureReport {
  id: string;
  oldPhotoUrl: string;
  stage: 'download' | 'validate' | 'upload' | 'verify' | 'db_update';
  httpStatus?: number;
  error: string;
}

export interface MigrationReport {
  startedAt: string;
  finishedAt: string;
  mode: 'dry-run' | 'execute';
  abortedByCircuitBreaker: boolean;
  totals: {
    scanned: number;
    migrated: number;
    dryRunOk: number;
    reusedB2: number;
    sha256Backfilled: number;
    sha256CollisionSkipped: number;
    failed: number;
    totalBytes: number;
  };
  items: MigrationItemReport[];
  failures: MigrationFailureReport[];
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isUniquePhotoShaViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: string; message?: string; cause?: unknown };
  const code = obj.code;
  const message = obj.message || '';
  if (
    code === '23505' ||
    message.includes('user_beers_user_photo_sha256_unique')
  ) {
    return true;
  }
  return obj.cause ? isUniquePhotoShaViolation(obj.cause) : false;
}

async function downloadFromBlobOrLocal(
  row: BlobRow,
  options: {
    localDir?: string;
    blobToken?: string;
    fetcher: FetchLike;
  }
): Promise<{ ok: true; buffer: Buffer } | { ok: false; httpStatus?: number; error: string }> {
  if (options.localDir) {
    const baseName = path.basename(new URL(row.photoUrl).pathname);
    const candidates = [
      path.join(options.localDir, baseName),
      path.join(options.localDir, 'beerdex', 'photos', baseName),
      path.join(options.localDir, `${row.id}.jpg`),
      path.join(options.localDir, `${row.id}.png`),
      path.join(options.localDir, `${row.id}.webp`),
    ];
    for (const candidate of candidates) {
      try {
        const buf = await fs.readFile(candidate);
        return { ok: true, buffer: buf };
      } catch {
        // probar siguiente candidato
      }
    }
    return {
      ok: false,
      error: `Archivo no encontrado en --local-dir (${baseName})`,
    };
  }

  let lastStatus: number | undefined;
  let lastError = 'Error desconocido descargando blob';

  for (let attempt = 1; attempt <= MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      const res = await options.fetcher(row.photoUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        return { ok: true, buffer: buf };
      }
      lastStatus = res.status;

      if ((res.status === 401 || res.status === 403) && options.blobToken) {
        const authRes = await options.fetcher(row.photoUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${options.blobToken}` },
          signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        });
        if (authRes.ok) {
          const buf = Buffer.from(await authRes.arrayBuffer());
          return { ok: true, buffer: buf };
        }
        lastStatus = authRes.status;
      }

      if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
        return {
          ok: false,
          httpStatus: lastStatus,
          error: `Vercel Blob HTTP ${lastStatus}`,
        };
      }
      lastError = `Vercel Blob HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < MAX_DOWNLOAD_ATTEMPTS) {
      const jitter = Math.floor(Math.random() * 250);
      await sleep(500 * attempt + jitter);
    }
  }

  return { ok: false, httpStatus: lastStatus, error: lastError };
}

export async function migrateBlobRow(
  db: AppDatabase,
  row: BlobRow,
  options: {
    execute: boolean;
    backfillSha256: boolean;
    localDir?: string;
    blobToken?: string;
    b2: MigrationB2Adapter;
    fetcher: FetchLike;
  }
): Promise<
  | { ok: true; item: MigrationItemReport }
  | { ok: false; failure: MigrationFailureReport; isAuthBlocked: boolean }
> {
  const downloaded = await downloadFromBlobOrLocal(row, {
    localDir: options.localDir,
    blobToken: options.blobToken,
    fetcher: options.fetcher,
  });

  if (!downloaded.ok) {
    return {
      ok: false,
      isAuthBlocked: downloaded.httpStatus === 401 || downloaded.httpStatus === 403,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'download',
        httpStatus: downloaded.httpStatus,
        error: downloaded.error,
      },
    };
  }

  const buffer = downloaded.buffer;
  if (buffer.length === 0 || buffer.length > MAX_MIGRATION_IMAGE_BYTES) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'validate',
        error: `Tamaño inválido (${buffer.length} bytes)`,
      },
    };
  }

  const mimeType = detectMimeFromBuffer(buffer);
  const ext = mimeType ? MIME_TO_EXT[mimeType] : undefined;
  if (!mimeType || !ext) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'validate',
        error: 'Magic bytes inválidos (no es JPEG/PNG/WebP)',
      },
    };
  }

  const sha256 = computeImageSha256(buffer);
  if (row.photoSha256 && row.photoSha256 !== sha256) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'validate',
        error: 'SHA-256 descargado no coincide con photo_sha256 existente',
      },
    };
  }

  const b2Key = `beerdex/photos/${row.id}.${ext}`;
  const newPhotoUrl = options.b2.buildUrl(b2Key);

  if (!options.execute) {
    return {
      ok: true,
      item: {
        id: row.id,
        userId: row.userId,
        beerId: row.beerId,
        status: 'dry_run_ok',
        oldPhotoUrl: row.photoUrl,
        newPhotoUrl,
        b2Key,
        mimeType,
        bytes: buffer.length,
        sha256,
        reusedExistingB2: false,
        sha256Action: row.photoSha256
          ? 'preserved'
          : options.backfillSha256
            ? 'backfilled'
            : 'skipped',
      },
    };
  }

  let reusedExistingB2 = false;
  try {
    const existing = await options.b2.headObject(b2Key);
    if (existing.exists && existing.contentLength === buffer.length) {
      reusedExistingB2 = true;
    } else {
      await options.b2.putObject({
        key: b2Key,
        body: buffer,
        contentType: mimeType,
        cacheControl: 'public, max-age=31536000, immutable',
      });
    }
  } catch (err) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'upload',
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  try {
    const verified = await options.b2.headObject(b2Key);
    if (!verified.exists || verified.contentLength !== buffer.length) {
      return {
        ok: false,
        isAuthBlocked: false,
        failure: {
          id: row.id,
          oldPhotoUrl: row.photoUrl,
          stage: 'verify',
          error: `Verificación HEAD fallida en B2 (exists=${verified.exists}, len=${verified.contentLength})`,
        },
      };
    }
  } catch (err) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'verify',
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  let sha256Action: MigrationItemReport['sha256Action'] = row.photoSha256
    ? 'preserved'
    : 'skipped';

  try {
    if (!row.photoSha256 && options.backfillSha256) {
      try {
        await db
          .update(schema.userBeers)
          .set({ photoUrl: newPhotoUrl, photoSha256: sha256 })
          .where(
            and(
              eq(schema.userBeers.id, row.id),
              eq(schema.userBeers.photoUrl, row.photoUrl)
            )
          );
        sha256Action = 'backfilled';
      } catch (err) {
        if (!isUniquePhotoShaViolation(err)) {
          throw err;
        }
        await db
          .update(schema.userBeers)
          .set({ photoUrl: newPhotoUrl })
          .where(
            and(
              eq(schema.userBeers.id, row.id),
              eq(schema.userBeers.photoUrl, row.photoUrl)
            )
          );
        sha256Action = 'collision_skipped';
      }
    } else {
      await db
        .update(schema.userBeers)
        .set({ photoUrl: newPhotoUrl })
        .where(
          and(
            eq(schema.userBeers.id, row.id),
            eq(schema.userBeers.photoUrl, row.photoUrl)
          )
        );
    }
  } catch (err) {
    return {
      ok: false,
      isAuthBlocked: false,
      failure: {
        id: row.id,
        oldPhotoUrl: row.photoUrl,
        stage: 'db_update',
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  return {
    ok: true,
    item: {
      id: row.id,
      userId: row.userId,
      beerId: row.beerId,
      status: 'migrated',
      oldPhotoUrl: row.photoUrl,
      newPhotoUrl,
      b2Key,
      mimeType,
      bytes: buffer.length,
      sha256,
      reusedExistingB2,
      sha256Action,
    },
  };
}

export async function runBlobToB2Migration(
  db: AppDatabase,
  options: MigrationOptions
): Promise<MigrationReport> {
  const startedAt = new Date().toISOString();
  const b2: MigrationB2Adapter = options.b2 ?? {
    headObject: headB2Object,
    putObject: putB2Object,
    buildUrl: buildB2PublicUrl,
  };
  const fetcher: FetchLike = options.fetcher ?? (fetch as unknown as FetchLike);

  const conditions = [like(schema.userBeers.photoUrl, 'https://%.blob.vercel-storage.com/%')];
  if (options.onlyIds && options.onlyIds.length > 0) {
    conditions.push(inArray(schema.userBeers.id, options.onlyIds));
  }

  const baseQuery = db
    .select({
      id: schema.userBeers.id,
      userId: schema.userBeers.userId,
      beerId: schema.userBeers.beerId,
      photoUrl: schema.userBeers.photoUrl,
      photoSha256: schema.userBeers.photoSha256,
      registeredAt: schema.userBeers.registeredAt,
    })
    .from(schema.userBeers)
    .where(and(...conditions))
    .orderBy(asc(schema.userBeers.registeredAt), asc(schema.userBeers.id));

  const rows = options.limit ? await baseQuery.limit(options.limit) : await baseQuery;

  const items: MigrationItemReport[] = [];
  const failures: MigrationFailureReport[] = [];
  let consecutiveAuthBlocked = 0;
  let abortedByCircuitBreaker = false;
  let nextIdx = 0;

  const workers = Math.max(1, Math.min(8, options.concurrency));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (nextIdx < rows.length && !abortedByCircuitBreaker) {
        const currentIdx = nextIdx;
        nextIdx += 1;
        const row = rows[currentIdx];
        if (!row) break;

        const outcome = await migrateBlobRow(db, row, {
          execute: options.execute,
          backfillSha256: options.backfillSha256,
          localDir: options.localDir,
          blobToken: options.blobToken,
          b2,
          fetcher,
        });

        if (outcome.ok) {
          consecutiveAuthBlocked = 0;
          items.push(outcome.item);
        } else {
          failures.push(outcome.failure);
          if (outcome.isAuthBlocked) {
            consecutiveAuthBlocked += 1;
            if (consecutiveAuthBlocked >= CIRCUIT_BREAKER_THRESHOLD) {
              abortedByCircuitBreaker = true;
            }
          } else {
            consecutiveAuthBlocked = 0;
          }
        }

        if (options.delayMs > 0 && nextIdx < rows.length && !abortedByCircuitBreaker) {
          await sleep(options.delayMs);
        }
      }
    })
  );

  const report: MigrationReport = {
    startedAt,
    finishedAt: new Date().toISOString(),
    mode: options.execute ? 'execute' : 'dry-run',
    abortedByCircuitBreaker,
    totals: {
      scanned: rows.length,
      migrated: items.filter((i) => i.status === 'migrated').length,
      dryRunOk: items.filter((i) => i.status === 'dry_run_ok').length,
      reusedB2: items.filter((i) => i.reusedExistingB2).length,
      sha256Backfilled: items.filter((i) => i.sha256Action === 'backfilled').length,
      sha256CollisionSkipped: items.filter((i) => i.sha256Action === 'collision_skipped').length,
      failed: failures.length,
      totalBytes: items.reduce((sum, i) => sum + i.bytes, 0),
    },
    items,
    failures,
  };

  if (options.reportPath) {
    await fs.mkdir(path.dirname(options.reportPath), { recursive: true });
    await fs.writeFile(options.reportPath, JSON.stringify(report, null, 2), 'utf8');
  }

  return report;
}

function parseCliArgs(argv: string[]): MigrationOptions {
  const getArg = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const hasFlag = (flag: string): boolean => argv.includes(flag);

  const execute = hasFlag('--execute');
  const probe = hasFlag('--probe');
  const limitRaw = getArg('--limit');
  const concurrencyRaw = getArg('--concurrency');
  const delayRaw = getArg('--delay-ms');
  const onlyIdsRaw = getArg('--only-ids');
  const ts = new Date().toISOString().replace(/[:.]/g, '-');

  return {
    execute,
    probe,
    limit: limitRaw ? Number(limitRaw) : undefined,
    concurrency: concurrencyRaw ? Number(concurrencyRaw) : 4,
    delayMs: delayRaw ? Number(delayRaw) : 100,
    backfillSha256: !hasFlag('--no-backfill-sha256'),
    reportPath:
      getArg('--report-path') ||
      path.resolve(__dirname, '../../migration-reports', `blob-to-b2-${ts}.json`),
    onlyIds: onlyIdsRaw ? onlyIdsRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    localDir: getArg('--local-dir'),
    blobToken: env.blobToken || undefined,
  };
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const options = parseCliArgs(args);

  const db = await initDb();
  try {
    if (options.probe) {
      const [sample] = await db
        .select({ id: schema.userBeers.id, photoUrl: schema.userBeers.photoUrl })
        .from(schema.userBeers)
        .where(like(schema.userBeers.photoUrl, 'https://%.blob.vercel-storage.com/%'))
        .limit(1);

      let blobPublicStatus: number | null = null;
      let blobAuthStatus: number | null = null;
      if (sample) {
        const r1 = await fetch(sample.photoUrl, { method: 'GET' });
        blobPublicStatus = r1.status;
        if (options.blobToken) {
          const r2 = await fetch(sample.photoUrl, {
            method: 'GET',
            headers: { Authorization: `Bearer ${options.blobToken}` },
          });
          blobAuthStatus = r2.status;
        }
      }

      let b2HeadOk = false;
      if (isB2Configured()) {
        try {
          await headB2Object('beerdex/photos/__probe_nonexistent__.jpg');
          b2HeadOk = true;
        } catch {
          b2HeadOk = false;
        }
      }

      console.log(
        JSON.stringify(
          {
            probe: true,
            sampleId: sample?.id ?? null,
            blobPublicStatus,
            blobAuthStatus,
            hasBlobToken: Boolean(options.blobToken),
            isB2Configured: isB2Configured(),
            b2HeadOk,
          },
          null,
          2
        )
      );
      return;
    }

    if (options.execute && !isB2Configured()) {
      throw new Error('Faltan credenciales de Backblaze B2 (B2_ENDPOINT, B2_BUCKET, B2_KEY_ID, B2_APPLICATION_KEY).');
    }

    const report = await runBlobToB2Migration(db, options);
    console.log(
      JSON.stringify(
        {
          mode: report.mode,
          abortedByCircuitBreaker: report.abortedByCircuitBreaker,
          totals: report.totals,
          reportPath: options.reportPath,
          sampleFailures: report.failures.slice(0, 5),
        },
        null,
        2
      )
    );

    if (report.abortedByCircuitBreaker || report.totals.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await closeDb();
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[migrateBlobToB2] Error:', err);
    process.exit(1);
  });
}
