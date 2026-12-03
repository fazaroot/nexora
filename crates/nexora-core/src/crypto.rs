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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TradePlanInput {
    pub mode: String,
    pub side: String,
    pub margin_usdt: f64,
    pub entry_price: f64,
    pub current_price: f64,
    pub take_profit_price: Option<f64>,
    pub stop_loss_price: Option<f64>,
    pub leverage: f64,
    pub fee_percent: f64,
    pub maintenance_margin_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TradePlanOutput {
    pub quantity: f64,
    pub notional_usdt: f64,
    pub pnl_current_usdt: f64,
    pub pnl_tp_usdt: Option<f64>,
    pub pnl_sl_usdt: Option<f64>,
    pub roi_current_percent: f64,
    pub roi_tp_percent: Option<f64>,
    pub roi_sl_percent: Option<f64>,
    pub risk_reward: Option<f64>,
    pub break_even_price: f64,
    pub liquidation_price: Option<f64>,
    pub fee_estimate_usdt: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PositionSizeInput {
    pub account_balance_usdt: f64,
    pub risk_percent: f64,
    pub entry_price: f64,
    pub stop_loss_price: f64,
    pub leverage: f64,
    pub fee_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PositionSizeOutput {
    pub risk_usdt: f64,
    pub quantity: f64,
    pub notional_usdt: f64,
    pub margin_required_usdt: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LadderInput {
    pub side: String,
    pub total_margin_usdt: f64,
    pub start_price: f64,
    pub steps: usize,
    pub spacing_percent: f64,
    pub leverage: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LadderEntry {
    pub price: f64,
    pub margin_usdt: f64,
    pub quantity: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LadderOutput {
    pub entries: Vec<LadderEntry>,
    pub average_entry_price: f64,
    pub total_quantity: f64,
    pub total_notional_usdt: f64,
}

fn positive(value: f64, label: &str) -> Result<f64> {
    if value.is_finite() && value > 0.0 { Ok(value) } else { Err(NexoraError::Validation(format!("{label} must be positive"))) }
}

fn direction(side: &str) -> Result<f64> {
    match side {
        "long" => Ok(1.0),
        "short" => Ok(-1.0),
        _ => Err(NexoraError::Validation("side must be long or short".to_string())),
    }
}

pub fn trade_plan(input: TradePlanInput) -> Result<TradePlanOutput> {
    let margin = positive(input.margin_usdt, "margin")?;
    let entry = positive(input.entry_price, "entry price")?;
    let current = positive(input.current_price, "current price")?;
    let dir = direction(&input.side)?;
    let leverage = if input.mode == "spot" { 1.0 } else if input.mode == "futures" { input.leverage.clamp(1.0, 125.0) } else { return Err(NexoraError::Validation("mode must be spot or futures".to_string())); };
    if input.mode == "spot" && input.side == "short" { return Err(NexoraError::Validation("spot short simulation is not supported; use futures".to_string())); }
    let fee = (input.fee_percent.max(0.0) / 100.0).min(0.1);
    let notional = margin * leverage;
    let quantity = notional / entry;
    let pnl_at = |price: f64| dir * (price - entry) * quantity - (notional * fee + quantity * price * fee);
    let pnl_current = pnl_at(current);
    let pnl_tp = input.take_profit_price.filter(|v| *v > 0.0).map(pnl_at);
    let pnl_sl = input.stop_loss_price.filter(|v| *v > 0.0).map(pnl_at);
    let roi = |pnl: f64| pnl / margin * 100.0;
    let risk_reward = match (pnl_tp, pnl_sl) {
        (Some(tp), Some(sl)) if sl < 0.0 => Some(tp / sl.abs()),
        _ => None,
    };
    let break_even_price = if dir > 0.0 { entry * (1.0 + fee) / (1.0 - fee).max(0.000001) } else { entry * (1.0 - fee) / (1.0 + fee) };
    let liquidation_price = if input.mode == "futures" {
        let mmr = (input.maintenance_margin_percent.max(0.0) / 100.0).min(0.5);
        let price = if dir > 0.0 { entry * (1.0 - 1.0 / leverage + mmr) } else { entry * (1.0 + 1.0 / leverage - mmr) };
        if price > 0.0 { Some(price) } else { None }
    } else { None };
    Ok(TradePlanOutput {
        quantity,
        notional_usdt: notional,
        pnl_current_usdt: pnl_current,
        pnl_tp_usdt: pnl_tp,
        pnl_sl_usdt: pnl_sl,
        roi_current_percent: roi(pnl_current),
        roi_tp_percent: pnl_tp.map(roi),
        roi_sl_percent: pnl_sl.map(roi),
        risk_reward,
        break_even_price,
        liquidation_price,
        fee_estimate_usdt: notional * fee + quantity * current * fee,
    })
}

pub fn position_size(input: PositionSizeInput) -> Result<PositionSizeOutput> {
    let balance = positive(input.account_balance_usdt, "account balance")?;
    let entry = positive(input.entry_price, "entry price")?;
    let stop = positive(input.stop_loss_price, "stop loss price")?;
    if (entry - stop).abs() < f64::EPSILON { return Err(NexoraError::Validation("entry and stop loss must differ".to_string())); }
    let risk = balance * (input.risk_percent.max(0.0) / 100.0);
    let fee = (input.fee_percent.max(0.0) / 100.0).min(0.1);
    let per_unit_risk = (entry - stop).abs() + (entry + stop) * fee;
    let quantity = risk / per_unit_risk;
    let notional = quantity * entry;
    let leverage = input.leverage.clamp(1.0, 125.0);
    Ok(PositionSizeOutput { risk_usdt: risk, quantity, notional_usdt: notional, margin_required_usdt: notional / leverage })
}

pub fn ladder_plan(input: LadderInput) -> Result<LadderOutput> {
    let total_margin = positive(input.total_margin_usdt, "total margin")?;
    let start = positive(input.start_price, "start price")?;
    let dir = direction(&input.side)?;
    let steps = input.steps.clamp(1, 20);
    let spacing = (input.spacing_percent.max(0.0) / 100.0).min(0.9);
    let leverage = input.leverage.clamp(1.0, 125.0);
    let margin_each = total_margin / steps as f64;
    let mut entries = Vec::new();
    let mut total_quantity = 0.0;
    let mut weighted = 0.0;
    for index in 0..steps {
        let factor = if dir > 0.0 { (1.0 - spacing).powi(index as i32) } else { (1.0 + spacing).powi(index as i32) };
        let price = start * factor;
        let quantity = margin_each * leverage / price;
        total_quantity += quantity;
        weighted += price * quantity;
        entries.push(LadderEntry { price, margin_usdt: margin_each, quantity });
    }
    Ok(LadderOutput {
        average_entry_price: if total_quantity > 0.0 { weighted / total_quantity } else { start },
        total_quantity,
        total_notional_usdt: total_margin * leverage,
        entries,
    })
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
    let allowed = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"];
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

    #[test]
    fn trade_calculators_are_consistent() {
        let plan = trade_plan(TradePlanInput { mode: "futures".into(), side: "long".into(), margin_usdt: 100.0, entry_price: 100.0, current_price: 110.0, take_profit_price: Some(120.0), stop_loss_price: Some(90.0), leverage: 10.0, fee_percent: 0.0, maintenance_margin_percent: 0.5 }).unwrap();
        assert_eq!(plan.quantity, 10.0);
        assert_eq!(plan.pnl_tp_usdt, Some(200.0));
        assert_eq!(plan.pnl_sl_usdt, Some(-100.0));
        assert_eq!(plan.risk_reward, Some(2.0));
        assert!((plan.liquidation_price.unwrap() - 90.5).abs() < 0.0001);
        let size = position_size(PositionSizeInput { account_balance_usdt: 1000.0, risk_percent: 1.0, entry_price: 100.0, stop_loss_price: 90.0, leverage: 10.0, fee_percent: 0.0 }).unwrap();
        assert_eq!(size.quantity, 1.0);
        assert_eq!(size.margin_required_usdt, 10.0);
        let ladder = ladder_plan(LadderInput { side: "long".into(), total_margin_usdt: 300.0, start_price: 100.0, steps: 3, spacing_percent: 10.0, leverage: 1.0 }).unwrap();
        assert_eq!(ladder.entries.len(), 3);
        assert!(ladder.average_entry_price < 100.0 && ladder.average_entry_price > 89.0);
    }
}
