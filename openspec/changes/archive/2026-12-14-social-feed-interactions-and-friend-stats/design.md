# Design: Social Feed Interactions & Friend Collector Stats

## Decisions Confirmadas
1. **Alcance del feed:** `[userId, ...acceptedFriendIds]`, devolviendo hasta las **últimas 5 publicaciones por persona** ordenadas cronológicamente (`registered_at DESC, id DESC`, tope global de seguridad 100 filas). Sin paginación por cursor.
2. **Interacciones en publicaciones propias y de amigos:** Un usuario puede dar corazón y comentar tanto en publicaciones de amigos `accepted` como en sus propias publicaciones (`self`).
3. **Notificaciones Push en todas las interacciones (corazones y comentarios):**
   - Al activar corazón (`liked === true`) en una publicación ajena (`post.userId !== viewerId`): `sendPushToUsers(db, [post.userId], { title: 'BeerDex', body: `¡A ${actorUsername} le ha gustado tu cerveza!`, url: '/friends?tab=feed', tag: `feed-like-${userBeerId}-${viewerId}` })`. No enviar al quitar corazón ni en auto-like.
   - Al publicar comentario en una publicación ajena (`post.userId !== viewerId`): `sendPushToUsers(db, [post.userId], { title: 'BeerDex', body: `¡${actorUsername} ha comentado en tu publicación!`, url: '/friends?tab=feed', tag: `feed-comment-${comment.id}` })`. No enviar en auto-comentario.
4. **Migración SQL idempotente (`backend/drizzle/0012_social_feed_interactions.sql`):**
   - Tablas `user_beer_likes` (`PRIMARY KEY (user_beer_id, user_id)`) y `user_beer_comments` (`body varchar(280)` + `CHECK (length(btrim(body)) >= 1 AND length(body) <= 280)`), ambas con `ON DELETE CASCADE` hacia `user_beers` y `users`, más índices de soporte. Sin comentarios `--` pegados a sentencias ejecutables.
   - Registrada en `sqlFiles` de `backend/src/scripts/applySqlMigrations.ts` y declarada en `backend/src/db/schema.ts`.

## Consulta SQL del Feed (Últimas 5 por persona, sin N+1)
- Usar `inArray(schema.userBeers.userId, authorIds)` y ventana `ROW_NUMBER() OVER (PARTITION BY ub.user_id ORDER BY ub.registered_at DESC, ub.id DESC) <= 5` (o selección ordenada por `(user_id, registered_at DESC, id DESC)` acotando a 5 por `user_id` en CTE/subquery SQL para compatibilidad 100 % entre Neon y PGlite), ordenado globalmente por `registered_at DESC, id DESC` (máx. 100).
- Con los `postIds` resultantes, lanzar en paralelo:
  1. `buildUserSummaryMap(authorIds)`
  2. Agregación de likes (`COUNT(*)::int` y `BOOL_OR(user_id = viewerId)`) agrupado por `user_beer_id`.
  3. Agregación de comentarios (`COUNT(*)::int`) agrupado por `user_beer_id`.

## Endpoints HTTP (`backend/src/routes/friends.ts`, bajo `requireAuth` + `requireLegalAccepted`)
- `GET /api/friends/feed`: `{ posts: FriendFeedPost[] }` (con `tastingNotes`, `likesCount`, `likedByMe`, `commentsCount`, `isOwnPost`).
- `POST /api/friends/feed/:userBeerId/like`: toggle idempotente (`400` UUID inválido, `404` no existe, `403` si no es `self` ni amigo `accepted`, `429` rate limit `feed_like` 60/min) + push al dueño si `liked && post.userId !== viewerId`. Devuelve `{ userBeerId, liked, likesCount }`.
- `GET /api/friends/feed/:userBeerId/comments`: lista comentarios en orden `created_at ASC, id ASC` con `user`, `canDelete` (`comment.userId === viewerId || post.userId === viewerId`) y `totalCount`.
- `POST /api/friends/feed/:userBeerId/comments`: valida `body` (1..280 tras trim), rate limit `feed_comment` (10/min, 60/h), inserta comentario + push al dueño si `post.userId !== viewerId`. Devuelve `201` `{ comment, commentsCount }`.
- `DELETE /api/friends/feed/:userBeerId/comments/:commentId`: solo autor del comentario o dueño de la publicación (`403` a terceros). Devuelve `200` `{ ok: true, commentId, commentsCount }`.
- `GET /api/users/:id/stats`: `400` UUID inválido, `404` usuario inexistente, `403` si no es `self` ni amigo `accepted`, `200` `getUserStatsSummary(db, targetUserId)`.

## Arquitectura UI Frontend
- **`app/src/components/CollectorStatsSection.tsx`**: extraído de `app/src/app/profile.tsx` y reutilizado en `profile.tsx` y `app/src/app/friend/[id].tsx` (cargado en paralelo con `getUserProfile`, tolerando `403` silenciosamente).
- **`app/src/components/PostCommentsModal.tsx`**: lista de comentarios, formulario (máx. 280 chars con contador), borrado condicional con `showConfirm` y sincronización de `commentsCount`.
- **`app/src/app/(tabs)/friends.tsx`**: sub-pestaña `"Publicaciones"`, sin prefijo `"Última subida · "`, muestra `tastingNotes` en tarjeta y zoom, barra con corazón optimista (rollback ante error) y botón de comentarios que abre `PostCommentsModal`.
