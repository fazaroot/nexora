use crate::{NexoraError, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub const BINANCE_BASE: &str = "https://data-api.binance.vision";
pub const COINGECKO_BASE: &str = "https://api.coingecko.com/api/v3";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Ticker24h {
    pub symbol: String,
    pub price: f64,
    pub change_percent_24h: f64,
    pub high_24h: f64,
    pub low_24h: f64,
    pub volume_24h: f64,
    pub quote_volume_24h: f64,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Kline {
    pub open_time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
    pub close_time: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlobalMarket {
    pub total_market_cap_usd: Option<f64>,
    pub total_volume_usd: Option<f64>,
    pub market_cap_change_24h_percent: Option<f64>,
    pub btc_dominance_percent: Option<f64>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarketCapAsset {
    pub id: String,
    pub symbol: String,
    pub name: String,
    pub price_usd: Option<f64>,
    pub market_cap_usd: Option<f64>,
    pub volume_24h_usd: Option<f64>,
    pub change_percent_24h: Option<f64>,
    pub source: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndicatorSet {
    pub sma_20: Option<f64>,
    pub ema_20: Option<f64>,
    pub rsi_14: Option<f64>,
    pub macd: Option<f64>,
    pub macd_signal: Option<f64>,
    pub bollinger_upper: Option<f64>,
    pub bollinger_middle: Option<f64>,
    pub bollinger_lower: Option<f64>,
    pub atr_14: Option<f64>,
    pub calculated: bool,
}

pub fn normalize_symbol(input: &str) -> Result<String> {
    let cleaned = input.trim().to_uppercase().replace(['-', '/', '_'], "");
    if cleaned.is_empty() || !cleaned.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(NexoraError::Validation("symbol must contain letters and numbers".to_string()));
    }
    if cleaned.ends_with("USDT") {
        Ok(cleaned)
    } else if (cleaned.ends_with("BTC") || cleaned.ends_with("ETH") || cleaned.ends_with("USD")) && cleaned.len() > 3 {
        Ok(cleaned)
    } else {
        Ok(format!("{cleaned}USDT"))
    }
}

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder().timeout(Duration::from_secs(12)).user_agent("NEXORA/0.1").build()?)
}

async fn get_json(url: String) -> Result<Value> {
    let response = client()?.get(&url).send().await?;
    let status = response.status();
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(NexoraError::RateLimited(format!("{url} returned HTTP 429")));
    }
    if !status.is_success() {
        return Err(NexoraError::Network(format!("{url} returned HTTP {status}")));
    }
    Ok(response.json::<Value>().await?)
}

fn parse_f64(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.parse::<f64>().ok(),
        _ => None,
    }
}

pub fn parse_binance_ticker(value: &Value) -> Result<Ticker24h> {
    let symbol = value.get("symbol").and_then(Value::as_str).ok_or_else(|| NexoraError::InvalidProviderData("ticker missing symbol".to_string()))?;
    let price = value.get("lastPrice").and_then(parse_f64).ok_or_else(|| NexoraError::InvalidProviderData("ticker missing lastPrice".to_string()))?;
    Ok(Ticker24h {
        symbol: symbol.to_string(),
        price,
        change_percent_24h: value.get("priceChangePercent").and_then(parse_f64).unwrap_or(0.0),
        high_24h: value.get("highPrice").and_then(parse_f64).unwrap_or(price),
        low_24h: value.get("lowPrice").and_then(parse_f64).unwrap_or(price),
        volume_24h: value.get("volume").and_then(parse_f64).unwrap_or(0.0),
        quote_volume_24h: value.get("quoteVolume").and_then(parse_f64).unwrap_or(0.0),
        source: "Binance public market data".to_string(),
        fetched_at: Utc::now().to_rfc3339(),
    })
}

pub async fn fetch_ticker(symbol: &str) -> Result<Ticker24h> {
    let symbol = normalize_symbol(symbol)?;
    let value = get_json(format!("{BINANCE_BASE}/api/v3/ticker/24hr?symbol={symbol}")).await?;
    parse_binance_ticker(&value)
}

