import crypto from 'node:crypto';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { getAiBinding } from '../config/runtimeBindings';
import { AppDatabase, schema } from '../db';
import { HttpError } from '../utils/httpError';
import { computeImageSha256, detectMimeFromBuffer } from './storageService';

export type DetectedScanObject =
  | 'botella'
  | 'lata'
  | 'litrona'
  | 'caja'
  | 'pack'
  | 'pantalla'
  | 'papel_plano'
  | 'otro';

export interface AntiCheatResult {
  allowed: boolean;
  es_pantalla: boolean;
  tipo_detectado: DetectedScanObject;
  confianza: number;
  motivo: string;
  skipped?: boolean;
}

export const ANTI_CHEAT_MAX_CONSECUTIVE_FAILS = 5;
export const ANTI_CHEAT_PENALTY_DURATION_MS = 60 * 60 * 1000;
export const ANTI_CHEAT_WATCH_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
export const ANTI_CHEAT_NEW_USER_MIN_BEERS = 5;
export const ANTI_CHEAT_BURST_WINDOW_MS = 15 * 60 * 1000;
export const ANTI_CHEAT_BURST_MAX_SCANS = 2;
export const ANTI_CHEAT_TRUSTED_SAMPLE_RATE = 0.25;

export type AdaptiveAntiCheatReason =
  | 'taberna'
  | 'manual'
  | 'always'
  | 'watch_active'
  | 'new_account'
  | 'burst'
  | 'random_sample'
  | 'trusted_skip';

export interface AdaptiveAntiCheatDecision {
  shouldRunAi: boolean;
  reason: AdaptiveAntiCheatReason;
}

const VALID_DETECTED_TYPES = new Set<DetectedScanObject>([
  'botella',
  'lata',
  'litrona',
  'caja',
  'pack',
  'pantalla',
  'papel_plano',
  'otro',
]);

const REAL_CONTAINER_TYPES = new Set<DetectedScanObject>([
  'botella',
  'lata',
  'litrona',
  'caja',
  'pack',
]);

const ANTI_CHEAT_PROMPT = `Beer anti-cheat verifier. Reply ONLY strict JSON: {"s":boolean,"t":"botella"|"lata"|"litrona"|"caja"|"pack"|"pantalla"|"papel_plano"|"otro"}.
- s=true if the barcode/beer is on a digital screen (monitor, phone, tablet, TV, browser, pixels/moiré) -> t="pantalla", OR on flat printed paper/cutout without a real 3D container -> t="papel_plano", OR if there is NO real physical beer container visible (wall, desk, hand, blank/solid image, unrelated or unreadable blurry scene) -> t="otro".
- s=false ONLY when a real 3D physical beer container (bottle, can, litrona, crate, or pack) is clearly held or placed in the real world.`;

type TestEvaluator = (img: {
  mimeType: string;
  data: string;
  sha256: string;
}) => Promise<AntiCheatResult>;

let testEvaluator: TestEvaluator | null = null;
let enabledForTest: boolean | null = null;
let adaptiveForTest: boolean | null = null;
let strictForTest: boolean | null = null;
let randomForTest: (() => number) | null = null;

/** Registra un evaluador simulado para tests unitarios e integración. */
export function setAntiCheatEvaluatorForTest(fn: TestEvaluator | null): void {
  testEvaluator = fn;
}

/** Activa o desactiva explícitamente la inferencia IA antitrampas en entorno de test. */
export function setAntiCheatEnabledForTest(enabled: boolean | null): void {
  enabledForTest = enabled;
}

/** Indica si la inferencia visual con IA antitrampas está habilitada. */
export function isAntiCheatAiEnabled(): boolean {
  if (process.env.NODE_ENV === 'test') {
    if (enabledForTest !== null) return enabledForTest;
    if (testEvaluator !== null) return true;
    return env.gemini.enabled;
  }
  return env.gemini.enabled;
}

/** Activa o desactiva la verificación adaptativa en entorno de test. */
export function setAntiCheatAdaptiveForTest(enabled: boolean | null): void {
  adaptiveForTest = enabled;
}

