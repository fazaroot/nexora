# Testing

## Automated checks

- `cargo test -p nexora-core`: database migrations, CRUD, provider parsers, indicators, BMKG dedupe, vault encryption, SSH risk classification, VPS metric parsers, and local device parsers/directory guards.
- `npm run build`: TypeScript and Vite production build.
- GitHub Actions: Rust tests, frontend build, Tauri Android debug APK build, APK zip inspection.

## Device checks still required

- Fresh install first screen on POCO M6.
- SSH connection to a real VPS with password and key auth.
- Host-key first-use confirmation and changed-key blocking.
- Terminal input/output, session close, and reconnect behavior.
- BMKG refresh and duplicate notification behavior.
- Crypto WebSocket reconnect and stale labels after network loss.
- Calendar/task reminders while the app is backgrounded and after screen-off periods.
- Notes autosave after app restart.
- Battery and memory behavior during long dashboard use.
