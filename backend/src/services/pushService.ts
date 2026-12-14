import { and, eq, inArray } from 'drizzle-orm';
import { env, isPushConfigured } from '../config/env';
import { AppDatabase, schema } from '../db';
import { HttpError } from '../utils/httpError';

const ALLOWED_PUSH_HOST_EXACT = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.wns.windows.com',
];

export function assertValidPushEndpoint(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new HttpError(400, 'Endpoint Push inválido.');
  }

  if (parsed.protocol !== 'https:') {
    throw new HttpError(400, 'El endpoint Push debe usar HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'Endpoint Push inválido.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new HttpError(400, 'Puerto no permitido en endpoint Push.');
  }

  const host = parsed.hostname.toLowerCase();
  const allowed =
    ALLOWED_PUSH_HOST_EXACT.has(host) ||
    ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);

  if (!allowed) {
    throw new HttpError(
      400,
      'Proveedor Web Push no permitido. Usa un servicio estándar del navegador.'
    );
  }
  return parsed;
}

interface WebPushLike {
  setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
  sendNotification: (
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload?: string,
    options?: { TTL?: number }
  ) => Promise<unknown>;
  default?: WebPushLike;
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<WebPushLike>;

let cachedWebPush: WebPushLike | null = null;

async function loadWebPush(): Promise<WebPushLike> {
  if (!cachedWebPush) {
    try {
      // Referencia estática para que Vercel NFT incluya web-push y sus dependencias en el bundle
      require.resolve('web-push');
    } catch {
      // ignorar si no se resuelve estáticamente
    }
    const mod = await dynamicImport('web-push');
    cachedWebPush = mod.default ?? mod;
  }
  return cachedWebPush;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface CapturedPushDelivery {
  userId: string;
  endpoint: string;
  payload: PushNotificationPayload;
}

type TestPushSender = (delivery: CapturedPushDelivery) => Promise<void>;

let testPushSender: TestPushSender | null = null;

export function setPushSenderForTest(sender: TestPushSender | null): void {
  testPushSender = sender;
}

const PUSH_SEND_TIMEOUT_MS = 5000;

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PUSH_TIMEOUT')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getPublicVapidKey(): string | null {
  return isPushConfigured() ? env.vapid.publicKey : null;
}

export async function sendPushToUsers(
  db: AppDatabase,
  userIds: string[],
  payload: PushNotificationPayload
): Promise<{ sent: number; removed: number }> {
  const usingTestSender = Boolean(testPushSender);
  if (
    !usingTestSender &&
    (process.env.NODE_ENV === 'test' || !isPushConfigured())
  ) {
    return { sent: 0, removed: 0 };
  }
  if (userIds.length === 0) {
    return { sent: 0, removed: 0 };
  }

  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) return { sent: 0, removed: 0 };

  const enabledUsers = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(
        inArray(schema.users.id, uniqueUserIds),
        eq(schema.users.pushEnabled, true)
      )
    );

  if (enabledUsers.length === 0) return { sent: 0, removed: 0 };

  const subs = await db
    .select()
    .from(schema.pushSubscriptions)
    .where(
      inArray(
        schema.pushSubscriptions.userId,
        enabledUsers.map((u) => u.id)
      )
    );

  if (subs.length === 0) return { sent: 0, removed: 0 };

  let webPush: WebPushLike | null = null;
  if (!usingTestSender) {
    try {
      webPush = await loadWebPush();
      webPush.setVapidDetails(
        env.vapid.subject,
        env.vapid.publicKey,
        env.vapid.privateKey
      );
    } catch (err) {
      console.error('[Push] Configuración VAPID inválida:', err);
      return { sent: 0, removed: 0 };
    }
  }

  const normalizedPayload: PushNotificationPayload = {
    title: payload.title,
    body: payload.body,
    url: payload.url || '/menu',
    tag: payload.tag || 'beerdex-general',
  };
  const serialized = JSON.stringify(normalizedPayload);

  let sent = 0;
  const expiredIds: number[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        assertValidPushEndpoint(sub.endpoint);
      } catch {
        expiredIds.push(sub.id);
        return;
      }
      try {
        if (testPushSender) {
          await testPushSender({
            userId: sub.userId,
            endpoint: sub.endpoint,
            payload: normalizedPayload,
          });
        } else if (webPush) {
          await withTimeout(
            webPush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              serialized,
              { TTL: 3600 }
            ),
            PUSH_SEND_TIMEOUT_MS
          );
        }
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await db
      .delete(schema.pushSubscriptions)
      .where(inArray(schema.pushSubscriptions.id, expiredIds))
      .catch(() => {});
  }

  return { sent, removed: expiredIds.length };
}
