# 🍺 BeerDex

> **La "Pokédex" de la cerveza en la vida real.** Escanea códigos de barras en tiempo real, colecciona cartas 3D estilo códice medieval, explora tu Atlas Mundial, únete a **Tabernas** multijugador, desbloquea **200 logros**, gana chapas y compite con tus amigos.

🌐 **App en vivo (Vercel PWA):** https://beerdex-app-sigma.vercel.app  
⚡ **API en producción (Vercel):** https://beerdex-api.vercel.app  
☁️ **Alternativa unificada (Cloudflare Workers):** https://beerdex.pauagurei.workers.dev

---

## ✨ Características Principales

- ⚡ **Escáner en tiempo real a 30 FPS + IA Antitrampas Fail-Closed:**
  Detección instantánea de códigos EAN-8 / EAN-13 / UPC / GTIN-14 desde la cámara del móvil (`BarcodeDetector` / ZXing) con feedback háptico y captura automática del fotograma. Verificación visual estricta (**fail-closed**: `ANTI_CHEAT_STRICT=true`, `ANTI_CHEAT_ADAPTIVE=false`) mediante cascada gratuita (**Google AI Studio Gemini** -> **Cloudflare Workers AI `@cf/google/gemma-4-26b-a4b-it`**) que exige un envase físico real (`botella`, `lata`, `litrona`, `caja`, `pack`) y bloquea `pantalla`, `papel_plano` y `otro`; validación por *magic bytes* y tamaño mínimo (`1024` B en producción); **tokens de un solo uso** persistidos en Neon (`scan_verification_tokens`); deduplicación SHA-256 de fotogramas y fotos (`user_beers.photo_sha256`); revalidación IA de la foto del paso 2 si difiere del frame escaneado; bloqueo de **1 hora** tras 5 intentos falsos seguidos y **rate limiting persistente en PostgreSQL** (`rate_limit_events`).
- 📚 **Catálogo Oficial y Códigos de Barras Verificados:**
  **100 marcas**, **675 cervezas** de **20 países** en **6 estilos** (`Lager`, `Tostada`, `Negra`, `IPA`, `Trigo`, `0,0%`), formatos `botellín`, `lata` y `litrona`, y **1.812 códigos verificados** (`675` principales + `1.137` extras), con resolución auxiliar en **Open Food Facts + Open Products Facts** (`?product_type=all`), sub-prefijos GS1 específicos y selector multimarca con chips por marca y confirmación obligatoria cuando un fabricante comparte prefijo.
- 🗺️ **Atlas Mundial, Notas de Cata y Filtros Avanzados:**
  Pantalla `/atlas` con progreso por países y regiones geográficas, notas de cata editables por cerveza, estadísticas detalladas en perfil, buscador y filtros en `BeerDex` con conmutación automática entre vista `Marcas` y `Cervezas`, chips removibles, `Abrir todas / Cerrar todas` y toggle de visibilidad en contraseñas (`PasswordInput`).
- 📴 **Modo Offline y Cola de Sincronización:**
  Persistencia local en `AsyncStorage` para consultar tu colección sin cobertura y cola de escaneos offline (`offlineQueue.ts`) con idempotencia (`clientRequestId`) y renovación automática del token de verificación al recuperar conexión.
- 🍻 **Tabernas Multijugador y Sistema Social:**
  Hermandades de hasta **10 jugadores** (máx. 5 por usuario) con 5 minijuegos mensuales aleatorios (*Bingo 3×3*, *Escalera del Grado*, *Ruta Internacional*, *Tridente de la Peña* y *Cata Temática*), botón directo **«Escanear para la Taberna»** (también protegido por antitrampas en `POST /api/tabernas/:id/scan`), niveles hasta el 20, ranking Global/Mensual, invitaciones por **código QR** (amistad y Tabernas privadas), **Feed de actividad con Brindis**, **Muro de Taberna** y notificaciones **Web Push** (`VAPID`).
- 🎴 **Cartas 3D estilo Códice Medieval:**
  Fichas coleccionables interactivas con filigrana botánica de lúpulo y cebada, reverso con la *Crónica Cervecera*, estilo, graduación, valoración personal, notas de cata y media global de la comunidad (en cervezas desbloqueadas), zoom en tu foto personal e historia completa deslizable en cada marca.
- 🏆 **200 Logros y Personalización:**
  **200 logros** distribuidos en **10 categorías** (`174` individuales, `25` de *Tabernas y Hermandad* y `#200 Dios de la BeerDex`), con **64 títulos**, **45 iconos 3D** y **65 cosméticos** (**20 marcos**, **19 estilos de carta 3D**, **16 reliquias** y **10 temas de color**).
- 🪙 **Economía de Chapas, La Bodega y Tesorería:**
  Gana chapas con cada registro, al completar el 100 % de una marca o en misiones de Taberna; compra cosméticos y reliquias en *La Bodega*, mejora las **16 reliquias** del Nv. 1 al Nv. 5 en *Tesorería*, activa tu Vitrina `3/3` con sinergias de multiplicadores y descuentos, y desbloquea logros dedicados al comprar, equipar y forjar.
