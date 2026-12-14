# Spec Delta

## Purpose
Prevenir vulnerabilidades de SSRF en Web Push, accesos indebidos (IDOR) a Tabernas privadas, condiciones de carrera en moderación administrativa e inyección de comodines en consultas ILIKE.

## ADDED Requirements

### Requirement: Validación estricta anti-SSRF y propiedad de endpoints Web Push
El sistema SHALL validar que todo `endpoint` de suscripción Web Push utilice `https://` sobre un dominio perteneciente a la lista blanca oficial de servicios Push (FCM, Mozilla, Apple, WNS), impedir que un usuario sobrescriba endpoints pertenecientes a otro usuario y limitar el número máximo de suscripciones por usuario.

#### Scenario: Intento de registrar una URL interna o no permitida en Web Push
- **WHEN** un usuario envía `POST /api/push/subscribe` con un `endpoint` que apunta a `http://`, una IP privada/loopback o un dominio fuera de la lista blanca oficial Web Push
- **THEN** el backend rechaza la petición con HTTP `400` y nunca almacena ni invoca esa URL desde `sendPushToUsers`

#### Scenario: Intento de secuestrar el endpoint Push de otro usuario
- **WHEN** un usuario envía `POST /api/push/subscribe` con un `endpoint` ya registrado a nombre de otro `userId`
- **THEN** el backend rechaza la operación con HTTP `409` sin reasignar la propiedad de la suscripción

### Requirement: Control de acceso en Tabernas privadas
Los endpoints `GET /api/tabernas/:id` y `GET /api/tabernas/:id/mission` SHALL restringir la información interna (lista de miembros y misión activa) de las Tabernas con `visibility: 'private'` exclusivamente a sus miembros aceptados.

#### Scenario: Usuario no miembro consulta una Taberna privada por UUID
- **WHEN** un usuario autenticado que no pertenece a una Taberna privada solicita `GET /api/tabernas/:id` o `GET /api/tabernas/:id/mission`
- **THEN** `GET /api/tabernas/:id` devuelve únicamente el resumen público (sin `inviteCode`, `members: []`, `mission: null`) y `GET /api/tabernas/:id/mission` responde HTTP `403`

### Requirement: Aprobación atómica de sugerencias en panel Admin
El endpoint `POST /api/admin/suggestions/:id/approve` SHALL comprobar que la transición de estado `pending → approved` afectó exactamente 1 fila antes de otorgar recompensas de chapas o enviar notificaciones.

#### Scenario: Aprobación concurrente de la misma sugerencia
- **WHEN** dos administradores aprueban simultáneamente la misma sugerencia pendiente
- **THEN** solo la petición que obtiene fila en `UPDATE ... WHERE status = 'pending' RETURNING` acredita `+50` chapas y devuelve `200`, mientras la segunda devuelve HTTP `409` sin sumar chapas

### Requirement: Consultas de búsqueda sin comodines ILIKE inyectables
El backend SHALL usar igualdad exacta insensible a mayúsculas al resolver `username` en solicitudes de amistad y SHALL escapar `%`, `_` y `\` antes de construir patrones `ILIKE` en buscadores.

#### Scenario: Solicitud de amistad con comodín `%`
- **WHEN** un usuario envía `POST /api/friends/request` con `{ username: "%" }`
- **THEN** el backend no coincide con usuarios arbitrarios y responde HTTP `404`
