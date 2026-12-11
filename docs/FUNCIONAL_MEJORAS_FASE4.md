# Documento funcional: Consolidación en Vercel y Expansión de Producto (Fase 4)

> **Propósito:** Definir de forma integral la siguiente hoja de ruta técnica y funcional de **BeerDex** (sobre la base actual de **100 marcas**, **675 cervezas**, **20 países**, **200 logros**, **La Bodega**, **Tesorería** y **Tabernas**), ejecutada estrictamente en cuatro bloques consecutivos:
> 1. **Bloque 0 (Prioritario):** Migración y consolidación total del backend y la PWA en **Vercel** (**Neon PostgreSQL + Vercel Blob + Gemini Flash**).
> 2. **Bloque 1:** Experiencia de colección y descubrimiento (*Atlas Cervecero*, *Próxima Conquista*, *Filtros Avanzados*, *Notas de Cata* y *Resumen del Coleccionista*).
> 3. **Bloque 2:** Vida social y retención (*Feed de Actividad + Brindis*, *Invitaciones por Enlace/QR*, *Muro de Taberna* y *Web Push PWA*).
> 4. **Bloque 3:** Escalabilidad operativa (*Cola de escaneo/registro offline real* y *Panel de moderación para sugerencias de códigos de barras*). *(Se excluye explícitamente la lista de deseos / pendientes).*

---

## 1. Resumen Ejecutivo

Con el catálogo ampliado a **100 marcas / 675 cervezas** y el sistema de progresión llevado a **200 logros** (`64 títulos`, `45 iconos`, `65 cosméticos`), el foco de la **Fase 4** pasa de ampliar volumen de datos a **consolidar infraestructura en un único entorno**, **enriquecer la exploración diaria de la colección** y **dar vida continua al componente social y colaborativo**.

| Orden | Bloque | Objetivo principal | Entregable clave |
| :---: | --- | --- | --- |
| **0** | **Consolidación en Vercel** | Unificar producción en `beerdex-api` + `beerdex-app` con Neon, Vercel Blob y Gemini Flash activo. | `antiCheat` activo en Vercel (`gemini`), sin divergencia respecto a Workers. |
| **1** | **Colección y Descubrimiento** | Convertir la BeerDex de álbum estático en herramienta explorable y personalizada. | Atlas 20 países, filtros combinables, notas de cata, próxima conquista y estadísticas. |
| **2** | **Social y Retención** | Generar interacción diaria entre amigos y hermandades sin fricción. | Feed con brindis (`🍻`), QR/enlaces directos, muro de Taberna y Web Push PWA. |
| **3** | **Offline Real y Moderación** | Permitir registrar sin cobertura y escalar el catálogo con aportaciones de usuarios. | Cola local sincronizable + panel admin para aprobar/rechazar sugerencias EAN. |

---

## 2. Bloque 0 — Migración y Consolidación Total en Vercel (Blob + Gemini)

> **Estado detectado previo:** Mientras `beerdex.pauagurei.workers.dev` reportaba `antiCheat: "workers-ai"`, el backend en Vercel (`https://beerdex-api.vercel.app/api/health`) reportaba `{"ok":true,"service":"beerdex-api","driver":"neon","storage":"blob","antiCheat":"disabled"}`. Además, mantener dos pipelines de despliegue activos (Vercel + Cloudflare Workers) duplica configuración, variables y caché de Service Worker.

### 2.1. Arquitectura objetivo única en producción

| Capa | Servicio único en producción | Dominio / Rol |
| --- | --- | --- |
| **Frontend PWA** | Vercel (`beerdex-app`, Expo Router Web `app/dist/`) | `https://beerdex-app-sigma.vercel.app` (`EXPO_PUBLIC_API_URL=https://beerdex-api.vercel.app/api`). |
| **Backend API** | Vercel Functions con Fluid Compute (`beerdex-api`) | `https://beerdex-api.vercel.app/api/*` (Express + Drizzle ORM). |
| **Base de datos** | Neon PostgreSQL (`aws:eu-central-1`) | Conexión pooling SSL con `DATABASE_URL` y driver `neon`. |
| **Almacenamiento de fotos** | Vercel Blob | `BLOB_READ_WRITE_TOKEN` (subida y borrado de fotos de usuario). |
| **IA Antitrampas** | Google AI Studio (`gemini-2.5-flash`) | `GEMINI_API_KEY` como motor principal; `ANTI_CHEAT_STRICT=true`. |

