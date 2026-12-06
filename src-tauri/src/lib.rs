use nexora_core::crypto::{self, IndicatorSet, Kline, MarketCapAsset, Ticker24h};
use nexora_core::cve;
use nexora_core::diagram;
use nexora_core::documents;
use nexora_core::earthquake;
use nexora_core::github;
use nexora_core::local_device::{self, LocalCommandOutput, LocalDeviceInfo, LocalDirectory, LocalRoot};
use nexora_core::models::*;
use nexora_core::netdiag;
use nexora_core::ssh::{self, SshAuth, SshSession};
use nexora_core::vps;
use nexora_core::{NexoraError, Store};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex as AsyncMutex;

mod android_alarm;
mod android_biometric;
mod android_location;
mod android_ocr;
mod android_wifi;

struct AppState {
    store: Mutex<Store>,
    ssh_sessions: AsyncMutex<HashMap<String, SshSession>>,
}

type CmdResult<T> = Result<T, String>;

fn err<T>(error: NexoraError) -> CmdResult<T> {
    Err(error.to_string())
}

#[derive(Debug, Deserialize)]
struct AuthInput {
    password: Option<String>,
    private_key: Option<String>,
    key_passphrase: Option<String>,
    use_saved_secret: Option<bool>,
    trust_host_key: Option<String>,
}

#[derive(Debug, Serialize)]
struct CryptoOverview {
    tickers: Vec<Ticker24h>,
    global: Option<crypto::GlobalMarket>,
    market_caps: Vec<MarketCapAsset>,
    errors: Vec<String>,
}

#[derive(Debug, Serialize)]
struct EarthquakeRefresh {
    records: Vec<EarthquakeRecord>,
    inserted: usize,
    errors: Vec<String>,
    notifications_created: usize,
}

#[derive(Debug, Serialize)]
struct SshOpenResult {
    session_id: String,
    host_fingerprint: String,
}

fn local_roots(app: &AppHandle) -> Vec<LocalRoot> {
    let mut roots = Vec::new();
    if let Ok(path) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&path);
        roots.push(LocalRoot { label: "Data aplikasi".to_string(), path: path.to_string_lossy().to_string(), writable: true });
    }
    if let Ok(path) = app.path().app_cache_dir() {
        let _ = std::fs::create_dir_all(&path);
        roots.push(LocalRoot { label: "Cache aplikasi".to_string(), path: path.to_string_lossy().to_string(), writable: true });
    }
    let external_app = PathBuf::from("/storage/emulated/0/Android/data/com.fazax.nexora/files");
    if external_app.exists() || std::fs::create_dir_all(&external_app).is_ok() {
        roots.push(LocalRoot { label: "File eksternal aplikasi".to_string(), path: external_app.to_string_lossy().to_string(), writable: true });
    }
    let shared = PathBuf::from("/storage/emulated/0");
    if shared.exists() {
        roots.push(LocalRoot { label: "Penyimpanan bersama (terbatas Android)".to_string(), path: shared.to_string_lossy().to_string(), writable: false });
    }
    roots
}

fn find_local_root(app: &AppHandle, root_path: &str) -> Result<(PathBuf, bool), String> {
    for root in local_roots(app) {
        let candidate = PathBuf::from(&root.path);
        let requested = PathBuf::from(root_path);
        let same = candidate == requested || candidate.canonicalize().ok() == requested.canonicalize().ok();
        if same { return Ok((candidate, root.writable)); }
    }
    Err("Root lokal tidak dikenal".to_string())
}

fn resolve_auth(store: &Store, server: &VpsServer, input: AuthInput) -> Result<SshAuth, String> {
    if server.auth_method == "none" {
        return Ok(SshAuth { password: None, private_key: None, key_passphrase: None, none: true });
    }
    let mut auth = SshAuth { password: input.password, private_key: input.private_key, key_passphrase: input.key_passphrase, none: false };
    if input.use_saved_secret.unwrap_or(false) {
        if auth.password.is_none() {
            auth.password = store.get_vps_secret(&server.id, "password").map_err(|e| e.to_string())?;
        }
        if auth.private_key.is_none() {
            auth.private_key = store.get_vps_secret(&server.id, "private_key").map_err(|e| e.to_string())?;
        }
        if auth.key_passphrase.is_none() {
            auth.key_passphrase = store.get_vps_secret(&server.id, "key_passphrase").map_err(|e| e.to_string())?;
        }
    }
    Ok(auth)
}

