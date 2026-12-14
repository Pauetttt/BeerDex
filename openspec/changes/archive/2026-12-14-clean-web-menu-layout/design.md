# Design: Clean Web Menu & Navigation Layout

## Context

BeerDex es una aplicación Expo Router (`react-native-web`) desplegada como PWA/Web en Vercel (`app/vercel.json`).
- La paleta dark-ámbar vive en `app/src/theme/tokens.ts` (`#0C0908`, `#161210`, `#211B16`, `#ECA12A`, `#FFD066`, `#FAF4EC`, `#B9AA9A`) y convive con 10 temas dinámicos equipables expuestos por `useAppTheme()` en `app/src/context/ThemeContext.tsx` (`primary`, `bright`, `border`, `tintBg`, `gradientBtn`).
- `app/vercel.json` define una CSP estricta con `script-src 'self' 'sha256-...'` y `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`. Cualquier `<script>` inline en `+html.tsx` rompería la CSP.
- `GlobalHeader.tsx` se renderiza en 9 rutas y actualmente ocupa demasiada altura (`userPill` `minHeight: 60`, `minWidth: 228/304`) sin ofrecer enlaces de navegación en desktop.
- `menu.tsx` (1.281 líneas) apila verticalmente un Hero Card redundante + `Próxima Conquista` (~300px) + 7–8 tarjetas grandes idénticas dentro de `maxWidth: 740`.

## Goals / Non-Goals

**Goals:**
- Reducir drásticamente la altura vertical y el ruido visual de `/menu`, eliminando duplicación con `GlobalHeader`.
- Proveer navegación web directa en desktop (`>= 900px`) desde `GlobalHeader` con estado activo visible y menú secundario `Más ▾`.
- Organizar los accesos de `/menu` en 2 bloques semánticos claros (`Colección` y `Comunidad y Tienda`) usando *tiles* compactos y escaneables.
- Preservar íntegramente paleta base, 10 temas equipables, CSP, todas las rutas (cero huérfanas) y toda la lógica de negocio de `menu.tsx`.

**Non-Goals:**
- No editar las 9 pantallas internas ni añadir nuevos paquetes npm.
- No añadir drawer móvil complejo ni cambiar el flujo de `scan.tsx`.
- No modificar contratos API ni añadir estado global nuevo.

## Visual Architecture & Responsive Breakpoints

### Breakpoints exactos (basados en `useWindowDimensions().width`)

| Rango | Nombre | Comportamiento `GlobalHeader` | Comportamiento `menu.tsx` |
| :--- | :--- | :--- | :--- |
| `< 340px` | Ultra-estrecho | Logo compacto (32px) + `userPill` mínimo (Chapas + avatar 28px, sin username si no cabe) | Franja superior apilada + tiles en **1 columna** + `Próxima Conquista` debajo |
| `340px – 429px` | Móvil compacto | Logo 34px + `BeerDex` (`← Menú` si aplica) + `userPill` compacto (Chapas + avatar 28px; username truncado `maxWidth: 84`) | Franja superior compacta + tiles categorizados en **2 columnas** + `Próxima Conquista` debajo |
| `430px – 899px` | Móvil ancho / Tablet | Logo 36px + `BeerDex` + `userPill` compacto (Chapas + username + avatar 28px) | Franja superior compacta + tiles categorizados en **2 columnas** (`maxWidth: 780`) + `Próxima Conquista` debajo |
| `>= 900px` | Desktop Web | **Top Navbar completa** (`maxWidth: 1120`, altura `~58–62px`): Logo izquierda · Enlaces inline centro (`Inicio`, `BeerDex`, `Tabernas`, `Logros`, `Bodega`, `Amigos`, `Más ▾`) · `userPill` ligero derecha | **Bento Dashboard 2 columnas asimétricas** (`maxWidth: 1120`): Franja superior horizontal (saludo + KPIs + CTA) · Izquierda (`~64%`): `Colección` (2×2) + `Comunidad y Tienda` (2 cols) · Derecha (`~36%`): Cola offline condicional + `Próxima Conquista` compacta |