### 2.2. Variables de entorno obligatorias en Vercel (`beerdex-api`)

1. `NODE_ENV=production`
2. `DATABASE_URL` → Cadena de conexión de Neon PostgreSQL.
3. `JWT_SECRET` y `JWT_REFRESH_SECRET` → Secretos de firma de tokens.
4. `BLOB_READ_WRITE_TOKEN` → Token de Vercel Blob (`storage: "blob"`).
5. `GEMINI_API_KEY` → Clave de Google AI Studio para activar `gemini-2.5-flash` en `antiCheatService.ts`.
6. `GEMINI_MODEL=gemini-2.5-flash`
7. `ANTI_CHEAT_STRICT=true` y `ANTI_CHEAT_ADAPTIVE=true`
8. `FRONTEND_URL=https://beerdex-app-sigma.vercel.app` *(o lista separada por comas si hay dominio custom)* para CORS estricto.
9. `RESEND_API_KEY` y `EMAIL_FROM` para recuperación de contraseña.
10. *(Opcional en fases posteriores)* `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` para Web Push.

### 2.3. Tareas técnicas de consolidación
- **Limpieza de runtime y configuración:**
  - Configurar todas las variables anteriores en `vercel env` para `beerdex-api` (`Production` y `Preview`).
  - Verificar que `backend/src/services/storageService.ts` opera únicamente contra **Vercel Blob** en producción (y fallback local en desarrollo/tests) sin depender de bindings R2 en producción.
  - Verificar que `backend/src/services/antiCheatService.ts` prioriza **Gemini Flash** directamente mediante `GEMINI_API_KEY` y que `/api/health` devuelve `"storage":"blob"` y `"antiCheat":"gemini"`.
  - Marcar `/worker`, `cloudflare.config.ts` y `vite.config.ts` como archivo legado/deprecado o retirarlos del flujo de despliegue oficial (`README.md` y `.github/workflows/ci.yml`), dejando **Vercel** como único objetivo de despliegue continuo.
- **Criterio de aceptación del Bloque 0:**
  - `GET https://beerdex-api.vercel.app/api/health` responde HTTP `200` con `"driver":"neon"`, `"storage":"blob"` y `"antiCheat":"gemini"`.
  - Subir una foto real en `POST /api/beers/register` almacena en Vercel Blob, valida con Gemini Flash y al borrar usuario (`DELETE /api/me`) elimina los blobs asociados.

---

## 3. Bloque 1 — Colección, Descubrimiento y Personalización de Datos

### 3.1. Atlas Cervecero (Mapa de 20 Países)
Los **20 países** del catálogo actual ya alimentan 24 logros de *Geografía y Rutas* (`#95–#118`), pero hoy no tienen una vista visual propia.

- **Experiencia de usuario:**
  - Nueva pantalla `/atlas` accesible desde la cabecera de **BeerDex** (botón *«Atlas»*) y tarjeta resumen opcional.
  - Muestra un mapa/cuadrícula geográfica agrupada por regiones (**Europa Occidental**, **Europa Central y Británica**, **América** y **Asia-Pacífico**) con los 20 países oficiales: bandera, nombre, `desbloqueadas / totales`, barra de porcentaje y badge dorado si el país está al 100 %.
  - Al pulsar cualquier país, abre un panel o redirige a BeerDex prefiltrada por ese país mostrando primero las cervezas que faltan por probar.
- **Backend (`GET /api/beerdex/atlas` o cálculo extendido en `GET /api/beerdex`):**
  - Devuelve `countries: Array<{ country: string; region: string; registeredCount: number; totalCount: number; completed: boolean; brandsCount: number }>`.

### 3.2. Tarjeta inteligente «Próxima Conquista»
- **Propósito:** Dar una recomendación accionable inmediata al abrir la app para guiar la siguiente compra o escaneo.
- **Reglas de prioridad (evaluadas en backend en `GET /api/me/highlights` o dentro de `GET /api/me`):**
  1. **Marca casi completada:** Marca con `registeredCount >= 1` y menor número de cervezas restantes (`remaining <= 3`), ordenando por mayor `completedBrandBonus` / menor `remaining`.
  2. **Logro a un paso:** Logro individual (`#1–#174`) con mayor porcentaje de progreso (`currentProgress / targetValue >= 0.75` y no desbloqueado), indicando qué falta (ej. *"1 cerveza de Trigo más para Cosecha de Trigo"*).
  3. **País o estilo pendiente en Taberna:** Si pertenece a una Taberna con misión activa (`ruta`, `escalera`, `cata`, `bingo`), sugerir una cerveza válida pendiente.
