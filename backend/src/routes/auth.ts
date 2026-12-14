import crypto from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { Request, Response, Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env';
import { CURRENT_LEGAL_VERSION } from '../config/legalPolicies';
import { getDb, schema } from '../db';
import { authLoginLimiter, authRecoveryLimiter } from '../middleware/rateLimiters';
import { ensureUserAchievements } from '../services/achievementEngine';
import { assertDbRateLimit, extractClientIpKey } from '../services/dbRateLimitService';
import { sendPasswordRecoveryEmail } from '../services/emailService';
import {
  createAndSendVerificationCode,
  verifyAndConsumeCode,
} from '../services/emailVerificationService';
import { getFullUserProfile } from '../services/profileService';
import { asyncHandler, HttpError } from '../utils/httpError';
import { generateInviteCode } from '../utils/inviteCodes';
import { hashPassword, verifyPassword } from '../utils/password';

const router = Router();

const registerBaseSchema = z.object({
  email: z.string().trim().email('Correo electrónico no válido.'),
  username: z
    .string()
    .trim()
    .min(3, 'El nombre de usuario debe tener al menos 3 caracteres.')
    .max(30, 'El nombre de usuario no puede superar los 30 caracteres.')
    .regex(
      /^[a-zA-Z0-9_.-]+$/,
      'El nombre de usuario solo puede contener letras, números, puntos, guiones y guiones bajos.'
    ),
  password: z
    .string()
    .min(6, 'La contraseña debe tener al menos 6 caracteres.')
    .max(100, 'La contraseña es demasiado larga.'),
  acceptedLegalVersion: z
    .string()
    .trim()
    .refine(
      (v) => v === CURRENT_LEGAL_VERSION,
      'Debes aceptar las políticas de Privacidad, Términos de Uso (+18) y Seguridad vigentes para registrarte.'
    ),
  isAdultConfirmed: z
    .boolean()
    .refine(
      (v) => v === true,
      'Debes confirmar que eres mayor de 18 años para crear una cuenta en BeerDex.'
    ),
});

const registerSchema = registerBaseSchema.extend({
  verificationCode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Introduce el código de verificación de 4 cifras enviado a tu correo.'),
  verificationId: z.string().uuid().optional(),
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Introduce tu nombre de usuario.'),
  password: z.string().min(1, 'Introduce tu contraseña.'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token requerido.'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.'),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.').optional(),
  token: z.string().trim().min(4, 'Introduce el código de recuperación.'),
  newPassword: z
    .string()
    .min(6, 'La nueva contraseña debe tener al menos 6 caracteres.')
    .max(100, 'La contraseña es demasiado larga.'),
});

const REFRESH_COOKIE_NAME = 'beerdex_refresh';
const REFRESH_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function isCookieTransport(req: Request): boolean {
  return req.headers['x-auth-transport'] === 'cookie';
}

function readCookieValue(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/api/auth',
  });
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateResetCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

