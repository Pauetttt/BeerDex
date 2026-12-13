import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, beerdexApi, isNetworkOrServerError, tabernasApi } from './api';

const OFFLINE_QUEUE_KEY = 'beerdex_pending_registrations_v1';
const MAX_AUTO_RETRIES = 4;
const BACKOFF_DELAYS_MS = [30_000, 120_000, 600_000, 1_800_000];
const MIN_AUTO_SYNC_INTERVAL_MS = 30_000;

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
  retryCount?: number;
  nextRetryAt?: string;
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
    retryCount: 0,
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
let lastAutoSyncAt = 0;

export async function syncOfflineQueue(
  options: { manual?: boolean } = {}
): Promise<SyncQueueOutcome> {
  const manual = Boolean(options.manual);
  const current = await getOfflineQueue();
  if (current.length === 0 || syncInFlight) {
    return { syncedCount: 0, failedCount: 0, remaining: current };
  }

  const nowMs = Date.now();
  if (!manual && nowMs - lastAutoSyncAt < MIN_AUTO_SYNC_INTERVAL_MS) {
    return { syncedCount: 0, failedCount: 0, remaining: current };
  }

  syncInFlight = true;
  if (!manual) {
    lastAutoSyncAt = nowMs;
  }

  let syncedCount = 0;
  let failedCount = 0;
  const remaining: PendingOfflineScan[] = [];

  try {
    for (const item of current) {
      if (!manual && item.status === 'failed') {
        remaining.push(item);
        continue;
      }
      if (!manual && item.nextRetryAt) {
        const nextMs = Date.parse(item.nextRetryAt);
        if (Number.isFinite(nextMs) && Date.now() < nextMs) {
          remaining.push(item);
          continue;
        }
      }

      try {
        if (item.target === 'taberna' && item.tabernaId) {
          if (!item.frameBase64 && !item.beerId) {
            failedCount += 1;
            remaining.push({
              ...item,
              status: 'failed',
              nextRetryAt: undefined,
              errorMessage:
                'Este escaneo de Taberna requiere volver a escanear el código con la cámara.',
            });
            continue;
          }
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
        } else if (!scanToken && !item.frameBase64) {
          failedCount += 1;
          remaining.push({
            ...item,
            status: 'failed',
            nextRetryAt: undefined,
            errorMessage:
              'Este escaneo requiere volver a escanear el código con la cámara.',
          });
          continue;
        }

        if (!targetBeerId) {
          remaining.push({
            ...item,
            status: 'failed',
            nextRetryAt: undefined,
            errorMessage: 'Falta el identificador o código de la cerveza.',
          });
          failedCount += 1;
          continue;
        }

        const sendRegister = async (tokenToUse?: string) => {
          await beerdexApi.registerBeer({
            beerId: targetBeerId!,
            rating: item.rating ?? 4,
            photoBase64: item.photoBase64,
            tastingNotes: item.tastingNotes,
            clientRequestId: item.localId,
            capturedAt: item.capturedAt,
            scannedViaPack: Boolean(item.scannedViaPack),
            scanVerificationToken: tokenToUse,
          });
        };

        try {
          await sendRegister(scanToken);
        } catch (regErr) {
          if (
            regErr instanceof ApiError &&
            regErr.status === 403 &&
            regErr.data?.scanTokenRequired &&
            item.code &&
            item.frameBase64
          ) {
            const verifyRes = await beerdexApi.verifyScan({
              code: item.code,
              frameBase64: item.frameBase64,
            });
            targetBeerId = targetBeerId || verifyRes.beer.id;
            scanToken = verifyRes.scanVerificationToken;
            await sendRegister(scanToken);
          } else {
            throw regErr;
          }
        }
        syncedCount += 1;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && !err.data?.duplicatePhoto) {
          syncedCount += 1;
          continue;
        }

        const isRetryable =
          err instanceof ApiError
            ? isNetworkOrServerError(err) || err.status >= 500
            : true;
        const errMsg =
          err instanceof Error ? err.message : 'No se pudo sincronizar este escaneo.';

        if (isRetryable) {
          const nextRetryCount = (item.retryCount ?? 0) + 1;
          if (nextRetryCount >= MAX_AUTO_RETRIES) {
            failedCount += 1;
            remaining.push({
              ...item,
              status: 'failed',
              retryCount: nextRetryCount,
              nextRetryAt: undefined,
              errorMessage: errMsg,
            });
          } else {
            const delayMs =
              BACKOFF_DELAYS_MS[Math.min(nextRetryCount - 1, BACKOFF_DELAYS_MS.length - 1)];
            remaining.push({
              ...item,
              status: 'pending',
              retryCount: nextRetryCount,
              nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
              errorMessage: errMsg,
            });
          }
        } else {
          failedCount += 1;
          remaining.push({
            ...item,
            status: 'failed',
            retryCount: item.retryCount ?? 0,
            nextRetryAt: undefined,
            errorMessage: errMsg,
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
