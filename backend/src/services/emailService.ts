import { env, isGmailConfigured, isResendConfigured } from '../config/env';
import { HttpError } from '../utils/httpError';

export interface RecoveryEmailPayload {
  to: string;
  username: string;
  resetCode: string;
}

export interface RecoveryEmailResult {
  sentVia: 'gmail' | 'resend' | 'console';
  devResetCode?: string;
}

export interface VerificationEmailPayload {
  to: string;
  code: string;
  purpose: 'register' | 'verify_account';
  username?: string;
}

export interface VerificationEmailResult {
  sentVia: 'gmail' | 'resend' | 'console';
  devCode?: string;
}

export interface OutgoingEmailMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

let emailSenderForTest: ((mail: OutgoingEmailMessage) => Promise<void>) | null = null;

/** Inyecta un transport simulado para tests unitarios/integración de envío de correos. */
export function setEmailSenderForTest(
  fn: ((mail: OutgoingEmailMessage) => Promise<void>) | null
): void {
  emailSenderForTest = fn;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getGmailFromHeader(): string {
  const cleanName = env.gmail.fromName.replace(/"/g, '').trim() || 'BeerDex';
  return `"${cleanName}" <${env.gmail.user}>`;
}

async function sendViaGmailSmtp(mail: OutgoingEmailMessage): Promise<void> {
  const nodemailerMod = await import('nodemailer');
  const nodemailer = nodemailerMod.default ?? nodemailerMod;
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: env.gmail.user,
      pass: env.gmail.appPassword,
    },
  });
  await transporter.sendMail({
    from: mail.from,
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
}

async function sendViaResendApi(mail: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.resend.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.resend.emailFrom,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend HTTP ${res.status}: ${detail}`);
  }
}

export function buildRecoveryEmailHtml(
  payload: Pick<RecoveryEmailPayload, 'username' | 'resetCode'>
): string {
  const safeUsername = escapeHtml(payload.username);
  const safeResetCode = escapeHtml(payload.resetCode);
  return `
    <div style="font-family: sans-serif; background: #120E0B; color: #F8F1E5; padding: 24px; border-radius: 12px;">
      <h2 style="color: #E5A93C; margin-top: 0;">BeerDex</h2>
      <p>Has solicitado recuperar el acceso a tu cuenta.</p>
      <p><strong>Tu nombre de usuario:</strong> ${safeUsername}</p>
      <p><strong>Código de restablecimiento (válido 30 minutos):</strong></p>
      <p style="font-size: 24px; letter-spacing: 4px; font-weight: bold; color: #E5A93C;">${safeResetCode}</p>
      <p style="color: #B9AA98; font-size: 13px;">Si no solicitaste este correo, puedes ignorarlo.</p>
    </div>
  `;
}

export function buildVerificationCodeEmailHtml(payload: {
  code: string;
  purpose: 'register' | 'verify_account';
  username?: string;
}): string {
  const safeCode = escapeHtml(payload.code);
  const safeUsername = payload.username ? escapeHtml(payload.username) : '';
  const intro =
    payload.purpose === 'register'
      ? safeUsername
        ? `Hola <strong>${safeUsername}</strong>, usa este código de 4 cifras para confirmar tu correo y completar el registro en BeerDex:`
        : 'Usa este código de 4 cifras para confirmar tu correo y completar el registro en BeerDex:'
      : safeUsername
        ? `Hola <strong>${safeUsername}</strong>, usa este código de 4 cifras para verificar tu correo electrónico en BeerDex:`
        : 'Usa este código de 4 cifras para verificar tu correo electrónico en BeerDex:';

  return `
    <div style="font-family: sans-serif; background: #120E0B; color: #F8F1E5; padding: 24px; border-radius: 12px; border: 1px solid #3B2D20;">
      <h2 style="color: #E5A93C; margin-top: 0;">🍺 BeerDex — Verificación de correo</h2>
      <p>${intro}</p>
      <div style="margin: 18px 0; padding: 14px 20px; background: #1B1511; border: 1px solid #E5A93C; border-radius: 10px; text-align: center;">
        <span style="font-size: 32px; letter-spacing: 8px; font-weight: bold; color: #FFD166;">${safeCode}</span>
      </div>
      <p style="color: #E8DCCB; font-size: 13px;">Este código caduca en <strong>10 minutos</strong>.</p>
      <p style="color: #B9AA98; font-size: 12px;">Enviado desde ${escapeHtml(env.gmail.user)}. Si no has solicitado esta verificación, puedes ignorar este mensaje.</p>
    </div>
  `;
}

export async function sendPasswordRecoveryEmail(
  payload: RecoveryEmailPayload
): Promise<RecoveryEmailResult> {
  const subject = 'BeerDex — Recuperación de usuario y contraseña';
  const html = buildRecoveryEmailHtml(payload);
  const text = `BeerDex - Recuperación de acceso\nUsuario: ${payload.username}\nCódigo de restablecimiento (30 min): ${payload.resetCode}`;

  if (isGmailConfigured()) {
    await sendViaGmailSmtp({
      from: getGmailFromHeader(),
      to: payload.to,
      subject,
      html,
      text,
    });
    return { sentVia: 'gmail' };
  }

  if (isResendConfigured()) {
    await sendViaResendApi({ to: payload.to, subject, html });
    return { sentVia: 'resend' };
  }

  if (env.nodeEnv !== 'test') {
    console.log(
      `[BeerDex Email Fallback] Para: ${payload.to} | Usuario: ${payload.username} | Código reset: ${payload.resetCode}`
    );
  }

  return {
    sentVia: 'console',
    devResetCode: env.nodeEnv !== 'production' ? payload.resetCode : undefined,
  };
}

export async function sendVerificationCodeEmail(
  payload: VerificationEmailPayload
): Promise<VerificationEmailResult> {
  const subject =
    payload.purpose === 'register'
      ? `BeerDex — Tu código de registro: ${payload.code}`
      : `BeerDex — Código para verificar tu correo: ${payload.code}`;
  const html = buildVerificationCodeEmailHtml(payload);
  const text = `BeerDex - Código de verificación: ${payload.code} (válido durante 10 minutos).`;
  const outgoing: OutgoingEmailMessage = {
    from: getGmailFromHeader(),
    to: payload.to,
    subject,
    html,
    text,
  };

  if (process.env.NODE_ENV === 'test' && emailSenderForTest) {
    await emailSenderForTest(outgoing);
    return { sentVia: 'gmail' };
  }

  if (isGmailConfigured()) {
    await sendViaGmailSmtp(outgoing);
    return { sentVia: 'gmail' };
  }

  if (isResendConfigured()) {
    await sendViaResendApi({ to: payload.to, subject, html });
    return { sentVia: 'resend' };
  }

  if (env.nodeEnv === 'production') {
    throw new HttpError(
      503,
      'El servicio de verificación por correo no está configurado temporalmente. Inténtalo más tarde.'
    );
  }

  if (env.nodeEnv !== 'test') {
    console.log(
      `[BeerDex Verify Email Fallback] Para: ${payload.to} | Propósito: ${payload.purpose} | Código: ${payload.code}`
    );
  }

  return {
    sentVia: 'console',
    devCode: payload.code,
  };
}
