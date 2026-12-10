# Documento funcional: Consolidación, Antitrampas, Catálogo 100 Marcas y Escalado (Fase 3)

> **Propósito:** Especificar de forma integral las mejoras de infraestructura, resiliencia PWA, verificación antitrampas con IA y las ampliaciones funcionales planificadas para el crecimiento de BeerDex (catálogo de **100 marcas / 679 cervezas**, verificación adaptativa por riesgo, modo lectura offline, dominio propio y empaquetado nativo).

---

## 1. Resumen Ejecutivo

Tras completar la **Fase 2** (Chapas, 100 logros, La Bodega, cosméticos y reliquias) y el módulo multijugador **Tabernas** (logros 101–110 y minijuegos mensuales), la evolución de BeerDex se centra en cuatro ejes clave:

1. **Disponibilidad real en España los fines de semana:** evitar las caídas provocadas por bloqueos de rangos IP compartidos de Cloudflare (`188.114.96.x` / `188.114.97.x`) durante jornadas deportivas mediante despliegue en **Vercel** y tolerancia a mala cobertura en bares/terrazas.
2. **Sostenibilidad de la verificación IA a coste \$0:** minimizar tokens por verificación, usar cascada automática entre capas gratuitas (**Google AI Studio + Cloudflare Workers AI**) y disuadir intentos repetidos de trampa con una **penalización persistente de 1 hora tras 5 fallos seguidos**.
3. **Ampliación del catálogo oficial (de 41 a 100 marcas):** ampliar hasta **100 marcas y 679 cervezas** cubriendo cerveceras muy frecuentes en supermercados (incluidas *Steinburg* de Mercadona y *Argus* de Lidl) y hostelería española e internacional, reforzando estilos menos poblados (*Trigo*, *IPA*, *Negra*) y países clave.
4. **Madurez de producto:** verificación IA adaptativa por riesgo (multiplicador ×3 a ×5 en cuota gratuita), modo lectura sin conexión, dominio propio y compilación nativa con Expo EAS.

---

## 2. Bloque 1 — Ya implementado y desplegado en producción (Estado Base)

Este bloque recoge la base implementada en el repositorio, verificada con **31/31 tests** y desplegada en Vercel.

### 2.1. Infraestructura en Vercel (sin bloqueos de LaLiga en España)

| Componente | URL en producción | Stack y papel |
|---|---|---|
| **Frontend PWA** | `https://beerdex-app-sigma.vercel.app` | Expo Router Web (`app/dist/`), Service Worker `beerdex-pwa-v17` (`app/public/sw.js`). |
| **Backend API** | `https://beerdex-api.vercel.app` | Express + Drizzle ORM sobre Vercel Functions (Fluid Compute), Neon PostgreSQL y Vercel Blob. |
| **Healthcheck** | `GET /api/health` | Reporta `driver`, `storage` y estado de `antiCheat` (`gemini+workers-ai`, `gemini`, `workers-ai` o `disabled`). |

**Variables de entorno para activar la cascada gratuita de IA en `beerdex-api` (Vercel):**

| Variable | Uso | Notas |
|---|---|---|
| `GEMINI_API_KEY` | Proveedor 1 (Google AI Studio) | Modelo por defecto `gemini-2.5-flash`. |
| `CLOUDFLARE_ACCOUNT_ID` | Proveedor 2/3 (Workers AI REST) | ID de cuenta Cloudflare (`f8942e72520ed05bb0feda16350d950a`). |
| `CLOUDFLARE_API_TOKEN` | Proveedor 2/3 (Workers AI REST) | Token con permiso `Workers AI` (10.000 Neurons/día gratis). |
| `WORKERS_AI_VISION_MODEL` | Opcional | Por defecto `@cf/google/gemma-4-26b-a4b-it`. |
| `ANTI_CHEAT_STRICT` | Modo estricto (`true` / `false`) | Con `true` bloquea con `503` si ningún proveedor IA responde. |

### 2.2. Resiliencia PWA y sesiones ante mala cobertura

