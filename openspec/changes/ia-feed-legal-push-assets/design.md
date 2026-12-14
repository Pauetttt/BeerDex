# Diseño Técnico — ia-feed-legal-push-assets

## Decisiones confirmadas
1. **Pestañas en Amigos:** Mantener 3 pestañas (`Amigos | Feed | Solicitudes`) con sub-filtros en `Feed`: `Últimas subidas` *(por defecto)* y `Hitos y Brindis`.
2. **Privacidad en el Feed:** Toda cerveza registrada aparece como última subida visible únicamente para amigos con estado `accepted`.
3. **Titularidad legal:** Responsable `Equipo BeerDex`, contacto `beerdexoficial@gmail.com`, jurisdicción **España / UE (RGPD y LOPDGDD)**, versión inicial `2026-04-v1`.
4. **Canal Push:** Web Push PWA (`VAPID`) con detección real de `Notification.permission` + `pushManager.getSubscription()` e instrucciones para iOS 16.4+ PWA.
5. **Cartas 3D (Fase 5):** 1 imagen por estilo de carta (19 en total, reutilizada en anverso y reverso).

## Arquitectura por componente
- **BD (`0011_legal_and_feed.sql`):**
  - `users`: columnas `accepted_legal_version VARCHAR(32)`, `accepted_legal_at TIMESTAMPTZ`, `is_adult_confirmed BOOLEAN NOT NULL DEFAULT false`.
  - `user_beers`: índice `user_beers_user_registered_idx ON (user_id, registered_at DESC, id DESC)`.
- **Backend:**
  - `backend/src/config/legalPolicies.ts`: versión y documentos estructurados (Privacidad, Términos/+18, Seguridad).
  - `backend/src/middleware/legalMiddleware.ts`: `requireLegalAccepted` → `451` si falta versión actual o `+18`.
  - `backend/src/routes/legal.ts` (o dentro de `me.ts`/`app.ts`): `GET /api/legal/policies` público; `POST /api/me/accept-legal` autenticado.
  - `backend/src/routes/friends.ts`: `GET /api/friends/feed` usando `DISTINCT ON (ub.user_id)` sobre `getAcceptedFriendIds`.
  - `backend/src/routes/beerdex.ts`: eliminar 2.ª llamada IA en `register`; enviar push `¡${actorUsername} ha registrado una nueva cerveza!` con `url: '/friends?tab=feed'` usando `sendPushToUsers` con timeout acotado.
  - `backend/src/services/pushService.ts`: añadir timeout defensivo por entrega y `setPushSenderForTest`.
- **Frontend:**
  - `app/src/app/legal.tsx`: visor público de políticas con 3 pestañas.
  - `app/src/components/LegalAcceptanceGate.tsx`: modal no descartable en `_layout.tsx` para cuentas sin aceptación.
  - `app/src/app/auth/register.tsx` y `login.tsx`: checkbox obligatorio en registro y enlaces a `/legal`.
  - `app/src/app/(tabs)/friends.tsx`: pestaña `Feed` con sub-filtros, tarjetas de última subida + modal de zoom + deep-link `?tab=feed` + banner discreto de activación Push.
  - `app/src/app/profile.tsx`: tarjeta de políticas aceptadas + fix del estado real de suscripción Push del dispositivo.
  - `app/public/sw.js`: `beerdex-pwa-v23` preservando query strings en `sanitizeNotificationUrl`.
