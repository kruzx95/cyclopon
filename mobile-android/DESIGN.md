# CycloPon Rider Android — Design Direction

## Goal
Transform `mobile-android` from a thin WebView wrapper into an Android-native endurance cycling cockpit while preserving 100% backward compatibility with `TrackingService`, `LocationQueueDb`, and `cyclopon.my.id`.

## Brand & Visual Identity
- **Official Mark**: `ic_cyclopon_mark_dark.xml` (derived directly from `/icons/cyclopon-mark-dark.svg` `Orbit Cyclo-Eye`).
- **Wordmark**: `CYCLOPON` only, with no tagline or spec label beside it.
- **Icons**: Lucide vector drawables (`24dp` grid, `2dp` stroke, rounded caps/joins).
- **Theme**: Dark OLED Cockpit for outdoor visibility, low battery draw, and night brevet riding.

## Color Tokens (`res/values/colors.xml`)
- Base surface: `cp_bg_dark` (`#0B0F14`)
- Elevated card: `cp_surface_card` (`#131A22`)
- Subtle button surface: `cp_surface_subtle` (`#1E2936`)
- Border/divider: `cp_surface_border` (`#26323E`)
- Primary brand green: `cp_forest` (`#1C3E24`), pressed `cp_forest_dark` (`#142D1A`)
- Active GPS accent: `cp_status_active` (`#10B981`)
- Destructive / Stop GPS: `cp_danger` (`#B91C1C`)
- Text primary: `cp_text_primary` (`#F8FAFC`)
- Text secondary/muted: `cp_text_muted` (`#CBD5E1`)

## Dials
- **ENERGY**: 2 (Balanced, functional racing telemetry)
- **RHYTHM**: 2 (Clear separation between persistent header, hero GPS action, and metric rows)
- **MOTION**: 1 (Native ripple feedback and crisp state transitions only; no decorative loops)

## Completed Phases
1. **Phase 1 (Foundation)**: Semantic tokens, `<ripple>` button drawables, `48dp+` touch targets, `8dp+` spacing, official vector mark, non-color GPS status indicator, accessibility labels.
2. **Phase 2 (Native Cockpit & Bottom Navigation)**: Native GPS Cockpit tab (Start/Stop GPS hero control, BIB & Event card, real-time Sent/Queued/Last Fix/Mode metrics, Battery & Permission status) + 3-tab Bottom Navigation (`Cockpit`, `Rider`, `Live Map`).
3. **Phase 3 (WebView Resilience & Clean Integration)**: Horizontal loading progress bar, native offline/error retry view, and targeted cleanup CSS hiding `.landing-nav` and `.login-nav-bar` inside `CycloPonRiderAPK`.
4. **Phase 4 (Instant Tab Switching & Hero Polish)**: Separate kept-alive `riderWebView` and `liveMapWebView` with per-tab error/loading state and state restoration, plus centered icon+label hero GPS button.
5. **Phase 5 (Quick Reload & Wrap-Up)**: Header `btnRefreshWeb` (`48dp`, Lucide `rotate-cw`) shown on `Rider` and `Live Map` tabs so cached WebViews can be refreshed on demand.