async function issueTokens(userId: string): Promise<{
  accessToken: string;
  refreshToken: string;
}> {
  const db = getDb();
  const accessToken = jwt.sign({ sub: userId, type: 'access' }, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
  const jti = crypto.randomUUID();
  const refreshToken = jwt.sign({ sub: userId, type: 'refresh', jti }, env.jwtRefreshSecret, {
    algorithm: 'HS256',
    expiresIn: '30d',
  });

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await db.insert(schema.refreshTokens).values({
    userId,
    tokenHash: sha256(refreshToken),
    expiresAt,
  });

  return { accessToken, refreshToken };
}

router.post(
  '/register/request-code',
  authLoginLimiter,
  asyncHandler(async (req, res) => {
    const parsed = registerBaseSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    const email = parsed.data.email.toLowerCase();
    const username = parsed.data.username;

    await assertDbRateLimit(db, {
      scope: 'email_verify_send_ip',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 5,
          windowMs: 60 * 60 * 1000,
          message: 'Demasiados envíos de código desde esta red. Inténtalo en una hora.',
        },
        {
          limit: 10,
          windowMs: 24 * 60 * 60 * 1000,
          message: 'Límite diario de envíos alcanzado desde esta red.',
        },
      ],
    });

    await assertDbRateLimit(db, {
      scope: 'email_verify_send_email',
      subjectKey: sha256(email).slice(0, 32),
      req,
      rules: [
        {
          limit: 3,
          windowMs: 10 * 60 * 1000,
          message: 'Has pedido demasiados códigos para este correo. Espera unos minutos.',
        },
      ],
    });

    const [existingEmail] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(sql`LOWER(${schema.users.email}) = LOWER(${email})`);
    if (existingEmail) {
      throw new HttpError(409, 'Este correo electrónico ya está registrado.');
    }

    const [existingUsername] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(sql`LOWER(${schema.users.username}) = LOWER(${username})`);
    if (existingUsername) {
      throw new HttpError(409, 'Este nombre de usuario ya está en uso.');
    }

    const sent = await createAndSendVerificationCode(db, {
      purpose: 'register',
      email,
      username,
    });

    res.status(200).json({
      ok: true,
      sent: true,
      verificationId: sent.verificationId,
      email: sent.email,
      expiresInSeconds: sent.expiresInSeconds,
      message: `Hemos enviado un código de 4 cifras a ${sent.email} desde ${env.gmail.user}.`,
      ...(sent.devCode ? { devCode: sent.devCode } : {}),
    });
  })
);

router.post(
  '/register',
  authLoginLimiter,
  asyncHandler(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    await assertDbRateLimit(db, {
      scope: 'auth_register',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 5,
          windowMs: 60 * 60 * 1000,
          message: 'Demasiados registros de cuenta desde esta red. Inténtalo en una hora.',
        },
        {
          limit: 10,
          windowMs: 24 * 60 * 60 * 1000,
          message: 'Límite diario de registros alcanzado desde esta red.',
        },
      ],
    });
    const email = parsed.data.email.toLowerCase();
    const username = parsed.data.username;

    const [existingEmail] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(sql`LOWER(${schema.users.email}) = LOWER(${email})`);
    if (existingEmail) {
      throw new HttpError(409, 'Este correo electrónico ya está registrado.');
    }

    const [existingUsername] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(sql`LOWER(${schema.users.username}) = LOWER(${username})`);
    if (existingUsername) {
      throw new HttpError(409, 'Este nombre de usuario ya está en uso.');
    }

    await verifyAndConsumeCode(db, {
      purpose: 'register',
      email,
      code: parsed.data.verificationCode,
      verificationId: parsed.data.verificationId,
    });

    const passwordHash = await hashPassword(parsed.data.password);

    const [createdUser] = await db
      .insert(schema.users)
      .values({
        email,
        username,
        passwordHash,
        equippedIconId: 1,
        equippedTitleId: 1,
        chapasBackfilled: true,
        friendInviteCode: generateInviteCode(8),
        isVerificada: true,
        verificationDeadline: null,
        acceptedLegalVersion: CURRENT_LEGAL_VERSION,
        acceptedLegalAt: new Date(),
        isAdultConfirmed: true,
      })
      .returning();

    await ensureUserAchievements(db, createdUser.id);
    const tokens = await issueTokens(createdUser.id);
    const profile = await getFullUserProfile(db, createdUser.id);

    if (isCookieTransport(req)) {
      setRefreshCookie(res, tokens.refreshToken);
      res.status(201).json({
        accessToken: tokens.accessToken,
        user: profile?.user,
      });
      return;
    }

    res.status(201).json({
      ...tokens,
      user: profile?.user,
    });
  })
);

