# friends-latest-feed Specification

## ADDED Requirements

### Requirement: Feed de última publicación de amigos aceptados
El backend SHALL exponer `GET /api/friends/feed` devolviendo exactamente la última cerveza registrada (`registered_at DESC, id DESC`) de cada amigo con amistad `accepted`, ordenada de más reciente a más antigua, incluyendo valoración, nombre de cerveza, marca e imagen subida.

#### Scenario: Solo amigos aceptados y solo la última subida
- **WHEN** un usuario consulta `GET /api/friends/feed` teniendo amigos aceptados con múltiples cervezas, solicitudes pendientes y otros usuarios
- **THEN** la respuesta HTTP `200` devuelve como máximo 1 registro por amigo aceptado (el más reciente), con `rating`, `beer.name`, `brand.name` y `photoUrl`, y excluye pendientes, rechazados, desconocidos y al propio usuario
