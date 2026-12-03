# Security Model

## SSH

- Host-key verification is on by default.
- SSH auth methods are password, private key, or none. None sends no password/key and only works when the server explicitly allows SSH none authentication for that username; it does not bypass host-key verification.
- First contact returns the server fingerprint for explicit user confirmation.
- A changed fingerprint is blocked and recorded in connection history.
- Monitoring commands are fixed read-only commands chosen by NEXORA, not arbitrary frontend-supplied shell strings.
- Interactive terminal input is user-driven. Lines matching destructive patterns require confirmation before they are sent.

## Secrets

- VPS passwords and private keys are accepted through secure input fields and passed only to the Rust command that needs them.
- Saved secrets are encrypted with AES-256-GCM using a key derived from the user's vault passphrase with Argon2id.
- SQLite stores only encrypted secret blobs, salt/nonce metadata, and non-secret profile fields.
- Logs and activity records must not include passwords, private keys, or full secret material.

## Provider data

- Provider responses are parsed defensively. Missing fields become unavailable states.
- Stale cache data is labeled with its fetch time.
- Earthquake notifications are deduped by event identity and described as newly published BMKG information, not guaranteed warnings.

## Known hardening gaps

- Android Keystore wrapping for the vault key requires a native Android plugin and POCO M6 verification.

## Local phone mode

- The HP Ini panel reads OS/RAM/storage data from Android-visible sources such as build properties, `/proc`, and `statvfs`.
- Directory operations are limited to app-owned roots; shared storage is read-only in NEXORA because Android scoped storage may restrict access.
- Local CLI commands run in the app sandbox with a timeout and destructive-command confirmation. This is not root access and cannot read other apps' private data.
- Exact reminder alarms while the app is killed depend on Android/HyperOS background policy and require device testing.
