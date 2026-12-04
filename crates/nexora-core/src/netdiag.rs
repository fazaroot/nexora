use crate::{NexoraError, Result};
use chrono::{DateTime, Utc};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::client::WebPkiServerVerifier;
use rustls::crypto::ring::default_provider;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, RootCertStore, SignatureScheme};
use serde::Serialize;
use std::net::ToSocketAddrs;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
pub struct PortScanPort {
    pub port: u16,
    pub state: String,
    pub service: String,
    pub latency_ms: Option<u128>,
    pub banner: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PortScanResult {
    pub host: String,
    pub ip: String,
    pub ports: Vec<PortScanPort>,
    pub open_count: usize,
    pub note: String,
    pub scanned_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NetworkDiagnosticResult {
    pub target: String,
    pub dns_addresses: Vec<String>,
    pub tcp_open: Option<bool>,
    pub tcp_latency_ms: Option<u128>,
    pub http_status: Option<u16>,
    pub https_ok: Option<bool>,
    pub tls_verified: Option<bool>,
    pub cert_not_before: Option<String>,
    pub cert_not_after: Option<String>,
    pub cert_days_remaining: Option<i64>,
    pub cert_subject: Option<String>,
    pub cert_issuer: Option<String>,
    pub cert_error: Option<String>,
    pub message: String,
    pub checked_at: String,
}

#[derive(Debug, Clone)]
struct CertificateInfo {
    not_before: String,
    not_after: String,
    days_remaining: i64,
    subject: String,
    issuer: String,
}

#[derive(Debug)]
struct CaptureVerifier {
    captured: Arc<Mutex<Option<Vec<Vec<u8>>>>>,
}

impl ServerCertVerifier for CaptureVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> std::result::Result<ServerCertVerified, RustlsError> {
        let mut chain = Vec::with_capacity(intermediates.len() + 1);
        chain.push(end_entity.as_ref().to_vec());
        chain.extend(intermediates.iter().map(|cert| cert.as_ref().to_vec()));
        if let Ok(mut captured) = self.captured.lock() {
            *captured = Some(chain);
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> std::result::Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &default_provider().signature_verification_algorithms)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> std::result::Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(message, cert, dss, &default_provider().signature_verification_algorithms)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        default_provider().signature_verification_algorithms.supported_schemes()
    }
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

fn timestamp_rfc3339(timestamp: i64) -> String {
    DateTime::from_timestamp(timestamp, 0).map(|value| value.to_rfc3339()).unwrap_or_else(|| timestamp.to_string())
}

fn days_remaining(not_after_timestamp: i64, now_timestamp: i64) -> i64 {
    (not_after_timestamp - now_timestamp).div_euclid(86_400)
}

fn parse_certificate_info(der: &[u8]) -> Result<CertificateInfo> {
    let (_, cert) = x509_parser::parse_x509_certificate(der).map_err(|err| NexoraError::Network(format!("certificate parse failed: {err}")))?;
    let not_before_ts = cert.validity().not_before.timestamp();
    let not_after_ts = cert.validity().not_after.timestamp();
    Ok(CertificateInfo {
        not_before: timestamp_rfc3339(not_before_ts),
        not_after: timestamp_rfc3339(not_after_ts),
        days_remaining: days_remaining(not_after_ts, Utc::now().timestamp()),
        subject: cert.subject().to_string(),
        issuer: cert.issuer().to_string(),
    })
}

fn verify_captured_chain(chain: &[Vec<u8>], server_name: &ServerName<'_>) -> std::result::Result<(), String> {
    if chain.is_empty() {
        return Err("server did not send a certificate".to_string());
    }
    let roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    let verifier = WebPkiServerVerifier::builder(Arc::new(roots)).build().map_err(|err| err.to_string())?;
    let end_entity = CertificateDer::from(chain[0].clone());
    let intermediates: Vec<CertificateDer<'static>> = chain.iter().skip(1).map(|cert| CertificateDer::from(cert.clone())).collect();
    verifier.verify_server_cert(&end_entity, &intermediates, server_name, &[], UnixTime::now()).map(|_| ()).map_err(|err| err.to_string())
}

async fn tls_probe(host: &str, port: u16) -> (Option<bool>, Option<CertificateInfo>, Option<String>) {
    let captured = Arc::new(Mutex::new(None));
    let verifier = Arc::new(CaptureVerifier { captured: captured.clone() });
    let config = match ClientConfig::builder_with_provider(Arc::new(default_provider()))
        .with_protocol_versions(&[&rustls::version::TLS12, &rustls::version::TLS13])
    {
        Ok(builder) => builder.dangerous().with_custom_certificate_verifier(verifier).with_no_client_auth(),
        Err(err) => return (Some(false), None, Some(format!("TLS config failed: {err}"))),
    };
    let server_name = match ServerName::try_from(host.to_string()) {
        Ok(value) => value,
        Err(err) => return (Some(false), None, Some(format!("TLS server name invalid: {err}"))),
    };
    let tcp = match tokio::time::timeout(Duration::from_secs(6), tokio::net::TcpStream::connect((host, port))).await {
        Ok(Ok(stream)) => stream,
        Ok(Err(err)) => return (Some(false), None, Some(format!("TLS TCP connect failed: {err}"))),
        Err(_) => return (Some(false), None, Some("TLS TCP connect timeout".to_string())),
    };
    let connector = tokio_rustls::TlsConnector::from(Arc::new(config));
    match tokio::time::timeout(Duration::from_secs(8), connector.connect(server_name.clone(), tcp)).await {
        Ok(Ok(_stream)) => {
            let chain = captured.lock().ok().and_then(|value| value.clone()).unwrap_or_default();
            if chain.is_empty() {
                return (Some(false), None, Some("TLS handshake succeeded but no certificate was captured".to_string()));
            }
            let info = match parse_certificate_info(&chain[0]) {
                Ok(info) => Some(info),
                Err(err) => return (Some(false), None, Some(err.to_string())),
            };
            match verify_captured_chain(&chain, &server_name) {
                Ok(()) => (Some(true), info, None),
                Err(err) => (Some(false), info, Some(format!("TLS certificate verification failed: {err}"))),
            }
        }
        Ok(Err(err)) => (Some(false), None, Some(format!("TLS handshake failed: {err}"))),
        Err(_) => (Some(false), None, Some("TLS handshake timeout".to_string())),
    }
}

fn service_name(port: u16) -> &'static str {
    match port {
        21 => "ftp", 22 => "ssh", 23 => "telnet", 25 => "smtp", 53 => "dns", 80 => "http", 110 => "pop3", 143 => "imap", 443 => "https", 465 => "smtps", 587 => "submission", 993 => "imaps", 995 => "pop3s", 1723 => "pptp", 3000 => "http-alt", 3306 => "mysql", 3389 => "rdp", 5432 => "postgresql", 5900 => "vnc", 6379 => "redis", 8000 => "http-alt", 8080 => "http-proxy", 8443 => "https-alt", 9000 => "http-alt", 27017 => "mongodb", _ => "unknown",
    }
}

pub fn parse_ports(spec: &str) -> Result<Vec<u16>> {
    let trimmed = spec.trim().to_lowercase();
    if trimmed.is_empty() || trimmed == "common" {
        return Ok(vec![21, 22, 23, 25, 53, 80, 110, 143, 443, 465, 587, 993, 995, 1723, 3000, 3306, 3389, 5432, 5900, 6379, 8000, 8080, 8443, 9000, 27017]);
    }
    let mut ports = Vec::new();
    for part in trimmed.split(',') {
        let part = part.trim();
        if part.is_empty() { continue; }
        if let Some((start, end)) = part.split_once('-') {
            let start: u16 = start.trim().parse().map_err(|_| NexoraError::Validation(format!("invalid port range: {part}")))?;
            let end: u16 = end.trim().parse().map_err(|_| NexoraError::Validation(format!("invalid port range: {part}")))?;
            if start == 0 || end < start || end as usize - start as usize > 255 { return Err(NexoraError::Validation("port range must be within 1-65535 and at most 256 ports".to_string())); }
            ports.extend(start..=end);
        } else {
            let port: u16 = part.parse().map_err(|_| NexoraError::Validation(format!("invalid port: {part}")))?;
            if port == 0 { return Err(NexoraError::Validation("port must be 1-65535".to_string())); }
            ports.push(port);
        }
    }
    ports.sort_unstable();
    ports.dedup();
    if ports.is_empty() { return Err(NexoraError::Validation("at least one port is required".to_string())); }
    if ports.len() > 256 { return Err(NexoraError::Validation("scan is limited to 256 ports".to_string())); }
    Ok(ports)
}

fn clean_banner(bytes: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(bytes);
    let cleaned: String = text.chars().filter(|c| !c.is_control() || *c == '\n').collect();
    let cleaned = cleaned.trim().replace('\n', " ");
    if cleaned.is_empty() { None } else { Some(cleaned.chars().take(120).collect()) }
}

async fn scan_one_port(ip: std::net::IpAddr, port: u16) -> PortScanPort {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let started = Instant::now();
    match tokio::time::timeout(Duration::from_millis(900), tokio::net::TcpStream::connect((ip, port))).await {
        Ok(Ok(mut stream)) => {
            let latency = started.elapsed().as_millis();
            if [80, 8000, 8080, 9000, 3000].contains(&port) {
                let _ = stream.write_all(b"HEAD / HTTP/1.0\r\nHost: nexora\r\n\r\n").await;
            }
            let mut buffer = [0u8; 160];
            let banner = match tokio::time::timeout(Duration::from_millis(350), stream.read(&mut buffer)).await {
                Ok(Ok(read)) if read > 0 => clean_banner(&buffer[..read]),
                _ => None,
            };
            PortScanPort { port, state: "open".to_string(), service: service_name(port).to_string(), latency_ms: Some(latency), banner }
        }
        Ok(Err(_)) => PortScanPort { port, state: "closed".to_string(), service: service_name(port).to_string(), latency_ms: None, banner: None },
        Err(_) => PortScanPort { port, state: "filtered/timeout".to_string(), service: service_name(port).to_string(), latency_ms: None, banner: None },
    }
}

pub async fn port_scan(host: &str, ports_spec: &str) -> Result<PortScanResult> {
    let host = normalize_host(host)?;
    let ports = parse_ports(ports_spec)?;
    let ip = format!("{host}:80").to_socket_addrs().map_err(|err| NexoraError::Network(format!("DNS lookup failed for {host}: {err}")))?.next().map(|addr| addr.ip()).ok_or_else(|| NexoraError::Network(format!("DNS lookup returned no address for {host}")))?;
    let mut join_set = tokio::task::JoinSet::new();
    for port in ports {
        join_set.spawn(scan_one_port(ip, port));
    }
    let mut results = Vec::new();
    while let Some(result) = join_set.join_next().await {
        if let Ok(port_result) = result { results.push(port_result); }
    }
    results.sort_by_key(|item| item.port);
    let open_count = results.iter().filter(|item| item.state == "open").count();
    Ok(PortScanResult {
        host,
        ip: ip.to_string(),
        ports: results,
        open_count,
        note: "TCP connect scan gaya nmap dari Rust; binary nmap tidak dibundel karena batas eksekusi Android non-root. Gunakan hanya pada host milikmu/izin.".to_string(),
        scanned_at: Utc::now().to_rfc3339(),
    })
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
    let mut tls_verified = None;
    let mut cert_info = None;
    let mut cert_error = None;
    let mut message = tcp_message;
    if port == 443 {
        let (verified, info, error) = tls_probe(&host, port).await;
        tls_verified = verified;
        cert_info = info;
        cert_error = error;
        let client = reqwest::Client::builder().timeout(Duration::from_secs(8)).user_agent("NEXORA/0.1.6").build()?;
        match client.head(format!("https://{host}/")).send().await {
            Ok(response) => {
                http_status = Some(response.status().as_u16());
                https_ok = Some(true);
            }
            Err(err) => {
                https_ok = Some(false);
                message = format!("{message}; HTTPS gagal: {err}");
            }
        }
        if let Some(info) = &cert_info {
            message = format!("{message}; sertifikat berlaku sampai {} ({} hari)", info.not_after, info.days_remaining);
        }
        if let Some(error) = &cert_error {
            message = format!("{message}; {error}");
        }
    }
    Ok(NetworkDiagnosticResult {
        target: format!("{host}:{port}"),
        dns_addresses,
        tcp_open,
        tcp_latency_ms,
        http_status,
        https_ok,
        tls_verified,
        cert_not_before: cert_info.as_ref().map(|info| info.not_before.clone()),
        cert_not_after: cert_info.as_ref().map(|info| info.not_after.clone()),
        cert_days_remaining: cert_info.as_ref().map(|info| info.days_remaining),
        cert_subject: cert_info.as_ref().map(|info| info.subject.clone()),
        cert_issuer: cert_info.as_ref().map(|info| info.issuer.clone()),
        cert_error,
        message,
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

    #[test]
    fn parses_certificate_validity_and_subject() {
        let cert = rcgen::generate_simple_self_signed(vec!["example.com".to_string()]).unwrap();
        let info = parse_certificate_info(cert.cert.der().as_ref()).unwrap();
        assert!(!info.subject.is_empty());
        assert!(info.days_remaining > 0);
        assert!(info.not_after.contains('T'));
    }

    #[test]
    fn parses_port_scan_specs() {
        assert_eq!(parse_ports("22,80,443").unwrap(), vec![22, 80, 443]);
        assert_eq!(parse_ports("8000-8002").unwrap(), vec![8000, 8001, 8002]);
        assert!(parse_ports("0").is_err());
        assert_eq!(service_name(443), "https");
    }

    #[test]
    fn computes_days_remaining() {
        assert_eq!(days_remaining(1_700_086_400, 1_700_000_000), 1);
        assert_eq!(days_remaining(1_699_913_600, 1_700_000_000), -1);
    }
}
