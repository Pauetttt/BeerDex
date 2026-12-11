import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, beerdexApi, isNetworkOrServerError, tabernasApi } from './api';

const OFFLINE_QUEUE_KEY = 'beerdex_pending_registrations_v1';

export interface PendingOfflineScan {
  localId: string;
  target: 'personal' | 'taberna';
  tabernaId?: string;
  tabernaName?: string;
  code?: string;
  beerId?: number;
  beerName?: string;
  rating?: number;
  tastingNotes?: string;
  scannedViaPack?: boolean;
  scanVerificationToken?: string;
  photoBase64?: string;
  frameBase64?: string;
  capturedAt: string;
  status: 'pending' | 'syncing' | 'failed';
  errorMessage?: string;
}

function makeUuidLike(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getOfflineQueue(): Promise<PendingOfflineScan[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingOfflineScan[]) : [];
  } catch {
    return [];
  }
}

async function saveOfflineQueue(items: PendingOfflineScan[]): Promise<void> {
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
}

export async function enqueueOfflineScan(
  input: Omit<PendingOfflineScan, 'localId' | 'capturedAt' | 'status'> & { localId?: string }
): Promise<PendingOfflineScan> {
  const queue = await getOfflineQueue();
  const next: PendingOfflineScan = {
    ...input,
    localId: input.localId || makeUuidLike(),
    capturedAt: new Date().toISOString(),
    status: 'pending',
  };
  await saveOfflineQueue([...queue, next]);
  return next;
}

export async function removeOfflineScan(localId: string): Promise<PendingOfflineScan[]> {
  const queue = await getOfflineQueue();
  const filtered = queue.filter((q) => q.localId !== localId);
  await saveOfflineQueue(filtered);
  return filtered;
}

export async function clearOfflineQueue(): Promise<void> {
  await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY).catch(() => {});
}

export interface SyncQueueOutcome {
  syncedCount: number;
  failedCount: number;
  remaining: PendingOfflineScan[];
}

let syncInFlight = false;

export async function syncOfflineQueue(): Promise<SyncQueueOutcome> {
  const current = await getOfflineQueue();
  if (current.length === 0 || syncInFlight) {
    return { syncedCount: 0, failedCount: 0, remaining: current };
  }

  syncInFlight = true;
  let syncedCount = 0;
  let failedCount = 0;
  const remaining: PendingOfflineScan[] = [];

  try {
    for (const item of current) {
      try {
        if (item.target === 'taberna' && item.tabernaId) {
          await tabernasApi.scan(item.tabernaId, {
            code: item.code,
            beerId: item.beerId,
            frameBase64: item.frameBase64,
          });
          syncedCount += 1;
          continue;
        }

        let targetBeerId = item.beerId;
        let scanToken = item.scanVerificationToken;
        const capturedMs = new Date(item.capturedAt).getTime();
        const needsFreshScanToken =
          !scanToken || !Number.isFinite(capturedMs) || Date.now() - capturedMs > 8 * 60 * 1000;

        if (item.code && item.frameBase64 && needsFreshScanToken) {
          const verifyRes = await beerdexApi.verifyScan({
            code: item.code,
            frameBase64: item.frameBase64,
          });
          if (!targetBeerId) {
            targetBeerId = verifyRes.beer.id;
          }
          scanToken = verifyRes.scanVerificationToken;
        } else if (!targetBeerId && item.code) {
          const lookup = await beerdexApi.lookupBarcode(item.code);
          targetBeerId = lookup.beer.id;
        }

        if (!targetBeerId) {
          remaining.push({
            ...item,
            status: 'failed',
            errorMessage: 'Falta el identificador o código de la cerveza.',
          });
          failedCount += 1;
          continue;
        }

        await beerdexApi.registerBeer({
          beerId: targetBeerId,
          rating: item.rating ?? 4,
          photoBase64: item.photoBase64,
          tastingNotes: item.tastingNotes,
          clientRequestId: item.localId,
          capturedAt: item.capturedAt,
          scannedViaPack: Boolean(item.scannedViaPack),
          scanVerificationToken: scanToken,
        });
        syncedCount += 1;
      } catch (err) {
        const isNetwork =
          err instanceof ApiError
            ? isNetworkOrServerError(err) || err.status >= 500
            : true;
        if (isNetwork) {
          remaining.push({ ...item, status: 'pending' });
        } else {
          failedCount += 1;
          remaining.push({
            ...item,
            status: 'failed',
            errorMessage:
              err instanceof Error ? err.message : 'No se pudo sincronizar este escaneo.',
          });
        }
      }
    }

    await saveOfflineQueue(remaining);
    return { syncedCount, failedCount, remaining };
  } finally {
    syncInFlight = false;
  }
}
