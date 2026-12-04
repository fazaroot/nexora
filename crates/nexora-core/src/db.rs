use crate::Result;
use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 4;

pub fn migrate(conn: &Connection) -> Result<()> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dashboard_layout (
            widget_id TEXT PRIMARY KEY,
            visible INTEGER NOT NULL DEFAULT 1,
            position INTEGER NOT NULL DEFAULT 0,
            size TEXT NOT NULL DEFAULT 'standard',
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vps_servers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            host TEXT NOT NULL,
            port INTEGER NOT NULL DEFAULT 22,
            username TEXT NOT NULL,
            auth_method TEXT NOT NULL DEFAULT 'password',
            os TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            backup_path TEXT,
            status TEXT NOT NULL DEFAULT 'unknown',
            last_connection_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vps_connection_history (
            id TEXT PRIMARY KEY,
            server_id TEXT NOT NULL REFERENCES vps_servers(id) ON DELETE CASCADE,
            status TEXT NOT NULL,
            message TEXT NOT NULL,
            host_fingerprint TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vps_known_hosts (
            server_id TEXT PRIMARY KEY REFERENCES vps_servers(id) ON DELETE CASCADE,
            fingerprint TEXT NOT NULL,
            first_seen_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vault_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vps_secrets (
            server_id TEXT NOT NULL REFERENCES vps_servers(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,
            blob TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY(server_id, kind)
        );
        CREATE TABLE IF NOT EXISTS crypto_watchlists (
            id TEXT PRIMARY KEY,
            symbol TEXT NOT NULL,
            base_asset TEXT NOT NULL,
            quote_asset TEXT NOT NULL DEFAULT 'USDT',
            group_name TEXT NOT NULL DEFAULT 'Main',
            pinned INTEGER NOT NULL DEFAULT 0,
            position INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            UNIQUE(symbol, group_name)
        );
        CREATE TABLE IF NOT EXISTS crypto_alerts (
            id TEXT PRIMARY KEY,
            symbol TEXT NOT NULL,
            kind TEXT NOT NULL,
            threshold REAL NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            last_triggered_at TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS crypto_cache (
            cache_key TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            payload TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS earthquake_records (
            id TEXT PRIMARY KEY,
            source TEXT NOT NULL,
            event_key TEXT NOT NULL UNIQUE,
            occurred_at TEXT NOT NULL,
            magnitude REAL,
            depth_km REAL,
            latitude REAL,
            longitude REAL,
            location TEXT NOT NULL,
            coordinates TEXT NOT NULL DEFAULT '',
            potential TEXT,
            felt TEXT,
            shakemap TEXT,
            raw_json TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS world_clock_settings (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL,
            timezone TEXT NOT NULL,
            position INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS calendar_events (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'Personal',
            color TEXT NOT NULL DEFAULT '#FF7900',
            starts_at TEXT NOT NULL,
            ends_at TEXT NOT NULL,
            recurrence TEXT NOT NULL DEFAULT 'none',
            reminder_minutes INTEGER NOT NULL DEFAULT 15,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body TEXT NOT NULL DEFAULT '',
            folder TEXT NOT NULL DEFAULT 'Inbox',
            pinned INTEGER NOT NULL DEFAULT 0,
            archived INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS note_tags (
            note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            tag TEXT NOT NULL,
            PRIMARY KEY(note_id, tag)
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'Personal',
            priority TEXT NOT NULL DEFAULT 'normal',
            due_at TEXT,
            completed INTEGER NOT NULL DEFAULT 0,
            reminder_minutes INTEGER NOT NULL DEFAULT 30,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            source TEXT NOT NULL,
            external_id TEXT,
            dedupe_key TEXT NOT NULL UNIQUE,
            read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS activity_logs (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            message TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_earthquake_occurred ON earthquake_records(occurred_at DESC);
        CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_at);
        CREATE TABLE IF NOT EXISTS ssh_snippets (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            command TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS trade_journal (
            id TEXT PRIMARY KEY,
            symbol TEXT NOT NULL,
            mode TEXT NOT NULL,
            side TEXT NOT NULL,
            margin_usdt REAL NOT NULL,
            entry_price REAL NOT NULL,
            take_profit_price REAL,
            stop_loss_price REAL,
            leverage REAL NOT NULL DEFAULT 1,
            quantity REAL NOT NULL,
            risk_reward REAL,
            reason TEXT NOT NULL DEFAULT '',
            outcome TEXT NOT NULL DEFAULT 'open',
            pnl_usdt REAL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS alarms (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL,
            time TEXT NOT NULL,
            sound TEXT NOT NULL DEFAULT 'digital',
            repeat_days TEXT NOT NULL DEFAULT 'daily',
            enabled INTEGER NOT NULL DEFAULT 1,
            last_fired_date TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_alarms_time ON alarms(time, enabled);
        CREATE TABLE IF NOT EXISTS ai_providers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            base_url TEXT NOT NULL,
            model TEXT NOT NULL,
            encrypted_api_key TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_trade_journal_created ON trade_journal(created_at DESC);
        "#,
    )?;
    conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    Ok(())
}

pub fn integrity_check(conn: &Connection) -> Result<String> {
    let value: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    Ok(value)
}
