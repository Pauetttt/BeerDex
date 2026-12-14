# Proposal: Social Feed Interactions & Friend Collector Stats

## Why
Actualmente el feed de amigos (`GET /api/friends/feed`) solo muestra la última cerveza registrada por cada amigo (`SELECT DISTINCT ON`), sobrescribiendo sus publicaciones anteriores y sin permitir interacción social directa (ni corazones ni comentarios). Además, al visitar el perfil de un amigo (`/friend/[id]`) se ven sus logros y comparativa básica, pero no sus estadísticas detalladas de coleccionista (`Resumen del Coleccionista`) como sí se muestran en el perfil propio (`/profile`).

## What Changes
- **Feed social interactivo de amigos (`friends-latest-feed`, MODIFIED + ADDED):**
  - Cambiar `GET /api/friends/feed` de "1 registro por amigo" a las **últimas 5 publicaciones por persona** (incluyendo tus propias publicaciones y las de tus amigos `accepted`), ordenadas cronológicamente (`registered_at DESC, id DESC`), usando directamente `user_beers` como entidad de publicación (solo registros vía `POST /api/beers/register`; los escaneos de Taberna en `taberna_contributions` no cuentan).
  - Mostrar la nota sobre la cerveza (`tastingNotes`) en tarjeta y modal de zoom, y añadir barra social con **corazón (like)** (`likesCount`, `likedByMe`) y **comentarios** (`commentsCount`), pudiendo también dar corazón y comentar en tus propias publicaciones.
  - Añadir tablas mínimas `user_beer_likes` y `user_beer_comments` en migración `0012_social_feed_interactions.sql` y endpoints autenticados con autorización estricta (solo `self` o amistad `accepted`) y rate limiting persistente.
  - Disparar **notificaciones Web Push** al dueño de la publicación tanto al recibir un **corazón** (solo al activar like, no al quitarlo) como al recibir un **comentario** de un amigo (nunca auto-notificación).
- **Estadísticas de amigos (`friend-collector-stats`, ADDED):**
  - Exponer `GET /api/users/:id/stats` reutilizando `getUserStatsSummary(db, targetUserId)` con privacidad estricta (`403` si no es el propio usuario ni amigo `accepted`).
  - Extraer "Resumen del Coleccionista" de `app/src/app/profile.tsx` a un componente compartido `app/src/components/CollectorStatsSection.tsx` y renderizarlo en `profile.tsx` y `app/src/app/friend/[id].tsx`.

## Out of Scope (YAGNI v1)
- Publicaciones libres sin registrar una cerveza en BeerDex.
- Escaneos de misiones de Taberna (`POST /api/tabernas/:id/scan`) en el feed.
- Edición de comentarios, respuestas anidadas (hilos), menciones `@usuario` o múltiples reacciones (solo corazón).
- Paginación infinita por cursor (al limitar a últimas 5 publicaciones por persona no hace falta).
- Añadir nuevas dependencias npm en `backend/` o `app/`.
