import { invoke } from '@tauri-apps/api/core';
import type {
  AiChatOutput, AiMessage, AiProvider, AiProviderInput, AlarmInput, AlarmItem, AlarmNativeStatus, AlarmSoundInfo, AppInfo, AuthInput, CalendarEvent, CalendarEventInput, ConnectionHistory, CryptoAlert, CryptoOverview, CryptoWatchlistItem,
  DashboardWidget, DocumentExtractResult, EarthquakeRecord, EarthquakeRefresh, ExecOutput, IndicatorSet, Kline, LadderInput, LadderOutput, LocalCommandOutput, LocalDeviceInfo, LocalDirectory, LocalRoot, Note, NoteInput, NotificationItem, PositionSizeInput, PositionSizeOutput, TradePlanInput, TradePlanOutput,
  BackupInfo, BiometricStatus, CveRefresh, FileTransferResult, FinancialNewsResult, GithubSearchResult, LanDiscoveryResult, LocationIntegrityResult, NetworkDiagnosticResult, PdfDiagramResult, PortScanResult, SftpList, SpeedTestResult, SshSnippet, SshSnippetInput, SshTestResult, StorageInfo, TaskInput, TaskItem, TcpPingResult, Ticker24h, TradeJournalEntry, TradeJournalInput, VaultStatus, VpsMetrics, VpsServer, VpsServerInput, WeatherSummary, WifiAnalysisResult, WorldClock,
} from './types';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) throw new Error('Tauri runtime tidak tersedia');
  return invoke<T>(command, args);
}

const FALLBACK_KEY = 'nexora-fallback-v1';
interface FallbackState {
  settings: Record<string, string>;
  widgets: DashboardWidget[];
  servers: VpsServer[];
  history: ConnectionHistory[];
  watchlist: CryptoWatchlistItem[];
  alerts: CryptoAlert[];
  earthquakes: EarthquakeRecord[];
  clocks: WorldClock[];
  events: CalendarEvent[];
  notes: Note[];
  tasks: TaskItem[];
  alarms?: AlarmItem[];
  notifications: NotificationItem[];
  snippets?: SshSnippet[];
  tradeJournal?: TradeJournalEntry[];
}

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const defaultWidgets = ['clock', 'weather', 'vps', 'crypto', 'earthquake', 'schedule', 'notes', 'tasks', 'notifications', 'quick_actions'].map((widget_id, position) => ({ widget_id, visible: true, position, size: 'standard' }));

function loadFallback(): FallbackState {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) return JSON.parse(raw) as FallbackState;
  } catch { /* ignore */ }
  const state: FallbackState = {
    settings: {}, widgets: defaultWidgets, servers: [], history: [],
    watchlist: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map((symbol, index) => ({ id: uid(), symbol, base_asset: symbol.replace('USDT', ''), quote_asset: 'USDT', group_name: 'Main', pinned: index === 0, position: index })),
    alerts: [], earthquakes: [],
    clocks: [{ id: uid(), label: 'Jakarta', timezone: 'Asia/Jakarta', position: 0 }, { id: uid(), label: 'UTC', timezone: 'UTC', position: 1 }],
    events: [], notes: [], tasks: [], alarms: [], notifications: [], snippets: [], tradeJournal: [],
  };
  saveFallback(state);
  return state;
}
function saveFallback(state: FallbackState) { localStorage.setItem(FALLBACK_KEY, JSON.stringify(state)); }
function mutate<T>(fn: (state: FallbackState) => T): T { const state = loadFallback(); const result = fn(state); saveFallback(state); return result; }

function normalizeSymbol(input: string) {
  const cleaned = input.trim().toUpperCase().replace(/[-/_]/g, '');
  if (!cleaned) throw new Error('Simbol kosong');
  return cleaned.endsWith('USDT') || cleaned.endsWith('USD') ? cleaned : `${cleaned}USDT`;
}

async function fetchJson(url: string) {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (response.status === 429) throw new Error(`Provider rate limited: ${url}`);
  if (!response.ok) throw new Error(`Provider HTTP ${response.status}: ${url}`);
  return response.json();
}

function parseTicker(raw: any): Ticker24h {
  return { symbol: raw.symbol, price: Number(raw.lastPrice), change_percent_24h: Number(raw.priceChangePercent), high_24h: Number(raw.highPrice), low_24h: Number(raw.lowPrice), volume_24h: Number(raw.volume), quote_volume_24h: Number(raw.quoteVolume), source: 'Binance public market data', fetched_at: now() };
}

function calculateIndicators(klines: Kline[]): IndicatorSet {
  const closes = klines.map((k) => k.close);
  const sma = (values: number[], period: number) => values.length >= period ? values.slice(-period).reduce((a, b) => a + b, 0) / period : null;
  const ema = (values: number[], period: number) => {
    if (values.length < period) return null;
    let current = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    const multiplier = 2 / (period + 1);
    for (const value of values.slice(period)) current = (value - current) * multiplier + current;
    return current;
  };
  const sma20 = sma(closes, 20);
  let upper: number | null = null; let lower: number | null = null;
  if (sma20 !== null) {
    const slice = closes.slice(-20);
    const variance = slice.reduce((sum, value) => sum + (value - sma20) ** 2, 0) / 20;
    const std = Math.sqrt(variance);
    upper = sma20 + 2 * std; lower = sma20 - 2 * std;
  }
  return { sma_20: sma20, ema_20: ema(closes, 20), rsi_14: null, macd: null, macd_signal: null, bollinger_upper: upper, bollinger_middle: sma20, bollinger_lower: lower, atr_14: null, calculated: true };
}

