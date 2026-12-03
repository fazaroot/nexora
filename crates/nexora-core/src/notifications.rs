use sha2::{Digest, Sha256};

pub fn dedupe_key(category: &str, source: &str, external_id: Option<&str>, title: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(category.as_bytes());
    hasher.update(b"|");
    hasher.update(source.as_bytes());
    hasher.update(b"|");
    hasher.update(external_id.unwrap_or(title).as_bytes());
    format!("{:x}", hasher.finalize())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dedupe_key_is_stable_for_same_event() {
        assert_eq!(dedupe_key("earthquake", "BMKG", Some("abc"), "Gempa"), dedupe_key("earthquake", "BMKG", Some("abc"), "Other title"));
        assert_ne!(dedupe_key("earthquake", "BMKG", Some("abc"), "Gempa"), dedupe_key("earthquake", "BMKG", Some("def"), "Gempa"));
    }
}
