# Spec Delta

## Purpose
Endurecer la autenticación, gestión de sesiones y protección contra fuerza bruta en backend y cliente Web mediante secretos JWT fail-closed, algoritmo HS256 fijado, rate limiting persistente en PostgreSQL, rotación atómica de tokens y cookie HttpOnly same-origin en Web.

## ADDED Requirements

### Requirement: Secretos JWT obligatorios en producción y algoritmo HS256 fijado
El backend SHALL rechazar el uso de secretos JWT por defecto o débiles cuando `NODE_ENV=production` y SHALL fijar explícitamente `HS256` en todas las operaciones `jwt.sign` y `jwt.verify`.

#### Scenario: Arranque o firma sin secretos JWT en producción
- **WHEN** `NODE_ENV=production` y `JWT_SECRET` o `JWT_REFRESH_SECRET` no están definidos, tienen menos de 32 caracteres o contienen `dev_beerdex` / `change_me`
- **THEN** `env.jwtSecret` / `env.jwtRefreshSecret` lanzan un error fatal en lugar de usar los secretos de desarrollo

#### Scenario: Verificación de JWT con algoritmo distinto de HS256
- **WHEN** un cliente envía un JWT firmado con un algoritmo distinto de `HS256` a `requireAuth`, `POST /api/auth/refresh` o `peekScanVerificationToken`
- **THEN** la verificación falla y devuelve HTTP `401` (o `{ valid: false }` en scan tokens)

### Requirement: Rate limiting persistente anti-spoofing en endpoints sensibles
El backend SHALL proteger los endpoints de autenticación, cambio/borrado de cuenta y sugerencias mediante `assertDbRateLimit` persistente en PostgreSQL y `extractClientIpKey(req)`, sin confiar en cabeceras falsificables `cf-connecting-ip` en despliegues Vercel.

#### Scenario: Fuerza bruta con rotación de cabecera CF-Connecting-IP en Vercel
- **WHEN** un atacante envía múltiples peticiones a `POST /api/auth/login`, `POST /api/auth/forgot-password` o `POST /api/auth/reset-password` cambiando `CF-Connecting-IP` en cada solicitud
- **THEN** el backend ignora `cf-connecting-ip` fuera de Cloudflare Workers, aplica el límite persistente en PostgreSQL por IP real y por cuenta, y bloquea con HTTP `429`

#### Scenario: Rate limit en refresh, cambio/borrado de contraseña y sugerencias
- **WHEN** un usuario supera los límites configurados en `POST /api/auth/refresh`, `PATCH /api/me/password`, `DELETE /api/me` o `POST /api/beers/suggestions`
- **THEN** el backend rechaza la solicitud con HTTP `429` antes de ejecutar la operación

### Requirement: Rotación atómica de refresh tokens y códigos de recuperación
Los endpoints `POST /api/auth/refresh`, `POST /api/auth/forgot-password` y `POST /api/auth/reset-password` SHALL consumir tokens y códigos en una única sentencia `UPDATE ... WHERE ... RETURNING` atómica e invalidar códigos de recuperación previos al emitir uno nuevo.

#### Scenario: Dos peticiones concurrentes con el mismo refreshToken
- **WHEN** dos solicitudes simultáneas invocan `POST /api/auth/refresh` con el mismo `refreshToken` válido
- **THEN** exactamente una revoca la fila y emite nuevos tokens (`200`), mientras la segunda recibe HTTP `401`

#### Scenario: Nuevo código de recuperación revoca códigos anteriores
- **WHEN** se solicita un nuevo código en `POST /api/auth/forgot-password` para un usuario que ya tenía un código activo sin usar
- **THEN** los códigos previos de ese usuario se marcan como usados y el consumo en `POST /api/auth/reset-password` se realiza de forma atómica

### Requirement: Sesión Web con refreshToken en cookie HttpOnly same-origin y accessToken en memoria
En plataforma Web, la PWA SHALL enrutar `/api/:path*` sobre el mismo origen mediante rewrite en `app/vercel.json`, almacenar el `refreshToken` exclusivamente en una cookie `HttpOnly; Secure; SameSite=Lax` y mantener el `accessToken` solo en memoria RAM, conservando soporte de body `refreshToken` para clientes nativos Expo.

#### Scenario: Login y renovación de sesión en navegador Web
- **WHEN** un usuario inicia sesión o recarga la PWA en navegador Web enviando `X-Auth-Transport: cookie`
- **THEN** el backend establece la cookie `beerdex_refresh` (`HttpOnly; Secure; SameSite=Lax; Path=/api/auth`), el cliente Web no guarda JWTs en `window.localStorage` y renueva el `accessToken` en memoria vía `/api/auth/refresh` con `credentials: 'include'`

#### Scenario: Compatibilidad con apps nativas Expo
- **WHEN** un cliente nativo Android/iOS inicia sesión o renueva sesión sin cabecera de transporte cookie
- **THEN** el backend continúa devolviendo y aceptando `refreshToken` en el cuerpo JSON para almacenamiento en `expo-secure-store`