function calculateTradePlan(input: TradePlanInput): TradePlanOutput {
  const dir = input.side === 'short' ? -1 : 1;
  const leverage = input.mode === 'spot' ? 1 : Math.min(125, Math.max(1, input.leverage));
  const fee = Math.min(0.1, Math.max(0, input.fee_percent / 100));
  const notional = input.margin_usdt * leverage;
  const quantity = notional / input.entry_price;
  const pnlAt = (price: number) => dir * (price - input.entry_price) * quantity - (notional * fee + quantity * price * fee);
  const pnlCurrent = pnlAt(input.current_price);
  const pnlTp = input.take_profit_price ? pnlAt(input.take_profit_price) : null;
  const pnlSl = input.stop_loss_price ? pnlAt(input.stop_loss_price) : null;
  const roi = (pnl: number) => pnl / input.margin_usdt * 100;
  const mmr = Math.min(0.5, Math.max(0, input.maintenance_margin_percent / 100));
  const liquidation = input.mode === 'futures' ? (dir > 0 ? input.entry_price * (1 - 1 / leverage + mmr) : input.entry_price * (1 + 1 / leverage - mmr)) : null;
  return { quantity, notional_usdt: notional, pnl_current_usdt: pnlCurrent, pnl_tp_usdt: pnlTp, pnl_sl_usdt: pnlSl, roi_current_percent: roi(pnlCurrent), roi_tp_percent: pnlTp === null ? null : roi(pnlTp), roi_sl_percent: pnlSl === null ? null : roi(pnlSl), risk_reward: pnlTp !== null && pnlSl !== null && pnlSl < 0 ? pnlTp / Math.abs(pnlSl) : null, break_even_price: dir > 0 ? input.entry_price * (1 + fee) / Math.max(0.000001, 1 - fee) : input.entry_price * (1 - fee) / (1 + fee), liquidation_price: liquidation && liquidation > 0 ? liquidation : null, fee_estimate_usdt: notional * fee + quantity * input.current_price * fee };
}

function calculatePositionSize(input: PositionSizeInput): PositionSizeOutput {
  const risk = input.account_balance_usdt * Math.max(0, input.risk_percent / 100);
  const fee = Math.min(0.1, Math.max(0, input.fee_percent / 100));
  const quantity = risk / (Math.abs(input.entry_price - input.stop_loss_price) + (input.entry_price + input.stop_loss_price) * fee);
  const notional = quantity * input.entry_price;
  return { risk_usdt: risk, quantity, notional_usdt: notional, margin_required_usdt: notional / Math.min(125, Math.max(1, input.leverage)) };
}

function calculateLadder(input: LadderInput): LadderOutput {
  const steps = Math.min(20, Math.max(1, Math.round(input.steps)));
  const spacing = Math.min(0.9, Math.max(0, input.spacing_percent / 100));
  const leverage = Math.min(125, Math.max(1, input.leverage));
  const marginEach = input.total_margin_usdt / steps;
  const entries = Array.from({ length: steps }, (_, index) => {
    const price = input.start_price * (input.side === 'short' ? (1 + spacing) ** index : (1 - spacing) ** index);
    return { price, margin_usdt: marginEach, quantity: marginEach * leverage / price };
  });
  const totalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  return { entries, average_entry_price: entries.reduce((sum, entry) => sum + entry.price * entry.quantity, 0) / totalQuantity, total_quantity: totalQuantity, total_notional_usdt: input.total_margin_usdt * leverage };
}

function parseBmkg(raw: any, source: string): EarthquakeRecord[] {
  const gempa = raw?.Infogempa?.gempa;
  const items = Array.isArray(gempa) ? gempa : gempa ? [gempa] : [];
  return items.map((item: any) => {
    const coords = String(item.Coordinates ?? '');
    const [lat, lon] = coords.split(',').map((v: string) => Number(v.trim()));
    const occurred = item.DateTime ?? `${item.Tanggal ?? ''} ${item.Jam ?? ''}`;
    const magnitude = Number(String(item.Magnitude ?? '').replace(',', '.')) || null;
    const depth = Number(String(item.Kedalaman ?? '').split(' ')[0]) || null;
    const event_key = `${occurred}|${coords}|${magnitude ?? ''}|${item.Wilayah ?? ''}`;
    return { id: uid(), source, event_key, occurred_at: occurred, magnitude, depth_km: depth, latitude: Number.isFinite(lat) ? lat : null, longitude: Number.isFinite(lon) ? lon : null, location: item.Wilayah ?? 'Lokasi tidak tersedia', coordinates: coords, potential: item.Potensi ?? null, felt: item.Dirasakan ?? null, shakemap: item.Shakemap ?? null, fetched_at: now() };
  });
}

