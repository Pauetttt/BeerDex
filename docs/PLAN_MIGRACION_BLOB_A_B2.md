# Plan Técnico de Migración: Vercel Blob → Backblaze B2 (Opción 1)

**Proyecto:** BeerDex  
**Fecha:** 2026-12-14  
**Estado:** Planificación arquitectónica lista para revisión y ejecución  
**Objetivo:** Recuperar y migrar de forma segura, idempotente y verificable las **680 fotografías históricas** alojadas en el store de Vercel Blob **`beerdex-photos`** (`https://w5xwkqwhtdcz0r68.public.blob.vercel-storage.com/beerdex/photos/...`, fechas `2026-11-23` a `2026-12-11`) a **Backblaze B2**, manteniendo compatibilidad del 100 % con las **4 fotografías nuevas** (`/api/media/b2/beerdex/photos/...`), endureciendo el proxy de medios con caché Edge CDN y añadiendo un fallback visual limpio en el frontend.

---

## 0. Diagnóstico Real Verificado (Neon + Vercel)

| Comprobación | Resultado observado |
| :--- | :--- |
| **Distribución en `user_beers` (Neon)** | **680** filas `vercel_blob` (`2026-11-23` → `2026-12-11`) · **4** filas `b2_proxy` (`2026-12-11` → `2026-12-13`). |
| **Respuesta actual de Vercel Blob** | `HTTP 403` con cuerpo exacto: **`Your store is blocked`**. |
| **Store conectado en Vercel (`vercel storage status`)** | Store `beerdex-photos` (Vercel Blob) enlazado a `beerdex-api` (`production, preview, development`) con `BLOB_READ_WRITE_TOKEN`. |
| **Imágenes nuevas en Backblaze B2** | Funcionan correctamente mediante el proxy `/api/media/b2/beerdex/photos/...` y `B2_*` configuradas en `beerdex-api` (Vercel `Production`/`Preview`). |
| **Entorno local (`backend/.env.local`)** | Tiene `DATABASE_URL` (Neon), pero **no** tiene `B2_*` ni `BLOB_READ_WRITE_TOKEN` (en Vercel están como `Secret`). |

> **Conclusión:** El problema afecta **únicamente** a las 680 imágenes anteriores a la migración a Backblaze B2 porque el store de Vercel Blob `beerdex-photos` está bloqueado (`HTTP 403 — Your store is blocked`).

---

## 1. Auditoría de Referencias a `photo_url` en BD y Código

### 1.1. Inventario de tablas en PostgreSQL (`backend/src/db/schema.ts`)

| Tabla | Columna(s) de imagen/URL | ¿Contiene URLs de Vercel Blob? | Detalle verificado |
| :--- | :--- | :--- | :--- |
| **`user_beers`** | `photo_url`, `photo_sha256` | **SÍ (680 legacy + 4 B2)** | Única tabla donde se persiste la salida de `uploadBeerPhoto()`. |
| `brands` | `logo_url` | No (confirmar en preflight) | Semillas usan `brand://<slug>`; altas admin usan `NULL`. |
| `icons` | `image_url` | No (confirmar en preflight) | Los 45 iconos usan `icon://<slug>` locales. |
| `cosmetics` | `preview_key`, `metadata_json` | No | Claves de assets locales y metadatos JSON. |
| `activity_events` | `payload_json` | No | Solo IDs y nombres de marca/cerveza/logro (sin URLs de foto). |
| `beer_suggestions` / `tabernas` / resto | *(sin columna de foto)* | No | Los escaneos de Taberna no persisten fotos. |

**SQL de preflight (solo lectura en Neon)** antes de iniciar la migración:

```sql
SELECT 'user_beers' AS tbl, COUNT(*) FROM user_beers WHERE photo_url LIKE '%blob.vercel-storage.com%'
UNION ALL
SELECT 'brands', COUNT(*) FROM brands WHERE logo_url LIKE '%blob.vercel-storage.com%'
UNION ALL
SELECT 'icons', COUNT(*) FROM icons WHERE image_url LIKE '%blob.vercel-storage.com%'
UNION ALL
SELECT 'activity_events', COUNT(*) FROM activity_events WHERE payload_json::text LIKE '%blob.vercel-storage.com%';

SELECT
  COUNT(*) AS total_blob,
  COUNT(photo_sha256) AS with_sha256,
  COUNT(*) - COUNT(photo_sha256) AS null_sha256
FROM user_beers
WHERE photo_url LIKE '%blob.vercel-storage.com%';
```