- **Service Worker (`app/public/sw.js`, versión `beerdex-pwa-v17`):**
  - Las peticiones `navigate` usan `AbortController` con timeout de **3.500 ms** (`NAVIGATE_TIMEOUT_MS`). Si el servidor no responde a tiempo o no hay red, cae inmediatamente a caché local (`/`) o muestra una pantalla HTML oscura (`#0C0908`, `HTTP 503`) con botón **«Reintentar»**, eliminando bloqueos de pantalla negra/blanca durante minutos.
  - Protección `.catch(() => cached || Response.error())` en `/assets/` y `/_expo/static/`.
- **Cliente HTTP (`app/src/services/api.ts`):**
  - Timeouts explícitos mediante `fetchWithTimeout`: **12.000 ms** por defecto, **25.000 ms** en `verifyScan`, `registerBeer` y `tabernasApi.scan`, y **10.000 ms** en `performRefresh`.
  - Conversión de timeouts/errores de red en `ApiError(0, ..., { networkError: true })` identificado por `isNetworkOrServerError()`.
  - `performRefresh()` **solo** borra tokens (`clearTokens()`) y dispara `onUnauthorizedCallback` ante respuestas `401` o `403` (o ausencia de `refreshToken`). Ante `5xx`, timeouts o caídas de red, conserva las credenciales locales.
- **Arranque de sesión (`app/src/context/AuthContext.tsx` y `app/src/app/index.tsx`):**
  - Si `/api/me` falla en el arranque por error de red/servidor, no cierra sesión: expone `startupError` y `retryStartup()`, mostrando en `/` una tarjeta con el emblema de BeerDex, el mensaje de error y botón **«Reintentar»**.

### 2.3. Optimización de verificación IA y cascada de proveedores

- **Compresión del fotograma antitrampas a 448 px:**
  - En web (`app/src/components/WebBarcodeScanner.web.tsx`): `captureFullFrameBase64` captura a máximo **448 px** y calidad JPEG **0.55** (antes `768 px / 0.78`).
  - En móvil nativo (`app/src/utils/imageCompress.ts`): `compressAntiCheatFrame` redimensiona con `ImageManipulator` a **448 px** / JPEG **0.55** tanto en `app/src/app/scan.tsx` como en `app/src/components/TabernaQuickScannerModal.tsx`.
  - La foto personal de colección (`compressBeerPhoto`) mantiene **600 px / 0.7** sin pérdida visual.
- **Prompt y salida JSON mínimos (`backend/src/services/antiCheatService.ts`):**
  - Prompt reducido en inglés (~90 tokens) que exige únicamente `{"s":boolean,"t":"botella"|"lata"|"litrona"|"caja"|"pack"|"pantalla"|"papel_plano"|"otro"}` con `maxOutputTokens: 40` (Gemini) y `max_completion_tokens: 40` (Workers AI), evitando que la IA redacte explicaciones largas (`motivo` lo genera el backend en español).
  - `parseGeminiAntiCheatResponse()` mantiene compatibilidad con tanto formato compacto (`s`, `t`) como formato legado (`es_pantalla`, `tipo_detectado`, `confianza`, `motivo`).
- **Cascada real entre proveedores (`verifyBeerFrameWithGemini`):**
  1. Google AI Studio REST (`env.gemini.apiKey`, timeout 7 s).
  2. Cloudflare Workers AI binding nativo (`getAiBinding()`).
  3. Cloudflare Workers AI REST (`env.workersAi.accountId` + `env.workersAi.apiToken`, timeout 10 s).
  - Si un proveedor devuelve error o `429` por cuota agotada, registra el evento y pasa automáticamente al siguiente.
- **Ahorro de llamadas en Tabernas (`backend/src/services/tabernaMissionEngine.ts` y `backend/src/routes/tabernas.ts`):**
  - Orden estricto en `scanForTaberna`:
    1. Membresía (`403`).
    2. Penalización antitrampas activa (`429`, **0 llamadas IA**).
    3. Validación EAN y búsqueda en catálogo (`400`/`404`, **0 llamadas IA**).
    4. Misión completada o cerveza ya aportada por el usuario en `taberna_contributions` (**0 llamadas IA**).
    5. Solo si llega hasta aquí sin `scanVerificationToken` válido y con `frameBase64`, invoca a la IA.
  - Cuando resuelve con `needs_variety_confirm`, emite `scanVerificationToken` para que confirmar la variedad en el paso siguiente consuma **0 llamadas adicionales**.

### 2.4. Penalización persistente (5 intentos falsos seguidos → 1 hora)