pub fn parse_binance_klines(value: &Value) -> Result<Vec<Kline>> {
    let rows = value.as_array().ok_or_else(|| NexoraError::InvalidProviderData("klines response is not an array".to_string()))?;
    let mut klines = Vec::new();
    for row in rows {
        let cells = row.as_array().ok_or_else(|| NexoraError::InvalidProviderData("kline row is not an array".to_string()))?;
        if cells.len() < 7 { continue; }
        klines.push(Kline {
            open_time: cells[0].as_i64().unwrap_or(0),
            open: parse_f64(&cells[1]).unwrap_or(0.0),
            high: parse_f64(&cells[2]).unwrap_or(0.0),
            low: parse_f64(&cells[3]).unwrap_or(0.0),
            close: parse_f64(&cells[4]).unwrap_or(0.0),
            volume: parse_f64(&cells[5]).unwrap_or(0.0),
            close_time: cells[6].as_i64().unwrap_or(0),
        });
    }
    Ok(klines)
}

pub async fn fetch_klines(symbol: &str, interval: &str, limit: u32) -> Result<Vec<Kline>> {
    let symbol = normalize_symbol(symbol)?;
    let allowed = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];
    if !allowed.contains(&interval) { return Err(NexoraError::Validation("unsupported kline interval".to_string())); }
    let limit = limit.clamp(10, 500);
    let value = get_json(format!("{BINANCE_BASE}/api/v3/klines?symbol={symbol}&interval={interval}&limit={limit}")).await?;
    parse_binance_klines(&value)
}

pub fn parse_coingecko_global(value: &Value) -> GlobalMarket {
    let data = value.get("data").unwrap_or(&Value::Null);
    GlobalMarket {
        total_market_cap_usd: data.get("total_market_cap").and_then(|v| v.get("usd")).and_then(parse_f64),
        total_volume_usd: data.get("total_volume").and_then(|v| v.get("usd")).and_then(parse_f64),
        market_cap_change_24h_percent: data.get("market_cap_change_percentage_24h_usd").and_then(parse_f64),
        btc_dominance_percent: data.get("market_cap_percentage").and_then(|v| v.get("btc")).and_then(parse_f64),
        source: "CoinGecko public API".to_string(),
        fetched_at: Utc::now().to_rfc3339(),
    }
}

pub async fn fetch_global_market() -> Result<GlobalMarket> {
    let value = get_json(format!("{COINGECKO_BASE}/global")).await?;
    Ok(parse_coingecko_global(&value))
}

pub fn parse_coingecko_markets(value: &Value) -> Vec<MarketCapAsset> {
    let fetched_at = Utc::now().to_rfc3339();
    value.as_array().map(|rows| rows.iter().filter_map(|row| {
        Some(MarketCapAsset {
            id: row.get("id")?.as_str()?.to_string(),
            symbol: row.get("symbol")?.as_str()?.to_uppercase(),
            name: row.get("name")?.as_str()?.to_string(),
            price_usd: row.get("current_price").and_then(parse_f64),
            market_cap_usd: row.get("market_cap").and_then(parse_f64),
            volume_24h_usd: row.get("total_volume").and_then(parse_f64),
            change_percent_24h: row.get("price_change_percentage_24h").and_then(parse_f64),
            source: "CoinGecko public API".to_string(),
            fetched_at: fetched_at.clone(),
        })
    }).collect()).unwrap_or_default()
}

pub async fn fetch_market_caps() -> Result<Vec<MarketCapAsset>> {
    let value = get_json(format!("{COINGECKO_BASE}/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana&order=market_cap_desc&per_page=10&page=1&sparkline=false")).await?;
    Ok(parse_coingecko_markets(&value))
}

pub fn sma(values: &[f64], period: usize) -> Option<f64> {
    if period == 0 || values.len() < period { return None; }
    let slice = &values[values.len() - period..];
    Some(slice.iter().sum::<f64>() / period as f64)
}

pub fn ema(values: &[f64], period: usize) -> Option<f64> {
    if period == 0 || values.len() < period { return None; }
    let multiplier = 2.0 / (period as f64 + 1.0);
    let mut current = sma(&values[..period], period)?;
    for value in &values[period..] {
        current = (*value - current) * multiplier + current;
    }
    Some(current)
}

