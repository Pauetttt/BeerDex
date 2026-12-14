# Design

## Context

La auditoría `/security-audit` identificó 15 hallazgos que abarcan infraestructura, autenticación, autorización, SSRF, concurrencia, cliente Web y dependencias. El objetivo de este diseño es estructurar la remediación en **6 olas estrictamente ordenadas y sin solapamiento de archivos**, preservando los 53 tests existentes y garantizando que la PWA funcione en Chrome Android y Safari iOS (ITP).

## Goals / Non-Goals

**Goals:**
- Remediar el 100% de los 15 hallazgos de `/security-audit` con pruebas automatizadas de regresión por cada ola.
- Evitar solapamientos de edición entre olas y entre tareas paralelas (Olas 1, 2 y 3 son completamente disjuntas a nivel de archivos).
- Resolver el conflicto arquitectónico entre CORS estricto (#4) y cookies `HttpOnly` en Web (#8) mediante un proxy same-origin en Vercel.
- Mantener compatibilidad total con clientes nativos Expo (Android/iOS usando `Authorization: Bearer` + `expo-secure-store`).

**Non-Goals:**
- Cambiar la base de datos o migrar a un proveedor externo de autenticación (Clerk/Auth0).
- Romper compatibilidad con clientes móviles existentes que envían `refreshToken` en el cuerpo JSON.

## Decisions

### 1. Orquestación en 6 olas sin solapamientos
Para impedir conflictos de merge o dependencias circulares:
- **Olas 1, 2 y 3 tienen conjuntos de archivos 100% disjuntos** (pueden ejecutarse secuencialmente en commits atómicos o incluso en ramas/workers independientes sin tocar un solo archivo común, salvo la línea de `algorithms: ['HS256']` en `auth.ts` que queda asignada exclusivamente a Ola 2).
- **Ola 4** depende de Ola 1 (CORS) y Ola 2 (`auth.ts` atómico), por lo que **debe ejecutarse después** de cerrar Olas 1–3.
- **Ola 5** (actualización de dependencias y lockfiles, incluyendo `drizzle-orm` y `zod` v4) se ejecuta **después** de estabilizar todo el código de seguridad para aislar cualquier breaking change de API de librerías.
- **Ola 6** es exclusivamente operativa (rotación de claves B2 y limpieza de `.env.local`/`.dev.vars`) y no toca archivos versionados en Git.

| Ola | Hallazgos cubiertos | Archivos exclusivos | Dependencia |
| :--- | :--- | :--- | :--- |
| **Ola 1** | #3, #4, #11 (middleware/antiCheat), #13 | `env.ts`, `app.ts`, `cloudflare.config.ts`, `emailService.ts`, `authMiddleware.ts`, `antiCheatService.ts` | Ninguna |
| **Ola 2** | #2, #7, #11 (`auth.ts`), #14 | `rateLimiters.ts`, `routes/auth.ts`, `routes/me.ts`, `routes/beerdex.ts` | Ninguna (ejecutar antes de Ola 4) |
| **Ola 3** | #1, #6, #9, #10, #12 | `routes/social.ts`, `services/pushService.ts`, `services/tabernaService.ts`, `routes/tabernas.ts`, `routes/friends.ts`, `routes/admin.ts` | Ninguna |
| **Ola 4** | #8 | `app/vercel.json`, `app/src/services/tokenStorage.ts`, `app/src/services/api.ts`, `backend/src/routes/auth.ts` (extensión cookie) | Olas 1 y 2 |
| **Ola 5** | #5 | `backend/package*.json`, `app/package*.json`, `package*.json` | Olas 1–4 |
| **Ola 6** | #15 | Panel Backblaze B2, Vercel Env, `.env.local`, `.dev.vars` | Olas 1–5 |

### 2. Resolución del conflicto #4 (CORS) vs #8 (`HttpOnly` Cookie en Web)
- **Problema técnico:** `beerdex-app-sigma.vercel.app` y `beerdex-api.vercel.app` son *cross-site* porque `.vercel.app` pertenece a la Public Suffix List. Las cookies `SameSite=Lax/Strict` no se envían *cross-site*, y Safari iOS (ITP) bloquea cookies de terceros `SameSite=None`.
- **Decisión:**
  1. En **Ola 1**, CORS en `backend/src/app.ts` dejará de reflejar `*` cuando `credentials: true` (si `FRONTEND_URL === '*'`, rechazar en producción o desactivar `credentials`; en `cloudflare.config.ts` fijar el dominio explícito).
  2. En **Ola 4**, añadir un rewrite en `app/vercel.json`:
     `{ "source": "/api/:path*", "destination": "https://beerdex-api.vercel.app/api/:path*" }` antes de `"/(.*)"`, y usar `EXPO_PUBLIC_API_URL=/api` en el build Web de Vercel. Así todas las llamadas de la PWA son **same-origin** (`beerdex-app-sigma.vercel.app/api/...`).
  3. En `backend/src/routes/auth.ts`, implementar modo dual para `refreshToken`:
     - Si el cliente envía cabecera `X-Auth-Transport: cookie` (enviada por la PWA Web), `/login`, `/register` y `/refresh` fijan la cookie `beerdex_refresh` con `HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=2592000` y omiten `refreshToken` del JSON (o el cliente Web no lo persiste).
     - En `/refresh` y `/logout`, leer el refresh token de la cookie `beerdex_refresh` si existe, o de `req.body.refreshToken` como fallback para apps nativas Expo (`expo-secure-store`) y tests existentes.
  4. En `app/src/services/tokenStorage.ts`, en `Platform.OS === 'web'`, almacenar `accessToken` solo en una variable en memoria (nunca en `localStorage`) y dejar el `refreshToken` gestionado exclusivamente por la cookie `HttpOnly` del navegador (al recargar página, `bootstrapSession` llama a `/auth/refresh` con `credentials: 'include'`).

### 3. Allowlist SSRF para Web Push (#1 y #10)
- **Decisión:** Crear un helper `assertValidPushEndpoint(rawUrl: string): URL` reutilizado en `POST /api/push/subscribe` y `pushService.ts`:
  - Exigir `url.protocol === 'https:'`, puerto vacío o `443`, sin credenciales embebidas (`!url.username && !url.password`).
  - Exigir que `url.hostname` coincida con sufijos oficiales de servicios Web Push:
    - `fcm.googleapis.com`, `android.googleapis.com`
    - `updates.push.services.mozilla.com`, `.push.services.mozilla.com`
    - `.push.apple.com`
    - `.notify.windows.com`, `.wns.windows.com`
    - `web.push.apple.com`
  - Bloquear cualquier IP literal, `localhost` o dominio fuera de la lista blanca con `HttpError(400)`.
  - En `POST /api/push/subscribe`: comprobar si el `endpoint` ya pertenece a otro `userId` (`409`) y limitar a un máximo de 10 suscripciones activas por `userId` (borrando las más antiguas o rechazando con `400`).

### 4. Rate Limiting Persistente y Recuperación Segura (#2, #7, #14)
- **Decisión:**
  - Mantener `authLoginLimiter` / `authRecoveryLimiter` solo como capa rápida secundaria corrigiendo `keyGenerator` para usar `extractClientIpKey(req)` (no `cf-connecting-ip` ciego en Vercel), y añadir `assertDbRateLimit` persistente en PostgreSQL como defensa principal en:
    - `POST /api/auth/login`: por IP (20/15m) y por `LOWER(username)` (10/15m).
    - `POST /api/auth/forgot-password`: por IP (5/15m) y por `email` (3/15m).
    - `POST /api/auth/reset-password`: por IP (10/15m) y por `email` (5/15m).
    - `POST /api/auth/refresh`: por IP (30/15m).
    - `PATCH /api/me/password` y `DELETE /api/me`: por `userId` (5/15m).
    - `POST /api/beers/suggestions`: por `userId` (10/24h).
  - En `POST /api/auth/forgot-password`: revocar (`usedAt = now`) los `passwordResetTokens` previos no usados del usuario antes de insertar el nuevo.
  - En `POST /api/auth/reset-password`: aceptar `email` (opcional en transición si algún cliente antiguo no lo envía, validándolo contra `resetRow.userId` cuando llegue, y obligatorio en la UI de `forgot-password.tsx`) y consumir el código con un `UPDATE ... WHERE tokenHash = ... AND usedAt IS NULL AND expiresAt > now RETURNING ...` atómico.
  - En `POST /api/auth/refresh`: consumir el token con un `UPDATE ... SET revokedAt = now WHERE tokenHash = ... AND revokedAt IS NULL AND expiresAt > now RETURNING ...` atómico.

### 5. Control de Acceso en Tabernas Privadas y Escape `ILIKE` (#6, #12)
- **Decisión:**
  - En `getTabernaDetail`: si `taberna.visibility === 'private'` y `!myMember`, devolver `members: []` y `mission: null` (manteniendo solo `taberna` resumen sin `inviteCode`, `myRole: null`, `pendingRequestId` y `myBeersCount` para que el usuario pueda ver la tarjeta y solicitar acceso).
  - En `getTabernaMission(db, tabernaId, userId)`: si `taberna.visibility === 'private'`, verificar membresía con `assertTabernaMember` (lanzando `403` si no es miembro).
  - Añadir utilitario `escapeIlikePattern(raw: string): string` (`raw.replace(/[\\%_]/g, '\\$&')`) para búsquedas `ilike`, y usar `sql\`LOWER(${schema.users.username}) = LOWER(${username})\`` en `POST /api/friends/request`.

### 6. Actualización Controlada de Dependencias (#5)
- **Decisión:** Ejecutar actualizaciones en 2 pasos aislados dentro de la Ola 5:
  1. `npm audit fix` (no-breaking) en raíz, `backend/` y `app/` para parchear `cross-spawn`, `node-forge` y `ws`.
  2. Actualizar `drizzle-orm` a `^0.45.4` y `zod` a `^4.6.7` (revisando `safeParse` / `error.issues` / `z.string().email()` / `z.string().url()` en `backend/src/` tras el salto Zod v3 → v4) y validar 100% con `typecheck`, `vitest run` y `build:web`.

## Risks / Trade-offs

- **Salto de Zod v3 → v4 en Ola 5:** Zod v4 deprecó/modificó algunos encadenamientos menores de `z.string().email()` o mensajes de error; al aislarlo en la Ola 5 (tras tener todos los tests de seguridad nuevos en verde), cualquier discrepancia se detectará de inmediato por `tsc --noEmit` y `vitest run`.
- **Reinicio de sesión en Web al desplegar Ola 4:** Los usuarios que solo tenían `refreshToken` en `localStorage` necesitarán iniciar sesión una vez tras la migración a cookie `HttpOnly` (o se puede hacer un migration-hop único en `bootstrapSession`: si existe `localStorage.beerdex_refresh_token`, enviarlo una sola vez a `/auth/refresh` con `X-Auth-Transport: cookie` para canjearlo por la cookie `HttpOnly` y borrarlo inmediatamente de `localStorage`). Se incluye este canje transparente para cero fricción de usuario.
- **Rotación de `B2_APPLICATION_KEY` (Ola 6):** Crear la nueva clave en Backblaze B2 y actualizar Vercel **antes** de revocar la clave antigua para evitar downtime de 0 segundos.
