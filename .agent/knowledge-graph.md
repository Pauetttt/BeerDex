# BeerDex — Grafo de Conocimiento (Graphify)

> Generado durante la auditoría de causa raíz (cola offline / subidas fallidas, operaciones avanzadas en Vercel Blob, y linterna del escáner en Android). No modifica código fuente.

## 1. Nodos

### Frontend (`app/src/`)
- **ScanRegisterScreen** (`app/src/app/scan.tsx`): Flujo de 3 pasos (escáner código de barras → foto personal → valoración y envío), linterna nativa `<CameraView enableTorch>` y fallback offline.
- **TabernaQuickScannerModal** (`app/src/components/TabernaQuickScannerModal.tsx`): Escáner rápido para misiones de Taberna (nativo y web), linterna nativa y encolado offline.
- **WebBarcodeScanner** (`app/src/components/WebBarcodeScanner.web.tsx`): Escáner WebRTC/PWA (Chrome Android / Safari iOS), decodificación `BarcodeDetector` + ZXing, captura de fotograma y control `torch` vía `MediaStreamTrack`.
- **MenuScreen** (`app/src/app/menu.tsx`): Pantalla principal con banner de cola offline y disparo automático de sincronización en `useFocusEffect`.
- **AuthContext** (`app/src/context/AuthContext.tsx`): Gestión de sesión, `offlineMode`, y triggers automáticos de `syncOfflineQueue` (arranque, login, registro, evento `window.online`).
- **OfflineQueueService** (`app/src/services/offlineQueue.ts`): Cola persistente en `AsyncStorage` (`beerdex_pending_registrations_v1`) y bucle `syncOfflineQueue`.
- **ApiClient** (`app/src/services/api.ts`): Cliente HTTP con `fetchWithTimeout` (`DEFAULT=12s`, `AI=25s`), refresh de token y clasificador `isNetworkOrServerError`.
- **ImageCompress** (`app/src/utils/imageCompress.ts`): Compresión cliente (`600px` foto / `448px` frame antitrampas) en Web Canvas y `expo-image-manipulator`.
- **ServiceWorker** (`app/public/sw.js`): Caché PWA (omite `/api/*`, `/uploads/*`, `/media/*`).

