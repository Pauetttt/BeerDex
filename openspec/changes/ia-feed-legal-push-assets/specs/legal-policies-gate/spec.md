# legal-policies-gate Specification

## ADDED Requirements

### Requirement: Políticas legales consultables y aceptación obligatoria
El backend SHALL publicar las políticas vigentes en `GET /api/legal/policies` (Privacidad, Términos/+18 y Seguridad), exigir aceptación explícita durante el registro y bloquear con HTTP `451` cualquier ruta funcional autenticada mientras `accepted_legal_version` no coincida con `CURRENT_LEGAL_VERSION` o `is_adult_confirmed` sea `false`.

#### Scenario: Cuenta existente sin políticas aceptadas
- **WHEN** un usuario autenticado con `accepted_legal_version = NULL` accede a `/api/beerdex` o `/api/friends`
- **THEN** el backend responde HTTP `451` con `legalAcceptanceRequired: true`, mientras permite `GET /api/me`, `POST /api/me/accept-legal`, `DELETE /api/me` y `GET /api/legal/policies`
