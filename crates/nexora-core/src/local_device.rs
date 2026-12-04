use std::ffi::CString;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::error::{NexoraError, Result};

#[derive(Debug, Clone, Serialize)]
pub struct LocalStorageVolume {
    pub label: String,
    pub path: String,
    pub total_bytes: Option<u64>,
    pub available_bytes: Option<u64>,
    pub used_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalDeviceInfo {
    pub os_name: String,
    pub os_version: Option<String>,
    pub sdk_version: Option<String>,
    pub manufacturer: Option<String>,
    pub brand: Option<String>,
    pub model: Option<String>,
    pub build_id: Option<String>,
    pub kernel: Option<String>,
    pub arch: String,
    pub cpu_model: Option<String>,
    pub cpu_cores: Option<usize>,
    pub ram_total_bytes: Option<u64>,
    pub ram_available_bytes: Option<u64>,
    pub uptime_seconds: Option<f64>,
    pub battery_percent: Option<u8>,
    pub battery_status: Option<String>,
    pub storage: Vec<LocalStorageVolume>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalRoot {
    pub label: String,
    pub path: String,
    pub writable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: Option<u64>,
    pub modified_at: Option<String>,
    pub extension: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalDirectory {
    pub root_path: String,
    pub path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<LocalFileEntry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalCommandOutput {
    pub command: String,
    pub cwd: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_status: Option<i32>,
    pub timed_out: bool,
}

fn read_trimmed(path: &str) -> Option<String> {
    fs::read_to_string(path).ok().map(|value| value.trim().to_string()).filter(|value| !value.is_empty())
}

fn parse_properties(raw: &str) -> std::collections::HashMap<String, String> {
    raw.lines().filter_map(|line| {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') { return None; }
        let (key, value) = line.split_once('=')?;
        Some((key.trim().to_string(), value.trim().trim_matches('"').to_string()))
    }).collect()
}

fn parse_meminfo(raw: &str) -> (Option<u64>, Option<u64>) {
    let mut total = None;
    let mut available = None;
    for line in raw.lines() {
        let mut parts = line.split_whitespace();
        let key = parts.next().unwrap_or_default();
        let value = parts.next().and_then(|v| v.parse::<u64>().ok()).map(|kb| kb * 1024);
        match key {
            "MemTotal:" => total = value,
            "MemAvailable:" => available = value,
            _ => {}
        }
    }
    (total, available)
}

fn parse_cpuinfo(raw: &str) -> (Option<String>, Option<usize>) {
    let mut model = None;
    let mut processors = 0usize;
    for line in raw.lines() {
        if line.starts_with("processor") { processors += 1; }
        if model.is_none() {
            if let Some((key, value)) = line.split_once(':') {
                let key = key.trim().to_lowercase();
                if key == "hardware" || key == "model name" || key == "processor" {
                    let value = value.trim();
                    if !value.is_empty() && value.parse::<usize>().is_err() { model = Some(value.to_string()); }
                }
            }
        }
    }
    (model, if processors > 0 { Some(processors) } else { None })
}

fn statvfs_storage(label: &str, path: &Path) -> LocalStorageVolume {
    let mut total = None;
    let mut available = None;
    if let Ok(cpath) = CString::new(path.to_string_lossy().as_bytes()) {
        unsafe {
            let mut stat: libc::statvfs = std::mem::zeroed();
            if libc::statvfs(cpath.as_ptr(), &mut stat) == 0 {
                let block = stat.f_frsize as u64;
                total = Some(stat.f_blocks as u64 * block);
                available = Some(stat.f_bavail as u64 * block);
            }
        }
    }
    let used_percent = match (total, available) {
        (Some(total), Some(available)) if total > 0 => Some(((total.saturating_sub(available)) as f64 / total as f64 * 100.0).clamp(0.0, 100.0)),
        _ => None,
    };
    LocalStorageVolume { label: label.to_string(), path: path.to_string_lossy().to_string(), total_bytes: total, available_bytes: available, used_percent }
}

pub fn local_device_info(storage_paths: &[(String, PathBuf)]) -> LocalDeviceInfo {
    let build_props = read_trimmed("/system/build.prop").map(|raw| parse_properties(&raw)).unwrap_or_default();
    let os_release = read_trimmed("/etc/os-release").map(|raw| parse_properties(&raw)).unwrap_or_default();
    let meminfo = read_trimmed("/proc/meminfo").unwrap_or_default();
    let (ram_total_bytes, ram_available_bytes) = parse_meminfo(&meminfo);
    let cpuinfo = read_trimmed("/proc/cpuinfo").unwrap_or_default();
    let (cpu_model, cpu_cores) = parse_cpuinfo(&cpuinfo);
    let uptime_seconds = read_trimmed("/proc/uptime").and_then(|raw| raw.split_whitespace().next().and_then(|v| v.parse::<f64>().ok()));
    let os_name = build_props.get("ro.product.brand").cloned()
        .map(|brand| format!("Android ({brand})"))
        .or_else(|| os_release.get("PRETTY_NAME").cloned())
        .unwrap_or_else(|| std::env::consts::OS.to_string());
    LocalDeviceInfo {
        os_name,
        os_version: build_props.get("ro.build.version.release").cloned().or_else(|| os_release.get("VERSION_ID").cloned()),
        sdk_version: build_props.get("ro.build.version.sdk").cloned(),
        manufacturer: build_props.get("ro.product.manufacturer").cloned(),
        brand: build_props.get("ro.product.brand").cloned(),
        model: build_props.get("ro.product.model").cloned().or_else(|| build_props.get("ro.product.device").cloned()),
        build_id: build_props.get("ro.build.id").cloned().or_else(|| build_props.get("ro.build.display.id").cloned()),
        kernel: read_trimmed("/proc/version"),
        arch: std::env::consts::ARCH.to_string(),
        cpu_model,
        cpu_cores: cpu_cores.or_else(|| std::thread::available_parallelism().ok().map(|v| v.get())),
        ram_total_bytes,
        ram_available_bytes,
        uptime_seconds,
        battery_percent: read_trimmed("/sys/class/power_supply/battery/capacity").and_then(|v| v.parse::<u8>().ok()),
        battery_status: read_trimmed("/sys/class/power_supply/battery/status"),
        storage: storage_paths.iter().map(|(label, path)| statvfs_storage(label, path)).collect(),
    }
}

fn canonical_root(root: &Path) -> Result<PathBuf> {
    root.canonicalize().map_err(|e| NexoraError::Validation(format!("Root tidak dapat diakses: {e}")))
}

fn ensure_inside(root: &Path, path: &Path) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let canonical = path.canonicalize().map_err(|e| NexoraError::Validation(format!("Path tidak dapat diakses: {e}")))?;
    if !canonical.starts_with(&root) {
        return Err(NexoraError::Validation("Path berada di luar root yang diizinkan".to_string()));
    }
    Ok(canonical)
}

fn ensure_parent_inside(root: &Path, path: &Path) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let parent = path.parent().ok_or_else(|| NexoraError::Validation("Path tidak memiliki parent".to_string()))?;
    let parent = parent.canonicalize().map_err(|e| NexoraError::Validation(format!("Parent tidak dapat diakses: {e}")))?;
    if !parent.starts_with(&root) {
        return Err(NexoraError::Validation("Path berada di luar root yang diizinkan".to_string()));
    }
    let name = path.file_name().ok_or_else(|| NexoraError::Validation("Nama path kosong".to_string()))?;
    Ok(parent.join(name))
}

fn validate_name(name: &str) -> Result<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err(NexoraError::Validation("Nama file/folder tidak valid".to_string()));
    }
    if Path::new(trimmed).components().count() != 1 {
        return Err(NexoraError::Validation("Nama file/folder tidak valid".to_string()));
    }
    Ok(trimmed.to_string())
}