router.post(
  '/login',
  authLoginLimiter,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Credenciales inválidas.');
    }

    const db = getDb();
    await assertDbRateLimit(db, {
      scope: 'auth_login_ip',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 20,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos de inicio de sesión desde esta red. Inténtalo en unos minutos.',
        },
      ],
    });
    await assertDbRateLimit(db, {
      scope: 'auth_login_user',
      subjectKey: sha256(parsed.data.username.toLowerCase()).slice(0, 32),
      req,
      rules: [
        {
          limit: 10,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos para esta cuenta. Inténtalo de nuevo en unos minutos.',
        },
      ],
    });

    const [user] = await db
      .select()
      .from(schema.users)
      .where(sql`LOWER(${schema.users.username}) = LOWER(${parsed.data.username})`);

    if (!user) {
      throw new HttpError(401, 'Usuario o contraseña incorrectos.');
    }

    const { valid: passwordOk, needsRehash } = await verifyPassword(
      parsed.data.password,
      user.passwordHash,
      db
    );
    if (!passwordOk) {
      throw new HttpError(401, 'Usuario o contraseña incorrectos.');
    }

    if (needsRehash) {
      const upgradedHash = await hashPassword(parsed.data.password);
      await db
        .update(schema.users)
        .set({ passwordHash: upgradedHash })
        .where(eq(schema.users.id, user.id));
    }

    const tokens = await issueTokens(user.id);
    const profile = await getFullUserProfile(db, user.id);

    if (isCookieTransport(req)) {
      setRefreshCookie(res, tokens.refreshToken);
      res.json({
        accessToken: tokens.accessToken,
        user: profile?.user,
      });
      return;
    }

    res.json({
      ...tokens,
      user: profile?.user,
    });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const cookieRefresh = readCookieValue(req, REFRESH_COOKIE_NAME);
    const bodyParsed = refreshSchema.safeParse(req.body || {});
    const rawRefreshToken =
      (bodyParsed.success ? bodyParsed.data.refreshToken : '') || cookieRefresh || '';
    if (!rawRefreshToken) {
      if (isCookieTransport(req)) {
        throw new HttpError(401, 'Sesión no iniciada.');
      }
      throw new HttpError(400, 'Refresh token requerido.');
    }

    const db = getDb();
    await assertDbRateLimit(db, {
      scope: 'auth_refresh_ip',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 30,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiadas renovaciones de sesión. Inténtalo en unos minutos.',
        },
      ],
    });

    let decoded: { sub?: string; type?: string };
    try {
      decoded = jwt.verify(rawRefreshToken, env.jwtRefreshSecret, {
        algorithms: ['HS256'],
      }) as {
        sub?: string;
        type?: string;
      };
    } catch {
      throw new HttpError(401, 'Refresh token inválido o expirado.');
    }

    if (!decoded.sub || decoded.type !== 'refresh') {
      throw new HttpError(401, 'Refresh token inválido.');
    }

    const tokenHash = sha256(rawRefreshToken);
    const now = new Date();

    const [stored] = await db
      .update(schema.refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(schema.refreshTokens.tokenHash, tokenHash),
          isNull(schema.refreshTokens.revokedAt),
          gt(schema.refreshTokens.expiresAt, now)
        )
      )
      .returning({
        id: schema.refreshTokens.id,
        userId: schema.refreshTokens.userId,
      });

    if (!stored) {
      if (isCookieTransport(req) || Boolean(cookieRefresh)) {
        clearRefreshCookie(res);
      }
      throw new HttpError(401, 'Refresh token revocado o caducado.');
    }

    const tokens = await issueTokens(stored.userId);
    if (isCookieTransport(req) || Boolean(cookieRefresh)) {
      setRefreshCookie(res, tokens.refreshToken);
      res.json({ accessToken: tokens.accessToken });
      return;
    }
    res.json(tokens);
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const cookieRefresh = readCookieValue(req, REFRESH_COOKIE_NAME);
    const refreshToken =
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()) ||
      cookieRefresh ||
      '';

    if (refreshToken) {
      const db = getDb();
      await db
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(schema.refreshTokens.tokenHash, sha256(refreshToken)));
    }

    if (isCookieTransport(req) || Boolean(cookieRefresh)) {
      clearRefreshCookie(res);
    }

    res.json({ ok: true });
  })
);