- **Modelo de datos (`backend/src/db/schema.ts` + `backend/drizzle/0006_anti_cheat_penalty.sql`):**
  - `users.anti_cheat_consecutive_fails`: `integer DEFAULT 0 NOT NULL`.
  - `users.anti_cheat_blocked_until`: `timestamp with time zone` nullable.
- **Reglas de negocio (`antiCheatService.ts`, `routes/beerdex.ts`, `tabernaMissionEngine.ts`):**
  - **Intentos 1 a 4 bloqueados por pantalla/papel:** incrementan atómicamente `anti_cheat_consecutive_fails` y devuelven **HTTP 422** con `consecutiveFails`, `maxConsecutiveFails: 5` y `remainingAttempts`.
  - **Reinicio de racha:** cualquier verificación física real (`!antiCheat.skipped && antiCheat.allowed`) devuelve `anti_cheat_consecutive_fails` a `0`.
  - **5.º intento falso seguido:** fija `anti_cheat_blocked_until = NOW() + 1 hora`, reinicia `anti_cheat_consecutive_fails = 0` y responde **HTTP 429** (`antiCheatPenaltyActive: true`, `blockedUntil`, `retryAfterSeconds`).
  - **Durante la hora de bloqueo:** `assertNotAntiCheatPenalized` rechaza con **HTTP 429** antes de cualquier consulta de IA en:
    - `GET /api/beers/barcode/:code`
    - `POST /api/beers/verify-scan`
    - `POST /api/beers/register` (incluso si el usuario traía un `scanVerificationToken` previo o sube foto sin token)
    - `POST /api/tabernas/:id/scan`
- **Experiencia de usuario (`scan.tsx` y `TabernaQuickScannerModal.tsx`):**
  - En intentos 1–4 muestra aviso visible *"Intento falso X/5 — al 5.º seguido se bloqueará el registro durante 1 hora"*.
  - En estado 429 muestra icono de candado, badge `REGISTRO BLOQUEADO (1 HORA)` y el tiempo restante devuelto por el backend.

---

## 3. Bloque 2 — Ampliación del Catálogo Oficial *(Completada: de 41 a 100 marcas / 679 cervezas)*

### 3.1. Criterios de selección, ampliación a 100 marcas y auditoría 1×1
Partiendo de las **41 marcas** y **473 cervezas** iniciales, el catálogo se amplió primero a **71 marcas / 583 cervezas** (+30 marcas / +110 cervezas) y posteriormente a **100 marcas** y **679 cervezas** (+29 marcas / +96 cervezas, incluidas *Steinburg* de Mercadona y *Argus* de Lidl), alcanzando **1.847 códigos únicos** (679 principales EAN-13 + 1.168 códigos extra/multipack verificados sin colisiones). Las marcas nuevas se eligieron para:
- Cubrir huecos evidentes en supermercados, bares y cartas cerveceras de España (evitando duplicar marcas o submarcas ya presentes).
- Aumentar la densidad de estilos menos representados (**Trigo**, **IPA**, **Negra** y **Alta graduación ≥7,0°**).
- Reforzar países con logros geográficos activos (*Alemania*, *Bélgica*, *Reino Unido/Irlanda*, *México*, *Japón*) y añadir nuevos países al pasaporte (*Francia*, *Argentina*, *China*).

### 3.2. Listado completo de las 30 marcas nuevas

