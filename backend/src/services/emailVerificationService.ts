import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { env } from '../config/env';
import { AppDatabase, schema } from '../db';
import { HttpError } from '../utils/httpError';
import { sendVerificationCodeEmail } from './emailService';

export type EmailVerificationPurpose = 'register' | 'verify_account';

export const VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutos
export const VERIFICATION_MAX_ATTEMPTS = 5;
export const VERIFICATION_RESEND_COOLDOWN_MS = 45 * 1000; // 45 segundos
export const VERIFICATION_GRACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000; // 1 mes
export const EMAIL_VERIFICATION_BLOCK_MESSAGE =
  'Debes de verificar tu cuenta primero. Ves a ajustes -> perfil -> verificar correo';

export function generateFourDigitCode(): string {
  return crypto.randomInt(0, 10000).toString().padStart(4, '0');
}

export function hashVerificationCode(
  id: string,
  email: string,
  code: string
): string {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`${id}:${email.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function computeEmailVerificationStatus(user: {
  isVerificada: boolean;
  verificationDeadline: Date | null;
  createdAt: Date;
}): {
  isVerificada: boolean;
  verificationDeadline: string | null;
  verificationExpired: boolean;
  verificationDaysLeft: number | null;
} {
  if (user.isVerificada) {
    return {
      isVerificada: true,
      verificationDeadline: null,
      verificationExpired: false,
      verificationDaysLeft: null,
    };
  }

  const deadline =
    user.verificationDeadline ??
    new Date(new Date(user.createdAt).getTime() + VERIFICATION_GRACE_PERIOD_MS);
  const diffMs = deadline.getTime() - Date.now();
  const verificationExpired = diffMs <= 0;
  const verificationDaysLeft = verificationExpired
    ? 0
    : Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));

  return {
    isVerificada: false,
    verificationDeadline: deadline.toISOString(),
    verificationExpired,
    verificationDaysLeft,
  };
}

export async function assertEmailVerificationNotExpired(
  db: AppDatabase,
  userId: string
): Promise<void> {
  const [user] = await db
    .select({
      isVerificada: schema.users.isVerificada,
      verificationDeadline: schema.users.verificationDeadline,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId));

  if (!user || user.isVerificada) {
    return;
  }

  const status = computeEmailVerificationStatus(user);
  if (status.verificationExpired) {
    throw new HttpError(403, EMAIL_VERIFICATION_BLOCK_MESSAGE, {
      emailVerificationRequired: true,
      verificationDeadline: status.verificationDeadline,
    });
  }
}

export async function createAndSendVerificationCode(
  db: AppDatabase,
  params: {
    purpose: EmailVerificationPurpose;
    userId?: string | null;
    email: string;
    username?: string;
  }
): Promise<{
  verificationId: string;
  email: string;
  expiresInSeconds: number;
  devCode?: string;
}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const now = new Date();

  if (process.env.NODE_ENV !== 'test') {
    const cooldownSince = new Date(now.getTime() - VERIFICATION_RESEND_COOLDOWN_MS);
    const [recent] = await db
      .select({ createdAt: schema.emailVerificationCodes.createdAt })
      .from(schema.emailVerificationCodes)
      .where(
        and(
          eq(schema.emailVerificationCodes.purpose, params.purpose),
          sql`LOWER(${schema.emailVerificationCodes.email}) = LOWER(${normalizedEmail})`,
          gt(schema.emailVerificationCodes.createdAt, cooldownSince)
        )
      )
      .orderBy(desc(schema.emailVerificationCodes.createdAt))
      .limit(1);

    if (recent) {
      const waitSec = Math.max(
        1,
        Math.ceil(
          (recent.createdAt.getTime() + VERIFICATION_RESEND_COOLDOWN_MS - now.getTime()) /
            1000
        )
      );
      throw new HttpError(
        429,
        `Espera ${waitSec}s antes de solicitar otro código de verificación.`,
        { retryAfterSeconds: waitSec }
      );
    }
  }

  await db
    .update(schema.emailVerificationCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.emailVerificationCodes.purpose, params.purpose),
        isNull(schema.emailVerificationCodes.usedAt),
        sql`LOWER(${schema.emailVerificationCodes.email}) = LOWER(${normalizedEmail})`
      )
    );

  if (params.purpose === 'verify_account' && params.userId) {
    await db
      .update(schema.emailVerificationCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(schema.emailVerificationCodes.purpose, 'verify_account'),
          eq(schema.emailVerificationCodes.userId, params.userId),
          isNull(schema.emailVerificationCodes.usedAt)
        )
      );
  }

  const verificationId = crypto.randomUUID();
  const code = generateFourDigitCode();
  const codeHash = hashVerificationCode(verificationId, normalizedEmail, code);
  const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MS);

  await db.insert(schema.emailVerificationCodes).values({
    id: verificationId,
    purpose: params.purpose,
    userId: params.userId ?? null,
    email: normalizedEmail,
    codeHash,
    attempts: 0,
    expiresAt,
  });

  try {
    const sent = await sendVerificationCodeEmail({
      to: normalizedEmail,
      code,
      purpose: params.purpose,
      username: params.username,
    });

    return {
      verificationId,
      email: normalizedEmail,
      expiresInSeconds: Math.floor(VERIFICATION_CODE_TTL_MS / 1000),
      devCode: sent.devCode,
    };
  } catch (err) {
    await db
      .delete(schema.emailVerificationCodes)
      .where(eq(schema.emailVerificationCodes.id, verificationId))
      .catch(() => {});
    throw err;
  }
}

export async function verifyAndConsumeCode(
  db: AppDatabase,
  params: {
    purpose: EmailVerificationPurpose;
    userId?: string;
    email: string;
    code: string;
    verificationId?: string;
  }
): Promise<void> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanCode = params.code.trim();
  if (!/^\d{4}$/.test(cleanCode)) {
    throw new HttpError(400, 'Introduce un código de verificación válido de 4 cifras.');
  }

  const now = new Date();
  const conditions = [
    eq(schema.emailVerificationCodes.purpose, params.purpose),
    sql`LOWER(${schema.emailVerificationCodes.email}) = LOWER(${normalizedEmail})`,
    isNull(schema.emailVerificationCodes.usedAt),
    gt(schema.emailVerificationCodes.expiresAt, now),
  ];

  if (params.verificationId) {
    conditions.push(eq(schema.emailVerificationCodes.id, params.verificationId));
  }
  if (params.purpose === 'verify_account' && params.userId) {
    conditions.push(eq(schema.emailVerificationCodes.userId, params.userId));
  }

  const [row] = await db
    .select()
    .from(schema.emailVerificationCodes)
    .where(and(...conditions))
    .orderBy(desc(schema.emailVerificationCodes.createdAt))
    .limit(1);

  if (!row) {
    throw new HttpError(
      400,
      'El código de verificación no existe o ha caducado. Solicita uno nuevo.'
    );
  }

  if (row.attempts >= VERIFICATION_MAX_ATTEMPTS) {
    await db
      .update(schema.emailVerificationCodes)
      .set({ usedAt: now })
      .where(eq(schema.emailVerificationCodes.id, row.id));
    throw new HttpError(
      429,
      'Has superado el máximo de intentos fallidos. Solicita un nuevo código.'
    );
  }

  const expectedHash = hashVerificationCode(row.id, normalizedEmail, cleanCode);
  const actualBuf = Buffer.from(row.codeHash, 'utf8');
  const expectedBuf = Buffer.from(expectedHash, 'utf8');
  const matches =
    actualBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(actualBuf, expectedBuf);

  if (!matches) {
    const [updated] = await db
      .update(schema.emailVerificationCodes)
      .set({ attempts: sql`${schema.emailVerificationCodes.attempts} + 1` })
      .where(eq(schema.emailVerificationCodes.id, row.id))
      .returning({ attempts: schema.emailVerificationCodes.attempts });

    const nextAttempts = updated?.attempts ?? row.attempts + 1;
    if (nextAttempts >= VERIFICATION_MAX_ATTEMPTS) {
      await db
        .update(schema.emailVerificationCodes)
        .set({ usedAt: now })
        .where(eq(schema.emailVerificationCodes.id, row.id));
      throw new HttpError(
        429,
        'Has superado el máximo de intentos fallidos. Solicita un nuevo código.'
      );
    }

    const remaining = VERIFICATION_MAX_ATTEMPTS - nextAttempts;
    throw new HttpError(
      400,
      `Código de verificación incorrecto. Te quedan ${remaining} ${remaining === 1 ? 'intento' : 'intentos'}.`
    );
  }

  const consumed = await db
    .update(schema.emailVerificationCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.emailVerificationCodes.id, row.id),
        isNull(schema.emailVerificationCodes.usedAt),
        gt(schema.emailVerificationCodes.expiresAt, now),
        lt(schema.emailVerificationCodes.attempts, VERIFICATION_MAX_ATTEMPTS)
      )
    )
    .returning({ id: schema.emailVerificationCodes.id });

  if (consumed.length === 0) {
    throw new HttpError(
      400,
      'El código ya fue utilizado o ha caducado. Solicita uno nuevo.'
    );
  }
}