### Backend (`backend/src/` y `worker/`)
- **ExpressApp** (`backend/src/app.ts`): Middleware Express, límite JSON `3mb`, montaje de rutas y error handler global (convierte errores no-`HttpError` en HTTP `500`).
- **EnvConfig** (`backend/src/config/env.ts`): Lectura de variables (`BLOB_READ_WRITE_TOKEN`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTI_CHEAT_STRICT`, `ANTI_CHEAT_ADAPTIVE`, etc.); carga `.env.local` fuera de `NODE_ENV=test`.
- **BeerdexRoutes** (`backend/src/routes/beerdex.ts`): Endpoints `GET /api/beers/barcode/:code`, `POST /api/beers/verify-scan` y `POST /api/beers/register`.
- **TabernasRoutes / TabernaMissionEngine** (`backend/src/routes/tabernas.ts`, `backend/src/services/tabernaMissionEngine.ts`): Endpoint `POST /api/tabernas/:id/scan` y lógica `scanForTaberna`.
- **MeRoutes** (`backend/src/routes/me.ts`): Perfil `/api/me` y borrado de cuenta `DELETE /api/me` (limpia fotos almacenadas).
- **AntiCheatService** (`backend/src/services/antiCheatService.ts`): Validación visual IA en cascada (Gemini → Workers AI binding → Workers AI REST), penalizaciones, emisión/validación/consumo de `scanVerificationTokens`.
- **StorageService** (`backend/src/services/storageService.ts`): Prioridad de almacenamiento: Cloudflare R2 → **Vercel Blob** (`put`/`del` de `@vercel/blob`) → Cloudinary → disco local / data URI.
- **VercelBlobSDK** (`backend/node_modules/@vercel/blob/dist/chunk-RUHXEFX2.cjs`): SDK externo con `requestApi` y `VERCEL_BLOB_RETRIES || 10` reintentos automáticos en errores 5xx/red/desconocidos.
- **DbRateLimitService** (`backend/src/services/dbRateLimitService.ts`): Rate limit persistente en tabla `rate_limit_events`.
- **PostgreSQL / Neon** (`backend/src/db/schema.ts`): Tablas `user_beers`, `scan_verification_tokens`, `rate_limit_events`, `users`, `taberna_contributions`.
- **CloudflareWorker** (`worker/index.ts`, `cloudflare.config.ts`): Entrypoint alternativo Cloudflare Workers que comparte `BLOB_READ_WRITE_TOKEN` como secret y no define binding `PHOTOS_BUCKET` en `cloudflare.config.ts`.

---

## 2. Aristas (Dependencias y Flujos Críticos)

### Flujo de escaneo, cola offline y sincronización
- `[ScanRegisterScreen]` --(llama)--> `[WebBarcodeScanner]` (en Web/PWA)
- `[ScanRegisterScreen]` --(llama)--> `[CameraView (expo-camera)]` (en Android/iOS nativo)
- `[ScanRegisterScreen]` --(llama)--> `[ImageCompress]` (`compressAntiCheatFrame`, `compressBeerPhoto`)
- `[ScanRegisterScreen]` --(llama)--> `[ApiClient.verifyScan]` --> `[BeerdexRoutes POST /api/beers/verify-scan]`
- `[ScanRegisterScreen]` --(llama)--> `[ApiClient.registerBeer]` --> `[BeerdexRoutes POST /api/beers/register]`
- `[ScanRegisterScreen]` --(escribe_en)--> `[OfflineQueueService.enqueueOfflineScan]` (cuando `offlineMode`, `offlineQueuedMode`, o `isNetworkOrServerError(err)` incluye cualquier HTTP `>= 500` o timeout `status: 0`)
- `[TabernaQuickScannerModal]` --(llama)--> `[ApiClient.tabernasApi.scan]` --> `[TabernasRoutes POST /api/tabernas/:id/scan]`
- `[TabernaQuickScannerModal]` --(escribe_en)--> `[OfflineQueueService.enqueueOfflineScan]` (cuando `offlineMode` o `isNetworkOrServerError(err)`)
- `[MenuScreen (useFocusEffect)]` --(llama)--> `[OfflineQueueService.syncOfflineQueue]` (en cada enfoque de pantalla si `items.length > 0 && !offlineMode`)
- `[AuthContext]` --(llama)--> `[OfflineQueueService.syncOfflineQueue]` (en `bootstrapSession`, `login`, `register`, y `window.online`)
- `[OfflineQueueService.syncOfflineQueue]` --(llama)--> `[ApiClient.verifyScan]` (solo si `!scanToken || > 8 min`)
- `[OfflineQueueService.syncOfflineQueue]` --(llama)--> `[ApiClient.lookupBarcode]` (si falta `beerId` y no entró en `verifyScan` — **no emite token**)
- `[OfflineQueueService.syncOfflineQueue]` --(llama)--> `[ApiClient.registerBeer]` (reintenta TODOS los ítems, incluidos `status: 'failed'`, sin `retryCount` ni backoff)

### Flujo backend de registro, antitrampas y Vercel Blob
- `[BeerdexRoutes POST /api/beers/verify-scan]` --(llama)--> `[AntiCheatService.verifyBeerFrameWithGemini]`
- `[BeerdexRoutes POST /api/beers/verify-scan]` --(escribe_en)--> `[PostgreSQL: scan_verification_tokens]` (`issueScanVerificationToken`, TTL 10 min)
- `[BeerdexRoutes POST /api/beers/register]` --(llama)--> `[AntiCheatService.peekScanVerificationToken]`
- `[BeerdexRoutes POST /api/beers/register]` --(llama)--> `[AntiCheatService.verifyBeerFrameWithGemini]` (2.ª llamada IA siempre que la foto del paso 2 difiera del frame del paso 1)
- `[BeerdexRoutes POST /api/beers/register]` --(escribe_en)--> `[PostgreSQL: scan_verification_tokens]` (`consumeScanVerificationTokenByJti` **ANTES** de subir foto ni insertar en `user_beers`)
- `[BeerdexRoutes POST /api/beers/register]` --(llama)--> `[StorageService.uploadBeerPhoto]`
- `[StorageService.uploadBeerPhoto]` --(llama)--> `[VercelBlobSDK.put]` (único punto del repo que ejecuta una **Advanced Operation** en Vercel Blob; hasta 10 reintentos internos)
- `[BeerdexRoutes POST /api/beers/register]` --(escribe_en)--> `[PostgreSQL: user_beers]` (si falla, llama `[StorageService.deleteStoredPhoto]` → `[VercelBlobSDK.del]`)
- `[MeRoutes DELETE /api/me]` --(llama)--> `[StorageService.deleteStoredPhoto]` → `[VercelBlobSDK.del]`
- `[EnvConfig]` --(importa)--> `backend/.env.local` (`BLOB_READ_WRITE_TOKEN` real de producción fuera de `NODE_ENV=test`)
- `[CloudflareWorker]` --(usa)--> `BLOB_READ_WRITE_TOKEN` sin binding `PHOTOS_BUCKET` en `cloudflare.config.ts` (cae al proveedor Vercel Blob en `StorageService`)

### Flujo de linterna en Android (PWA y Nativo)
- `[WebBarcodeScanner]` --(llama)--> `MediaStreamTrack.getCapabilities()` (antes de `waitForVideoReady` / primer frame)
- `[WebBarcodeScanner]` --(llama)--> `MediaStreamTrack.applyConstraints({ advanced: [{ torch }] })` (al primer error ejecuta `setTorchSupported(false)` y oculta el botón)
- `[ScanRegisterScreen]` --(renderiza)--> `[CameraView (expo-camera)]` + `Pressable(torchBtn)` sin `zIndex`/`elevation`, sin resetear `torchOn` en `handleResetToScan`, y con `takePictureAsync` usando `flash='off'` por defecto
- `[TabernaQuickScannerModal]` --(renderiza)--> `[CameraView (expo-camera)]` + `Pressable(torchBtn)` sin `zIndex`/`elevation`, y sin resetear `torchOn` en `resetScanner`
