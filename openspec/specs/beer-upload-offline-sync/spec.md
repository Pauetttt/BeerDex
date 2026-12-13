# beer-upload-offline-sync Specification

## Purpose

Garantizar que el registro de cervezas no queme tokens de escaneo ante fallos de almacenamiento o base de datos, y que la cola offline sincronice de forma acotada, transparente y sin bucles de reintento infinitos.

## Requirements

### Requirement: Preservación del token de escaneo ante fallos de subida o BD
El endpoint `POST /api/beers/register` SHALL garantizar exclusión mutua bajo concurrencia con `scanVerificationToken`, pero SHALL liberar el token (`used_at = NULL`) si falla `uploadBeerPhoto()` o si falla la inserción en `user_beers` por un error transitorio no duplicado.

#### Scenario: Fallo de almacenamiento durante el registro
- **WHEN** un usuario envía `POST /api/beers/register` con un `scanVerificationToken` válido y `uploadBeerPhoto()` falla con `503`
- **THEN** el backend revierte `used_at` a `NULL` en `scan_verification_tokens` (si el token no ha caducado), no inserta fila en `user_beers` y responde HTTP `503` con `{ storageUnavailable: true }`

#### Scenario: Dos peticiones concurrentes con el mismo token
- **WHEN** dos peticiones `POST /api/beers/register` llegan simultáneamente con el mismo `scanVerificationToken`
- **THEN** solo una puede consumir el token y completar el registro, mientras la segunda recibe HTTP `403` con `{ scanTokenRequired: true }`

### Requirement: Separación de errores de servidor vs falta de red al registrar
La pantalla `ScanRegisterScreen` SHALL distinguir errores explícitos del servidor (`antiCheatUnavailable`, `storageUnavailable` y errores HTTP `5xx` del servidor cuando hay respuesta) de fallos reales de conectividad, evitando encolar en offline fallos no atribuibles a pérdida de red.

#### Scenario: Servidor responde 503 por IA o almacenamiento no disponible en Paso 2
- **WHEN** `POST /api/beers/register` devuelve `503` con `antiCheatUnavailable: true` o `storageUnavailable: true`
- **THEN** el cliente muestra una alerta clara indicando el problema temporal para reintentar y NO encola la cerveza en la cola offline

#### Scenario: Pérdida real de conexión o timeout al registrar
- **WHEN** `POST /api/beers/register` falla por error de red (`status === 0` / `networkError: true`) o el usuario está en `offlineMode`
- **THEN** el cliente guarda el registro en `offlineQueue` con `retryCount: 0` y redirige a `/menu`

### Requirement: Sincronización acotada y con backoff en la cola offline
El servicio `offlineQueue.ts` SHALL aplicar límite máximo de reintentos automáticos (`MAX_AUTO_RETRIES = 4`), backoff exponencial (`nextRetryAt`), enfriamiento entre sincronizaciones automáticas y recuperación controlada de tokens expirados, omitiendo ítems `failed` en sincronizaciones automáticas.

#### Scenario: Sincronización automática con ítems fallidos o en enfriamiento
- **WHEN** `syncOfflineQueue()` se dispara automáticamente desde `menu.tsx` o `AuthContext.tsx`
- **THEN** respeta un cooldown mínimo de 30 s entre ejecuciones automáticas, omite los ítems con `status: 'failed'` y los ítems cuyo `nextRetryAt` está en el futuro, y evita generar bucles repetidos contra el servidor

#### Scenario: Recuperación de token expirado o ya consumido con captura disponible
- **WHEN** `syncOfflineQueue()` recibe HTTP `403` con `scanTokenRequired: true` al enviar un ítem que dispone de `code` y `frameBase64`
- **THEN** solicita una única vez un token fresco vía `POST /api/beers/verify-scan` y reintenta `POST /api/beers/register`; si vuelve a fallar con `4xx`, marca el ítem como `status: 'failed'` guardando `errorMessage`

#### Scenario: Reintento manual por el usuario desde el menú
- **WHEN** el usuario pulsa "Sincronizar ahora" en el banner de cola offline de `menu.tsx`
- **THEN** `syncOfflineQueue({ manual: true })` reintenta también los ítems en estado `failed` ignorando `nextRetryAt`, y muestra en el banner el último `errorMessage` si algún ítem sigue fallando
