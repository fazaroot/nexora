# NEXORA

Your Personal Digital Command Center.

NEXORA is an Android-first personal productivity and information dashboard by Faza X Maulana, built with Rust, React, TypeScript, SQLite, and Tauri 2. It combines Saku VPS SSH management, a local phone device panel, crypto market information, BMKG earthquake monitoring, clocks, scheduling, notes, tasks, notifications, and personal utilities in one extensible application.

## Status

This repository is being built incrementally. The Rust core and React frontend are implemented as real modules; provider-backed data is fetched from documented public endpoints and cached with stale-data indicators. Device-only behavior such as Android background alarms, Keystore wrapping, and POCO M6 lifecycle behavior must be verified on a real device before it is claimed as proven.

## Development

```bash
npm install
npm run build
cargo test -p nexora-core
npm run tauri android init
npm run tauri:android:build
```

Android builds require JDK 17, Android SDK/NDK, and Rust Android targets. GitHub Actions prepares those tools in CI.

## Data sources

- Crypto prices and OHLCV: Binance public market-data mirror (`data-api.binance.vision`) with rate-limit and stale-cache handling.
- Crypto market-cap context: CoinGecko public API when reachable; responses are cached for five minutes, rate limits fall back to labeled cache when available, and failures are shown as unavailable instead of fabricated values. The line chart updates from Binance miniTicker WebSocket ticks while the Crypto page is visible.
- Earthquakes: BMKG open-data JSON feeds (`autogempa.json`, `gempaterkini.json`, `gempadirasakan.json`). BMKG is credited in the app. Notifications are for newly published information, not guaranteed advance warnings.
- Weather: BMKG public forecast API when the user configures an `adm4` region code.
- CVE watcher: CISA Known Exploited Vulnerabilities JSON feed, filtered locally by user keywords and deduped into notifications. CVE matches and Notification Center entries are paginated 5 per page with Previous/Next controls.
- GitHub Repo Search uses the public GitHub REST API search endpoint without a token; GitHub unauthenticated search rate limits apply.
- PDF Diagram builds a local structure diagram from extracted PDF text (text layer or OCR): title node, detected sections, key points, keywords, SVG rendering, and Mermaid export. It is a local heuristic summary, not an external AI interpretation.
- Financial news: GDELT DOC 2.0 API (free, no API key) for global financial headlines. GDELT provides titles and metadata, not full article bodies; NEXORA links to the original source and caches results with source/time labels.

## Security notes

- SSH host-key verification is enabled by default. Unknown host keys require explicit user confirmation; changed keys are blocked.
- VPS passwords and SSH private keys are never stored in plaintext SQLite columns. Saved secrets are encrypted with a passphrase-derived vault key. Optional biometric unlock wraps that vault key with an Android Keystore key that requires strong biometric authentication; the passphrase remains the fallback. SSH auth can be password, private key, or none for servers that explicitly allow none authentication.
- Network diagnostics read TLS certificate validity dates for port 443 by performing a TLS handshake and parsing the presented certificate; verification status is reported separately from expiry dates. Port Scan performs a Rust TCP connect scan with service guesses and short banners; the nmap binary is not bundled because non-root Android execution limits prevent shipping it as a normal executable. WiFi Analyzer uses Android WifiManager scan results and current connection info (location permission and Android scan throttling apply), LAN Discovery uses TCP connects to common ports on a private /24 subnet, Ping TCP measures TCP connect latency rather than ICMP, and Speed Test uses Cloudflare's measurement endpoints with about 25 MB download and 5 MB upload. UniFi Teleport, Ubiquiti-specific discovery, and Bluetooth LE scanning are not included.
- Alarms are scheduled with Android AlarmManager, show a high-priority notification, play sound through a foreground ringing service, reschedule after boot/time changes, and require the alarm PIN to stop. Built-in sounds use the Android alarm ringtone in the native service; custom sounds use the user-selected audio file copied into app storage (max 10 MB). Exact/full-screen/notification permissions and HyperOS background behavior still require POCO M6 verification; force-stopping the app clears Android schedules until NEXORA is opened again.
- AI Assistant connects to user-configured LLM providers (OpenAI-compatible providers such as ChatGPT/OpenAI, Grok/xAI, DeepSeek, OpenRouter, Groq, or a local endpoint, plus Anthropic/Claude and Google Gemini adapters). API keys are supplied by the user, encrypted with the NEXORA vault key, and never displayed after saving; provider usage costs belong to the user's provider account.
- Log Error stores capped local client error entries, Rust panic text, Android uncaught-exception stack traces, Android process-exit history, and navigation breadcrumbs so the last actions before a force close can be copied after reopening the app; logs can be cleared from the Log Error page. Android exit history can identify native crashes, ANR, signals, and low-memory kills even when no JavaScript log was written, and native/ANR traces are included when Android provides them.
- Anti Fake GPS checks Android's mock-location flag on a fresh location when available, falls back to the last known location, and lists visible apps requesting mock-location permission. NEXORA blocks its own UI when mock location is detected and asks the user to turn fake GPS off; it does not block other apps.
- SFTP transfers use the same SSH host-key verification and are limited to 25 MB per file; cron saving creates a backup of the previous crontab in the server home directory when one exists.
- Full backups export the SQLite database (including encrypted vault blobs) into a password-protected `.nexora` archive; import requires restarting the app.
- Crypto trading tools are simulations only: candlestick overlays, spot/futures PnL, TP/SL, liquidation-estimate, position-size, ladder calculators, and the trading journal do not place exchange orders.
- Crypto features are informational only. NEXORA does not custody assets or place trades.
- No API secrets are hardcoded.
