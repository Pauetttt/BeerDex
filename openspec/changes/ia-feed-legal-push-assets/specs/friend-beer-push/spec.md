# friend-beer-push Specification

## ADDED Requirements

### Requirement: Notificación push a amigos al registrar una cerveza
Al registrar una nueva cerveza en `POST /api/beers/register` (no en replays idempotentes), el backend SHALL enviar una notificación Web Push a todos los amigos `accepted` con `push_enabled = true` cuyo cuerpo sea exactamente `¡<username> ha registrado una nueva cerveza!` y enlace a `/friends?tab=feed`.

#### Scenario: Amigo registra cerveza y notifica a amigos aceptados
- **WHEN** el usuario `X` completa `POST /api/beers/register`
- **THEN** solo los amigos aceptados con suscripción Push activa reciben la notificación con cuerpo `¡X ha registrado una nueva cerveza!` y `url: '/friends?tab=feed'`
