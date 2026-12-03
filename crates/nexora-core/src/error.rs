use thiserror::Error;

pub type Result<T> = std::result::Result<T, NexoraError>;

#[derive(Debug, Error)]
pub enum NexoraError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("network error: {0}")]
    Network(String),
    #[error("provider rate limited: {0}")]
    RateLimited(String),
    #[error("provider returned invalid data: {0}")]
    InvalidProviderData(String),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("vault error: {0}")]
    Vault(String),
    #[error("ssh error: {0}")]
    Ssh(String),
    #[error("host key unknown: {fingerprint}")]
    HostKeyUnknown { fingerprint: String },
    #[error("host key changed: expected {expected}, got {actual}")]
    HostKeyChanged { expected: String, actual: String },
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

impl From<reqwest::Error> for NexoraError {
    fn from(value: reqwest::Error) -> Self {
        if value.status() == Some(reqwest::StatusCode::TOO_MANY_REQUESTS) {
            Self::RateLimited(value.to_string())
        } else {
            Self::Network(value.to_string())
        }
    }
}
