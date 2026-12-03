use crate::{NexoraError, Result};
use chrono::{DateTime, TimeZone, Utc};
use chrono_tz::Tz;
use serde::Serialize;
use std::str::FromStr;

#[derive(Debug, Serialize)]
pub struct ConvertedTime {
    pub timezone: String,
    pub local: String,
    pub utc: String,
    pub offset: String,
}

pub fn validate_timezone(timezone: &str) -> Result<Tz> {
    Tz::from_str(timezone).map_err(|_| NexoraError::Validation(format!("unknown timezone {timezone}")))
}

pub fn convert_time(timestamp_seconds: i64, timezone: &str) -> Result<ConvertedTime> {
    let tz = validate_timezone(timezone)?;
    let utc = Utc.timestamp_opt(timestamp_seconds, 0).single().ok_or_else(|| NexoraError::Validation("invalid timestamp".to_string()))?;
    let local: DateTime<Tz> = utc.with_timezone(&tz);
    Ok(ConvertedTime {
        timezone: timezone.to_string(),
        local: local.to_rfc3339(),
        utc: utc.to_rfc3339(),
        offset: local.format("%:z").to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timezone_conversion_uses_real_tz_data() {
        let converted = convert_time(0, "Asia/Jakarta").unwrap();
        assert_eq!(converted.offset, "+07:00");
        assert!(validate_timezone("Not/AZone").is_err());
    }
}
