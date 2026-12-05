use crate::{NexoraError, Result};
use chrono::{DateTime, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::time::Duration;

pub const GDELT_DOC_BASE: &str = "https://api.gdeltproject.org/api/v2/doc/doc";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinancialNewsArticle {
    pub title: String,
    pub url: String,
    pub domain: String,
    pub source_country: String,
    pub language: String,
    pub seen_at: String,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinancialNewsResult {
    pub articles: Vec<FinancialNewsArticle>,
    pub category: String,
    pub query: String,
    pub source: String,
    pub fetched_at: String,
    pub from_cache: bool,
    pub errors: Vec<String>,
}

pub async fn financial_news(category: &str, query: Option<&str>, limit: usize) -> Result<FinancialNewsResult> {
    let category = normalize_category(category);
    let query_text = build_query(&category, query);
    let max_records = limit.clamp(1, 50);
    let url = format!(
        "{GDELT_DOC_BASE}?query={}&mode=ArtList&format=json&maxrecords={max_records}&timespan=24h&sort=DateDesc",
        percent_encode(&query_text)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("NEXORA/0.1.14 (personal command center; GDELT DOC client)")
        .build()?;
    let response = client.get(&url).send().await?;
    let status = response.status();
    let body = response.text().await?;
    if status.as_u16() == 429 || body.contains("Please limit requests") {
        return Err(NexoraError::RateLimited("GDELT rate limited; coba lagi beberapa menit".to_string()));
    }
    if !status.is_success() {
        return Err(NexoraError::Network(format!("GDELT HTTP {}", status.as_u16())));
    }
    if !body.trim_start().starts_with('{') {
        return Err(NexoraError::InvalidProviderData("GDELT mengembalikan respons non-JSON".to_string()));
    }
    let mut result = parse_gdelt_articles(&body, &category, &query_text)?;
    result.articles.truncate(max_records);
    Ok(result)
}

pub fn normalize_category(category: &str) -> String {
    match category.trim().to_lowercase().as_str() {
        "markets" | "pasar" => "markets".to_string(),
        "crypto" | "kripto" => "crypto".to_string(),
        "macro" | "makro" => "macro".to_string(),
        "commodities" | "komoditas" => "commodities".to_string(),
        "indonesia" => "indonesia".to_string(),
        _ => "global".to_string(),
    }
}

pub fn build_query(category: &str, query: Option<&str>) -> String {
    let clean = sanitize_query(query.unwrap_or_default());
    if !clean.is_empty() {
        return if category == "indonesia" {
            clean
        } else {
            format!("{clean} sourcelang:english")
        };
    }
    match category {
        "markets" => "(stocks OR shares OR \"Wall Street\" OR Nasdaq OR \"Dow Jones\" OR \"S&P 500\") sourcelang:english".to_string(),
        "crypto" => "(Bitcoin OR Ethereum OR crypto OR stablecoin OR \"crypto market\") sourcelang:english".to_string(),
        "macro" => "(inflation OR \"interest rates\" OR \"central bank\" OR \"Federal Reserve\" OR ECB OR GDP) sourcelang:english".to_string(),
        "commodities" => "(oil OR gold OR commodities OR OPEC OR \"commodity prices\") sourcelang:english".to_string(),
        "indonesia" => "(Indonesia economy OR rupiah OR \"Bank Indonesia\" OR IHSG OR \"Indonesia market\")".to_string(),
        _ => "(finance OR markets OR economy OR inflation OR \"central bank\" OR \"stock market\") sourcelang:english".to_string(),
    }
}

fn sanitize_query(query: &str) -> String {
    query
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace() || matches!(c, '-' | '.' | '&' | '\''))
        .collect::<String>()
        .split_whitespace()
        .take(8)
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(80)
        .collect()
}

fn percent_encode(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => encoded.push(byte as char),
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

pub fn parse_gdelt_articles(body: &str, category: &str, query: &str) -> Result<FinancialNewsResult> {
    let value: Value = serde_json::from_str(body)?;
    let mut seen = HashSet::new();
    let mut articles = Vec::new();
    if let Some(items) = value.get("articles").and_then(|items| items.as_array()) {
        for item in items {
            let title = clean_title(item.get("title").and_then(|v| v.as_str()).unwrap_or_default());
            let url = item
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|url| url.starts_with("http://") || url.starts_with("https://"))
                .unwrap_or_default()
                .to_string();
            if title.is_empty() || url.is_empty() {
                continue;
            }
            let key = format!("{}|{}", url.to_lowercase(), title.to_lowercase());
            if !seen.insert(key) {
                continue;
            }
            articles.push(FinancialNewsArticle {
                title,
                url,
                domain: item.get("domain").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
                source_country: item.get("sourcecountry").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
                language: item.get("language").and_then(|v| v.as_str()).unwrap_or_default().to_string(),
                seen_at: parse_seen_date(item.get("seendate").and_then(|v| v.as_str()).unwrap_or_default()),
                image_url: item
                    .get("socialimage")
                    .and_then(|v| v.as_str())
                    .filter(|url| url.starts_with("http://") || url.starts_with("https://"))
                    .map(|url| url.to_string()),
            });
        }
    }
    articles.sort_by(|a, b| b.seen_at.cmp(&a.seen_at));
    Ok(FinancialNewsResult {
        articles,
        category: category.to_string(),
        query: query.to_string(),
        source: "GDELT DOC 2.0 API (free, no API key)".to_string(),
        fetched_at: Utc::now().to_rfc3339(),
        from_cache: false,
        errors: Vec::new(),
    })
}

fn clean_title(title: &str) -> String {
    title
        .replace(" .", ".")
        .replace(" ,", ",")
        .replace(" :", ":")
        .replace(" ;", ";")
        .replace("( ", "(")
        .replace(" )", ")")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(240)
        .collect()
}

fn parse_seen_date(value: &str) -> String {
    let trimmed = value.trim();
    if let Ok(parsed) = DateTime::parse_from_rfc3339(trimmed) {
        return parsed.with_timezone(&Utc).to_rfc3339();
    }
    for format in ["%Y%m%dT%H%M%SZ", "%Y%m%d%H%M%S", "%Y%m%dT%H%M%S"] {
        if let Ok(parsed) = NaiveDateTime::parse_from_str(trimmed, format) {
            return DateTime::<Utc>::from_naive_utc_and_offset(parsed, Utc).to_rfc3339();
        }
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gdelt_articles_and_dedupes() {
        let body = r#"{"articles":[
            {"url":"https://example.com/a","title":"Stocks rise .","seendate":"20261205T123456Z","domain":"example.com","language":"English","sourcecountry":"United States","socialimage":"https://example.com/a.jpg"},
            {"url":"https://example.com/a","title":"Stocks rise .","seendate":"20261205T123456Z","domain":"example.com","language":"English","sourcecountry":"United States"},
            {"url":"javascript:alert(1)","title":"Bad","seendate":"20261205T123456Z"}
        ]}"#;
        let result = parse_gdelt_articles(body, "global", "finance").unwrap();
        assert_eq!(result.articles.len(), 1);
        assert_eq!(result.articles[0].title, "Stocks rise.");
        assert_eq!(result.articles[0].seen_at, "2026-12-05T12:34:56+00:00");
        assert_eq!(result.articles[0].image_url.as_deref(), Some("https://example.com/a.jpg"));
    }

    #[test]
    fn builds_sanitized_query() {
        assert_eq!(build_query("global", Some("Bitcoin ETF!!! sourcelang:spanish")), "Bitcoin ETF sourcelangspanish sourcelang:english");
        assert!(build_query("crypto", None).contains("Bitcoin"));
        assert_eq!(normalize_category("Pasar"), "markets");
    }
}
