# Design

## Context

BeerDex opera actualmente con frontend PWA/Expo (`app/`) y backend Express + Drizzle + Neon PostgreSQL (`backend/`, desplegado principalmente en Vercel Functions con soporte opcional en Cloudflare Workers).

La auditoría (documentada en `.agent/knowledge-graph.md`) evidenció cuatro problemas interconectados:
1. `POST /api/beers/register` quema `scan_verification_tokens.used_at` antes de `uploadBeerPhoto()` y `INSERT INTO user_beers`. Si el almacenamiento o la BD fallan, el token queda invalidado mientras el cliente encola la petición con el mismo token.
2. `app/src/services/offlineQueue.ts` y sus disparadores (`menu.tsx`, `AuthContext.tsx`) reintentan toda la cola —incluidos ítems `failed`— sin límite de intentos, sin backoff y en cada enfoque del menú. Combinado con `VERCEL_BLOB_RETRIES || 10` dentro de `@vercel/blob`, esto amplifica fallos de subida en decenas de operaciones `PUT` hacia Vercel Blob (límite Hobby: 2.000/mes).
3. `backend/src/config/env.ts` carece de un flag maestro `ANTI_CHEAT_ENABLED`, usa `gemini-3.5-flash-lite` como valor por defecto y falla cerrado (`503`) cuando hay cualquier error del proveedor IA; en `scan.tsx`, un `503` en Paso 2 acaba encolado erróneamente como "sin conexión".
4. La linterna del escáner falla en Android en ambos runtimes: en PWA Chrome (`WebBarcodeScanner.web.tsx`) por consultar `getCapabilities()` antes de que el vídeo emita frames y por deshabilitar permanentemente el botón al primer error; en Expo nativo (`scan.tsx`, `TabernaQuickScannerModal.tsx`) por falta de `zIndex`/`elevation`, falta de reseteo de estado y desincronización con CameraX al disparar `takePictureAsync`.

## Goals / Non-Goals

**Goals:**
- Sustituir Vercel Blob por **Backblaze B2** (API S3-compatible) como proveedor principal de nuevas fotos en producción, manteniendo lectura y borrado de fotos legacy en `blob.vercel-storage.com`.
- Garantizar que ningún fallo en `uploadBeerPhoto()` o en la inserción de BD deje un `scanVerificationToken` consumido ni provoque reintentos infinitos en la cola offline.
- Introducir `ANTI_CHEAT_ENABLED` (`true` | `false`, por defecto `false`) para controlar la inferencia visual IA de forma explícita y segura sin debilitar tokens de escaneo, magic bytes, rate limits ni deduplicación SHA-256.
- Hacer que la linterna del escáner funcione de forma predecible en Android tanto en PWA (Chrome) como en Expo nativo (`CameraView`).
- Mantener la suite de tests backend (`vitest run`) 100% en verde y añadir cobertura específica para los nuevos comportamientos.

**Non-Goals:**
- Migrar físicamente las imágenes antiguas ya alojadas en Vercel Blob (se mantienen accesibles y borrables mientras existan).
- Cambiar el flujo de cámara a subida directa firmada desde cliente (presigned URL): las fotos ya vienen comprimidas a máx. 600 px (~40–120 KB) y pasan por validación de magic bytes y SHA-256 en el servidor.
- Implementar gestión dinámica de `ANTI_CHEAT_ENABLED` en base de datos o UI de administración.

## Decisions

