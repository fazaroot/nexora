use crate::{NexoraError, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct GithubRepo {
    pub full_name: String,
    pub html_url: String,
    pub description: Option<String>,
    pub language: Option<String>,
    pub stars: u64,
    pub forks: u64,
    pub open_issues: u64,
    pub updated_at: String,
    pub owner_login: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GithubSearchResult {
    pub query: String,
    pub sort: String,
    pub page: u32,
    pub per_page: u32,
    pub total_count: u64,
    pub incomplete_results: bool,
    pub repos: Vec<GithubRepo>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Deserialize)]
struct GithubSearchResponse {
    total_count: u64,
    incomplete_results: bool,
    items: Vec<GithubRepoRaw>,
}

#[derive(Debug, Deserialize)]
struct GithubRepoRaw {
    full_name: String,
    html_url: String,
    description: Option<String>,
    language: Option<String>,
    stargazers_count: u64,
    forks_count: u64,
    open_issues_count: u64,
    updated_at: String,
    owner: GithubOwnerRaw,
}

#[derive(Debug, Deserialize)]
struct GithubOwnerRaw {
    login: String,
}

fn sanitize_query(query: &str) -> Result<String> {
    let cleaned = query.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        return Err(NexoraError::Validation("keyword GitHub wajib diisi".to_string()));
    }
    if cleaned.chars().count() > 120 {
        return Err(NexoraError::Validation("keyword GitHub maksimal 120 karakter".to_string()));
    }
    Ok(cleaned)
}

fn sanitize_language(language: Option<&str>) -> Option<String> {
    let value = language?.trim();
    if value.is_empty() {
        return None;
    }
    let cleaned: String = value.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '#' | '-' | '.')).take(32).collect();
    if cleaned.is_empty() { None } else { Some(cleaned) }
}

fn normalize_sort(sort: &str) -> &'static str {
    match sort.trim().to_lowercase().as_str() {
        "forks" => "forks",
        "updated" => "updated",
        "best" | "best_match" | "best-match" => "",
        _ => "stars",
    }
}

fn build_query(query: &str, language: Option<&str>) -> Result<String> {
    let mut value = sanitize_query(query)?;
    if let Some(language) = sanitize_language(language) {
        value.push_str(&format!(" language:{language}"));
    }
    Ok(value)
}

fn parse_response(query: String, sort: &str, page: u32, per_page: u32, raw: GithubSearchResponse) -> GithubSearchResult {
    GithubSearchResult {
        query,
        sort: if sort.is_empty() { "best".to_string() } else { sort.to_string() },
        page,
        per_page,
        total_count: raw.total_count,
        incomplete_results: raw.incomplete_results,
        repos: raw.items.into_iter().map(|item| GithubRepo {
            full_name: item.full_name,
            html_url: item.html_url,
            description: item.description,
            language: item.language,
            stars: item.stargazers_count,
            forks: item.forks_count,
            open_issues: item.open_issues_count,
            updated_at: item.updated_at,
            owner_login: item.owner.login,
        }).collect(),
        source: "GitHub REST API Search Repositories".to_string(),
        fetched_at: Utc::now().to_rfc3339(),
    }
}

pub async fn search_repositories(query: &str, sort: &str, language: Option<String>, page: u32) -> Result<GithubSearchResult> {
    let built_query = build_query(query, language.as_deref())?;
    let sort = normalize_sort(sort);
    let page = page.clamp(1, 100);
    let per_page = 5u32;
    let mut params = vec![("q", built_query.clone()), ("per_page", per_page.to_string()), ("page", page.to_string())];
    if !sort.is_empty() {
        params.push(("sort", sort.to_string()));
        params.push(("order", "desc".to_string()));
    }
    let url = reqwest::Url::parse_with_params("https://api.github.com/search/repositories", params)
        .map_err(|err| NexoraError::Validation(format!("URL GitHub tidak valid: {err}")))?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("NEXORA/0.1.18 GitHub repo search")
        .build()?;
    let response = client.get(url)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send().await?;
    let status = response.status();
    if status.as_u16() == 403 {
        return Err(NexoraError::Network("GitHub membatasi pencarian tanpa token (rate limit). Tunggu sebentar lalu coba lagi.".to_string()));
    }
    if !status.is_success() {
        return Err(NexoraError::Network(format!("GitHub Search HTTP {}", status.as_u16())));
    }
    let raw = response.json::<GithubSearchResponse>().await.map_err(|err| NexoraError::Network(format!("Respons GitHub tidak bisa dibaca: {err}")))?;
    Ok(parse_response(built_query, sort, page, per_page, raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_github_query_with_language() {
        assert_eq!(build_query("  rust   android ", Some("Rust")).unwrap(), "rust android language:Rust");
        assert_eq!(build_query("telegram bot", Some("C++")).unwrap(), "telegram bot language:C++");
        assert!(build_query("   ", None).is_err());
        assert_eq!(normalize_sort("best"), "");
        assert_eq!(normalize_sort("updated"), "updated");
    }

    #[test]
    fn parses_github_search_response() {
        let raw: GithubSearchResponse = serde_json::from_str(r#"{"total_count":1,"incomplete_results":false,"items":[{"full_name":"fazaroot/nexora","html_url":"https://github.com/fazaroot/nexora","description":"Command center","language":"Rust","stargazers_count":7,"forks_count":2,"open_issues_count":1,"updated_at":"2026-12-05T00:00:00Z","owner":{"login":"fazaroot"}}]}"#).unwrap();
        let parsed = parse_response("nexora".to_string(), "stars", 1, 5, raw);
        assert_eq!(parsed.total_count, 1);
        assert_eq!(parsed.repos[0].full_name, "fazaroot/nexora");
        assert_eq!(parsed.repos[0].stars, 7);
    }
}
