# Security Model

## SSH

- Host-key verification is on by default.
- SSH auth methods are password, private key, or none. None sends no password/key and only works when the server explicitly allows SSH none authentication for that username; it does not bypass host-key verification.
- First contact returns the server fingerprint for explicit user confirmation.
- A changed fingerprint is blocked and recorded in connection history.
- Monitoring commands are fixed read-only commands chosen by NEXORA, not arbitrary frontend-supplied shell strings.
- Interactive terminal input is user-driven. Lines matching destructive patterns require confirmation before they are sent.
- SFTP list/download/upload uses the same verified SSH connection. Downloads and uploads are limited to 25 MB and local files must stay inside allowed HP Ini roots.
- Cron saving sends the new crontab through base64 to avoid shell quoting issues and first copies any existing crontab to a timestamped backup in the server home directory.

## Secrets

- VPS passwords and private keys are accepted through secure input fields and passed only to the Rust command that needs them.
- Saved secrets are encrypted with AES-256-GCM using a key derived from the user's vault passphrase with Argon2id.
- Optional biometric unlock stores only a Keystore-wrapped copy of the vault key: Android Keystore holds the wrapping AES key, BiometricPrompt with a CryptoObject is required to unwrap it, and the passphrase remains the fallback if biometrics change or become unavailable.
- SQLite stores only encrypted secret blobs, salt/nonce metadata, and non-secret profile fields.
- Logs and activity records must not include passwords, private keys, or full secret material.

## Provider data

- Provider responses are parsed defensively. Missing fields become unavailable states.
- Stale cache data is labeled with its fetch time.
- Earthquake notifications are deduped by event identity and described as newly published BMKG information, not guaranteed warnings.

## Known hardening gaps

- Android Keystore biometric unlock is implemented in v0.1.5 but still requires POCO M6 verification for prompt behavior, enrollment invalidation, and HyperOS lifecycle behavior before it is claimed as device-proven.
- Alarm PINs are stored as a salted SHA-256 hash in local settings, never as plaintext. The ringing alarm stop action verifies the PIN before marking the alarm fired.
- Port Scan is a TCP connect scan for hosts the user owns or is authorized to test; it does not bundle or execute the nmap binary.
- Full `.nexora` backups are encrypted with a user backup password, but the archive still contains the encrypted vault blobs from SQLite; protect the backup password and file.
- AI provider API keys are encrypted with the same vault key as VPS secrets and are not returned to the frontend after saving. Saving or using a key requires the vault to be unlocked; chat text is sent only to the provider endpoint the user configured.
- Client error logs, Android crash stack traces, Android process-exit history, and navigation breadcrumbs are stored locally, capped, and clearable from the Log Error page. They are intended for diagnosis and should be reviewed before sharing because stack traces can contain page context.
- Anti Fake GPS reads the device's last known location only after Android location permission is granted, shows the result inside NEXORA, and does not upload coordinates. Android package visibility can limit the visible mock-location app list.

## Local phone mode

- The HP Ini panel reads OS/RAM/storage data from Android-visible sources such as build properties, `/proc`, and `statvfs`.
- Directory operations are limited to app-owned roots; shared storage is read-only in NEXORA because Android scoped storage may restrict access.
- Local CLI commands run in the app sandbox with a timeout and destructive-command confirmation. This is not root access and cannot read other apps' private data.
- Exact reminder alarms while the app is killed depend on Android/HyperOS background policy and require device testing.
