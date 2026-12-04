use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub tagline: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardWidget {
    pub widget_id: String,
    pub visible: bool,
    pub position: i64,
    pub size: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsServer {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: String,
    pub os: String,
    pub description: String,
    pub backup_path: Option<String>,
    pub status: String,
    pub last_connection_at: Option<String>,
    pub host_fingerprint: Option<String>,
    pub has_saved_secret: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VpsServerInput {
    pub id: Option<String>,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: String,
    pub os: String,
    pub description: String,
    pub backup_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionHistory {
    pub id: String,
    pub server_id: String,
    pub status: String,
    pub message: String,
    pub host_fingerprint: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CryptoWatchlistItem {
    pub id: String,
    pub symbol: String,
    pub base_asset: String,
    pub quote_asset: String,
    pub group_name: String,
    pub pinned: bool,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CryptoAlert {
    pub id: String,
    pub symbol: String,
    pub kind: String,
    pub threshold: f64,
    pub enabled: bool,
    pub last_triggered_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EarthquakeRecord {
    pub id: String,
    pub source: String,
    pub event_key: String,
    pub occurred_at: String,
    pub magnitude: Option<f64>,
    pub depth_km: Option<f64>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location: String,
    pub coordinates: String,
    pub potential: Option<String>,
    pub felt: Option<String>,
    pub shakemap: Option<String>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorldClock {
    pub id: String,
    pub label: String,
    pub timezone: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub description: String,
    pub category: String,
    pub color: String,
    pub starts_at: String,
    pub ends_at: String,
    pub recurrence: String,
    pub reminder_minutes: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarEventInput {
    pub id: Option<String>,
    pub title: String,
    pub description: String,
    pub category: String,
    pub color: String,
    pub starts_at: String,
    pub ends_at: String,
    pub recurrence: String,
    pub reminder_minutes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub archived: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteInput {
    pub id: Option<String>,
    pub title: String,
    pub body: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskItem {
    pub id: String,
    pub title: String,
    pub description: String,
    pub category: String,
    pub priority: String,
    pub due_at: Option<String>,
    pub completed: bool,
    pub reminder_minutes: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskInput {
    pub id: Option<String>,
    pub title: String,
    pub description: String,
    pub category: String,
    pub priority: String,
    pub due_at: Option<String>,
    pub completed: bool,
    pub reminder_minutes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlarmItem {
    pub id: String,
    pub label: String,
    pub time: String,
    pub sound: String,
    pub repeat_days: String,
    pub enabled: bool,
    pub last_fired_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlarmInput {
    pub id: Option<String>,
    pub label: String,
    pub time: String,
    pub sound: String,
    pub repeat_days: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProvider {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProviderInput {
    pub id: Option<String>,
    pub name: String,
    pub kind: String,
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatOutput {
    pub text: String,
    pub provider_name: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationItem {
    pub id: String,
    pub category: String,
    pub title: String,
    pub body: String,
    pub source: String,
    pub external_id: Option<String>,
    pub read: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SshSnippet {
    pub id: String,
    pub name: String,
    pub command: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SshSnippetInput {
    pub id: Option<String>,
    pub name: String,
    pub command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TradeJournalEntry {
    pub id: String,
    pub symbol: String,
    pub mode: String,
    pub side: String,
    pub margin_usdt: f64,
    pub entry_price: f64,
    pub take_profit_price: Option<f64>,
    pub stop_loss_price: Option<f64>,
    pub leverage: f64,
    pub quantity: f64,
    pub risk_reward: Option<f64>,
    pub reason: String,
    pub outcome: String,
    pub pnl_usdt: Option<f64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TradeJournalInput {
    pub id: Option<String>,
    pub symbol: String,
    pub mode: String,
    pub side: String,
    pub margin_usdt: f64,
    pub entry_price: f64,
    pub take_profit_price: Option<f64>,
    pub stop_loss_price: Option<f64>,
    pub leverage: f64,
    pub quantity: f64,
    pub risk_reward: Option<f64>,
    pub reason: String,
    pub outcome: String,
    pub pnl_usdt: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupInfo {
    pub path: String,
    pub bytes: u64,
    pub created_at: String,
    pub restart_required: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageInfo {
    pub database_path: String,
    pub database_bytes: u64,
    pub integrity: String,
    pub counts: Vec<(String, i64)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheEntry {
    pub cache_key: String,
    pub provider: String,
    pub payload: String,
    pub fetched_at: String,
}