- **UI:** Tarjeta compacta integrada en `app/src/app/menu.tsx` (debajo de la barra de progreso global) y acceso directo a ver qué cervezas concretas la completan.

### 3.3. Filtros avanzados en BeerDex
Ampliar `app/src/app/(tabs)/beerdex.tsx` con una barra de filtros combinables sobre el catálogo local en memoria (sin latencia de red adicional y compatible con **Modo Lectura Offline**):
- **Estado:** `Todas` | `Desbloqueadas` | `Pendientes`
- **Formato:** `Todos` | `Botellín` | `Lata` | `Litrona`
- **Estilo:** `Todos` | `Lager` | `Tostada` | `Negra` | `IPA` | `Trigo` | `0,0%`
- **País:** Selector de los 20 países (con contador de cervezas)
- **Graduación (ABV):** `Cualquiera` | `Sin alcohol (0°)` | `Suave (≤3,5°)` | `Estándar (3,6°–6,9°)` | `Fuerte (≥7°)` | `Extrema (≥10°)`
- **Valoración personal:** `Todas` | `5★` | `4★+` | `1★–2★`
- **Ordenación:** `Por marca (defecto)` | `Más cercanas al 100 %` | `Mayor ABV` | `Mejor valoradas`
- **Persistencia visual:** Chip resumen con filtros activos y botón *«Limpiar filtros»* cuando hay al menos uno aplicado.

### 3.4. Notas de cata personales en Cartas 3D
- **Base de datos (`backend/src/db/schema.ts`):**
  - Nueva columna en `user_beers`: `tasting_notes: text('tasting_notes')` (nullable, límite **280 caracteres** validado con Zod).
- **Endpoints (`backend/src/routes/beerdex.ts`):**
  - `POST /api/beers/register`: acepta campo opcional `tastingNotes?: string` (`.trim().max(280)`).
  - `PATCH /api/beerdex/:beerId/note`: permite crear, editar o borrar la nota de cata (y opcionalmente ajustar valoración) sobre una cerveza ya registrada por el usuario.
- **UI:**
  - En `scan.tsx` (paso de confirmación antes de guardar): campo de texto opcional *«Nota de cata (opcional, máx. 280)»* con chips sugeridos rápidos (*"Muy fresca"*, *"Amargor marcado"*, *"Dulce / tostada"*, *"Ideal de bar"*).
  - En el reverso de la Carta 3D (`BeerCard`): bloque *"Tu nota de cata"* con botón discreto de lápiz para editarla en cualquier momento.

### 3.5. Resumen y Estadísticas del Coleccionista
- **Pantalla / Sección en Perfil (`profile.tsx` o `/stats`):**
  - **KPIs principales:** Total registradas (`X/675`), nota media personal, graduación media probada (`ABV %`), racha máxima histórica y racha actual.
  - **Top personal:** Estilo más bebido, país más frecuente, marca favorita (por número o nota media) y formato dominante (`botellín` / `lata` / `litrona`).
  - **Actividad temporal:** Gráfico de barras simple con registros de los últimos **6 meses**.
  - **Fuente de datos:** Calculado directamente sobre `user_beers` en `GET /api/me/stats` (y degradado gracefully desde caché local en modo offline).

---

## 4. Bloque 2 — Vida Social y Retención

### 4.1. Feed de Actividad (Amigos y Tabernas) + Brindis (`🍻`)
- **Modelo de datos:**
  - Tabla `activity_events`:
    - `id` (`serial` PK), `user_id` (actor, FK `users.id`), `taberna_id` (nullable, FK `tabernas.id`), `event_type` (`'beer_five_star' | 'brand_completed' | 'achievement_unlocked' | 'taberna_milestone' | 'taberna_level_up'`), `payload_json` (`jsonb` con nombres, IDs e iconos para render rápido sin joins pesados), `created_at`.
    - Índice por `(user_id, created_at DESC)` y `(taberna_id, created_at DESC)`.
  - Tabla `activity_cheers`:
    - `event_id` (FK `activity_events.id` ON DELETE CASCADE), `user_id` (FK `users.id` ON DELETE CASCADE), `reaction` (`'beer' | 'fire' | 'crown'`, por defecto `'beer'`), `created_at`.
    - PK compuesta `(event_id, user_id)` para garantizar 1 brindis por usuario/evento.