fn modified_label(time: SystemTime) -> Option<String> {
    let datetime: DateTime<Utc> = time.into();
    Some(datetime.to_rfc3339())
}

pub fn list_directory(root: &Path, path: &Path) -> Result<LocalDirectory> {
    let root = canonical_root(root)?;
    let path = ensure_inside(&root, path)?;
    if !path.is_dir() {
        return Err(NexoraError::Validation("Path bukan folder".to_string()));
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| NexoraError::Validation(format!("Folder tidak dapat dibaca: {e}")))? {
        let entry = entry.map_err(|e| NexoraError::Validation(e.to_string()))?;
        let entry_path = entry.path();
        let metadata = entry.metadata().ok();
        let is_dir = metadata.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        entries.push(LocalFileEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            path: entry_path.to_string_lossy().to_string(),
            is_dir,
            size_bytes: metadata.as_ref().filter(|m| m.is_file()).map(|m| m.len()),
            modified_at: metadata.as_ref().and_then(|m| m.modified().ok()).and_then(modified_label),
            extension: entry_path.extension().map(|v| v.to_string_lossy().to_string()),
        });
        if entries.len() >= 500 { break; }
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    let parent_path = if path == root { None } else { path.parent().map(|p| p.to_string_lossy().to_string()) };
    Ok(LocalDirectory { root_path: root.to_string_lossy().to_string(), path: path.to_string_lossy().to_string(), parent_path, entries })
}

