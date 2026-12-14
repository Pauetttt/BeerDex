# Specification: Web Menu & Navigation (`web-menu-navigation`)

## Purpose

Definir la estructura responsive de navegación superior (`GlobalHeader`), el panel principal tipo Bento (`menu.tsx`) y el pulido CSS global (`+html.tsx`) para ofrecer una experiencia web limpia, organizada y profesional manteniendo la paleta dark-ámbar, los 10 temas dinámicos, la CSP y toda la lógica funcional existente.

## ADDED Requirements

### Requirement: Responsive Desktop Top Navigation Bar
`GlobalHeader` SHALL render a single-row top navigation bar constrained to `maxWidth: 1120` on desktop viewports (`width >= 900px`) with direct links to primary routes, a compact secondary dropdown menu (`Más`), and a slim user profile trigger.

#### Scenario: Desktop navigation links and active route highlighting
- **WHEN** an authenticated user views any screen mounting `GlobalHeader` on a viewport with `width >= 900px`
- **THEN** `GlobalHeader` displays inline links for `Inicio` (`/menu`), `BeerDex` (`/(tabs)/beerdex`), `Tabernas` (`/tabernas`), `Logros` (`/(tabs)/achievements`), `Bodega` (`/(tabs)/shop`), `Amigos` (`/(tabs)/friends`), and a `Más` dropdown trigger
- **AND** the link matching the current `usePathname()` (accounting for Expo Router omitting `(tabs)`) is visually highlighted using the active `useAppTheme()` tokens (`theme.bright`, `theme.tintBg`, `theme.border`).

#### Scenario: Secondary routes inside the `Más` dropdown
- **WHEN** the user activates `Más` on desktop (`width >= 900px`)
- **THEN** a floating dropdown opens above the page content showing `Tesorería` (`/treasury`) and `Atlas Cervecero` (`/atlas`)
- **AND** if `Boolean(user?.isAdmin ?? meProfile?.user.isAdmin)` is true, the dropdown also shows `Moderación Admin` (`/admin/suggestions`); otherwise that entry MUST NOT be rendered
- **AND** selecting an item navigates to its route and closes the dropdown
- **AND** clicking outside the dropdown, pressing `Escape` on web, or resizing below `900px` closes the dropdown.

#### Scenario: Slim user pill preserves profile access and cosmetic frames
- **WHEN** an authenticated user views `GlobalHeader` on desktop or mobile
- **THEN** the right-side user pill navigates to `/profile`, displays the user's Chapas count and `ProfileIcon` with its equipped frame without clipping (`overflow: 'visible'`), and occupies a compact height (`minHeight <= 48px`) without repeating the equipped title text.

### Requirement: Compact Mobile Header Compatibility
On viewports narrower than `900px`, `GlobalHeader` SHALL omit the desktop inline nav links and render a compact single-row header compatible with all 9 internal screens including `/scan`.

#### Scenario: Narrow mobile header layout and back-to-menu cue
- **WHEN** the viewport width is `< 900px` and `showBackToMenu` is `true`
- **THEN** `GlobalHeader` displays the compact brand button with the `← Menú` indicator navigating to `/menu` and the compact user pill on the right without horizontal overflow
- **AND** if `offlineMode` is true, the offline reconnection banner remains visible and functional below the top bar.

### Requirement: Deduplicated Collector Strip and Verified Scan CTA
The `/menu` screen SHALL present a compact top dashboard strip without duplicating the header's avatar or Chapas badge, exposing core collector KPIs and the primary `Registrar Cerveza` action with its email verification gate.

#### Scenario: Top dashboard strip content
- **WHEN** an authenticated user loads `/menu`
- **THEN** the top strip displays the user greeting, equipped title chip, inline progress indicators for `BeerDex` (`beersRegistered/beersTotal`) and `Logros` (`achUnlocked/achTotal`), and the primary `Registrar Cerveza` CTA button
- **AND** the top strip MUST NOT render a duplicate profile avatar or duplicate Chapas balance pill.

#### Scenario: Email verification gate before entering `/scan`
- **WHEN** the user taps `Registrar Cerveza` while `user?.isVerificada === false && user?.verificationExpired` is true
- **THEN** the confirmation dialog for mandatory verification is shown and confirming navigates to `/profile`, without navigating to `/scan`
- **AND** when the user is verified or verification is not expired, tapping `Registrar Cerveza` navigates to `/scan`.