- 🛡️ **Moderación Admin y Seguridad Web:**
  Panel `/admin/suggestions` exclusivo para cuentas `is_admin` con aprobación directa a `beer_extra_barcodes`; CSP estricta basada en hash SHA-256 (`app/vercel.json`, `register-sw.js`); cabeceras HTTP de seguridad (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`); escape HTML en correos; y extracción endurecida de IP del cliente en Vercel (`x-vercel-forwarded-for` / `x-real-ip`) frente a spoofing de cabeceras.
- ✉️ **Verificación de Correo en 2 Pasos (Gmail 4 Cifras):**
  Registro obligatorio con verificación previa mediante código de 4 cifras enviado desde `beerdexoficial@gmail.com` (`nodemailer` SMTP SSL, caducidad 10 min, máx. 5 intentos); campo `is_verificada` por cuenta; inicio de sesión sin código; periodo de gracia de **1 mes** para cuentas anteriores verificable (y con cambio de correo opcional) desde `Ajustes -> Perfil -> Verificar mi correo`; y bloqueo automático del registro de cervezas una vez vencido el plazo.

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

- **Frontend (PWA):** React Native + Expo (SDK 58) + Expo Router + TypeScript + Service Worker (`sw.js` `beerdex-pwa-v22`)
- **Hosting Principal & Serverless:** Vercel (`beerdex-app-sigma.vercel.app` y `beerdex-api.vercel.app`) y soporte alternativo Cloudflare Workers (`beerdex.pauagurei.workers.dev`)
- **Backend API:** Express + TypeScript + Drizzle ORM + Zod + Web Crypto `PBKDF2-SHA256`
- **Base de Datos:** Neon PostgreSQL (driver HTTP serverless `@neondatabase/serverless`, migraciones Drizzle + SQL `0008`/`0009`/`0010`)
- **Almacenamiento de Fotos:** Vercel Blob (con soporte alternativo Cloudflare R2 / Cloudinary)
- **IA Antitrampas:** Google AI Studio (`GEMINI_API_KEY`) + cascada Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`) en modo estricto fail-closed
- **Correo SMTP:** Gmail SMTP SSL (`nodemailer` desde `beerdexoficial@gmail.com`) para códigos de verificación de 4 cifras y recuperación
- **Notificaciones Push:** Web Push (`web-push` + claves `VAPID`)

---

## 📁 Estructura del Proyecto

- `/app` — Frontend multiplataforma Expo + Expo Router (exportación estática PWA en `app/dist/` + `vercel.json` CSP/headers).
- `/backend` — API REST en Express + Drizzle ORM + Vitest (**50 tests de integración y seguridad** en 5 suites con PGlite: `api.test.ts`, `tabernas.test.ts`, `fase4.test.ts`, `anticheat.test.ts`, `emailVerification.test.ts`).
- `/worker` — Entrypoint alternativo de Cloudflare Workers (`worker/index.ts`) que monta Express vía `cloudflare:node`.
- `/docs` — Documentación funcional de módulos (`FUNCIONAL_TABERNAS.md`, `FUNCIONAL_MEJORAS_FASE3.md`, `FUNCIONAL_MEJORAS_FASE4.md`).
- `/cloudflare.config.ts` y `/vite.config.ts` — Configuración unificada de Cloudflare Workers + Static Assets.
- `/.github/workflows/ci.yml` — Pipeline de CI para validar backend y exportación web PWA.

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
* Tests de integración y seguridad: `npm test` (**50/50 en verde**).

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

*(También disponible desde la raíz con `npm run db:migrate:neon` para aplicar `0008_fase4_expansions.sql`, `0009_anticheat_hardening.sql` y `0010_email_verification.sql` sobre Neon HTTPS.)*

### Vercel (`beerdex-api` + `beerdex-app`)

```bash
cd backend && vercel deploy --prod --yes
cd ../app && vercel deploy --prod --yes
```

*(O desde la raíz con `npm run deploy:vercel`.)*

### Cloudflare Workers (alternativo unificado)

```bash
npm install
npx cf auth login
npm run deploy:cf -- --secrets-file .dev.vars
```

Variables de entorno principales en producción:
- `DATABASE_URL` *(Neon PostgreSQL)*
- `JWT_SECRET` y `JWT_REFRESH_SECRET`
- `BLOB_READ_WRITE_TOKEN` *(Vercel Blob, o binding R2 / Cloudinary)*
- `GEMINI_API_KEY`, `ANTI_CHEAT_STRICT=true`, `ANTI_CHEAT_ADAPTIVE=false` *(validación antitrampas fail-closed)*
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` *(notificaciones Web Push)*
- `GMAIL_USER`, `GMAIL_APP_PASSWORD` *(envío SMTP desde `beerdexoficial@gmail.com` para verificación de correo de 4 cifras y recuperación)*
- `RESEND_API_KEY` *(opcional, fallback para correos si no se configura Gmail SMTP)*
