# Proposal

## Why

La auditoría forense de producción reveló tres fallos críticos que degradan el registro de cervezas y han disparado el consumo de almacenamiento:

1. **Cervezas atascadas en la cola offline y subidas fallidas:** En `POST /api/beers/register`, el backend consume (`usedAt = NOW()`) el `scanVerificationToken` *antes* de subir la foto y persistir la fila en PostgreSQL. Además, cualquier error `5xx` (como un `500` de Vercel Blob por cuota excedida o un `503` de IA en Paso 2) o timeout de 25 s es tratado por el cliente como falta de red y encolado en local con el token ya quemado. Al volver al menú, la cola intenta sincronizar con el token ya consumido (`403`) y reintenta sin límite ni backoff todos los ítems (`pending` y `failed`) en cada enfoque de pantalla.
2. **Consumo excesivo de Advanced Operations en Vercel Blob (~2.700 ops, superando el límite Hobby de 2.000/mes):** `@vercel/blob` reintenta internamente hasta 10 veces (`11` operaciones `PUT` por llamada) y cada ciclo de reintento desde la cola offline genera una nueva subida con UUID aleatorio. Además, `backend/.env.local` y `.dev.vars` comparten el token de producción. Migrar a **Backblaze B2** (API compatible con S3) elimina la restricción de 2.000 operaciones avanzadas de Vercel Blob manteniendo un coste mínimo y predecible.
3. **Acoplamiento rígido de la IA antitrampas y fallo de linterna en Android:** `backend/src/config/env.ts` activa `ANTI_CHEAT_STRICT=true` por defecto con el modelo por defecto `gemini-3.5-flash-lite`, bloqueando registros ante fallos o cuota IA sin un interruptor explícito (`ANTI_CHEAT_ENABLED`). En paralelo, la linterna del escáner falla en Android tanto en PWA Chrome (`getCapabilities()` prematuro antes del primer frame y ocultación permanente del botón tras el primer error de `applyConstraints`) como en Expo nativo (botón sin `zIndex`/`elevation`, estado `torchOn` sin resetear y desincronización tras `takePictureAsync`).

## What Changes

- **Almacenamiento de fotos en Backblaze B2 (S3-compatible):**
  - Incorporar soporte de subida (`PutObject`) y borrado (`DeleteObject`) en Backblaze B2 en `backend/src/services/storageService.ts` mediante API S3-compatible (con `maxAttempts` acotado, sin tormenta de reintentos, y URL pública configurable vía dominio B2/CDN).
  - Priorizar Backblaze B2 sobre Vercel Blob para nuevas subidas (`r2` → `b2` → `blob` → `cloudinary` → `local`), manteniendo lectura y borrado (`del`) legacy para fotos ya almacenadas en `blob.vercel-storage.com`.
  - Actualizar CSP (`img-src`, `connect-src`) en `app/vercel.json`, variables documentadas en `backend/.env.example`, `backend/src/scripts/checkEnv.ts` y reporte `storage` en `GET /api/health`.
- **Corrección del flujo de registro y cola offline:**
  - Reordenar `POST /api/beers/register` para que un fallo en `uploadBeerPhoto` o en el `INSERT` **no deje el `scanVerificationToken` quemado** (consumirlo solo tras persistir la fila o liberarlo en el rollback de error, y envolver errores de storage en `HttpError(503)` explícito).
  - En `app/src/app/scan.tsx`, interceptar `err.data?.antiCheatUnavailable` (`503`) y errores de almacenamiento antes del fallback offline, evitando encolar errores de servidor como si fueran falta de cobertura.
  - En `app/src/services/offlineQueue.ts`, añadir `retryCount`, `nextRetryAt` (backoff exponencial), tope máximo de reintentos automáticos, exclusión de ítems `failed` en sincronizaciones automáticas (solo reintento explícito manual), enfriamiento mínimo entre auto-syncs en `menu.tsx` / `AuthContext.tsx`, y regeneración limpia de token cuando haya `403 scanTokenRequired` y `code` + `frameBase64` disponibles.
