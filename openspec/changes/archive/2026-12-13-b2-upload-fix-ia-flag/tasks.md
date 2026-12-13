# Tasks

## 1. Configuración y almacenamiento Backblaze B2 (`photo-storage-b2`)

- [ ] 1.1 Añadir configuración B2 (`B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_PUBLIC_URL_BASE`) y helper `isB2Configured()` en `backend/src/config/env.ts`, `backend/.env.example` y `backend/src/scripts/checkEnv.ts`.
- [ ] 1.2 Implementar cliente S3 SigV4 ligero `backend/src/services/b2StorageClient.ts` (`putB2Object`, `deleteB2Object`) usando `node:crypto` + `fetch` con timeout de 10 s y máximo 2 intentos (1 reintento).
- [ ] 1.3 Integrar Backblaze B2 en `backend/src/services/storageService.ts` con prioridad `r2 → b2 → blob → cloudinary → local`, borrado compatible para URLs de B2 y URLs legacy de Vercel Blob (`blob.vercel-storage.com`), y manejo de errores lanzando `HttpError(503, ..., { storageUnavailable: true })`.
- [ ] 1.4 Actualizar `GET /api/health` en `backend/src/app.ts` (reportar `storage: "b2"`) y la CSP en `app/vercel.json` añadiendo `https://*.backblazeb2.com` en `img-src` y `connect-src`.

## 2. Flag maestro de IA antitrampas (`anticheat-ia-flag`)

- [ ] 2.1 Añadir `env.gemini.enabled` (`ANTI_CHEAT_ENABLED === 'true'`, default `false`), corregir `env.gemini.model` por defecto a `gemini-2.5-flash` y exponer `setAntiCheatEnabledForTest` en `backend/src/config/env.ts` y `backend/src/services/antiCheatService.ts`.
- [ ] 2.2 Aplicar el guard `ANTI_CHEAT_ENABLED` en `verifyBeerFrameWithGemini`, `POST /api/beers/verify-scan`, `POST /api/beers/register` y `scanForTaberna` omitiendo únicamente la llamada IA cuando esté en `false` y manteniendo tokens, magic bytes, rate limits y deduplicación SHA-256.
- [ ] 2.3 Actualizar `GET /api/health` en `backend/src/app.ts` y `backend/src/scripts/checkEnv.ts` para reportar `antiCheat: "disabled"` y `antiCheatEnabled: false` cuando el flag esté desactivado.

## 3. Registro resiliente y cola offline (`beer-upload-offline-sync`)

- [ ] 3.1 Añadir `releaseScanVerificationTokenByJti` en `backend/src/services/antiCheatService.ts` y revertir `used_at = NULL` en `backend/src/routes/beerdex.ts` si falla `uploadBeerPhoto()` o el `INSERT` en `user_beers` por error no duplicado; aislar efectos sociales post-insert para que no devuelvan `500` tras guardar la cerveza.
- [ ] 3.2 Actualizar `app/src/app/scan.tsx` (`handleRegisterBeer`) para interceptar `antiCheatUnavailable` y `storageUnavailable` (`503`) antes del fallback offline, y restringir el encolado automático a `offlineMode` o errores reales de red/timeout (`status === 0` / `networkError`).
- [ ] 3.3 Refactorizar `app/src/services/offlineQueue.ts` añadiendo `retryCount`, `nextRetryAt` (backoff exponencial), `MAX_AUTO_RETRIES = 4`, cooldown de auto-sync (30 s), exclusión de ítems `failed` en modo automático, recuperación única ante `403 scanTokenRequired` (cuando exista `code` + `frameBase64`), eliminación de fallback inválido a `lookupBarcode`, y limpieza de ítems `409` ya registrados.
- [ ] 3.4 Actualizar `app/src/app/menu.tsx` y `app/src/context/AuthContext.tsx` para distinguir sincronización automática vs manual (`syncOfflineQueue({ manual: true })`) y mostrar el `errorMessage` de los ítems fallidos en el banner.

## 4. Linterna del escáner en Android (`android-scanner-torch`)

- [ ] 4.1 Corregir `app/src/components/WebBarcodeScanner.web.tsx`: consultar `getCapabilities()` tras `waitForVideoReady` (con reevaluación diferida), preferir lente trasera con soporte `torch`, aplicar fallback de `applyConstraints` sin ocultar el botón al primer error transitorio, y apagar el torch limpiamente al liberar el stream.
- [ ] 4.2 Corregir `app/src/app/scan.tsx` y `app/src/components/TabernaQuickScannerModal.tsx`: añadir `zIndex`/`elevation` y `hitSlop` a `torchBtn`, resetear `torchOn` al reiniciar/cambiar paso/cerrar modal, y mantener consistencia del estado tras `takePictureAsync`.

## 5. Verificación y pruebas automatizadas

- [ ] 5.1 Añadir tests unitarios e integración en `backend/tests/api.test.ts` y `backend/tests/anticheat.test.ts` cubriendo: subida/borrado Backblaze B2 (SigV4 mockeado + error `503 storageUnavailable`), liberación de token ante fallo de storage, concurrencia de token preservada, y `ANTI_CHEAT_ENABLED=false` vs `true`.
- [ ] 5.2 Ejecutar `npm run test:backend`, `npm --prefix backend run typecheck`, `npm --prefix app run typecheck` y `npm run build:web` hasta verificar todo en verde.