### 1. Integración de Backblaze B2 con firma AWS SigV4 nativa (`node:crypto` + `fetch`) vs `@aws-sdk/client-s3`
- **Decisión:** Implementar un cliente S3-compatible mínimo y sin dependencias pesadas usando `node:crypto` (HMAC-SHA256 SigV4) y `fetch` nativo de Node 22 / Workers (`backend/src/services/b2StorageClient.ts`) con **máximo 1 reintento** (2 intentos totales) y `AbortSignal.timeout(10_000)`.
- **Justificación:**
  - Cero impacto en el tamaño del bundle (evita añadir >15 MB de `@aws-sdk/client-s3` que además complica el bundle de Cloudflare Workers).
  - Control total sobre reintentos (`maxAttempts = 2` frente a reintentos opacos del SDK) y timeouts estrictos (< timeout cliente de 25 s).
  - Solo necesitamos 2 operaciones S3 estándar sobre Backblaze B2: `PUT /{bucket}/{key}` (`PutObject`) y `DELETE /{bucket}/{key}` (`DeleteObject`).
- **Alternativa considerada:** `@aws-sdk/client-s3`. Descartada por peso del paquete, complejidad de polyfills en Workers y comportamiento de reintentos por defecto menos transparente.
- **Variables de entorno B2 (`backend/src/config/env.ts`):**
  - `B2_ENDPOINT`: endpoint S3 de Backblaze B2 (ej. `https://s3.eu-central-003.backblazeb2.com`).
  - `B2_REGION`: región derivada o explícita (ej. `eu-central-003`; si se omite, se infiere del host `s3.<region>.backblazeb2.com`).
  - `B2_BUCKET`: nombre del bucket (ej. `beerdex-photos`).
  - `B2_KEY_ID` y `B2_APPLICATION_KEY`: credenciales de Application Key de B2 (con permisos restringidos al bucket).
  - `B2_PUBLIC_URL_BASE`: base pública para servir imágenes (ej. `https://f003.backblazeb2.com/file/<bucket>` o dominio Cloudflare/CDN custom). Si no se especifica, se construye `https://<bucket>.<endpoint-host>` o `https://<endpoint-host>/<bucket>` según formato virtual/path-style.
- **Orden de prioridad en `storageService.ts`:**
  1. Cloudflare R2 binding (`getR2Bucket()`, solo si existe binding real en Workers).
  2. **Backblaze B2** (`isB2Configured()`).
  3. Vercel Blob (`isBlobConfigured()`, con `VERCEL_BLOB_RETRIES` acotado a `1` o fallback legacy si B2 no está configurado).
  4. Cloudinary (`isCloudinaryConfigured()`).
  5. Disco local (`/uploads`) / data URI en desarrollo o tests.
- **Borrado legacy:** `deleteStoredPhoto(photoUrl)` detecta el origen por prefijo/host:
  - Si coincide con `B2_PUBLIC_URL_BASE` o `backblazeb2.com` → `DELETE` en B2.
  - Si contiene `blob.vercel-storage.com` y existe `BLOB_READ_WRITE_TOKEN` → `del()` en `@vercel/blob`.
  - Si `/media/`, `/uploads/` o `cloudinary.com` → comportamiento existente.
- **Errores de almacenamiento:** En `uploadBeerPhoto()`, capturar errores de B2/Blob y lanzar `HttpError(503, 'El servicio de almacenamiento de fotos no está disponible temporalmente. Inténtalo de nuevo en unos segundos.', { storageUnavailable: true })` en lugar de dejar escapar un `500` genérico.
- **CSP en `app/vercel.json`:** Añadir `https://*.backblazeb2.com` en `img-src` y `connect-src` (manteniendo `https://*.public.blob.vercel-storage.com` para fotos antiguas).