export const api = {
  isTauri,
  async appInfo(): Promise<AppInfo> { return isTauri ? call('app_info') : { name: 'NEXORA', version: '0.1.0-web-preview', tagline: 'Your Personal Digital Command Center' }; },
  async storageInfo(): Promise<StorageInfo> {
    if (isTauri) return call('storage_info');
    const state = loadFallback();
    return { database_path: 'Browser localStorage preview', database_bytes: localStorage.getItem(FALLBACK_KEY)?.length ?? 0, integrity: 'preview', counts: [['notes', state.notes.length], ['tasks', state.tasks.length], ['vps_servers', state.servers.length]] };
  },
  async listSettings(): Promise<[string, string][]> { return isTauri ? call('list_settings') : Object.entries(loadFallback().settings); },
  async setSetting(key: string, value: string) { if (isTauri) return call('set_setting', { key, value }); mutate((s) => { s.settings[key] = value; }); },
  async dashboardLayout(): Promise<DashboardWidget[]> { return isTauri ? call('dashboard_layout') : loadFallback().widgets; },
  async saveDashboardLayout(widgets: DashboardWidget[]) { if (isTauri) return call('save_dashboard_layout', { widgets }); mutate((s) => { s.widgets = widgets; }); },

  async listVpsServers(): Promise<VpsServer[]> { return isTauri ? call('list_vps_servers') : loadFallback().servers; },
  async saveVpsServer(input: VpsServerInput): Promise<VpsServer> {
    if (isTauri) return call('save_vps_server', { input });
    return mutate((s) => {
      const existing = input.id ? s.servers.find((server) => server.id === input.id) : undefined;
      const server: VpsServer = { id: input.id ?? uid(), name: input.name, host: input.host, port: input.port, username: input.username, auth_method: input.auth_method, os: input.os, description: input.description, backup_path: input.backup_path, status: existing?.status ?? 'unknown', last_connection_at: existing?.last_connection_at ?? null, host_fingerprint: existing?.host_fingerprint ?? null, has_saved_secret: false, created_at: existing?.created_at ?? now(), updated_at: now() };
      s.servers = existing ? s.servers.map((item) => item.id === server.id ? server : item) : [...s.servers, server];
      return server;
    });
  },
  async deleteVpsServer(serverId: string) { if (isTauri) return call('delete_vps_server', { serverId }); mutate((s) => { s.servers = s.servers.filter((server) => server.id !== serverId); }); },
  async vpsConnectionHistory(serverId: string): Promise<ConnectionHistory[]> { return isTauri ? call('vps_connection_history', { serverId }) : loadFallback().history.filter((item) => item.server_id === serverId); },
  async vaultStatus(): Promise<VaultStatus> { return isTauri ? call('vault_status') : { configured: false, unlocked: false }; },
  async vaultSetup(passphrase: string) { if (!isTauri) throw new Error('Vault aman hanya tersedia di aplikasi Tauri/Android'); return call('vault_setup', { passphrase }); },
  async vaultUnlock(passphrase: string) { if (!isTauri) throw new Error('Vault aman hanya tersedia di aplikasi Tauri/Android'); return call('vault_unlock', { passphrase }); },
  async vaultLock() { if (isTauri) return call('vault_lock'); },
  async biometricStatus(): Promise<BiometricStatus> { return isTauri ? call('biometric_status') : { available: false, enabled: false, error: 'Biometric hanya tersedia di Android' }; },
  async biometricEnable(): Promise<BiometricStatus> { if (!isTauri) throw new Error('Biometric hanya tersedia di Android'); return call('biometric_enable'); },
  async biometricUnlock(): Promise<BiometricStatus> { if (!isTauri) throw new Error('Biometric hanya tersedia di Android'); return call('biometric_unlock'); },
  async biometricDisable(): Promise<BiometricStatus> { if (!isTauri) throw new Error('Biometric hanya tersedia di Android'); return call('biometric_disable'); },
  async saveVpsSecret(serverId: string, kind: string, secret: string) { if (!isTauri) throw new Error('Secret tidak disimpan di browser preview'); return call('save_vps_secret', { serverId, kind, secret }); },
  async deleteVpsSecret(serverId: string, kind: string) { if (isTauri) return call('delete_vps_secret', { serverId, kind }); },
  async vpsTestConnection(serverId: string, auth: AuthInput): Promise<SshTestResult> { if (!isTauri) throw new Error('SSH hanya tersedia di aplikasi Tauri/Android'); return call('vps_test_connection', { serverId, auth }); },
  async vpsMetrics(serverId: string, auth: AuthInput): Promise<VpsMetrics> { if (!isTauri) throw new Error('SSH hanya tersedia di aplikasi Tauri/Android'); return call('vps_metrics', { serverId, auth }); },
  async vpsTool(serverId: string, tool: string, auth: AuthInput): Promise<ExecOutput> { if (!isTauri) throw new Error('SSH hanya tersedia di aplikasi Tauri/Android'); return call('vps_tool', { serverId, tool, auth }); },
  async listSshSnippets(): Promise<SshSnippet[]> { return isTauri ? call('list_ssh_snippets') : (loadFallback().snippets ?? []); },
  async saveSshSnippet(input: SshSnippetInput): Promise<SshSnippet> {
    if (isTauri) return call('save_ssh_snippet', { input });
    return mutate((s) => { s.snippets = s.snippets ?? []; const existing = input.id ? s.snippets.find((item) => item.id === input.id) : undefined; const snippet: SshSnippet = { id: input.id ?? uid(), name: input.name, command: input.command, created_at: existing?.created_at ?? now(), updated_at: now() }; s.snippets = existing ? s.snippets.map((item) => item.id === snippet.id ? snippet : item) : [...s.snippets, snippet]; return snippet; });
  },
  async deleteSshSnippet(snippetId: string) { if (isTauri) return call('delete_ssh_snippet', { snippetId }); mutate((s) => { s.snippets = (s.snippets ?? []).filter((item) => item.id !== snippetId); }); },
  async vpsCronGet(serverId: string, auth: AuthInput): Promise<ExecOutput> { if (!isTauri) throw new Error('Cron SSH hanya tersedia di aplikasi Tauri/Android'); return call('vps_cron_get', { serverId, auth }); },
  async vpsCronSet(serverId: string, auth: AuthInput, content: string): Promise<ExecOutput> { if (!isTauri) throw new Error('Cron SSH hanya tersedia di aplikasi Tauri/Android'); return call('vps_cron_set', { serverId, auth, content }); },
  async sftpList(serverId: string, auth: AuthInput, path: string): Promise<SftpList> { if (!isTauri) throw new Error('SFTP hanya tersedia di aplikasi Tauri/Android'); return call('sftp_list', { serverId, auth, path }); },
  async sftpDownload(serverId: string, auth: AuthInput, remotePath: string, rootPath: string, localPath: string): Promise<FileTransferResult> { if (!isTauri) throw new Error('SFTP hanya tersedia di aplikasi Tauri/Android'); return call('sftp_download', { serverId, auth, remotePath, rootPath, localPath }); },
  async sftpUpload(serverId: string, auth: AuthInput, remotePath: string, rootPath: string, localPath: string): Promise<FileTransferResult> { if (!isTauri) throw new Error('SFTP hanya tersedia di aplikasi Tauri/Android'); return call('sftp_upload', { serverId, auth, remotePath, rootPath, localPath }); },
  async sshOpenSession(serverId: string, auth: AuthInput): Promise<{ session_id: string; host_fingerprint: string }> { if (!isTauri) throw new Error('SSH hanya tersedia di aplikasi Tauri/Android'); return call('ssh_open_session', { serverId, auth }); },
  async sshSendInput(sessionId: string, input: string, confirmedDestructive: boolean) { if (!isTauri) throw new Error('SSH hanya tersedia di aplikasi Tauri/Android'); return call('ssh_send_input', { sessionId, input, confirmedDestructive }); },
  async sshPollOutput(sessionId: string): Promise<string> { if (!isTauri) return ''; return call('ssh_poll_output', { sessionId }); },
  async sshCloseSession(sessionId: string) { if (isTauri) return call('ssh_close_session', { sessionId }); },
  async classifyCommand(command: string): Promise<{ destructive: boolean; reason: string | null }> {
    if (isTauri) return call('classify_command', { command });
    const lower = command.toLowerCase();
    const hit = ['rm -rf', 'mkfs', 'dd if=', 'shutdown', 'reboot', 'systemctl stop', 'docker system prune', 'drop database'].find((pattern) => lower.includes(pattern));
    return { destructive: Boolean(hit), reason: hit ?? null };
  },
  async localDeviceInfo(): Promise<LocalDeviceInfo> { if (!isTauri) throw new Error('Info perangkat lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_device_info'); },
  async localRoots(): Promise<LocalRoot[]> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_roots_command'); },
  async localListDirectory(rootPath: string, path: string): Promise<LocalDirectory> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_list_directory', { rootPath, path }); },
  async localCreateDirectory(rootPath: string, path: string, name: string): Promise<LocalDirectory> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_create_directory', { rootPath, path, name }); },
  async localRenameEntry(rootPath: string, path: string, newName: string): Promise<LocalDirectory> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_rename_entry', { rootPath, path, newName }); },
  async localDeleteEntry(rootPath: string, path: string): Promise<LocalDirectory> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_delete_entry', { rootPath, path }); },
  async localReadText(rootPath: string, path: string): Promise<string> { if (!isTauri) throw new Error('Directory lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_read_text', { rootPath, path }); },
  async localRunCommand(rootPath: string, cwd: string, command: string, confirmedDestructive: boolean): Promise<LocalCommandOutput> { if (!isTauri) throw new Error('CLI lokal hanya tersedia di aplikasi Tauri/Android'); return call('local_run_command', { rootPath, cwd, command, confirmedDestructive }); },

  async listWatchlist(): Promise<CryptoWatchlistItem[]> { return isTauri ? call('list_watchlist') : loadFallback().watchlist; },
  async addWatchlist(symbol: string, groupName: string): Promise<CryptoWatchlistItem> {
    if (isTauri) return call('add_watchlist', { symbol, groupName });
    return mutate((s) => {
      const normalized = normalizeSymbol(symbol);
      const existing = s.watchlist.find((item) => item.symbol === normalized && item.group_name === groupName);
      if (existing) return existing;
      const item = { id: uid(), symbol: normalized, base_asset: normalized.replace('USDT', ''), quote_asset: 'USDT', group_name: groupName, pinned: false, position: Date.now() };
      s.watchlist.push(item); return item;
    });
  },
  async updateWatchlist(itemId: string, pinned: boolean, groupName: string, position: number) { if (isTauri) return call('update_watchlist', { itemId, pinned, groupName, position }); mutate((s) => { const item = s.watchlist.find((i) => i.id === itemId); if (item) { item.pinned = pinned; item.group_name = groupName; item.position = position; } }); },
  async deleteWatchlist(itemId: string) { if (isTauri) return call('delete_watchlist', { itemId }); mutate((s) => { s.watchlist = s.watchlist.filter((item) => item.id !== itemId); }); },
  async listAlerts(): Promise<CryptoAlert[]> { return isTauri ? call('list_alerts') : loadFallback().alerts; },
  async saveAlert(symbol: string, kind: string, threshold: number): Promise<CryptoAlert> {
    if (isTauri) return call('save_alert', { symbol, kind, threshold });
    return mutate((s) => { const alert = { id: uid(), symbol: normalizeSymbol(symbol), kind, threshold, enabled: true, last_triggered_at: null }; s.alerts.push(alert); return alert; });
  },
  async deleteAlert(alertId: string) { if (isTauri) return call('delete_alert', { alertId }); mutate((s) => { s.alerts = s.alerts.filter((alert) => alert.id !== alertId); }); },
  async cryptoOverview(): Promise<CryptoOverview> {
    if (isTauri) return call('crypto_overview');
    const watchlist = loadFallback().watchlist;
    const symbols = Array.from(new Set([...watchlist.map((i) => i.symbol), 'BTCUSDT', 'ETHUSDT', 'SOLUSDT'])).slice(0, 12);
    const tickers: Ticker24h[] = []; const errors: string[] = [];
    for (const symbol of symbols) {
      try { tickers.push(parseTicker(await fetchJson(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${symbol}`))); } catch (error) { errors.push(`${symbol}: ${String(error)}`); }
    }
    let global = null; let market_caps: CryptoOverview['market_caps'] = [];
    try { const raw = await fetchJson('https://api.coingecko.com/api/v3/global'); global = { total_market_cap_usd: raw.data?.total_market_cap?.usd ?? null, total_volume_usd: raw.data?.total_volume?.usd ?? null, market_cap_change_24h_percent: raw.data?.market_cap_change_percentage_24h_usd ?? null, btc_dominance_percent: raw.data?.market_cap_percentage?.btc ?? null, source: 'CoinGecko public API', fetched_at: now() }; } catch (error) { errors.push(`CoinGecko global: ${String(error)}`); }
    try { const raw = await fetchJson('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana&order=market_cap_desc&per_page=10&page=1&sparkline=false'); market_caps = raw.map((row: any) => ({ id: row.id, symbol: String(row.symbol).toUpperCase(), name: row.name, price_usd: row.current_price ?? null, market_cap_usd: row.market_cap ?? null, volume_24h_usd: row.total_volume ?? null, change_percent_24h: row.price_change_percentage_24h ?? null, source: 'CoinGecko public API', fetched_at: now() })); } catch (error) { errors.push(`CoinGecko markets: ${String(error)}`); }
    return { tickers, global, market_caps, errors };
  },
  async cryptoTicker(symbol: string): Promise<Ticker24h> { return isTauri ? call('crypto_ticker', { symbol }) : parseTicker(await fetchJson(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${normalizeSymbol(symbol)}`)); },
  async cryptoKlines(symbol: string, interval: string, limit: number): Promise<Kline[]> {
    if (isTauri) return call('crypto_klines', { symbol, interval, limit });
    const raw = await fetchJson(`https://data-api.binance.vision/api/v3/klines?symbol=${normalizeSymbol(symbol)}&interval=${interval}&limit=${limit}`);
    return raw.map((row: any[]) => ({ open_time: row[0], open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]), close_time: row[6] }));
  },
  async cryptoIndicators(klines: Kline[]): Promise<IndicatorSet> { return isTauri ? call('crypto_indicators', { klines }) : calculateIndicators(klines); },
  async cryptoTradePlan(input: TradePlanInput): Promise<TradePlanOutput> { return isTauri ? call('crypto_trade_plan', { input }) : calculateTradePlan(input); },
  async cryptoPositionSize(input: PositionSizeInput): Promise<PositionSizeOutput> { return isTauri ? call('crypto_position_size', { input }) : calculatePositionSize(input); },
  async cryptoLadder(input: LadderInput): Promise<LadderOutput> { return isTauri ? call('crypto_ladder', { input }) : calculateLadder(input); },
  async listTradeJournal(): Promise<TradeJournalEntry[]> { return isTauri ? call('list_trade_journal') : (loadFallback().tradeJournal ?? []); },
  async saveTradeJournal(input: TradeJournalInput): Promise<TradeJournalEntry> {
    if (isTauri) return call('save_trade_journal', { input });
    return mutate((s) => { s.tradeJournal = s.tradeJournal ?? []; const existing = input.id ? s.tradeJournal.find((item) => item.id === input.id) : undefined; const entry: TradeJournalEntry = { ...input, id: input.id ?? uid(), symbol: normalizeSymbol(input.symbol), created_at: existing?.created_at ?? now(), updated_at: now() }; s.tradeJournal = existing ? s.tradeJournal.map((item) => item.id === entry.id ? entry : item) : [entry, ...s.tradeJournal]; return entry; });
  },
  async deleteTradeJournal(entryId: string) { if (isTauri) return call('delete_trade_journal', { entryId }); mutate((s) => { s.tradeJournal = (s.tradeJournal ?? []).filter((item) => item.id !== entryId); }); },
  async cveRefresh(keywords: string[]): Promise<CveRefresh> {
    if (isTauri) return call('cve_refresh', { keywords });
    const raw = await fetchJson('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json');
    const normalized = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
    const matches = (raw.vulnerabilities ?? []).filter((row: any) => normalized.some((k) => `${row.cveID} ${row.vendorProject} ${row.product} ${row.vulnerabilityName} ${row.shortDescription}`.toLowerCase().includes(k))).slice(0, 50).map((row: any) => ({ cve_id: row.cveID, vendor_project: row.vendorProject, product: row.product, vulnerability_name: row.vulnerabilityName, date_added: row.dateAdded, due_date: row.dueDate, short_description: row.shortDescription, required_action: row.requiredAction, known_ransomware_campaign_use: row.knownRansomwareCampaignUse, matched_keywords: normalized.filter((k) => `${row.cveID} ${row.vendorProject} ${row.product} ${row.vulnerabilityName} ${row.shortDescription}`.toLowerCase().includes(k)) }));
    let notifications_created = 0;
    mutate((s) => { for (const item of matches) { if (!s.notifications.some((n) => n.category === 'cve' && n.external_id === item.cve_id)) { s.notifications.unshift({ id: uid(), category: 'cve', title: `CVE KEV: ${item.cve_id} ${item.product}`, body: `${item.vendor_project} • ${item.vulnerability_name} • Due ${item.due_date}`, source: 'CISA KEV', external_id: item.cve_id, read: false, created_at: now() }); notifications_created += 1; } } });
    return { matches, notifications_created, catalog_version: raw.catalogVersion ?? null, date_released: raw.dateReleased ?? null, source: 'CISA Known Exploited Vulnerabilities', fetched_at: now() };
  },
  async exportEncryptedBackup(password: string): Promise<BackupInfo> { if (!isTauri) throw new Error('Backup database hanya tersedia di aplikasi Tauri/Android'); return call('export_encrypted_backup', { password }); },
  async listEncryptedBackups(): Promise<BackupInfo[]> { return isTauri ? call('list_encrypted_backups') : []; },
  async importEncryptedBackup(path: string, password: string): Promise<BackupInfo> { if (!isTauri) throw new Error('Backup database hanya tersedia di aplikasi Tauri/Android'); return call('import_encrypted_backup', { path, password }); },
  async networkDiagnose(host: string, port: number): Promise<NetworkDiagnosticResult> { if (!isTauri) throw new Error('Diagnostik TCP/DNS hanya tersedia di aplikasi Tauri/Android'); return call('network_diagnose', { host, port }); },
  async portScan(host: string, ports: string): Promise<PortScanResult> { if (!isTauri) throw new Error('Port scan hanya tersedia di aplikasi Tauri/Android'); return call('port_scan', { host, ports }); },
  async wifiAnalyze(): Promise<WifiAnalysisResult> { if (!isTauri) throw new Error('WiFi Analyzer hanya tersedia di aplikasi Android'); return call('wifi_analyze'); },
  async tcpPing(host: string, port: number, count: number): Promise<TcpPingResult> { if (!isTauri) throw new Error('Ping TCP hanya tersedia di aplikasi Tauri/Android'); return call('tcp_ping', { host, port, count }); },
  async lanDiscovery(subnet?: string): Promise<LanDiscoveryResult> { if (!isTauri) throw new Error('LAN Discovery hanya tersedia di aplikasi Tauri/Android'); return call('lan_discovery', { subnet: subnet?.trim() || null }); },
  async speedTest(): Promise<SpeedTestResult> { if (!isTauri) throw new Error('Speed Test hanya tersedia di aplikasi Tauri/Android'); return call('speed_test'); },
  async githubSearchRepositories(query: string, sort: string, language: string, page: number): Promise<GithubSearchResult> {
    if (isTauri) return call('github_search_repositories', { query, sort, language: language.trim() || null, page });
    const builtQuery = `${query.trim()}${language.trim() ? ` language:${language.trim()}` : ''}`;
    const params = new URLSearchParams({ q: builtQuery, per_page: '5', page: String(page) });
    if (sort !== 'best') { params.set('sort', sort); params.set('order', 'desc'); }
    const response = await fetch(`https://api.github.com/search/repositories?${params.toString()}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (response.status === 403) throw new Error('GitHub membatasi pencarian tanpa token (rate limit). Tunggu sebentar lalu coba lagi.');
    if (!response.ok) throw new Error(`GitHub Search HTTP ${response.status}`);
    const raw = await response.json() as any;
    return { query: builtQuery, sort, page, per_page: 5, total_count: raw.total_count ?? 0, incomplete_results: Boolean(raw.incomplete_results), repos: (raw.items ?? []).map((item: any) => ({ full_name: item.full_name, html_url: item.html_url, description: item.description ?? null, language: item.language ?? null, stars: item.stargazers_count ?? 0, forks: item.forks_count ?? 0, open_issues: item.open_issues_count ?? 0, updated_at: item.updated_at, owner_login: item.owner?.login ?? '' })), source: 'GitHub REST API Search Repositories', fetched_at: now() };
  },

  async earthquakeRefresh(): Promise<EarthquakeRefresh> {
    if (isTauri) return call('earthquake_refresh');
    const feeds: [string, string][] = [['https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', 'BMKG autogempa'], ['https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json', 'BMKG gempaterkini'], ['https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json', 'BMKG gempadirasakan']];
    const errors: string[] = []; const fetched: EarthquakeRecord[] = [];
    for (const [url, source] of feeds) { try { fetched.push(...parseBmkg(await fetchJson(url), source)); } catch (error) { errors.push(`${source}: ${String(error)}`); } }
    let inserted = 0; let notifications_created = 0;
    const records = mutate((s) => {
      for (const record of fetched) {
        if (!s.earthquakes.some((item) => item.event_key === record.event_key)) { s.earthquakes.push(record); inserted += 1; }
        const external = record.event_key;
        if (!s.notifications.some((n) => n.category === 'earthquake' && n.external_id === external)) { s.notifications.unshift({ id: uid(), category: 'earthquake', title: `Gempa M${record.magnitude ?? '?'} ${record.location}`, body: `${record.occurred_at} • Sumber: BMKG`, source: 'BMKG', external_id: external, read: false, created_at: now() }); notifications_created += 1; }
      }
      s.earthquakes.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
      return s.earthquakes;
    });
    return { records, inserted, errors, notifications_created };
  },
  async listEarthquakes(query?: string, minMagnitude?: number): Promise<EarthquakeRecord[]> {
    if (isTauri) return call('list_earthquakes', { query: query ?? null, minMagnitude: minMagnitude ?? null });
    return loadFallback().earthquakes.filter((record) => (!query || record.location.toLowerCase().includes(query.toLowerCase())) && (minMagnitude === undefined || (record.magnitude ?? 0) >= minMagnitude));
  },
  async earthquakeDistance(lat1: number, lon1: number, lat2: number, lon2: number): Promise<number> {
    if (isTauri) return call('earthquake_distance', { lat1, lon1, lat2, lon2 });
    const rad = (v: number) => v * Math.PI / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
  },
  async weatherFetch(adm4: string): Promise<WeatherSummary> {
    if (isTauri) return call('weather_fetch', { adm4 });
    const raw = await fetchJson(`https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=${encodeURIComponent(adm4)}`);
    const first = raw?.data?.[0]?.cuaca?.[0]?.[0] ?? {};
    return { location: raw?.data?.[0]?.lokasi?.desa ?? raw?.data?.[0]?.lokasi?.kecamatan ?? 'Lokasi BMKG', description: first.weather_desc ?? 'Prakiraan BMKG tersedia', temperature_c: first.t ?? null, humidity_percent: first.hu ?? null, wind_kmh: first.ws ?? null, source: 'BMKG', fetched_at: now() };
  },

  async listWorldClocks(): Promise<WorldClock[]> { return isTauri ? call('list_world_clocks') : loadFallback().clocks; },
  async saveWorldClock(label: string, timezone: string): Promise<WorldClock> { if (isTauri) return call('save_world_clock', { label, timezone }); return mutate((s) => { const clock = { id: uid(), label, timezone, position: Date.now() }; s.clocks.push(clock); return clock; }); },
  async deleteWorldClock(clockId: string) { if (isTauri) return call('delete_world_clock', { clockId }); mutate((s) => { s.clocks = s.clocks.filter((clock) => clock.id !== clockId); }); },
  async listEvents(): Promise<CalendarEvent[]> { return isTauri ? call('list_events') : loadFallback().events; },
  async saveEvent(input: CalendarEventInput): Promise<CalendarEvent> {
    if (isTauri) return call('save_event', { input });
    return mutate((s) => { const existing = input.id ? s.events.find((e) => e.id === input.id) : undefined; const event: CalendarEvent = { id: input.id ?? uid(), title: input.title, description: input.description, category: input.category, color: input.color, starts_at: input.starts_at, ends_at: input.ends_at, recurrence: input.recurrence, reminder_minutes: input.reminder_minutes, created_at: existing?.created_at ?? now(), updated_at: now() }; s.events = existing ? s.events.map((e) => e.id === event.id ? event : e) : [...s.events, event]; return event; });
  },
  async deleteEvent(eventId: string) { if (isTauri) return call('delete_event', { eventId }); mutate((s) => { s.events = s.events.filter((event) => event.id !== eventId); }); },
  async listNotes(query?: string, includeArchived = false): Promise<Note[]> {
    if (isTauri) return call('list_notes', { query: query ?? null, includeArchived });
    return loadFallback().notes.filter((note) => (includeArchived || !note.archived) && (!query || `${note.title} ${note.body}`.toLowerCase().includes(query.toLowerCase()))).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
  },
  async saveNote(input: NoteInput): Promise<Note> {
    if (isTauri) return call('save_note', { input });
    return mutate((s) => { const existing = input.id ? s.notes.find((n) => n.id === input.id) : undefined; const note: Note = { id: input.id ?? uid(), title: input.title, body: input.body, folder: input.folder, tags: input.tags, pinned: input.pinned, archived: input.archived, created_at: existing?.created_at ?? now(), updated_at: now() }; s.notes = existing ? s.notes.map((n) => n.id === note.id ? note : n) : [note, ...s.notes]; return note; });
  },
  async deleteNote(noteId: string) { if (isTauri) return call('delete_note', { noteId }); mutate((s) => { s.notes = s.notes.filter((note) => note.id !== noteId); }); },
  async listTasks(): Promise<TaskItem[]> { return isTauri ? call('list_tasks') : loadFallback().tasks; },
  async saveTask(input: TaskInput): Promise<TaskItem> {
    if (isTauri) return call('save_task', { input });
    return mutate((s) => { const existing = input.id ? s.tasks.find((t) => t.id === input.id) : undefined; const task: TaskItem = { id: input.id ?? uid(), title: input.title, description: input.description, category: input.category, priority: input.priority, due_at: input.due_at, completed: input.completed, reminder_minutes: input.reminder_minutes, created_at: existing?.created_at ?? now(), updated_at: now() }; s.tasks = existing ? s.tasks.map((t) => t.id === task.id ? task : t) : [task, ...s.tasks]; return task; });
  },
  async deleteTask(taskId: string) { if (isTauri) return call('delete_task', { taskId }); mutate((s) => { s.tasks = s.tasks.filter((task) => task.id !== taskId); }); },
  async listAlarms(): Promise<AlarmItem[]> { return isTauri ? call('list_alarms') : (loadFallback().alarms ?? []); },
  async saveAlarm(input: AlarmInput): Promise<AlarmItem> {
    if (isTauri) return call('save_alarm', { input });
    return mutate((s) => { s.alarms = s.alarms ?? []; const existing = input.id ? s.alarms.find((alarm) => alarm.id === input.id) : undefined; const alarm: AlarmItem = { id: input.id ?? uid(), label: input.label, time: input.time, sound: input.sound, repeat_days: input.repeat_days, enabled: input.enabled, last_fired_date: existing?.last_fired_date ?? null, created_at: existing?.created_at ?? now(), updated_at: now() }; s.alarms = existing ? s.alarms.map((item) => item.id === alarm.id ? alarm : item) : [alarm, ...s.alarms]; return alarm; });
  },
  async deleteAlarm(alarmId: string) { if (isTauri) return call('delete_alarm', { alarmId }); mutate((s) => { s.alarms = (s.alarms ?? []).filter((alarm) => alarm.id !== alarmId); }); },
  async markAlarmFired(alarmId: string, date: string) { if (isTauri) return call('mark_alarm_fired', { alarmId, date }); mutate((s) => { const alarm = (s.alarms ?? []).find((item) => item.id === alarmId); if (alarm) alarm.last_fired_date = date; }); },
  async setAlarmPin(pin: string) {
    if (isTauri) return call('set_alarm_pin', { pin });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    mutate((s) => { s.settings.alarm_pin_hash_preview = hash; });
  },
  async alarmPinSet(): Promise<boolean> { return isTauri ? call('alarm_pin_set') : Boolean(loadFallback().settings.alarm_pin_hash_preview); },
  async verifyAlarmPin(pin: string): Promise<boolean> {
    if (isTauri) return call('verify_alarm_pin', { pin });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return loadFallback().settings.alarm_pin_hash_preview === hash;
  },
  async syncNativeAlarms(): Promise<AlarmNativeStatus> { return isTauri ? call('sync_native_alarms') : { available: false, exact_allowed: false, notification_allowed: false, full_screen_allowed: false, scheduled_count: 0, next_trigger_at: null, message: 'Alarm native hanya tersedia di Android' }; },
  async alarmNativeStatus(): Promise<AlarmNativeStatus> { return isTauri ? call('alarm_native_status') : { available: false, exact_allowed: false, notification_allowed: false, full_screen_allowed: false, scheduled_count: 0, next_trigger_at: null, message: 'Alarm native hanya tersedia di Android' }; },
  async ringingAlarm(): Promise<AlarmItem | null> { return isTauri ? call('ringing_alarm') : null; },
  async stopNativeAlarm(): Promise<AlarmNativeStatus> { return isTauri ? call('stop_native_alarm') : { available: false, exact_allowed: false, notification_allowed: false, full_screen_allowed: false, scheduled_count: 0, next_trigger_at: null, message: 'Alarm native hanya tersedia di Android' }; },
  async requestAlarmPermissions(): Promise<AlarmNativeStatus> { return isTauri ? call('request_alarm_permissions') : { available: false, exact_allowed: false, notification_allowed: false, full_screen_allowed: false, scheduled_count: 0, next_trigger_at: null, message: 'Alarm native hanya tersedia di Android' }; },
  async listAiProviders(): Promise<AiProvider[]> { return isTauri ? call('list_ai_providers') : []; },
  async saveAiProvider(input: AiProviderInput): Promise<AiProvider> { if (!isTauri) throw new Error('AI provider hanya tersedia di aplikasi Tauri/Android'); return call('save_ai_provider', { input }); },
  async deleteAiProvider(id: string) { if (!isTauri) return; return call('delete_ai_provider', { id }); },
  async aiChat(providerId: string, messages: AiMessage[], systemPrompt: string): Promise<AiChatOutput> { if (!isTauri) throw new Error('AI chat hanya tersedia di aplikasi Tauri/Android'); return call('ai_chat', { providerId, messages, systemPrompt }); },
  async saveAlarmSound(name: string, dataBase64: string): Promise<AlarmSoundInfo> { if (!isTauri) throw new Error('Suara kustom dari storage hanya tersedia di aplikasi Tauri/Android'); return call('save_alarm_sound', { name, dataBase64 }); },
  async listAlarmSounds(): Promise<AlarmSoundInfo[]> { return isTauri ? call('list_alarm_sounds') : []; },
  async getAlarmSoundData(id: string): Promise<string> { if (!isTauri) throw new Error('Suara kustom tidak tersedia di browser preview'); return call('get_alarm_sound_data', { id }); },
  async exitApp() { if (isTauri) return call('exit_app'); window.close(); },
  async lastPanicLog(): Promise<string | null> { return isTauri ? call('last_panic_log') : null; },
  async clearPanicLog() { if (!isTauri) return; return call('clear_panic_log'); },
  async lastAndroidCrashLog(): Promise<string | null> { return isTauri ? call('last_android_crash_log') : null; },
  async clearAndroidCrashLog() { if (!isTauri) return; return call('clear_android_crash_log'); },
  async lastAndroidExitLog(): Promise<string | null> { return isTauri ? call('last_android_exit_log') : null; },
  async clearAndroidExitLog() { if (!isTauri) return; return call('clear_android_exit_log'); },
  async locationIntegrity(): Promise<LocationIntegrityResult> { return isTauri ? call('location_integrity') : { permission_granted: false, status: 'unavailable', message: 'Anti Fake GPS hanya tersedia di Android', mock_apps: [] }; },
  async financialNews(category: string, query?: string, limit = 25): Promise<FinancialNewsResult> { if (!isTauri) throw new Error('Berita finansial hanya tersedia di aplikasi Tauri/Android'); return call('financial_news', { category, query: query ?? null, limit }); },
  async buildPdfDiagram(fileName: string, text: string): Promise<PdfDiagramResult> { if (!isTauri) throw new Error('PDF Diagram hanya tersedia di aplikasi Android'); return call('build_pdf_diagram', { fileName, text }); },
  async extractDocumentText(name: string, dataBase64: string, mode: string): Promise<DocumentExtractResult> {
    if (isTauri) return call('extract_document_text', { name, dataBase64, mode });
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (!['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'log'].includes(ext)) throw new Error('OCR dan ekstraksi dokumen hanya tersedia di aplikasi Android');
    const binary = atob(dataBase64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    let text = new TextDecoder().decode(bytes);
    if (ext === 'html' || ext === 'htm' || ext === 'xml') text = text.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { file_name: name, format: ext.toUpperCase(), method: 'Ekstraksi teks browser preview', text, char_count: text.length, word_count: text.trim() ? text.trim().split(/\s+/).length : 0, sections: 1, warnings: [], needs_ocr: false, ocr_kind: null };
  },
  async listNotifications(): Promise<NotificationItem[]> { return isTauri ? call('list_notifications') : loadFallback().notifications; },
  async createNotification(category: string, title: string, body: string, source: string, externalId?: string): Promise<NotificationItem | null> {
    if (isTauri) return call('create_notification', { category, title, body, source, externalId: externalId ?? null });
    return mutate((s) => {
      if (s.notifications.some((n) => n.category === category && n.source === source && n.external_id === (externalId ?? title))) return null;
      const item = { id: uid(), category, title, body, source, external_id: externalId ?? null, read: false, created_at: now() };
      s.notifications.unshift(item); return item;
    });
  },
  async markNotificationRead(notificationId: string, read: boolean) { if (isTauri) return call('mark_notification_read', { notificationId, read }); mutate((s) => { const item = s.notifications.find((n) => n.id === notificationId); if (item) item.read = read; }); },
  async clearNotifications(onlyRead: boolean) { if (isTauri) return call('clear_notifications', { onlyRead }); mutate((s) => { s.notifications = onlyRead ? s.notifications.filter((n) => !n.read) : []; }); },
};
