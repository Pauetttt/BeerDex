import crypto from 'node:crypto';
import { env } from '../config/env';

const B2_REQUEST_TIMEOUT_MS = 10_000;
const B2_MAX_ATTEMPTS = 2; // 1 intento inicial + máximo 1 reintento
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeS3Key(key: string): string {
  return key
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function resolveB2Region(endpoint: string, explicitRegion?: string): string {
  if (explicitRegion && explicitRegion.trim()) {
    return explicitRegion.trim();
  }
  try {
    const host = new URL(endpoint).hostname;
    const match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(host);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  } catch {
    // Fallback abajo
  }
  return 'us-east-1';
}

export function buildB2PublicUrl(key: string): string {
  const cleanKey = key.replace(/^\/+/, '');
  const base = env.b2.publicUrlBase.replace(/\/+$/, '');
  if (base) {
    return `${base}/${cleanKey}`;
  }
  return `/api/media/b2/${cleanKey}`;
}

export function extractB2KeyFromUrl(photoUrl: string): string | null {
  if (!photoUrl) return null;
  const trimmed = photoUrl.trim();
  if (trimmed.startsWith('/api/media/b2/')) {
    return trimmed.slice('/api/media/b2/'.length);
  }
  const base = env.b2.publicUrlBase.replace(/\/+$/, '');
  if (base && trimmed.startsWith(`${base}/`)) {
    return trimmed.slice(base.length + 1);
  }

  const endpoint = env.b2.endpoint.replace(/\/+$/, '');
  if (endpoint && env.b2.bucket) {
    const pathStylePrefix = `${endpoint}/${env.b2.bucket}/`;
    if (trimmed.startsWith(pathStylePrefix)) {
      return trimmed.slice(pathStylePrefix.length);
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.endsWith('.backblazeb2.com')) {
      const bucket = env.b2.bucket;
      const filePrefix = bucket ? `/file/${bucket}/` : '/file/';
      if (parsed.pathname.startsWith(filePrefix)) {
        return parsed.pathname.slice(filePrefix.length);
      }
      if (bucket && parsed.hostname.startsWith(`${bucket}.`)) {
        return parsed.pathname.replace(/^\/+/, '');
      }
      if (bucket && parsed.pathname.startsWith(`/${bucket}/`)) {
        return parsed.pathname.slice(bucket.length + 2);
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function signB2Request(params: {
  method: 'GET' | 'HEAD' | 'PUT' | 'DELETE';
  endpoint: string;
  region: string;
  bucket: string;
  key: string;
  keyId: string;
  applicationKey: string;
  payloadSha256: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const endpointUrl = new URL(params.endpoint.replace(/\/+$/, ''));
  const encodedKey = encodeS3Key(params.key);
  const canonicalUri = `/${encodeURIComponent(params.bucket)}/${encodedKey}`;
  const url = `${endpointUrl.origin}${canonicalUri}`;

  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = endpointUrl.host;

  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${params.payloadSha256}\n` +
    `x-amz-date:${amzDate}\n`;

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadSha256,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.applicationKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.keyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url,
    headers: {
      Authorization: authorization,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': params.payloadSha256,
    },
  };
}

async function executeB2WithRetry(
  buildRequest: () => { url: string; init: RequestInit }
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= B2_MAX_ATTEMPTS; attempt += 1) {
    const { url, init } = buildRequest();
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(B2_REQUEST_TIMEOUT_MS),
      });
      if (res.ok) {
        return res;
      }
      const errText = await res.text().catch(() => '');
      const statusErr = new Error(
        `Backblaze B2 HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      if (res.status >= 500 && attempt < B2_MAX_ATTEMPTS) {
        lastError = statusErr;
        continue;
      }
      throw statusErr;
    } catch (err) {
      lastError = err;
      if (attempt < B2_MAX_ATTEMPTS) {
        continue;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Error desconocido al conectar con Backblaze B2.');
}

export async function putB2Object(params: {
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<string> {
  const endpoint = env.b2.endpoint.replace(/\/+$/, '');
  const region = resolveB2Region(endpoint, env.b2.region);
  const payloadSha256 = sha256Hex(params.body);

  await executeB2WithRetry(() => {
    const signed = signB2Request({
      method: 'PUT',
      endpoint,
      region,
      bucket: env.b2.bucket,
      key: params.key,
      keyId: env.b2.keyId,
      applicationKey: env.b2.applicationKey,
      payloadSha256,
    });
    return {
      url: signed.url,
      init: {
        method: 'PUT',
        headers: {
          ...signed.headers,
          'Content-Type': params.contentType,
          'Content-Length': String(params.body.length),
          ...(params.cacheControl ? { 'Cache-Control': params.cacheControl } : {}),
        },
        body: new Uint8Array(params.body),
      },
    };
  });

  return buildB2PublicUrl(params.key);
}

export async function getB2Object(key: string): Promise<{
  body: Buffer;
  contentType: string;
  etag?: string;
} | null> {
  const endpoint = env.b2.endpoint.replace(/\/+$/, '');
  const region = resolveB2Region(endpoint, env.b2.region);
  const signed = signB2Request({
    method: 'GET',
    endpoint,
    region,
    bucket: env.b2.bucket,
    key,
    keyId: env.b2.keyId,
    applicationKey: env.b2.applicationKey,
    payloadSha256: EMPTY_SHA256,
  });

  const res = await fetch(signed.url, {
    method: 'GET',
    headers: signed.headers,
    signal: AbortSignal.timeout(B2_REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Backblaze B2 GET HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  return {
    body: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    etag: res.headers.get('etag') || undefined,
  };
}

export async function headB2Object(key: string): Promise<{
  exists: boolean;
  contentLength?: number;
  contentType?: string;
  etag?: string;
}> {
  const endpoint = env.b2.endpoint.replace(/\/+$/, '');
  const region = resolveB2Region(endpoint, env.b2.region);
  const signed = signB2Request({
    method: 'HEAD',
    endpoint,
    region,
    bucket: env.b2.bucket,
    key,
    keyId: env.b2.keyId,
    applicationKey: env.b2.applicationKey,
    payloadSha256: EMPTY_SHA256,
  });

  const res = await fetch(signed.url, {
    method: 'HEAD',
    headers: signed.headers,
    signal: AbortSignal.timeout(B2_REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return { exists: false };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Backblaze B2 HEAD HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const lenRaw = res.headers.get('content-length');
  const parsedLen = lenRaw !== null ? Number(lenRaw) : NaN;
  return {
    exists: true,
    contentLength: Number.isFinite(parsedLen) ? parsedLen : undefined,
    contentType: res.headers.get('content-type') || undefined,
    etag: res.headers.get('etag') || undefined,
  };
}

export async function deleteB2Object(key: string): Promise<void> {
  const endpoint = env.b2.endpoint.replace(/\/+$/, '');
  const region = resolveB2Region(endpoint, env.b2.region);

  await executeB2WithRetry(() => {
    const signed = signB2Request({
      method: 'DELETE',
      endpoint,
      region,
      bucket: env.b2.bucket,
      key,
      keyId: env.b2.keyId,
      applicationKey: env.b2.applicationKey,
      payloadSha256: EMPTY_SHA256,
    });
    return {
      url: signed.url,
      init: {
        method: 'DELETE',
        headers: signed.headers,
      },
    };
  });
}