/** Activa o desactiva el modo fail-closed estricto en entorno de test. */
export function setAntiCheatStrictForTest(enabled: boolean | null): void {
  strictForTest = enabled;
}

/** Inyecta un generador pseudoaleatorio determinista para tests de muestreo. */
export function setAntiCheatRandomForTest(fn: (() => number) | null): void {
  randomForTest = fn;
}

/** Extrae MIME real (por magic bytes), base64 limpio y SHA-256 desde una data URL o cadena base64. */
export function extractBase64Image(input: string): {
  mimeType: string;
  data: string;
  sha256: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new HttpError(400, 'La imagen capturada para verificación está vacía.');
  }

  let cleanData: string;
  const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(trimmed);
  if (dataUrlMatch) {
    cleanData = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    cleanData = trimmed.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(cleanData)) {
      throw new HttpError(400, 'Formato de imagen base64 inválido.');
    }
  }

  if (cleanData.length < 16) {
    throw new HttpError(400, 'La imagen capturada está incompleta o corrupta.');
  }

  const buffer = Buffer.from(cleanData, 'base64');
  if (buffer.length < 12) {
    throw new HttpError(400, 'La imagen capturada está incompleta o corrupta.');
  }
  if (env.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test' && buffer.length < 1024) {
    throw new HttpError(
      400,
      'La imagen capturada es demasiado pequeña o está dañada.'
    );
  }

  const sniffedMime = detectMimeFromBuffer(buffer);
  if (!sniffedMime) {
    throw new HttpError(
      400,
      'La imagen capturada no es un archivo JPEG, PNG o WebP válido.'
    );
  }

  return {
    mimeType: sniffedMime,
    data: cleanData,
    sha256: computeImageSha256(buffer),
  };
}

/** Parsea y normaliza la respuesta JSON devuelta por Gemini / Workers AI (formato compacto o legado). */
export function parseGeminiAntiCheatResponse(rawText: string): AntiCheatResult {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    throw new Error(`Respuesta JSON inválida de IA: ${cleaned.slice(0, 180)}`);
  }

  const rawType =
    typeof parsed.t === 'string'
      ? parsed.t
      : typeof parsed.tipo_detectado === 'string'
        ? parsed.tipo_detectado
        : 'otro';
  const tipoDetectado: DetectedScanObject = VALID_DETECTED_TYPES.has(
    rawType as DetectedScanObject
  )
    ? (rawType as DetectedScanObject)
    : 'otro';

  const rawScreenFlag = parsed.s !== undefined ? parsed.s : parsed.es_pantalla;
  const esPantallaFlag = Boolean(rawScreenFlag);
  // Solo se aprueba si s=false Y la IA identificó explícitamente un envase físico válido
  const blocked = esPantallaFlag || !REAL_CONTAINER_TYPES.has(tipoDetectado);

  const rawConf = typeof parsed.confianza === 'number' ? parsed.confianza : 0.9;
  const confianza = Math.min(1, Math.max(0, Number.isFinite(rawConf) ? rawConf : 0.9));

  const fallbackMotivo = blocked
    ? tipoDetectado === 'papel_plano'
      ? 'Impresión en papel o superficie plana detectada.'
      : tipoDetectado === 'otro'
        ? 'No se detectó un envase físico real de cerveza.'
        : 'Se detectó una pantalla en lugar de un envase real.'
    : 'Envase físico de cerveza verificado.';

  const motivo =
    typeof parsed.motivo === 'string' && parsed.motivo.trim()
      ? parsed.motivo.trim()
      : fallbackMotivo;

  return {
    allowed: !blocked,
    es_pantalla: blocked,
    tipo_detectado: tipoDetectado,
    confianza,
    motivo,
  };
}