| # | Marca | País / Región | Variedades principales sugeridas | Estilos que refuerza |
|---|---|---|---|---|
| 1 | **Buckler** | España / Países Bajos | 0,0 Clásica, 0,0 Negra, 0,0 Radler | 0,0%, Negra |
| 2 | **Rosa Blanca** | España (Mallorca) | Hoppy Lager | Lager |
| 3 | **18/70** | España (País Vasco) | La Rubia, La Tostada, La IPA | Lager, Tostada, IPA |
| 4 | **DouGall's** | España (Cantabria) | 942, IPA 4, Leyenda, Session Stout | IPA, Tostada, Negra |
| 5 | **Arriaca** | España (Guadalajara) | Rubia, IPA, Trigo, Porter, Sin Gluten | IPA, Trigo, Negra |
| 6 | **La Cibeles** | España (Madrid) | Rubia, IPA, Morena, Imperial IPA, Castaña | IPA, Tostada, Negra |
| 7 | **Tyris** | España (Valencia) | Original, IPA, Amor Amargo, VIPA | Lager, IPA |
| 8 | **Grimbergen** | Bélgica | Blonde, Double-Ambrée, Blanche, Optimo Bruno | Tostada, Trigo, Alta grad. |
| 9 | **Hoegaarden** | Bélgica | Witbier Original, Rosée, 0,0 | Trigo, 0,0% |
| 10 | **Chimay** | Bélgica | Bleue (Azul), Rouge (Roja), Triple (Blanca), Dorée | Tostada, Negra, Alta grad. |
| 11 | **Duvel** | Bélgica | Original 8,5°, 6,66, Tripel Hop Citra | Lager, IPA, Alta grad. |
| 12 | **La Chouffe** | Bélgica | Blonde, Mc Chouffe, Cherry Chouffe, Houblon IPA | Tostada, IPA, Alta grad. |
| 13 | **Erdinger** | Alemania | Weißbier, Dunkel, Alkoholfrei, Pikantus | Trigo, Negra, 0,0%, Alta grad. |
| 14 | **Weihenstephaner** | Alemania | Hefeweissbier, Vitus, Korbinian, Original Helles | Trigo, Tostada, Alta grad. |
| 15 | **Warsteiner** | Alemania | Premium Pilsener, Herb, 0,0 | Lager, 0,0% |
| 16 | **Beck's** | Alemania | Original Pils, Gold, Blue 0,0 | Lager, 0,0% |
| 17 | **Birra Moretti** | Italia | L'Autentica, Filtrata a Freddo, La Rossa, Zero | Lager, Tostada, 0,0% |
| 18 | **Ichnusa** | Italia (Cerdeña) | Non Filtrata, Ambra Limpida, Anima Sarda | Lager |
| 19 | **1664 (Kronenbourg)** | Francia | 1664 Blanc, Original, Rosé, 0,0 | Trigo, Lager, 0,0% |
| 20 | **Grolsch** | Países Bajos | Premium Pilsner, 0,0 | Lager, 0,0% |
| 21 | **Murphy's** | Irlanda | Irish Stout, Irish Red | Negra, Tostada |
| 22 | **Fuller's** | Reino Unido | London Pride, ESB, Black Cab Stout, Honey Dew | Tostada, Negra |
| 23 | **Budweiser Budvar** | República Checa | Original Lager, Dark Lager, Nealko | Lager, Negra, 0,0% |
| 24 | **Founders** | Estados Unidos | All Day IPA, Centennial IPA, Dirty Bastard, KBS | IPA, Tostada, Negra, Alta grad. |
| 25 | **Lagunitas** | Estados Unidos | Lagunitas IPA, Daytime, Maximus | IPA, Alta grad. |
| 26 | **Blue Moon** | Estados Unidos | Belgian White, Light Sky | Trigo |
| 27 | **Sol** | México | Sol Original | Lager |
| 28 | **Quilmes** | Argentina | Clásica, Stout | Lager, Negra |
| 29 | **Kirin** | Japón | Kirin Ichiban | Lager |
| 30 | **Tsingtao** | China | Original Lager, Stout | Lager, Negra |

> **Bloque final a 100 marcas (+29 adicionales sobre las 71):** se incorporaron **Steinburg**, **Argus**, **Estrella del Sur**, **Skol**, **Basqueland**, **Affligem**, **Tripel Karmeliet**, **Pauwel Kwak**, **Westmalle**, **Rochefort**, **Lindemans**, **Hofbräu München**, **Augustiner**, **Spaten**, **Löwenbräu**, **Krombacher**, **Bitburger**, **Kilkenny**, **Samuel Smith**, **Kozel**, **Menabrea**, **Foster's**, **Sierra Nevada**, **Coors**, **Miller**, **Dos Equis**, **Cusqueña**, **Tiger** y **Singha** (descartando marca blanca Carrefour). En la auditoría 1×1 posterior sobre los 679 códigos principales y 1.168 extras se corrigieron 4 incidencias heredadas del catálogo inicial (intercambio Lata/Botellín en *Dorada Pilsen*, reubicación de `8410793026132` a *Estrella Damm Lata*, retirada de `5410228282587` en *Victoria Málaga* y de `8411327013567` en *Tropical*).

