# anticheat-ia-flag Delta Specification

## MODIFIED Requirements

### Requirement: Flag maestro ANTI_CHEAT_ENABLED para inferencia visual IA
El backend SHALL leer la variable de entorno `ANTI_CHEAT_ENABLED` (`true` | `false`, por defecto `false`) y omitir todas las llamadas a proveedores de IA visual cuando esté en `false`. Cuando `ANTI_CHEAT_ENABLED=true`, la inferencia visual IA SHALL ejecutarse únicamente en los endpoints de escaneo en vivo (`POST /api/beers/verify-scan` y `POST /api/tabernas/:id/scan`), y SHALL NOT re-evaluar con IA la foto personal guardada en `POST /api/beers/register`.

#### Scenario: Registro de cerveza con foto personal distinta al frame escaneado
- **WHEN** `ANTI_CHEAT_ENABLED=true`, un usuario supera `POST /api/beers/verify-scan` obteniendo un `scanVerificationToken` válido y luego envía `POST /api/beers/register` con una foto personal distinta
- **THEN** el backend invoca la IA exactamente 1 vez (en `verify-scan`) y 0 veces en `register`, manteniendo la exigencia de `scanVerificationToken` de un solo uso, validación de magic bytes y deduplicación `photoSha256`
