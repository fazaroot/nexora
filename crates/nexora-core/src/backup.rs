use crate::vault;
use crate::{NexoraError, Result};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct BackupEnvelope {
    format: String,
    version: u32,
    salt: String,
    payload: String,
}

pub fn encrypt_backup(password: &str, sqlite_bytes: &[u8]) -> Result<Vec<u8>> {
    if password.trim().len() < 8 {
        return Err(NexoraError::Validation("backup password must be at least 8 characters".to_string()));
    }
    if !sqlite_bytes.starts_with(b"SQLite format 3\0") {
        return Err(NexoraError::Validation("backup source is not a SQLite database".to_string()));
    }
    let (salt, key) = vault::derive_new_key(password)?;
    let envelope = BackupEnvelope {
        format: "nexora-backup".to_string(),
        version: 1,
        salt,
        payload: vault::encrypt_bytes_with_key(&key, sqlite_bytes)?,
    };
    Ok(serde_json::to_vec(&envelope)?)
}

pub fn decrypt_backup(password: &str, archive: &[u8]) -> Result<Vec<u8>> {
    let envelope: BackupEnvelope = serde_json::from_slice(archive).map_err(|err| NexoraError::Validation(format!("invalid .nexora backup: {err}")))?;
    if envelope.format != "nexora-backup" || envelope.version != 1 {
        return Err(NexoraError::Validation("unsupported .nexora backup format".to_string()));
    }
    let key = vault::derive_key(password, &envelope.salt)?;
    let bytes = vault::decrypt_bytes_with_key(&key, &envelope.payload)?;
    if !bytes.starts_with(b"SQLite format 3\0") {
        return Err(NexoraError::Validation("decrypted backup is not a SQLite database".to_string()));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_backup_roundtrip_and_wrong_password_fails() {
        let sqlite = b"SQLite format 3\0nexora-test-db";
        let archive = encrypt_backup("backup-password", sqlite).unwrap();
        assert_eq!(decrypt_backup("backup-password", &archive).unwrap(), sqlite);
        assert!(decrypt_backup("wrong-password", &archive).is_err());
    }
}
