use crate::models::VpsServer;
use crate::{NexoraError, Result};
use russh::client::{self, Handler};
use russh::{ChannelMsg, Disconnect};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct SshAuth {
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub key_passphrase: Option<String>,
    pub none: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExecOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_status: Option<u32>,
    pub host_fingerprint: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SftpEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SftpList {
    pub path: String,
    pub entries: Vec<SftpEntry>,
    pub host_fingerprint: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SshTestResult {
    pub connected: bool,
    pub host_fingerprint: String,
    pub message: String,
}

struct ClientHandler {
    expected_fingerprint: Option<String>,
    seen_fingerprint: Arc<Mutex<Option<String>>>,
    host_key_error: Arc<Mutex<Option<String>>>,
}

impl Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(&mut self, server_public_key: &russh::keys::PublicKey) -> std::result::Result<bool, Self::Error> {
        let fingerprint = server_public_key.fingerprint(russh::keys::HashAlg::Sha256).to_string();
        if let Ok(mut seen) = self.seen_fingerprint.lock() {
            *seen = Some(fingerprint.clone());
        }
        match &self.expected_fingerprint {
            Some(expected) if expected == &fingerprint => Ok(true),
            Some(expected) => {
                if let Ok(mut error) = self.host_key_error.lock() {
                    *error = Some(format!("changed:{expected}:{fingerprint}"));
                }
                Ok(false)
            }
            None => {
                if let Ok(mut error) = self.host_key_error.lock() {
                    *error = Some(format!("unknown:{fingerprint}"));
                }
                Ok(false)
            }
        }
    }
}

async fn connect(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>) -> Result<(client::Handle<ClientHandler>, String)> {
    let seen = Arc::new(Mutex::new(None));
    let host_key_error = Arc::new(Mutex::new(None));
    let handler = ClientHandler { expected_fingerprint, seen_fingerprint: seen.clone(), host_key_error: host_key_error.clone() };
    let config = Arc::new(client::Config { inactivity_timeout: Some(Duration::from_secs(60)), ..Default::default() });
    let connect_future = client::connect(config, (server.host.as_str(), server.port), handler);
    let mut session = tokio::time::timeout(Duration::from_secs(15), connect_future).await
        .map_err(|_| NexoraError::Ssh("SSH connection timed out".to_string()))?
        .map_err(|err| host_key_or_ssh_error(err, &host_key_error))?;
    let fingerprint = seen.lock().ok().and_then(|value| value.clone()).unwrap_or_default();
    let authenticated = if auth.none || server.auth_method == "none" {
        session.authenticate_none(&server.username).await.map_err(|err| NexoraError::Ssh(err.to_string()))?
    } else if let Some(private_key) = &auth.private_key {
        let key_pair = russh::keys::decode_secret_key(private_key, auth.key_passphrase.as_deref()).map_err(|err| NexoraError::Ssh(format!("invalid SSH private key: {err}")))?;
        session.authenticate_publickey(&server.username, russh::keys::PrivateKeyWithHashAlg::new(Arc::new(key_pair), Some(russh::keys::HashAlg::Sha256))).await.map_err(|err| NexoraError::Ssh(err.to_string()))?
    } else if let Some(password) = &auth.password {
        session.authenticate_password(&server.username, password).await.map_err(|err| NexoraError::Ssh(err.to_string()))?
    } else {
        return Err(NexoraError::Validation("SSH password, private key, or none auth is required".to_string()));
    };
    if !authenticated.success() {
        return Err(NexoraError::Ssh("SSH authentication failed".to_string()));
    }
    Ok((session, fingerprint))
}

fn host_key_or_ssh_error(err: russh::Error, host_key_error: &Arc<Mutex<Option<String>>>) -> NexoraError {
    if let Ok(guard) = host_key_error.lock() {
        if let Some(message) = guard.as_ref() {
            if let Some(fingerprint) = message.strip_prefix("unknown:") {
                return NexoraError::HostKeyUnknown { fingerprint: fingerprint.to_string() };
            }
            if let Some(rest) = message.strip_prefix("changed:") {
                let mut parts = rest.splitn(2, ':');
                let expected = parts.next().unwrap_or_default().to_string();
                let actual = parts.next().unwrap_or_default().to_string();
                return NexoraError::HostKeyChanged { expected, actual };
            }
        }
    }
    NexoraError::Ssh(err.to_string())
}

pub async fn test_connection(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>) -> Result<SshTestResult> {
    let (session, fingerprint) = connect(server, auth, expected_fingerprint).await?;
    let _ = session.disconnect(Disconnect::ByApplication, "NEXORA test complete", "en").await;
    Ok(SshTestResult { connected: true, host_fingerprint: fingerprint, message: "SSH authentication succeeded".to_string() })
}

pub async fn exec(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>, command: &str) -> Result<ExecOutput> {
    let (session, fingerprint) = connect(server, auth, expected_fingerprint).await?;
    let mut channel = session.channel_open_session().await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
    channel.exec(true, command).await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let mut exit_status = None;
    loop {
        let Some(message) = channel.wait().await else { break };
        match message {
            ChannelMsg::Data { data } => stdout.extend_from_slice(&data),
            ChannelMsg::ExtendedData { data, .. } => stderr.extend_from_slice(&data),
            ChannelMsg::ExitStatus { exit_status: status } => exit_status = Some(status),
            ChannelMsg::Eof | ChannelMsg::Close => break,
            _ => {}
        }
    }
    let _ = session.disconnect(Disconnect::ByApplication, "NEXORA command complete", "en").await;
    Ok(ExecOutput {
        stdout: String::from_utf8_lossy(&stdout).to_string(),
        stderr: String::from_utf8_lossy(&stderr).to_string(),
        exit_status,
        host_fingerprint: fingerprint,
    })
}

async fn sftp_session(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>) -> Result<(client::Handle<ClientHandler>, russh_sftp::client::SftpSession, String)> {
    let (session, fingerprint) = connect(server, auth, expected_fingerprint).await?;
    let channel = session.channel_open_session().await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
    channel.request_subsystem(true, "sftp").await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
    let sftp = russh_sftp::client::SftpSession::new(channel.into_stream()).await.map_err(|err| NexoraError::Ssh(format!("SFTP failed: {err}")))?;
    Ok((session, sftp, fingerprint))
}

fn validate_remote_path(path: &str) -> Result<String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(NexoraError::Validation("remote path is required".to_string()));
    }
    Ok(trimmed.to_string())
}

