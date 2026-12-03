use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct VpsMetrics {
    pub cpu_percent: Option<f64>,
    pub ram_used_mb: Option<f64>,
    pub ram_total_mb: Option<f64>,
    pub disk_used_percent: Option<f64>,
    pub disk_available: Option<String>,
    pub uptime_seconds: Option<f64>,
    pub load_average: Option<String>,
    pub os: Option<String>,
    pub network_rx_bytes: Option<u64>,
    pub network_tx_bytes: Option<u64>,
    pub services_preview: Option<String>,
    pub raw_sections: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CommandRisk {
    pub destructive: bool,
    pub reason: Option<String>,
}

pub fn metrics_command() -> &'static str {
    "printf 'STAT1\\n'; cat /proc/stat; sleep 1; printf 'STAT2\\n'; cat /proc/stat; printf 'MEM\\n'; free -m; printf 'DISK\\n'; df -P /; printf 'LOAD\\n'; cat /proc/loadavg; printf 'UPTIME\\n'; cat /proc/uptime; printf 'OS\\n'; cat /etc/os-release 2>/dev/null || uname -a; printf 'NETDEV\\n'; cat /proc/net/dev; printf 'SERVICES\\n'; systemctl list-units --type=service --state=running --no-pager 2>/dev/null | head -40 || true"
}

pub fn tool_command(tool: &str, backup_path: Option<&str>) -> Option<String> {
    match tool {
        "services" => Some("systemctl list-units --type=service --state=running --no-pager 2>/dev/null || service --status-all 2>/dev/null || ps aux | head -40".to_string()),
        "processes" => Some("ps aux --sort=-%cpu | head -40".to_string()),
        "disk" => Some("df -h; echo; du -sh /var/log 2>/dev/null || true".to_string()),
        "logs" => Some("journalctl -n 120 --no-pager 2>/dev/null || tail -n 120 /var/log/syslog 2>/dev/null || tail -n 120 /var/log/messages 2>/dev/null || echo 'Log source unavailable'".to_string()),
        "network" => Some("ip -brief addr 2>/dev/null || ifconfig 2>/dev/null; echo; ss -tuln 2>/dev/null || netstat -tuln 2>/dev/null || true; echo; cat /proc/net/dev".to_string()),
        "docker" => Some("docker ps --format 'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}' 2>&1 || echo 'Docker unavailable'".to_string()),
        "uptime" => Some("uptime; cat /proc/uptime".to_string()),
        "backup" => backup_path.filter(|path| path.starts_with('/') && !path.contains('\'') && !path.contains(';')).map(|path| format!("ls -lt '{path}' 2>&1 | head -40")),
        _ => None,
    }
}

fn sections(raw: &str) -> Vec<(String, String)> {
    let markers = ["STAT1", "STAT2", "MEM", "DISK", "LOAD", "UPTIME", "OS", "NETDEV", "SERVICES"];
    let mut result = Vec::new();
    let mut current_name = "OUTPUT".to_string();
    let mut current = Vec::new();
    for line in raw.lines() {
        if markers.contains(&line.trim()) {
            if !current.is_empty() { result.push((current_name.clone(), current.join("\n"))); }
            current_name = line.trim().to_string();
            current = Vec::new();
        } else {
            current.push(line.to_string());
        }
    }
    if !current.is_empty() { result.push((current_name, current.join("\n"))); }
    result
}

fn section<'a>(sections: &'a [(String, String)], name: &str) -> Option<&'a str> {
    sections.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
}

fn cpu_times(stat: &str) -> Option<(u64, u64)> {
    let line = stat.lines().find(|line| line.starts_with("cpu "))?;
    let values: Vec<u64> = line.split_whitespace().skip(1).filter_map(|v| v.parse().ok()).collect();
    if values.len() < 5 { return None; }
    let idle = values[3] + values.get(4).copied().unwrap_or(0);
    Some((values.iter().sum(), idle))
}

fn parse_cpu_percent(stat1: &str, stat2: &str) -> Option<f64> {
    let (total1, idle1) = cpu_times(stat1)?;
    let (total2, idle2) = cpu_times(stat2)?;
    let total_delta = total2.checked_sub(total1)? as f64;
    let idle_delta = idle2.checked_sub(idle1)? as f64;
    if total_delta <= 0.0 { return None; }
    Some(((total_delta - idle_delta) / total_delta * 100.0).clamp(0.0, 100.0))
}

fn parse_memory(mem: &str) -> (Option<f64>, Option<f64>) {
    for line in mem.lines() {
        if line.starts_with("Mem:") {
            let values: Vec<f64> = line.split_whitespace().skip(1).filter_map(|v| v.parse().ok()).collect();
            if values.len() >= 2 { return (Some(values[1]), Some(values[0])); }
        }
    }
    (None, None)
}

