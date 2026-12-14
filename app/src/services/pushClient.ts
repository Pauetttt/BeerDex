import { Platform } from 'react-native';
import { socialApi } from './api';

export interface DevicePushStatus {
  supported: boolean;
  isIosBrowserNotStandalone: boolean;
  permission: 'default' | 'granted' | 'denied' | 'unsupported';
  hasActiveSubscription: boolean;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectIosNonStandalone(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  return isIos && !isStandalone;
}

export async function getDevicePushStatus(): Promise<DevicePushStatus> {
  const isIosBrowserNotStandalone = detectIosNonStandalone();
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return {
      supported: false,
      isIosBrowserNotStandalone,
      permission: 'unsupported',
      hasActiveSubscription: false,
    };
  }

  const permission = Notification.permission;
  if (permission !== 'granted') {
    return {
      supported: true,
      isIosBrowserNotStandalone,
      permission,
      hasActiveSubscription: false,
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      isIosBrowserNotStandalone,
      permission,
      hasActiveSubscription: Boolean(sub?.endpoint),
    };
  } catch {
    return {
      supported: true,
      isIosBrowserNotStandalone,
      permission,
      hasActiveSubscription: false,
    };
  }
}

export async function enableDeviceWebPush(): Promise<
  | { ok: true }
  | { ok: false; title: string; message: string }
> {
  if (detectIosNonStandalone()) {
    return {
      ok: false,
      title: 'Instala BeerDex en tu iPhone',
      message:
        'En iOS Safari debes pulsar Compartir → Añadir a pantalla de inicio y abrir BeerDex desde el icono instalado para recibir notificaciones push.',
    };
  }

  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return {
      ok: false,
      title: 'Push no disponible aquí',
      message:
        'Las notificaciones Web Push funcionan en navegadores compatibles o desde la PWA instalada.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      title: 'Permiso denegado',
      message:
        'Debes permitir las notificaciones en tu navegador para recibir avisos cuando tus amigos suban una cerveza.',
    };
  }

  let publicKey = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
  if (!publicKey) {
    const res = await socialApi.getVapidKey();
    publicKey = res.publicKey;
  }
  if (!publicKey) {
    return {
      ok: false,
      title: 'Push sin configurar',
      message: 'El servidor no tiene configuradas las claves VAPID todavía.',
    };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
    });
  }
  const subJson = sub.toJSON();
  if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
    throw new Error('La suscripción del navegador no devolvió las claves requeridas.');
  }

  await socialApi.subscribePush({
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth,
    },
  });
  await socialApi.setPushEnabled(true);
  return { ok: true };
}

export async function disableDeviceWebPush(): Promise<void> {
  await socialApi.setPushEnabled(false);
  if (
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  ) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing?.endpoint) {
        await socialApi.unsubscribePush(existing.endpoint).catch(() => {});
        await existing.unsubscribe().catch(() => {});
      }
    } catch {
      // ignorar si SW no está listo
    }
  }
}