### Esquema Desktop (`width >= 900px`, `maxWidth: 1120`)

```text
+---------------------------------------------------------------------------------------------+
| [Emblem] BeerDex   | Inicio  BeerDex  Tabernas  Logros  Bodega  Amigos  Más v | [C] User (O)|
|                    |                                            +-----------+               |
|                    |                                            | Tesorería |               |
|                    |                                            | Atlas     |               |
|                    |                                            | Admin*    |               |
|                    |                                            +-----------+               |
+---------------------------------------------------------------------------------------------+

+---------------------------------------------------------------------------------------------+
| ¡Salud, {username}!   [Titulo equipado]   | BeerDex 42/675 [====  ]  Logros 18/200 [=== ]   |
|                                           |                          [ || Registrar Cerveza]|
+---------------------------------------------------------------------------------------------+

+---------------------------------------------------+   +-------------------------------------+
| COLECCIÓN                                         |   | [Condicional: Cola sin conexión]    |
| +-----------------------+ +---------------------+ |   |  N pendientes · [Sync] [Descartar]  |
| | [i] BeerDex         > | | [i] Logros        > | |   +-------------------------------------+
| |     42/675 · 6%       | |     18/200          | |   +-------------------------------------+
| +-----------------------+ +---------------------+ |   | PRÓXIMA CONQUISTA   [Marca | Logro] |
| +-----------------------+ +---------------------+ |   | [Logo] Marca X        4/5  +50 Ch   |
| | [i] Atlas Cervecero > | | [i] Tesorería     > | |   | [=======================----] 80%   |
| |     20 países         | |     3/16 · 2/3 act. | |   |  • Cerveza faltante 1      [Lata]   |
| +-----------------------+ +---------------------+ |   |  • Cerveza faltante 2  [Botellín]   |
|                                                   |   |  < 1/3 >     [Ver marca en BeerDex] |
| COMUNIDAD Y TIENDA                                |   +-------------------------------------+
| +-----------------------+ +---------------------+ |
| | [i] Tabernas        > | | [i] Amigos        > | |
| |     2/5 hermandades   | |     Ranking/vitrinas| |
| +-----------------------+ +---------------------+ |
| +-----------------------+ +---------------------+ |
| | [i] La Bodega       > | | [i] Admin*        > | |
| |     Canjear Chapas    | |     Sugerencias EAN | |
| +-----------------------+ +---------------------+ |
+---------------------------------------------------+
                         BeerDex · Aviso legal y privacidad (/legal)
```
*\* `Admin` / `Moderación Admin` solo se renderiza cuando `Boolean(meProfile?.user.isAdmin ?? user?.isAdmin)` es verdadero.*

### Esquema Móvil (`width < 900px`)

```text
+---------------------------------------+
| [E] BeerDex         [Chapas] User (O) |
+---------------------------------------+
| ¡Salud, {username}!   [Título]        |
| BeerDex 42/675 [=== ] Logros 18/200   |
| [ ||||||  Registrar Cerveza  |||||| ] |
+---------------------------------------+
| [Condicional: Cola sin conexión]      |
+---------------------------------------+
| COLECCIÓN                             |
| +-----------------+ +---------------+ |
| | [i] BeerDex     | | [i] Logros    | |
| | 42/675 · 6%     | | 18/200        | |
| +-----------------+ +---------------+ |
| +-----------------+ +---------------+ |
| | [i] Atlas       | | [i] Tesorería | |
| | 20 países       | | 3/16 · 2/3    | |
| +-----------------+ +---------------+ |
|                                       |
| COMUNIDAD Y TIENDA                    |
| +-----------------+ +---------------+ |
| | [i] Tabernas    | | [i] Amigos    | |
| | 2/5 activas     | | Ranking       | |
| +-----------------+ +---------------+ |
| +-----------------+ +---------------+ |
| | [i] La Bodega   | | [i] Admin*    | |
| | Canjear Chapas  | | Sugerencias   | |
| +-----------------+ +---------------+ |
+---------------------------------------+
| PRÓXIMA CONQUISTA     [Marca | Logro] |
| [Logo] Marca X         4/5   +50 Ch   |
| [=====================------]         |
| • Cerveza faltante 1          [Lata]  |
| < 1/3 >         [Ver marca en BeerDex]|
+---------------------------------------+
|    BeerDex · Aviso legal (/legal)     |
+---------------------------------------+
```