### 2. Orden seguro de consumo de token y registro (`POST /api/beers/register`)
- **Decisión:** En `backend/src/routes/beerdex.ts`, **mantener el `peekScanVerificationToken` al inicio**, ejecutar `uploadBeerPhoto` y el `INSERT INTO user_beers` **antes** de marcar definitivamente `usedAt` (o bien hacer una reserva/consumo que se revierte a `usedAt = NULL` dentro del `catch` si `uploadBeerPhoto` o el `INSERT` fallan por error no-duplicado).
- **Elección concreta (concurrencia segura):**
  - Consumir el token atómicamente (`consumeScanVerificationTokenByJti`) justo antes de `uploadBeerPhoto` **para preservar la protección contra concurrencia** (test existente #4 en `anticheat.test.ts`: dos requests concurrentes con el mismo token nunca pueden registrar dos cervezas), **Y** envolver `uploadBeerPhoto` + `db.insert(userBeers)` en `try/catch`:
    - Si `uploadBeerPhoto` falla, **liberar el token** (`releaseScanVerificationTokenByJti(db, jti)` poniendo `usedAt = NULL` solo si `expiresAt > NOW()`) antes de relanzar el error.
    - Si `db.insert(userBeers)` falla por un error transitorio de BD (no `23505` duplicado), borrar la foto recién subida (`deleteStoredPhoto`) **y** liberar el token (`usedAt = NULL`).
- **Beneficio:** Mantiene 100% la exclusión mutua bajo concurrencia (no rompe el test de carrera) y evita quemar tokens cuando falla el almacenamiento o la red.
- **Integridad de efectos secundarios:** Los efectos secundarios no críticos posteriores al `INSERT` (p. ej. `recordActivityEvent`) ya no deben provocar `500` que haga creer al cliente que la cerveza no se registró; envolver el bloque de feed/notificaciones post-insert en `try/catch` con `console.error` para no perder la respuesta `201` de una cerveza ya insertada.

### 3. Cola offline resiliente y sin tormentas de reintentos (`offlineQueue.ts`, `scan.tsx`, `menu.tsx`, `AuthContext.tsx`)
- **Decisión en `scan.tsx` (`handleRegisterBeer`):**
  - Interceptar `err.data?.antiCheatUnavailable` y `err.data?.storageUnavailable` **antes** de `isNetworkOrServerError(err)`. Mostrar alerta clara al usuario para que reintente manualmente sin encolar falsamente como "sin conexión".
  - Reservar el encolado automático exclusivamente para **errores reales de red/timeout** (`err.status === 0 || Boolean(err.data?.networkError)`) o cuando `offlineMode === true`.
- **Decisión en `offlineQueue.ts`:**
  - Extender `PendingOfflineScan` con:
    - `retryCount?: number` (por defecto `0`)
    - `nextRetryAt?: string` (ISO timestamp con backoff exponencial: `30s`, `2m`, `10m`, `30m`; tope máximo `MAX_AUTO_RETRIES = 4`).
  - `syncOfflineQueue(options?: { manual?: boolean })`:
    - En modo automático (`manual: false`, por defecto):
      - Aplicar cooldown global en memoria (`MIN_AUTO_SYNC_INTERVAL_MS = 30_000`) para que navegar rápidamente al menú o disparar múltiples eventos no ejecute sincronizaciones seguidas.
      - **Omitir** ítems con `status === 'failed'` y ítems cuyo `nextRetryAt` sea futuro (`Date.now() < Date.parse(item.nextRetryAt)`).
    - En modo manual (`manual: true`, al pulsar *"Sincronizar ahora"* en `menu.tsx`):
      - Reintentar también ítems `failed` y sin esperar `nextRetryAt`, reseteando su ventana de reintento.
    - **Recuperación automática de `403 scanTokenRequired`:** si `registerBeer` devuelve `403` con `scanTokenRequired: true` y el ítem tiene `code` y `frameBase64` (y aún no se regeneró el token en esta pasada), llamar una sola vez a `verifyScan({ code, frameBase64 })` para obtener un token fresco y reintentar `registerBeer`.
    - **Sin `frameBase64`:** nunca hacer fallback a `lookupBarcode()` para intentar `registerBeer` sin token (falla siempre `403`); marcar directamente como `failed` con mensaje claro (*"Este escaneo requiere volver a escanear el código con la cámara"*).
    - **Clasificación de errores al sincronizar:**
      - `4xx` definitivos (`400`, `403`, `404`, `409`, `422`, `429`): `status: 'failed'`, guardando `errorMessage` legible (si es `409` "Ya has registrado esta cerveza", considerar resuelto o eliminar de la cola para no atascarla).
      - Red / `5xx`: incrementar `retryCount`; si `retryCount >= MAX_AUTO_RETRIES`, pasar a `status: 'failed'` con el último `errorMessage`; en caso contrario mantener `status: 'pending'` con `nextRetryAt` exponencial y guardar `errorMessage` para visibilidad en UI.
  - En `menu.tsx`: mostrar el `errorMessage` del ítem fallido en el banner de cola offline para que el usuario sepa exactamente qué ocurrió.

### 4. Flag de IA antitrampas (`ANTI_CHEAT_ENABLED`)
- **Decisión:** Añadir en `backend/src/config/env.ts`:
  - `env.gemini.enabled`: `readEnv('ANTI_CHEAT_ENABLED') === 'true'` (por defecto `false` si no se establece, o sobre-escribible en tests mediante `setAntiCheatEnabledForTest(boolean | null)`).
  - Corregir `env.gemini.model`: default `'gemini-2.5-flash'` (en lugar de `'gemini-3.5-flash-lite'`).
- **Comportamiento cuando `ANTI_CHEAT_ENABLED=false`:**
  - En `verifyBeerFrameWithGemini` (y en `POST /api/beers/verify-scan`, `POST /api/beers/register` y `scanForTaberna`):
    - **Se ejecutan siempre**: verificación de correo, penalización activa, rate-limit en BD, validación de código de barras, `extractBase64Image` / `parseImageInput` (magic bytes y tamaño mínimo), `assertFrameNotReused` (SHA-256 de frame), deduplicación `photoSha256`, emisión y verificación/consumo atómico de `scanVerificationToken` vinculado a `userId`, `purpose`, `allowedBrandIds` y `allowedBeerId`.
    - **Se omite únicamente** la llamada de red a Gemini / Workers AI, devolviendo `{ allowed: true, es_pantalla: false, tipo_detectado: 'botella', confianza: 1, motivo: 'Validación visual IA desactivada (ANTI_CHEAT_ENABLED=false)', skipped: true }`.
  - En `GET /api/health`: si `!env.gemini.enabled`, reportar `antiCheat: 'disabled'` (y exponer `antiCheatEnabled: boolean` opcional o mantener el campo existente `antiCheat` coherente con tests existentes).
- **Compatibilidad con tests existentes:** En `NODE_ENV === 'test'`, mantener compatibilidad total con `setAntiCheatEvaluatorForTest`: si un test inyecta `testEvaluator` sin desactivar explícitamente `setAntiCheatEnabledForTest(false)`, el evaluador de test sigue ejecutándose para que los 50 tests existentes continúen pasando sin romper contratos, y se añaden tests dedicados que prueban `ANTI_CHEAT_ENABLED=false` y `ANTI_CHEAT_ENABLED=true`.

### 5. Corrección de linterna del escáner en Android (PWA + Expo nativo)
- **PWA / Chrome Android (`app/src/components/WebBarcodeScanner.web.tsx`):**
  1. **Detección diferida de `torch`:** Mover la lectura de `videoTrack.getCapabilities()` para ejecutarla **después** de `await waitForVideoReady(...)` y añadir una comprobación secundaria tras un breve retraso (~250 ms) si inicialmente `caps.torch` no estaba poblado. Además, detectar soporte si `'torch' in caps && Boolean(caps.torch)` O si `Array.isArray(caps.fillLightMode) && caps.fillLightMode.includes('flash')`.
  2. **Selección de cámara trasera con flash:** Si el dispositivo Android tiene múltiples cámaras traseras (`navigator.mediaDevices.enumerateDevices()`), al adquirir el stream preferir la cámara `environment` estándar (`facingMode: { ideal: 'environment' }`) y, si el track inicial no expone `torch` pero hay más de una cámara trasera tras conceder permisos, intentar seleccionar la lente trasera principal (`back` / cámara 0) sin degradar la apertura rápida.
  3. **Toggle resiliente sin ocultar el botón permanentemente:** En `handleToggleTorch`, probar primero `track.applyConstraints({ advanced: [{ torch: next }] })` y como fallback `track.applyConstraints({ torch: next } as MediaTrackConstraints)`. Si falla de forma puntual, **no ejecutar `setTorchSupported(false)`** a menos que `getCapabilities()` confirme ausencia de `torch`; en su lugar mostrar un hint discreto temporal (`"No se pudo activar la linterna en esta lente"`) manteniendo el botón usable.
  4. **Sincronización y apagado limpio:** Al cerrar el stream (`releaseActiveStream`), intentar apagar el torch antes de `track.stop()` si estaba encendido (`torchOnRef.current`) y resetear `setTorchOn(false)`.
- **App Nativa Expo Android (`app/src/app/scan.tsx` y `app/src/components/TabernaQuickScannerModal.tsx`):**
  1. **Z-order y área táctil sobre `CameraView`:** Añadir `zIndex: 20` y `elevation: 8` a `styles.torchBtn` (y `hitSlop={8}`) en ambos archivos, y asegurar `pointerEvents="box-none"` en capas overlay.
  2. **Estado ligado a `onCameraReady` y ciclo de vida:** Trackear `cameraReady` en ambos componentes y resetear `setTorchOn(false)` en `handleResetToScan` (`scan.tsx`), en `resetScanner` y al cerrar el modal (`TabernaQuickScannerModal.tsx`), y al cambiar de paso (`scan` → `validating` → `photo`).
  3. **Estabilidad de LED al capturar foto en CameraX Android:** Antes de `takePictureAsync`, conservar el deseo de linterna y si `torchOn` estaba activo, re-sincronizar el estado tras la captura (o pasar `flash="off"` explícito sin que el estado visual quede desincronizado si el paso cambia).

## Risks / Trade-offs

- **Riesgo de configuración de bucket B2 (público vs privado / CORS):** Las URLs de fotos de BeerDex son públicas e inmutables (mostradas directamente en `<Image>` / `<img>` en BeerDex y perfiles de amigos). El bucket de Backblaze B2 deberá ser público (o servido tras un dominio público/Cloudflare) y permitir `GET` desde el origen de la PWA (`app/vercel.json` actualizará CSP a `https://*.backblazeb2.com` y opcionalmente un dominio custom si se usa `B2_PUBLIC_URL_BASE`).
- **Riesgo en firma SigV4 propia:** Un error en el cálculo del canonical request o payload hash (`UNSIGNED-PAYLOAD` o `sha256` del buffer) haría fallar `PutObject`/`DeleteObject` con `403 SignatureDoesNotMatch`. **Mitigación:** implementar SigV4 estándar con hash SHA-256 explícito del buffer y añadir tests unitarios deterministas que verifiquen cabeceras `Authorization`, `x-amz-date`, `x-amz-content-sha256`, firma y manejo de respuestas HTTP `200`/`403`/`503`.
- **Trade-off de `ANTI_CHEAT_ENABLED=false` por defecto:** Al desplegar sin definir `ANTI_CHEAT_ENABLED=true`, la detección visual de pantalla/papel con IA queda apagada hasta que el administrador la active en Vercel env vars. **Mitigación:** siguen activos el escaneo en vivo obligatorio, token de un solo uso por cerveza/marca, validación de magic bytes, rate limits en BD y deduplicación SHA-256; además `/api/health` y `checkEnv.ts` informan claramente si la IA está desactivada.
- **Hardware Android heterogéneo para linterna WebRTC:** Algunos fabricantes Android (ciertos MIUI/HyperOS o WebViews embebidos) no exponen `torch` a Chromium en ninguna lente. **Mitigación:** solo mostrar el botón cuando el hardware exponga la capacidad tras `waitForVideoReady`, sin falsas promesas ni desapariciones abruptas.
