# Proposal

## Why

La auditoría completa `/security-audit` detectó **15 vulnerabilidades** (5 de severidad **ALTA**, 6 **MEDIA** y 4 **BAJA**) distribuidas entre autenticación, autorización, SSRF, configuración HTTP/CORS, concurrencia y dependencias con CVEs conocidos.

Para remediarlas sin romper producción, sin provocar conflictos entre cambios concurrentes ni regresiones en los 53 tests actuales (y manteniendo compatibilidad con PWA iOS/Android y apps nativas Expo), se planifica una remediación en **6 olas disjuntas** con propiedad exclusiva de archivos por ola.

## What Changes

- **Ola 1 — Secretos, JWT fail-closed, CORS estricto y correos fail-closed (#3, #4, #11-parcial, #13):**
  - Bloquear arranque/uso con secretos JWT por defecto en `NODE_ENV=production`.
  - Fijar `algorithms: ['HS256']` en `authMiddleware.ts` y `antiCheatService.ts`.
  - Eliminar la combinación insegura `FRONTEND_URL='*'` + `credentials: true` en `backend/src/app.ts` y `cloudflare.config.ts`.
  - Hacer fail-closed `sendPasswordRecoveryEmail` en producción y prohibir imprimir códigos de reset en logs.
- **Ola 2 — Rate limiting persistente anti-bypass y atomicidad de sesiones (#2, #7, #11-auth, #14):**
  - Sustituir el rate limiter en memoria con cabeceras spoofables (`CF-Connecting-IP`/`X-Forwarded-For`) por `assertDbRateLimit` persistente en PostgreSQL usando `extractClientIpKey`.
  - Añadir rate limiting por IP/cuenta en `/login`, `/forgot-password`, `/reset-password`, `/refresh`, `PATCH /me/password`, `DELETE /me` y `POST /beers/suggestions`.
  - Hacer atómicos con `UPDATE ... WHERE ... RETURNING` tanto la rotación de `refreshToken` como el consumo de códigos en `reset-password` (ligando opcionalmente/estrictamente al `email` e invalidando códigos previos).
  - Fijar `algorithms: ['HS256']` en `auth.ts`.
- **Ola 3 — Prevención SSRF en Web Push, control de acceso en Tabernas privadas, atomicidad Admin y escape `ILIKE` (#1, #6, #9, #10, #12):**
  - Validar allowlist HTTPS oficial de servicios Web Push en `POST /api/push/subscribe` y `pushService.ts`; impedir secuestro de endpoints ajenos y limitar a 10 suscripciones/usuario.
  - Restringir `members` y `mission` en `GET /api/tabernas/:id` y `GET /api/tabernas/:id/mission` cuando `visibility === 'private'` y el solicitante no es miembro.
  - Verificar `updatedSuggestion` tras `UPDATE ... RETURNING` antes de sumar +50 chapas en `POST /api/admin/suggestions/:id/approve`.
  - Sustituir `ilike` por igualdad exacta en `POST /api/friends/request` y escapar `%`, `_` y `\` en buscadores `ilike`.
- **Ola 4 — Migración de sesión Web a cookie `HttpOnly` same-origin (#8):**
  - Configurar proxy same-origin `/api/:path*` en `app/vercel.json` (evitando bloqueos de cookies de terceros por Safari iOS ITP).
  - Soportar modo dual en `backend/src/routes/auth.ts` (cookie `HttpOnly; Secure; SameSite=Lax` para `refreshToken` en Web + body `refreshToken` para nativo Expo).
  - Guardar `accessToken` solo en memoria RAM en Web (`app/src/services/tokenStorage.ts` + `app/src/services/api.ts`) eliminando JWTs de `localStorage`.
- **Ola 5 — Actualización de dependencias vulnerables (#5):**
  - Parchear `drizzle-orm` (`>=0.45.4`), `zod` (`>=4.6.7`), `cross-spawn`, `node-forge` y `ws` en `backend/`, `app/` y raíz, adaptando cualquier breaking change menor y pasando `npm audit` + tests + `build:web`.
- **Ola 6 — Higiene operativa y rotación de credenciales (#15):**
  - Rotar la Application Key de Backblaze B2 en Backblaze + Vercel (`beerdex-api`) y aislar `.env.local` / `.dev.vars` con credenciales de desarrollo.

## Capabilities

### New Capabilities
- `security-auth-session-hardening`: Endurecimiento de secretos JWT fail-closed, algoritmos HS256 fijados, rate limiting persistente anti-spoofing, rotación atómica de tokens/resets y sesión Web con cookie `HttpOnly` same-origin.
- `security-access-ssrf-integrity`: Prevención SSRF y anti-secuestro en Web Push, control de acceso en Tabernas privadas, aprobación atómica en Admin y consultas `ILIKE` escapadas.
- `security-http-cors-ops`: Política CORS estricta sin reflejo de `*` con credenciales, correos de recuperación fail-closed sin fuga en logs y actualización de dependencias vulnerables con higiene operativa de secretos.

### Modified Capabilities
<!-- Ninguna: las 4 specs archivadas previas cubren B2, cola offline, flag IA y linterna Android; no requieren modificación de contrato salvo compatibilidad verificada. -->

## Impact

- **Backend (`backend/`):** `config/env.ts`, `app.ts`, `middleware/authMiddleware.ts`, `middleware/rateLimiters.ts`, `routes/auth.ts`, `routes/me.ts`, `routes/beerdex.ts`, `routes/social.ts`, `routes/tabernas.ts`, `routes/friends.ts`, `routes/admin.ts`, `services/pushService.ts`, `services/tabernaService.ts`, `services/emailService.ts`, `services/antiCheatService.ts`, `package.json`, `tests/`.
- **Frontend (`app/`):** `app/vercel.json`, `src/services/tokenStorage.ts`, `src/services/api.ts`, `package.json`.
- **Infraestructura / Raíz:** `cloudflare.config.ts`, `package.json`.
- **Fuera de alcance:** Reescritura de la app móvil nativa (`expo-secure-store` ya almacena de forma cifrada en Android Keystore / iOS Keychain y se mantiene intacta).
