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

function resolvePublicAppUrl(): string {
  const candidate = env.frontendUrl.split(',')[0]?.trim() || '';
  if (/^https:\/\/[^*]+$/i.test(candidate)) {
    return candidate.replace(/\/+$/, '');
  }
  return 'https://beerdex-app-sigma.vercel.app';
}

function renderBrandedEmailHtml(opts: {
  preheader: string;
  eyebrow: string;
  title: string;
  greetingHtml: string;
  introHtml: string;
  codeLabel: string;
  code: string;
  expiryText: string;
  securityNote: string;
}): string {
  const appUrl = escapeHtml(resolvePublicAppUrl());
  const logoUrl = `${appUrl}/icons/icon-192.png`;
  const senderEmail = escapeHtml(env.gmail.user);

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0C0908;color:#F8F1E5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#0C0908;">
    ${escapeHtml(opts.preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#0C0908" style="background-color:#0C0908;width:100%;margin:0;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#16110D" style="max-width:560px;width:100%;background-color:#16110D;border:1px solid #3B2D20;border-radius:16px;overflow:hidden;">
          <tr>
            <td height="4" bgcolor="#E5A93C" style="background-color:#E5A93C;background-image:linear-gradient(90deg,#C98722,#FFD166,#E5A93C);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 28px 18px 28px;border-bottom:1px solid #2A2017;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  <td width="64" valign="middle" style="padding-right:16px;">
                    <a href="${appUrl}" target="_blank" style="text-decoration:none;">
                      <img src="${logoUrl}" alt="BeerDex" width="56" height="56" style="display:block;width:56px;height:56px;border-radius:14px;border:1px solid #E5A93C;background-color:#0C0908;" />
                    </a>
                  </td>
                  <td valign="middle">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:#E5A93C;margin:0 0 4px 0;">
                      ${escapeHtml(opts.eyebrow)}
                    </div>
                    <div style="font-size:22px;font-weight:800;letter-spacing:0.3px;color:#FAF4EC;margin:0;line-height:1.2;">
                      BeerDex
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px 10px 28px;">
              <p style="margin:0 0 12px 0;font-size:16px;line-height:1.5;color:#FAF4EC;">
                ${opts.greetingHtml}
              </p>
              <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:#D7CCC0;">
                ${opts.introHtml}
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#1F1711" style="background-color:#1F1711;border:1px solid #E5A93C;border-radius:12px;">
                <tr>
                  <td align="center" style="padding:18px 16px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#B9AA98;margin:0 0 8px 0;">
                      ${escapeHtml(opts.codeLabel)}
                    </div>
                    <div style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:800;letter-spacing:10px;color:#FFD166;line-height:1.2;margin:0;padding-left:10px;">
                      ${escapeHtml(opts.code)}
                    </div>
                  </td>
                </tr>
              </table>
              <p style="margin:16px 0 0 0;font-size:13px;line-height:1.5;color:#E8DCCB;text-align:center;">
                &#9201; ${escapeHtml(opts.expiryText)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#120E0B" style="background-color:#120E0B;border:1px solid #2A2017;border-radius:10px;">
                <tr>
                  <td style="padding:12px 14px;font-size:12px;line-height:1.55;color:#B9AA98;">
                    ${escapeHtml(opts.securityNote)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 22px 28px;border-top:1px solid #2A2017;text-align:center;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#8F8273;">
                Enviado desde <span style="color:#D7CCC0;">${senderEmail}</span>
              </p>
              <p style="margin:0;font-size:12px;line-height:1.5;">
                <a href="${appUrl}" target="_blank" style="color:#E5A93C;text-decoration:none;font-weight:600;">Abrir BeerDex</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildRecoveryEmailHtml(
  payload: Pick<RecoveryEmailPayload, 'username' | 'resetCode'>
): string {
  const safeUsername = escapeHtml(payload.username);
  return renderBrandedEmailHtml({
    preheader: `Tu código de recuperación de BeerDex es ${payload.resetCode} (válido 30 minutos).`,
    eyebrow: 'Recuperación de acceso',
    title: 'BeerDex — Recuperación de cuenta',
    greetingHtml: `¡Salud, <strong>${safeUsername}</strong>!`,
    introHtml:
      'Has solicitado recuperar el acceso a tu cuenta en <strong>BeerDex</strong>. Introduce el siguiente código en la app para restablecer tu contraseña:',
    codeLabel: 'Código de restablecimiento',
    code: payload.resetCode,
    expiryText: 'Válido durante 30 minutos · Uso único',
    securityNote:
      'Por tu seguridad, nadie del equipo de BeerDex te pedirá este código. Si no has solicitado el cambio de contraseña, puedes ignorar este mensaje.',
  });
}

export function buildVerificationCodeEmailHtml(payload: {
  code: string;
  purpose: 'register' | 'verify_account';
  username?: string;
}): string {
  const safeUsername = payload.username ? escapeHtml(payload.username) : '';
  const isRegister = payload.purpose === 'register';

  const greetingHtml = safeUsername
    ? `¡Salud, <strong>${safeUsername}</strong>!`
    : '¡Salud, coleccionista!';

  const introHtml = isRegister
    ? 'Introduce este código de 4 cifras en la app para confirmar tu correo electrónico y completar tu registro en <strong>BeerDex</strong>:'
    : 'Introduce este código de 4 cifras en <strong>Ajustes &rarr; Perfil</strong> para verificar tu correo electrónico en <strong>BeerDex</strong>:';

  return renderBrandedEmailHtml({
    preheader: `Tu código de BeerDex es ${payload.code} · Válido durante 10 minutos.`,
    eyebrow: isRegister ? 'Confirmación de registro' : 'Verificación de cuenta',
    title: 'BeerDex — Código de verificación',
    greetingHtml,
    introHtml,
    codeLabel: 'Código de verificación',
    code: payload.code,
    expiryText: 'Válido durante 10 minutos · Uso único',
    securityNote:
      'Por seguridad, nadie del equipo de BeerDex te pedirá nunca este código. Si no has solicitado esta verificación, puedes ignorar este correo.',
  });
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

  if (env.nodeEnv === 'production') {
    throw new HttpError(
      503,
      'El servicio de recuperación por correo no está configurado temporalmente. Inténtalo más tarde.'
    );
  }

  if (env.nodeEnv !== 'test') {
    console.log(
      `[BeerDex Email Fallback] Para: ${payload.to} | Usuario: ${payload.username} | Código reset: ${payload.resetCode}`
    );
  }

  return {
    sentVia: 'console',
    devResetCode: payload.resetCode,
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
