# Proposal: Clean Web Menu & Navigation Layout (`clean-web-menu-layout`)

## Why

La interfaz web de BeerDex —especialmente la pantalla principal `/menu` y la cabecera `GlobalHeader`— se percibe sobrecargada y obliga a un scroll vertical excesivo (~1.800–2.000px en móvil y ~1.300px en desktop dentro de un contenedor estrecho de `740px`):

1. **Duplicación visual triple:** `GlobalHeader` ya muestra avatar, username, título y saldo de Chapas; el Hero Card de `menu.tsx` vuelve a renderizar un avatar de `64px`, título, Chapas y barras de progreso; y cada tarjeta del menú repite contadores ya visibles.
2. **Falta de jerarquía y navegación web real:** `GlobalHeader` carece de barra de navegación en desktop (y la tab bar de `(tabs)/_layout.tsx` está oculta con `display: 'none'`), lo que obliga a volver siempre a `/menu` y convierte `/menu` en una lista vertical de 7–8 tarjetas grandes idénticas (`minHeight: 112` con párrafos de 2 líneas) empujadas por debajo de `Próxima Conquista`.
3. **Contenedor desaprovechado en web:** Los anchos máximos (`740px` en `menu.tsx` y `860px` en `GlobalHeader.tsx`) dejan excesivo espacio vacío lateral en desktop mientras apilan bloques verticalmente.

El objetivo es reestructurar el HTML/CSS global, la cabecera y el panel principal para lograr una web profesional, limpia, organizada por categorías y sin scroll innecesario, conservando la identidad visual dark-ámbar y los 10 temas equipables.

## What Changes

- **Cabecera profesional responsive (`app/src/components/GlobalHeader.tsx`):**
  - Ampliar el contenedor a `1120px` y adelgazar el `userPill` (de `60px` a `~44px`, sin recortar marcos cosméticos de `ProfileIcon`).
  - Añadir barra de navegación horizontal en desktop (`>= 900px`) con indicador de ruta activa (`usePathname()`): `Inicio`, `BeerDex`, `Tabernas`, `Logros`, `Bodega`, `Amigos` y desplegable compacto `Más ▾` (`Tesorería`, `Atlas Cervecero` y `Admin` si `isAdmin`).
  - Mantener en móvil (`< 900px`) una cabecera compacta y limpia que no interfiera con `scan.tsx` ni las pantallas internas.
- **Dashboard tipo Bento limpio (`app/src/app/menu.tsx`):**
  - Ampliar el contenedor a `1120px` en desktop y eliminar la duplicación de avatar/Chapas del Hero Card.
  - Sustituir el Hero gigante por una **franja superior compacta** con saludo, título equipado, KPIs inline (BeerDex y Logros con barras finas) y el CTA principal `Registrar Cerveza` (manteniendo el gate de verificación de correo).
  - Reorganizar los accesos en **2 categorías semánticas** (`Colección` y `Comunidad y Tienda`) mediante *tiles* compactos (`minHeight: 74`, icono + título + métrica corta, sin párrafos largos).
  - En desktop (`>= 900px`): layout asimétrico de 2 columnas (`~64%` accesos categorizados / `~36%` `Próxima Conquista` + cola offline condicional).
  - En móvil (`< 900px`): accesos categorizados en grid compacto de 2 columnas **arriba** y `Próxima Conquista` compacta debajo (cola offline condicional arriba cuando exista).
- **Pulido HTML/CSS web (`app/src/app/+html.tsx`) y constantes de layout (`app/src/theme/tokens.ts`):**
  - Añadir constantes compartidas `LAYOUT` (`maxWidth: 1120`, `desktopBreakpoint: 900`) en `tokens.ts` sin alterar la paleta base ni los 10 temas de `ThemeContext.tsx`.
  - Refinar el CSS global en `+html.tsx` (`:focus-visible`, transiciones suaves, `prefers-reduced-motion`, `overflow-x: clip`, `text-rendering: optimizeLegibility`) cumpliendo estrictamente la CSP de `app/vercel.json` (cero `<script>` inline).

## Capabilities

### New Capabilities
- `web-menu-navigation`: Estructura de navegación web responsive en `GlobalHeader`, dashboard Bento categorizado en `menu.tsx` y pulido CSS global compatible con CSP y temas dinámicos.

### Modified Capabilities
- Ninguna (no existen specs previas para esta capacidad en `openspec/specs/`).

## Impact

- **Archivos modificados (4):**
  - `app/src/theme/tokens.ts`
  - `app/src/app/+html.tsx`
  - `app/src/components/GlobalHeader.tsx`
  - `app/src/app/menu.tsx`
- **Rutas impactadas indirectamente:** Las 9 rutas que montan `GlobalHeader` (`menu`, `(tabs)/*`, `tabernas/*`, `profile`, `scan`, `treasury`, `atlas`, `admin/suggestions`, `friend/[id]`) reciben automáticamente la navegación desktop y la cabecera más estilizada sin editar su código interno.
- **Compatibilidad y seguridad:** 100% de rutas accesibles (cero huérfanas), reglas de negocio intactas (cola offline, gate verificación email, `Próxima Conquista`, `isAdmin`), CSP estricta preservada, cero dependencias nuevas.

## Out of Scope (Ponytail YAGNI)

- Rediseño interno de las 9 pantallas secundarias (`beerdex`, `tabernas`, `shop`, `achievements`, `friends`, `treasury`, `atlas`, `profile`, `scan`).
- Menú hamburguesa / drawer deslizante en móvil (la marca `BeerDex / ← Menú` ya devuelve al hub en 1 toque y evita solapamientos con la cámara de `scan.tsx`).
- Cambios en backend, endpoints API, esquema de datos o catálogo de temas/colores.
- Instalación de librerías de UI o CSS adicionales.