- **Reglas de generación (evitar spam):**
  - Se emite evento únicamente en hitos relevantes: cerveza valorada con `5★`, marca completada al `100 %`, logros con recompensa cosmética/título/icono o categoría `Logro Definitivo`, línea/victoria de minijuego en Taberna y subida de nivel de Taberna.
- **API:**
  - `GET /api/feed?scope=all|friends|tabernas&limit=30&cursor=...` — Devuelve eventos de amigos aceptados + Tabernas del usuario + propios recientes, junto con `cheersCount` y `cheeredByMe`.
  - `POST /api/feed/:eventId/cheer` — Alterna el brindis (toggle) del usuario autenticado verificando que es amigo del actor o miembro de la Taberna.
- **UI:**
  - Nueva pestaña o segmento superior en `app/src/app/(tabs)/friends.tsx` (*«Ranking» | «Actividad» | «Solicitudes»*) y widget compacto en el detalle de cada Taberna.

### 4.2. Invitaciones directas por Enlace y Código QR
- **Modelo de datos:**
  - `users.friend_invite_code`: `text` único corto de 8 caracteres (generado al registrar usuario y backfill para cuentas existentes; regenerable desde Perfil).
  - `tabernas.invite_code`: `text` único corto de 8 caracteres (autogenerado para Tabernas públicas y privadas; regenerable por el líder).
- **Rutas y Deep Links:**
  - **Backend:**
    - `GET /api/invites/friend/:code` + `POST /api/invites/friend/:code/accept` → envía solicitud automática o acepta amistad instantánea si está habilitado el enlace directo.
    - `GET /api/invites/taberna/:code` + `POST /api/invites/taberna/:code/join` → permite visualizar la ficha de la Taberna y unirse **incluso si su visibilidad es `private`** (siempre respetando cupo máximo de 10 miembros, límite de 5 Tabernas por usuario y `minBeers`).
  - **Frontend (Expo Router):**
    - Rutas `/invite/friend/[code]` y `/invite/taberna/[code]`.
    - Generación local de QR SVG (sin llamadas externas) y botón *«Copiar / Compartir enlace»* usando `Share` / Web Share API en Perfil, Amigos y Detalle de Taberna.

### 4.3. Muro / Mensajes rápidos de Taberna
- **Modelo de datos (`taberna_messages`):**
  - `id` (`serial` PK), `taberna_id` (FK `tabernas.id` ON DELETE CASCADE), `user_id` (FK `users.id` ON DELETE CASCADE), `message` (`text`, `1..240` chars), `pinned` (`boolean DEFAULT false`), `created_at`.
  - Retención automática: mostrar últimos **50 mensajes** por Taberna (limpieza periódica de mensajes antiguos > 90 días si supera 200 por Taberna).
- **API:**
  - `GET /api/tabernas/:id/messages` (solo miembros).
  - `POST /api/tabernas/:id/messages` (solo miembros, rate limit p. ej. máx. 10 mensajes / 5 minutos por usuario).
  - `DELETE /api/tabernas/:id/messages/:messageId` (autor del mensaje o líder de la Taberna).
  - `PATCH /api/tabernas/:id/messages/:messageId/pin` (solo líder; fija un aviso arriba del todo, ej. objetivo semanal).
- **UI:** Sección colapsable o pestaña *«Muro»* dentro de `app/src/app/tabernas/[id].tsx`, con el mensaje fijado destacado en cabecera y botones rápidos predefinidos para coordinar misiones.

### 4.4. Notificaciones Push en PWA (Web Push API)
- **Infraestructura:**
  - Claves VAPID generadas y almacenadas en Vercel (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).
  - Librería `web-push` en `backend/` (compatible con Node.js runtime en Vercel Functions).
