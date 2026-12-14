# friend-collector-stats Specification

## Purpose

TBD - created by archiving change social-feed-interactions-and-friend-stats. Update Purpose after archive.

## Requirements

### Requirement: Consulta autorizada de estadísticas de coleccionista de un amigo
El backend SHALL exponer `GET /api/users/:id/stats` protegido por autenticación y aceptación legal, devolviendo el mismo contrato `CollectorStatsDto` que `GET /api/me/stats` (calculado mediante `getUserStatsSummary`) únicamente cuando el solicitante es el propio usuario (`:id === req.userId`) o mantiene una amistad con estado `accepted` con `:id`.

#### Scenario: Amigo aceptado consulta estadísticas de otro usuario
- **WHEN** un usuario autenticado solicita `GET /api/users/:friendId/stats` siendo amigo con estado `accepted` de `:friendId`
- **THEN** el backend responde HTTP `200` con `totalRegistered`, `totalCatalog`, `completionPct`, `averageRating`, `averageAbv`, `maxStreakDays`, `currentStreakDays`, `favoriteStyle`, `favoriteCountry`, `favoriteBrand`, `dominantFormat`, `formatBreakdown`, `styleBreakdown` y `monthlyActivity` calculados para `:friendId`

#### Scenario: Usuario consulta sus propias estadísticas vía `/api/users/:id/stats`
- **WHEN** un usuario autenticado solicita `GET /api/users/:ownId/stats` con su propio UUID
- **THEN** el backend responde HTTP `200` con las mismas estadísticas que `GET /api/me/stats`

#### Scenario: Acceso denegado a no amigos (privacidad estricta / anti-IDOR)
- **WHEN** un usuario solicita `GET /api/users/:otherId/stats` teniendo con `:otherId` una solicitud `pending`, `rejected`, ninguna relación o tras haber eliminado la amistad
- **THEN** el backend responde HTTP `403` sin filtrar ningún dato estadístico del usuario objetivo

#### Scenario: Validación de UUID y usuario inexistente
- **WHEN** un usuario solicita `GET /api/users/no-es-uuid/stats` o `GET /api/users/<uuid-inexistente>/stats`
- **THEN** el backend responde HTTP `400` para UUID inválido y HTTP `404` si el usuario no existe

### Requirement: Visualización compartida de estadísticas en Perfil y Perfil de Amigo
La aplicación SHALL extraer el bloque "Resumen del Coleccionista" a un componente compartido `app/src/components/CollectorStatsSection.tsx` y renderizarlo tanto en `app/src/app/profile.tsx` como en `app/src/app/friend/[id].tsx` cuando el usuario tenga permiso para ver las estadísticas del amigo.

#### Scenario: Paridad visual en el perfil de un amigo aceptado
- **WHEN** el usuario abre `/friend/[id]` de un amigo `accepted`
- **THEN** la pantalla carga en paralelo el perfil y `GET /api/users/:id/stats` y muestra el bloque `CollectorStatsSection` con nota media, ABV medio, racha actual/máxima, favoritos (estilo, país, casa predilecta, formato dominante), desglose por formato y actividad de los últimos 6 meses

#### Scenario: Degradación segura si no existe amistad aceptada
- **WHEN** el usuario accede a `/friend/[id]` de un usuario que no es amigo aceptado y `GET /api/users/:id/stats` responde `403`
- **THEN** la pantalla no muestra ningún error bloqueante y omite la sección `CollectorStatsSection`
