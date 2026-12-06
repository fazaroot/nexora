export type PageId = 'dashboard' | 'vps' | 'crypto' | 'news' | 'gempa' | 'ai' | 'time' | 'calendar' | 'notes' | 'tasks' | 'notifications' | 'utilities' | 'logs' | 'settings' | 'about';

export interface AppInfo { name: string; version: string; tagline: string }
export interface DashboardWidget { widget_id: string; visible: boolean; position: number; size: string }
export interface VpsServer { id: string; name: string; host: string; port: number; username: string; auth_method: string; os: string; description: string; backup_path: string | null; status: string; last_connection_at: string | null; host_fingerprint: string | null; has_saved_secret: boolean; created_at: string; updated_at: string }
export interface VpsServerInput { id?: string | null; name: string; host: string; port: number; username: string; auth_method: string; os: string; description: string; backup_path: string | null }
export interface ConnectionHistory { id: string; server_id: string; status: string; message: string; host_fingerprint: string | null; created_at: string }
export interface AuthInput { password?: string | null; private_key?: string | null; key_passphrase?: string | null; use_saved_secret?: boolean; trust_host_key?: string | null }
export interface SshTestResult { connected: boolean; host_fingerprint: string; message: string }
export interface ExecOutput { stdout: string; stderr: string; exit_status: number | null; host_fingerprint: string }
export interface VpsMetrics { cpu_percent: number | null; ram_used_mb: number | null; ram_total_mb: number | null; disk_used_percent: number | null; disk_available: string | null; uptime_seconds: number | null; load_average: string | null; os: string | null; network_rx_bytes: number | null; network_tx_bytes: number | null; services_preview: string | null; raw_sections: [string, string][] }
export interface CryptoWatchlistItem { id: string; symbol: string; base_asset: string; quote_asset: string; group_name: string; pinned: boolean; position: number }
export interface CryptoAlert { id: string; symbol: string; kind: string; threshold: number; enabled: boolean; last_triggered_at: string | null }
export interface Ticker24h { symbol: string; price: number; change_percent_24h: number; high_24h: number; low_24h: number; volume_24h: number; quote_volume_24h: number; source: string; fetched_at: string }
export interface Kline { open_time: number; open: number; high: number; low: number; close: number; volume: number; close_time: number }
export interface GlobalMarket { total_market_cap_usd: number | null; total_volume_usd: number | null; market_cap_change_24h_percent: number | null; btc_dominance_percent: number | null; source: string; fetched_at: string }
export interface MarketCapAsset { id: string; symbol: string; name: string; price_usd: number | null; market_cap_usd: number | null; volume_24h_usd: number | null; change_percent_24h: number | null; source: string; fetched_at: string }
export interface CryptoOverview { tickers: Ticker24h[]; global: GlobalMarket | null; market_caps: MarketCapAsset[]; errors: string[] }
export interface IndicatorSet { sma_20: number | null; ema_20: number | null; rsi_14: number | null; macd: number | null; macd_signal: number | null; bollinger_upper: number | null; bollinger_middle: number | null; bollinger_lower: number | null; atr_14: number | null; calculated: boolean }
export interface TradePlanInput { mode: string; side: string; margin_usdt: number; entry_price: number; current_price: number; take_profit_price: number | null; stop_loss_price: number | null; leverage: number; fee_percent: number; maintenance_margin_percent: number }
export interface TradePlanOutput { quantity: number; notional_usdt: number; pnl_current_usdt: number; pnl_tp_usdt: number | null; pnl_sl_usdt: number | null; roi_current_percent: number; roi_tp_percent: number | null; roi_sl_percent: number | null; risk_reward: number | null; break_even_price: number; liquidation_price: number | null; fee_estimate_usdt: number }
export interface PositionSizeInput { account_balance_usdt: number; risk_percent: number; entry_price: number; stop_loss_price: number; leverage: number; fee_percent: number }
export interface PositionSizeOutput { risk_usdt: number; quantity: number; notional_usdt: number; margin_required_usdt: number }
export interface LadderInput { side: string; total_margin_usdt: number; start_price: number; steps: number; spacing_percent: number; leverage: number }
export interface LadderOutput { entries: { price: number; margin_usdt: number; quantity: number }[]; average_entry_price: number; total_quantity: number; total_notional_usdt: number }
export interface EarthquakeRecord { id: string; source: string; event_key: string; occurred_at: string; magnitude: number | null; depth_km: number | null; latitude: number | null; longitude: number | null; location: string; coordinates: string; potential: string | null; felt: string | null; shakemap: string | null; fetched_at: string }
export interface EarthquakeRefresh { records: EarthquakeRecord[]; inserted: number; errors: string[]; notifications_created: number }
export interface WeatherSummary { location: string; description: string; temperature_c: number | null; humidity_percent: number | null; wind_kmh: number | null; source: string; fetched_at: string }
export interface WorldClock { id: string; label: string; timezone: string; position: number }
export interface CalendarEvent { id: string; title: string; description: string; category: string; color: string; starts_at: string; ends_at: string; recurrence: string; reminder_minutes: number; created_at: string; updated_at: string }
export interface CalendarEventInput { id?: string | null; title: string; description: string; category: string; color: string; starts_at: string; ends_at: string; recurrence: string; reminder_minutes: number }
export interface Note { id: string; title: string; body: string; folder: string; tags: string[]; pinned: boolean; archived: boolean; created_at: string; updated_at: string }
export interface NoteInput { id?: string | null; title: string; body: string; folder: string; tags: string[]; pinned: boolean; archived: boolean }
export interface TaskItem { id: string; title: string; description: string; category: string; priority: string; due_at: string | null; completed: boolean; reminder_minutes: number; created_at: string; updated_at: string }
export interface AlarmItem { id: string; label: string; time: string; sound: string; repeat_days: string; enabled: boolean; last_fired_date: string | null; created_at: string; updated_at: string }
export interface AlarmInput { id?: string | null; label: string; time: string; sound: string; repeat_days: string; enabled: boolean }
export interface AlarmSoundInfo { id: string; name: string; bytes: number; mime: string }
export interface AlarmNativeStatus { available: boolean; exact_allowed: boolean; notification_allowed: boolean; full_screen_allowed: boolean; scheduled_count: number; next_trigger_at: number | null; message: string }
export interface TaskInput { id?: string | null; title: string; description: string; category: string; priority: string; due_at: string | null; completed: boolean; reminder_minutes: number }
export interface AiProvider { id: string; name: string; kind: string; base_url: string; model: string; has_api_key: boolean; created_at: string; updated_at: string }
export interface AiProviderInput { id?: string | null; name: string; kind: string; base_url: string; model: string; api_key?: string | null }
export interface AiMessage { role: string; content: string }
export interface AiChatOutput { text: string; provider_name: string; model: string }
export interface NotificationItem { id: string; category: string; title: string; body: string; source: string; external_id: string | null; read: boolean; created_at: string }
export interface StorageInfo { database_path: string; database_bytes: number; integrity: string; counts: [string, number][] }
export interface VaultStatus { configured: boolean; unlocked: boolean; biometric_enabled?: boolean }
export interface BiometricStatus { available: boolean; enabled: boolean; configured?: boolean; unlocked?: boolean; error?: string | null }
export interface LocationIntegrityResult { permission_granted: boolean; status: string; message: string; is_mock?: boolean; fresh?: boolean; provider?: string; latitude?: number; longitude?: number; accuracy_m?: number | null; speed_mps?: number | null; bearing_deg?: number | null; altitude_m?: number | null; time_ms?: number; age_seconds?: number; mock_apps?: string[] }
export interface LocalStorageVolume { label: string; path: string; total_bytes: number | null; available_bytes: number | null; used_percent: number | null }
export interface LocalDeviceInfo { os_name: string; os_version: string | null; sdk_version: string | null; manufacturer: string | null; brand: string | null; model: string | null; build_id: string | null; kernel: string | null; arch: string; cpu_model: string | null; cpu_cores: number | null; ram_total_bytes: number | null; ram_available_bytes: number | null; uptime_seconds: number | null; battery_percent: number | null; battery_status: string | null; storage: LocalStorageVolume[] }
export interface LocalRoot { label: string; path: string; writable: boolean }
export interface LocalFileEntry { name: string; path: string; is_dir: boolean; size_bytes: number | null; modified_at: string | null; extension: string | null }
export interface LocalDirectory { root_path: string; path: string; parent_path: string | null; entries: LocalFileEntry[] }
export interface LocalCommandOutput { command: string; cwd: string; stdout: string; stderr: string; exit_status: number | null; timed_out: boolean }
export interface SshSnippet { id: string; name: string; command: string; created_at: string; updated_at: string }
export interface SshSnippetInput { id?: string | null; name: string; command: string }
export interface SftpEntry { name: string; path: string; is_dir: boolean; size_bytes: number; modified_at: string | null }
export interface SftpList { path: string; entries: SftpEntry[]; host_fingerprint: string }
export interface FileTransferResult { message: string; bytes: number; local_path: string | null; remote_path: string; host_fingerprint: string }
export interface TradeJournalEntry { id: string; symbol: string; mode: string; side: string; margin_usdt: number; entry_price: number; take_profit_price: number | null; stop_loss_price: number | null; leverage: number; quantity: number; risk_reward: number | null; reason: string; outcome: string; pnl_usdt: number | null; created_at: string; updated_at: string }
export interface TradeJournalInput { id?: string | null; symbol: string; mode: string; side: string; margin_usdt: number; entry_price: number; take_profit_price: number | null; stop_loss_price: number | null; leverage: number; quantity: number; risk_reward: number | null; reason: string; outcome: string; pnl_usdt: number | null }
export interface CveMatch { cve_id: string; vendor_project: string; product: string; vulnerability_name: string; date_added: string; due_date: string; short_description: string; required_action: string; known_ransomware_campaign_use: string; matched_keywords: string[] }
export interface CveRefresh { matches: CveMatch[]; notifications_created: number; catalog_version: string | null; date_released: string | null; source: string; fetched_at: string }
export interface BackupInfo { path: string; bytes: number; created_at: string; restart_required: boolean; message: string }
export interface NetworkDiagnosticResult { target: string; dns_addresses: string[]; tcp_open: boolean | null; tcp_latency_ms: number | null; http_status: number | null; https_ok: boolean | null; tls_verified: boolean | null; cert_not_before: string | null; cert_not_after: string | null; cert_days_remaining: number | null; cert_subject: string | null; cert_issuer: string | null; cert_error: string | null; message: string; checked_at: string }
export interface PortScanPort { port: number; state: string; service: string; latency_ms: number | null; banner: string | null }
export interface PortScanResult { host: string; ip: string; ports: PortScanPort[]; open_count: number; note: string; scanned_at: string }
export interface WifiCurrent { connected: boolean; ssid: string | null; bssid: string | null; rssi: number | null; signal_percent: number | null; link_speed_mbps: number | null; rx_link_speed_mbps: number | null; tx_link_speed_mbps: number | null; frequency_mhz: number | null; channel: number | null; band: string | null; ip_address: string | null; gateway: string | null; dns_servers: string[]; netmask: string | null; prefix_length: number | null }
export interface WifiNetwork { ssid: string; bssid: string; rssi: number; signal_percent: number; frequency_mhz: number; channel: number | null; band: string | null; channel_width: string; center_freq0: number; capabilities: string; security: string; age_seconds: number }
export interface WifiChannelScore { band: string; channel: number; score: number; network_count: number; strongest_rssi: number | null }
export interface WifiAnalysisResult { status: string; permission_granted: boolean; wifi_enabled: boolean; scan_started: boolean; scan_throttled: boolean; message: string; current: WifiCurrent | null; networks: WifiNetwork[]; channel_scores: WifiChannelScore[]; recommendations: string[] }
export interface TcpPingResult { host: string; ip: string; port: number; attempts: number; successes: number; loss_percent: number; min_ms: number | null; avg_ms: number | null; max_ms: number | null; jitter_ms: number | null; samples_ms: number[]; message: string; checked_at: string }
export interface LanDevice { ip: string; label: string; open_ports: PortScanPort[]; latency_ms: number | null }
export interface LanDiscoveryResult { subnet: string; local_ip: string | null; gateway_hint: string | null; devices: LanDevice[]; scanned_hosts: number; note: string; scanned_at: string }
export interface SpeedTestResult { download_mbps: number | null; upload_mbps: number | null; latency_ms: number | null; jitter_ms: number | null; download_bytes: number; upload_bytes: number; server: string; message: string; checked_at: string }
export interface GithubRepo { full_name: string; html_url: string; description: string | null; language: string | null; stars: number; forks: number; open_issues: number; updated_at: string; owner_login: string }
export interface GithubSearchResult { query: string; sort: string; page: number; per_page: number; total_count: number; incomplete_results: boolean; repos: GithubRepo[]; source: string; fetched_at: string }
export interface PdfDiagramSection { title: string; points: string[]; keywords: string[] }
export interface PdfDiagramResult { title: string; summary: string; keywords: string[]; sections: PdfDiagramSection[]; mermaid: string; node_count: number; generated_at: string }
export interface DocumentExtractResult { file_name: string; format: string; method: string; text: string; char_count: number; word_count: number; sections: number; warnings: string[]; needs_ocr: boolean; ocr_kind: string | null }
export interface FinancialNewsArticle { title: string; url: string; domain: string; source_country: string; language: string; seen_at: string; image_url: string | null }
export interface FinancialNewsResult { articles: FinancialNewsArticle[]; category: string; query: string; source: string; fetched_at: string; from_cache: boolean; errors: string[] }