- **Modelo de datos (`push_subscriptions`):**
  - `id` (`serial` PK), `user_id` (FK `users.id` ON DELETE CASCADE), `endpoint` (`text UNIQUE`), `p256dh` (`text`), `auth` (`text`), `user_agent` (`text`), `created_at`.
  - Preferencias en `users`: `push_enabled` (`boolean DEFAULT true`).
- **Eventos que disparan Push:**
  1. Nueva solicitud de amistad recibida o solicitud aceptada.
  2. Taberna completa un hito importante (línea de Bingo / 100 % minijuego / subida de nivel) o el líder fija un mensaje en el muro.
  3. Inicio de nuevo mes con nuevo minijuego en tus Tabernas.
- **Frontend & Service Worker (`app/public/sw.js`):**
  - Listener `self.addEventListener('push', ...)` mostrando notificación con icono de BeerDex y texto limpio.
  - Listener `self.addEventListener('notificationclick', ...)` abriendo la ruta concreta (`/friends`, `/tabernas/[id]`, etc.).
  - Botón explícito *«Activar avisos»* en Perfil / Inicio (nunca pedir permiso sin gesto previo del usuario, cumpliendo políticas de Safari iOS PWA y Chrome).

---

## 5. Bloque 3 — Escalabilidad: Cola Offline Real y Moderación de Catálogo

*(Tal como se ha definido, este bloque omite la lista de deseos / pendientes).*

### 5.1. Cola de escaneo y registro offline (Offline-First real)
Actualmente BeerDex cuenta con modo lectura offline mediante `AsyncStorage`. En bares, sótanos o terrazas sin cobertura, el usuario debe poder **capturar y encolar** un registro completo para subirlo al volver a tener red.

- **Almacenamiento local (`app/src/services/offlineQueue.ts`):**
  - Clave en `AsyncStorage`: `beerdex_pending_registrations_v1`.
  - Estructura de cada ítem en cola:
    ```ts
    interface PendingOfflineScan {
      localId: string;          // UUID cliente (clave de idempotencia)
      target: 'personal' | 'taberna';
      tabernaId?: string;
      code: string;             // Código EAN escaneado
      beerId?: number;          // Si el catálogo en caché lo resolvió localmente
      beerName?: string;
      rating?: number;          // 1..5 (solo si target === 'personal')
      tastingNotes?: string;
      scannedViaPack: boolean;
      photoBase64?: string;     // Foto comprimida (600px / 0.7)
      frameBase64?: string;     // Fotograma antitrampas comprimido (448px / 0.55)
      capturedAt: string;       // ISO timestamp real del momento de captura
      status: 'pending' | 'syncing' | 'failed';
      errorMessage?: string;
    }
    ```
- **Resolución local sin red:**
  - El catálogo resumido ya guardado en `AsyncStorage` (incluyendo códigos principales y `extraBarcodes` si se cachean en `beerdex`) permite identificar instantáneamente el nombre de la cerveza offline o guardar el `code` en bruto si aún no está resuelto.
- **Sincronización e idempotencia (`backend` + `app`):**
  - El cliente envía header o campo `clientRequestId: localId` y `capturedAt` (opcional, validado dentro de una ventana razonable, p. ej. máx. 7 días en el pasado y nunca en el futuro, para respetar rachas reales sin permitir trampas de fecha).
  - Disparadores automáticos de sincronización en `app`: evento `window.online`, al volver la app a primer plano y al pulsar *«Sincronizar ahora (X)»* en el banner offline del Inicio/Menú.
  - **Tratamiento antitrampas en cola:** Si `frameBase64` viene adjunto, `POST /api/beers/register` o `POST /api/tabernas/:id/scan` evalúa con Gemini Flash exactamente igual que en directo; si falla por pantalla/papel (`422`) o la cerveza ya estaba registrada (`409`), la cola marca ese ítem con el motivo claro para que el usuario lo revise o descarte sin bloquear el resto de la cola.

### 5.2. Panel de Administración para Sugerencias de Códigos de Barras
Actualmente `beer_suggestions` almacena sugerencias con `status` (`'pending' | 'approved' | 'rejected'`), pero su aprobación requiere edición manual.

- **Control de acceso (`backend/src/db/schema.ts` + middleware):**
  - Añadir columna `role: text('role').default('user').notNull()` (`'user' | 'admin'`) o `is_admin: boolean('is_admin').default(false).notNull()` en `users` (asignado por migración/script únicamente a la cuenta administradora).
  - Middleware `requireAdmin` que exige JWT válido y `user.isAdmin === true` (HTTP `403` en caso contrario).