pub fn rsi(values: &[f64], period: usize) -> Option<f64> {
    if values.len() <= period { return None; }
    let mut gains = 0.0;
    let mut losses = 0.0;
    for window in values.windows(2).take(period) {
        let change = window[1] - window[0];
        if change >= 0.0 { gains += change; } else { losses -= change; }
    }
    let mut avg_gain = gains / period as f64;
    let mut avg_loss = losses / period as f64;
    for window in values.windows(2).skip(period) {
        let change = window[1] - window[0];
        let gain = if change > 0.0 { change } else { 0.0 };
        let loss = if change < 0.0 { -change } else { 0.0 };
        avg_gain = ((avg_gain * (period as f64 - 1.0)) + gain) / period as f64;
        avg_loss = ((avg_loss * (period as f64 - 1.0)) + loss) / period as f64;
    }
    if avg_loss == 0.0 { return Some(100.0); }
    let rs = avg_gain / avg_loss;
    Some(100.0 - (100.0 / (1.0 + rs)))
}

fn ema_series(values: &[f64], period: usize) -> Vec<f64> {
    if values.len() < period { return Vec::new(); }
    let multiplier = 2.0 / (period as f64 + 1.0);
    let mut current = values[..period].iter().sum::<f64>() / period as f64;
    let mut series = vec![current];
    for value in &values[period..] {
        current = (*value - current) * multiplier + current;
        series.push(current);
    }
    series
}

pub fn indicators(klines: &[Kline]) -> IndicatorSet {
    let closes: Vec<f64> = klines.iter().map(|k| k.close).collect();
    let sma20 = sma(&closes, 20);
    let (upper, lower) = if closes.len() >= 20 {
        let slice = &closes[closes.len() - 20..];
        let mean = sma20.unwrap_or(0.0);
        let variance = slice.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / 20.0;
        let stddev = variance.sqrt();
        (Some(mean + 2.0 * stddev), Some(mean - 2.0 * stddev))
    } else { (None, None) };
    let ema12 = ema_series(&closes, 12);
    let ema26 = ema_series(&closes, 26);
    let macd_series: Vec<f64> = if ema12.len() >= ema26.len() && !ema26.is_empty() {
        ema12[ema12.len() - ema26.len()..].iter().zip(ema26.iter()).map(|(a, b)| a - b).collect()
    } else { Vec::new() };
    let atr = if klines.len() > 14 {
        let mut ranges = Vec::new();
        for window in klines.windows(2) {
            let prev_close = window[0].close;
            let high = window[1].high;
            let low = window[1].low;
            ranges.push((high - low).max((high - prev_close).abs()).max((low - prev_close).abs()));
        }
        sma(&ranges, 14)
    } else { None };
    IndicatorSet {
        sma_20: sma20,
        ema_20: ema(&closes, 20),
        rsi_14: rsi(&closes, 14),
        macd: macd_series.last().copied(),
        macd_signal: ema(&macd_series, 9),
        bollinger_upper: upper,
        bollinger_middle: sma20,
        bollinger_lower: lower,
        atr_14: atr,
        calculated: true,
    }
}

pub fn alert_triggered(kind: &str, threshold: f64, ticker: &Ticker24h) -> bool {
    match kind {
        "above" => ticker.price > threshold,
        "below" => ticker.price < threshold,
        "percent_move" => ticker.change_percent_24h.abs() >= threshold.abs(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_binance_payloads_and_indicators() {
        let ticker = parse_binance_ticker(&serde_json::json!({"symbol":"BTCUSDT","lastPrice":"100.5","priceChangePercent":"2.5","highPrice":"110","lowPrice":"90","volume":"12","quoteVolume":"1200"})).unwrap();
        assert_eq!(ticker.price, 100.5);
        let klines = parse_binance_klines(&serde_json::json!([[1,"100","110","90","105","12",2]])).unwrap();
        assert_eq!(klines[0].close, 105.0);
        let values: Vec<f64> = (1..=30).map(|v| v as f64).collect();
        assert_eq!(sma(&values, 5), Some(28.0));
        assert!(ema(&values, 5).unwrap() > 25.0);
        assert_eq!(normalize_symbol("btc").unwrap(), "BTCUSDT");
    }
}