### 3.3. Detalle técnico de integración *(Completado y cargado en Neon)*
1. **Catálogo semilla (`backend/src/db/seedData.ts`):**
   - Definidas las **100 marcas** totales y **679** variedades (`format`: `'lata' | 'botellin' | 'litrona'`), elevando `TOTAL_SEEDED_BEERS` a **679**.
   - Todos los `barcode` y `extraBarcodes` (1.847 códigos en total) pasan validación EAN-13/EAN-8 sin duplicados y cada `shortHistory` cumple 120–150 caracteres.
2. **Resolución de códigos y prefijos (`backend/src/services/barcodeCatalog.ts` y `barcodeService.ts`):**
   - Añadidos prefijos GS1 en `GS1_PREFIX_TO_BRAND`, entradas en `EXTRA_BARCODE_TO_BEER_NAME` (1.168 códigos) y `BRAND_KEYWORDS` / `VARIETY_TOKENS` manteniendo la prioridad correcta (`Rosa Blanca` / `Estrella del Sur` antes que `Estrella Damm`; `Budweiser Budvar` antes que `Budweiser`) y evitando prefijos genéricos de supermercado (`8480000` / `4056489`).
   - Actualizado el mensaje 404 en `backend/src/routes/beerdex.ts` a «nuestras 100 marcas».
3. **Assets visuales (`app/assets/brands/` y `app/src/components/BrandLogo.tsx`):**
   - Generados y normalizados los **100 logos PNG 256×256** en `app/assets/brands/<slug>.png` y registrados en `BRAND_ASSETS` de `BrandLogo.tsx`.
4. **Ajuste de logros y títulos (`backend/src/db/fase2Seeds.ts` y `achievementEngine.ts`):**
   - Logro `#16` (`coleccion_absoluta`): `targetValue: 679`.
   - Logro `#26` (`dominio_total`): descripción y `targetValue` actualizados a `100`.
   - Logro `#32` (`code: 'embajador_de_las_41'` preservado para evitar `hasLegacyIdDrift`): actualizado a *Embajador de las 100* (`targetValue: 100`), junto con el título `#16` (*Soberano de las 100 Casas*).
   - **Retrocompatibilidad garantizada:** `seedDatabase()` y `achievementEngine.ts` preservan `unlocked = true` en `#16`, `#26` y `#32` para usuarios que ya los desbloquearon antes de la ampliación.

---

## 4. Bloque 3 — Verificación IA Adaptativa por Riesgo *(Implementada)*

El objetivo es multiplicar la capacidad gratuita diaria (de ~2.500–4.000 verificaciones/día a **10.000+ registros/día**) manteniendo el efecto disuasorio antitrampas.

### 4.1. Motor de decisión por riesgo (`decideAdaptiveAntiCheat` y `recordScanActivity`)

Al recibir un escaneo en `/beers/verify-scan` (o una subida manual en `/beers/register` sin `scanVerificationToken`), el backend decide si ejecuta verificación IA obligatoria (**100 %**) o muestreo (**25 %**):

| Perfil / Señal del evento | Política de verificación IA | Motivo |
|---|---|---|
| **Cuentas nuevas** (`totalUserBeers < 5`) | **100 % obligatoria** (`new_account`) | Evitar granjas de cuentas nuevas o prueba rápida de trampas. |
| **Ráfagas sospechosas** (`>= 2` verificaciones en los últimos `15 min`) | **100 % obligatoria** (`burst`) | Patrón típico de escaneo masivo desde buscador/pantalla. |
| **Periodo de vigilancia activa** (`anti_cheat_watch_until > NOW()`) | **100 % obligatoria** (`watch_active`) | Todo usuario que dispare un bloqueo 422/429 pasa a vigilancia de **14 días**. |
| **Misiones de Taberna** (`/tabernas/:id/scan`) | **100 % obligatoria** (`taberna`) | Protege el ranking competitivo y recompensas grupales. |
| **Subida manual / sin fotograma en vivo** | **100 % obligatoria** (`manual`) | Sin captura simultánea del escáner hay mayor riesgo de foto editada/pantalla. |
| **Usuario consolidado, historial limpio y ritmo normal** | **Muestreo aleatorio del 25 %** (`random_sample` / `trusted_skip`) | El usuario nunca sabe qué escaneo será auditado; si falla uno muestreado, suma fallo consecutivo y activa vigilancia 100 % durante 14 días. |

