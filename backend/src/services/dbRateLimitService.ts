import crypto from 'node:crypto';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { Request } from 'express';
import { env } from '../config/env';
import { AppDatabase, schema } from '../db';
import { HttpError } from '../utils/httpError';

export interface DbRateLimitRule {
  limit: number;
  windowMs: number;
  message: string;
}

export function extractClientIpKey(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  let rawIp = '';
  if (typeof cfIp === 'string' && cfIp.trim()) {
    rawIp = cfIp.trim();
  } else {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      rawIp = xff.split(',')[0].trim();
    } else {
      rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
    }
  }
  return crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 32);
}

/**
 * Rate limit persistente en PostgreSQL (seguro entre invocaciones serverless).
 */
export async function assertDbRateLimit(
  db: AppDatabase,
  params: {
    scope: string;
    subjectKey: string;
    rules: DbRateLimitRule[];
    req?: Request;
    forceInTest?: boolean;
  }
): Promise<void> {
  const testHeader = params.req?.headers['x-enable-rate-limit-test'];
  const enableInTest =
    Boolean(params.forceInTest) ||
    testHeader === 'true' ||
    (Array.isArray(testHeader) && testHeader.includes('true'));

  if ((env.nodeEnv === 'test' || process.env.NODE_ENV === 'test') && !enableInTest) {
    return;
  }

  const nowMs = Date.now();
  for (const rule of params.rules) {
    const since = new Date(nowMs - rule.windowMs);
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.rateLimitEvents)
      .where(
        and(
          eq(schema.rateLimitEvents.scope, params.scope),
          eq(schema.rateLimitEvents.subjectKey, params.subjectKey),
          gte(schema.rateLimitEvents.createdAt, since)
        )
      );

    if (Number(row?.count ?? 0) >= rule.limit) {
      throw new HttpError(429, rule.message, {
        rateLimited: true,
        scope: params.scope,
        retryAfterSeconds: Math.max(1, Math.ceil(rule.windowMs / 1000)),
      });
    }
  }

  await db.insert(schema.rateLimitEvents).values({
    scope: params.scope,
    subjectKey: params.subjectKey,
  });

  if (Math.random() < 0.02) {
    const cutoff = new Date(nowMs - 48 * 60 * 60 * 1000);
    await db
      .delete(schema.rateLimitEvents)
      .where(lt(schema.rateLimitEvents.createdAt, cutoff))
      .catch(() => {});
  }
}