### 1.2. Puntos del código implicados

- **Escritura:** `POST /api/beers/register` (`backend/src/routes/beerdex.ts`) → `uploadBeerPhoto()` (`backend/src/services/storageService.ts`) → `putB2Object()` (`backend/src/services/b2StorageClient.ts`).
- **Lectura API:** `GET /api/beerdex`, `POST /api/beers/register` y `GET /api/friends/feed` (`backend/src/routes/friends.ts`).
- **Entrega (Proxy B2):** `GET /api/media/b2/*key` (`backend/src/app.ts`), protegido por `B2_SAFE_KEY_REGEX` (`/^beerdex\/photos\/[a-zA-Z0-9._-]+$/`).
- **Borrado:** `DELETE /api/me` (`backend/src/routes/me.ts`) y rollback de registro → `deleteStoredPhoto()` (`backend/src/services/storageService.ts`) → `extractB2KeyFromUrl()` + `deleteB2Object()`.
- **Frontend:** `resolveMediaUrl()` (`app/src/services/api.ts`), renderizado en `app/src/components/BeerCard.tsx` (ficha + modal zoom) y `app/src/app/(tabs)/friends.tsx` (feed + modal zoom). Caché offline en `app/src/services/offlineCache.ts` (`beerdex_cache_dex_v2_<userId>`, refrescada al superar 15 s o con pull-to-refresh).

---

## 2. Prerrequisito Crítico (Fase 0): Desbloquear `beerdex-photos` y Preparar Credenciales

Antes de ejecutar la migración real se deben resolver **dos prerrequisitos operativos**:

### 2.1. Desbloquear el store `beerdex-photos` en Vercel Blob (`HTTP 403 — Your store is blocked`)
En Vercel Hobby, `"Your store is blocked"` ocurre normalmente al exceder alguna cuota mensual del store (Blob Data Transfer, operaciones Simple/Advanced o almacenamiento).

1. Entra en **Vercel Dashboard → Storage → `beerdex-photos` → Usage** y revisa:
   - Qué cuota está excedida y en qué fecha se reinicia el ciclo mensual de 30 días.
2. **Sonda `--probe` con `BLOB_READ_WRITE_TOKEN`:**
   - Probar si la lectura autenticada (`Authorization: Bearer <BLOB_READ_WRITE_TOKEN>` o `get()`/`list()` de `@vercel/blob`) sigue operativa aunque la URL pública devuelva `403`.
3. **Si también devuelve `403` con token:**
   - **Vía A (0 €):** Esperar al reinicio del ciclo mensual de cuota de Vercel Hobby, o abrir ticket en **Vercel Support** solicitando un desbloqueo temporal de lectura para exportar ~55 MB (680 archivos) y migrar fuera de Vercel Blob.
   - **Vía B (inmediata):** Desbloquear desde el panel de Vercel (por ejemplo activando temporalmente Pro/overage si aplica) solo durante los ~5 minutos que tarda la migración, y volver a Hobby / desconectar el store tras verificar.
   - **Fallback offline (`--local-dir`):** El script soportará también leer los archivos desde una carpeta local en caso de descarga manual.

### 2.2. Credenciales necesarias para ejecutar el script de migración
Como en Vercel `B2_*` están como `Secret` (no legibles desde CLI), para correr el script en local harán falta en un archivo temporal gitignorado (ej. `backend/.env.migration`) o variables de sesión:
- `DATABASE_URL` (ya presente en `backend/.env.local`)
- `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY` (y opcionalmente `B2_PUBLIC_URL_BASE` — dejar vacío para mantener `/api/media/b2/...` idéntico a las 4 fotos actuales)
- `BLOB_READ_WRITE_TOKEN` (opcional si la URL pública ya devuelve `200`, obligatorio si requiere lectura autenticada).

---

## 3. Convención de Claves B2 y Endurecimiento de `b2StorageClient.ts` / `app.ts`

