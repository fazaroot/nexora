use crate::{NexoraError, Result};
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct WeatherSummary {
    pub location: String,
    pub description: String,
    pub temperature_c: Option<f64>,
    pub humidity_percent: Option<f64>,
    pub wind_kmh: Option<f64>,
    pub source: String,
    pub fetched_at: String,
}

pub fn parse_bmkg_weather(value: &Value) -> WeatherSummary {
    let location = value.pointer("/data/0/lokasi/desa")
        .and_then(Value::as_str)
        .or_else(|| value.pointer("/data/0/lokasi/kecamatan").and_then(Value::as_str))
        .or_else(|| value.pointer("/lokasi/desa").and_then(Value::as_str))
        .unwrap_or("Lokasi BMKG")
        .to_string();
    let first = value.pointer("/data/0/cuaca/0/0").unwrap_or(&Value::Null);
    let number = |key: &str| first.get(key).and_then(|v| match v { Value::Number(n) => n.as_f64(), Value::String(s) => s.parse().ok(), _ => None });
    WeatherSummary {
        location,
        description: first.get("weather_desc").and_then(Value::as_str).unwrap_or("Prakiraan BMKG tersedia").to_string(),
        temperature_c: number("t"),
        humidity_percent: number("hu"),
        wind_kmh: number("ws"),
        source: "BMKG".to_string(),
        fetched_at: Utc::now().to_rfc3339(),
    }
}

pub async fn fetch_bmkg_weather(adm4: &str) -> Result<WeatherSummary> {
    let adm4 = adm4.trim();
    if adm4.is_empty() || !adm4.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err(NexoraError::Validation("BMKG adm4 code is required".to_string()));
    }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(12)).user_agent("NEXORA/0.1").build()?;
    let url = format!("https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4={adm4}");
    let response = client.get(&url).send().await?;
    if !response.status().is_success() {
        return Err(NexoraError::Network(format!("BMKG weather returned HTTP {}", response.status())));
    }
    let value = response.json::<Value>().await?;
    Ok(parse_bmkg_weather(&value))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_weather_summary() {
        let value = serde_json::json!({"data":[{"lokasi":{"desa":"Contoh"},"cuaca":[[{"weather_desc":"Cerah","t":30,"hu":70,"ws":8}]]}]});
        let summary = parse_bmkg_weather(&value);
        assert_eq!(summary.temperature_c, Some(30.0));
        assert_eq!(summary.location, "Contoh");
    }
}
