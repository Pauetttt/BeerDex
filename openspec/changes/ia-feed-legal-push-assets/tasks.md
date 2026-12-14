# Tareas — ia-feed-legal-push-assets

## Fase 1 — Fix IA en registro
- [x] Eliminar la 2.ª llamada a `verifyBeerFrameWithGemini` en `POST /api/beers/register` (`backend/src/routes/beerdex.ts`).
- [x] Actualizar `backend/tests/anticheat.test.ts` y `backend/tests/api.test.ts` para verificar 1 sola invocación IA en `verify-scan → register` con foto distinta.

## Fase 2 — Políticas legales y aceptación obligatoria
- [x] Crear migración `backend/drizzle/0011_legal_and_feed.sql` y actualizar `schema.ts`, `applySqlMigrations.ts` y arranque PGlite.
- [x] Crear `backend/src/config/legalPolicies.ts` y `backend/src/middleware/legalMiddleware.ts`.
- [x] Implementar `GET /api/legal/policies`, `POST /api/me/accept-legal`, requisitos en `POST /api/auth/register*` y campos legales en `profileService.ts`.
- [x] Aplicar `requireLegalAccepted` en rutas funcionales manteniendo accesibles `/api/auth/*`, `/api/legal/*`, `GET /api/me`, `POST /api/me/accept-legal` y `DELETE /api/me`.
- [x] Crear `app/src/app/legal.tsx` y `app/src/components/LegalAcceptanceGate.tsx`; actualizar `_layout.tsx`, `register.tsx`, `login.tsx` y `profile.tsx`.
- [x] Añadir pruebas en Vitest (`backend/tests/legal.test.ts`) y actualizar helpers de tests existentes.

## Fase 3 — Feed de Amigos (última publicación)
- [x] Implementar `GET /api/friends/feed` en `backend/src/routes/friends.ts` con `DISTINCT ON (ub.user_id)` sobre amigos `accepted`.
- [x] Añadir tipos y cliente en `app/src/types/api.ts` y `app/src/services/api.ts`.
- [x] Actualizar `app/src/app/(tabs)/friends.tsx` con pestaña `Feed`, sub-filtros `Últimas subidas` / `Hitos y Brindis`, tarjeta con foto + zoom + marca + nombre + valoración y soporte `?tab=feed`.
- [x] Añadir pruebas Vitest (`backend/tests/friends-feed.test.ts`).

## Fase 4 — Notificaciones Push al subir cerveza
- [x] Añadir `setPushSenderForTest` y timeout defensivo en `backend/src/services/pushService.ts`.
- [x] Disparar `sendPushToUsers` en `POST /api/beers/register` con `¡<username> ha registrado una nueva cerveza!` y `url: '/friends?tab=feed'` (nunca en `idempotentReplay`).
- [x] Exponer `pushSubscriptionsCount` en `profileService.ts`, corregir estado real en `app/src/app/profile.tsx` (incl. guía iOS PWA) y añadir banner descartable en `friends.tsx`.
- [x] Actualizar `app/public/sw.js` (`beerdex-pwa-v23`) preservando query strings en `sanitizeNotificationUrl`.
- [x] Añadir pruebas Vitest (`backend/tests/push-register.test.ts`).

## Fase 5 — Guía de prompts NANO BANANA 3
- [x] Redactar `docs/GUIA_PROMPTS_NANO_BANANA_3.md` con Biblia de Estilo, especificaciones técnicas, piloto de 4 prompts y los 100 prompts completos (16 reliquias, 20 marcos, 19 cartas 3D, 45 iconos).
- [ ] Integrar los 100 assets generados por el usuario (registrar 7 marcos nuevos en `ProfileIcon.tsx` y texturas de 19 cartas 3D en `BeerCard.tsx`/`profile.tsx`/`shop.tsx`) cuando estén listos.