fn expected_fingerprint(store: &mut Store, server_id: &str, trust_host_key: Option<String>) -> Result<Option<String>, String> {
    if let Some(fingerprint) = trust_host_key {
        store.trust_host_key(server_id, &fingerprint).map_err(|e| e.to_string())?;
    }
    store.known_host_fingerprint(server_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn app_info(state: State<AppState>) -> CmdResult<AppInfo> {
    Ok(state.store.lock().map_err(|e| e.to_string())?.app_info())
}

#[tauri::command]
fn storage_info(state: State<AppState>) -> CmdResult<StorageInfo> {
    state.store.lock().map_err(|e| e.to_string())?.storage_info().map_err(|e| e.to_string())
}

#[tauri::command]
fn list_settings(state: State<AppState>) -> CmdResult<Vec<(String, String)>> {
    state.store.lock().map_err(|e| e.to_string())?.list_settings().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_setting(state: State<AppState>, key: String, value: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.set_setting(&key, &value).map_err(|e| e.to_string())
}

#[tauri::command]
fn dashboard_layout(state: State<AppState>) -> CmdResult<Vec<DashboardWidget>> {
    state.store.lock().map_err(|e| e.to_string())?.dashboard_layout().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_dashboard_layout(state: State<AppState>, widgets: Vec<DashboardWidget>) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.save_dashboard_layout(&widgets).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_vps_servers(state: State<AppState>) -> CmdResult<Vec<VpsServer>> {
    state.store.lock().map_err(|e| e.to_string())?.list_vps_servers().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_vps_server(state: State<AppState>, input: VpsServerInput) -> CmdResult<VpsServer> {
    state.store.lock().map_err(|e| e.to_string())?.save_vps_server(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_vps_server(state: State<AppState>, server_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_vps_server(&server_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn vps_connection_history(state: State<AppState>, server_id: String) -> CmdResult<Vec<ConnectionHistory>> {
    state.store.lock().map_err(|e| e.to_string())?.connection_history(&server_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn vault_status(state: State<AppState>) -> CmdResult<serde_json::Value> {
    state.store.lock().map_err(|e| e.to_string())?.vault_status().map_err(|e| e.to_string())
}

#[tauri::command]
fn vault_setup(state: State<AppState>, passphrase: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.vault_setup(&passphrase).map_err(|e| e.to_string())
}

#[tauri::command]
fn vault_unlock(state: State<AppState>, passphrase: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.vault_unlock(&passphrase).map_err(|e| e.to_string())
}

#[tauri::command]
fn vault_lock(state: State<AppState>) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.vault_lock();
    Ok(())
}

fn parse_biometric_json(raw: String) -> CmdResult<serde_json::Value> {
    serde_json::from_str(&raw).map_err(|err| err.to_string())
}

fn biometric_error(value: &serde_json::Value) -> String {
    value.get("error").and_then(|item| item.as_str()).unwrap_or("Biometric operation failed").to_string()
}

#[tauri::command]
fn biometric_status(state: State<AppState>) -> CmdResult<serde_json::Value> {
    let mut value = parse_biometric_json(android_biometric::status()?)?;
    let store_status = state.store.lock().map_err(|e| e.to_string())?.vault_status().map_err(|e| e.to_string())?;
    if let Some(object) = value.as_object_mut() {
        object.insert("configured".to_string(), store_status.get("configured").cloned().unwrap_or(serde_json::Value::Bool(false)));
        object.insert("unlocked".to_string(), store_status.get("unlocked").cloned().unwrap_or(serde_json::Value::Bool(false)));
    }
    Ok(value)
}

#[tauri::command]
fn biometric_enable(state: State<AppState>) -> CmdResult<serde_json::Value> {
    let key = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        store.vault_key_base64_for_biometric().map_err(|e| e.to_string())?
    };
    let value = parse_biometric_json(android_biometric::enable(&key)?)?;
    if value.get("ok").and_then(|item| item.as_bool()) != Some(true) {
        return Err(biometric_error(&value));
    }
    state.store.lock().map_err(|e| e.to_string())?.set_biometric_enabled(true).map_err(|e| e.to_string())?;
    biometric_status(state)
}

#[tauri::command]
fn biometric_unlock(state: State<AppState>) -> CmdResult<serde_json::Value> {
    let value = parse_biometric_json(android_biometric::unlock()?)?;
    if value.get("ok").and_then(|item| item.as_bool()) != Some(true) {
        return Err(biometric_error(&value));
    }
    let key = value.get("vault_key_base64").and_then(|item| item.as_str()).ok_or_else(|| "Biometric unlock did not return a vault key".to_string())?;
    state.store.lock().map_err(|e| e.to_string())?.vault_unlock_with_key_base64(key).map_err(|e| e.to_string())?;
    biometric_status(state)
}

#[tauri::command]
fn biometric_disable(state: State<AppState>) -> CmdResult<serde_json::Value> {
    let value = parse_biometric_json(android_biometric::disable()?)?;
    if value.get("ok").and_then(|item| item.as_bool()) != Some(true) {
        return Err(biometric_error(&value));
    }
    state.store.lock().map_err(|e| e.to_string())?.set_biometric_enabled(false).map_err(|e| e.to_string())?;
    biometric_status(state)
}

#[tauri::command]
fn save_vps_secret(state: State<AppState>, server_id: String, kind: String, secret: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.save_vps_secret(&server_id, &kind, &secret).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_vps_secret(state: State<AppState>, server_id: String, kind: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_vps_secret(&server_id, &kind).map_err(|e| e.to_string())
}

#[tauri::command]
async fn vps_test_connection(state: State<'_, AppState>, server_id: String, auth: AuthInput) -> CmdResult<ssh::SshTestResult> {
    let (server, resolved_auth, expected) = {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        let server = store.get_vps_server(&server_id).map_err(|e| e.to_string())?;
        let expected = expected_fingerprint(&mut store, &server_id, auth.trust_host_key.clone())?;
        let resolved_auth = resolve_auth(&store, &server, auth)?;
        (server, resolved_auth, expected)
    };
    match ssh::test_connection(&server, &resolved_auth, expected).await {
        Ok(result) => {
            if let Ok(mut store) = state.store.lock() {
                let _ = store.record_connection(&server_id, "online", &result.message, Some(&result.host_fingerprint));
            }
            Ok(result)
        }
        Err(error) => {
            if let Ok(mut store) = state.store.lock() {
                let _ = store.record_connection(&server_id, "error", &error.to_string(), None);
            }
            err(error)
        }
    }
}

#[tauri::command]
async fn vps_metrics(state: State<'_, AppState>, server_id: String, auth: AuthInput) -> CmdResult<vps::VpsMetrics> {
    let (server, resolved_auth, expected) = {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        let server = store.get_vps_server(&server_id).map_err(|e| e.to_string())?;
        let expected = expected_fingerprint(&mut store, &server_id, auth.trust_host_key.clone())?;
        let resolved_auth = resolve_auth(&store, &server, auth)?;
        (server, resolved_auth, expected)
    };
    let output = ssh::exec(&server, &resolved_auth, expected, vps::metrics_command()).await.map_err(|e| e.to_string())?;
    if let Ok(mut store) = state.store.lock() {
        let _ = store.record_connection(&server_id, "online", "Metrics fetched", Some(&output.host_fingerprint));
    }
    Ok(vps::parse_metrics(&output.stdout))
}

#[tauri::command]
async fn vps_tool(state: State<'_, AppState>, server_id: String, tool: String, auth: AuthInput) -> CmdResult<ssh::ExecOutput> {
    let (server, resolved_auth, expected) = {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        let server = store.get_vps_server(&server_id).map_err(|e| e.to_string())?;
        let expected = expected_fingerprint(&mut store, &server_id, auth.trust_host_key.clone())?;
        let resolved_auth = resolve_auth(&store, &server, auth)?;
        (server, resolved_auth, expected)
    };
    let command = vps::tool_command(&tool, server.backup_path.as_deref()).ok_or_else(|| "Tool unavailable or backup path is not configured".to_string())?;
    ssh::exec(&server, &resolved_auth, expected, &command).await.map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
struct FileTransferResult {
    message: String,
    bytes: u64,
    local_path: Option<String>,
    remote_path: String,
    host_fingerprint: String,
}

fn resolve_ssh_target(state: &State<'_, AppState>, server_id: &str, auth: AuthInput) -> CmdResult<(VpsServer, SshAuth, Option<String>)> {
    let mut store = state.store.lock().map_err(|e| e.to_string())?;
    let server = store.get_vps_server(server_id).map_err(|e| e.to_string())?;
    let expected = expected_fingerprint(&mut store, server_id, auth.trust_host_key.clone())?;
    let resolved_auth = resolve_auth(&store, &server, auth)?;
    Ok((server, resolved_auth, expected))
}

#[tauri::command]
fn list_ssh_snippets(state: State<AppState>) -> CmdResult<Vec<SshSnippet>> {
    state.store.lock().map_err(|e| e.to_string())?.list_ssh_snippets().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_ssh_snippet(state: State<AppState>, input: SshSnippetInput) -> CmdResult<SshSnippet> {
    state.store.lock().map_err(|e| e.to_string())?.save_ssh_snippet(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_ssh_snippet(state: State<AppState>, snippet_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_ssh_snippet(&snippet_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn vps_cron_get(state: State<'_, AppState>, server_id: String, auth: AuthInput) -> CmdResult<ssh::ExecOutput> {
    let (server, resolved_auth, expected) = resolve_ssh_target(&state, &server_id, auth)?;
    ssh::cron_get(&server, &resolved_auth, expected).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn vps_cron_set(state: State<'_, AppState>, server_id: String, auth: AuthInput, content: String) -> CmdResult<ssh::ExecOutput> {
    let (server, resolved_auth, expected) = resolve_ssh_target(&state, &server_id, auth)?;
    ssh::cron_set(&server, &resolved_auth, expected, &content).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_list(state: State<'_, AppState>, server_id: String, auth: AuthInput, path: String) -> CmdResult<ssh::SftpList> {
    let (server, resolved_auth, expected) = resolve_ssh_target(&state, &server_id, auth)?;
    ssh::sftp_list(&server, &resolved_auth, expected, &path).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_download(state: State<'_, AppState>, app: AppHandle, server_id: String, auth: AuthInput, remote_path: String, root_path: String, local_path: String) -> CmdResult<FileTransferResult> {
    let (root, writable) = find_local_root(&app, &root_path)?;
    if !writable { return Err("Root lokal tujuan read-only".to_string()); }
    let (server, resolved_auth, expected) = resolve_ssh_target(&state, &server_id, auth)?;
    let (bytes, host_fingerprint) = ssh::sftp_download(&server, &resolved_auth, expected, &remote_path).await.map_err(|e| e.to_string())?;
    let entry = local_device::write_bytes(&root, &PathBuf::from(&local_path), &bytes).map_err(|e| e.to_string())?;
    Ok(FileTransferResult { message: "Download SFTP selesai".to_string(), bytes: bytes.len() as u64, local_path: Some(entry.path), remote_path, host_fingerprint })
}

#[tauri::command]
async fn sftp_upload(state: State<'_, AppState>, app: AppHandle, server_id: String, auth: AuthInput, remote_path: String, root_path: String, local_path: String) -> CmdResult<FileTransferResult> {
    let (root, _) = find_local_root(&app, &root_path)?;
    let bytes = local_device::read_bytes(&root, &PathBuf::from(&local_path), 25 * 1024 * 1024).map_err(|e| e.to_string())?;
    let (server, resolved_auth, expected) = resolve_ssh_target(&state, &server_id, auth)?;
    let host_fingerprint = ssh::sftp_upload(&server, &resolved_auth, expected, &remote_path, &bytes).await.map_err(|e| e.to_string())?;
    Ok(FileTransferResult { message: "Upload SFTP selesai".to_string(), bytes: bytes.len() as u64, local_path: Some(local_path), remote_path, host_fingerprint })
}

#[tauri::command]
async fn ssh_open_session(state: State<'_, AppState>, server_id: String, auth: AuthInput) -> CmdResult<SshOpenResult> {
    let (server, resolved_auth, expected) = {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        let server = store.get_vps_server(&server_id).map_err(|e| e.to_string())?;
        let expected = expected_fingerprint(&mut store, &server_id, auth.trust_host_key.clone())?;
        let resolved_auth = resolve_auth(&store, &server, auth)?;
        (server, resolved_auth, expected)
    };
    let session = SshSession::open(&server, &resolved_auth, expected).await.map_err(|e| e.to_string())?;
    let session_id = uuid_like();
    let host_fingerprint = session.host_fingerprint.clone();
    state.ssh_sessions.lock().await.insert(session_id.clone(), session);
    if let Ok(mut store) = state.store.lock() {
        let _ = store.record_connection(&server_id, "online", "SSH terminal opened", Some(&host_fingerprint));
    }
    Ok(SshOpenResult { session_id, host_fingerprint })
}

fn uuid_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("ssh-{nanos:x}")
}

#[tauri::command]
async fn ssh_send_input(state: State<'_, AppState>, session_id: String, input: String, confirmed_destructive: bool) -> CmdResult<()> {
    if input.contains('\n') || input.contains('\r') {
        let risk = vps::classify_command(&input);
        if risk.destructive && !confirmed_destructive {
            return Err(format!("Destructive command requires confirmation: {}", risk.reason.unwrap_or_else(|| "risky command".to_string())));
        }
    }
    let mut sessions = state.ssh_sessions.lock().await;
    let session = sessions.get_mut(&session_id).ok_or_else(|| "SSH session not found".to_string())?;
    session.send_input(&input).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_poll_output(state: State<'_, AppState>, session_id: String) -> CmdResult<String> {
    let mut sessions = state.ssh_sessions.lock().await;
    let session = sessions.get_mut(&session_id).ok_or_else(|| "SSH session not found".to_string())?;
    session.poll_output().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_close_session(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    if let Some(session) = state.ssh_sessions.lock().await.remove(&session_id) {
        session.close().await;
    }
    Ok(())
}

#[tauri::command]
fn classify_command(command: String) -> vps::CommandRisk {
    vps::classify_command(&command)
}

#[tauri::command]
fn local_device_info(app: AppHandle) -> CmdResult<LocalDeviceInfo> {
    let mut storage_paths = Vec::new();
    if let Ok(path) = app.path().app_data_dir() { storage_paths.push(("Data internal aplikasi".to_string(), path)); }
    let shared = PathBuf::from("/storage/emulated/0");
    if shared.exists() { storage_paths.push(("Penyimpanan bersama".to_string(), shared)); }
    storage_paths.push(("Sistem /data".to_string(), PathBuf::from("/data")));
    Ok(local_device::local_device_info(&storage_paths))
}

#[tauri::command]
fn local_roots_command(app: AppHandle) -> CmdResult<Vec<LocalRoot>> {
    Ok(local_roots(&app))
}

#[tauri::command]
fn local_list_directory(app: AppHandle, root_path: String, path: String) -> CmdResult<LocalDirectory> {
    let (root, _) = find_local_root(&app, &root_path)?;
    local_device::list_directory(&root, &PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_create_directory(app: AppHandle, root_path: String, path: String, name: String) -> CmdResult<LocalDirectory> {
    let (root, writable) = find_local_root(&app, &root_path)?;
    if !writable { return Err("Root ini read-only di NEXORA karena batasan penyimpanan Android".to_string()); }
    local_device::create_directory(&root, &PathBuf::from(path), &name).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_rename_entry(app: AppHandle, root_path: String, path: String, new_name: String) -> CmdResult<LocalDirectory> {
    let (root, writable) = find_local_root(&app, &root_path)?;
    if !writable { return Err("Root ini read-only di NEXORA karena batasan penyimpanan Android".to_string()); }
    local_device::rename_entry(&root, &PathBuf::from(path), &new_name).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_delete_entry(app: AppHandle, root_path: String, path: String) -> CmdResult<LocalDirectory> {
    let (root, writable) = find_local_root(&app, &root_path)?;
    if !writable { return Err("Root ini read-only di NEXORA karena batasan penyimpanan Android".to_string()); }
    local_device::delete_entry(&root, &PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_read_text(app: AppHandle, root_path: String, path: String) -> CmdResult<String> {
    let (root, _) = find_local_root(&app, &root_path)?;
    local_device::read_text_preview(&root, &PathBuf::from(path), 256 * 1024).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_run_command(app: AppHandle, root_path: String, cwd: String, command: String, confirmed_destructive: bool) -> CmdResult<LocalCommandOutput> {
    let risk = vps::classify_command(&command);
    if risk.destructive && !confirmed_destructive {
        return Err(format!("Perintah destruktif membutuhkan konfirmasi: {}", risk.reason.unwrap_or_else(|| "destructive".to_string())));
    }
    let (root, _) = find_local_root(&app, &root_path)?;
    local_device::run_local_command(&root, &PathBuf::from(cwd), &command, Duration::from_secs(15)).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_watchlist(state: State<AppState>) -> CmdResult<Vec<CryptoWatchlistItem>> {
    state.store.lock().map_err(|e| e.to_string())?.list_watchlist().map_err(|e| e.to_string())
}

#[tauri::command]
fn add_watchlist(state: State<AppState>, symbol: String, group_name: String) -> CmdResult<CryptoWatchlistItem> {
    state.store.lock().map_err(|e| e.to_string())?.add_watchlist(&symbol, &group_name).map_err(|e| e.to_string())
}

#[tauri::command]
fn update_watchlist(state: State<AppState>, item_id: String, pinned: bool, group_name: String, position: i64) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.update_watchlist(&item_id, pinned, &group_name, position).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_watchlist(state: State<AppState>, item_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_watchlist(&item_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_alerts(state: State<AppState>) -> CmdResult<Vec<CryptoAlert>> {
    state.store.lock().map_err(|e| e.to_string())?.list_alerts().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_alert(state: State<AppState>, symbol: String, kind: String, threshold: f64) -> CmdResult<CryptoAlert> {
    state.store.lock().map_err(|e| e.to_string())?.save_alert(&symbol, &kind, threshold).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_alert(state: State<AppState>, alert_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_alert(&alert_id).map_err(|e| e.to_string())
}

fn cache_age_seconds(fetched_at: &str) -> Option<i64> {
    let fetched = chrono::DateTime::parse_from_rfc3339(fetched_at).ok()?;
    Some(chrono::Utc::now().timestamp() - fetched.timestamp())
}

fn cached_global_market(state: &State<AppState>, max_age_seconds: Option<i64>) -> Option<crypto::GlobalMarket> {
    let store = state.store.lock().ok()?;
    let cache = store.cache_get("coingecko:global").ok()??;
    if let Some(max_age) = max_age_seconds {
        if cache_age_seconds(&cache.fetched_at).map(|age| age > max_age).unwrap_or(true) { return None; }
    }
    let mut value = serde_json::from_str::<crypto::GlobalMarket>(&cache.payload).ok()?;
    value.source = format!("Cached CoinGecko data from {}", cache.fetched_at);
    Some(value)
}

fn cached_market_caps(state: &State<AppState>, max_age_seconds: Option<i64>) -> Option<Vec<crypto::MarketCapAsset>> {
    let store = state.store.lock().ok()?;
    let cache = store.cache_get("coingecko:markets").ok()??;
    if let Some(max_age) = max_age_seconds {
        if cache_age_seconds(&cache.fetched_at).map(|age| age > max_age).unwrap_or(true) { return None; }
    }
    let mut values = serde_json::from_str::<Vec<crypto::MarketCapAsset>>(&cache.payload).ok()?;
    for value in &mut values { value.source = format!("Cached CoinGecko data from {}", cache.fetched_at); }
    Some(values)
}

fn provider_error_message(provider: &str, error: &NexoraError, used_cache: bool) -> String {
    let text = error.to_string();
    if text.contains("rate limited") {
        if used_cache { format!("{provider} rate limited; memakai cache terakhir") } else { format!("{provider} rate limited; coba lagi beberapa menit") }
    } else if used_cache {
        format!("{provider} tidak tersedia; memakai cache terakhir")
    } else {
        format!("{provider} tidak tersedia")
    }
}

fn cached_financial_news(state: &State<AppState>, cache_key: &str, max_age_seconds: Option<i64>) -> Option<nexora_core::news::FinancialNewsResult> {
    let store = state.store.lock().ok()?;
    let cache = store.cache_get(cache_key).ok()??;
    if let Some(max_age) = max_age_seconds {
        if cache_age_seconds(&cache.fetched_at).map(|age| age > max_age).unwrap_or(true) { return None; }
    }
    let mut value = serde_json::from_str::<nexora_core::news::FinancialNewsResult>(&cache.payload).ok()?;
    value.from_cache = true;
    value.source = format!("Cached GDELT data from {}", cache.fetched_at);
    Some(value)
}

#[tauri::command]
async fn financial_news(state: State<'_, AppState>, category: String, query: Option<String>, limit: Option<usize>) -> CmdResult<nexora_core::news::FinancialNewsResult> {
    let category = nexora_core::news::normalize_category(&category);
    let query_text = query.unwrap_or_default().trim().to_string();
    let limit = limit.unwrap_or(25).clamp(1, 50);
    let cache_key = format!("gdelt:finance:{category}:{}:{limit}", query_text.to_lowercase());
    if let Some(cached) = cached_financial_news(&state, &cache_key, Some(900)) {
        return Ok(cached);
    }
    match nexora_core::news::financial_news(&category, Some(&query_text), limit).await {
        Ok(value) => {
            if let Ok(mut store) = state.store.lock() {
                let _ = store.cache_put(&cache_key, "gdelt", &serde_json::to_string(&value).unwrap_or_default());
            }
            Ok(value)
        }
        Err(error) => {
            if let Some(mut cached) = cached_financial_news(&state, &cache_key, None) {
                cached.errors.push(provider_error_message("GDELT", &error, true));
                Ok(cached)
            } else {
                Err(provider_error_message("GDELT", &error, false))
            }
        }
    }
}

#[tauri::command]
async fn crypto_overview(state: State<'_, AppState>) -> CmdResult<CryptoOverview> {
    let symbols = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let mut symbols: Vec<String> = store.list_watchlist().map_err(|e| e.to_string())?.into_iter().map(|item| item.symbol).collect();
        for symbol in ["BTCUSDT", "ETHUSDT", "SOLUSDT"] {
            if !symbols.contains(&symbol.to_string()) { symbols.push(symbol.to_string()); }
        }
        symbols
    };
    let mut tickers = Vec::new();
    let mut errors = Vec::new();
    for symbol in symbols.iter().take(12) {
        match crypto::fetch_ticker(symbol).await {
            Ok(ticker) => {
                if let Ok(mut store) = state.store.lock() {
                    let _ = store.cache_put(&format!("ticker:{symbol}"), "binance", &serde_json::to_string(&ticker).unwrap_or_default());
                }
                tickers.push(ticker);
            }
            Err(error) => {
                errors.push(format!("{symbol}: {error}"));
                if let Ok(store) = state.store.lock() {
                    if let Ok(Some(cache)) = store.cache_get(&format!("ticker:{symbol}")) {
                        if let Ok(mut ticker) = serde_json::from_str::<Ticker24h>(&cache.payload) {
                            ticker.source = format!("Cached Binance data from {}", cache.fetched_at);
                            tickers.push(ticker);
                        }
                    }
                }
            }
        }
    }
    let global = if let Some(cached) = cached_global_market(&state, Some(300)) {
        Some(cached)
    } else {
        match crypto::fetch_global_market().await {
            Ok(value) => {
                if let Ok(mut store) = state.store.lock() { let _ = store.cache_put("coingecko:global", "coingecko", &serde_json::to_string(&value).unwrap_or_default()); }
                Some(value)
            }
            Err(error) => {
                let cached = cached_global_market(&state, None);
                errors.push(provider_error_message("CoinGecko global", &error, cached.is_some()));
                cached
            }
        }
    };
    let market_caps = if let Some(cached) = cached_market_caps(&state, Some(300)) {
        cached
    } else {
        match crypto::fetch_market_caps().await {
            Ok(value) => {
                if let Ok(mut store) = state.store.lock() { let _ = store.cache_put("coingecko:markets", "coingecko", &serde_json::to_string(&value).unwrap_or_default()); }
                value
            }
            Err(error) => {
                let cached = cached_market_caps(&state, None);
                errors.push(provider_error_message("CoinGecko markets", &error, cached.is_some()));
                cached.unwrap_or_default()
            }
        }
    };
    evaluate_alerts(&state, &tickers);
    Ok(CryptoOverview { tickers, global, market_caps, errors })
}

fn evaluate_alerts(state: &State<AppState>, tickers: &[Ticker24h]) {
    if let Ok(mut store) = state.store.lock() {
        if let Ok(alerts) = store.list_alerts() {
            for alert in alerts.into_iter().filter(|alert| alert.enabled) {
                if let Some(ticker) = tickers.iter().find(|ticker| ticker.symbol == alert.symbol) {
                    if crypto::alert_triggered(&alert.kind, alert.threshold, ticker) {
                        let _ = store.mark_alert_triggered(&alert.id);
                        let _ = store.create_notification("crypto", &format!("Alert {}", alert.symbol), &format!("{} price {} ({:.2}%)", alert.symbol, ticker.price, ticker.change_percent_24h), "Binance", Some(&format!("{}:{}:{}", alert.id, ticker.fetched_at, alert.threshold)));
                    }
                }
            }
        }
    }
}

#[tauri::command]
async fn crypto_ticker(symbol: String) -> CmdResult<Ticker24h> {
    crypto::fetch_ticker(&symbol).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn crypto_klines(symbol: String, interval: String, limit: u32) -> CmdResult<Vec<Kline>> {
    crypto::fetch_klines(&symbol, &interval, limit).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn crypto_indicators(klines: Vec<Kline>) -> IndicatorSet {
    crypto::indicators(&klines)
}

#[tauri::command]
fn crypto_trade_plan(input: crypto::TradePlanInput) -> CmdResult<crypto::TradePlanOutput> {
    crypto::trade_plan(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn crypto_position_size(input: crypto::PositionSizeInput) -> CmdResult<crypto::PositionSizeOutput> {
    crypto::position_size(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn crypto_ladder(input: crypto::LadderInput) -> CmdResult<crypto::LadderOutput> {
    crypto::ladder_plan(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_trade_journal(state: State<AppState>) -> CmdResult<Vec<TradeJournalEntry>> {
    state.store.lock().map_err(|e| e.to_string())?.list_trade_journal().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_trade_journal(state: State<AppState>, input: TradeJournalInput) -> CmdResult<TradeJournalEntry> {
    state.store.lock().map_err(|e| e.to_string())?.save_trade_journal(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_trade_journal(state: State<AppState>, entry_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_trade_journal(&entry_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn cve_refresh(state: State<'_, AppState>, keywords: Vec<String>) -> CmdResult<cve::CveRefresh> {
    let (matches, catalog_version, date_released, fetched_at) = cve::fetch_cisa_kev(&keywords).await.map_err(|e| e.to_string())?;
    let mut notifications_created = 0usize;
    {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        for item in &matches {
            let title = format!("CVE KEV: {} {}", item.cve_id, item.product);
            let body = format!("{} • {} • Due {} • {}", item.vendor_project, item.vulnerability_name, item.due_date, item.required_action);
            if store.create_notification("cve", &title, &body, "CISA KEV", Some(&item.cve_id)).map_err(|e| e.to_string())?.is_some() {
                notifications_created += 1;
            }
        }
    }
    Ok(cve::CveRefresh { matches, notifications_created, catalog_version, date_released, source: "CISA Known Exploited Vulnerabilities".to_string(), fetched_at })
}

#[tauri::command]
fn export_encrypted_backup(state: State<AppState>, password: String) -> CmdResult<BackupInfo> {
    state.store.lock().map_err(|e| e.to_string())?.export_encrypted_backup(&password).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_encrypted_backups(state: State<AppState>) -> CmdResult<Vec<BackupInfo>> {
    state.store.lock().map_err(|e| e.to_string())?.list_encrypted_backups().map_err(|e| e.to_string())
}

#[tauri::command]
fn import_encrypted_backup(state: State<AppState>, path: String, password: String) -> CmdResult<BackupInfo> {
    state.store.lock().map_err(|e| e.to_string())?.import_encrypted_backup(&path, &password).map_err(|e| e.to_string())
}

#[tauri::command]
async fn network_diagnose(host: String, port: u16) -> CmdResult<netdiag::NetworkDiagnosticResult> {
    netdiag::diagnose(&host, port).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn port_scan(host: String, ports: String) -> CmdResult<netdiag::PortScanResult> {
    netdiag::port_scan(&host, &ports).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn wifi_analyze() -> CmdResult<serde_json::Value> {
    let raw = android_wifi::analyze()?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

#[tauri::command]
async fn tcp_ping(host: String, port: u16, count: usize) -> CmdResult<netdiag::TcpPingResult> {
    netdiag::tcp_ping(&host, port, count).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn lan_discovery(subnet: Option<String>) -> CmdResult<netdiag::LanDiscoveryResult> {
    netdiag::lan_discovery(subnet).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn speed_test() -> CmdResult<netdiag::SpeedTestResult> {
    netdiag::speed_test().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn github_search_repositories(query: String, sort: String, language: Option<String>, page: u32) -> CmdResult<github::GithubSearchResult> {
    github::search_repositories(&query, &sort, language, page).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn build_pdf_diagram(file_name: String, text: String) -> CmdResult<diagram::PdfDiagramResult> {
    diagram::build_pdf_diagram(&file_name, &text).map_err(|e| e.to_string())
}

#[tauri::command]
async fn earthquake_refresh(state: State<'_, AppState>) -> CmdResult<EarthquakeRefresh> {
    let (records, raw, errors) = earthquake::fetch_all_bmkg().await.map_err(|e| e.to_string())?;
    let (inserted, notifications_created, stored) = {
        let mut store = state.store.lock().map_err(|e| e.to_string())?;
        let inserted = store.upsert_earthquakes(&records, &raw).map_err(|e| e.to_string())?;
        let mut created = 0usize;
        for record in &records {
            let title = format!("Gempa M{} {}", record.magnitude.map(|v| v.to_string()).unwrap_or_else(|| "?".to_string()), record.location);
            let body = format!("{} • Kedalaman {} km • Sumber: BMKG", record.occurred_at, record.depth_km.map(|v| v.to_string()).unwrap_or_else(|| "?".to_string()));
            if store.create_notification("earthquake", &title, &body, "BMKG", Some(&record.event_key)).map_err(|e| e.to_string())?.is_some() { created += 1; }
        }
        let stored = store.list_earthquakes(None, None).map_err(|e| e.to_string())?;
        (inserted, created, stored)
    };
    Ok(EarthquakeRefresh { records: stored, inserted, errors, notifications_created })
}

#[tauri::command]
fn list_earthquakes(state: State<AppState>, query: Option<String>, min_magnitude: Option<f64>) -> CmdResult<Vec<EarthquakeRecord>> {
    state.store.lock().map_err(|e| e.to_string())?.list_earthquakes(query.as_deref(), min_magnitude).map_err(|e| e.to_string())
}

#[tauri::command]
fn earthquake_distance(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    earthquake::distance_km(lat1, lon1, lat2, lon2)
}

#[tauri::command]
async fn weather_fetch(adm4: String) -> CmdResult<nexora_core::weather::WeatherSummary> {
    nexora_core::weather::fetch_bmkg_weather(&adm4).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn list_world_clocks(state: State<AppState>) -> CmdResult<Vec<WorldClock>> {
    state.store.lock().map_err(|e| e.to_string())?.list_world_clocks().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_world_clock(state: State<AppState>, label: String, timezone: String) -> CmdResult<WorldClock> {
    state.store.lock().map_err(|e| e.to_string())?.save_world_clock(&label, &timezone).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_world_clock(state: State<AppState>, clock_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_world_clock(&clock_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn convert_time(timestamp_seconds: i64, timezone: String) -> CmdResult<nexora_core::timeutil::ConvertedTime> {
    nexora_core::timeutil::convert_time(timestamp_seconds, &timezone).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_events(state: State<AppState>) -> CmdResult<Vec<CalendarEvent>> {
    state.store.lock().map_err(|e| e.to_string())?.list_events().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_event(state: State<AppState>, input: CalendarEventInput) -> CmdResult<CalendarEvent> {
    state.store.lock().map_err(|e| e.to_string())?.save_event(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_event(state: State<AppState>, event_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_event(&event_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_notes(state: State<AppState>, query: Option<String>, include_archived: bool) -> CmdResult<Vec<Note>> {
    state.store.lock().map_err(|e| e.to_string())?.list_notes(query.as_deref(), include_archived).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_note(state: State<AppState>, input: NoteInput) -> CmdResult<Note> {
    state.store.lock().map_err(|e| e.to_string())?.save_note(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_note(state: State<AppState>, note_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_note(&note_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_tasks(state: State<AppState>) -> CmdResult<Vec<TaskItem>> {
    state.store.lock().map_err(|e| e.to_string())?.list_tasks().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_task(state: State<AppState>, input: TaskInput) -> CmdResult<TaskItem> {
    state.store.lock().map_err(|e| e.to_string())?.save_task(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_task(state: State<AppState>, task_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_task(&task_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_alarms(state: State<AppState>) -> CmdResult<Vec<AlarmItem>> {
    state.store.lock().map_err(|e| e.to_string())?.list_alarms().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_alarm(state: State<AppState>, input: AlarmInput) -> CmdResult<AlarmItem> {
    state.store.lock().map_err(|e| e.to_string())?.save_alarm(input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_alarm(state: State<AppState>, alarm_id: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.delete_alarm(&alarm_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_alarm_fired(state: State<AppState>, alarm_id: String, date: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.mark_alarm_fired(&alarm_id, &date).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_alarm_pin(state: State<AppState>, pin: String) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.set_alarm_pin(&pin).map_err(|e| e.to_string())
}

#[tauri::command]
fn alarm_pin_set(state: State<AppState>) -> CmdResult<bool> {
    state.store.lock().map_err(|e| e.to_string())?.alarm_pin_set().map_err(|e| e.to_string())
}

#[tauri::command]
fn verify_alarm_pin(state: State<AppState>, pin: String) -> CmdResult<bool> {
    state.store.lock().map_err(|e| e.to_string())?.verify_alarm_pin(&pin).map_err(|e| e.to_string())
}

fn parse_alarm_status(raw: String) -> CmdResult<serde_json::Value> {
    Ok(serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({ "available": false, "exact_allowed": false, "notification_allowed": false, "full_screen_allowed": false, "scheduled_count": 0, "next_trigger_at": null, "message": raw.chars().take(500).collect::<String>() })))
}

fn sync_native_alarms_from_store(store: &Store) -> CmdResult<serde_json::Value> {
    let alarms = store.list_alarms().map_err(|e| e.to_string())?;
    let payload = serde_json::to_string(&alarms).map_err(|e| e.to_string())?;
    parse_alarm_status(android_alarm::sync(&payload)?)
}

#[tauri::command]
fn sync_native_alarms(state: State<AppState>) -> CmdResult<serde_json::Value> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    sync_native_alarms_from_store(&store)
}

#[tauri::command]
fn alarm_native_status() -> CmdResult<serde_json::Value> {
    parse_alarm_status(android_alarm::status()?)
}

#[tauri::command]
fn ringing_alarm() -> CmdResult<Option<AlarmItem>> {
    let raw = android_alarm::ringing_alarm()?;
    let value: serde_json::Value = serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}));
    if value.get("id").and_then(|id| id.as_str()).unwrap_or_default().is_empty() {
        return Ok(None);
    }
    serde_json::from_value(value).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_native_alarm(state: State<AppState>) -> CmdResult<serde_json::Value> {
    parse_alarm_status(android_alarm::stop_ringing()?)?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    sync_native_alarms_from_store(&store)
}

#[tauri::command]
fn request_alarm_permissions(state: State<AppState>) -> CmdResult<serde_json::Value> {
    parse_alarm_status(android_alarm::request_permissions()?)?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    sync_native_alarms_from_store(&store)
}

#[tauri::command]
fn list_ai_providers(state: tauri::State<'_, AppState>) -> CmdResult<Vec<nexora_core::models::AiProvider>> { let store = state.store.lock().map_err(|err| err.to_string())?; store.list_ai_providers().map_err(|err| err.to_string()) }
#[tauri::command]
fn save_ai_provider(state: tauri::State<'_, AppState>, input: AiProviderInput) -> CmdResult<nexora_core::models::AiProvider> { let mut store = state.store.lock().map_err(|err| err.to_string())?; store.save_ai_provider(input).map_err(|err| err.to_string()) }
#[tauri::command]
fn delete_ai_provider(state: tauri::State<'_, AppState>, id: String) -> CmdResult<()> { let mut store = state.store.lock().map_err(|err| err.to_string())?; store.delete_ai_provider(&id).map_err(|err| err.to_string()) }
#[tauri::command]
async fn ai_chat(state: tauri::State<'_, AppState>, provider_id: String, messages: Vec<AiMessage>, system_prompt: String) -> CmdResult<nexora_core::models::AiChatOutput> {
    let (provider, api_key) = { let store = state.store.lock().map_err(|err| err.to_string())?; store.ai_provider_with_key(&provider_id).map_err(|err| err.to_string())? };
    nexora_core::ai::chat(&provider, &api_key, &messages, &system_prompt).await.map_err(|err| err.to_string())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[derive(serde::Serialize)]
struct AlarmSoundInfo { id: String, name: String, bytes: u64, mime: String }

fn alarm_sound_dir(app: &tauri::AppHandle) -> CmdResult<std::path::PathBuf> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?.join("alarm_sounds");
    std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    Ok(dir)
}

fn alarm_sound_mime(ext: &str) -> Option<&'static str> {
    match ext.to_lowercase().as_str() {
        "mp3" => Some("audio/mpeg"), "wav" => Some("audio/wav"), "ogg" => Some("audio/ogg"), "m4a" => Some("audio/mp4"), "aac" => Some("audio/aac"), "flac" => Some("audio/flac"), _ => None,
    }
}

fn alarm_sound_info(path: &std::path::Path) -> Option<AlarmSoundInfo> {
    let file_name = path.file_name()?.to_str()?;
    let (id, rest) = file_name.split_once("__")?;
    let ext = path.extension()?.to_str()?;
    let mime = alarm_sound_mime(ext)?;
    let name = rest.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(rest).replace('_', " ");
    Some(AlarmSoundInfo { id: id.to_string(), name, bytes: std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0), mime: mime.to_string() })
}

#[tauri::command]
fn save_alarm_sound(app: tauri::AppHandle, name: String, data_base64: String) -> CmdResult<AlarmSoundInfo> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let ext = name.rsplit('.').next().unwrap_or_default().to_lowercase();
    if alarm_sound_mime(&ext).is_none() { return Err("format suara harus mp3, wav, ogg, m4a, aac, atau flac".to_string()); }
    let bytes = STANDARD.decode(data_base64).map_err(|err| err.to_string())?;
    if bytes.is_empty() || bytes.len() > 10 * 1024 * 1024 { return Err("ukuran suara alarm harus 1 byte sampai 10 MB".to_string()); }
    let id = format!("sound-{}", chrono::Utc::now().timestamp_millis());
    let safe_name: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' }).collect();
    let path = alarm_sound_dir(&app)?.join(format!("{id}__{safe_name}"));
    std::fs::write(&path, bytes).map_err(|err| err.to_string())?;
    alarm_sound_info(&path).ok_or_else(|| "suara alarm tersimpan tetapi metadata tidak terbaca".to_string())
}

#[tauri::command]
fn list_alarm_sounds(app: tauri::AppHandle) -> CmdResult<Vec<AlarmSoundInfo>> {
    let mut sounds = Vec::new();
    for entry in std::fs::read_dir(alarm_sound_dir(&app)?).map_err(|err| err.to_string())? {
        let entry = entry.map_err(|err| err.to_string())?;
        if let Some(info) = alarm_sound_info(&entry.path()) { sounds.push(info); }
    }
    sounds.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(sounds)
}

#[tauri::command]
fn get_alarm_sound_data(app: tauri::AppHandle, id: String) -> CmdResult<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return Err("id suara tidak valid".to_string()); }
    for entry in std::fs::read_dir(alarm_sound_dir(&app)?).map_err(|err| err.to_string())? {
        let path = entry.map_err(|err| err.to_string())?.path();
        if let Some(info) = alarm_sound_info(&path) {
            if info.id == id {
                let bytes = std::fs::read(&path).map_err(|err| err.to_string())?;
                return Ok(format!("data:{};base64,{}", info.mime, STANDARD.encode(bytes)));
            }
        }
    }
    Err("suara alarm kustom tidak ditemukan".to_string())
}

#[tauri::command]
fn last_panic_log(app: tauri::AppHandle) -> CmdResult<Option<String>> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let path = data_dir.join("last_panic.log");
    match std::fs::read_to_string(path) {
        Ok(text) if !text.trim().is_empty() => Ok(Some(text.chars().take(20000).collect())),
        _ => Ok(None),
    }
}

fn android_log_candidates(app: &tauri::AppHandle, filename: &str) -> CmdResult<Vec<std::path::PathBuf>> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    Ok(vec![data_dir.join(filename), data_dir.join("files").join(filename)])
}

fn read_android_log(app: &tauri::AppHandle, filename: &str, max_chars: usize) -> CmdResult<Option<String>> {
    for path in android_log_candidates(app, filename)? {
        if let Ok(text) = std::fs::read_to_string(path) {
            if !text.trim().is_empty() {
                return Ok(Some(text.chars().take(max_chars).collect()));
            }
        }
    }
    Ok(None)
}

fn clear_android_log(app: &tauri::AppHandle, filename: &str) -> CmdResult<()> {
    for path in android_log_candidates(app, filename)? {
        match std::fs::remove_file(path) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(err.to_string()),
        }
    }
    Ok(())
}

#[tauri::command]
fn last_android_crash_log(app: tauri::AppHandle) -> CmdResult<Option<String>> {
    read_android_log(&app, "last_android_crash.log", 20000)
}

#[tauri::command]
fn clear_android_crash_log(app: tauri::AppHandle) -> CmdResult<()> {
    clear_android_log(&app, "last_android_crash.log")
}

#[tauri::command]
fn last_android_exit_log(app: tauri::AppHandle) -> CmdResult<Option<String>> {
    read_android_log(&app, "last_android_exit.log", 30000)
}

#[tauri::command]
fn clear_android_exit_log(app: tauri::AppHandle) -> CmdResult<()> {
    clear_android_log(&app, "last_android_exit.log")
}

#[derive(Debug, Deserialize)]
struct OcrBridgeResult {
    ok: bool,
    text: Option<String>,
    error: Option<String>,
    pages_total: Option<usize>,
    pages_processed: Option<usize>,
}

fn parse_ocr_bridge(raw: String) -> CmdResult<OcrBridgeResult> {
    serde_json::from_str(&raw).map_err(|err| format!("respons OCR tidak valid: {err}"))
}

fn extract_document_text_blocking(name: String, data_base64: String, mode: String) -> CmdResult<documents::DocumentExtractResult> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(&data_base64).map_err(|err| err.to_string())?;
    if bytes.is_empty() || bytes.len() > 25 * 1024 * 1024 {
        return Err("ukuran file harus 1 byte sampai 25 MB".to_string());
    }
    let mut result = documents::extract_document(&name, &bytes, &mode).map_err(|err| err.to_string())?;
    if mode != "text" && result.needs_ocr {
        match result.ocr_kind.as_deref() {
            Some("image") => {
                let ocr = parse_ocr_bridge(android_ocr::recognize_image(&data_base64)?)?;
                if ocr.ok {
                    let text = ocr.text.unwrap_or_default().trim().to_string();
                    if text.is_empty() {
                        return Err("OCR selesai tetapi tidak menemukan teks pada gambar".to_string());
                    }
                    result.text = text;
                    result.method = "OCR gambar ML Kit".to_string();
                    result.sections = 1;
                    result.needs_ocr = false;
                } else {
                    return Err(format!("OCR gagal: {}", ocr.error.unwrap_or_else(|| "kesalahan tidak dikenal".to_string())));
                }
            }
            Some("pdf") => {
                let ocr = parse_ocr_bridge(android_ocr::recognize_pdf(&data_base64, 20)?)?;
                if ocr.ok {
                    let text = ocr.text.unwrap_or_default().trim().to_string();
                    if !text.is_empty() && (mode == "ocr" || text.chars().count() > result.text.chars().count()) {
                        result.text = text;
                        result.method = "OCR PDF ML Kit".to_string();
                    }
                    if let Some(processed) = ocr.pages_processed { result.sections = processed; }
                    if let (Some(total), Some(processed)) = (ocr.pages_total, ocr.pages_processed) {
                        if total > processed {
                            result.warnings.push(format!("OCR PDF dibatasi {processed} dari {total} halaman agar proses tetap ringan."));
                        }
                    }
                    result.needs_ocr = false;
                } else if result.text.trim().is_empty() {
                    return Err(format!("OCR PDF gagal: {}", ocr.error.unwrap_or_else(|| "kesalahan tidak dikenal".to_string())));
                } else {
                    result.warnings.push(format!("OCR PDF gagal: {}", ocr.error.unwrap_or_else(|| "kesalahan tidak dikenal".to_string())));
                    result.needs_ocr = false;
                }
            }
            Some("embedded_images") => {
                let images = documents::embedded_images(&name, &bytes, 5);
                let mut parts = Vec::new();
                let mut failures = Vec::new();
                for image in images {
                    let encoded = STANDARD.encode(&image.bytes);
                    match android_ocr::recognize_image(&encoded).and_then(parse_ocr_bridge) {
                        Ok(ocr) if ocr.ok => {
                            let text = ocr.text.unwrap_or_default().trim().to_string();
                            if !text.is_empty() { parts.push(format!("--- OCR gambar {} ---\n{}", image.name, text)); }
                        }
                        Ok(ocr) => failures.push(format!("{}: {}", image.name, ocr.error.unwrap_or_else(|| "OCR gagal".to_string()))),
                        Err(err) => failures.push(format!("{}: {}", image.name, err)),
                    }
                }
                if !parts.is_empty() {
                    if !result.text.trim().is_empty() { result.text.push_str("\n\n"); }
                    result.text.push_str(&parts.join("\n\n"));
                    result.method = format!("{} + OCR gambar tertanam", result.method);
                    result.sections += parts.len();
                }
                if !failures.is_empty() {
                    result.warnings.push(format!("Sebagian gambar tertanam gagal OCR: {}", failures.join("; ")));
                }
                result.needs_ocr = false;
                if result.text.trim().is_empty() {
                    return Err("OCR gambar tertanam tidak menemukan teks".to_string());
                }
            }
            _ => {}
        }
    }
    documents::refresh_counts(&mut result);
    Ok(result)
}

#[tauri::command]
async fn extract_document_text(name: String, data_base64: String, mode: String) -> CmdResult<documents::DocumentExtractResult> {
    tokio::task::spawn_blocking(move || extract_document_text_blocking(name, data_base64, mode))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
fn location_integrity() -> CmdResult<serde_json::Value> {
    let raw = android_location::check()?;
    Ok(serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({ "permission_granted": false, "status": "error", "message": raw.chars().take(500).collect::<String>(), "mock_apps": [] })))
}

#[tauri::command]
fn clear_panic_log(app: tauri::AppHandle) -> CmdResult<()> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let path = data_dir.join("last_panic.log");
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn list_notifications(state: State<AppState>) -> CmdResult<Vec<NotificationItem>> {
    state.store.lock().map_err(|e| e.to_string())?.list_notifications().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_notification(state: State<AppState>, category: String, title: String, body: String, source: String, external_id: Option<String>) -> CmdResult<Option<NotificationItem>> {
    state.store.lock().map_err(|e| e.to_string())?.create_notification(&category, &title, &body, &source, external_id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_notification_read(state: State<AppState>, notification_id: String, read: bool) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.mark_notification_read(&notification_id, read).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_notifications(state: State<AppState>, only_read: bool) -> CmdResult<()> {
    state.store.lock().map_err(|e| e.to_string())?.clear_notifications(only_read).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
            std::fs::create_dir_all(&data_dir).map_err(|err| err.to_string())?;
            let panic_path = data_dir.join("last_panic.log");
            std::panic::set_hook(Box::new(move |info| {
                let payload = if let Some(text) = info.payload().downcast_ref::<&str>() { text.to_string() } else if let Some(text) = info.payload().downcast_ref::<String>() { text.clone() } else { "unknown panic payload".to_string() };
                let location = info.location().map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column())).unwrap_or_else(|| "unknown location".to_string());
                let entry = format!("---\nat={}\nlocation={}\npayload={}\n", chrono::Utc::now().to_rfc3339(), location, payload);
                let existing = std::fs::read_to_string(&panic_path).unwrap_or_default();
                let mut combined = format!("{existing}{entry}");
                if combined.len() > 20000 { combined = combined.chars().skip(combined.chars().count().saturating_sub(20000)).collect(); }
                let _ = std::fs::write(&panic_path, combined);
            }));
            let store = Store::open(data_dir.join("nexora.sqlite3")).map_err(|err| err.to_string())?;
            let _ = sync_native_alarms_from_store(&store);
            app.manage(AppState { store: Mutex::new(store), ssh_sessions: AsyncMutex::new(HashMap::new()) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info, storage_info, list_settings, set_setting, dashboard_layout, save_dashboard_layout,
            list_vps_servers, save_vps_server, delete_vps_server, vps_connection_history, vault_status, vault_setup, vault_unlock, vault_lock, biometric_status, biometric_enable, biometric_unlock, biometric_disable, save_vps_secret, delete_vps_secret,
            vps_test_connection, vps_metrics, vps_tool, list_ssh_snippets, save_ssh_snippet, delete_ssh_snippet, vps_cron_get, vps_cron_set, sftp_list, sftp_download, sftp_upload, ssh_open_session, ssh_send_input, ssh_poll_output, ssh_close_session, classify_command,
            local_device_info, local_roots_command, local_list_directory, local_create_directory, local_rename_entry, local_delete_entry, local_read_text, local_run_command,
            list_watchlist, add_watchlist, update_watchlist, delete_watchlist, list_alerts, save_alert, delete_alert, financial_news, crypto_overview, crypto_ticker, crypto_klines, crypto_indicators, crypto_trade_plan, crypto_position_size, crypto_ladder, list_trade_journal, save_trade_journal, delete_trade_journal, cve_refresh, export_encrypted_backup, list_encrypted_backups, import_encrypted_backup, network_diagnose, port_scan, wifi_analyze, tcp_ping, lan_discovery, speed_test, github_search_repositories, build_pdf_diagram,
            earthquake_refresh, list_earthquakes, earthquake_distance, weather_fetch,
            list_world_clocks, save_world_clock, delete_world_clock, convert_time,
            list_events, save_event, delete_event, list_notes, save_note, delete_note, list_tasks, save_task, delete_task, list_alarms, save_alarm, delete_alarm, mark_alarm_fired, set_alarm_pin, alarm_pin_set, verify_alarm_pin, sync_native_alarms, alarm_native_status, ringing_alarm, stop_native_alarm, request_alarm_permissions, exit_app, last_panic_log, clear_panic_log, last_android_crash_log, clear_android_crash_log, last_android_exit_log, clear_android_exit_log, location_integrity, extract_document_text, save_alarm_sound, list_alarm_sounds, get_alarm_sound_data, list_ai_providers, save_ai_provider, delete_ai_provider, ai_chat,
            list_notifications, create_notification, mark_notification_read, clear_notifications
        ])
        .run(tauri::generate_context!())
        .expect("error while running NEXORA");
}