pub fn write_bytes(root: &Path, path: &Path, bytes: &[u8]) -> Result<LocalFileEntry> {
    let target = ensure_parent_inside(root, path)?;
    fs::write(&target, bytes).map_err(|e| NexoraError::Validation(format!("Gagal menulis file lokal: {e}")))?;
    let metadata = fs::metadata(&target).map_err(|e| NexoraError::Validation(e.to_string()))?;
    Ok(LocalFileEntry {
        name: target.file_name().map(|v| v.to_string_lossy().to_string()).unwrap_or_default(),
        path: target.to_string_lossy().to_string(),
        is_dir: false,
        size_bytes: Some(metadata.len()),
        modified_at: metadata.modified().ok().and_then(modified_label),
        extension: target.extension().map(|v| v.to_string_lossy().to_string()),
    })
}

pub fn read_bytes(root: &Path, path: &Path, max_bytes: u64) -> Result<Vec<u8>> {
    let source = ensure_inside(root, path)?;
    let metadata = fs::metadata(&source).map_err(|e| NexoraError::Validation(e.to_string()))?;
    if !metadata.is_file() {
        return Err(NexoraError::Validation("Path lokal bukan file".to_string()));
    }
    if metadata.len() > max_bytes {
        return Err(NexoraError::Validation(format!("File lokal melebihi batas {max_bytes} byte")));
    }
    fs::read(&source).map_err(|e| NexoraError::Validation(format!("Gagal membaca file lokal: {e}")))
}

pub fn create_directory(root: &Path, path: &Path, name: &str) -> Result<LocalDirectory> {
    let dir = ensure_inside(root, path)?;
    let name = validate_name(name)?;
    let target = dir.join(name);
    if target.exists() { return Err(NexoraError::Validation("Folder/file sudah ada".to_string())); }
    fs::create_dir(&target).map_err(|e| NexoraError::Validation(format!("Gagal membuat folder: {e}")))?;
    list_directory(root, &dir)
}

pub fn rename_entry(root: &Path, path: &Path, new_name: &str) -> Result<LocalDirectory> {
    let root = canonical_root(root)?;
    let source = ensure_inside(&root, path)?;
    if source == root { return Err(NexoraError::Validation("Root tidak dapat diganti namanya".to_string())); }
    let new_name = validate_name(new_name)?;
    let target = source.parent().unwrap_or(&root).join(new_name);
    if target.exists() { return Err(NexoraError::Validation("Nama tujuan sudah ada".to_string())); }
    fs::rename(&source, &target).map_err(|e| NexoraError::Validation(format!("Gagal rename: {e}")))?;
    list_directory(&root, source.parent().unwrap_or(&root))
}

