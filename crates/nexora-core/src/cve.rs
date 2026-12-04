use crate::{NexoraError, Result};
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

pub const CISA_KEV_URL: &str = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

#[derive(Debug, Clone, Serialize)]
pub struct CveMatch {
    pub cve_id: String,
    pub vendor_project: String,
    pub product: String,
    pub vulnerability_name: String,
    pub date_added: String,
    pub due_date: String,
    pub short_description: String,
    pub required_action: String,
    pub known_ransomware_campaign_use: String,
    pub matched_keywords: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CveRefresh {
    pub matches: Vec<CveMatch>,
    pub notifications_created: usize,
    pub catalog_version: Option<String>,
    pub date_released: Option<String>,
    pub source: String,
    pub fetched_at: String,
}

fn text(value: &Value, key: &str) -> String {
    value.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

pub fn parse_cisa_kev(value: &Value, keywords: &[String]) -> (Vec<CveMatch>, Option<String>, Option<String>) {
    let normalized: Vec<String> = keywords.iter().map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    let mut matches = Vec::new();
    if let Some(rows) = value.get("vulnerabilities").and_then(Value::as_array) {
        for row in rows {
            let haystack = format!(
                "{} {} {} {} {}",
                text(row, "cveID"),
                text(row, "vendorProject"),
                text(row, "product"),
                text(row, "vulnerabilityName"),
                text(row, "shortDescription")
            )
            .to_lowercase();
            let matched: Vec<String> = normalized.iter().filter(|keyword| haystack.contains(keyword.as_str())).cloned().collect();
            if matched.is_empty() {
                continue;
            }
            matches.push(CveMatch {
                cve_id: text(row, "cveID"),
                vendor_project: text(row, "vendorProject"),
                product: text(row, "product"),
                vulnerability_name: text(row, "vulnerabilityName"),
                date_added: text(row, "dateAdded"),
                due_date: text(row, "dueDate"),
                short_description: text(row, "shortDescription"),
                required_action: text(row, "requiredAction"),
                known_ransomware_campaign_use: text(row, "knownRansomwareCampaignUse"),
                matched_keywords: matched,
            });
        }
    }
    matches.sort_by(|a, b| b.date_added.cmp(&a.date_added));
    matches.truncate(50);
    (
        matches,
        value.get("catalogVersion").and_then(Value::as_str).map(ToString::to_string),
        value.get("dateReleased").and_then(Value::as_str).map(ToString::to_string),
    )
}

pub async fn fetch_cisa_kev(keywords: &[String]) -> Result<(Vec<CveMatch>, Option<String>, Option<String>, String)> {
    if keywords.iter().all(|k| k.trim().is_empty()) {
        return Err(NexoraError::Validation("at least one CVE keyword is required".to_string()));
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("NEXORA/0.1.4")
        .build()?;
    let response = client.get(CISA_KEV_URL).send().await?;
    let status = response.status();
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(NexoraError::RateLimited("CISA KEV returned HTTP 429".to_string()));
    }
    if !status.is_success() {
        return Err(NexoraError::Network(format!("CISA KEV returned HTTP {status}")));
    }
    let value = response.json::<Value>().await?;
    let (matches, catalog_version, date_released) = parse_cisa_kev(&value, keywords);
    Ok((matches, catalog_version, date_released, Utc::now().to_rfc3339()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_cisa_kev_by_keyword() {
        let value = serde_json::json!({
            "catalogVersion": "2026.01.01",
            "dateReleased": "2026-01-01T00:00:00Z",
            "vulnerabilities": [
                {"cveID":"CVE-2026-0001","vendorProject":"OpenSSH","product":"OpenSSH","vulnerabilityName":"OpenSSH RCE","dateAdded":"2026-01-02","dueDate":"2026-01-23","shortDescription":"Remote code execution","requiredAction":"Patch","knownRansomwareCampaignUse":"Unknown"},
                {"cveID":"CVE-2026-0002","vendorProject":"Other","product":"Other","vulnerabilityName":"Other bug","dateAdded":"2026-01-03","dueDate":"2026-01-24","shortDescription":"No match","requiredAction":"Patch","knownRansomwareCampaignUse":"Unknown"}
            ]
        });
        let (matches, version, _) = parse_cisa_kev(&value, &["openssh".to_string(), "docker".to_string()]);
        assert_eq!(version.as_deref(), Some("2026.01.01"));
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].cve_id, "CVE-2026-0001");
    }
}
