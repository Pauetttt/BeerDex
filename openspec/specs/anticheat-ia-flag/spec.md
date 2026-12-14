# anticheat-ia-flag Specification

## Purpose

Permitir activar o desactivar la inferencia visual antitrampas con IA mediante una variable de entorno explícita (`ANTI_CHEAT_ENABLED`) sin deshabilitar el resto de controles de seguridad del escaneo, y corregir el modelo Gemini por defecto.

## Requirements

### Requirement: Flag maestro ANTI_CHEAT_ENABLED para inferencia visual IA
El backend SHALL leer la variable de entorno `ANTI_CHEAT_ENABLED` (`true` | `false`, por defecto `false`) y omitir todas las llamadas a proveedores de IA visual (Gemini y Cloudflare Workers AI) cuando esté en `false`, manteniendo activos todos los demás controles antifraude. Cuando `ANTI_CHEAT_ENABLED=true`, la inferencia visual IA SHALL ejecutarse únicamente en los endpoints de escaneo en vivo (`POST /api/beers/verify-scan` y `POST /api/tabernas/:id/scan`), y SHALL NOT re-evaluar con IA la foto personal guardada en `POST /api/beers/register`.

#### Scenario: Escaneo y registro con ANTI_CHEAT_ENABLED=false
- **WHEN** `ANTI_CHEAT_ENABLED` no está definida o tiene valor distinto de `'true'` y un usuario ejecuta `POST /api/beers/verify-scan`, `POST /api/beers/register` o `POST /api/tabernas/:id/scan`
- **THEN** el backend no realiza ninguna petición HTTP a Gemini ni a Workers AI, sigue exigiendo verificación de correo, rate limit en BD, código de barras válido, magic bytes válidos, deduplicación SHA-256 de frame/foto y `scanVerificationToken` de un solo uso vinculado a usuario/marca/cerveza, y devuelve `antiCheat.skipped: true`

#### Scenario: Escaneo y registro con ANTI_CHEAT_ENABLED=true
- **WHEN** `ANTI_CHEAT_ENABLED=true` y hay al menos un proveedor IA configurado (`GEMINI_API_KEY` o Workers AI)
- **THEN** el backend ejecuta la cascada visual IA (Gemini → Workers AI binding → Workers AI REST) respetando `ANTI_CHEAT_STRICT` y `ANTI_CHEAT_ADAPTIVE`

### Requirement: Modelo Gemini por defecto válido y reporte preciso en healthcheck
El backend SHALL usar `gemini-2.5-flash` como valor por defecto de `GEMINI_MODEL` y SHALL reportar `antiCheat: "disabled"` en `GET /api/health` cuando `ANTI_CHEAT_ENABLED=false`.

#### Scenario: Consulta de salud con IA desactivada aunque exista API key
- **WHEN** `GEMINI_API_KEY` está configurada pero `ANTI_CHEAT_ENABLED=false` y se consulta `GET /api/health`
- **THEN** la respuesta HTTP `200` incluye `antiCheat: "disabled"` y `antiCheatEnabled: false`

#### Scenario: Consulta de salud con IA activada
- **WHEN** `GEMINI_API_KEY` está configurada y `ANTI_CHEAT_ENABLED=true` y se consulta `GET /api/health`
- **THEN** la respuesta HTTP `200` incluye `antiCheat: "gemini"` (o `"gemini+workers-ai"` / `"workers-ai"` según proveedores activos) y `antiCheatEnabled: true`
