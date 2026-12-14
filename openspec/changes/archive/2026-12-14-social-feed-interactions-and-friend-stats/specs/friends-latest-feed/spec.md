# Delta Specification: friends-latest-feed

## REMOVED Requirements

### Requirement: Feed de última publicación de amigos aceptados
**Reason**: Reemplazado por el feed social de hasta 5 publicaciones por persona (incluyendo publicaciones propias) con likes, comentarios y notas de cata.
**Migration**: `GET /api/friends/feed` mantiene la ruta pero devuelve hasta 5 publicaciones por persona y los nuevos campos sociales (`likesCount`, `likedByMe`, `commentsCount`, `isOwnPost`).

## ADDED Requirements

### Requirement: Feed social de últimas 5 publicaciones por persona
El backend SHALL exponer `GET /api/friends/feed` devolviendo hasta las últimas 5 cervezas registradas en `user_beers` (`POST /api/beers/register`) de cada persona del círculo social (el propio usuario y cada amigo con amistad `accepted`), ordenadas globalmente de más reciente a más antigua (`registered_at DESC, id DESC`). Cada publicación SHALL incluir valoración, nombre de cerveza, formato, estilo, ABV, marca, imagen subida, nota de cata (`tastingNotes`), contadores sociales (`likesCount`, `commentsCount`), indicador `likedByMe` e indicador `isOwnPost`. Los escaneos de misiones de Taberna (`POST /api/tabernas/:id/scan`) SHALL NOT aparecer en este feed.

#### Scenario: Se muestran hasta 5 publicaciones por persona sin sobrescribirse
- **WHEN** un amigo `accepted` registra 6 cervezas distintas y el propio usuario registra 2 cervezas
- **THEN** `GET /api/friends/feed` devuelve exactamente las 5 más recientes del amigo y las 2 del usuario (7 en total), ordenadas por `registered_at DESC, id DESC`, excluyendo la 6.ª más antigua del amigo y excluyendo usuarios `pending`/`rejected`/desconocidos y escaneos de Taberna

### Requirement: Corazones (likes) con notificación push
El backend SHALL exponer `POST /api/friends/feed/:userBeerId/like` para alternar el corazón del usuario autenticado sobre una publicación accesible (`self` o amigo `accepted`), con rate limiting persistente (`feed_like`). Cuando el resultado sea `liked: true` sobre la publicación de un amigo (`post.userId !== req.userId`), el backend SHALL enviar una notificación Web Push al dueño de la publicación (`¡A <username> le ha gustado tu cerveza!`, `url: '/friends?tab=feed'`).

#### Scenario: Toggle de corazón y push solo al dar like a un amigo
- **WHEN** un amigo `accepted` da corazón a la publicación de otro usuario y luego lo quita
- **THEN** la primera llamada responde `200` `{ liked: true, likesCount: 1 }` y envía 1 push al dueño; la segunda responde `200` `{ liked: false, likesCount: 0 }` sin enviar push
- **AND WHEN** el usuario da corazón a su propia publicación
- **THEN** responde `200` `{ liked: true, likesCount: 1 }` sin enviarse auto-notificación push

#### Scenario: Bloqueo IDOR a no amigos
- **WHEN** un usuario sin amistad `accepted` llama a `POST /api/friends/feed/:userBeerId/like`
- **THEN** el backend responde HTTP `403`

### Requirement: Comentarios en publicaciones (incluidas las propias) con notificación push
El backend SHALL exponer `GET /api/friends/feed/:userBeerId/comments`, `POST /api/friends/feed/:userBeerId/comments` y `DELETE /api/friends/feed/:userBeerId/comments/:commentId` para publicaciones accesibles (`self` o amigo `accepted`). Los comentarios SHALL validar entre 1 y 280 caracteres tras trim y aplicar rate limiting persistente (`feed_comment`). Al publicar un comentario en una publicación de un amigo (`post.userId !== req.userId`), el backend SHALL enviar una notificación Web Push al dueño (`¡<username> ha comentado en tu publicación!`, `url: '/friends?tab=feed'`). El borrado SHALL permitirse únicamente al autor del comentario o al dueño de la publicación.

#### Scenario: Comentar en publicación de amigo (con push) y en publicación propia (sin auto-push)
- **WHEN** un amigo `accepted` comenta en una publicación ajena
- **THEN** responde `201` con el comentario (`canDelete: true`) y `commentsCount`, y envía 1 push al dueño de la publicación
- **AND WHEN** el dueño comenta en su propia publicación
- **THEN** responde `201` con el comentario (`canDelete: true`) y no envía auto-push

#### Scenario: Borrado autorizado vs prohibido y cascada
- **WHEN** el autor del comentario o el dueño del post borra el comentario
- **THEN** responde `200` con `commentsCount` actualizado
- **AND WHEN** otro tercero intenta borrarlo
- **THEN** responde `403`