router.post(
  '/forgot-password',
  authRecoveryLimiter,
  asyncHandler(async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Correo inválido.');
    }

    const db = getDb();
    const email = parsed.data.email.toLowerCase();

    await assertDbRateLimit(db, {
      scope: 'auth_forgot_ip',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 5,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiadas solicitudes de recuperación desde esta red. Espera unos minutos.',
        },
      ],
    });
    await assertDbRateLimit(db, {
      scope: 'auth_forgot_email',
      subjectKey: sha256(email).slice(0, 32),
      req,
      rules: [
        {
          limit: 5,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos de recuperación para este correo. Espera unos minutos.',
        },
      ],
    });

    const [user] = await db
      .select()
      .from(schema.users)
      .where(sql`LOWER(${schema.users.email}) = LOWER(${email})`);

    if (!user) {
      res.json({
        ok: true,
        message:
          'Si el correo existe en BeerDex, recibirás tu usuario y un código de recuperación.',
      });
      return;
    }

    const resetCode = generateResetCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);

    await db
      .update(schema.passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(schema.passwordResetTokens.userId, user.id),
          isNull(schema.passwordResetTokens.usedAt)
        )
      );

    await db.insert(schema.passwordResetTokens).values({
      userId: user.id,
      tokenHash: sha256(resetCode),
      expiresAt,
    });

    const emailResult = await sendPasswordRecoveryEmail({
      to: user.email,
      username: user.username,
      resetCode,
    });

    res.json({
      ok: true,
      message:
        'Si el correo existe en BeerDex, recibirás tu usuario y un código de recuperación.',
      ...(emailResult.devResetCode
        ? { devResetCode: emailResult.devResetCode, devUsername: user.username }
        : {}),
    });
  })
);

router.post(
  '/reset-password',
  authRecoveryLimiter,
  asyncHandler(async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues[0]?.message || 'Datos inválidos.');
    }

    const db = getDb();
    await assertDbRateLimit(db, {
      scope: 'auth_reset_ip',
      subjectKey: extractClientIpKey(req),
      req,
      rules: [
        {
          limit: 10,
          windowMs: 15 * 60 * 1000,
          message: 'Demasiados intentos de restablecimiento desde esta red. Espera unos minutos.',
        },
      ],
    });

    const normalizedEmail = parsed.data.email?.toLowerCase();
    if (normalizedEmail) {
      await assertDbRateLimit(db, {
        scope: 'auth_reset_email',
        subjectKey: sha256(normalizedEmail).slice(0, 32),
        req,
        rules: [
          {
            limit: 5,
            windowMs: 15 * 60 * 1000,
            message: 'Demasiados intentos para este correo. Espera unos minutos.',
          },
        ],
      });
    }

    const normalizedCode = parsed.data.token.trim().toUpperCase();
    const now = new Date();

    const resetConditions = [
      eq(schema.passwordResetTokens.tokenHash, sha256(normalizedCode)),
      isNull(schema.passwordResetTokens.usedAt),
      gt(schema.passwordResetTokens.expiresAt, now),
    ];

    if (normalizedEmail) {
      const [targetUser] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(sql`LOWER(${schema.users.email}) = LOWER(${normalizedEmail})`);
      if (!targetUser) {
        throw new HttpError(400, 'El código de recuperación es inválido o ha expirado.');
      }
      resetConditions.push(eq(schema.passwordResetTokens.userId, targetUser.id));
    }

    const [resetRow] = await db
      .update(schema.passwordResetTokens)
      .set({ usedAt: now })
      .where(and(...resetConditions))
      .returning({
        id: schema.passwordResetTokens.id,
        userId: schema.passwordResetTokens.userId,
      });

    if (!resetRow) {
      throw new HttpError(400, 'El código de recuperación es inválido o ha expirado.');
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);

    await db
      .update(schema.users)
      .set({ passwordHash })
      .where(eq(schema.users.id, resetRow.userId));

    await db
      .update(schema.refreshTokens)
      .set({ revokedAt: now })
      .where(eq(schema.refreshTokens.userId, resetRow.userId));

    res.json({
      ok: true,
      message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.',
    });
  })
);

export default router;