pub async fn sftp_list(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>, path: &str) -> Result<SftpList> {
    let path = validate_remote_path(path)?;
    let (session, sftp, fingerprint) = sftp_session(server, auth, expected_fingerprint).await?;
    let canonical = sftp.canonicalize(path.clone()).await.unwrap_or(path);
    let mut entries = Vec::new();
    for entry in sftp.read_dir(canonical.clone()).await.map_err(|err| NexoraError::Ssh(format!("SFTP list failed: {err}")))? {
        let metadata = entry.metadata();
        entries.push(SftpEntry {
            name: entry.file_name(),
            path: entry.path(),
            is_dir: metadata.file_type().is_dir(),
            size_bytes: metadata.len(),
            modified_at: metadata.modified().ok().map(|time| chrono::DateTime::<chrono::Utc>::from(time).to_rfc3339()),
        });
        if entries.len() >= 500 { break; }
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    let _ = sftp.close().await;
    let _ = session.disconnect(Disconnect::ByApplication, "NEXORA SFTP complete", "en").await;
    Ok(SftpList { path: canonical, entries, host_fingerprint: fingerprint })
}

pub async fn sftp_download(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>, remote_path: &str) -> Result<(Vec<u8>, String)> {
    let remote_path = validate_remote_path(remote_path)?;
    let (session, sftp, fingerprint) = sftp_session(server, auth, expected_fingerprint).await?;
    let metadata = sftp.metadata(remote_path.clone()).await.map_err(|err| NexoraError::Ssh(format!("SFTP metadata failed: {err}")))?;
    if metadata.file_type().is_dir() {
        return Err(NexoraError::Validation("remote path is a directory".to_string()));
    }
    if metadata.len() > 25 * 1024 * 1024 {
        return Err(NexoraError::Validation("SFTP download is limited to 25 MB in NEXORA".to_string()));
    }
    let bytes = sftp.read(remote_path).await.map_err(|err| NexoraError::Ssh(format!("SFTP download failed: {err}")))?;
    let _ = sftp.close().await;
    let _ = session.disconnect(Disconnect::ByApplication, "NEXORA SFTP complete", "en").await;
    Ok((bytes, fingerprint))
}

pub async fn sftp_upload(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>, remote_path: &str, bytes: &[u8]) -> Result<String> {
    let remote_path = validate_remote_path(remote_path)?;
    if bytes.len() > 25 * 1024 * 1024 {
        return Err(NexoraError::Validation("SFTP upload is limited to 25 MB in NEXORA".to_string()));
    }
    let (session, sftp, fingerprint) = sftp_session(server, auth, expected_fingerprint).await?;
    sftp.write(remote_path, bytes).await.map_err(|err| NexoraError::Ssh(format!("SFTP upload failed: {err}")))?;
    let _ = sftp.close().await;
    let _ = session.disconnect(Disconnect::ByApplication, "NEXORA SFTP complete", "en").await;
    Ok(fingerprint)
}

pub async fn cron_get(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>) -> Result<ExecOutput> {
    exec(server, auth, expected_fingerprint, "crontab -l 2>/dev/null || true").await
}

pub async fn cron_set(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>, content: &str) -> Result<ExecOutput> {
    if content.len() > 64 * 1024 {
        return Err(NexoraError::Validation("crontab content is too large".to_string()));
    }
    use base64::{engine::general_purpose::STANDARD, Engine};
    let encoded = STANDARD.encode(content.as_bytes());
    let command = format!("tmp=$(mktemp); printf %s '{encoded}' | base64 -d > \"$tmp\"; crontab -l > \"$HOME/.nexora-crontab-backup-$(date +%Y%m%d%H%M%S)\" 2>/dev/null || true; crontab \"$tmp\"; status=$?; rm -f \"$tmp\"; if [ $status -eq 0 ]; then echo 'Crontab tersimpan. Backup lama dibuat di home bila crontab sebelumnya ada.'; else echo 'Gagal menyimpan crontab' >&2; fi; exit $status");
    exec(server, auth, expected_fingerprint, &command).await
}

pub struct SshSession {
    session: client::Handle<ClientHandler>,
    channel: russh::Channel<client::Msg>,
    pub host_fingerprint: String,
}

impl SshSession {
    pub async fn open(server: &VpsServer, auth: &SshAuth, expected_fingerprint: Option<String>) -> Result<Self> {
        let (session, fingerprint) = connect(server, auth, expected_fingerprint).await?;
        let channel = session.channel_open_session().await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
        channel.request_pty(true, "xterm-256color", 120, 40, 0, 0, &[]).await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
        channel.request_shell(true).await.map_err(|err| NexoraError::Ssh(err.to_string()))?;
        Ok(Self { session, channel, host_fingerprint: fingerprint })
    }

    pub async fn send_input(&mut self, input: &str) -> Result<()> {
        self.channel.data(input.as_bytes()).await.map_err(|err| NexoraError::Ssh(err.to_string()))
    }

    pub async fn poll_output(&mut self) -> Result<String> {
        let mut output = Vec::new();
        loop {
            match tokio::time::timeout(Duration::from_millis(120), self.channel.wait()).await {
                Ok(Some(ChannelMsg::Data { data })) => output.extend_from_slice(&data),
                Ok(Some(ChannelMsg::ExtendedData { data, .. })) => output.extend_from_slice(&data),
                Ok(Some(ChannelMsg::Eof | ChannelMsg::Close)) => break,
                Ok(Some(_)) => {}
                Ok(None) => break,
                Err(_) => break,
            }
        }
        Ok(String::from_utf8_lossy(&output).to_string())
    }

    pub async fn close(self) {
        let _ = self.channel.eof().await;
        let _ = self.session.disconnect(Disconnect::ByApplication, "NEXORA session closed", "en").await;
    }
}
