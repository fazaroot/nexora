use crate::{NexoraError, Result};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};

pub const VERIFIER_PLAINTEXT: &str = "nexora-vault-v1";

#[derive(Serialize, Deserialize)]
struct EncryptedBlob {
    nonce: String,
    ciphertext: String,
}

pub fn derive_new_key(passphrase: &str) -> Result<(String, [u8; 32])> {
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let key = derive_key_bytes(passphrase, &salt)?;
    Ok((STANDARD.encode(salt), key))
}

pub fn derive_key(passphrase: &str, salt_b64: &str) -> Result<[u8; 32]> {
    let salt = STANDARD.decode(salt_b64).map_err(|err| NexoraError::Vault(err.to_string()))?;
    derive_key_bytes(passphrase, &salt)
}

fn derive_key_bytes(passphrase: &str, salt: &[u8]) -> Result<[u8; 32]> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|err| NexoraError::Vault(err.to_string()))?;
    Ok(key)
}

pub fn encrypt_bytes_with_key(key: &[u8; 32], plaintext: &[u8]) -> Result<String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|err| NexoraError::Vault(err.to_string()))?;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plaintext)
        .map_err(|err| NexoraError::Vault(err.to_string()))?;
    let blob = EncryptedBlob { nonce: STANDARD.encode(nonce_bytes), ciphertext: STANDARD.encode(ciphertext) };
    Ok(serde_json::to_string(&blob)?)
}

pub fn decrypt_bytes_with_key(key: &[u8; 32], blob_json: &str) -> Result<Vec<u8>> {
    let blob: EncryptedBlob = serde_json::from_str(blob_json)?;
    let nonce = STANDARD.decode(blob.nonce).map_err(|err| NexoraError::Vault(err.to_string()))?;
    let ciphertext = STANDARD.decode(blob.ciphertext).map_err(|err| NexoraError::Vault(err.to_string()))?;
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|err| NexoraError::Vault(err.to_string()))?;
    cipher
        .decrypt(Nonce::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|err| NexoraError::Vault(err.to_string()))
}

pub fn encrypt_with_key(key: &[u8; 32], plaintext: &str) -> Result<String> {
    encrypt_bytes_with_key(key, plaintext.as_bytes())
}

pub fn decrypt_with_key(key: &[u8; 32], blob_json: &str) -> Result<String> {
    String::from_utf8(decrypt_bytes_with_key(key, blob_json)?).map_err(|err| NexoraError::Vault(err.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_roundtrip_and_wrong_key_fails() {
        let (salt, key) = derive_new_key("passphrase-123").unwrap();
        let blob = encrypt_with_key(&key, "secret").unwrap();
        assert_eq!(decrypt_with_key(&key, &blob).unwrap(), "secret");
        let wrong = derive_key("wrong-passphrase", &salt).unwrap();
        assert!(decrypt_with_key(&wrong, &blob).is_err());
    }
}