/** Construye un mensaje claro de bloqueo antitrampas para el usuario. */
export function buildAntiCheatMessage(result: AntiCheatResult): string {
  if (result.tipo_detectado === 'papel_plano') {
    return 'Aviso antitrampas: hemos detectado un código impreso en papel o folio plano en lugar de un envase real de cerveza.';
  }
  if (result.tipo_detectado === 'otro') {
    return 'Aviso antitrampas: no hemos detectado un envase real de cerveza (botella, lata, litrona, caja o pack) en la imagen. Enfoca bien la cerveza real e inténtalo de nuevo.';
  }
  return 'Aviso antitrampas: hemos detectado que estás escaneando una pantalla en lugar de una cerveza real (botella, lata, litrona, caja o pack).';
}

/** Extrae texto JSON de la respuesta de Cloudflare Workers AI (OpenAI chat completions o legacy response). */
export function extractWorkersAiText(rawResponse: unknown): string {
  if (!rawResponse || typeof rawResponse !== 'object') {
    if (typeof rawResponse === 'string') return rawResponse.trim();
    throw new Error('Respuesta vacía de Workers AI.');
  }

  const record = rawResponse as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
    response?: unknown;
  };

  const content = record.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }

  if (record.response !== undefined) {
    if (typeof record.response === 'string') {
      return record.response.trim();
    }
    return JSON.stringify(record.response);
  }

  throw new Error('Workers AI devolvió una respuesta sin contenido JSON.');
}

async function verifyWithGeminiApi(payloadImage: {
  mimeType: string;
  data: string;
}): Promise<AntiCheatResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.gemini.model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.gemini.apiKey,
    },
    signal: AbortSignal.timeout(7000),
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: ANTI_CHEAT_PROMPT },
            {
              inlineData: {
                mimeType: payloadImage.mimeType,
                data: payloadImage.data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 120,
        responseMimeType: 'application/json',
        ...(/^gemini-2\.5-/i.test(env.gemini.model)
          ? { thinkingConfig: { thinkingBudget: 0 } }
          : {}),
        responseSchema: {
          type: 'OBJECT',
          properties: {
            s: { type: 'BOOLEAN' },
            t: {
              type: 'STRING',
              enum: [
                'botella',
                'lata',
                'litrona',
                'caja',
                'pack',
                'pantalla',
                'papel_plano',
                'otro',
              ],
            },
          },
          required: ['s', 't'],
        },
      },
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} en Gemini: ${errBody.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!rawText) {
    throw new Error('Gemini devolvió una respuesta vacía sin texto JSON.');
  }

  const result = parseGeminiAntiCheatResponse(rawText);
  console.log(
    JSON.stringify({
      event: 'anti_cheat_decision',
      provider: 'gemini',
      model: env.gemini.model,
      es_pantalla: result.es_pantalla,
      tipo_detectado: result.tipo_detectado,
      confianza: result.confianza,
    })
  );
  return result;
}

function buildWorkersAiPayload(payloadImage: { mimeType: string; data: string }) {
  return {
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: ANTI_CHEAT_PROMPT },
          {
            type: 'image_url',
            image_url: {
              url: `data:${payloadImage.mimeType};base64,${payloadImage.data}`,
            },
          },
        ],
      },
    ],
    temperature: 0,
    max_completion_tokens: 40,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_object' },
  };
}

async function verifyWithWorkersAiBinding(
  ai: NonNullable<ReturnType<typeof getAiBinding>>,
  payloadImage: { mimeType: string; data: string }
): Promise<AntiCheatResult> {
  const rawResponse = await ai.run(
    env.workersAi.model,
    buildWorkersAiPayload(payloadImage)
  );
  const rawText = extractWorkersAiText(rawResponse);
  const result = parseGeminiAntiCheatResponse(rawText);
  console.log(
    JSON.stringify({
      event: 'anti_cheat_decision',
      provider: 'workers-ai',
      model: env.workersAi.model,
      es_pantalla: result.es_pantalla,
      tipo_detectado: result.tipo_detectado,
      confianza: result.confianza,
    })
  );
  return result;
}

