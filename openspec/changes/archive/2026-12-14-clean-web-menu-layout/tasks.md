# Tasks: Clean Web Menu & Navigation Layout (`clean-web-menu-layout`)

## Phase 1: Layout Tokens & CSP-Safe Web CSS

- [x] 1.1 Add shared `LAYOUT` constants (`maxWidth: 1120`, `desktopBreakpoint: 900`, `compactGridMinWidth: 340`) to `app/src/theme/tokens.ts` without modifying existing palette/theme tokens.
- [x] 1.2 Refine the global `<style>` block in `app/src/app/+html.tsx` with `overflow-x: clip`, `text-rendering: optimizeLegibility`, `:focus-visible` focus rings for keyboard accessibility, smoother `[role="button"]` transitions, and `@media (prefers-reduced-motion: reduce)` — verifying zero inline `<script>` tags are added (strict CSP compliance with `app/vercel.json`).

## Phase 2: Responsive Top Navbar in `GlobalHeader`

- [x] 2.1 Update `app/src/components/GlobalHeader.tsx` container and offline banner to `maxWidth: LAYOUT.maxWidth` (`1120`), add `zIndex: 100` on `outer` (preserving flex layout without `position: sticky`), and slim down `userPill` (`minHeight: 44`, `ProfileIcon` `size={28}` inside `42×42` `avatarSlot` with `overflow: 'visible'`, single-row Chapas + username + avatar, removing redundant equipped title and fixed `minWidth: 228/304`).
- [x] 2.2 Implement the desktop inline navigation bar (`width >= 900px`) using `usePathname()` with Expo Router `(tabs)`-normalized active matching for `Inicio` (`/menu`), `BeerDex` (`/(tabs)/beerdex`), `Tabernas` (`/tabernas`), `Logros` (`/(tabs)/achievements`), `Bodega` (`/(tabs)/shop`), and `Amigos` (`/(tabs)/friends`), styled with `useAppTheme()`.
- [x] 2.3 Implement the compact `Más ▾` dropdown on desktop (`Tesorería`, `Atlas Cervecero`, and conditional `Moderación Admin` when `Boolean(user?.isAdmin ?? meProfile?.user.isAdmin)`) with active indicator when any child route matches, outside-click backdrop dismissal, `Escape` key dismissal on web, and automatic close on route change or resize `< 900px`.
- [x] 2.4 Verify mobile header (`width < 900px`, including `< 430px` and `< 340px`) stays compact, keeps `showBackToMenu` (`← Menú`), never overflows horizontally, and does not interfere with `scan.tsx`.

## Phase 3: Clean Bento Dashboard in `menu.tsx`

- [x] 3.1 Replace the oversized Hero Card in `app/src/app/menu.tsx` with a compact Top Dashboard Strip (`maxWidth: LAYOUT.maxWidth`) displaying greeting, equipped title chip, inline `BeerDex` and `Logros` progress bars, and the `Registrar Cerveza` CTA — removing duplicate avatar (`ProfileIcon` import) and duplicate Chapas badge while keeping the exact email verification gate (`isVerificada === false && verificationExpired` → `showConfirm` → `/profile`).
- [x] 3.2 Refactor the 7–8 large vertical menu cards into two declarative semantic groups (`Colección`: BeerDex, Logros, Atlas Cervecero, Tesorería; `Comunidad y Tienda`: Tabernas, Amigos, La Bodega, + conditional `Moderación Admin`) rendered with compact tiles (`minHeight ~72–76px`, icon box `38×38`, 1-line title, 1-line metric/subtitle, subtle chevron, zero 2-line marketing copy) and add a subtle 1-line footer link to `/legal`.
- [x] 3.3 Wire the responsive Bento layout: on desktop (`width >= 900px`), render 2 asymmetric columns (left `~64%` categorized 2-column tile grids; right `~36%` conditional offline queue card + compact `Próxima Conquista`); on mobile (`width < 900px`), render Top Strip → conditional offline queue → categorized 2-column tiles (1-column fallback `< 340px`) → compact `Próxima Conquista` below.
- [x] 3.4 Compact the visual density of `Próxima Conquista` and the offline queue card while verifying 100% preservation of `Marca`/`Logro` tabs, `almostBrands` pagination, `missingBeersSample`, deep links (`/(tabs)/beerdex` with `brandId`/`filter: 'locked'`, `/(tabs)/achievements`), `useFocusEffect` auto-sync, `handleManualSync`, `clearOfflineQueue`, and `Redirect href="/auth/login"`.

## Phase 4: Verification & Visual Audit

- [x] 4.1 Run TypeScript check (`npm run typecheck` in `app/`) and confirm zero errors.
- [x] 4.2 Run production web export (`npm run export:web` in `app/`) and confirm build succeeds cleanly with zero inline `<script>` regressions against `app/vercel.json` CSP.
- [x] 4.3 Audit responsive layout and interactions across viewports (`375px`, `430px`, `768px`, `1024px`, `1440px`):
  - Confirm `/menu` fits cleanly without excessive vertical scroll or header duplication.
  - Confirm `GlobalHeader` desktop nav active state, `Más ▾` dropdown open/close (click outside, Escape, navigation), and `isAdmin` visibility.
  - Confirm no clipping of `ProfileIcon` cosmetic frames in `GlobalHeader` and verify visual integrity on internal routes including `/scan` and `/(tabs)/beerdex`.
  - Confirm dynamic color themes (`ThemeContext`) propagate accurately across active nav items, strip KPIs, CTA, tiles, and `Próxima Conquista`.
