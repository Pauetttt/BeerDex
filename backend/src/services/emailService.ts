import { env, isResendConfigured } from '../config/env';

export interface RecoveryEmailPayload {
  to: string;
  username: string;
  resetCode: string;
}

export interface RecoveryEmailResult {
  sentVia: 'resend' | 'console';
  devResetCode?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

export async function sendPasswordRecoveryEmail(
  payload: RecoveryEmailPayload
): Promise<RecoveryEmailResult> {
  const subject = 'BeerDex — Recuperación de usuario y contraseña';
  const html = buildRecoveryEmailHtml(payload);

  if (isResendConfigured()) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resend.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.resend.emailFrom,
        to: [payload.to],
        subject,
        html,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend HTTP ${res.status}: ${detail}`);
    }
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
