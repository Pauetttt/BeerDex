import dotenv from 'dotenv';
import {
  getAiBinding,
  getR2Bucket,
  getRuntimeEnvValue,
  isWorkersRuntime,
} from './runtimeBindings';

if (!isWorkersRuntime() && process.env.NODE_ENV !== 'test') {
  try {
    dotenv.config({ path: '.env.local' });
    dotenv.config();
  } catch {
    // En entornos serverless/edge sin acceso a FS puede omitirse dotenv
  }
}

function readEnv(key: string): string | undefined {
  const runtimeVal = getRuntimeEnvValue(key);
  if (runtimeVal !== undefined) return runtimeVal;
  return process.env[key];
}

function resolveJwtSecret(
  key: 'JWT_SECRET' | 'JWT_REFRESH_SECRET',
  devFallback: string
): string {
  const raw = (readEnv(key) || '').trim();
  const nodeEnv = readEnv('NODE_ENV') || process.env.NODE_ENV || 'development';
  if (nodeEnv === 'production') {
    if (
      !raw ||
      raw.length < 32 ||
      raw.includes('dev_beerdex') ||
      raw.includes('change_me')
    ) {
      throw new Error(
        `[Security] ${key} es obligatorio en producción (mínimo 32 caracteres y sin valores por defecto).`
      );
    }
    return raw;
  }
  return raw || devFallback;
}

let geminiApiKeyOverride: string | undefined;

export const env = {
  get port(): number {
    return Number(readEnv('PORT') || 3001);
  },
  get nodeEnv(): string {
    return readEnv('NODE_ENV') || 'development';
  },
  get databaseUrl(): string {
    return (readEnv('DATABASE_URL') || '').trim();
  },
  get dbDriverOverride(): string {
    return (readEnv('DB_DRIVER') || '').trim().toLowerCase();
  },
  get jwtSecret(): string {
    return resolveJwtSecret('JWT_SECRET', 'dev_beerdex_access_secret_change_me');
  },
  get jwtRefreshSecret(): string {
    return resolveJwtSecret('JWT_REFRESH_SECRET', 'dev_beerdex_refresh_secret_change_me');
  },
  get frontendUrl(): string {
    return (readEnv('FRONTEND_URL') || '*').trim();
  },
  get blobToken(): string {
    return (readEnv('BLOB_READ_WRITE_TOKEN') || '').trim();
  },
  b2: {
    get endpoint(): string {
      return (readEnv('B2_ENDPOINT') || '').trim();
    },
    get region(): string {
      return (readEnv('B2_REGION') || '').trim();
    },
    get bucket(): string {
      return (readEnv('B2_BUCKET') || '').trim();
    },
    get keyId(): string {
      return (readEnv('B2_KEY_ID') || '').trim();
    },
    get applicationKey(): string {
      return (readEnv('B2_APPLICATION_KEY') || '').trim();
    },
    get publicUrlBase(): string {
      return (readEnv('B2_PUBLIC_URL_BASE') || '').trim();
    },
  },
  cloudinary: {
    get cloudName(): string {
      return (readEnv('CLOUDINARY_CLOUD_NAME') || '').trim();
    },
    get apiKey(): string {
      return (readEnv('CLOUDINARY_API_KEY') || '').trim();
    },
    get apiSecret(): string {
      return (readEnv('CLOUDINARY_API_SECRET') || '').trim();
    },
  },
  resend: {
    get apiKey(): string {
      return (readEnv('RESEND_API_KEY') || '').trim();
    },
    get emailFrom(): string {
      return (readEnv('EMAIL_FROM') || 'BeerDex <onboarding@resend.dev>').trim();
    },
  },
  gmail: {
    get user(): string {
      return (readEnv('GMAIL_USER') || 'beerdexoficial@gmail.com').trim();
    },
    get appPassword(): string {
      return (readEnv('GMAIL_APP_PASSWORD') || '').replace(/\s+/g, '').trim();
    },
    get fromName(): string {
      return (readEnv('GMAIL_FROM_NAME') || 'BeerDex').trim();
    },
  },
  gemini: {
    get enabled(): boolean {
      return readEnv('ANTI_CHEAT_ENABLED') === 'true';
    },
    get apiKey(): string {
      if (geminiApiKeyOverride !== undefined) return geminiApiKeyOverride;
      return (readEnv('GEMINI_API_KEY') || readEnv('GOOGLE_AI_API_KEY') || '').trim();
    },
    set apiKey(value: string) {
      geminiApiKeyOverride = value;
    },
    get model(): string {
      return (readEnv('GEMINI_MODEL') || 'gemini-2.5-flash').trim();
    },
    get strict(): boolean {
      const raw = readEnv('ANTI_CHEAT_STRICT');
      if (raw === 'false') return false;
      if (raw === 'true') return true;
      return Boolean(this.apiKey || isWorkersAiConfigured());
    },
    get adaptive(): boolean {
      return readEnv('ANTI_CHEAT_ADAPTIVE') === 'true';
    },
  },
  workersAi: {
    get accountId(): string {
      return (readEnv('CLOUDFLARE_ACCOUNT_ID') || '').trim();
    },
    get apiToken(): string {
      return (readEnv('CLOUDFLARE_API_TOKEN') || '').trim();
    },
    get model(): string {
      return (readEnv('WORKERS_AI_VISION_MODEL') || '@cf/google/gemma-4-26b-a4b-it').trim();
    },
  },
  vapid: {
    get publicKey(): string {
      return (readEnv('VAPID_PUBLIC_KEY') || '').trim();
    },
    get privateKey(): string {
      return (readEnv('VAPID_PRIVATE_KEY') || '').trim();
    },
    get subject(): string {
      return (readEnv('VAPID_SUBJECT') || 'mailto:soporte@beerdex.app').trim();
    },
  },
};

export function isPushConfigured(): boolean {
  return Boolean(env.vapid.publicKey && env.vapid.privateKey);
}

export function isWorkersAiConfigured(): boolean {
  return Boolean(getAiBinding() || (env.workersAi.accountId && env.workersAi.apiToken));
}

export function isR2Configured(): boolean {
  return Boolean(getR2Bucket());
}

export function isB2Configured(): boolean {
  return Boolean(
    env.b2.endpoint && env.b2.bucket && env.b2.keyId && env.b2.applicationKey
  );
}

export function isBlobConfigured(): boolean {
  return Boolean(env.blobToken);
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret
  );
}

export function isResendConfigured(): boolean {
  return Boolean(env.resend.apiKey);
}

export function isGmailConfigured(): boolean {
  return Boolean(env.gmail.user && env.gmail.appPassword);
}

export function isGeminiConfigured(): boolean {
  return Boolean(env.gemini.apiKey);
}