async function verifyWithWorkersAiRest(payloadImage: {
  mimeType: string;
  data: string;
}): Promise<AntiCheatResult> {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    env.workersAi.accountId
  )}/ai/run/${env.workersAi.model}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.workersAi.apiToken}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(buildWorkersAiPayload(payloadImage)),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} en Workers AI REST: ${errBody.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    success?: boolean;
    result?: unknown;
    errors?: Array<{ message?: string }>;
  };

  if (data.success === false) {
    throw new Error(
      data.errors?.[0]?.message || 'Workers AI REST devolvió success: false'
    );
  }

  const rawText = extractWorkersAiText(data.result ?? data);
  const result = parseGeminiAntiCheatResponse(rawText);
  console.log(
    JSON.stringify({
      event: 'anti_cheat_decision',
      provider: 'workers-ai-rest',
      model: env.workersAi.model,
      es_pantalla: result.es_pantalla,
      tipo_detectado: result.tipo_detectado,
      confianza: result.confianza,
    })
  );
  return result;
}

/**
 * Valida la captura usando cascada gratuita de proveedores:
 * 1) Google AI Studio (GEMINI_API_KEY)
 * 2) Cloudflare Workers AI binding nativo (env.AI)
 * 3) Cloudflare Workers AI REST API (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN)
 */
