# CycloPon Rider Android — Design Direction

## Goal
Provide a light Android-native Material 3 cycling cockpit while preserving compatibility with `TrackingService`, `LocationQueueDb`, and `cyclopon.my.id`.

## Screen direction

The interface is a daylight-readable rider dashboard. Use calm energy, consistent spacing, and minimal motion. The CycloPon mark identifies the app header. Cards are crisp white with 1.5dp slate outlines and 12-14dp corners. Deep green (`#064E3B`) marks identity badges and primary accents, while brand green highlights the GPS action and selected navigation destination. Thin 1.5dp section rules separate status and permission groups. Rider Cockpit and Live Map retain their web functions with app-scoped light styling.

Design dials: ENERGY 1 / RHYTHM 2 / MOTION 2.

Tab switches use a short 160 ms cross-fade with a 6 dp upward settle and decelerate easing. No bounce, scale, or long transitions.

## Brand & Visual Identity
- **Official Mark**: `ic_cyclopon_mark_light.xml` (derived directly from `/icons/cyclopon-mark.svg` `Orbit Cyclo-Eye`).
- **Wordmark**: `CYCLOPON` only, with no tagline or spec label beside it.
- **Icons**: Lucide vector drawables (`24dp` grid, `2dp` stroke, rounded caps/joins).
- **Theme**: Material 3 Light (`Theme.Material3.Light.NoActionBar`) with CycloPon brand green for strong daylight outdoor readability and visual consistency with the web platform.

## Color Tokens (`res/values/colors.xml`)
- Primary brand green: `cp_primary` (`#047857`), container `cp_primary_container` (`#D1FAE5`)
- Secondary slate: `cp_secondary` (`#475569`), container `cp_secondary_container` (`#E2E8F0`)
- Base surface: `cp_surface` (`#F1F5F9`), low card `cp_surface_container_low` (`#FFFFFF`)
- Elevated/subtle surface: `cp_surface_container` (`#F8FAFC`), high `cp_surface_container_high` (`#E2E8F0`)
- Text primary: `cp_on_surface` (`#0F172A`), muted `cp_on_surface_variant` (`#475569`)
- Outline/divider: `cp_outline` (`#CBD5E1`), variant `cp_outline_variant` (`#E2E8F0`)
- Status active: `cp_status_active` (`#059669`), idle `cp_status_idle` (`#64748B`), warning `cp_warning` (`#B45309`)
- Error / Stop GPS: `cp_error` (`#B91C1C`), container `cp_error_container` (`#FEE2E2`)

## Architecture & Key Capabilities
- **Native GPS Tab**: Crisp white identity card (`BIB #`, rider name, event, Buka Cockpit action), `Mulai GPS` / `Stop GPS` primary button, 2x2 tracking telemetry plus a full-width Accuracy GPS row, error banner, and a white outlined card for Battery / Location permission rows.
- **Bottom Navigation (`BottomNavigationView`)**: 3 real destinations (`GPS`, `Cockpit`, `Live Map`). `GPS` is the native tracking/status tab; `Cockpit` is the rider cockpit WebView (`/rider/cockpit`); `Live Map` is the spectator WebView. Both WebViews stay alive and are preloaded shortly after startup (Live Map first) so the first tab switch does not pay the cold-start.
- **Live Map Event Sync**: Automatically detects `eventId` changes and reloads `/watch/{eventId}` without requiring an app restart.
- **WebView Resilience & Lifecycle**: Horizontal loading progress bar, native offline/error fallback with retry, header refresh button on WebView tabs, and full WebView cleanup in `onDestroy()`.
- **WebView Styling Bridge**: `assets/apk-native.css` remaps web surfaces to Material 3 Light tokens under `html.cp-apk` (never affects desktop web).