- **Interruptor de IA antitrampas (`ANTI_CHEAT_ENABLED`):**
  - Añadir variable de entorno `ANTI_CHEAT_ENABLED=true|false` (por defecto `false`) en `backend/src/config/env.ts` y corregir `GEMINI_MODEL` por defecto a `gemini-2.5-flash`.
  - Cuando `ANTI_CHEAT_ENABLED=false`, omitir únicamente las llamadas de inferencia visual a Gemini / Workers AI (en Paso 1, Paso 2 y Tabernas), manteniendo intactas todas las demás protecciones: escaneo en vivo, `scanVerificationToken` de un solo uso vinculado a usuario/marca/cerveza, validación de magic bytes, rate limiting persistente en BD y deduplicación SHA-256 de frames y fotos.
  - Reflejar el estado real en `GET /api/health` (`antiCheat: 'disabled'` cuando el flag está apagado).
- **Corrección de linterna del escáner en Android (PWA + Expo nativo):**
  - En `app/src/components/WebBarcodeScanner.web.tsx`: evaluar `getCapabilities()` *después* de `waitForVideoReady` (con reevaluación tras estabilizar el track), preferir cámara trasera principal con soporte `torch` cuando haya varias lentes, evitar ocultar el botón permanentemente ante un error transitorio de `applyConstraints` (con fallback/reintento controlado y aviso no destructivo).
  - En `app/src/app/scan.tsx` y `app/src/components/TabernaQuickScannerModal.tsx`: añadir `zIndex` y `elevation` al botón de linterna sobre `CameraView`, resetear `torchOn` al reiniciar/cerrar/desmontar, y resincronizar el estado físico del LED alrededor de `takePictureAsync`.

## Capabilities

### New Capabilities
- `photo-storage-b2`: Almacenamiento principal de fotos de usuario en Backblaze B2 (API S3-compatible) con compatibilidad legacy de lectura/borrado para Vercel Blob, límites estrictos de reintentos y actualización de CSP/healthcheck.
- `beer-upload-offline-sync`: Flujo transaccional/resiliente de subida de cervezas sin quema prematura de tokens de escaneo y sincronización controlada de cola offline con backoff exponencial, límite de reintentos y separación de errores de servidor vs red.
- `anticheat-ia-flag`: Interruptor de entorno `ANTI_CHEAT_ENABLED` para activar/desactivar la inferencia visual con IA manteniendo escaneo en vivo, tokens de un solo uso, validación de imágenes y deduplicación SHA-256.
- `android-scanner-torch`: Control fiable de linterna en dispositivos Android tanto en PWA Chrome (WebRTC) como en la app nativa Expo (`CameraView`).

### Modified Capabilities
<!-- Ninguna: este proyecto acaba de inicializar OpenSpec y aún no existen specs archivadas en openspec/specs/. -->

## Impact

- **Backend (`backend/`):**
  - Dependencias: añadir `@aws-sdk/client-s3` (o cliente S3 ligero compatible con Workers/Node para Backblaze B2; decidido en `design.md`).
  - Configuración: `backend/src/config/env.ts`, `backend/.env.example`, `backend/src/scripts/checkEnv.ts`, `backend/src/app.ts`.
  - Servicios y rutas: `backend/src/services/storageService.ts`, `backend/src/services/antiCheatService.ts`, `backend/src/routes/beerdex.ts`, `backend/src/services/tabernaMissionEngine.ts`.
  - Tests: ampliar `backend/tests/api.test.ts` y `backend/tests/anticheat.test.ts` (pruebas unitarias e integración para B2, rollback de token, `ANTI_CHEAT_ENABLED` y regresión completa).
- **Frontend (`app/`):**
  - Servicios y contexto: `app/src/services/offlineQueue.ts`, `app/src/services/api.ts`, `app/src/context/AuthContext.tsx`.
  - Pantallas y componentes: `app/src/app/scan.tsx`, `app/src/app/menu.tsx`, `app/src/components/WebBarcodeScanner.web.tsx`, `app/src/components/TabernaQuickScannerModal.tsx`.
  - Infraestructura web: `app/vercel.json` (CSP para dominio público de Backblaze B2).
- **Fuera de alcance:**
  - Migración masiva retroactiva de blobs históricos de Vercel Blob hacia Backblaze B2 (las URLs antiguas seguirán funcionando en lectura y se borrarán correctamente con `del` si el usuario borra su cuenta).
  - Panel de administración en UI para cambiar `ANTI_CHEAT_ENABLED` en caliente (se controla por variable de entorno).