export async function verifyBeerFrameWithGemini(imageInput: {
  base64?: string;
  buffer?: Buffer;
  mimetype?: string;
}): Promise<AntiCheatResult> {
  let payloadImage: { mimeType: string; data: string; sha256: string };
  if (imageInput.base64) {
    payloadImage = extractBase64Image(imageInput.base64);
  } else if (imageInput.buffer && imageInput.buffer.length > 0) {
    if (
      env.nodeEnv !== 'test' &&
      process.env.NODE_ENV !== 'test' &&
      imageInput.buffer.length < 1024
    ) {
      throw new HttpError(
        400,
        'La imagen enviada es demasiado pequeña o está dañada.'
      );
    }
    const sniffed = detectMimeFromBuffer(imageInput.buffer);
    if (!sniffed) {
      throw new HttpError(
        400,
        'La imagen enviada no es un archivo JPEG, PNG o WebP válido.'
      );
    }
    payloadImage = {
      mimeType: sniffed,
      data: imageInput.buffer.toString('base64'),
      sha256: computeImageSha256(imageInput.buffer),
    };
  } else {
    throw new HttpError(400, 'Se requiere una captura o foto de la cerveza para verificar.');
  }

  if (!isAntiCheatAiEnabled()) {
    return {
      allowed: true,
      es_pantalla: false,
      tipo_detectado: 'botella',
      confianza: 1,
      motivo: 'Validación visual IA desactivada (ANTI_CHEAT_ENABLED=false)',
      skipped: true,
    };
  }

  if (process.env.NODE_ENV === 'test') {
    if (testEvaluator) {
      try {
        return await testEvaluator(payloadImage);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        if (strictForTest) {
          throw new HttpError(
            503,
            'No pudimos verificar la autenticidad de la cerveza. Inténtalo de nuevo en unos segundos.',
            { antiCheatUnavailable: true }
          );
        }
        return {
          allowed: true,
          es_pantalla: false,
          tipo_detectado: 'otro',
          confianza: 0,
          motivo: 'Validación visual omitida temporalmente por error de los proveedores IA',
          skipped: true,
        };
      }
    }
    return {
      allowed: true,
      es_pantalla: false,
      tipo_detectado: 'botella',
      confianza: 1,
      motivo: 'Validación visual omitida en entorno de test',
      skipped: true,
    };
  }

  const attempts: Array<{
    provider: string;
    model: string;
    run: () => Promise<AntiCheatResult>;
  }> = [];

  if (env.gemini.apiKey) {
    attempts.push({
      provider: 'gemini',
      model: env.gemini.model,
      run: () => verifyWithGeminiApi(payloadImage),
    });
  }

  const ai = getAiBinding();
  if (ai) {
    attempts.push({
      provider: 'workers-ai',
      model: env.workersAi.model,
      run: () => verifyWithWorkersAiBinding(ai, payloadImage),
    });
  }

  if (env.workersAi.accountId && env.workersAi.apiToken) {
    attempts.push({
      provider: 'workers-ai-rest',
      model: env.workersAi.model,
      run: () => verifyWithWorkersAiRest(payloadImage),
    });
  }

  for (const attempt of attempts) {
    try {
      return await attempt.run();
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'anti_cheat_error',
          provider: attempt.provider,
          model: attempt.model,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  if (env.gemini.strict) {
    throw new HttpError(
      503,
      attempts.length === 0
        ? 'El sistema antitrampas no está configurado en el servidor.'
        : 'No pudimos verificar la autenticidad de la cerveza. Inténtalo de nuevo en unos segundos.',
      { antiCheatUnavailable: true }
    );
  }

  if (attempts.length === 0) {
    console.warn(
      '[AntiCheat] Sin proveedores IA configurados; omitiendo validación visual.'
    );
  }

  return {
    allowed: true,
    es_pantalla: false,
    tipo_detectado: 'otro',
    confianza: 0,
    motivo:
      attempts.length === 0
        ? 'Validación visual pendiente de configuración IA'
        : 'Validación visual omitida temporalmente por error de los proveedores IA',
    skipped: true,
  };
}

/** Bloquea al usuario con HTTP 429 si tiene una penalización activa de 1 hora. */
export async function assertNotAntiCheatPenalized(
  db: AppDatabase,
  userId: string
): Promise<void> {
  const [userRow] = await db
    .select({ antiCheatBlockedUntil: schema.users.antiCheatBlockedUntil })
    .from(schema.users)
    .where(eq(schema.users.id, userId));

  const until = userRow?.antiCheatBlockedUntil;
  if (!until) return;

  const untilDate = until instanceof Date ? until : new Date(until);
  const remainingMs = untilDate.getTime() - Date.now();
  if (remainingMs <= 0) return;

  const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  throw new HttpError(
    429,
    `Has superado el límite de 5 intentos falsos seguidos. No podrás registrar cervezas durante ${remainingMinutes} min más.`,
    {
      antiCheatBlocked: true,
      antiCheatPenaltyActive: true,
      blockedUntil: untilDate.toISOString(),
      retryAfterSeconds,
    }
  );
}

/** Incrementa los fallos consecutivos; activa vigilancia 14d y al 5.º seguido aplica bloqueo de 1 hora. */
export async function recordAntiCheatFailure(
  db: AppDatabase,
  userId: string
): Promise<{
  consecutiveFails: number;
  penalized: boolean;
  blockedUntil: Date | null;
}> {
  const watchUntil = new Date(Date.now() + ANTI_CHEAT_WATCH_DURATION_MS);
  const [updated] = await db
    .update(schema.users)
    .set({
      antiCheatConsecutiveFails: sql`${schema.users.antiCheatConsecutiveFails} + 1`,
      antiCheatWatchUntil: watchUntil,
    })
    .where(eq(schema.users.id, userId))
    .returning({ fails: schema.users.antiCheatConsecutiveFails });

  const fails = updated?.fails ?? 1;
  if (fails >= ANTI_CHEAT_MAX_CONSECUTIVE_FAILS) {
    const blockedUntil = new Date(Date.now() + ANTI_CHEAT_PENALTY_DURATION_MS);
    await db
      .update(schema.users)
      .set({
        antiCheatConsecutiveFails: 0,
        antiCheatBlockedUntil: blockedUntil,
        antiCheatWatchUntil: watchUntil,
      })
      .where(eq(schema.users.id, userId));

    return {
      consecutiveFails: fails,
      penalized: true,
      blockedUntil,
    };
  }

  return {
    consecutiveFails: fails,
    penalized: false,
    blockedUntil: null,
  };
}

/** Registra actividad reciente de escaneo para detección de ráfagas en ventana de 15 minutos. */
export async function recordScanActivity(
  db: AppDatabase,
  userId: string
): Promise<void> {
  const [row] = await db
    .select({
      lastScanVerifiedAt: schema.users.lastScanVerifiedAt,
      recentScanWindowCount: schema.users.recentScanWindowCount,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId));

  const now = new Date();
  const prevMs = row?.lastScanVerifiedAt
    ? new Date(row.lastScanVerifiedAt).getTime()
    : 0;
  const withinWindow =
    prevMs > 0 && now.getTime() - prevMs <= ANTI_CHEAT_BURST_WINDOW_MS;
  const nextCount = withinWindow ? (row?.recentScanWindowCount ?? 0) + 1 : 1;

  await db
    .update(schema.users)
    .set({
      lastScanVerifiedAt: now,
      recentScanWindowCount: nextCount,
    })
    .where(eq(schema.users.id, userId));
}

/** Decide si el escaneo requiere llamada IA obligatoria o muestreo adaptativo por riesgo. */
export async function decideAdaptiveAntiCheat(
  db: AppDatabase,
  userId: string,
  source: 'verify_scan' | 'register_manual' | 'taberna'
): Promise<AdaptiveAntiCheatDecision> {
  if (source === 'taberna') {
    return { shouldRunAi: true, reason: 'taberna' };
  }
  if (source === 'register_manual') {
    return { shouldRunAi: true, reason: 'manual' };
  }

  const isAdaptiveEnabled =
    process.env.NODE_ENV === 'test' ? adaptiveForTest === true : env.gemini.adaptive;
  if (!isAdaptiveEnabled) {
    return { shouldRunAi: true, reason: 'always' };
  }

  const [[userRow], [beerCountRow]] = await Promise.all([
    db
      .select({
        antiCheatWatchUntil: schema.users.antiCheatWatchUntil,
        antiCheatConsecutiveFails: schema.users.antiCheatConsecutiveFails,
        lastScanVerifiedAt: schema.users.lastScanVerifiedAt,
        recentScanWindowCount: schema.users.recentScanWindowCount,
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.userBeers)
      .where(eq(schema.userBeers.userId, userId)),
  ]);

  const nowMs = Date.now();
  const watchUntilMs = userRow?.antiCheatWatchUntil
    ? new Date(userRow.antiCheatWatchUntil).getTime()
    : 0;
  if (watchUntilMs > nowMs || (userRow?.antiCheatConsecutiveFails ?? 0) > 0) {
    return { shouldRunAi: true, reason: 'watch_active' };
  }

  const beersCount = Number(beerCountRow?.count ?? 0);
  if (beersCount < ANTI_CHEAT_NEW_USER_MIN_BEERS) {
    return { shouldRunAi: true, reason: 'new_account' };
  }

  const lastScanMs = userRow?.lastScanVerifiedAt
    ? new Date(userRow.lastScanVerifiedAt).getTime()
    : 0;
  if (
    lastScanMs > 0 &&
    nowMs - lastScanMs <= ANTI_CHEAT_BURST_WINDOW_MS &&
    (userRow?.recentScanWindowCount ?? 0) >= ANTI_CHEAT_BURST_MAX_SCANS
  ) {
    return { shouldRunAi: true, reason: 'burst' };
  }

  const rng = randomForTest ?? Math.random;
  if (rng() < ANTI_CHEAT_TRUSTED_SAMPLE_RATE) {
    return { shouldRunAi: true, reason: 'random_sample' };
  }

  return { shouldRunAi: false, reason: 'trusted_skip' };
}

/** Resetea la racha de intentos falsos tras una verificación física exitosa. */
export async function resetAntiCheatFailures(
  db: AppDatabase,
  userId: string
): Promise<void> {
  await db
    .update(schema.users)
    .set({ antiCheatConsecutiveFails: 0 })
    .where(
      and(
        eq(schema.users.id, userId),
        gt(schema.users.antiCheatConsecutiveFails, 0)
      )
    );
}

/** Registra el fallo antitrampas y lanza HTTP 422 (intentos 1..4) o HTTP 429 (penalización 1h al 5.º). */
export async function throwAntiCheatBlockedError(
  db: AppDatabase,
  userId: string,
  antiCheat: AntiCheatResult,
  customMessage?: string
): Promise<never> {
  const { consecutiveFails, penalized, blockedUntil } = await recordAntiCheatFailure(
    db,
    userId
  );

  if (penalized && blockedUntil) {
    throw new HttpError(
      429,
      'Has realizado 5 intentos falsos seguidos. Se ha bloqueado el registro durante 1 hora.',
      {
        antiCheatBlocked: true,
        antiCheatPenaltyActive: true,
        es_pantalla: true,
        tipo_detectado: antiCheat.tipo_detectado,
        motivo: antiCheat.motivo,
        consecutiveFails: ANTI_CHEAT_MAX_CONSECUTIVE_FAILS,
        maxConsecutiveFails: ANTI_CHEAT_MAX_CONSECUTIVE_FAILS,
        blockedUntil: blockedUntil.toISOString(),
        retryAfterSeconds: Math.ceil(ANTI_CHEAT_PENALTY_DURATION_MS / 1000),
      }
    );
  }

  throw new HttpError(422, customMessage ?? buildAntiCheatMessage(antiCheat), {
    antiCheatBlocked: true,
    es_pantalla: true,
    tipo_detectado: antiCheat.tipo_detectado,
    motivo: antiCheat.motivo,
    consecutiveFails,
    maxConsecutiveFails: ANTI_CHEAT_MAX_CONSECUTIVE_FAILS,
    remainingAttempts: ANTI_CHEAT_MAX_CONSECUTIVE_FAILS - consecutiveFails,
  });
}

export type ScanVerificationPurpose = 'personal' | 'taberna';

interface ScanVerificationPayload {
  purpose: 'beerdex_scan_verified';
  scope: ScanVerificationPurpose;
  jti: string;
  sub: string;
  allowedBrandIds: number[];
  allowedBeerId: number | null;
  barcode: string;
}

const SCAN_TOKEN_TTL_MS = 10 * 60 * 1000;
const FRAME_REUSE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Impide reutilizar exactamente la misma captura de cámara en códigos de barras distintos. */
export async function assertFrameNotReused(
  db: AppDatabase,
  userId: string,
  barcode: string,
  frameSha256: string
): Promise<void> {
  const since = new Date(Date.now() - FRAME_REUSE_WINDOW_MS);
  const [duplicate] = await db
    .select({ jti: schema.scanVerificationTokens.jti })
    .from(schema.scanVerificationTokens)
    .where(
      and(
        eq(schema.scanVerificationTokens.userId, userId),
        eq(schema.scanVerificationTokens.frameSha256, frameSha256),
        gt(schema.scanVerificationTokens.createdAt, since),
        ne(schema.scanVerificationTokens.barcode, barcode)
      )
    )
    .limit(1);

  if (duplicate) {
    throw new HttpError(
      409,
      'Ya has usado exactamente esta misma captura en otro código de barras. Escanea la nueva cerveza en vivo.',
      { duplicateFrame: true }
    );
  }
}

/** Emite y persiste en BD un token de escaneo de un solo uso vinculado al usuario, marca y cerveza. */
export async function issueScanVerificationToken(
  db: AppDatabase,
  params: {
    userId: string;
    purpose: ScanVerificationPurpose;
    allowedBrandIds: number[];
    allowedBeerId?: number | null;
    barcode: string;
    frameSha256?: string | null;
    markUsedImmediately?: boolean;
  }
): Promise<string> {
  const jti = crypto.randomUUID();
  const cleanBrandIds = Array.from(new Set(params.allowedBrandIds));
  const allowedBeerId = params.allowedBeerId ?? null;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SCAN_TOKEN_TTL_MS);

  await db.insert(schema.scanVerificationTokens).values({
    jti,
    userId: params.userId,
    purpose: params.purpose,
    barcode: params.barcode,
    allowedBrandIds: cleanBrandIds,
    allowedBeerId,
    frameSha256: params.frameSha256 ?? null,
    expiresAt,
    usedAt: params.markUsedImmediately ? now : null,
  });

  const payload: ScanVerificationPayload = {
    purpose: 'beerdex_scan_verified',
    scope: params.purpose,
    jti,
    sub: params.userId,
    allowedBrandIds: cleanBrandIds,
    allowedBeerId,
    barcode: params.barcode,
  };
  return jwt.sign(payload, env.jwtSecret, { algorithm: 'HS256', expiresIn: '10m' });
}

/** Valida un token de escaneo (JWT + estado en BD sin consumirlo) para comprobar elegibilidad. */
export async function peekScanVerificationToken(
  db: AppDatabase,
  token: string | undefined,
  expected: {
    userId: string;
    purpose: ScanVerificationPurpose;
    beerId: number;
    brandId: number;
  }
): Promise<
  | { valid: true; jti: string; frameSha256: string | null }
  | { valid: false }
> {
  if (!token || !token.trim()) return { valid: false };
  let decoded: Partial<ScanVerificationPayload>;
  try {
    decoded = jwt.verify(token.trim(), env.jwtSecret, {
      algorithms: ['HS256'],
    }) as Partial<ScanVerificationPayload>;
  } catch {
    return { valid: false };
  }

  if (
    decoded.purpose !== 'beerdex_scan_verified' ||
    decoded.scope !== expected.purpose ||
    decoded.sub !== expected.userId ||
    typeof decoded.jti !== 'string' ||
    !decoded.jti
  ) {
    return { valid: false };
  }

  const [row] = await db
    .select()
    .from(schema.scanVerificationTokens)
    .where(
      and(
        eq(schema.scanVerificationTokens.jti, decoded.jti),
        eq(schema.scanVerificationTokens.userId, expected.userId),
        eq(schema.scanVerificationTokens.purpose, expected.purpose),
        isNull(schema.scanVerificationTokens.usedAt),
        gt(schema.scanVerificationTokens.expiresAt, new Date())
      )
    );

  if (!row) return { valid: false };
  if (row.allowedBeerId !== null && row.allowedBeerId !== expected.beerId) {
    return { valid: false };
  }
  const brandIds = Array.isArray(row.allowedBrandIds) ? row.allowedBrandIds : [];
  if (!brandIds.includes(expected.brandId)) {
    return { valid: false };
  }

  return {
    valid: true,
    jti: row.jti,
    frameSha256: row.frameSha256 ?? null,
  };
}

/** Consume atómicamente un token ya validado por JTI; devuelve false si ya se usó o caducó. */
export async function consumeScanVerificationTokenByJti(
  db: AppDatabase,
  jti: string,
  userId: string,
  purpose: ScanVerificationPurpose
): Promise<boolean> {
  const updated = await db
    .update(schema.scanVerificationTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.scanVerificationTokens.jti, jti),
        eq(schema.scanVerificationTokens.userId, userId),
        eq(schema.scanVerificationTokens.purpose, purpose),
        isNull(schema.scanVerificationTokens.usedAt),
        gt(schema.scanVerificationTokens.expiresAt, new Date())
      )
    )
    .returning({ jti: schema.scanVerificationTokens.jti });

  return updated.length === 1;
}