### 3.1. Clave determinista por fila (idempotencia garantizada)
Para cada fila de `user_beers`:
```text
key = beerdex/photos/${row.id}.${ext}
```
donde `ext` ∈ `{jpg, png, webp}` proviene de la inspección real por magic bytes (`detectMimeFromBuffer`).

**Ventajas:**
- Cumple estrictamente `B2_SAFE_KEY_REGEX` (`/^beerdex\/photos\/[a-zA-Z0-9._-]+$/`).
- **Idempotente sin objetos huérfanos:** Si el script sube a B2 y se interrumpe antes del `UPDATE` en Neon, al reanudarse detecta el objeto existente por `HEAD` y completa solo el `UPDATE`.
- **100 % compatible con `DELETE /api/me`:** `extractB2KeyFromUrl('/api/media/b2/beerdex/photos/<uuid>.jpg')` extrae la clave exacta y elimina el objeto en B2.
- **Sin colisiones:** `user_beers.id` es UUID v4 único en toda la tabla.

### 3.2. Mejoras técnicas en Backend (antes de mover las 680 fotos al proxy)

1. **`backend/src/services/b2StorageClient.ts`:**
   - Ampliar `signB2Request` para soportar `method: 'GET' | 'HEAD' | 'PUT' | 'DELETE'`.
   - Exportar `headB2Object(key)` devolviendo `{ exists, contentLength?, contentType?, etag? }` (tratando `404` como `{ exists: false }`) para verificar objetos en B2 sin descargar binarios.
2. **`backend/src/app.ts` (`GET /api/media/b2/*key` y `HEAD /api/media/b2/*key`):**
   - **Mover la ruta `/api/media/b2/*key` ANTES de `cors()` e `initDb()`:**
     - Evita abrir/inicializar Neon en cold starts dedicados solo a servir fotos.
     - Evita que `cors()` inyecte `Vary: Origin` sobre fotos públicas inmutables (que fragmentaría la caché Edge de Vercel).
   - **Cabeceras explícitas de caché CDN Edge de Vercel:**
     ```ts
     res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
     res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
     res.setHeader('Vercel-CDN-Cache-Control', 'public, max-age=31536000, immutable');
     res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
     ```
     *(La cookie `beerdex_refresh` está acotada a `path: '/api/auth'`, por lo que nunca se envía en `/api/media/b2/*` y Vercel Edge servirá `x-vercel-cache: HIT` con 0 invocaciones de función y 0 tráfico a B2 tras el primer hit).*
   - **Validación defensiva:** Envolver `decodeURIComponent` en `try/catch` (`400` ante `%` malformado) y rechazar `rawKey.includes('..')`.
   - **Handler `HEAD` eficiente** usando `headB2Object(rawKey)` sin descargar el cuerpo completo.

### 3.3. Análisis de cuotas: Proxy `/api/media/b2/*` vs `B2_PUBLIC_URL_BASE`

- Peso estimado de las 680 fotos (~80 KB/foto tras compresión cliente 600px JPEG): **`~54 MB`** (0,5 % de los 10 GB gratis de Backblaze B2).
- **Recomendación actual:** Mantener **Proxy `/api/media/b2/*` + `CDN-Cache-Control`** (bucket B2 privado con SigV4, 0 cambios de URL respecto a las 4 fotos nuevas, consumo mínimo en Vercel Edge y casi 0 egress/Class B en B2).
- **Evolución futura (si BeerDex supera >50 GB/mes):** Poner Cloudflare CDN/Worker delante de B2 aprovechando la *Bandwidth Alliance* (0 € egress entre Backblaze B2 y Cloudflare) y añadir ese dominio a `img-src` en `app/vercel.json`.

---

## 4. Diseño del Script de Migración (`backend/src/scripts/migrateBlobToB2.ts`)

### 4.1. Arquitectura testeable y flags CLI
Se separará un núcleo inyectable (`migrateBlobRow`, `runBlobToB2Migration`) testeable con Vitest + PGlite y un entrypoint CLI (`npm --prefix backend run storage:migrate-blob-to-b2 -- ...`) usando `initDb()` (conexión Neon HTTPS puerto 443).

