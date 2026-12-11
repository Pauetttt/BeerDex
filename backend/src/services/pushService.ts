import { and, eq, inArray } from 'drizzle-orm';
import { env, isPushConfigured } from '../config/env';
import { AppDatabase, schema } from '../db';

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

export function getPublicVapidKey(): string | null {
  return isPushConfigured() ? env.vapid.publicKey : null;
}

export async function sendPushToUsers(
  db: AppDatabase,
  userIds: string[],
  payload: PushNotificationPayload
): Promise<{ sent: number; removed: number }> {
  if (
    process.env.NODE_ENV === 'test' ||
    !isPushConfigured() ||
    userIds.length === 0
  ) {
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

  let webPush: WebPushLike;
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

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/menu',
    tag: payload.tag || 'beerdex-general',
  });

  let sent = 0;
  const expiredIds: number[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          { TTL: 3600 }
        );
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
