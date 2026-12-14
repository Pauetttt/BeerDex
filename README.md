# 🍺 BeerDex

[![BeerDex CI](https://github.com/Pauetttt/BeerDex/actions/workflows/ci.yml/badge.svg)](https://github.com/Pauetttt/BeerDex/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](./LICENSE)
[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo)](https://expo.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5%2F6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tests](https://img.shields.io/badge/Tests-85%2F85%20passing-brightgreen)](./backend/tests)

> **La "Pokédex" de la cerveza en la vida real.** Escanea códigos de barras a 30 FPS con IA antitrampas, colecciona 675 cartas 3D estilo códice medieval, comparte tus registros en el **Feed Social** con corazones, comentarios y avisos push, compara estadísticas con tus amigos, únete a **Tabernas** multijugador y desbloquea **200 logros**.

🌐 **App en vivo (Vercel PWA):** https://beerdex-app-sigma.vercel.app  
⚡ **API en producción (Vercel):** https://beerdex-api.vercel.app

---

## 📊 En Cifras

| Métrica | Cantidad |
| --- | ---: |
| Marcas oficiales | **100** |
| Cervezas verificadas | **675** |
| Códigos de barras verificados (`675` principales + `1.137` extras) | **1.812** |
| Países en el Atlas Mundial | **20** |
| Logros (`174` individuales + `25` Tabernas + `#200 Dios de la BeerDex`) | **200** |
| Cosméticos (`20` marcos · `19` estilos de carta 3D · `16` reliquias · `10` temas) | **65** |
| Títulos / Iconos 3D | **64** / **45** |
| Tests automatizados (Vitest + PGlite en `13` suites) | **85 / 85** |

---

## ✨ Características Principales

- 🖥️ **Interfaz Web Limpia tipo Bento + Navegación Responsive:**
  Cabecera unificada (`GlobalHeader`) con barra de navegación horizontal en escritorio (`>= 900px`) y desplegable compacto `Más ▾` (`Tesorería`, `Atlas Cervecero` y `Moderación Admin` condicional), más panel principal `/menu` tipo Bento organizado por categorías (**Colección** y **Comunidad y Tienda**) sin duplicación de datos ni scroll excesivo, conservando la paleta dark-ámbar y los **10 temas equipables**.
- ⚡ **Escáner en tiempo real a 30 FPS + IA Antitrampas:**
  Detección instantánea de códigos EAN-8 / EAN-13 / UPC / GTIN-14 desde la cámara del móvil (`BarcodeDetector` / ZXing) con linterna en Android, feedback háptico y captura automática del fotograma. Verificación visual configurable (`ANTI_CHEAT_ENABLED`, `ANTI_CHEAT_STRICT`, `ANTI_CHEAT_ADAPTIVE`) mediante cascada gratuita (**Google AI Studio Gemini** -> **Cloudflare Workers AI `@cf/google/gemma-4-26b-a4b-it`**) que exige un envase físico real (`botella`, `lata`, `litrona`, `caja`, `pack`) y bloquea `pantalla`, `papel_plano` y `otro`; validación estricta por *magic bytes* y tamaño mínimo; **tokens de un solo uso** persistidos en Neon (`scan_verification_tokens`) con una sola llamada IA en `verify-scan` (y liberación automática del token si falla la subida de foto); deduplicación SHA-256 (`user_beers.photo_sha256`); bloqueo de **1 hora** tras 5 intentos falsos seguidos y **rate limiting persistente en PostgreSQL** (`rate_limit_events`).
- 📸 **Feed Social Interactivo, Estadísticas de Amigos y Push:**
  - **Feed de Publicaciones (`GET /api/friends/feed`):** muestra hasta las **últimas 5 publicaciones por persona** (tuyas y de tus amigos `accepted`), con foto, valoración, **nota de cata**, **corazones** (`POST /api/friends/feed/:id/like` con actualización optimista y rate limit) y **comentarios** (1–280 caracteres, borrado permitido al autor o dueño del post). Solo cuentan los registros de la BeerDex (no escaneos de Taberna).
  - **Estadísticas de Coleccionista compartidas (`GET /api/users/:id/stats`):** consulta tus propias métricas y las de tus amigos aceptados con privacidad estricta (`403` anti-IDOR a no amigos): nota media, ABV medio, rachas, favoritos, desglose por formato y actividad de los últimos 6 meses en `/profile` y `/friend/[id]`.
  - **Notificaciones Web Push (`VAPID`):** avisos instantáneos al móvil cuando un amigo registra una cerveza, te da un corazón o comenta tu publicación.
- 📚 **Catálogo Oficial y Códigos de Barras Verificados:**
  **100 marcas**, **675 cervezas** de **20 países** en **6 estilos** (`Lager`, `Tostada`, `Negra`, `IPA`, `Trigo`, `0,0%`), formatos `botellín`, `lata` y `litrona`, y **1.812 códigos verificados**, con resolución auxiliar en **Open Food Facts + Open Products Facts** (`?product_type=all`), sub-prefijos GS1 específicos y selector multimarca con confirmación obligatoria cuando un fabricante comparte prefijo.
- ☁️ **Almacenamiento Privado en Backblaze B2 con Proxy Cacheable:**
  Subida de fotos firmada con **AWS SigV4** a bucket privado de **Backblaze B2** y entrega mediante proxy `/api/media/b2/*` con validación estricta de clave, `ETag` / `304 Not Modified` y cabeceras inmutables en CDN (`max-age=31536000, immutable`). Incluye script de migración desde Vercel Blob (`storage:migrate-blob-to-b2`) y soporte alternativo para Vercel Blob, Cloudinary, Cloudflare R2 y disco local (`/uploads`).
- 🗺️ **Atlas Mundial, Notas de Cata y Próxima Conquista:**
  Pantalla `/atlas` con progreso por países y regiones geográficas, notas de cata editables por cerveza, buscador y filtros en `BeerDex` con conmutación automática entre vista `Marcas` y `Cervezas`, y guía de **"Tu próxima conquista"** (con el logro `#1 Primer Sorbo` por defecto cuando aún no tienes logros).
- 📴 **Modo Offline y Cola de Sincronización:**
  Persistencia local en `AsyncStorage` + Service Worker (`beerdex-pwa-v25`) para consultar tu colección sin cobertura y cola de escaneos offline (`offlineQueue.ts`) con idempotencia (`clientRequestId`) y resincronización automática al recuperar conexión.
- 🍻 **Tabernas Multijugador e Hitos:**
  Hermandades de hasta **10 jugadores** (máx. 5 por usuario) con 5 minijuegos mensuales aleatorios (*Bingo 3×3*, *Escalera del Grado*, *Ruta Internacional*, *Tridente de la Peña* y *Cata Temática*), escaneo directo **«Escanear para la Taberna»** (`POST /api/tabernas/:id/scan`), niveles hasta el 20, ranking Global/Mensual, invitaciones por **código QR** (amistad y Tabernas privadas), **Hitos y Brindis**, y **Muro de Taberna**.
- 🎴 **Cartas 3D estilo Códice Medieval:**
  Fichas coleccionables interactivas con filigrana botánica de lúpulo y cebada, reverso con la *Crónica Cervecera*, estilo, graduación, valoración personal, notas de cata y media global de la comunidad, zoom en tu foto personal e historia completa deslizable en cada marca.
- 🏆 **200 Logros y Personalización:**
  **200 logros** distribuidos en **10 categorías** (`174` individuales, `25` de *Tabernas y Hermandad* y `#200 Dios de la BeerDex`), con **64 títulos**, **45 iconos 3D** y **65 cosméticos** (**20 marcos**, **19 estilos de carta 3D**, **16 reliquias ilustradas** y **10 temas de color**).
- 🪙 **Economía de Chapas, La Bodega y Tesorería:**
  Gana chapas con cada registro, al completar el 100 % de una marca o en misiones de Taberna; compra cosméticos y reliquias en *La Bodega*, mejora las **16 reliquias** del Nv. 1 al Nv. 5 en *Tesorería* y activa tu Vitrina `3/3` con sinergias de multiplicadores y descuentos.
- 🔐 **Seguridad Endurecida (Auth Dual, Legal +18 y Moderación Admin):**
  - **Autenticación dual Web / Nativo:** en Web/PWA usa cookie `HttpOnly` `beerdex_refresh` (`SameSite=Lax; Path=/api/auth`, cabecera `X-Auth-Transport: cookie`) con `accessToken` exclusivamente en memoria y proxy same-origin `/api/*` en Vercel; en móvil nativo usa `SecureStore`.
  - **Endurecimiento backend (Olas 1–4):** JWT `HS256` estricto con validación *fail-closed* de secretos en producción, rotación atómica de `refresh_tokens` bajo concurrencia, códigos de recuperación atómicos con revocación previa, CORS estricto, protección contra SSRF y secuestro de endpoint en Web Push, control IDOR en Tabernas privadas y estadísticas de amigos, escape de comodines `ILIKE`, aprobación concurrente segura en `/admin/suggestions`, CSP con hash SHA-256 (`app/vercel.json`) e IP endurecida en Vercel (`x-vercel-forwarded-for` / `x-real-ip`).
  - **Gate Legal (+18):** verificación obligatoria de mayoría de edad y aceptación versionada de políticas legales (`/legal` y `GET /api/legal/policies`).
- ✉️ **Verificación de Correo en 2 Pasos (Gmail 4 Cifras con Plantilla HTML):**
  Registro obligatorio con código de 4 cifras y correos HTML corporativos enviados desde `beerdexoficial@gmail.com` (`nodemailer` SMTP SSL, caducidad 10 min, máx. 5 intentos, *fail-closed* en producción si no hay proveedor); periodo de gracia de **1 mes** para cuentas anteriores verificable desde `Perfil -> Verificar mi correo`.

---

## 🏆 Distribución de los 200 Logros

| Categoría | Rango de IDs | Logros | Enfoque |
| --- | --- | ---: | --- |
| Colección de Cervezas | `#1 – #24` | 24 | Hitos totales (1 a 675), semana natural y mes natural |
| Marcas y Descubrimiento | `#25 – #46` | 22 | Marcas completadas al 100 %, exploradas, artesanas y trapenses |
| Formatos | `#47 – #66` | 20 | Latas, botellines, litronas y equilibrio entre formatos |
| Estilos y Graduación | `#67 – #94` | 28 | 0,0%, Lager, Tostada, Negra, IPA, Trigo, ≥7°, ≥8°, ≥10° y ≤3,5° |
| Geografía y Rutas | `#95 – #118` | 24 | 20 países y rutas regionales (Europa, América y Asia) |
| La Bodega y Reliquias | `#119 – #138` | 20 | Compras en tienda, colección/forja Nv. 5 de reliquias y Gala 3/3 |
| Social y Amigos | `#139 – #152` | 14 | Amigos, visitas a perfiles/vitrinas, liderazgo y rivalidad |
| Perfil y Constancia | `#153 – #174` | 22 | Valoraciones (1★–5★), flips 3D, rachas (3–60 días), packs y sugerencias |
| Tabernas y Hermandad | `#175 – #199` | 25 | Aportes, los 5 minijuegos mensuales, niveles 5/10/20 y Top 3 mensual |
| Logro Definitivo | `#200` | 1 | *Dios de la BeerDex* (completar los **174 logros individuales**) |

---

## 🛠️ Stack Tecnológico

- **Frontend (PWA / Móvil):** React Native (`0.88`) + React `19` + Expo (SDK 58) + Expo Router + TypeScript + Service Worker (`sw.js` `beerdex-pwa-v25`)
- **Hosting & Serverless:** Vercel (`beerdex-app-sigma.vercel.app` con rewrite `/api/*` -> `beerdex-api.vercel.app`)
- **Backend API:** Express + TypeScript + Drizzle ORM + Zod 4 + Web Crypto `PBKDF2-SHA256` + JWT `HS256`
- **Base de Datos:** Neon PostgreSQL (`@neondatabase/serverless`, migraciones Drizzle + SQL `0008` a `0012_social_feed_interactions.sql`) y PGlite embebido en local/tests
- **Almacenamiento de Fotos:** Backblaze B2 privado (AWS SigV4 + proxy `/api/media/b2/*` con caché CDN inmutable), con soporte alternativo para Vercel Blob, Cloudinary y Cloudflare R2
- **IA Antitrampas:** Google AI Studio (`GEMINI_API_KEY`, `gemini-2.5-flash`) + cascada Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`)
- **Correo SMTP:** Gmail SMTP SSL (`nodemailer` desde `beerdexoficial@gmail.com`) con plantillas HTML corporativas y fallback opcional `Resend`
- **Notificaciones Push:** Web Push (`web-push` + claves `VAPID`)

---

## 📁 Estructura del Proyecto

- `/app` — Frontend multiplataforma Expo + Expo Router (exportación estática PWA en `app/dist/`, `vercel.json` con CSP/rewrites y `public/sw.js`).
- `/backend` — API REST en Express + Drizzle ORM + Vitest (**85 tests de integración y seguridad en 13 suites** con PGlite: `api`, `tabernas`, `fase4`, `anticheat`, `emailVerification`, `migrateBlobToB2`, `push-register`, `legal`, `friends-feed` y `securityWave1`–`securityWave4`).
- `/worker` — Entrypoint alternativo para ejecución serverless en Workers (`worker/index.ts`).
- `/openspec` — Especificaciones y cambios SDD archivados (`social-feed-interactions-and-friend-stats`, `clean-web-menu-layout`).
- `/docs` — Documentación funcional y planes técnicos (`documento_funcional_beerdex_antigravity_neon.md`, `FASE2_DOCUMENTO_FUNCIONAL.md`, `FUNCIONAL_MEJORAS_FASE3.md`, `FUNCIONAL_MEJORAS_FASE4.md`, `FUNCIONAL_TABERNAS.md`, `PLAN_MIGRACION_BLOB_A_B2.md`, `GUIA_PROMPTS_NANO_BANANA_3.md`).
- `/.github/workflows/ci.yml` — Pipeline de CI en GitHub Actions para typecheck, build, seed, tests de backend y exportación PWA.

---

## 🚀 Arranque Rápido en Local

### 1. Backend (con PGlite embebido, 0 €)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

* Si `DATABASE_URL` está vacío, arranca automáticamente con **PGlite** (`backend/.pglite`), aplica las migraciones de `backend/drizzle/` y carga el catálogo semilla (**100 marcas, 675 cervezas, 200 logros, 64 títulos, 45 iconos y 65 cosméticos**).
* Tests de integración y seguridad: `npm test` (**13 suites · 85/85 en verde**).

### 2. Frontend (Web / Expo)

```bash
cd app
cp .env.example .env
npm install
npm run web
```

---

## 📦 Despliegue

### Base de datos (Neon PostgreSQL)

```bash
set -a && source .dev.vars && set +a
npm --prefix backend run db:apply-sql
npm --prefix backend run seed
```

*(También disponible desde la raíz con `npm run db:migrate:neon` para aplicar `0008_fase4_expansions.sql` hasta `0012_social_feed_interactions.sql` sobre Neon HTTPS.)*

### Vercel (`beerdex-api` + `beerdex-app`)

```bash
cd backend && vercel deploy --prod --yes
cd ../app && vercel deploy --prod --yes
```

*(O desde la raíz con `npm run deploy:vercel`.)*

### Variables de entorno principales en producción

- **Base de datos y Auth:** `DATABASE_URL` *(Neon PostgreSQL)*, `JWT_SECRET`, `JWT_REFRESH_SECRET` *(mín. 32 caracteres en producción)*, `FRONTEND_URL` *(orígenes CORS permitidos)*
- **Almacenamiento Backblaze B2 (principal):** `B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_PUBLIC_URL_BASE` *(opcionales legacy/alternativos: `BLOB_READ_WRITE_TOKEN`, `CLOUDINARY_*` o binding R2)*
- **IA Antitrampas:** `ANTI_CHEAT_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTI_CHEAT_STRICT`, `ANTI_CHEAT_ADAPTIVE`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `WORKERS_AI_VISION_MODEL`
- **Notificaciones Web Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- **Correo SMTP:** `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `GMAIL_FROM_NAME` *(opcional fallback: `RESEND_API_KEY`, `EMAIL_FROM`)*

---

## 📄 Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](./LICENSE) para más información.