### 4.2. Cambios aplicados en modelo de datos (`0007_adaptive_anti_cheat.sql`) y entorno

- **Columnas añadidas en `users` (migración `0007_adaptive_anti_cheat.sql` ya aplicada en Neon):**
  - `anti_cheat_watch_until`: `timestamp with time zone` (se fija a `NOW() + 14 días` cuando ocurre un bloqueo 422 o penalización 429).
  - `last_scan_verified_at`: `timestamp with time zone` y `recent_scan_window_count`: `integer DEFAULT 0 NOT NULL` (para detectar ráfagas en 15 min sin consultas pesadas).
- **Configuración (`env.gemini.adaptive`):** activa por defecto en producción (`ANTI_CHEAT_ADAPTIVE` distinto de `'false'`) y controlable mediante hooks de test deterministas (`setAntiCheatAdaptiveForTest`, `setAntiCheatRandomForTest`).
- **Pendiente para iteración futura (opcional):** benchmark comparativo Gemma 4 vs Llama 3.2 11B Vision y evaluación de un 3.er proveedor gratuito (Groq / OpenRouter) una vez cargadas `GEMINI_API_KEY` y `CLOUDFLARE_API_TOKEN` en Vercel.

### 4.3. Impacto estimado en capacidad gratuita (\$0/mes)

| Nivel | Configuración | Coste efectivo / registro | Capacidad diaria gratis |
|---|---|---|---|
| **Original (previo)** | 100 % IA, foto 768 px / full nativo, JSON largo | ~10–15 Neurons | ~650–1.000 / día |
| **Actual (Bloque 1)** | 100 % IA, 448 px, JSON mínimo `{"s","t"}`, fix Tabernas + cascada | ~3–5 Neurons (Workers AI) | ~2.500–4.000 / día (+ cuota Gemini) |
| **Con Bloque 3 (Adaptativo)** | Muestreo 25 % en usuarios fiables + vigilancia 100 % por riesgo | ~1 Neuron efectivo | **~10.000+ / día** |

---

## 5. Bloque 4 — Modo Lectura Offline *(Implementado)*

Para que un usuario en un bar o sótano sin cobertura pueda consultar su colección sin quedarse bloqueado:

1. **Persistencia local (`app/src/services/offlineCache.ts`, `AsyncStorage`):**
   - Al recibir con éxito `GET /api/me` y `GET /api/beerdex`, guarda copia JSON (`beerdex_cache_me_v1` y `beerdex_cache_dex_v2_<userId>`) con timestamp `cachedAt`.
   - Limpia todas las cachés locales al ejecutar `logout()` o `handleForcedLogout()` (`clearOfflineCaches`).
2. **Comportamiento sin conexión (`AuthContext.tsx`, `GlobalHeader.tsx`, `beerdex.tsx`, `scan.tsx`, `shop.tsx`):**
   - Si en el arranque o al refrescar falla por red (`isNetworkOrServerError`), y existe snapshot local válido para los tokens guardados, la app entra en **modo solo lectura** (`offlineMode = true`) cargando la última BeerDex y perfil conocidos.
   - Muestra un banner en cabecera (`GlobalHeader.tsx`): *"Sin conexión · mostrando datos guardados"* con botón **«Reconectar»** (`refreshMe({ force: true })`).
   - Bloquea de forma segura las acciones de escritura en `scan.tsx` (tarjeta informativa con *«Comprobar conexión»*) y `shop.tsx` (alerta al intentar comprar/equipar), además de omitir el registro de flips en `beerdex.tsx` hasta recuperar conexión.

---

## 6. Bloque 5 — Madurez de Producto y Distribución

1. **Dominio propio e ingreso unificado:**
   - Registrar dominio propio (p. ej. `beerdex.app` o `beerdex.es`) apuntando directamente a **Vercel** (sin proxy naranja de Cloudflare, para mantener inmunidad frente a bloqueos de IP en España).
   - Unificar frontend y `/api/*` bajo el mismo dominio (mediante `rewrites` o Vercel Services) eliminando preflights CORS y estabilizando la URL de la PWA instalada.