### Requirement: Categorized Bento Dashboard Layout and Zero Orphan Routes
The `/menu` screen SHALL organize navigation tiles into two clear semantic groups (`Colección` and `Comunidad y Tienda`) using compact tiles without multi-line descriptive paragraphs, adapting layout order by viewport while keeping every application route accessible.

#### Scenario: Desktop asymmetric two-column Bento layout
- **WHEN** `/menu` is rendered on a viewport with `width >= 900px`
- **THEN** the main container uses `maxWidth: 1120` with a two-column asymmetric layout: left column showing `Colección` (`BeerDex`, `Logros`, `Atlas Cervecero`, `Tesorería`) and `Comunidad y Tienda` (`Tabernas`, `Amigos`, `La Bodega`, plus `Moderación Admin` only when `isAdmin` is true) in compact 2-column tile grids, and right column showing the conditional offline queue and `Próxima Conquista`
- **AND** every tile shows an icon, single-line title, and single-line metric/subtitle without 2-line marketing copy.

#### Scenario: Mobile navigation-first two-column tile layout
- **WHEN** `/menu` is rendered on a viewport with `340px <= width < 900px`
- **THEN** the categorized navigation tiles (`Colección` and `Comunidad y Tienda`) are rendered in a 2-column compact grid **above** `Próxima Conquista`
- **AND** on ultra-narrow viewports (`width < 340px`), tiles fall back cleanly to 1 column without horizontal overflow.

#### Scenario: Zero orphan routes
- **WHEN** inspecting reachable destinations from `/menu` and `GlobalHeader`
- **THEN** `/menu`, `/scan`, `/(tabs)/beerdex`, `/tabernas`, `/(tabs)/shop`, `/(tabs)/achievements`, `/(tabs)/friends`, `/treasury`, `/atlas`, `/profile`, `/legal`, and `/admin/suggestions` (when `isAdmin` is true) are all directly reachable.

### Requirement: Preserved Conquest Highlights and Offline Queue Behavior
The redesign of `/menu` SHALL preserve all interactive behaviors of `Próxima Conquista` and the offline scan synchronization queue.

#### Scenario: `Próxima Conquista` brand/achievement switching and deep links
- **WHEN** `highlights` contains `almostCompletedBrands` and/or `closestAchievement`
- **THEN** `Próxima Conquista` renders compactly with working `Marca`/`Logro` tab switching (when both exist), brand pagination across `almostBrands`, progress bar, `missingBeersSample` list, reward badge, and CTA navigating to `/(tabs)/beerdex` with `{ brandId, filter: 'locked' }` (for brands) or `/(tabs)/achievements` (for achievements).

#### Scenario: Offline scan queue auto-sync, manual sync, and discard
- **WHEN** `offlineItems.length > 0`
- **THEN** the offline queue card is displayed (top of the right column on desktop, above navigation tiles on mobile) showing pending count, error detail if any item has `status === 'failed'`, working `Sincronizar ahora` (`handleManualSync`), and `Descartar` (`clearOfflineQueue`) actions
- **AND** focus-triggered automatic synchronization (`useFocusEffect`) remains active when network is available.

### Requirement: Palette Preservation, Dynamic Theme Support, and CSP-Safe Global CSS
Visual updates SHALL preserve the dark-amber base palette and full support for all 10 equipable themes while refining web CSS in `+html.tsx` without violating the Vercel CSP.

#### Scenario: Dynamic equipable themes apply across header and dashboard
- **WHEN** a user has any of the 10 equipable color themes active in `ThemeContext`
- **THEN** interactive accents in `GlobalHeader` (active nav item, brand border, Chapas pill) and `/menu` (strip border, progress fills, CTA gradient, tile icon accents, `Próxima Conquista` controls) use `useAppTheme()` values instead of hardcoded amber overrides.

#### Scenario: CSP-compliant web CSS refinements in `+html.tsx`
- **WHEN** the web bundle is exported and served under `app/vercel.json` CSP headers
- **THEN** `app/src/app/+html.tsx` MUST NOT introduce any inline `<script>` tag
- **AND** the global `<style>` block provides `:focus-visible` keyboard focus rings, `overflow-x: clip`, `text-rendering: optimizeLegibility`, smooth interactive transitions, and `@media (prefers-reduced-motion: reduce)` handling while preserving `#0C0908` dark-amber styling and Google Fonts.
