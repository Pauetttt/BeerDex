# Tasks

> **Regla de cero solapamientos:** Las Olas 1, 2 y 3 tienen conjuntos de archivos 100% disjuntos. La Ola 4 se ejecuta solo tras completar Olas 1 y 2. La Ola 5 se ejecuta tras cerrar Olas 1–4. La Ola 6 es puramente operativa (fuera de Git).

## 1. Ola 1 — Cimientos: Secretos JWT, HS256, CORS y Email Fail-Closed (Hallazgos #3, #4, #11-parcial, #13)

- [x] 1.1 (`backend/src/config/env.ts`) Hacer fail-closed `env.jwtSecret` y `env.jwtRefreshSecret` en `NODE_ENV=production` si faltan, tienen `<32` caracteres o contienen valores por defecto (`dev_beerdex`/`change_me`).
- [x] 1.2 (`backend/src/middleware/authMiddleware.ts`, `backend/src/services/antiCheatService.ts`) Fijar `{ algorithms: ['HS256'] }` en `jwt.verify` y `{ algorithm: 'HS256' }` en `jwt.sign`.
- [x] 1.3 (`backend/src/app.ts`, `cloudflare.config.ts`) Eliminar reflejo de `*` con `credentials: true` en CORS: exigir lista explícita de orígenes en `FRONTEND_URL` para habilitar `credentials: true` y sustituir `FRONTEND_URL: '*'` por `https://beerdex-app-sigma.vercel.app` en `cloudflare.config.ts`.
- [x] 1.4 (`backend/src/services/emailService.ts`) Hacer fail-closed `sendPasswordRecoveryEmail` con `HttpError(503)` cuando `env.nodeEnv === 'production'` sin Gmail/Resend, y asegurar que nunca se loguee `resetCode` en producción.
- [x] 1.5 **Gate Ola 1:** Añadir tests unitarios en `backend/tests/securityWave1.test.ts` (JWT fail-closed, algoritmo HS256, CORS sin reflejo `*` + credentials, `sendPasswordRecoveryEmail` 503 en prod) y ejecutar `npm run test:backend`.

## 2. Ola 2 — Autenticación: Rate Limiting Persistente y Atomicidad (Hallazgos #2, #7, #11-auth, #14)

- [x] 2.1 (`backend/src/middleware/rateLimiters.ts`) Sustituir `keyGenerator` para usar `extractClientIpKey(req)` (eliminando confianza ciega en `cf-connecting-ip`/`x-forwarded-for` en Vercel).
- [x] 2.2 (`backend/src/routes/auth.ts`) Añadir `assertDbRateLimit` persistente por IP y cuenta en `POST /login`, `POST /forgot-password`, `POST /reset-password` y `POST /refresh`; fijar `algorithms: ['HS256']` / `algorithm: 'HS256'` en JWTs; revocar `passwordResetTokens` previos en `forgot-password` y soportar validación con `email` en `reset-password`.
- [x] 2.3 (`backend/src/routes/auth.ts`) Convertir la rotación en `POST /refresh` y el consumo en `POST /reset-password` en `UPDATE ... WHERE ... RETURNING` atómicos para eliminar condiciones de carrera.
- [x] 2.4 (`backend/src/routes/me.ts`, `backend/src/routes/beerdex.ts`) Añadir `assertDbRateLimit` en `PATCH /api/me/password`, `DELETE /api/me` y `POST /api/beers/suggestions`.
- [x] 2.5 **Gate Ola 2:** Añadir tests en `backend/tests/securityWave2.test.ts` (bypass `CF-Connecting-IP` bloqueado, concurrencia en `/refresh` y `/reset-password`, rate limits en `/me/password`, `DELETE /me`, `/beers/suggestions`) y ejecutar `npm run test:backend`.

## 3. Ola 3 — Control de Acceso, SSRF Web Push, Admin e ILIKE (Hallazgos #1, #6, #9, #10, #12)