fn parse_disk(disk: &str) -> (Option<f64>, Option<String>) {
    for line in disk.lines().skip(1) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 6 {
            let percent = parts[4].trim_end_matches('%').parse::<f64>().ok();
            return (percent, Some(parts[3].to_string()));
        }
    }
    (None, None)
}

fn parse_netdev(netdev: &str) -> (Option<u64>, Option<u64>) {
    let mut rx = 0u64;
    let mut tx = 0u64;
    let mut found = false;
    for line in netdev.lines().skip(2) {
        if let Some((iface, rest)) = line.split_once(':') {
            if iface.trim() == "lo" { continue; }
            let values: Vec<u64> = rest.split_whitespace().filter_map(|v| v.parse().ok()).collect();
            if values.len() >= 9 { rx += values[0]; tx += values[8]; found = true; }
        }
    }
    if found { (Some(rx), Some(tx)) } else { (None, None) }
}

pub fn parse_metrics(raw: &str) -> VpsMetrics {
    let sections = sections(raw);
    let (ram_used_mb, ram_total_mb) = section(&sections, "MEM").map(parse_memory).unwrap_or((None, None));
    let (disk_used_percent, disk_available) = section(&sections, "DISK").map(parse_disk).unwrap_or((None, None));
    let (network_rx_bytes, network_tx_bytes) = section(&sections, "NETDEV").map(parse_netdev).unwrap_or((None, None));
    let os = section(&sections, "OS").and_then(|text| {
        text.lines().find(|line| line.starts_with("PRETTY_NAME=")).map(|line| line.trim_start_matches("PRETTY_NAME=").trim_matches('"').to_string()).or_else(|| text.lines().next().map(|line| line.to_string()))
    });
    VpsMetrics {
        cpu_percent: match (section(&sections, "STAT1"), section(&sections, "STAT2")) { (Some(a), Some(b)) => parse_cpu_percent(a, b), _ => None },
        ram_used_mb,
        ram_total_mb,
        disk_used_percent,
        disk_available,
        uptime_seconds: section(&sections, "UPTIME").and_then(|text| text.split_whitespace().next()).and_then(|v| v.parse().ok()),
        load_average: section(&sections, "LOAD").map(|text| text.lines().next().unwrap_or("").to_string()),
        os,
        network_rx_bytes,
        network_tx_bytes,
        services_preview: section(&sections, "SERVICES").map(|text| text.chars().take(1200).collect()),
        raw_sections: sections,
    }
}

pub fn classify_command(command: &str) -> CommandRisk {
    let normalized = command.to_lowercase();
    let patterns = [
        ("rm -rf", "recursive forced delete"), ("rm -fr", "recursive forced delete"), ("mkfs", "filesystem format"), ("dd if=", "raw disk write"),
        ("shutdown", "system shutdown"), ("reboot", "system reboot"), ("poweroff", "system poweroff"), ("halt", "system halt"),
        ("systemctl stop", "stops a service"), ("systemctl disable", "disables a service"), ("docker system prune", "prunes Docker data"),
        ("docker rm", "removes a container"), ("drop database", "drops a database"), ("truncate table", "truncates a table"),
        ("chmod -r 777 /", "broad permission change"), ("chown -r", "recursive ownership change"), ("> /dev/sd", "writes to a disk device"),
    ];
    for (pattern, reason) in patterns {
        if normalized.contains(pattern) {
            return CommandRisk { destructive: true, reason: Some(reason.to_string()) };
        }
    }
    CommandRisk { destructive: false, reason: None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_metrics_and_risk() {
        let raw = "STAT1\ncpu 100 0 100 800 0 0 0 0\nSTAT2\ncpu 150 0 150 900 0 0 0 0\nMEM\nMem: 1000 400 600\nDISK\nFilesystem 1024-blocks Used Available Capacity Mounted on\n/dev/root 1000 500 500 50% /\nLOAD\n0.10 0.20 0.30 1/100 123\nUPTIME\n12345.6 9999.0\nOS\nPRETTY_NAME=\"Debian 12\"\nNETDEV\nInter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets\n eth0: 1000 1 0 0 0 0 0 0 2000 1 0 0 0 0 0 0\nSERVICES\nssh.service loaded active running";
        let metrics = parse_metrics(raw);
        assert_eq!(metrics.ram_used_mb, Some(400.0));
        assert_eq!(metrics.disk_used_percent, Some(50.0));
        assert_eq!(metrics.network_tx_bytes, Some(2000));
        assert!(classify_command("rm -rf /tmp/test").destructive);
        assert!(!classify_command("ls -la").destructive);
    }
}
