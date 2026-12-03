use crate::models::EarthquakeRecord;
use crate::{NexoraError, Result};
use chrono::Utc;
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;
use uuid::Uuid;

pub const BMKG_LATEST: &str = "https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json";
pub const BMKG_RECENT_M5: &str = "https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json";
pub const BMKG_FELT: &str = "https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json";

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(|v| match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    })
}

fn parse_number(raw: Option<String>) -> Option<f64> {
    raw.and_then(|s| s.replace(',', ".").split_whitespace().next().and_then(|part| part.parse::<f64>().ok()))
}

fn parse_lat_lon(item: &Value) -> (Option<f64>, Option<f64>, String) {
    if let Some(coords) = text(item, "Coordinates") {
        let parts: Vec<&str> = coords.split(',').collect();
        if parts.len() == 2 {
            return (parts[0].trim().parse().ok(), parts[1].trim().parse().ok(), coords);
        }
    }
    let lat_raw = text(item, "Lintang").unwrap_or_default();
    let lon_raw = text(item, "Bujur").unwrap_or_default();
    let lat = parse_number(Some(lat_raw.clone())).map(|v| if lat_raw.contains("LS") { -v.abs() } else { v.abs() });
    let lon = parse_number(Some(lon_raw.clone())).map(|v| if lon_raw.contains("BB") { -v.abs() } else { v.abs() });
    (lat, lon, format!("{lat_raw}, {lon_raw}"))
}

pub fn parse_bmkg_payload(value: &Value, source: &str) -> Result<(Vec<EarthquakeRecord>, HashMap<String, String>)> {
    let gempa = value.get("Infogempa").and_then(|v| v.get("gempa")).ok_or_else(|| NexoraError::InvalidProviderData("BMKG payload missing Infogempa.gempa".to_string()))?;
    let items: Vec<Value> = match gempa {
        Value::Array(rows) => rows.clone(),
        Value::Object(_) => vec![gempa.clone()],
        _ => return Err(NexoraError::InvalidProviderData("BMKG gempa field has unsupported shape".to_string())),
    };
    let fetched_at = Utc::now().to_rfc3339();
    let mut records = Vec::new();
    let mut raw_by_key = HashMap::new();
    for item in items {
        let occurred_at = text(&item, "DateTime").or_else(|| {
            let date = text(&item, "Tanggal")?;
            let time = text(&item, "Jam")?;
            Some(format!("{date} {time}"))
        }).unwrap_or_else(|| fetched_at.clone());
        let location = text(&item, "Wilayah").unwrap_or_else(|| "Lokasi tidak tersedia".to_string());
        let magnitude = parse_number(text(&item, "Magnitude"));
        let depth_km = parse_number(text(&item, "Kedalaman"));
        let (latitude, longitude, coordinates) = parse_lat_lon(&item);
        let event_key = format!("{}|{}|{}|{}", occurred_at, coordinates, magnitude.map(|v| v.to_string()).unwrap_or_default(), location);
        raw_by_key.insert(event_key.clone(), item.to_string());
        records.push(EarthquakeRecord {
            id: Uuid::new_v4().to_string(),
            source: source.to_string(),
            event_key,
            occurred_at,
            magnitude,
            depth_km,
            latitude,
            longitude,
            location,
            coordinates,
            potential: text(&item, "Potensi"),
            felt: text(&item, "Dirasakan"),
            shakemap: text(&item, "Shakemap"),
            fetched_at: fetched_at.clone(),
        });
    }
    Ok((records, raw_by_key))
}

async fn fetch_feed(url: &str, source: &str) -> Result<(Vec<EarthquakeRecord>, HashMap<String, String>)> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(12)).user_agent("NEXORA/0.1").build()?;
    let response = client.get(url).send().await?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(NexoraError::RateLimited("BMKG returned HTTP 429".to_string()));
    }
    if !response.status().is_success() {
        return Err(NexoraError::Network(format!("BMKG returned HTTP {}", response.status())));
    }
    let value = response.json::<Value>().await?;
    parse_bmkg_payload(&value, source)
}

pub async fn fetch_all_bmkg() -> Result<(Vec<EarthquakeRecord>, HashMap<String, String>, Vec<String>)> {
    let feeds = [(BMKG_LATEST, "BMKG autogempa"), (BMKG_RECENT_M5, "BMKG gempaterkini"), (BMKG_FELT, "BMKG gempadirasakan")];
    let mut all_records = Vec::new();
    let mut raw = HashMap::new();
    let mut errors = Vec::new();
    for (url, source) in feeds {
        match fetch_feed(url, source).await {
            Ok((records, feed_raw)) => {
                all_records.extend(records);
                raw.extend(feed_raw);
            }
            Err(err) => errors.push(format!("{source}: {err}")),
        }
    }
    if all_records.is_empty() && !errors.is_empty() {
        return Err(NexoraError::Network(errors.join("; ")));
    }
    Ok((all_records, raw, errors))
}

pub fn distance_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let earth_radius_km = 6371.0;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lon = (lon2 - lon1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2) + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lon / 2.0).sin().powi(2);
    2.0 * earth_radius_km * a.sqrt().asin()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bmkg_latest_shape() {
        let payload = serde_json::json!({"Infogempa":{"gempa":{"Tanggal":"03 Des 2026","Jam":"20:00:00 WIB","DateTime":"2026-12-03T13:00:00+00:00","Coordinates":"-6.20,106.80","Magnitude":"5.1","Kedalaman":"10 km","Wilayah":"Jakarta","Potensi":"Tidak berpotensi tsunami","Shakemap":"20261203200000.mmi.jpg"}}});
        let (records, _) = parse_bmkg_payload(&payload, "BMKG autogempa").unwrap();
        assert_eq!(records[0].magnitude, Some(5.1));
        assert_eq!(records[0].latitude, Some(-6.2));
        assert!(distance_km(-6.2, 106.8, -6.9, 107.6) > 50.0);
    }
}