## Decisions

### 1. Constantes de Layout compartidas (`app/src/theme/tokens.ts`)
- **Decisión:** Exportar un objeto mínimo `LAYOUT = { maxWidth: 1120, desktopBreakpoint: 900, compactGridMinWidth: 340 } as const` en `tokens.ts`.
- **Motivo:** Mantiene alineados `GlobalHeader.tsx` y `menu.tsx` sin duplicar magic numbers ni modificar ningún token existente en `COLORS`, `FONTS`, `GRADIENTS`, `SHADOWS`, `SPACING` o `RADIUS`.

### 2. Top Navbar profesional y `userPill` adelgazado (`app/src/components/GlobalHeader.tsx`)
- **Detección de ruta activa:** Usar `usePathname()` de `expo-router`. Dado que Expo Router omite el segmento de grupo `(tabs)` en el pathname, el matcher normaliza:
  - `Inicio`: `pathname === '/menu' || pathname === '/'`
  - `BeerDex`: `pathname.startsWith('/beerdex')`
  - `Tabernas`: `pathname.startsWith('/tabernas')`
  - `Logros`: `pathname.startsWith('/achievements')`
  - `Bodega`: `pathname.startsWith('/shop')`
  - `Amigos`: `pathname.startsWith('/friends') || pathname.startsWith('/friend/')`
  - `Más ▾` (resaltado si cualquiera de sus hijos está activo):
    - `Tesorería`: `pathname.startsWith('/treasury')`
    - `Atlas Cervecero`: `pathname.startsWith('/atlas')`
    - `Moderación Admin` (solo si `isAdmin`): `pathname.startsWith('/admin')`
- **Comportamiento del desplegable `Más ▾`:**
  - `outer` mantiene su flujo flex actual (NO `position: sticky` para evitar regresiones en `scan.tsx` y `(tabs)/_layout.tsx`) y recibe `zIndex: 100` para superar el contenido hermano.
  - Cuando `moreOpen === true`, se renderiza el popover anclado (`position: 'absolute'`, `top: '100%'`, `right: 0`, `marginTop: 8`, `zIndex: 120`, fondo `COLORS.surface` / `COLORS.elevated`, borde `COLORS.borderStrong`, `SHADOWS.floatingDock`) junto con un backdrop invisible para cerrar al hacer clic fuera y un listener de tecla `Escape` en `Platform.OS === 'web'`. También se cierra automáticamente al cambiar `pathname` o reducir `width < 900`.
- **Adelgazamiento de `userPill` sin romper marcos cosméticos:**
  - `ProfileIcon.tsx` calcula `outerSize = Math.round(size * 1.46)` cuando el usuario tiene marco (`frameAsset`). Con `size={28}`, `outerSize` es `41px`.
  - Por ello usamos `avatarSlot` de `42×42` (`overflow: 'visible'`) dentro de un `userPill` de `minHeight: 44` en una sola fila: `[ChapasBadge] [username] [ProfileIcon(28)]`.
  - Se elimina el `equippedTitle` de la cabecera (ya visible en el strip de `/menu` y en `/profile`) y se quitan los anchos mínimos rígidos (`minWidth: 228/304`), dejando que el pill se ajuste a su contenido con `maxWidth` defensivo.
  - En `< 430px` se compacta el padding y se trunca `username` (y en `< 340px` se oculta `username` dejando Chapas + Avatar) para no comprimir el logo ni afectar `scan.tsx`.
