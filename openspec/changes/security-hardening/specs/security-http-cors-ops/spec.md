# Spec Delta

## Purpose
Endurecer la configuración HTTP/CORS del servidor, garantizar el comportamiento fail-closed del envío de correos de recuperación sin exponer códigos en logs, actualizar dependencias con CVEs conocidos y formalizar la rotación de credenciales operativas.

## ADDED Requirements

### Requirement: Política CORS estricta sin comodín con credenciales
El servidor Express SHALL prohibir la combinación de origen abierto (`*`) junto con `credentials: true` y SHALL configurar orígenes explícitos permitidos en producción y en `cloudflare.config.ts`.

#### Scenario: Petición cross-origin cuando FRONTEND_URL es comodín en producción
- **WHEN** una petición incluye cabecera `Origin` de un dominio externo y `FRONTEND_URL` es `*`
- **THEN** el servidor nunca responde con `Access-Control-Allow-Credentials: true` reflejando un origen arbitrario, y en `NODE_ENV=production` solo autoriza orígenes explícitamente listados en `FRONTEND_URL`

### Requirement: Correos de recuperación fail-closed sin fuga en logs de producción
El servicio `sendPasswordRecoveryEmail` SHALL fallar cerrado con HTTP `503` cuando `NODE_ENV=production` y no exista ningún proveedor de correo (Gmail SMTP ni Resend) configurado, y SHALL NOT imprimir el `resetCode` en logs de producción.

#### Scenario: Solicitud de recuperación sin proveedor de correo en producción
- **WHEN** se ejecuta `POST /api/auth/forgot-password` con `NODE_ENV=production` y sin credenciales de Gmail ni Resend
- **THEN** `sendPasswordRecoveryEmail` lanza `HttpError(503)` y no escribe ningún código de recuperación en `stdout`/`stderr`

### Requirement: Dependencias libres de vulnerabilidades críticas y altas
Los manifiestos `package.json` y lockfiles de raíz, `backend/` y `app/` SHALL actualizar `drizzle-orm`, `zod`, `cross-spawn`, `node-forge` y `ws` a versiones parcheadas manteniendo el 100% de la suite de pruebas y compilación en verde.

#### Scenario: Verificación de auditoría de paquetes tras actualización
- **WHEN** se ejecuta `npm audit --omit=dev` en `backend/` y `app/` y `npm audit` en raíz tras completar la Ola 5
- **THEN** las vulnerabilidades críticas y altas reportadas en `drizzle-orm`, `zod`, `cross-spawn`, `node-forge` y `ws` quedan resueltas y pasan `test:backend`, `typecheck` y `build:web`
