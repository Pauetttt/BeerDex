# Tasks: Social Feed Interactions & Friend Collector Stats

## Fase 1: Base de Datos y Esquema
- [x] 1.1 Crear migración SQL idempotente `backend/drizzle/0012_social_feed_interactions.sql` (`user_beer_likes`, `user_beer_comments` e índices, sin comentarios `--` antes de sentencias).
- [x] 1.2 Registrar `'0012_social_feed_interactions.sql'` en `backend/src/scripts/applySqlMigrations.ts`.
- [x] 1.3 Añadir `userBeerLikes` y `userBeerComments` en `backend/src/db/schema.ts`.

## Fase 2: Backend — Feed (últimas 5 por persona), Likes/Comentarios + Push y Stats de Amigos
- [x] 2.1 Añadir helpers `isAcceptedFriend` y `assertCanAccessUserBeerPost` en `backend/src/routes/friends.ts`.
- [x] 2.2 Refactorizar `GET /api/friends/feed` para devolver hasta las últimas 5 publicaciones por persona (`[userId, ...friendIds]`), ordenadas por `registered_at DESC, id DESC`, con `tastingNotes`, `likesCount`, `likedByMe`, `commentsCount` e `isOwnPost` sin N+1.
- [x] 2.3 Implementar `POST /api/friends/feed/:userBeerId/like` (toggle + rate limit `feed_like` + push al dueño si `liked && post.userId !== viewerId`).
- [x] 2.4 Implementar `GET /api/friends/feed/:userBeerId/comments`, `POST /api/friends/feed/:userBeerId/comments` (1..280 chars + rate limit `feed_comment` + push al dueño si `post.userId !== viewerId`, permitiendo comentar en propias publicaciones) y `DELETE /api/friends/feed/:userBeerId/comments/:commentId` (autor o dueño del post).
- [x] 2.5 Implementar `GET /api/users/:id/stats` reutilizando `getUserStatsSummary(db, targetUserId)` con privacidad estricta (`self` o amistad `accepted`).

## Fase 3: Pruebas Automatizadas de Backend
- [x] 3.1 Actualizar `backend/tests/friends-feed.test.ts` y añadir cobertura completa para: últimas 5 por persona + propias, exclusión no-amigos/Tabernas, toggle like + push + no auto-push + rate limit, CRUD comentarios + self-comment + push + borrado autor/dueño/tercero `403`, y `GET /api/users/:id/stats` (`200`/`403`/`400`/`404`).
- [x] 3.2 Ejecutar `npm run typecheck` y `npm test` en `backend/` hasta quedar en verde.

## Fase 4: Frontend — Tipos, API, Stats Compartidas y Feed Social Interactivo
- [x] 4.1 Actualizar `app/src/types/api.ts` y `app/src/services/api.ts` (`getFeed`, `toggleFeedLike`, `getFeedComments`, `addFeedComment`, `deleteFeedComment`, `getUserStats`).
- [x] 4.2 Extraer `app/src/components/CollectorStatsSection.tsx` desde `app/src/app/profile.tsx` e integrarlo en `profile.tsx` y `app/src/app/friend/[id].tsx`.
- [x] 4.3 Crear `app/src/components/PostCommentsModal.tsx` y actualizar `app/src/app/(tabs)/friends.tsx` (sub-pestaña `"Publicaciones"`, nota de cata en tarjeta/zoom, corazón optimista + rollback y modal de comentarios).

## Fase 5: Verificación Final
- [x] 5.1 Ejecutar `npm run typecheck` en `app/`, `npm run build` y `npm test` en `backend/`, y `npm run export:web` en `app/`.