- **Banner offline:** Se conserva intacto con `maxWidth: LAYOUT.maxWidth`.

### 3. Dashboard Bento limpio y deduplicado (`app/src/app/menu.tsx`)
- **Deduplicación de cabecera/hero:** Se elimina del Hero el avatar de `64px` (se retira el import innecesario de `ProfileIcon`), el eyebrow ruidoso `PANEL DE COLECCIONISTA` y la píldora duplicada de Chapas.
- **Top Dashboard Strip:** Contenedor compacto (`borderRadius: RADIUS.xl`, `padding: 16–20`, `GRADIENTS.hero`, borde `theme.border`) con 3 piezas claras:
  1. Saludo `¡Salud, {username}!` + chip discreto del título equipado (`user.equippedTitle?.name || 'Cervecero Novato'`).
  2. Dos mini indicadores de progreso inline (`BeerDex {beersRegistered}/{beersTotal}` y `Logros {achUnlocked}/{achTotal}` con barras de `5px` usando `theme.gradientBtn`).
  3. CTA primario **`Registrar Cerveza`** (`theme.gradientBtn` + `SHADOWS.amberGlow`) manteniendo exactamente el gate de verificación de correo (`user?.isVerificada === false && user?.verificationExpired` → `showConfirm(...)` → `/profile`; en caso contrario `router.push('/scan')`).
- **Agrupación semántica de accesos en tiles compactos:**
  - Se definen 2 listas declarativas (`collectionItems` y `communityItems`) renderizadas con un único helper local en `menu.tsx` (Ponytail YAGNI: sin crear archivos/componentes externos innecesarios).
  - **Grupo 1 — `COLECCIÓN`:**
    1. `BeerDex` (`beer`) → `/(tabs)/beerdex` · subtítulo `{beersRegistered}/{beersTotal} · {beersPct}%`
    2. `Logros` (`trophy`) → `/(tabs)/achievements` · subtítulo `{achUnlocked}/{achTotal} desbloqueados`
    3. `Atlas Cervecero` (`globe`) → `/atlas` · subtítulo `20 países del catálogo`
    4. `Tesorería` (`diamond`) → `/treasury` · subtítulo `{relicsOwned}/{relicsTotal} · {activeRelicsCount}/3 activas`
  - **Grupo 2 — `COMUNIDAD Y TIENDA`:**
    1. `Tabernas` (`shield-half`) → `/tabernas` · subtítulo `{myTabernasCount !== null ? `${myTabernasCount}/5 activas` : 'Hermandades'}`
    2. `Amigos` (`people`) → `/(tabs)/friends` · subtítulo `Ranking y vitrinas`
    3. `La Bodega` (`storefront`) → `/(tabs)/shop` · subtítulo `Cosméticos y reliquias`
    4. *(Condicional `isAdmin`)* `Moderación Admin` (`shield-checkmark`) → `/admin/suggestions` · subtítulo `Sugerencias EAN`
  - Cada tile usa superficie limpia (`COLORS.surface` / `GRADIENTS.card`), borde sutil `COLORS.border` (con acento `theme.tintBg`/`theme.border` solo en el `iconBox` de `38×38`), título de 1 línea (`15px`, `FONTS.display`), subtítulo/métrica de 1 línea (`12px`, `COLORS.textSecondary`) y chevron sutil (`16px`). Altura objetivo: `~72–76px` frente a `112px+` previos.
