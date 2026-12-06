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

#[derive(Debug, Clone, Serialize)]
pub struct TcpPingResult {
    pub host: String,
    pub ip: String,
    pub port: u16,
    pub attempts: usize,
    pub successes: usize,
    pub loss_percent: f64,
    pub min_ms: Option<u128>,
    pub avg_ms: Option<f64>,
    pub max_ms: Option<u128>,
    pub jitter_ms: Option<f64>,
    pub samples_ms: Vec<u128>,
    pub message: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LanDevice {
    pub ip: String,
    pub label: String,
    pub open_ports: Vec<PortScanPort>,
    pub latency_ms: Option<u128>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LanDiscoveryResult {
    pub subnet: String,
    pub local_ip: Option<String>,
    pub gateway_hint: Option<String>,
    pub devices: Vec<LanDevice>,
    pub scanned_hosts: usize,
    pub note: String,
    pub scanned_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SpeedTestResult {
    pub download_mbps: Option<f64>,
    pub upload_mbps: Option<f64>,
    pub latency_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub download_bytes: u64,
    pub upload_bytes: u64,
    pub server: String,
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

fn resolve_first_ip(host: &str) -> Result<std::net::IpAddr> {
    let host = normalize_host(host)?;
    format!("{host}:80")
        .to_socket_addrs()
        .map_err(|err| NexoraError::Network(format!("DNS lookup failed for {host}: {err}")))?
        .next()
        .map(|addr| addr.ip())
        .ok_or_else(|| NexoraError::Network(format!("DNS lookup returned no address for {host}")))
}

pub async fn tcp_ping(host: &str, port: u16, count: usize) -> Result<TcpPingResult> {
    let host = normalize_host(host)?;
    let port = if port == 0 { 443 } else { port };
    let attempts = count.clamp(1, 10);
    let ip = resolve_first_ip(&host)?;
    let mut samples = Vec::new();
    for index in 0..attempts {
        let started = Instant::now();
        if let Ok(Ok(_stream)) = tokio::time::timeout(Duration::from_secs(2), tokio::net::TcpStream::connect((ip, port))).await {
            samples.push(started.elapsed().as_millis());
        }
        if index + 1 < attempts {
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    }
    let successes = samples.len();
    let loss_percent = if attempts == 0 { 100.0 } else { ((attempts - successes) as f64 / attempts as f64) * 100.0 };
    let min_ms = samples.iter().min().copied();
    let max_ms = samples.iter().max().copied();
    let avg_ms = if samples.is_empty() { None } else { Some(samples.iter().sum::<u128>() as f64 / samples.len() as f64) };
    let jitter_ms = if samples.len() < 2 {
        None
    } else {
        let diffs: Vec<f64> = samples.windows(2).map(|pair| (pair[1] as f64 - pair[0] as f64).abs()).collect();
        Some(diffs.iter().sum::<f64>() / diffs.len() as f64)
    };
    let message = if successes == 0 {
        format!("Tidak ada koneksi TCP ke {host}:{port} yang berhasil. Ini latency TCP connect, bukan ICMP ping.")
    } else {
        format!("{successes}/{attempts} koneksi TCP berhasil. Ini latency TCP connect, bukan ICMP ping.")
    };
    Ok(TcpPingResult {
        host,
        ip: ip.to_string(),
        port,
        attempts,
        successes,
        loss_percent,
        min_ms,
        avg_ms,
        max_ms,
        jitter_ms,
        samples_ms: samples,
        message,
        checked_at: Utc::now().to_rfc3339(),
    })
}

fn local_ipv4() -> Option<std::net::Ipv4Addr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) => Some(ip),
        _ => None,
    }
}

fn is_private_ipv4(ip: std::net::Ipv4Addr) -> bool {
    ip.is_private() || ip.octets()[0] == 100 && (64..=127).contains(&ip.octets()[1])
}

fn parse_subnet_base(input: Option<&str>, local: Option<std::net::Ipv4Addr>) -> Result<([u8; 3], String, Option<String>)> {
    let raw = input.map(|value| value.trim()).filter(|value| !value.is_empty());
    let ip = if let Some(value) = raw {
        let candidate = value.split('/').next().unwrap_or_default().trim();
        candidate.parse::<std::net::Ipv4Addr>().map_err(|_| NexoraError::Validation("subnet harus IPv4 privat, contoh 192.168.1.0/24".to_string()))?
    } else {
        local.ok_or_else(|| NexoraError::Validation("IP lokal tidak terbaca; isi subnet privat manual, contoh 192.168.1.0/24".to_string()))?
    };
    if !is_private_ipv4(ip) {
        return Err(NexoraError::Validation("LAN Discovery hanya untuk subnet privat milikmu".to_string()));
    }
    let octets = ip.octets();
    Ok(([octets[0], octets[1], octets[2]], format!("{}.{}.{}.0/24", octets[0], octets[1], octets[2]), local.map(|value| value.to_string())))
}

async fn scan_lan_port(ip: std::net::Ipv4Addr, port: u16) -> Option<PortScanPort> {
    let started = Instant::now();
    match tokio::time::timeout(Duration::from_millis(220), tokio::net::TcpStream::connect((ip, port))).await {
        Ok(Ok(_stream)) => Some(PortScanPort { port, state: "open".to_string(), service: service_name(port).to_string(), latency_ms: Some(started.elapsed().as_millis()), banner: None }),
        _ => None,
    }
}

async fn scan_lan_host(ip: std::net::Ipv4Addr, local: Option<std::net::Ipv4Addr>) -> Option<LanDevice> {
    let ports = [80u16, 443, 22, 53, 8080, 8443, 8000, 5000];
    let mut open_ports = Vec::new();
    for port in ports {
        if let Some(result) = scan_lan_port(ip, port).await {
            open_ports.push(result);
        }
    }
    if open_ports.is_empty() {
        return None;
    }
    let latency_ms = open_ports.iter().filter_map(|item| item.latency_ms).min();
    let label = if Some(ip) == local {
        "HP ini".to_string()
    } else if ip.octets()[3] == 1 {
        "Gateway/router (dugaan)".to_string()
    } else {
        "Perangkat LAN".to_string()
    };
    Some(LanDevice { ip: ip.to_string(), label, open_ports, latency_ms })
}

pub async fn lan_discovery(subnet: Option<String>) -> Result<LanDiscoveryResult> {
    let local = local_ipv4();
    let (base, subnet_label, local_ip) = parse_subnet_base(subnet.as_deref(), local)?;
    let mut devices = Vec::new();
    let hosts: Vec<std::net::Ipv4Addr> = (1u8..=254).map(|last| std::net::Ipv4Addr::new(base[0], base[1], base[2], last)).collect();
    for chunk in hosts.chunks(64) {
        let mut join_set = tokio::task::JoinSet::new();
        for ip in chunk.iter().copied() {
            join_set.spawn(scan_lan_host(ip, local));
        }
        while let Some(result) = join_set.join_next().await {
            if let Ok(Some(device)) = result {
                devices.push(device);
            }
        }
    }
    devices.sort_by_key(|device| device.ip.rsplit('.').next().and_then(|value| value.parse::<u8>().ok()).unwrap_or(0));
    Ok(LanDiscoveryResult {
        subnet: subnet_label,
        local_ip,
        gateway_hint: Some(format!("{}.{}.{}.1", base[0], base[1], base[2])),
        devices,
        scanned_hosts: 254,
        note: "Discovery memakai TCP connect ke port umum. Perangkat tanpa port TCP umum terbuka bisa tidak muncul; gunakan hanya pada LAN milikmu.".to_string(),
        scanned_at: Utc::now().to_rfc3339(),
    })
}

fn mbps(bytes: u64, elapsed: Duration) -> Option<f64> {
    let seconds = elapsed.as_secs_f64();
    if seconds <= 0.0 || bytes == 0 { None } else { Some((bytes as f64 * 8.0) / seconds / 1_000_000.0) }
}

pub async fn speed_test() -> Result<SpeedTestResult> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("NEXORA/0.1.18 speed test")
        .build()?;
    let server = "speed.cloudflare.com".to_string();
    let mut latency_samples = Vec::new();
    for _ in 0..5 {
        let started = Instant::now();
        if let Ok(response) = client.get("https://speed.cloudflare.com/__down?bytes=0").send().await {
            if response.status().is_success() {
                let _ = response.bytes().await;
                latency_samples.push(started.elapsed().as_secs_f64() * 1000.0);
            }
        }
    }
    latency_samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let latency_ms = if latency_samples.is_empty() { None } else { Some(latency_samples[latency_samples.len() / 2]) };
    let jitter_ms = if latency_samples.len() < 2 {
        None
    } else {
        let diffs: Vec<f64> = latency_samples.windows(2).map(|pair| (pair[1] - pair[0]).abs()).collect();
        Some(diffs.iter().sum::<f64>() / diffs.len() as f64)
    };

    let download_started = Instant::now();
    let download_response = client.get("https://speed.cloudflare.com/__down?bytes=25000000").send().await?;
    if !download_response.status().is_success() {
        return Err(NexoraError::Network(format!("Cloudflare download speed test HTTP {}", download_response.status().as_u16())));
    }
    let download_body = download_response.bytes().await?;
    let download_bytes = download_body.len() as u64;
    let download_mbps = mbps(download_bytes, download_started.elapsed());

    let upload_payload = vec![7u8; 5_000_000];
    let upload_started = Instant::now();
    let upload_response = client.post("https://speed.cloudflare.com/__up?bytes=5000000").header(reqwest::header::CONTENT_TYPE, "application/octet-stream").body(upload_payload).send().await?;
    if !upload_response.status().is_success() {
        return Err(NexoraError::Network(format!("Cloudflare upload speed test HTTP {}", upload_response.status().as_u16())));
    }
    let _ = upload_response.bytes().await;
    let upload_bytes = 5_000_000u64;
    let upload_mbps = mbps(upload_bytes, upload_started.elapsed());

    Ok(SpeedTestResult {
        download_mbps,
        upload_mbps,
        latency_ms,
        jitter_ms,
        download_bytes,
        upload_bytes,
        server,
        message: "Speed test memakai endpoint pengukuran Cloudflare (__down/__up). Tes ini memakai sekitar 25 MB download dan 5 MB upload.".to_string(),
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
    fn parses_private_lan_subnet_and_speed_math() {
        let (base, subnet, _) = parse_subnet_base(Some("192.168.1.0/24"), None).unwrap();
        assert_eq!(base, [192, 168, 1]);
        assert_eq!(subnet, "192.168.1.0/24");
        assert!(parse_subnet_base(Some("8.8.8.0/24"), None).is_err());
        assert_eq!(mbps(1_000_000, Duration::from_secs(1)).unwrap(), 8.0);
    }

    #[test]
    fn computes_days_remaining() {
        assert_eq!(days_remaining(1_700_086_400, 1_700_000_000), 1);
        assert_eq!(days_remaining(1_699_913_600, 1_700_000_000), -1);
    }
}
