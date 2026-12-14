# Propuesta: Fix IA en registro, Feed de Amigos, Políticas Legales, Push Móvil y Guía NANO BANANA 3

## Por qué
1. **Error en la IA al guardar imagen:** `POST /api/beers/register` re-ejecuta `verifyBeerFrameWithGemini` cuando el SHA-256 de la foto personal del Paso 2 difiere del fotograma del código de barras del Paso 1. Como la foto personal siempre es distinta, se consume el doble de cuota IA y se rechazan fotos legítimas tras haber verificado ya el envase físico.
2. **Feed de última subida de amigos:** El apartado de amigos solo muestra `activity_events` (hitos) sin foto ni valoración; falta un feed dedicado con la **última publicación** de cada amigo aceptado (valoración, nombre de cerveza, marca e imagen subida).
3. **Políticas legales y aceptación obligatoria:** Solo existe un aviso `+18` en `AsyncStorage` sin respaldo en base de datos ni textos de privacidad/términos/seguridad; es obligatorio exigir aceptación verificada antes de usar la app.
4. **Notificaciones push al subir una cerveza:** La infraestructura Web Push (`VAPID`) existe pero `POST /api/beers/register` no dispara avisos a los amigos y `profile.tsx` muestra erróneamente `ACTIVAS` por el `DEFAULT true` de `users.push_enabled` sin comprobar suscripción real del dispositivo.
5. **Rediseño visual (último paso):** Los 100 assets (45 iconos, 20 marcos, 19 cartas 3D, 16 reliquias) requieren una dirección artística unificada fotorrealista estilo videojuego mediante prompts optimizados para **NANO BANANA 3** que ejecutará el usuario.

## Qué cambia
- **Fase 1:** Eliminar la 2.ª llamada IA en `POST /api/beers/register` conservando el `scanVerificationToken` de un solo uso, validación de magic bytes y deduplicación `photoSha256`.
- **Fase 2:** Añadir migración `0011_legal_and_feed.sql`, configuración versionada de políticas (`2026-04-v1`), endpoints `GET /api/legal/policies` y `POST /api/me/accept-legal`, middleware `requireLegalAccepted` (HTTP `451`), pantalla pública `/legal`, checkbox en registro y `LegalAcceptanceGate` bloqueante en `_layout.tsx`.
- **Fase 3:** Añadir índice `(user_id, registered_at DESC, id DESC)` y `GET /api/friends/feed` (`DISTINCT ON (ub.user_id)`) + vista Feed en `friends.tsx` con foto, zoom, marca, nombre y valoración.
- **Fase 4:** Disparar `sendPushToUsers` desde `POST /api/beers/register` con `"¡<username> ha registrado una nueva cerveza!"` hacia amigos aceptados, arreglar el estado real de suscripción Push en `profile.tsx`, añadir banner contextual en `friends.tsx` y actualizar `sw.js` (`v23`).
- **Fase 5:** Generar `docs/GUIA_PROMPTS_NANO_BANANA_3.md` con biblia de estilo, piloto de 4 prompts y los 100 prompts completos listos para copiar y pegar.

## Fuera de alcance (en este ciclo)
- Generación directa de los 100 ficheros gráficos finales (los creará el usuario con NANO BANANA 3 usando la guía de Fase 5).
- Integración nativa `expo-notifications` para binarios APK/IPA (se mantiene Web Push PWA `VAPID`).