- [x] 3.1 (`backend/src/services/pushService.ts`, `backend/src/routes/social.ts`) Implementar y aplicar `assertValidPushEndpoint` (solo `https://` en allowlist oficial FCM/Mozilla/Apple/WNS, prohibiendo IPs/localhost/otros dominios), rechazar con `409` si el `endpoint` pertenece a otro `userId`, y limitar a 10 suscripciones por usuario.
- [x] 3.2 (`backend/src/services/tabernaService.ts`, `backend/src/routes/tabernas.ts`) Restringir `members` y `mission` en `getTabernaDetail` y exigir membresía (`403`) en `getTabernaMission` cuando `taberna.visibility === 'private'` y el usuario no es miembro.
- [x] 3.3 (`backend/src/routes/admin.ts`) Comprobar `if (!updatedSuggestion) throw new HttpError(409, ...)` tras el `UPDATE ... WHERE status = 'pending' RETURNING` antes de sumar `+50` chapas.
- [x] 3.4 (`backend/src/routes/friends.ts`, `backend/src/services/tabernaService.ts`) Usar `LOWER(username) = LOWER(...)` en `POST /api/friends/request` y escapar `%`, `_` y `\` en todas las consultas `ilike`.
- [x] 3.5 **Gate Ola 3:** Añadir tests en `backend/tests/securityWave3.test.ts` (SSRF Web Push bloqueado, endpoint hijacking `409`, IDOR Taberna privada `403`/oculto, concurrencia aprobación admin, `username: "%"` devuelve `404`) y ejecutar `npm run test:backend`.

## 4. Ola 4 — Sesión Web Segura con Cookie `HttpOnly` Same-Origin (Hallazgo #8)

- [x] 4.1 (`app/vercel.json`) Añadir rewrite same-origin `{ "source": "/api/:path*", "destination": "https://beerdex-api.vercel.app/api/:path*" }` antes del fallback `/(.*)`.
- [x] 4.2 (`backend/src/routes/auth.ts`) Añadir soporte dual-mode de cookie `beerdex_refresh` (`HttpOnly; Secure; SameSite=Lax; Path=/api/auth`) cuando llegue `X-Auth-Transport: cookie` en `/login`, `/register`, `/refresh` y `/logout`, manteniendo compatibilidad con `req.body.refreshToken` para nativo y tests.
- [x] 4.3 (`app/src/services/tokenStorage.ts`, `app/src/services/api.ts`) En Web, almacenar `accessToken` solo en memoria RAM (nunca en `localStorage`), enviar `credentials: 'include'` + `X-Auth-Transport: cookie` en endpoints `/auth/*`, e incluir canje transparente de un solo uso si existe un `beerdex_refresh_token` legacy en `localStorage` borrándolo inmediatamente.
- [x] 4.4 **Gate Ola 4:** Añadir tests de transporte cookie `HttpOnly` en `backend/tests/securityWave4.test.ts` y ejecutar `npm --prefix backend run typecheck`, `npm --prefix app run typecheck`, `npm run test:backend` y `npm run build:web`.

## 5. Ola 5 — Actualización de Dependencias Vulnerables (Hallazgo #5)

- [x] 5.1 (`package.json`, `backend/package.json`, `app/package.json` y lockfiles) Ejecutar `npm audit fix` para parchear `cross-spawn`, `node-forge` y `ws`.
- [x] 5.2 (`backend/package.json`, `backend/package-lock.json`) Actualizar `drizzle-orm` a `>=0.45.4` y `zod` a `>=4.6.7`, ajustando cualquier incompatibilidad de tipos/validación detectada por `tsc --noEmit`.
- [x] 5.3 **Gate Ola 5:** Ejecutar `npm audit --omit=dev` (backend y app), `npm audit` (raíz), `npm run test:backend`, `typecheck` (backend + app) y `npm run build:web` hasta obtener 0 errores.

## 6. Ola 6 — Higiene Operativa y Rotación de Credenciales (Hallazgo #15 — Fuera de Git)

- [ ] 6.1 Generar una nueva Application Key en Backblaze B2 para el bucket `beerdex`, actualizar `B2_KEY_ID` y `B2_APPLICATION_KEY` en Vercel (`beerdex-api`, Production y Preview), redesplegar `beerdex-api` y revocar la clave anterior.
- [x] 6.2 Limpiar `BLOB_READ_WRITE_TOKEN` de producción de los archivos locales no versionados (`backend/.env.local` y `.dev.vars`) o sustituirlo por un entorno de desarrollo aislado.
- [ ] 6.3 Verificar en producción `GET https://beerdex-api.vercel.app/api/health`, login/refresh Web con cookie `HttpOnly` en Chrome y Safari, y subida/lectura de foto en Backblaze B2.
