# CycloPon Rider Android — Design Direction

## Goal
Provide an Android-native Material 3 endurance cycling cockpit while preserving full backward compatibility with `TrackingService`, `LocationQueueDb`, and `cyclopon.my.id`.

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
- **Native Cockpit Tab**: Identity card (`BIB #`, rider name, event), hero `Mulai GPS` / `Stop GPS` `MaterialButton`, 2x2 real-time metrics (`TERKIRIM`, `ANTRE OFFLINE`, `FIX TERAKHIR`, `MODE GPS`), error banner, and Battery / Location permission status rows.
- **Bottom Navigation (`BottomNavigationView`)**: 3 real destinations (`Cockpit`, `Rider`, `Live Map`) backed by `riderWebView` and `liveMapWebView` kept alive for instant switching.
- **Live Map Event Sync**: Automatically detects `eventId` changes and reloads `/watch/{eventId}` without requiring an app restart.
- **WebView Resilience & Lifecycle**: Horizontal loading progress bar, native offline/error fallback with retry, header refresh button on WebView tabs, and full WebView cleanup in `onDestroy()`.
- **WebView Styling Bridge**: `assets/apk-native.css` remaps web surfaces to Material 3 Light tokens under `html.cp-apk` (never affects desktop web).