| Flag | Default | Función |
| :--- | :--- | :--- |
| `--probe` | `false` | Prueba 1 fila en Vercel Blob (público + con token) y 1 `HEAD` en B2 antes de migrar. |
| `--dry-run` | `true` (sin `--execute`) | Simula descarga/validación/claves sin subir a B2 ni modificar Neon. |
| `--execute` | `false` | Habilita subida a B2 y `UPDATE user_beers` en Neon. |
| `--limit <N>` | sin límite | Acota el lote (piloto `--limit 5`, intermedio `--limit 50`, luego completo). |
| `--concurrency <N>` | `4` (máx. `8`) | Concurrencia controlada para evitar rate limits. |
| `--delay-ms <ms>` | `100` | Pausa entre ítems por worker. |
| `--backfill-sha256` / `--no-backfill-sha256` | `true` | Rellena `photo_sha256` donde sea `NULL` manejando colisiones `23505`. |
| `--report-path <ruta>` | `backend/migration-reports/blob-to-b2-<ts>.json` | Informe JSON completo (carpeta `backend/migration-reports/` en `.gitignore`). |
| `--retry-from <report.json>` | *(vacío)* | Reintenta únicamente los IDs fallidos de una ejecución anterior. |
| `--local-dir <dir>` | *(vacío)* | Fallback para subir archivos desde disco si se exportaron manualmente. |

### 4.2. Pipeline seguro por fila

1. **Circuit Breaker fail-fast:** Si se producen **5 errores consecutivos HTTP 401/403** en Vercel Blob, aborta de inmediato la cola con código de salida `!= 0`.
2. **Descarga resiliente:** Timeout de `15 s` + hasta 3 intentos con backoff exponencial solo para `429`/`5xx`/red (nunca reintentar `400/401/403/404`). Si falla público con `401/403` y hay `BLOB_READ_WRITE_TOKEN`, prueba lectura autenticada.
3. **Validación binaria estricta:**
   - Tamaño `> 0` y `<= 5 MB`.
   - Magic bytes reales con `detectMimeFromBuffer(buffer)` (solo `image/jpeg`, `image/png`, `image/webp`; impide subir una página HTML de error disfrazada de HTTP 200).
   - Cálculo de `sha256 = computeImageSha256(buffer)`. Si la fila ya tenía `photo_sha256` y no coincide → abortar fila (`failed_sha256_mismatch`).
4. **Idempotencia en B2 (`HEAD` → `PUT` → `HEAD`):**
   - Comprobar `headB2Object(key)`: si ya existe con el mismo `contentLength`, reutilizar sin re-subir.
   - Si no existe, subir con `putB2Object({ key, body: buffer, contentType, cacheControl: 'public, max-age=31536000, immutable' })`.
   - **Verificación obligatoria post-PUT:** volver a ejecutar `headB2Object(key)` y exigir `exists === true && contentLength === buffer.length` **antes** de tocar Neon.
5. **Actualización segura en Neon (`UPDATE user_beers`):**
   - Siempre con guarda optimista `WHERE id = $id AND photo_url = $oldPhotoUrl`.
   - Si `photo_sha256` es `NULL` y `--backfill-sha256` está activo: intentar `SET photo_url = $newPhotoUrl, photo_sha256 = $sha256`. Si PostgreSQL lanza colisión única `23505` (`user_beers_user_photo_sha256_unique`, por fotos antiguas repetidas antes de activar la deduplicación), hacer fallback inmediato a `SET photo_url = $newPhotoUrl` manteniendo `photo_sha256 = NULL` y registrando `sha256Action: 'collision_skipped'` en el informe.
6. **Política estricta de NO borrado en Vercel Blob:**
   - El script **no** invoca `del()` de `@vercel/blob`. Los archivos originales quedan intactos durante un periodo de cuarentena de 7–14 días tras validar producción.

---

## 5. Salvaguardas en Frontend (Adiós a los Recuadros Negros)

Crear un componente reutilizable **`app/src/components/BeerPhoto.tsx`** e integrarlo en:
- `app/src/components/BeerCard.tsx` (miniatura de carta + modal de zoom)
- `app/src/app/(tabs)/friends.tsx` (Feed «Últimas subidas» + modal de zoom)

*(Verificado: `app/src/app/friend/[id].tsx` no renderiza `user_beers.photoUrl`, no requiere cambios.)*

