import path from 'node:path';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { env, isB2Configured, isGeminiConfigured, isWorkersAiConfigured } from './config/env';
import { isWorkersRuntime } from './config/runtimeBindings';
import { getB2Object, headB2Object } from './services/b2StorageClient';
import { getDbDriver, initDb } from './db';
import achievementsRouter from './routes/achievements';
import adminRouter from './routes/admin';
import authRouter from './routes/auth';
import beerdexRouter from './routes/beerdex';
import friendsRouter from './routes/friends';
import meRouter from './routes/me';
import shopRouter from './routes/shop';
import socialRouter from './routes/social';
import tabernasRouter from './routes/tabernas';
import { getLegalPoliciesPayload } from './config/legalPolicies';
import { getActiveStorageProvider } from './services/storageService';
import { isAntiCheatAiEnabled } from './services/antiCheatService';
import { HttpError } from './utils/httpError';

export const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const B2_SAFE_KEY_REGEX = /^beerdex\/photos\/[a-zA-Z0-9._-]+$/;

function parseSafeB2Key(reqPath: string): string | null {
  if (!reqPath.startsWith('/api/media/b2/')) return null;
  let rawKey = '';
  try {
    rawKey = decodeURIComponent(reqPath.slice('/api/media/b2/'.length));
  } catch {
    return null;
  }
  if (!rawKey || rawKey.includes('..') || !B2_SAFE_KEY_REGEX.test(rawKey)) {
    return null;
  }
  return rawKey;
}

function setImmutableMediaHeaders(res: Response, contentType?: string, etag?: string): void {
  if (contentType) {
    res.setHeader('Content-Type', contentType);
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Vercel-CDN-Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (etag) {
    res.setHeader('ETag', etag);
  }
}

app.use('/api/media/b2', async (req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next();
    return;
  }
  try {
    if (!isB2Configured()) {
      res.status(404).json({ error: 'Almacenamiento B2 no configurado.' });
      return;
    }
    const rawKey = parseSafeB2Key(req.originalUrl.split('?')[0] || req.path);
    if (!rawKey) {
      res.status(400).json({ error: 'Ruta de imagen inválida.' });
      return;
    }
    if (req.method === 'HEAD') {
      const meta = await headB2Object(rawKey);
      if (!meta.exists) {
        res.status(404).end();
        return;
      }
      setImmutableMediaHeaders(res, meta.contentType || 'application/octet-stream', meta.etag);
      if (meta.contentLength !== undefined) {
        res.setHeader('Content-Length', String(meta.contentLength));
      }
      res.status(200).end();
      return;
    }
    const obj = await getB2Object(rawKey);
    if (!obj) {
      res.status(404).json({ error: 'Imagen no encontrada.' });
      return;
    }
    const ifNoneMatch = req.headers['if-none-match'];
    if (ifNoneMatch && obj.etag && ifNoneMatch === obj.etag) {
      res.status(304).end();
      return;
    }
    setImmutableMediaHeaders(res, obj.contentType, obj.etag);
    res.status(200).send(obj.body);
  } catch (err) {
    next(err);
  }
});

const DEFAULT_PROD_ORIGINS = ['https://beerdex-app-sigma.vercel.app'];

function resolveCorsConfig(): { allowAny: boolean; origins: string[]; credentials: boolean } {
  const configured = env.frontendUrl;
  if (configured === '*') {
    if (env.nodeEnv === 'production') {
      return { allowAny: false, origins: DEFAULT_PROD_ORIGINS, credentials: false };
    }
    return { allowAny: true, origins: [], credentials: false };
  }
  const origins = configured
    .split(',')
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== '*');
  return { allowAny: false, origins, credentials: origins.length > 0 };
}

app.use((req, res, next) => {
  const corsCfg = resolveCorsConfig();
  return cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (corsCfg.allowAny) {
        callback(null, true);
        return;
      }
      callback(null, corsCfg.origins.includes(origin));
    },
    credentials: corsCfg.credentials,
  })(req, res, next);
});

app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(async (_req, _res, next) => {
  try {
    await initDb();
    next();
  } catch (err) {
    next(err);
  }
});

// Servir imágenes locales en desarrollo Node cuando no se usa almacenamiento cloud
if (typeof __dirname === 'string' && !isWorkersRuntime()) {
  const uploadsDir = path.resolve(__dirname, '../uploads');
  app.use('/uploads', express.static(uploadsDir));
}

app.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'beerdex-api',
    health: '/api/health',
  });
});

app.get('/api/health', (_req, res) => {
  const aiEnabled = isAntiCheatAiEnabled();
  const geminiReady = isGeminiConfigured();
  const workersAiReady = isWorkersAiConfigured();
  const antiCheat = !aiEnabled
    ? 'disabled'
    : geminiReady && workersAiReady
      ? 'gemini+workers-ai'
      : geminiReady
        ? 'gemini'
        : workersAiReady
          ? 'workers-ai'
          : 'disabled';

  res.json({
    ok: true,
    service: 'beerdex-api',
    driver: getDbDriver(),
    storage: getActiveStorageProvider(),
    antiCheat,
    antiCheatEnabled: aiEnabled,
  });
});

app.get('/api/legal/policies', (_req, res) => {
  res.json(getLegalPoliciesPayload());
});

app.use('/api/auth', authRouter);
app.use('/api/me', meRouter);
app.use('/api/achievements', achievementsRouter);
app.use('/api/shop', shopRouter);
app.use('/api/tabernas', tabernasRouter);
app.use('/api/admin', adminRouter);
app.use('/api', beerdexRouter);
app.use('/api', friendsRouter);
app.use('/api', socialRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada.' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.details ?? {}),
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({
        error: 'La foto supera el tamaño máximo de 2 MB.',
      });
      return;
    }
    res.status(400).json({ error: `Error al subir archivo: ${err.message}` });
    return;
  }

  console.error('[BeerDex API Error]', err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

export default app;