2. **Compilación nativa con Expo EAS (`app/eas.json`):**
   - Aprovechar el proyecto Expo SDK 58 y el perfil ya esbozado en `app/eas.json` para generar builds nativos (`APK`/`AAB` en Android e `IPA` en iOS).
   - Ventajas clave frente a PWA: acceso estable a `expo-camera` sin restricciones de Safari iOS, escaneo más fluido y posibilidad de **notificaciones push** (fin de penalización de 1 hora, actividad en Tabernas, solicitudes de amistad).

---

## 7. Casos Límite y Reglas de Compatibilidad

- **Ampliación de catálogo con usuarios activos:** `seedDatabase()` debe insertar nuevas marcas y cervezas sin alterar IDs existentes ni borrar `user_beers` previos; los logros `#16`, `#26` y `#32` ya desbloqueados deben permanecer desbloqueados.
- **Concurrencia en penalizaciones:** las actualizaciones de `anti_cheat_consecutive_fails` usan incremento atómico en PostgreSQL (`col + 1 RETURNING`) para evitar condiciones de carrera si un cliente dispara dos escaneos simultáneos.
- **Transición de dominio PWA:** mantener `beerdex-app-sigma.vercel.app` con redirección o aviso de migración cuando se active el dominio definitivo para que los usuarios con la PWA instalada en su pantalla de inicio no pierdan el acceso.
- **Despliegue gradual de IA:** mientras `GEMINI_API_KEY` o `CLOUDFLARE_API_TOKEN` no estén cargados en Vercel y `ANTI_CHEAT_STRICT` no sea `true`, `/api/health` reportará `antiCheat: "disabled"` y la app permitirá registrar sin bloquear por falta de configuración.

---

## 8. Plan de Implementación por Fases (Orden Recomendado)

| Fase | Alcance | Entregables clave | Verificación |
|---|---|---|---|
| **Fase A** *(Completada)* | Vercel + Resiliencia PWA + Optimización IA + Penalización 5→1h | `sw.js` v15, `api.ts`, `AuthContext.tsx`, `antiCheatService.ts`, `0006_anti_cheat_penalty.sql`, despliegue Vercel | 30/30 tests backend, `tsc`, `export:web` y endpoints en vivo `200 OK` |
| **Fase B** *(Completada)* | Catálogo ampliado a **100 marcas** y **679 cervezas** (+59 marcas / +206 cervezas / 100 logos PNG) y auditoría 1×1 | `seedData.ts`, `barcodeCatalog.ts`, `barcodeService.ts`, `beerdex.ts`, `fase2Seeds.ts`, `app/assets/brands/*.png`, `BrandLogo.tsx` | Auditoría Open Food Facts 1×1 (679 principales + 1.168 extras, `0` inválidos, 4 erratas heredadas corregidas) + `seed` en Neon (`100/679/110`) + `beerdex-api` y `beerdex-app` en Vercel *(Nota: `/api/health` reporta `antiCheat: "disabled"` hasta configurar `GEMINI_API_KEY` / `CLOUDFLARE_API_TOKEN`)* |
| **Fase C** *(Completada)* | Verificación adaptativa por riesgo (muestreo 25 % + vigilancia 14d + ráfagas) | Migración `0007_adaptive_anti_cheat.sql` en Neon, `decideAdaptiveAntiCheat` y `recordScanActivity` en `antiCheatService.ts`, `routes/beerdex.ts` | Test de integración adaptativo (6 escenarios) dentro de **31/31 tests** backend en verde |
| **Fase D** *(Completada)* | Modo lectura offline (`AsyncStorage` + banner + bloqueo de escrituras) | `offlineCache.ts`, `AuthContext.tsx`, `GlobalHeader.tsx`, `beerdex.tsx`, `scan.tsx`, `shop.tsx`, `sw.js` (`beerdex-pwa-v17`) | `app` `typecheck`, `export:web` (22 rutas estáticas) y `sw.js` v17 en vivo (`200 OK`) |
| **Fase E** *(Siguiente)* | Activar secretos IA en Vercel + Dominio propio + Builds nativos EAS | Cargar `GEMINI_API_KEY` / `CLOUDFLARE_API_TOKEN` en `beerdex-api`; dominio en Vercel sin proxy Cloudflare + build `preview`/`production` Android/iOS con `eas.json` | `/api/health` con `antiCheat` activo + instalación en dispositivo real y escáner nativo end-to-end |