**Comportamiento de `BeerPhoto`:**
- Maneja `onError` en `<Image>` mostrando un fondo degradado oscuro limpio + `<BeerSilhouette />` + texto discreto `"Foto no disponible"` en lugar de un recuadro negro roto.
- **Reset automático al cambiar `uri` (`useEffect` sobre `[uri]`):** imprescindible porque `BeerCard` usa `React.memo`; en cuanto el usuario refresque tras la migración y `uri` cambie a `/api/media/b2/...`, la foto cargará automáticamente.
- Botón discreto `"Reintentar"` en el modal de zoom ante cortes puntuales de red.

---

## 6. Hoja de Ruta de Ejecución (Fases y Criterios de Éxito)

### Fase 1 — Código y Tests (sin tocar datos de producción)
- [ ] Añadir `HEAD` y `headB2Object` en `backend/src/services/b2StorageClient.ts`.
- [ ] Mover `/api/media/b2/*key` antes de `cors()`/`initDb()`, añadir `CDN-Cache-Control` / `Vercel-CDN-Cache-Control`, protección `decodeURIComponent`/`..` y handler `HEAD` en `backend/src/app.ts`.
- [ ] Implementar `backend/src/scripts/migrateBlobToB2.ts` + script npm `storage:migrate-blob-to-b2` + ignorar `backend/migration-reports/` en `.gitignore`.
- [ ] Añadir tests unitarios/integración en `backend/tests/migrateBlobToB2.test.ts` (dry-run, migración OK, reanudación idempotente, circuit breaker 403, rechazo HTML magic bytes, fallo verificación HEAD, colisión `photo_sha256` `23505`, y proxy B2 malformado).
- [ ] Crear `app/src/components/BeerPhoto.tsx` e integrarlo en `BeerCard.tsx` y `friends.tsx`.
- [ ] Verificar `npm test` y `typecheck` en backend y frontend.

### Fase 2 — Despliegue preventivo
- [ ] Desplegar `beerdex-api` y `beerdex-app` a Vercel.
- [ ] Comprobar con `curl -I` sobre una de las 4 fotos existentes en B2 que responde `200 OK` con `CDN-Cache-Control` y `x-vercel-cache: HIT` en la segunda petición.

### Fase 3 — Desbloqueo de `beerdex-photos` y Migración Progresiva
- [ ] Ejecutar SQL de preflight en Neon (confirmar `680` filas Blob y `0` en otras tablas).
- [ ] Ejecutar `--probe` para confirmar lectura en Vercel Blob y acceso `HEAD` en B2 (si Blob sigue `403`, desbloquear `beerdex-photos` según Sección 2.1).
- [ ] Ejecutar `--dry-run --limit 10` (verificar descargas válidas y 0 escrituras).
- [ ] Piloto real: `--execute --limit 5 --concurrency 2` → revisar informe JSON y abrir las 5 fotos en la PWA.
- [ ] Lote intermedio: `--execute --limit 50 --concurrency 4`.
- [ ] Lote completo: `--execute --concurrency 4 --delay-ms 100` (y `--retry-from` si hubiera fallos transitorios).

### Fase 4 — Verificación Post-Migración y Cuarentena
- [ ] Confirmar en Neon: `remaining_blob = 0` y `total_b2 >= 684`.
- [ ] Comprobar visualmente en la PWA (tras pull-to-refresh) tanto `BeerDex` como `Amigos → Feed`.
- [ ] Mantener los archivos originales en Vercel Blob durante **7–14 días** de cuarentena junto con el informe JSON de rollback (fuera de Git) antes de desconectar/borrar `beerdex-photos`.

---

## 7. Plan de Rollback

Como **no se borra ningún archivo de Vercel Blob** y cada ejecución genera su informe JSON con `{ id, oldPhotoUrl, newPhotoUrl, sha256Action }`:
- Ante cualquier incidencia, se puede revertir en segundos restaurando `photo_url = item.oldPhotoUrl` (y `photo_sha256 = NULL` únicamente si `sha256Action === 'backfilled'`) a partir del informe JSON.
- Backend y frontend son 100 % retrocompatibles con ambos formatos durante todo el proceso.