- **Endpoints de moderación (`backend/src/routes/admin.ts`):**
  - `GET /api/admin/suggestions?status=pending|approved|rejected` — Lista sugerencias ordenadas por fecha, incluyendo datos del usuario colaborador e indicando si el código sugerido coincide ya con algún código o marca similar.
  - `POST /api/admin/suggestions/:id/approve`:
    - **Modo A (`attach_to_beer`):** Añade el `barcode` sugerido como `extraBarcode` en `beers` (validando EAN-8/EAN-13/UPC y ausencia de colisiones) para una cerveza ya existente del catálogo.
    - **Modo B (`create_beer`):** Permite crear la cerveza (y si procede la marca) directamente en `brands` / `beers` validando estilo, formato, ABV, país e `shortHistory` (120–150 caracteres).
    - Marca la sugerencia como `approved`, invalida `catalogCache` (`invalidateCatalogCache()`), otorga un bonus opcional de **+50 Chapas** al usuario colaborador y dispara notificación Push si está suscrito.
  - `POST /api/admin/suggestions/:id/reject`:
    - Marca la sugerencia como `rejected` con `adminNotes` opcional.
- **UI (`app/src/app/admin/suggestions.tsx`):**
  - Enlace visible en `menu.tsx` o `profile.tsx` **solo** cuando `meProfile.user.isAdmin === true`.
  - Lista de tarjetas con código de barras, marca/nombre propuestos, notas del usuario y formulario rápido para elegir **«Vincular a cerveza existente»**, **«Crear nueva cerveza»** o **«Rechazar»**.

---

## 6. Resumen de Cambios en Base de Datos (Migraciones Drizzle)

1. `users`: añadir `tasting_notes` no aplica aquí (va en `user_beers`), pero sí:
   - `friend_invite_code` (`text UNIQUE`)
   - `push_enabled` (`boolean DEFAULT true NOT NULL`)
   - `is_admin` (`boolean DEFAULT false NOT NULL`)
2. `user_beers`:
   - `tasting_notes` (`text`)
   - `client_request_id` (`text`) con índice único parcial `(user_id, client_request_id)` para idempotencia de cola offline.
3. `tabernas`:
   - `invite_code` (`text UNIQUE`)
4. `beer_suggestions`:
   - `admin_notes` (`text`), `reviewed_by` (`uuid`), `reviewed_at` (`timestamp`), `resolved_beer_id` (`integer`).
5. Nuevas tablas:
   - `activity_events` + `activity_cheers`
   - `taberna_messages`
   - `push_subscriptions`

---

## 7. Plan de Ejecución Recomendado y Verificación

| Fase | Alcance | Pruebas de verificación obligatorias |
| --- | --- | --- |
| **Sprint 1 (Bloque 0)** | Configurar `GEMINI_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `ANTI_CHEAT_STRICT` y `FRONTEND_URL` en Vercel; unificar `EXPO_PUBLIC_API_URL`; limpiar flujo legacy. | `curl /api/health` en `beerdex-api.vercel.app` con `"antiCheat":"gemini"` y `"storage":"blob"`; registro real con foto en producción. |
| **Sprint 2 (Bloque 1)** | Notas de cata (`schema` + API + Carta 3D), Filtros avanzados en BeerDex, Atlas 20 países, Próxima conquista y Estadísticas. | Tests Vitest para `PATCH /api/beerdex/:beerId/note`, cálculo de Atlas y Próxima conquista; `tsc --noEmit` en app y backend. |
| **Sprint 3 (Bloque 2)** | Invitaciones por enlace/QR, Muro de Taberna, Feed + Brindis (`🍻`) y Web Push PWA (`sw.js` v20+). | Tests Vitest de permisos en QR privado, rate limit en muro, toggle de brindis, suscripciones push y validación de deep-links. |
| **Sprint 4 (Bloque 3)** | Cola offline sincronizable con idempotencia + panel admin `/admin/suggestions` (`approve`/`reject` con invalidación de caché). | Tests Vitest de idempotencia `clientRequestId`, aprobación en ambos modos (`attach_to_beer` / `create_beer`), rechazo y protección `403` no-admin. |