pub fn delete_entry(root: &Path, path: &Path) -> Result<LocalDirectory> {
    let root = canonical_root(root)?;
    let target = ensure_inside(&root, path)?;
    if target == root { return Err(NexoraError::Validation("Root tidak dapat dihapus".to_string())); }
    let parent = target.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| root.clone());
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| NexoraError::Validation(format!("Gagal menghapus folder: {e}")))?;
    } else {
        fs::remove_file(&target).map_err(|e| NexoraError::Validation(format!("Gagal menghapus file: {e}")))?;
    }
    list_directory(&root, &parent)
}

pub fn read_text_preview(root: &Path, path: &Path, max_bytes: usize) -> Result<String> {
    let target = ensure_inside(root, path)?;
    let metadata = fs::metadata(&target).map_err(|e| NexoraError::Validation(e.to_string()))?;
    if !metadata.is_file() { return Err(NexoraError::Validation("Path bukan file".to_string())); }
    if metadata.len() > max_bytes as u64 { return Err(NexoraError::Validation("File terlalu besar untuk preview teks".to_string())); }
    let bytes = fs::read(&target).map_err(|e| NexoraError::Validation(e.to_string()))?;
    if bytes.contains(&0) { return Err(NexoraError::Validation("File tampak biner, preview teks tidak tersedia".to_string())); }
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

fn shell_path() -> String {
    if Path::new("/system/bin/sh").exists() { "/system/bin/sh".to_string() } else { "sh".to_string() }
}

pub fn run_local_command(root: &Path, cwd: &Path, command: &str, timeout: Duration) -> Result<LocalCommandOutput> {
    let command = command.trim();
    if command.is_empty() { return Err(NexoraError::Validation("Perintah kosong".to_string())); }
    let cwd = ensure_inside(root, cwd)?;
    if !cwd.is_dir() { return Err(NexoraError::Validation("Working directory bukan folder".to_string())); }
    let mut child = Command::new(shell_path())
        .arg("-c")
        .arg(command)
        .current_dir(&cwd)
        .env("PATH", "/system/bin:/system/xbin:/usr/bin:/bin")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| NexoraError::Validation(format!("Gagal menjalankan shell lokal: {e}")))?;
    let started = Instant::now();
    let mut timed_out = false;
    loop {
        match child.try_wait().map_err(|e| NexoraError::Validation(e.to_string()))? {
            Some(_) => break,
            None => {
                if started.elapsed() >= timeout {
                    timed_out = true;
                    let _ = child.kill();
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }
    let output = child.wait_with_output().map_err(|e| NexoraError::Validation(e.to_string()))?;
    Ok(LocalCommandOutput {
        command: command.to_string(),
        cwd: cwd.to_string_lossy().to_string(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        exit_status: output.status.code(),
        timed_out,
    })
}

pub fn path_is_inside(root: &Path, path: &Path) -> bool {
    ensure_inside(root, path).is_ok() || ensure_parent_inside(root, path).is_ok()
}

pub fn has_parent_component(path: &Path) -> bool {
    path.components().any(|component| matches!(component, Component::ParentDir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_device_sources() {
        let props = parse_properties("ro.product.model=POCO M6\nro.build.version.release=16\n");
        assert_eq!(props.get("ro.product.model").map(String::as_str), Some("POCO M6"));
        let (total, available) = parse_meminfo("MemTotal: 1000 kB\nMemAvailable: 500 kB\n");
        assert_eq!(total, Some(1024000));
        assert_eq!(available, Some(512000));
        let (model, cores) = parse_cpuinfo("processor: 0\nHardware: Helio G99\nprocessor: 1\n");
        assert_eq!(model.as_deref(), Some("Helio G99"));
        assert_eq!(cores, Some(2));
    }

    #[test]
    fn directory_operations_stay_inside_root() {
        let root = std::env::temp_dir().join(format!("nexora-local-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let listed = create_directory(&root, &root, "docs").unwrap();
        assert_eq!(listed.entries.len(), 1);
        let renamed = rename_entry(&root, &root.join("docs"), "arsip").unwrap();
        assert_eq!(renamed.entries[0].name, "arsip");
        assert!(list_directory(&root, Path::new("/")).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
