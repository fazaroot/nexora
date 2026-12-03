# NEXORA Architecture

## Layers

- `crates/nexora-core`: platform-independent Rust core. It owns SQLite migrations, local data stores, provider parsers/adapters, crypto indicators, BMKG parsing, VPS profile validation, SSH client logic, vault encryption, notification dedupe, and unit tests.
- `src-tauri`: Tauri 2 application shell. It exposes typed commands to the frontend, owns app state, initializes SQLite in the app data directory, and registers the notification plugin.
- `src`: React/TypeScript frontend. It owns the Neon Orange Glass design system, navigation, dashboard widgets, module pages, charts, utilities, and browser fallback storage for development previews.

## Data flow

The frontend calls Tauri commands through `src/lib/api.ts`. In a browser preview, the same API surface falls back to local storage for local modules and direct provider fetches where CORS permits. In the Android app, Rust performs provider requests and SSH connections so the WebView does not need broad network privileges. The app shell locks page zoom and horizontal overflow; only future document-viewer surfaces should opt into pinch zoom with the `zoom-allow` class. The homepage is a compact launcher/summary, while detailed data stays on each module page.

## Offline-first rules

- Notes, tasks, calendar events, world clocks, dashboard layout, settings, VPS profiles, watchlists, alerts, and notification history are local-first.
- Provider data is cached with `fetched_at` timestamps. The UI labels cached provider data as stale when it is older than the configured refresh interval or when a refresh fails.
- A failed provider request never becomes a zero price, zero magnitude, or healthy VPS metric.

## Module boundaries

- Saku VPS: profile CRUD, host-key records, connection history, SSH exec for read-only monitoring/tools, interactive SSH sessions, destructive-command confirmation, and an HP Ini local panel for device info, guarded directory browsing, and sandbox CLI commands.
- Crypto Intelligence: provider adapters, watchlists, alerts, OHLCV charts, calculated indicators, and cache/stale reporting. No custody and no trading.
- Gempa: BMKG feed parsing, local earthquake records, search/filter, detail, coordinate map plot, shakemap link/image when BMKG provides it, and deduped notifications.
- Time, Calendar, Notes, Tasks: local SQLite modules with offline CRUD.
- Utilities: independent frontend tools with no hidden network calls except explicit provider-backed actions.

## Android notes

Tauri 2 Android uses the system WebView. Desktop-only APIs are not assumed. Android OS notifications are sent through the Tauri notification plugin when the app process can run; exact background alarm behavior under HyperOS must be device-tested. Saved VPS secrets use a passphrase-derived encrypted vault; Android Keystore wrapping is a native-plugin hardening step and is not claimed until implemented and device-verified.
