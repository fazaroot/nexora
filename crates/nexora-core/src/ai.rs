use crate::error::{NexoraError, Result};
use crate::models::{AiChatOutput, AiMessage, AiProvider};
use serde_json::{json, Value};
use std::time::Duration;

pub fn validate_base_url(base_url: &str) -> Result<String> {
    let trimmed = base_url.trim().trim_end_matches('/').to_string();
    if trimmed.starts_with("https://") || trimmed.starts_with("http://localhost") || trimmed.starts_with("http://127.0.0.1") {
        Ok(trimmed)
    } else {
        Err(NexoraError::Validation("AI base URL harus HTTPS, kecuali localhost/127.0.0.1 untuk LLM lokal".to_string()))
    }
}

fn clean_messages(messages: &[AiMessage]) -> Result<Vec<AiMessage>> {
    let cleaned: Vec<AiMessage> = messages.iter().filter(|m| !m.content.trim().is_empty()).take(40).map(|m| AiMessage { role: if m.role == "assistant" { "assistant".to_string() } else { "user".to_string() }, content: m.content.chars().take(12000).collect() }).collect();
    if cleaned.is_empty() { return Err(NexoraError::Validation("pesan AI kosong".to_string())); }
    Ok(cleaned)
}

fn provider_error(status: reqwest::StatusCode, body: &str) -> NexoraError {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let message = parsed.pointer("/error/message").and_then(Value::as_str)
        .or_else(|| parsed.pointer("/error").and_then(Value::as_str))
        .or_else(|| parsed.pointer("/message").and_then(Value::as_str))
        .unwrap_or("provider menolak request");
    NexoraError::Network(format!("AI provider HTTP {}: {}", status.as_u16(), message.chars().take(240).collect::<String>()))
}

pub fn parse_openai_text(value: &Value) -> Result<String> {
    let content = value.pointer("/choices/0/message/content").ok_or_else(|| NexoraError::InvalidProviderData("respons AI tidak berisi choices".to_string()))?;
    if let Some(text) = content.as_str() { return Ok(text.to_string()); }
    if let Some(parts) = content.as_array() {
        let text = parts.iter().filter_map(|part| part.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("");
        if !text.is_empty() { return Ok(text); }
    }
    Err(NexoraError::InvalidProviderData("respons AI kosong".to_string()))
}

pub fn parse_anthropic_text(value: &Value) -> Result<String> {
    let text = value.get("content").and_then(Value::as_array).map(|blocks| blocks.iter().filter(|block| block.get("type").and_then(Value::as_str) == Some("text")).filter_map(|block| block.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("")).unwrap_or_default();
    if text.is_empty() { Err(NexoraError::InvalidProviderData("respons Claude kosong".to_string())) } else { Ok(text) }
}

pub fn parse_gemini_text(value: &Value) -> Result<String> {
    let text = value.pointer("/candidates/0/content/parts").and_then(Value::as_array).map(|parts| parts.iter().filter_map(|part| part.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("")).unwrap_or_default();
    if text.is_empty() { Err(NexoraError::InvalidProviderData("respons Gemini kosong".to_string())) } else { Ok(text) }
}

pub async fn chat(provider: &AiProvider, api_key: &str, messages: &[AiMessage], system_prompt: &str) -> Result<AiChatOutput> {
    let messages = clean_messages(messages)?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(60)).build()?;
    let base = validate_base_url(&provider.base_url)?;
    let system = if system_prompt.trim().is_empty() { "Kamu adalah asisten AI di NEXORA. Jawab ringkas, jujur, dan dalam Bahasa Indonesia bila pengguna memakai Bahasa Indonesia." } else { system_prompt.trim() };
    let text = match provider.kind.as_str() {
        "anthropic" => {
            let body = json!({ "model": provider.model, "max_tokens": 2048, "system": system, "messages": messages.iter().map(|m| json!({ "role": m.role, "content": m.content })).collect::<Vec<_>>() });
            let response = client.post(format!("{base}/v1/messages")).header("x-api-key", api_key).header("anthropic-version", "2023-06-01").json(&body).send().await?;
            let status = response.status(); let body_text = response.text().await?;
            if !status.is_success() { return Err(provider_error(status, &body_text)); }
            parse_anthropic_text(&serde_json::from_str::<Value>(&body_text)?)?
        }
        "gemini" => {
            let body = json!({ "systemInstruction": { "parts": [{ "text": system }] }, "contents": messages.iter().map(|m| json!({ "role": if m.role == "assistant" { "model" } else { "user" }, "parts": [{ "text": m.content }] })).collect::<Vec<_>>() });
            let response = client.post(format!("{base}/v1beta/models/{}:generateContent", provider.model)).header("x-goog-api-key", api_key).json(&body).send().await?;
            let status = response.status(); let body_text = response.text().await?;
            if !status.is_success() { return Err(provider_error(status, &body_text)); }
            parse_gemini_text(&serde_json::from_str::<Value>(&body_text)?)?
        }
        "openai_compatible" => {
            let mut body_messages = vec![json!({ "role": "system", "content": system })];
            body_messages.extend(messages.iter().map(|m| json!({ "role": m.role, "content": m.content })));
            let body = json!({ "model": provider.model, "messages": body_messages, "temperature": 0.7 });
            let mut request = client.post(format!("{base}/chat/completions")).json(&body);
            if !api_key.trim().is_empty() { request = request.bearer_auth(api_key); }
            let response = request.send().await?;
            let status = response.status(); let body_text = response.text().await?;
            if !status.is_success() { return Err(provider_error(status, &body_text)); }
            parse_openai_text(&serde_json::from_str::<Value>(&body_text)?)?
        }
        _ => return Err(NexoraError::Validation("jenis provider AI tidak didukung".to_string())),
    };
    Ok(AiChatOutput { text, provider_name: provider.name.clone(), model: provider.model.clone() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_provider_responses() {
        assert_eq!(parse_openai_text(&json!({ "choices": [{ "message": { "content": "halo" } }] })).unwrap(), "halo");
        assert_eq!(parse_anthropic_text(&json!({ "content": [{ "type": "text", "text": "claude" }] })).unwrap(), "claude");
        assert_eq!(parse_gemini_text(&json!({ "candidates": [{ "content": { "parts": [{ "text": "gemini" }] } }] })).unwrap(), "gemini");
    }

    #[test]
    fn validates_base_url() {
        assert!(validate_base_url("https://api.openai.com/v1").is_ok());
        assert!(validate_base_url("http://127.0.0.1:11434/v1").is_ok());
        assert!(validate_base_url("http://example.com/v1").is_err());
    }
}