/** Revierte un token consumido a no usado si falla el almacenamiento o la inserción en BD. */
export async function releaseScanVerificationTokenByJti(
  db: AppDatabase,
  jti: string,
  userId: string,
  purpose: ScanVerificationPurpose
): Promise<void> {
  await db
    .update(schema.scanVerificationTokens)
    .set({ usedAt: null })
    .where(
      and(
        eq(schema.scanVerificationTokens.jti, jti),
        eq(schema.scanVerificationTokens.userId, userId),
        eq(schema.scanVerificationTokens.purpose, purpose),
        gt(schema.scanVerificationTokens.expiresAt, new Date())
      )
    );
}

/** Verifica y consume atómicamente en un solo paso un token de escaneo. */
export async function consumeScanVerificationToken(
  db: AppDatabase,
  token: string | undefined,
  expected: {
    userId: string;
    purpose: ScanVerificationPurpose;
    beerId: number;
    brandId: number;
  }
): Promise<{ valid: boolean; frameSha256: string | null }> {
  const checked = await peekScanVerificationToken(db, token, expected);
  if (!checked.valid) return { valid: false, frameSha256: null };
  const consumed = await consumeScanVerificationTokenByJti(
    db,
    checked.jti,
    expected.userId,
    expected.purpose
  );
  return { valid: consumed, frameSha256: consumed ? checked.frameSha256 : null };
}
