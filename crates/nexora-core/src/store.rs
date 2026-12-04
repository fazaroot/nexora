use crate::db;
use crate::models::*;
use crate::vault;
use crate::{NexoraError, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub struct Store {
    conn: Connection,
    path: PathBuf,
    vault_key: Option<[u8; 32]>,
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

fn id() -> String {
    Uuid::new_v4().to_string()
}

fn required(value: &str, field: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(NexoraError::Validation(format!("{field} is required")));
    }
    Ok(trimmed.to_string())
}

impl Store {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(&path)?;
        db::migrate(&conn)?;
        let mut store = Self { conn, path, vault_key: None };
        store.seed_defaults()?;
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        db::migrate(&conn)?;
        let mut store = Self { conn, path: PathBuf::from(":memory:"), vault_key: None };
        store.seed_defaults()?;
        Ok(store)
    }

    fn seed_defaults(&mut self) -> Result<()> {
        let widgets = [
            "clock", "weather", "vps", "crypto", "earthquake", "schedule", "notes", "tasks", "notifications", "quick_actions",
        ];
        for (index, widget) in widgets.iter().enumerate() {
            self.conn.execute(
                "INSERT OR IGNORE INTO dashboard_layout(widget_id, visible, position, size, updated_at) VALUES(?1, 1, ?2, 'standard', ?3)",
                params![widget, index as i64, now()],
            )?;
        }
        for symbol in ["BTCUSDT", "ETHUSDT", "SOLUSDT"] {
            let base = symbol.trim_end_matches("USDT");
            self.conn.execute(
                "INSERT OR IGNORE INTO crypto_watchlists(id, symbol, base_asset, quote_asset, group_name, pinned, position, created_at) VALUES(?1, ?2, ?3, 'USDT', 'Main', ?4, ?5, ?6)",
                params![id(), symbol, base, if symbol == "BTCUSDT" { 1 } else { 0 }, symbol.len() as i64, now()],
            )?;
        }
        for (label, tz) in [("Jakarta", "Asia/Jakarta"), ("UTC", "UTC"), ("Tokyo", "Asia/Tokyo")] {
            self.conn.execute(
                "INSERT OR IGNORE INTO world_clock_settings(id, label, timezone, position, created_at) VALUES(?1, ?2, ?3, ?4, ?5)",
                params![id(), label, tz, label.len() as i64, now()],
            )?;
        }
        Ok(())
    }

    pub fn app_info(&self) -> AppInfo {
        AppInfo {
            name: "NEXORA".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            tagline: "Faza X Maulana • Your Personal Digital Command Center".to_string(),
        }
    }

    pub fn storage_info(&self) -> Result<StorageInfo> {
        let bytes = if self.path.as_os_str() == ":memory:" { 0 } else { std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0) };
        let tables = ["vps_servers", "crypto_watchlists", "earthquake_records", "calendar_events", "notes", "tasks", "notifications"];
        let mut counts = Vec::new();
        for table in tables {
            let count: i64 = self.conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0))?;
            counts.push((table.to_string(), count));
        }
        Ok(StorageInfo {
            database_path: self.path.display().to_string(),
            database_bytes: bytes,
            integrity: db::integrity_check(&self.conn)?,
            counts,
        })
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("SELECT value FROM app_settings WHERE key=?1", params![key], |row| row.get(0)).optional()?)
    }

    pub fn set_setting(&mut self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO app_settings(key, value, updated_at) VALUES(?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            params![key, value, now()],
        )?;
        Ok(())
    }

    pub fn list_settings(&self) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare("SELECT key, value FROM app_settings ORDER BY key")?;
        let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn dashboard_layout(&self) -> Result<Vec<DashboardWidget>> {
        let mut stmt = self.conn.prepare("SELECT widget_id, visible, position, size FROM dashboard_layout ORDER BY position, widget_id")?;
        let rows = stmt.query_map([], |row| {
            Ok(DashboardWidget { widget_id: row.get(0)?, visible: row.get::<_, i64>(1)? != 0, position: row.get(2)?, size: row.get(3)? })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_dashboard_layout(&mut self, widgets: &[DashboardWidget]) -> Result<()> {
        let tx = self.conn.transaction()?;
        for widget in widgets {
            tx.execute(
                "INSERT INTO dashboard_layout(widget_id, visible, position, size, updated_at) VALUES(?1, ?2, ?3, ?4, ?5) ON CONFLICT(widget_id) DO UPDATE SET visible=excluded.visible, position=excluded.position, size=excluded.size, updated_at=excluded.updated_at",
                params![widget.widget_id, widget.visible as i64, widget.position, widget.size, now()],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn log_activity(&mut self, category: &str, message: &str) -> Result<()> {
        self.conn.execute("INSERT INTO activity_logs(id, category, message, created_at) VALUES(?1, ?2, ?3, ?4)", params![id(), category, message, now()])?;
        Ok(())
    }

    pub fn list_vps_servers(&self) -> Result<Vec<VpsServer>> {
        let mut stmt = self.conn.prepare(
            "SELECT s.id,s.name,s.host,s.port,s.username,s.auth_method,s.os,s.description,s.backup_path,s.status,s.last_connection_at,s.created_at,s.updated_at,k.fingerprint, EXISTS(SELECT 1 FROM vps_secrets sec WHERE sec.server_id=s.id) FROM vps_servers s LEFT JOIN vps_known_hosts k ON k.server_id=s.id ORDER BY s.name",
        )?;
        let rows = stmt.query_map([], map_vps_server)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn get_vps_server(&self, server_id: &str) -> Result<VpsServer> {
        self.conn.query_row(
            "SELECT s.id,s.name,s.host,s.port,s.username,s.auth_method,s.os,s.description,s.backup_path,s.status,s.last_connection_at,s.created_at,s.updated_at,k.fingerprint, EXISTS(SELECT 1 FROM vps_secrets sec WHERE sec.server_id=s.id) FROM vps_servers s LEFT JOIN vps_known_hosts k ON k.server_id=s.id WHERE s.id=?1",
            params![server_id], map_vps_server,
        ).optional()?.ok_or_else(|| NexoraError::NotFound(format!("VPS server {server_id}")))
    }

    pub fn save_vps_server(&mut self, input: VpsServerInput) -> Result<VpsServer> {
        let name = required(&input.name, "name")?;
        let host = required(&input.host, "host")?;
        let username = required(&input.username, "username")?;
        if input.port == 0 { return Err(NexoraError::Validation("port must be between 1 and 65535".to_string())); }
        if !["password", "key", "none"].contains(&input.auth_method.as_str()) { return Err(NexoraError::Validation("auth_method must be password, key, or none".to_string())); }
        let server_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO vps_servers(id,name,host,port,username,auth_method,os,description,backup_path,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'unknown',?10,?10) ON CONFLICT(id) DO UPDATE SET name=excluded.name,host=excluded.host,port=excluded.port,username=excluded.username,auth_method=excluded.auth_method,os=excluded.os,description=excluded.description,backup_path=excluded.backup_path,updated_at=excluded.updated_at",
            params![server_id, name, host, input.port as i64, username, input.auth_method, input.os, input.description, input.backup_path, timestamp],
        )?;
        self.get_vps_server(&server_id)
    }

    pub fn delete_vps_server(&mut self, server_id: &str) -> Result<()> {
        let changed = self.conn.execute("DELETE FROM vps_servers WHERE id=?1", params![server_id])?;
        if changed == 0 { return Err(NexoraError::NotFound(format!("VPS server {server_id}"))); }
        Ok(())
    }

    pub fn record_connection(&mut self, server_id: &str, status: &str, message: &str, fingerprint: Option<&str>) -> Result<()> {
        self.conn.execute("INSERT INTO vps_connection_history(id,server_id,status,message,host_fingerprint,created_at) VALUES(?1,?2,?3,?4,?5,?6)", params![id(), server_id, status, message, fingerprint, now()])?;
        self.conn.execute("UPDATE vps_servers SET status=?1, last_connection_at=?2, updated_at=?2 WHERE id=?3", params![status, now(), server_id])?;
        Ok(())
    }

    pub fn connection_history(&self, server_id: &str) -> Result<Vec<ConnectionHistory>> {
        let mut stmt = self.conn.prepare("SELECT id,server_id,status,message,host_fingerprint,created_at FROM vps_connection_history WHERE server_id=?1 ORDER BY created_at DESC LIMIT 50")?;
        let rows = stmt.query_map(params![server_id], |row| Ok(ConnectionHistory { id: row.get(0)?, server_id: row.get(1)?, status: row.get(2)?, message: row.get(3)?, host_fingerprint: row.get(4)?, created_at: row.get(5)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn known_host_fingerprint(&self, server_id: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("SELECT fingerprint FROM vps_known_hosts WHERE server_id=?1", params![server_id], |row| row.get(0)).optional()?)
    }

    pub fn trust_host_key(&mut self, server_id: &str, fingerprint: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO vps_known_hosts(server_id,fingerprint,first_seen_at,updated_at) VALUES(?1,?2,?3,?3) ON CONFLICT(server_id) DO UPDATE SET fingerprint=excluded.fingerprint, updated_at=excluded.updated_at",
            params![server_id, fingerprint, now()],
        )?;
        Ok(())
    }

    pub fn vault_status(&self) -> Result<serde_json::Value> {
        let configured = self.conn.query_row("SELECT value FROM vault_meta WHERE key='verifier'", [], |row| row.get::<_, String>(0)).optional()?.is_some();
        let biometric_enabled = self.conn.query_row("SELECT value FROM vault_meta WHERE key='biometric_enabled'", [], |row| row.get::<_, String>(0)).optional()?.map(|value| value == "true").unwrap_or(false);
        Ok(serde_json::json!({ "configured": configured, "unlocked": self.vault_key.is_some(), "biometric_enabled": biometric_enabled }))
    }

    pub fn vault_setup(&mut self, passphrase: &str) -> Result<()> {
        if passphrase.len() < 8 { return Err(NexoraError::Validation("vault passphrase must be at least 8 characters".to_string())); }
        let (salt, key) = vault::derive_new_key(passphrase)?;
        let verifier = vault::encrypt_with_key(&key, vault::VERIFIER_PLAINTEXT)?;
        self.conn.execute("INSERT INTO vault_meta(key,value) VALUES('salt',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![salt])?;
        self.conn.execute("INSERT INTO vault_meta(key,value) VALUES('verifier',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![verifier])?;
        self.vault_key = Some(key);
        Ok(())
    }

    pub fn vault_unlock(&mut self, passphrase: &str) -> Result<()> {
        let salt: String = self.conn.query_row("SELECT value FROM vault_meta WHERE key='salt'", [], |row| row.get(0)).optional()?.ok_or_else(|| NexoraError::Vault("vault is not configured".to_string()))?;
        let verifier: String = self.conn.query_row("SELECT value FROM vault_meta WHERE key='verifier'", [], |row| row.get(0)).optional()?.ok_or_else(|| NexoraError::Vault("vault verifier is missing".to_string()))?;
        let key = vault::derive_key(passphrase, &salt)?;
        let plain = vault::decrypt_with_key(&key, &verifier)?;
        if plain != vault::VERIFIER_PLAINTEXT { return Err(NexoraError::Vault("invalid vault passphrase".to_string())); }
        self.vault_key = Some(key);
        Ok(())
    }

    pub fn vault_lock(&mut self) { self.vault_key = None; }

    pub fn vault_key_base64_for_biometric(&self) -> Result<String> {
        Ok(STANDARD.encode(self.require_vault_key()?))
    }

    pub fn vault_unlock_with_key_base64(&mut self, key_base64: &str) -> Result<()> {
        let key_bytes = STANDARD.decode(key_base64).map_err(|err| NexoraError::Vault(err.to_string()))?;
        if key_bytes.len() != 32 { return Err(NexoraError::Vault("biometric vault key length is invalid".to_string())); }
        let mut key = [0u8; 32];
        key.copy_from_slice(&key_bytes);
        let verifier: String = self.conn.query_row("SELECT value FROM vault_meta WHERE key='verifier'", [], |row| row.get(0)).optional()?.ok_or_else(|| NexoraError::Vault("vault verifier is missing".to_string()))?;
        let plain = vault::decrypt_with_key(&key, &verifier)?;
        if plain != vault::VERIFIER_PLAINTEXT { return Err(NexoraError::Vault("invalid biometric vault key".to_string())); }
        self.vault_key = Some(key);
        Ok(())
    }

    pub fn set_biometric_enabled(&mut self, enabled: bool) -> Result<()> {
        self.conn.execute("INSERT INTO vault_meta(key,value) VALUES('biometric_enabled',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![if enabled { "true" } else { "false" }])?;
        Ok(())
    }

    fn require_vault_key(&self) -> Result<[u8; 32]> {
        self.vault_key.ok_or_else(|| NexoraError::Vault("vault is locked".to_string()))
    }

    pub fn save_vps_secret(&mut self, server_id: &str, kind: &str, secret: &str) -> Result<()> {
        if !["password", "private_key", "key_passphrase"].contains(&kind) { return Err(NexoraError::Validation("unsupported secret kind".to_string())); }
        let key = self.require_vault_key()?;
        let blob = vault::encrypt_with_key(&key, secret)?;
        self.conn.execute("INSERT INTO vps_secrets(server_id,kind,blob,updated_at) VALUES(?1,?2,?3,?4) ON CONFLICT(server_id,kind) DO UPDATE SET blob=excluded.blob, updated_at=excluded.updated_at", params![server_id, kind, blob, now()])?;
        Ok(())
    }

    pub fn get_vps_secret(&self, server_id: &str, kind: &str) -> Result<Option<String>> {
        let blob: Option<String> = self.conn.query_row("SELECT blob FROM vps_secrets WHERE server_id=?1 AND kind=?2", params![server_id, kind], |row| row.get(0)).optional()?;
        match blob { Some(blob) => Ok(Some(vault::decrypt_with_key(&self.require_vault_key()?, &blob)?)), None => Ok(None) }
    }

    pub fn list_ai_providers(&self) -> Result<Vec<AiProvider>> {
        let mut stmt = self.conn.prepare("SELECT id,name,kind,base_url,model,encrypted_api_key,created_at,updated_at FROM ai_providers ORDER BY updated_at DESC")?;
        let rows = stmt.query_map([], |row| Ok(AiProvider { id: row.get(0)?, name: row.get(1)?, kind: row.get(2)?, base_url: row.get(3)?, model: row.get(4)?, has_api_key: !row.get::<_, String>(5)?.is_empty(), created_at: row.get(6)?, updated_at: row.get(7)? }))?;
        let mut providers = Vec::new();
        for row in rows { providers.push(row?); }
        Ok(providers)
    }

    pub fn save_ai_provider(&mut self, input: AiProviderInput) -> Result<AiProvider> {
        if input.name.trim().is_empty() || input.model.trim().is_empty() { return Err(NexoraError::Validation("nama provider dan model wajib diisi".to_string())); }
        if !["openai_compatible", "anthropic", "gemini"].contains(&input.kind.as_str()) { return Err(NexoraError::Validation("jenis provider AI tidak didukung".to_string())); }
        let base_url = crate::ai::validate_base_url(&input.base_url)?;
        let id = input.id.filter(|value| !value.trim().is_empty()).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let existing_key: Option<String> = self.conn.query_row("SELECT encrypted_api_key FROM ai_providers WHERE id=?1", params![id], |row| row.get(0)).optional()?;
        let encrypted_key = match input.api_key.as_deref().map(str::trim) {
            Some(key) if !key.is_empty() => vault::encrypt_with_key(&self.require_vault_key()?, key)?,
            _ => existing_key.clone().unwrap_or_default(),
        };
        let now = now();
        self.conn.execute("INSERT INTO ai_providers(id,name,kind,base_url,model,encrypted_api_key,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?7) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,base_url=excluded.base_url,model=excluded.model,encrypted_api_key=excluded.encrypted_api_key,updated_at=excluded.updated_at", params![id, input.name.trim(), input.kind, base_url, input.model.trim(), encrypted_key, now])?;
        self.list_ai_providers()?.into_iter().find(|provider| provider.id == id).ok_or_else(|| NexoraError::NotFound("AI provider".to_string()))
    }

    pub fn delete_ai_provider(&mut self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM ai_providers WHERE id=?1", params![id])?;
        Ok(())
    }

    pub fn ai_provider_with_key(&self, id: &str) -> Result<(AiProvider, String)> {
        let (provider, encrypted_key) = self.conn.query_row("SELECT id,name,kind,base_url,model,encrypted_api_key,created_at,updated_at FROM ai_providers WHERE id=?1", params![id], |row| Ok((AiProvider { id: row.get(0)?, name: row.get(1)?, kind: row.get(2)?, base_url: row.get(3)?, model: row.get(4)?, has_api_key: !row.get::<_, String>(5)?.is_empty(), created_at: row.get(6)?, updated_at: row.get(7)? }, row.get::<_, String>(5)?))).optional()?.ok_or_else(|| NexoraError::NotFound("AI provider".to_string()))?;
        let api_key = if encrypted_key.is_empty() { String::new() } else { vault::decrypt_with_key(&self.require_vault_key()?, &encrypted_key)? };
        Ok((provider, api_key))
    }

    pub fn delete_vps_secret(&mut self, server_id: &str, kind: &str) -> Result<()> {
        self.conn.execute("DELETE FROM vps_secrets WHERE server_id=?1 AND kind=?2", params![server_id, kind])?;
        Ok(())
    }

    pub fn list_watchlist(&self) -> Result<Vec<CryptoWatchlistItem>> {
        let mut stmt = self.conn.prepare("SELECT id,symbol,base_asset,quote_asset,group_name,pinned,position FROM crypto_watchlists ORDER BY pinned DESC, position, symbol")?;
        let rows = stmt.query_map([], |row| Ok(CryptoWatchlistItem { id: row.get(0)?, symbol: row.get(1)?, base_asset: row.get(2)?, quote_asset: row.get(3)?, group_name: row.get(4)?, pinned: row.get::<_, i64>(5)? != 0, position: row.get(6)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn add_watchlist(&mut self, symbol: &str, group_name: &str) -> Result<CryptoWatchlistItem> {
        let symbol = crate::crypto::normalize_symbol(symbol)?;
        let base = symbol.trim_end_matches("USDT").to_string();
        let item_id = id();
        self.conn.execute("INSERT INTO crypto_watchlists(id,symbol,base_asset,quote_asset,group_name,pinned,position,created_at) VALUES(?1,?2,?3,'USDT',?4,0,?5,?6) ON CONFLICT(symbol,group_name) DO NOTHING", params![item_id, symbol, base, group_name, Utc::now().timestamp(), now()])?;
        self.list_watchlist()?.into_iter().find(|item| item.symbol == symbol && item.group_name == group_name).ok_or_else(|| NexoraError::NotFound("watchlist item".to_string()))
    }

    pub fn update_watchlist(&mut self, item_id: &str, pinned: bool, group_name: &str, position: i64) -> Result<()> {
        self.conn.execute("UPDATE crypto_watchlists SET pinned=?1, group_name=?2, position=?3 WHERE id=?4", params![pinned as i64, group_name, position, item_id])?;
        Ok(())
    }

    pub fn delete_watchlist(&mut self, item_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM crypto_watchlists WHERE id=?1", params![item_id])?;
        Ok(())
    }

    pub fn list_alerts(&self) -> Result<Vec<CryptoAlert>> {
        let mut stmt = self.conn.prepare("SELECT id,symbol,kind,threshold,enabled,last_triggered_at FROM crypto_alerts ORDER BY created_at DESC")?;
        let rows = stmt.query_map([], |row| Ok(CryptoAlert { id: row.get(0)?, symbol: row.get(1)?, kind: row.get(2)?, threshold: row.get(3)?, enabled: row.get::<_, i64>(4)? != 0, last_triggered_at: row.get(5)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_alert(&mut self, symbol: &str, kind: &str, threshold: f64) -> Result<CryptoAlert> {
        if !["above", "below", "percent_move"].contains(&kind) { return Err(NexoraError::Validation("unsupported alert kind".to_string())); }
        let alert_id = id();
        let symbol = crate::crypto::normalize_symbol(symbol)?;
        self.conn.execute("INSERT INTO crypto_alerts(id,symbol,kind,threshold,enabled,created_at) VALUES(?1,?2,?3,?4,1,?5)", params![alert_id, symbol, kind, threshold, now()])?;
        Ok(CryptoAlert { id: alert_id, symbol, kind: kind.to_string(), threshold, enabled: true, last_triggered_at: None })
    }

    pub fn delete_alert(&mut self, alert_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM crypto_alerts WHERE id=?1", params![alert_id])?;
        Ok(())
    }

    pub fn mark_alert_triggered(&mut self, alert_id: &str) -> Result<()> {
        self.conn.execute("UPDATE crypto_alerts SET last_triggered_at=?1 WHERE id=?2", params![now(), alert_id])?;
        Ok(())
    }

    pub fn cache_put(&mut self, cache_key: &str, provider: &str, payload: &str) -> Result<()> {
        self.conn.execute("INSERT INTO crypto_cache(cache_key,provider,payload,fetched_at) VALUES(?1,?2,?3,?4) ON CONFLICT(cache_key) DO UPDATE SET provider=excluded.provider,payload=excluded.payload,fetched_at=excluded.fetched_at", params![cache_key, provider, payload, now()])?;
        Ok(())
    }

    pub fn cache_get(&self, cache_key: &str) -> Result<Option<CacheEntry>> {
        Ok(self.conn.query_row("SELECT cache_key,provider,payload,fetched_at FROM crypto_cache WHERE cache_key=?1", params![cache_key], |row| Ok(CacheEntry { cache_key: row.get(0)?, provider: row.get(1)?, payload: row.get(2)?, fetched_at: row.get(3)? })).optional()?)
    }

    pub fn upsert_earthquakes(&mut self, records: &[EarthquakeRecord], raw_by_key: &std::collections::HashMap<String, String>) -> Result<usize> {
        let tx = self.conn.transaction()?;
        let mut inserted = 0usize;
        for record in records {
            let raw = raw_by_key.get(&record.event_key).cloned().unwrap_or_else(|| "{}".to_string());
            let changed = tx.execute(
                "INSERT OR IGNORE INTO earthquake_records(id,source,event_key,occurred_at,magnitude,depth_km,latitude,longitude,location,coordinates,potential,felt,shakemap,raw_json,fetched_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
                params![record.id, record.source, record.event_key, record.occurred_at, record.magnitude, record.depth_km, record.latitude, record.longitude, record.location, record.coordinates, record.potential, record.felt, record.shakemap, raw, record.fetched_at],
            )?;
            inserted += changed as usize;
        }
        tx.commit()?;
        Ok(inserted)
    }

    pub fn list_earthquakes(&self, query: Option<&str>, min_magnitude: Option<f64>) -> Result<Vec<EarthquakeRecord>> {
        let mut stmt = self.conn.prepare("SELECT id,source,event_key,occurred_at,magnitude,depth_km,latitude,longitude,location,coordinates,potential,felt,shakemap,fetched_at FROM earthquake_records WHERE (?1 IS NULL OR location LIKE '%' || ?1 || '%') AND (?2 IS NULL OR magnitude >= ?2) ORDER BY occurred_at DESC LIMIT 100")?;
        let rows = stmt.query_map(params![query, min_magnitude], map_earthquake)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn list_world_clocks(&self) -> Result<Vec<WorldClock>> {
        let mut stmt = self.conn.prepare("SELECT id,label,timezone,position FROM world_clock_settings ORDER BY position,label")?;
        let rows = stmt.query_map([], |row| Ok(WorldClock { id: row.get(0)?, label: row.get(1)?, timezone: row.get(2)?, position: row.get(3)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_world_clock(&mut self, label: &str, timezone: &str) -> Result<WorldClock> {
        crate::timeutil::validate_timezone(timezone)?;
        let clock = WorldClock { id: id(), label: required(label, "label")?, timezone: timezone.to_string(), position: Utc::now().timestamp() };
        self.conn.execute("INSERT INTO world_clock_settings(id,label,timezone,position,created_at) VALUES(?1,?2,?3,?4,?5)", params![clock.id, clock.label, clock.timezone, clock.position, now()])?;
        Ok(clock)
    }

    pub fn delete_world_clock(&mut self, clock_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM world_clock_settings WHERE id=?1", params![clock_id])?;
        Ok(())
    }

    pub fn list_events(&self) -> Result<Vec<CalendarEvent>> {
        let mut stmt = self.conn.prepare("SELECT id,title,description,category,color,starts_at,ends_at,recurrence,reminder_minutes,created_at,updated_at FROM calendar_events ORDER BY starts_at")?;
        let rows = stmt.query_map([], map_event)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_event(&mut self, input: CalendarEventInput) -> Result<CalendarEvent> {
        let title = required(&input.title, "title")?;
        if input.ends_at < input.starts_at { return Err(NexoraError::Validation("event end must be after start".to_string())); }
        let event_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO calendar_events(id,title,description,category,color,starts_at,ends_at,recurrence,reminder_minutes,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,category=excluded.category,color=excluded.color,starts_at=excluded.starts_at,ends_at=excluded.ends_at,recurrence=excluded.recurrence,reminder_minutes=excluded.reminder_minutes,updated_at=excluded.updated_at",
            params![event_id, title, input.description, input.category, input.color, input.starts_at, input.ends_at, input.recurrence, input.reminder_minutes, timestamp],
        )?;
        self.list_events()?.into_iter().find(|event| event.id == event_id).ok_or_else(|| NexoraError::NotFound("event".to_string()))
    }

    pub fn delete_event(&mut self, event_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM calendar_events WHERE id=?1", params![event_id])?;
        Ok(())
    }

    pub fn list_notes(&self, query: Option<&str>, include_archived: bool) -> Result<Vec<Note>> {
        let mut stmt = self.conn.prepare("SELECT id,title,body,folder,pinned,archived,created_at,updated_at FROM notes WHERE (?1=1 OR archived=0) AND (?2 IS NULL OR title LIKE '%' || ?2 || '%' OR body LIKE '%' || ?2 || '%') ORDER BY pinned DESC, updated_at DESC")?;
        let rows = stmt.query_map(params![include_archived as i64, query], |row| {
            Ok(Note { id: row.get(0)?, title: row.get(1)?, body: row.get(2)?, folder: row.get(3)?, tags: Vec::new(), pinned: row.get::<_, i64>(4)? != 0, archived: row.get::<_, i64>(5)? != 0, created_at: row.get(6)?, updated_at: row.get(7)? })
        })?;
        let mut notes = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        for note in &mut notes { note.tags = self.note_tags(&note.id)?; }
        Ok(notes)
    }

    fn note_tags(&self, note_id: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare("SELECT tag FROM note_tags WHERE note_id=?1 ORDER BY tag")?;
        let rows = stmt.query_map(params![note_id], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_note(&mut self, input: NoteInput) -> Result<Note> {
        let note_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO notes(id,title,body,folder,pinned,archived,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?7) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,folder=excluded.folder,pinned=excluded.pinned,archived=excluded.archived,updated_at=excluded.updated_at",
            params![note_id, input.title, input.body, input.folder, input.pinned as i64, input.archived as i64, timestamp],
        )?;
        tx.execute("DELETE FROM note_tags WHERE note_id=?1", params![note_id])?;
        for tag in input.tags.iter().map(|tag| tag.trim()).filter(|tag| !tag.is_empty()) {
            tx.execute("INSERT OR IGNORE INTO note_tags(note_id,tag) VALUES(?1,?2)", params![note_id, tag])?;
        }
        tx.commit()?;
        self.list_notes(None, true)?.into_iter().find(|note| note.id == note_id).ok_or_else(|| NexoraError::NotFound("note".to_string()))
    }

    pub fn delete_note(&mut self, note_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM notes WHERE id=?1", params![note_id])?;
        Ok(())
    }

    pub fn list_tasks(&self) -> Result<Vec<TaskItem>> {
        let mut stmt = self.conn.prepare("SELECT id,title,description,category,priority,due_at,completed,reminder_minutes,created_at,updated_at FROM tasks ORDER BY completed, due_at IS NULL, due_at, created_at DESC")?;
        let rows = stmt.query_map([], map_task)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_task(&mut self, input: TaskInput) -> Result<TaskItem> {
        let title = required(&input.title, "title")?;
        let task_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO tasks(id,title,description,category,priority,due_at,completed,reminder_minutes,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?9) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,category=excluded.category,priority=excluded.priority,due_at=excluded.due_at,completed=excluded.completed,reminder_minutes=excluded.reminder_minutes,updated_at=excluded.updated_at",
            params![task_id, title, input.description, input.category, input.priority, input.due_at, input.completed as i64, input.reminder_minutes, timestamp],
        )?;
        self.list_tasks()?.into_iter().find(|task| task.id == task_id).ok_or_else(|| NexoraError::NotFound("task".to_string()))
    }

    pub fn delete_task(&mut self, task_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM tasks WHERE id=?1", params![task_id])?;
        Ok(())
    }

    pub fn list_alarms(&self) -> Result<Vec<AlarmItem>> {
        let mut stmt = self.conn.prepare("SELECT id,label,time,sound,repeat_days,enabled,last_fired_date,created_at,updated_at FROM alarms ORDER BY time, created_at")?;
        let rows = stmt.query_map([], map_alarm)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_alarm(&mut self, input: AlarmInput) -> Result<AlarmItem> {
        let label = required(&input.label, "label")?;
        let time = required(&input.time, "time")?;
        let parts: Vec<&str> = time.split(':').collect();
        if parts.len() != 2 || parts[0].parse::<u32>().map(|v| v > 23).unwrap_or(true) || parts[1].parse::<u32>().map(|v| v > 59).unwrap_or(true) {
            return Err(NexoraError::Validation("alarm time must use HH:MM".to_string()));
        }
        let sound = if ["digital", "bell", "siren", "soft"].contains(&input.sound.as_str()) {
            input.sound.clone()
        } else if let Some(file_id) = input.sound.strip_prefix("file:") {
            if file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return Err(NexoraError::Validation("invalid custom alarm sound id".to_string())); }
            input.sound.clone()
        } else {
            return Err(NexoraError::Validation("unsupported alarm sound".to_string()));
        };
        let alarm_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO alarms(id,label,time,sound,repeat_days,enabled,last_fired_date,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,?7) ON CONFLICT(id) DO UPDATE SET label=excluded.label,time=excluded.time,sound=excluded.sound,repeat_days=excluded.repeat_days,enabled=excluded.enabled,updated_at=excluded.updated_at",
            params![alarm_id, label, time, sound, input.repeat_days, input.enabled as i64, timestamp],
        )?;
        self.list_alarms()?.into_iter().find(|alarm| alarm.id == alarm_id).ok_or_else(|| NexoraError::NotFound("alarm".to_string()))
    }

    pub fn delete_alarm(&mut self, alarm_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM alarms WHERE id=?1", params![alarm_id])?;
        Ok(())
    }

    pub fn mark_alarm_fired(&mut self, alarm_id: &str, date: &str) -> Result<()> {
        self.conn.execute("UPDATE alarms SET last_fired_date=?1, updated_at=?2 WHERE id=?3", params![date, now(), alarm_id])?;
        Ok(())
    }

    pub fn set_alarm_pin(&mut self, pin: &str) -> Result<()> {
        let pin = pin.trim();
        if pin.len() < 4 || pin.len() > 12 || !pin.chars().all(|c| c.is_ascii_digit()) {
            return Err(NexoraError::Validation("alarm PIN must be 4-12 digits".to_string()));
        }
        let salt = id();
        let hash = alarm_pin_hash(&salt, pin);
        self.set_setting("alarm_pin_salt", &salt)?;
        self.set_setting("alarm_pin_hash", &hash)?;
        Ok(())
    }

    pub fn alarm_pin_set(&self) -> Result<bool> {
        Ok(self.get_setting("alarm_pin_hash")?.is_some())
    }

    pub fn verify_alarm_pin(&self, pin: &str) -> Result<bool> {
        let Some(salt) = self.get_setting("alarm_pin_salt")? else { return Ok(false) };
        let Some(hash) = self.get_setting("alarm_pin_hash")? else { return Ok(false) };
        Ok(alarm_pin_hash(&salt, pin.trim()) == hash)
    }

    pub fn create_notification(&mut self, category: &str, title: &str, body: &str, source: &str, external_id: Option<&str>) -> Result<Option<NotificationItem>> {
        let dedupe_key = crate::notifications::dedupe_key(category, source, external_id, title);
        let notification_id = id();
        let changed = self.conn.execute(
            "INSERT OR IGNORE INTO notifications(id,category,title,body,source,external_id,dedupe_key,read,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,0,?8)",
            params![notification_id, category, title, body, source, external_id, dedupe_key, now()],
        )?;
        if changed == 0 { return Ok(None); }
        Ok(Some(NotificationItem { id: notification_id, category: category.to_string(), title: title.to_string(), body: body.to_string(), source: source.to_string(), external_id: external_id.map(|value| value.to_string()), read: false, created_at: now() }))
    }

    pub fn list_notifications(&self) -> Result<Vec<NotificationItem>> {
        let mut stmt = self.conn.prepare("SELECT id,category,title,body,source,external_id,read,created_at FROM notifications ORDER BY created_at DESC LIMIT 200")?;
        let rows = stmt.query_map([], |row| Ok(NotificationItem { id: row.get(0)?, category: row.get(1)?, title: row.get(2)?, body: row.get(3)?, source: row.get(4)?, external_id: row.get(5)?, read: row.get::<_, i64>(6)? != 0, created_at: row.get(7)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn mark_notification_read(&mut self, notification_id: &str, read: bool) -> Result<()> {
        self.conn.execute("UPDATE notifications SET read=?1 WHERE id=?2", params![read as i64, notification_id])?;
        Ok(())
    }

    pub fn clear_notifications(&mut self, only_read: bool) -> Result<()> {
        if only_read { self.conn.execute("DELETE FROM notifications WHERE read=1", [])?; } else { self.conn.execute("DELETE FROM notifications", [])?; }
        Ok(())
    }

    pub fn list_ssh_snippets(&self) -> Result<Vec<SshSnippet>> {
        let mut stmt = self.conn.prepare("SELECT id,name,command,created_at,updated_at FROM ssh_snippets ORDER BY name")?;
        let rows = stmt.query_map([], |row| Ok(SshSnippet { id: row.get(0)?, name: row.get(1)?, command: row.get(2)?, created_at: row.get(3)?, updated_at: row.get(4)? }))?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_ssh_snippet(&mut self, input: SshSnippetInput) -> Result<SshSnippet> {
        let name = required(&input.name, "snippet name")?;
        let command = required(&input.command, "snippet command")?;
        let snippet_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO ssh_snippets(id,name,command,created_at,updated_at) VALUES(?1,?2,?3,?4,?4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,command=excluded.command,updated_at=excluded.updated_at",
            params![snippet_id, name, command, timestamp],
        )?;
        Ok(self.conn.query_row("SELECT id,name,command,created_at,updated_at FROM ssh_snippets WHERE id=?1", params![snippet_id], |row| Ok(SshSnippet { id: row.get(0)?, name: row.get(1)?, command: row.get(2)?, created_at: row.get(3)?, updated_at: row.get(4)? }))?)
    }

    pub fn delete_ssh_snippet(&mut self, snippet_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM ssh_snippets WHERE id=?1", params![snippet_id])?;
        Ok(())
    }

    pub fn list_trade_journal(&self) -> Result<Vec<TradeJournalEntry>> {
        let mut stmt = self.conn.prepare("SELECT id,symbol,mode,side,margin_usdt,entry_price,take_profit_price,stop_loss_price,leverage,quantity,risk_reward,reason,outcome,pnl_usdt,created_at,updated_at FROM trade_journal ORDER BY created_at DESC LIMIT 200")?;
        let rows = stmt.query_map([], map_trade_journal)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn save_trade_journal(&mut self, input: TradeJournalInput) -> Result<TradeJournalEntry> {
        if !["spot", "futures"].contains(&input.mode.as_str()) { return Err(NexoraError::Validation("mode must be spot or futures".to_string())); }
        if !["long", "short"].contains(&input.side.as_str()) { return Err(NexoraError::Validation("side must be long or short".to_string())); }
        if !["open", "win", "loss", "breakeven"].contains(&input.outcome.as_str()) { return Err(NexoraError::Validation("outcome must be open, win, loss, or breakeven".to_string())); }
        let symbol = crate::crypto::normalize_symbol(&input.symbol)?;
        let entry_id = input.id.clone().unwrap_or_else(id);
        let timestamp = now();
        self.conn.execute(
            "INSERT INTO trade_journal(id,symbol,mode,side,margin_usdt,entry_price,take_profit_price,stop_loss_price,leverage,quantity,risk_reward,reason,outcome,pnl_usdt,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?15) ON CONFLICT(id) DO UPDATE SET symbol=excluded.symbol,mode=excluded.mode,side=excluded.side,margin_usdt=excluded.margin_usdt,entry_price=excluded.entry_price,take_profit_price=excluded.take_profit_price,stop_loss_price=excluded.stop_loss_price,leverage=excluded.leverage,quantity=excluded.quantity,risk_reward=excluded.risk_reward,reason=excluded.reason,outcome=excluded.outcome,pnl_usdt=excluded.pnl_usdt,updated_at=excluded.updated_at",
            params![entry_id, symbol, input.mode, input.side, input.margin_usdt, input.entry_price, input.take_profit_price, input.stop_loss_price, input.leverage, input.quantity, input.risk_reward, input.reason, input.outcome, input.pnl_usdt, timestamp],
        )?;
        Ok(self.conn.query_row("SELECT id,symbol,mode,side,margin_usdt,entry_price,take_profit_price,stop_loss_price,leverage,quantity,risk_reward,reason,outcome,pnl_usdt,created_at,updated_at FROM trade_journal WHERE id=?1", params![entry_id], map_trade_journal)?)
    }

    pub fn delete_trade_journal(&mut self, entry_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM trade_journal WHERE id=?1", params![entry_id])?;
        Ok(())
    }

    pub fn export_encrypted_backup(&mut self, password: &str) -> Result<BackupInfo> {
        if self.path.as_os_str() == ":memory:" { return Err(NexoraError::Validation("backup requires a file database".to_string())); }
        self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        let bytes = std::fs::read(&self.path)?;
        let archive = crate::backup::encrypt_backup(password, &bytes)?;
        let dir = self.path.parent().map(|parent| parent.join("backups")).unwrap_or_else(|| PathBuf::from("backups"));
        std::fs::create_dir_all(&dir)?;
        let stamp = Utc::now().format("%Y%m%d-%H%M%S");
        let path = dir.join(format!("nexora-{stamp}.nexora"));
        std::fs::write(&path, &archive)?;
        Ok(BackupInfo { path: path.display().to_string(), bytes: archive.len() as u64, created_at: now(), restart_required: false, message: "Backup terenkripsi dibuat dari database SQLite termasuk vault terenkripsi di dalamnya.".to_string() })
    }

    pub fn list_encrypted_backups(&self) -> Result<Vec<BackupInfo>> {
        let dir = self.path.parent().map(|parent| parent.join("backups")).unwrap_or_else(|| PathBuf::from("backups"));
        let mut backups = Vec::new();
        if dir.exists() {
            for entry in std::fs::read_dir(dir)? {
                let entry = entry?;
                let path = entry.path();
                if path.extension().and_then(|v| v.to_str()) == Some("nexora") {
                    let metadata = entry.metadata()?;
                    backups.push(BackupInfo { path: path.display().to_string(), bytes: metadata.len(), created_at: metadata.modified().map(|time| chrono::DateTime::<Utc>::from(time).to_rfc3339()).unwrap_or_default(), restart_required: false, message: String::new() });
                }
            }
        }
        backups.sort_by(|a, b| b.path.cmp(&a.path));
        Ok(backups)
    }

    pub fn import_encrypted_backup(&mut self, path: &str, password: &str) -> Result<BackupInfo> {
        if self.path.as_os_str() == ":memory:" { return Err(NexoraError::Validation("backup import requires a file database".to_string())); }
        let archive = std::fs::read(path)?;
        let bytes = crate::backup::decrypt_backup(password, &archive)?;
        let dir = self.path.parent().map(|parent| parent.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
        let temp = dir.join("nexora-import-check.db");
        std::fs::write(&temp, &bytes)?;
        let check = Connection::open(&temp).and_then(|conn| db::integrity_check(&conn).map_err(|err| rusqlite::Error::ToSqlConversionFailure(Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, err.to_string())))));
        let _ = std::fs::remove_file(&temp);
        if check? != "ok" { return Err(NexoraError::Validation("backup database integrity check failed".to_string())); }
        self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        let stamp = Utc::now().format("%Y%m%d-%H%M%S");
        let safety = dir.join(format!("nexora-before-import-{stamp}.db"));
        std::fs::copy(&self.path, &safety)?;
        std::fs::write(&self.path, &bytes)?;
        Ok(BackupInfo { path: path.to_string(), bytes: bytes.len() as u64, created_at: now(), restart_required: true, message: format!("Backup diimpor. Database lama disalin ke {}. Tutup dan buka lagi NEXORA agar data baru terbaca.", safety.display()) })
    }
}

fn map_vps_server(row: &Row<'_>) -> rusqlite::Result<VpsServer> {
    Ok(VpsServer {
        id: row.get(0)?, name: row.get(1)?, host: row.get(2)?, port: row.get::<_, i64>(3)? as u16, username: row.get(4)?, auth_method: row.get(5)?, os: row.get(6)?, description: row.get(7)?, backup_path: row.get(8)?, status: row.get(9)?, last_connection_at: row.get(10)?, created_at: row.get(11)?, updated_at: row.get(12)?, host_fingerprint: row.get(13)?, has_saved_secret: row.get::<_, i64>(14)? != 0,
    })
}

fn map_earthquake(row: &Row<'_>) -> rusqlite::Result<EarthquakeRecord> {
    Ok(EarthquakeRecord { id: row.get(0)?, source: row.get(1)?, event_key: row.get(2)?, occurred_at: row.get(3)?, magnitude: row.get(4)?, depth_km: row.get(5)?, latitude: row.get(6)?, longitude: row.get(7)?, location: row.get(8)?, coordinates: row.get(9)?, potential: row.get(10)?, felt: row.get(11)?, shakemap: row.get(12)?, fetched_at: row.get(13)? })
}

fn map_event(row: &Row<'_>) -> rusqlite::Result<CalendarEvent> {
    Ok(CalendarEvent { id: row.get(0)?, title: row.get(1)?, description: row.get(2)?, category: row.get(3)?, color: row.get(4)?, starts_at: row.get(5)?, ends_at: row.get(6)?, recurrence: row.get(7)?, reminder_minutes: row.get(8)?, created_at: row.get(9)?, updated_at: row.get(10)? })
}

fn map_trade_journal(row: &Row<'_>) -> rusqlite::Result<TradeJournalEntry> {
    Ok(TradeJournalEntry { id: row.get(0)?, symbol: row.get(1)?, mode: row.get(2)?, side: row.get(3)?, margin_usdt: row.get(4)?, entry_price: row.get(5)?, take_profit_price: row.get(6)?, stop_loss_price: row.get(7)?, leverage: row.get(8)?, quantity: row.get(9)?, risk_reward: row.get(10)?, reason: row.get(11)?, outcome: row.get(12)?, pnl_usdt: row.get(13)?, created_at: row.get(14)?, updated_at: row.get(15)? })
}

fn alarm_pin_hash(salt: &str, pin: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(pin.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn map_alarm(row: &Row<'_>) -> rusqlite::Result<AlarmItem> {
    Ok(AlarmItem { id: row.get(0)?, label: row.get(1)?, time: row.get(2)?, sound: row.get(3)?, repeat_days: row.get(4)?, enabled: row.get::<_, i64>(5)? != 0, last_fired_date: row.get(6)?, created_at: row.get(7)?, updated_at: row.get(8)? })
}

fn map_task(row: &Row<'_>) -> rusqlite::Result<TaskItem> {
    Ok(TaskItem { id: row.get(0)?, title: row.get(1)?, description: row.get(2)?, category: row.get(3)?, priority: row.get(4)?, due_at: row.get(5)?, completed: row.get::<_, i64>(6)? != 0, reminder_minutes: row.get(7)?, created_at: row.get(8)?, updated_at: row.get(9)? })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_and_local_crud_work() {
        let mut store = Store::open_in_memory().unwrap();
        assert_eq!(store.storage_info().unwrap().integrity, "ok");
        let note = store.save_note(NoteInput { id: None, title: "Test".into(), body: "Body".into(), folder: "Inbox".into(), tags: vec!["ops".into()], pinned: true, archived: false }).unwrap();
        assert_eq!(store.list_notes(Some("Body"), false).unwrap()[0].id, note.id);
        let task = store.save_task(TaskInput { id: None, title: "Ship".into(), description: String::new(), category: "Work".into(), priority: "high".into(), due_at: None, completed: false, reminder_minutes: 30 }).unwrap();
        assert_eq!(store.list_tasks().unwrap()[0].id, task.id);
        let first = store.create_notification("earthquake", "Gempa", "M5", "BMKG", Some("event-1")).unwrap();
        let second = store.create_notification("earthquake", "Gempa", "M5", "BMKG", Some("event-1")).unwrap();
        assert!(first.is_some());
        assert!(second.is_none());
        let alarm = store.save_alarm(AlarmInput { id: None, label: "Bangun".into(), time: "05:30".into(), sound: "bell".into(), repeat_days: "daily".into(), enabled: true }).unwrap();
        assert_eq!(store.list_alarms().unwrap()[0].id, alarm.id);
        store.set_alarm_pin("1234").unwrap();
        assert!(store.alarm_pin_set().unwrap());
        assert!(store.verify_alarm_pin("1234").unwrap());
        assert!(!store.verify_alarm_pin("9999").unwrap());
    }

    #[test]
    fn vault_encrypts_vps_secret() {
        let mut store = Store::open_in_memory().unwrap();
        let server = store.save_vps_server(VpsServerInput { id: None, name: "Main".into(), host: "example.com".into(), port: 22, username: "root".into(), auth_method: "password".into(), os: "Debian".into(), description: String::new(), backup_path: None }).unwrap();
        store.vault_setup("correct horse battery staple").unwrap();
        store.save_vps_secret(&server.id, "password", "secret-value").unwrap();
        assert_eq!(store.get_vps_secret(&server.id, "password").unwrap().unwrap(), "secret-value");
        let biometric_key = store.vault_key_base64_for_biometric().unwrap();
        store.vault_lock();
        assert!(store.get_vps_secret(&server.id, "password").is_err());
        store.vault_unlock_with_key_base64(&biometric_key).unwrap();
        assert_eq!(store.get_vps_secret(&server.id, "password").unwrap().unwrap(), "secret-value");
    }

    #[test]
    fn vps_none_auth_profile_is_allowed() {
        let mut store = Store::open_in_memory().unwrap();
        let server = store.save_vps_server(VpsServerInput { id: None, name: "Open".into(), host: "example.com".into(), port: 22, username: "guest".into(), auth_method: "none".into(), os: String::new(), description: String::new(), backup_path: None }).unwrap();
        assert_eq!(server.auth_method, "none");
    }
}
