use crate::{NexoraError, Result};
use chrono::Utc;
use serde::Serialize;
use std::net::ToSocketAddrs;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
pub struct NetworkDiagnosticResult {
    pub target: String,
    pub dns_addresses: Vec<String>,
    pub tcp_open: Option<bool>,
    pub tcp_latency_ms: Option<u128>,
    pub http_status: Option<u16>,
    pub https_ok: Option<bool>,
    pub message: String,
    pub checked_at: String,
}

fn normalize_host(input: &str) -> Result<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(NexoraError::Validation("host is required".to_string()));
    }
    let without_scheme = trimmed.strip_prefix("https://").or_else(|| trimmed.strip_prefix("http://")).unwrap_or(trimmed);
    let host = without_scheme.split('/').next().unwrap_or_default().split(':').next().unwrap_or_default().trim().trim_matches(['[', ']']);
    if host.is_empty() || host.contains(char::is_whitespace) {
        return Err(NexoraError::Validation("host is invalid".to_string()));
    }
    Ok(host.to_string())
}

pub fn dns_lookup(host: &str) -> Result<Vec<String>> {
    let host = normalize_host(host)?;
    let mut addresses: Vec<String> = format!("{host}:443")
        .to_socket_addrs()
        .map_err(|err| NexoraError::Network(format!("DNS lookup failed for {host}: {err}")))?
        .map(|addr| addr.ip().to_string())
        .collect();
    addresses.sort();
    addresses.dedup();
    if addresses.is_empty() {
        return Err(NexoraError::Network(format!("DNS lookup returned no address for {host}")));
    }
    Ok(addresses)
}

pub async fn diagnose(host: &str, port: u16) -> Result<NetworkDiagnosticResult> {
    let host = normalize_host(host)?;
    let port = if port == 0 { 443 } else { port };
    let dns_addresses = dns_lookup(&host)?;
    let started = Instant::now();
    let tcp = tokio::time::timeout(Duration::from_secs(6), tokio::net::TcpStream::connect((host.as_str(), port))).await;
    let (tcp_open, tcp_latency_ms, tcp_message) = match tcp {
        Ok(Ok(_stream)) => (Some(true), Some(started.elapsed().as_millis()), format!("TCP {port} terbuka")),
        Ok(Err(err)) => (Some(false), None, format!("TCP {port} gagal: {err}")),
        Err(_) => (Some(false), None, format!("TCP {port} timeout")),
    };
    let mut http_status = None;
    let mut https_ok = None;
    if port == 443 {
        let client = reqwest::Client::builder().timeout(Duration::from_secs(8)).user_agent("NEXORA/0.1.4").build()?;
        match client.head(format!("https://{host}/")).send().await {
            Ok(response) => {
                http_status = Some(response.status().as_u16());
                https_ok = Some(true);
            }
            Err(err) => {
                https_ok = Some(false);
                return Ok(NetworkDiagnosticResult {
                    target: format!("{host}:{port}"),
                    dns_addresses,
                    tcp_open,
                    tcp_latency_ms,
                    http_status,
                    https_ok,
                    message: format!("{tcp_message}; HTTPS gagal: {err}"),
                    checked_at: Utc::now().to_rfc3339(),
                });
            }
        }
    }
    Ok(NetworkDiagnosticResult {
        target: format!("{host}:{port}"),
        dns_addresses,
        tcp_open,
        tcp_latency_ms,
        http_status,
        https_ok,
        message: tcp_message,
        checked_at: Utc::now().to_rfc3339(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_host_from_url() {
        assert_eq!(normalize_host("https://example.com:8443/path").unwrap(), "example.com");
        assert!(normalize_host("").is_err());
    }
}