- **Orden responsive y `Próxima Conquista`:**
  - En desktop (`>= 900px`): fila de 2 columnas (`flexDirection: 'row'`, `alignItems: 'flex-start'`, `gap: SPACING.xl`) — izquierda `flex: 1.65` (tiles categorizados), derecha `flex: 1` (`minWidth: 310`, `maxWidth: 390`) con la cola offline condicional y `Próxima Conquista` compacta.
  - En móvil (`< 900px`): Franja superior → Cola offline condicional (si hay pendientes, alta visibilidad) → Tiles categorizados en 2 columnas (`48.5%` c/u, o `100%` si `< 340px`) → `Próxima Conquista` compacta debajo.
  - `Próxima Conquista` reduce padding/alturas internos manteniendo al 100% sus tabs `Marca`/`Logro`, paginador `almostBrands`, barra de progreso, muestra `missingBeersSample`, badge de recompensa y deep links (`/(tabs)/beerdex` con `{ brandId, filter: 'locked' }` y `/(tabs)/achievements`).
- **Enlace legal discreto:** Pie de página minimalista de 1 línea (`BeerDex · Aviso legal y privacidad` → `/legal`) para consolidar sensación de web profesional sin añadir altura relevante.
- **Lógica de negocio intacta:** `useFocusEffect`, `refreshMe`, `tabernasApi.getMine`, `meApi.getHighlights`, `getOfflineQueue`, auto-sync, `handleManualSync`, `clearOfflineQueue`, `Redirect href="/auth/login"` permanecen inalterados.

### 4. Pulido HTML/CSS en `app/src/app/+html.tsx` (CSP-Safe)
- **Regla estricta CSP:** NO añadir ningún `<script>` inline (mantener únicamente `<script src="/register-sw.js" defer />`). Todos los cambios viven dentro del bloque `<style>` existente (`style-src 'self' 'unsafe-inline'` está permitido en `app/vercel.json`).
- **Mejoras CSS específicas:**
  - `overflow-x: clip` en `html, body` para evitar scroll horizontal accidental por sombras/dropdowns.
  - `text-rendering: optimizeLegibility;` en `html, body`.
  - Accesibilidad de teclado: `[role="button"]:focus-visible, a:focus-visible, button:focus-visible { outline: 2px solid rgba(255, 208, 102, 0.75); outline-offset: 2px; }` (evitando bordes de foco en click de ratón y garantizando navegación por teclado).
  - Transición refinada en `[role="button"]` (`transition: transform 0.14s ease, opacity 0.14s ease, background-color 0.16s ease, border-color 0.16s ease, filter 0.16s ease;`) y respeto a `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }`.
  - Mantener intactos fondo `#0C0908`, radiales ámbar sutiles, Google Fonts (`Grenze Gotisch`, `Outfit`, `Plus Jakarta Sans`) y scrollbar custom.

### 5. Respeto de los 10 Temas Equipables (`ThemeContext.tsx`)
- Todos los acentos dinámicos (enlace activo en navbar, borde del logo, `Chapas` badge, barras de progreso, CTA `Registrar Cerveza`, iconos de tiles, pestañas y botón de acción de `Próxima Conquista`) leen exclusivamente de `useAppTheme()` (`theme.primary`, `theme.bright`, `theme.border`, `theme.tintBg`, `theme.gradientBtn`), nunca colores ámbar hardcodeados salvo en fondos neutros y alertas semánticas (offline/danger).

## Risks / Trade-offs

- **Superposición del dropdown `Más ▾` sobre `ScrollView` / `Tabs`:** Mitigado con `zIndex: 100` en `GlobalHeader` (`outer`) + `overflow: 'visible'` + backdrop de cierre. *Trade-off:* Se probará explícitamente en `/menu`, `/(tabs)/beerdex`, `/tabernas` y `/scan` durante verificación.
- **Ausencia de `equippedTitle` en `GlobalHeader`:** Se gana limpieza y `~16px` menos de altura en todas las pantallas; el título sigue visible en el strip superior de `/menu` y en `/profile`.
- **Grid de 2 columnas en móviles `360px–390px`:** Al acortar subtítulos a 1 línea (`numberOfLines={1}`) y usar iconos de `34–38px`, las 2 columnas caben cómodamente sin desbordar; por debajo de `340px` cae a 1 columna.
