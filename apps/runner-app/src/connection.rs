use crate::config::{RunnerConfig, RunnerProfile};
use crate::device_proof::{
    canonical_json_bytes, endpoint_path, generate_device_proof_material, DeviceProofMaterial,
    DeviceProofSigner,
};
use crate::{RUNNER_CONNECT_SCHEMA_REVISION, RUNNER_CONTROL_CONTRACT_VERSION, RUNNER_VERSION};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CONNECTION_FILE_NAME: &str = "runner-connection.json";
const MAX_RESPONSE_BYTES: usize = 128 * 1024;
const PAIRING_RELAY_REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const PAIRING_RELAY_LIVE_POLL_INTERVAL: Duration = Duration::from_secs(2);
// The approval challenge is valid for 30 minutes. Polling every three seconds
// must cover that full window so headless Runner relays do not time out early.
const MAX_PAIRING_ATTEMPTS: usize = 600;
#[cfg(windows)]
const WINDOWS_DPAPI_PREFIX: &[u8] = b"SAH-WIN-DPAPI-V1\0";
static CREDENTIAL_REFRESH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static CONNECTION_TEMP_SEQUENCE: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

#[derive(Clone, Serialize, Deserialize)]
pub struct StoredRunnerConnection {
    pub server_url: String,
    pub runner_id: String,
    pub display_name: String,
    pub device_id: String,
    pub machine_fingerprint: String,
    pub public_key_pem: String,
    pub private_key_pem: String,
    pub control_token: String,
    pub refresh_token: String,
    #[serde(default)]
    pub runner_session_id: Option<String>,
    #[serde(default)]
    pub tenant_id: Option<String>,
}

#[derive(Serialize)]
struct StartPairingRequest<'a> {
    #[serde(rename = "runnerId")]
    runner_id: &'a str,
    #[serde(rename = "displayName")]
    display_name: &'a str,
    #[serde(rename = "deviceId")]
    device_id: &'a str,
    #[serde(rename = "machineFingerprint")]
    machine_fingerprint: &'a str,
    #[serde(rename = "publicKey")]
    public_key: &'a str,
    #[serde(rename = "runnerVersion")]
    runner_version: &'a str,
    #[serde(rename = "supportedRunnerContractVersions")]
    supported_runner_contract_versions: &'a [&'a str],
    #[serde(rename = "supportedConnectSchemaRevisions")]
    supported_connect_schema_revisions: &'a [&'a str],
}

#[derive(Deserialize)]
struct StartPairingResponse {
    #[serde(rename = "deviceCode")]
    device_code: String,
    #[serde(rename = "runnerId")]
    runner_id: Option<String>,
    #[serde(rename = "verificationUriComplete")]
    verification_uri_complete: String,
    #[serde(rename = "expiresAt")]
    expires_at: Option<String>,
    interval: Option<u64>,
    #[serde(rename = "pairingNonce")]
    pairing_nonce: Option<String>,
    #[serde(rename = "runnerSessionId")]
    runner_session_id: Option<String>,
    #[serde(rename = "controlPlaneContractVersion")]
    control_plane_contract_version: Option<String>,
    #[serde(rename = "connectSchemaRevision")]
    connect_schema_revision: Option<String>,
    #[serde(rename = "minRunnerVersion")]
    min_runner_version: Option<String>,
}

fn compare_versions(left: &str, right: &str) -> Option<std::cmp::Ordering> {
    let parse = |value: &str| {
        let mut parts = value.split('.').map(|part| part.parse::<u64>().ok());
        let parsed = [parts.next()??, parts.next()??, parts.next()??];
        if parts.next().is_some() {
            return None;
        }
        Some(parsed)
    };
    let left = parse(left)?;
    let right = parse(right)?;
    Some(left.cmp(&right))
}

fn validate_start_pairing_response(response: &StartPairingResponse) -> Result<(), String> {
    let Some(control_plane_contract_version) = response.control_plane_contract_version.as_deref()
    else {
        return Err("CONTROL_PLANE_TOO_OLD".into());
    };
    if control_plane_contract_version != RUNNER_CONTROL_CONTRACT_VERSION {
        return Err("UNSUPPORTED_RUNNER_CONTRACT".into());
    }
    let Some(connect_schema_revision) = response.connect_schema_revision.as_deref() else {
        return Err("CONTROL_PLANE_TOO_OLD".into());
    };
    if connect_schema_revision != RUNNER_CONNECT_SCHEMA_REVISION {
        return Err("UNSUPPORTED_RUNNER_CONTRACT".into());
    }
    let Some(min_runner_version) = response.min_runner_version.as_deref() else {
        return Err("CONTROL_PLANE_TOO_OLD".into());
    };
    if compare_versions(RUNNER_VERSION, min_runner_version).is_some_and(|ordering| ordering.is_lt())
    {
        return Err("RUNNER_UPGRADE_REQUIRED".into());
    }
    if response.pairing_nonce.is_none() || response.runner_session_id.is_none() {
        return Err("RUNNER_CONNECT_SCHEMA_INVALID".into());
    }
    Ok(())
}

#[derive(Serialize)]
struct TokenRequest<'a> {
    #[serde(rename = "deviceCode")]
    device_code: &'a str,
    #[serde(rename = "pairingNonce")]
    pairing_nonce: &'a str,
}

#[derive(Deserialize)]
struct RunnerInfo {
    id: String,
    #[serde(rename = "displayName")]
    display_name: String,
}

#[derive(Deserialize)]
struct PollPairingResponse {
    status: String,
    #[serde(rename = "controlToken")]
    control_token: Option<String>,
    #[serde(rename = "refreshToken")]
    refresh_token: Option<String>,
    runner: Option<RunnerInfo>,
    #[serde(rename = "errorMessage")]
    error_message: Option<String>,
    #[serde(rename = "runnerSessionId")]
    runner_session_id: Option<String>,
    #[serde(rename = "tenantId")]
    tenant_id: Option<String>,
}

#[derive(Deserialize)]
struct RefreshResponse {
    #[serde(rename = "controlToken")]
    control_token: Option<String>,
    #[serde(rename = "refreshToken")]
    refresh_token: Option<String>,
    #[serde(rename = "runnerSessionId")]
    runner_session_id: Option<String>,
}

pub fn connection_path(data_root: &str) -> PathBuf {
    Path::new(data_root).join(CONNECTION_FILE_NAME)
}

pub fn load_connection(data_root: &str) -> Result<Option<StoredRunnerConnection>, String> {
    let path = connection_path(data_root);
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|_| "RUNNER_CONNECTION_STORE_READ_FAILED")?;
    #[cfg(windows)]
    let legacy_plaintext = !bytes.starts_with(WINDOWS_DPAPI_PREFIX);
    #[cfg(windows)]
    let bytes = if legacy_plaintext {
        bytes
    } else {
        unprotect_windows_connection(&bytes[WINDOWS_DPAPI_PREFIX.len()..])?
    };
    let connection = serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|_| "RUNNER_CONNECTION_STORE_INVALID".to_string())?;
    #[cfg(windows)]
    if legacy_plaintext {
        if let Some(connection) = connection.as_ref() {
            save_connection(data_root, connection)?;
        }
    }
    Ok(connection)
}

pub(crate) fn save_connection(
    data_root: &str,
    connection: &StoredRunnerConnection,
) -> Result<(), String> {
    let root = Path::new(data_root);
    fs::create_dir_all(root).map_err(|_| "RUNNER_CONNECTION_STORE_CREATE_FAILED")?;
    let path = connection_path(data_root);
    let temp = root.join(format!(
        ".{CONNECTION_FILE_NAME}.tmp-{}-{}",
        std::process::id(),
        CONNECTION_TEMP_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let encoded =
        serde_json::to_vec(connection).map_err(|_| "RUNNER_CONNECTION_STORE_SERIALIZE_FAILED")?;
    #[cfg(windows)]
    let encoded = {
        let mut protected = WINDOWS_DPAPI_PREFIX.to_vec();
        protected.extend_from_slice(&protect_windows_connection(&encoded)?);
        protected
    };
    use std::io::Write as _;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "RUNNER_CONNECTION_STORE_WRITE_FAILED")?;
    file.write_all(&encoded)
        .map_err(|_| "RUNNER_CONNECTION_STORE_WRITE_FAILED")?;
    file.sync_all()
        .map_err(|_| "RUNNER_CONNECTION_STORE_WRITE_FAILED")?;
    drop(file);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&temp, fs::Permissions::from_mode(0o600))
            .map_err(|_| "RUNNER_CONNECTION_STORE_PERMISSION_FAILED")?;
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };
        let source = temp
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>();
        let destination = path
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>();
        let replaced = unsafe {
            MoveFileExW(
                source.as_ptr(),
                destination.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if replaced == 0 {
            let _ = fs::remove_file(&temp);
            return Err("RUNNER_CONNECTION_STORE_REPLACE_FAILED".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    fs::rename(temp, path).map_err(|_| "RUNNER_CONNECTION_STORE_REPLACE_FAILED".to_string())
}

pub fn migrate_legacy_connection(
    data_root: &str,
    target_root: &str,
    expected_server_url: &str,
) -> Result<bool, String> {
    let Some(connection) = load_connection(data_root)? else {
        return Ok(false);
    };
    if connection.server_url.trim_end_matches('/') != expected_server_url.trim_end_matches('/') {
        return Ok(false);
    }
    if connection_path(target_root).exists() {
        let scoped = load_connection(target_root)?;
        if !scoped.as_ref().is_some_and(|value| {
            value.server_url.trim_end_matches('/') == expected_server_url.trim_end_matches('/')
        }) {
            return Err("RUNNER_CONNECTION_ENVIRONMENT_MISMATCH".into());
        }
        fs::remove_file(connection_path(data_root))
            .map_err(|_| "RUNNER_CONNECTION_STORE_MIGRATION_FAILED".to_string())?;
        return Ok(false);
    }
    save_connection(target_root, &connection)?;
    fs::remove_file(connection_path(data_root))
        .map_err(|_| "RUNNER_CONNECTION_STORE_MIGRATION_FAILED".to_string())?;
    Ok(true)
}

#[cfg(windows)]
fn protect_windows_connection(plaintext: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: plaintext
            .len()
            .try_into()
            .map_err(|_| "RUNNER_CONNECTION_STORE_SERIALIZE_FAILED")?,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let protected = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if protected == 0 || output.pbData.is_null() {
        return Err("RUNNER_CONNECTION_STORE_PROTECT_FAILED".into());
    }
    let bytes =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData.cast()) };
    Ok(bytes)
}

#[cfg(windows)]
fn unprotect_windows_connection(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: ciphertext
            .len()
            .try_into()
            .map_err(|_| "RUNNER_CONNECTION_STORE_INVALID")?,
        pbData: ciphertext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let decrypted = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if decrypted == 0 || output.pbData.is_null() {
        return Err("RUNNER_CONNECTION_STORE_UNPROTECT_FAILED".into());
    }
    let bytes =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData.cast()) };
    Ok(bytes)
}

pub fn connect_local_runner(config: &RunnerConfig) -> Result<String, String> {
    connect_local_runner_with_progress(config, |_| {})
}

pub fn connect_local_runner_with_progress(
    config: &RunnerConfig,
    on_pairing_started: impl FnOnce(&str),
) -> Result<String, String> {
    connect_local_runner_with_options(config, on_pairing_started, true, None, None)
}

fn connect_local_runner_with_options(
    config: &RunnerConfig,
    on_pairing_started: impl FnOnce(&str),
    open_approval_page: bool,
    relay: Option<(&str, &str)>,
    stop: Option<&AtomicBool>,
) -> Result<String, String> {
    if config.profile != RunnerProfile::LocalDevice {
        return Err("RUNNER_CONNECT_REQUIRES_LOCAL_DEVICE".into());
    }
    let control_url = config
        .control_url
        .as_deref()
        .ok_or_else(|| "RUNNER_CONTROL_URL_REQUIRED".to_string())?;
    let server_url = server_base_url(control_url)?;
    let material = reconnect_device_proof_material(config)?;
    let display_name =
        std::env::var("SAH_RUNNER_DISPLAY_NAME").unwrap_or_else(|_| "SmartAIHub Runner".into());
    let supported_runner_contract_versions = [RUNNER_CONTROL_CONTRACT_VERSION];
    let supported_connect_schema_revisions = [RUNNER_CONNECT_SCHEMA_REVISION];
    let start_body = canonical_json_bytes(&StartPairingRequest {
        runner_id: &config.runner_id,
        display_name: &display_name,
        device_id: &material.device_id,
        machine_fingerprint: &material.machine_fingerprint,
        public_key: &material.public_key_pem,
        runner_version: RUNNER_VERSION,
        supported_runner_contract_versions: &supported_runner_contract_versions,
        supported_connect_schema_revisions: &supported_connect_schema_revisions,
    })?;
    let start_url = format!("{server_url}/api/runners/connect/start");
    let start: StartPairingResponse = if relay.is_some() {
        request_json_with_timeout(
            "POST",
            &start_url,
            None,
            None,
            &start_body,
            PAIRING_RELAY_REQUEST_TIMEOUT,
        )?
    } else {
        request_json("POST", &start_url, None, None, &start_body)?
    };
    validate_start_pairing_response(&start)?;
    let pairing_nonce = start
        .pairing_nonce
        .as_deref()
        .ok_or_else(|| "RUNNER_CONNECT_SCHEMA_INVALID".to_string())?;
    let runner_session_id = start
        .runner_session_id
        .as_deref()
        .ok_or_else(|| "RUNNER_CONNECT_SCHEMA_INVALID".to_string())?;
    on_pairing_started(&start.verification_uri_complete);
    if let Some((relay_id, relay_key)) = relay {
        let expires_at = start
            .expires_at
            .as_deref()
            .ok_or("RUNNER_CONNECT_EXPIRY_MISSING")?;
        let publish_body = canonical_json_bytes(&serde_json::json!({
            "relayId": relay_id,
            "verificationUriComplete": start.verification_uri_complete,
            "pairingExpiresAt": expires_at,
        }))?;
        let publish_url = format!("{server_url}/api/runners/pairing-relay/publish");
        let _: serde_json::Value = request_json_with_extra_header_timeout(
            "POST",
            &publish_url,
            "X-SmartSIHub-Pairing-Relay-Key",
            relay_key,
            &publish_body,
            PAIRING_RELAY_REQUEST_TIMEOUT,
        )?;
    }
    if open_approval_page {
        open_browser(&start.verification_uri_complete).map_err(|error| {
            format!(
                "{error}; open this URL to approve the Runner: {}",
                start.verification_uri_complete
            )
        })?;
    }

    let interval = std::time::Duration::from_secs(start.interval.unwrap_or(3).clamp(1, 10));
    let token_url = format!("{server_url}/api/runners/connect/token");
    let mut approved: Option<PollPairingResponse> = None;
    for _ in 0..MAX_PAIRING_ATTEMPTS {
        if stop.is_some_and(|flag| flag.load(Ordering::Acquire)) {
            return Err("RUNNER_PAIRING_RELAY_STOPPED".into());
        }
        let body = canonical_json_bytes(&TokenRequest {
            device_code: &start.device_code,
            pairing_nonce,
        })?;
        let response: PollPairingResponse = if relay.is_some() {
            request_json_with_timeout(
                "POST",
                &token_url,
                None,
                None,
                &body,
                PAIRING_RELAY_REQUEST_TIMEOUT,
            )?
        } else {
            request_json("POST", &token_url, None, None, &body)?
        };
        if response.status == "approved" {
            approved = Some(response);
            break;
        }
        if matches!(response.status.as_str(), "expired" | "error") {
            return Err(response
                .error_message
                .unwrap_or_else(|| "RUNNER_CONNECT_APPROVAL_FAILED".into()));
        }
        if !wait_for_pairing_interval(interval, stop) {
            return Err("RUNNER_PAIRING_RELAY_STOPPED".into());
        }
    }
    let response = approved.ok_or_else(|| "RUNNER_CONNECT_APPROVAL_TIMEOUT".to_string())?;
    if response.runner_session_id.as_deref() != Some(runner_session_id) {
        return Err("RUNNER_SESSION_MISMATCH".into());
    }
    let control_token = response
        .control_token
        .clone()
        .ok_or_else(|| "RUNNER_CONNECT_CONTROL_TOKEN_MISSING".to_string())?;
    let connection = StoredRunnerConnection {
        server_url,
        runner_id: response
            .runner
            .as_ref()
            .map(|runner| runner.id.clone())
            .or(start.runner_id)
            .unwrap_or_else(|| config.runner_id.clone()),
        display_name: response
            .runner
            .as_ref()
            .map(|runner| runner.display_name.clone())
            .unwrap_or(display_name),
        device_id: material.device_id.clone(),
        machine_fingerprint: material.machine_fingerprint.clone(),
        public_key_pem: material.public_key_pem.clone(),
        private_key_pem: material.private_key_pem.clone(),
        control_token: control_token.clone(),
        refresh_token: response
            .refresh_token
            .ok_or_else(|| "RUNNER_CONNECT_REFRESH_TOKEN_MISSING".to_string())?,
        runner_session_id: response.runner_session_id,
        tenant_id: response
            .tenant_id
            .or_else(|| token_tenant_id(&control_token)),
    };
    if relay.is_some() {
        let _refresh_guard = CREDENTIAL_REFRESH_LOCK
            .get_or_init(|| Mutex::new(()))
            .lock()
            .map_err(|_| "RUNNER_CREDENTIAL_REFRESH_LOCK_FAILED")?;
        save_connection(&config.connection_store_root(), &connection)?;
    } else {
        save_connection(&config.connection_store_root(), &connection)?;
    }
    Ok(json!({
        "state": "connected",
        "runnerId": connection.runner_id,
        "displayName": connection.display_name,
        "credentials": "stored_locally"
    })
    .to_string())
}

#[derive(Deserialize)]
struct PairingRelayPollResponse {
    status: String,
    #[serde(rename = "relayId")]
    relay_id: Option<String>,
}

/// Claims and completes one admin-requested pairing relay without opening a
/// browser. The actual approval URL is published back to the authenticated UI.
pub fn process_pairing_relay(config: &RunnerConfig) -> Result<bool, String> {
    process_pairing_relay_until(config, None)
}

/// Polls Runner pairing requests while the authenticated control channel is
/// live. The pairing flow runs on its own thread so it cannot block WSS job
/// delivery or credential refresh.
pub struct PairingRelayPoller {
    stop: Arc<AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl PairingRelayPoller {
    pub fn start(config: &RunnerConfig) -> Option<Self> {
        let relay_enabled =
            std::env::var("SAH_RUNNER_PAIRING_RELAY_KEY").is_ok_and(|value| value.len() >= 32);
        if !relay_enabled || config.profile != RunnerProfile::LocalDevice {
            return None;
        }

        let stop = Arc::new(AtomicBool::new(false));
        let worker_stop = Arc::clone(&stop);
        let worker_config = config.clone();
        let thread = match std::thread::Builder::new()
            .name("runner-pairing-relay".into())
            .spawn(move || {
                while !worker_stop.load(Ordering::Acquire) {
                    match process_pairing_relay_until(&worker_config, Some(&worker_stop)) {
                        Ok(_) => {}
                        Err(error) if error == "RUNNER_PAIRING_RELAY_STOPPED" => break,
                        Err(error) => eprintln!("runner pairing relay error: {error}"),
                    }
                    if !wait_for_pairing_interval(
                        PAIRING_RELAY_LIVE_POLL_INTERVAL,
                        Some(&worker_stop),
                    ) {
                        break;
                    }
                }
            }) {
            Ok(thread) => thread,
            Err(error) => {
                eprintln!("runner pairing relay worker could not start: {error}");
                return None;
            }
        };
        Some(Self {
            stop,
            thread: Some(thread),
        })
    }
}

impl Drop for PairingRelayPoller {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn wait_for_pairing_interval(interval: Duration, stop: Option<&AtomicBool>) -> bool {
    let started = Instant::now();
    while started.elapsed() < interval {
        if stop.is_some_and(|flag| flag.load(Ordering::Acquire)) {
            return false;
        }
        let remaining = interval.saturating_sub(started.elapsed());
        std::thread::sleep(remaining.min(Duration::from_millis(100)));
    }
    !stop.is_some_and(|flag| flag.load(Ordering::Acquire))
}

fn process_pairing_relay_until(
    config: &RunnerConfig,
    stop: Option<&AtomicBool>,
) -> Result<bool, String> {
    if stop.is_some_and(|flag| flag.load(Ordering::Acquire)) {
        return Err("RUNNER_PAIRING_RELAY_STOPPED".into());
    }
    let relay_key = match std::env::var("SAH_RUNNER_PAIRING_RELAY_KEY") {
        Ok(value) if value.len() >= 32 => value,
        _ => return Ok(false),
    };
    if config.profile != RunnerProfile::LocalDevice {
        return Ok(false);
    }
    let control_url = config
        .control_url
        .as_deref()
        .ok_or("RUNNER_CONTROL_URL_REQUIRED")?;
    let server_url = server_base_url(control_url)?;
    let poll_url = format!("{server_url}/api/runners/pairing-relay/poll");
    let poll: PairingRelayPollResponse = request_json_with_extra_header_timeout(
        "GET",
        &poll_url,
        "X-SmartSIHub-Pairing-Relay-Key",
        &relay_key,
        b"{}",
        PAIRING_RELAY_REQUEST_TIMEOUT,
    )?;
    if poll.status == "idle" {
        return Ok(false);
    }
    if poll.status != "claimed" {
        return Err("RUNNER_PAIRING_RELAY_RESPONSE_INVALID".into());
    }
    let relay_id = poll.relay_id.ok_or("RUNNER_PAIRING_RELAY_ID_MISSING")?;
    let finish_url = format!("{server_url}/api/runners/pairing-relay/finish");
    match connect_local_runner_with_options(
        config,
        |_| {},
        false,
        Some((&relay_id, &relay_key)),
        stop,
    ) {
        Ok(_) => {
            let finish_body = canonical_json_bytes(
                &serde_json::json!({ "relayId": relay_id, "approved": true }),
            )?;
            let _: serde_json::Value = request_json_with_extra_header_timeout(
                "POST",
                &finish_url,
                "X-SmartSIHub-Pairing-Relay-Key",
                &relay_key,
                &finish_body,
                PAIRING_RELAY_REQUEST_TIMEOUT,
            )?;
            Ok(true)
        }
        Err(connect_error) => {
            // Cleanup is best effort and must not hide the pairing failure.
            let finish_body = canonical_json_bytes(
                &serde_json::json!({ "relayId": relay_id, "approved": false }),
            )?;
            if let Err(cleanup_error) = request_json_with_extra_header_timeout::<serde_json::Value>(
                "POST",
                &finish_url,
                "X-SmartSIHub-Pairing-Relay-Key",
                &relay_key,
                &finish_body,
                PAIRING_RELAY_REQUEST_TIMEOUT,
            ) {
                eprintln!("runner pairing relay cleanup error: {cleanup_error}");
            }
            Err(connect_error)
        }
    }
}

fn reconnect_device_proof_material(config: &RunnerConfig) -> Result<DeviceProofMaterial, String> {
    let Some(saved) = load_connection(&config.connection_store_root())? else {
        return generate_device_proof_material(config.device_id.as_deref());
    };
    let configured_device_id = config.device_id.as_deref().unwrap_or_default();
    if saved.runner_id != config.runner_id || saved.device_id != configured_device_id {
        return Err("RUNNER_CONNECTION_IDENTITY_MISMATCH".into());
    }
    if saved.machine_fingerprint.trim().is_empty()
        || saved.public_key_pem.trim().is_empty()
        || saved.private_key_pem.trim().is_empty()
    {
        return Err("RUNNER_DEVICE_PROOF_CONFIGURATION_INCOMPLETE".into());
    }
    Ok(DeviceProofMaterial {
        device_id: saved.device_id,
        machine_fingerprint: saved.machine_fingerprint,
        public_key_pem: saved.public_key_pem,
        private_key_pem: saved.private_key_pem,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        connect_http_rejection_code, load_connection, load_or_refresh, map_connect_request_error,
        request_json_with_agent, safe_connect_error_code, safe_http_rejection_code,
        safe_refresh_error_code, save_connection, validate_start_pairing_response,
        StartPairingResponse, StoredRunnerConnection,
    };
    use crate::{config::RunnerConfig, device_proof::generate_device_proof_material};
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine as _;
    use serde_json::json;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
        time::{Duration, SystemTime, UNIX_EPOCH},
    };

    fn current_response() -> StartPairingResponse {
        StartPairingResponse {
            device_code: "device-code".into(),
            runner_id: Some("runner-1".into()),
            verification_uri_complete: "https://example.test/runners/connect?code=ABC".into(),
            expires_at: Some("2026-11-17T00:30:00Z".into()),
            interval: Some(3),
            pairing_nonce: Some("nonce".into()),
            runner_session_id: Some("session-1".into()),
            control_plane_contract_version: Some("sah-runner-v1".into()),
            connect_schema_revision: Some("sah-runner-connect-v2".into()),
            min_runner_version: Some("0.1.0".into()),
        }
    }

    #[test]
    fn rejects_a_legacy_control_plane_explicitly() {
        let mut response = current_response();
        response.control_plane_contract_version = None;
        assert_eq!(
            validate_start_pairing_response(&response).unwrap_err(),
            "CONTROL_PLANE_TOO_OLD"
        );
    }

    #[test]
    fn rejects_an_unsupported_contract_explicitly() {
        let mut response = current_response();
        response.connect_schema_revision = Some("sah-runner-connect-v1".into());
        assert_eq!(
            validate_start_pairing_response(&response).unwrap_err(),
            "UNSUPPORTED_RUNNER_CONTRACT"
        );
    }

    #[test]
    fn rejects_a_runner_upgrade_requirement_explicitly() {
        let mut response = current_response();
        response.min_runner_version = Some("0.2.0".into());
        assert_eq!(
            validate_start_pairing_response(&response).unwrap_err(),
            "RUNNER_UPGRADE_REQUIRED"
        );
    }

    #[test]
    fn accepts_the_current_connect_contract() {
        assert!(validate_start_pairing_response(&current_response()).is_ok());
    }

    #[test]
    fn browser_reauthorization_reuses_the_existing_runner_device_key() {
        let dir = tempfile::tempdir().unwrap();
        let material = generate_device_proof_material(Some("device-existing")).unwrap();
        let saved = StoredRunnerConnection {
            server_url: "https://smartaihub.app".into(),
            runner_id: "runner-existing".into(),
            display_name: "Existing Runner".into(),
            device_id: material.device_id.clone(),
            machine_fingerprint: material.machine_fingerprint.clone(),
            public_key_pem: material.public_key_pem.clone(),
            private_key_pem: material.private_key_pem.clone(),
            control_token: "expired-access".into(),
            refresh_token: "invalid-refresh-signature".into(),
            runner_session_id: Some("old-session".into()),
            tenant_id: Some("tenant-existing".into()),
        };
        let config = RunnerConfig::local(
            "runner-existing",
            "device-existing",
            "https://smartaihub.app/api/runners/runner-existing/control",
        );
        let mut config = config;
        config.data_root = dir.path().to_string_lossy().into_owned();
        save_connection(&config.connection_store_root(), &saved).unwrap();

        let reauth_material = super::reconnect_device_proof_material(&config).unwrap();
        assert_eq!(reauth_material.device_id, saved.device_id);
        assert_eq!(
            reauth_material.machine_fingerprint,
            saved.machine_fingerprint
        );
        assert_eq!(reauth_material.public_key_pem, saved.public_key_pem);
        assert_eq!(reauth_material.private_key_pem, saved.private_key_pem);
    }

    #[test]
    fn browser_reauthorization_rejects_identity_drift_instead_of_enrolling_another_device() {
        let dir = tempfile::tempdir().unwrap();
        let material = generate_device_proof_material(Some("device-existing")).unwrap();
        let saved = StoredRunnerConnection {
            server_url: "https://smartaihub.app".into(),
            runner_id: "runner-existing".into(),
            display_name: "Existing Runner".into(),
            device_id: material.device_id,
            machine_fingerprint: material.machine_fingerprint,
            public_key_pem: material.public_key_pem,
            private_key_pem: material.private_key_pem,
            control_token: "expired-access".into(),
            refresh_token: "invalid-refresh-signature".into(),
            runner_session_id: Some("old-session".into()),
            tenant_id: Some("tenant-existing".into()),
        };
        let mut config = RunnerConfig::local(
            "runner-different",
            "device-existing",
            "https://smartaihub.app/api/runners/runner-different/control",
        );
        config.data_root = dir.path().to_string_lossy().into_owned();
        save_connection(&config.connection_store_root(), &saved).unwrap();

        assert_eq!(
            super::reconnect_device_proof_material(&config)
                .err()
                .as_deref(),
            Some("RUNNER_CONNECTION_IDENTITY_MISMATCH")
        );
    }

    #[test]
    fn refresh_diagnostics_keep_safe_codes_and_hide_untrusted_error_text() {
        assert_eq!(
            safe_refresh_error_code("RUNNER_CONNECT_REQUEST_REJECTED_503"),
            "RUNNER_CONNECT_REQUEST_REJECTED_503"
        );
        assert_eq!(
            safe_refresh_error_code("RUNNER_CONNECT_DNS_FAILED"),
            "RUNNER_CONNECT_DNS_FAILED"
        );
        assert_eq!(
            safe_refresh_error_code("RUNNER_CONNECT_TLS_FAILED"),
            "RUNNER_CONNECT_TLS_FAILED"
        );
        assert_eq!(
            safe_refresh_error_code("network failed with bearer secret-value"),
            "RUNNER_CREDENTIAL_REFRESH_FAILED"
        );
        assert_eq!(
            safe_refresh_error_code("BEARER_TOKEN_VALUE"),
            "RUNNER_CREDENTIAL_REFRESH_FAILED"
        );
        let untrusted = "https://runner:password@example.test/refresh?token=url-secret Authorization: Bearer access-secret X-Runner-Device-Signature: signature-secret private_key=private-secret response-body-secret";
        let safe = safe_refresh_error_code(untrusted);
        assert_eq!(safe, "RUNNER_CREDENTIAL_REFRESH_FAILED");
        for secret in [
            "password",
            "url-secret",
            "access-secret",
            "signature-secret",
            "private-secret",
            "response-body-secret",
        ] {
            assert!(!safe.contains(secret));
        }
    }

    #[test]
    fn connect_diagnostics_preserve_safe_pairing_failures_without_exposing_server_text() {
        assert_eq!(
            safe_connect_error_code("Runner is owned by another user"),
            "RUNNER_PERMISSION_DENIED"
        );
        assert_eq!(
            safe_connect_error_code("RUNNER_CONNECT_REQUEST_REJECTED_403"),
            "RUNNER_CONNECT_REQUEST_REJECTED_403"
        );
        assert_eq!(
            safe_connect_error_code("RUNNER_CONNECT_START_REJECTED_403"),
            "RUNNER_CONNECT_START_REJECTED_403"
        );
        assert_eq!(
            safe_connect_error_code("RUNNER_CONNECT_TOKEN_REJECTED_403"),
            "RUNNER_CONNECT_TOKEN_REJECTED_403"
        );
        assert_eq!(
            safe_connect_error_code("response included access-token-secret"),
            "RUNNER_CONNECT_FAILED"
        );
    }

    fn test_agent(timeout: Duration) -> ureq::Agent {
        ureq::Agent::config_builder()
            .timeout_global(Some(timeout))
            .build()
            .new_agent()
    }

    fn mock_http_server(response: Vec<u8>, delay: Duration) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut request = Vec::new();
            let mut chunk = [0; 1024];
            let mut expected_request_len = None;
            loop {
                if let Some(header_end) =
                    request.windows(4).position(|window| window == b"\r\n\r\n")
                {
                    let content_length = String::from_utf8_lossy(&request[..header_end])
                        .lines()
                        .filter_map(|line| line.split_once(':'))
                        .find(|(name, _)| name.trim().eq_ignore_ascii_case("content-length"))
                        .and_then(|(_, value)| value.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    let total = header_end + 4 + content_length;
                    expected_request_len = Some(total);
                    if request.len() >= total {
                        break;
                    }
                }
                match stream.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => request.extend_from_slice(&chunk[..read]),
                }
                if request.len() > 16 * 1024
                    || expected_request_len.is_some_and(|total| request.len() > total)
                {
                    break;
                }
            }
            if !delay.is_zero() {
                thread::sleep(delay);
            }
            let _ = stream.write_all(&response);
        });
        (format!("http://{address}/refresh"), server)
    }

    fn json_response(status: u16, body: &str) -> Vec<u8> {
        let reason = match status {
            401 => "Unauthorized",
            403 => "Forbidden",
            404 => "Not Found",
            429 => "Too Many Requests",
            503 => "Service Unavailable",
            _ => "Test Response",
        };
        format!(
            "HTTP/1.1 {status} {reason}\r\nContent-Length: {}\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{body}",
            body.len()
        )
        .into_bytes()
    }

    fn send_mock_request(
        agent: &ureq::Agent,
        endpoint: &str,
        token: Option<&str>,
    ) -> Result<serde_json::Value, String> {
        request_json_with_agent(agent, "POST", endpoint, token, None, b"{}")
    }

    #[test]
    fn maps_http_statuses_without_exposing_response_bodies() {
        for status in [401, 403, 404, 429, 503] {
            let secret_body = r#"{"message":"response-body-secret","token":"body-token-secret"}"#;
            let (endpoint, server) =
                mock_http_server(json_response(status, secret_body), Duration::ZERO);
            let result = send_mock_request(
                &test_agent(Duration::from_secs(5)),
                &endpoint,
                Some("access-token-secret"),
            );
            assert_eq!(
                result.unwrap_err(),
                format!("RUNNER_CONNECT_REQUEST_REJECTED_{status}")
            );
            server.join().unwrap();
        }
    }

    #[test]
    fn refresh_rejections_expose_only_allowlisted_server_codes() {
        let path = "/api/runners/runner-123/access/refresh";
        for (server_code, expected) in [
            ("runner_auth_invalid", "RUNNER_REFRESH_CREDENTIAL_REJECTED"),
            (
                "runner_refresh_expired",
                "RUNNER_REFRESH_CREDENTIAL_EXPIRED",
            ),
            (
                "runner_refresh_revoked",
                "RUNNER_REFRESH_CREDENTIAL_REVOKED",
            ),
            (
                "runner_refresh_signature_invalid",
                "RUNNER_REFRESH_CREDENTIAL_SIGNATURE_INVALID",
            ),
            (
                "runner_device_mismatch",
                "RUNNER_REFRESH_DEVICE_BINDING_MISMATCH",
            ),
            (
                "runner_scope_mismatch",
                "RUNNER_REFRESH_TENANT_OR_RUNNER_MISMATCH",
            ),
            ("runner_session_mismatch", "RUNNER_REFRESH_SESSION_MISMATCH"),
            ("runner_revoked", "RUNNER_REFRESH_RUNNER_REVOKED"),
            (
                "RUNNER_NOT_ENROLLED",
                "RUNNER_REFRESH_RUNNER_OR_TENANT_NOT_ENROLLED",
            ),
            ("RUNNER_SESSION_STALE", "RUNNER_REFRESH_SESSION_STALE"),
        ] {
            let body = format!(
                r#"{{"error":"{server_code}","message":"response-body-secret","token":"refresh-secret"}}"#
            );
            let actual = safe_http_rejection_code(path, 401, body.as_bytes());
            assert_eq!(actual, expected);
            assert!(!actual.contains("secret"));
        }
        assert_eq!(
            safe_http_rejection_code(path, 404, br#"{"error":"not found"}"#),
            "RUNNER_REFRESH_ENDPOINT_OR_RUNNER_NOT_FOUND"
        );
        assert_eq!(
            safe_http_rejection_code(path, 401, br#"{"error":"attacker-controlled secret"}"#),
            "RUNNER_CONNECT_REQUEST_REJECTED_401"
        );
        assert_eq!(
            safe_http_rejection_code(
                "/api/runners/connect/token",
                410,
                br#"{"error":"runner_connect_expired","token":"secret"}"#
            ),
            "RUNNER_CONNECT_TOKEN_EXPIRED"
        );
        assert_eq!(
            safe_http_rejection_code(
                "/api/runners/connect/token",
                404,
                br#"{"error":"runner_connect_not_found"}"#
            ),
            "RUNNER_CONNECT_TOKEN_SESSION_NOT_FOUND"
        );
    }

    #[test]
    fn connection_rejection_codes_identify_pairing_phase_without_account_guessing() {
        assert_eq!(
            connect_http_rejection_code("/api/runners/connect/start", 403),
            "RUNNER_CONNECT_START_REJECTED_403"
        );
        assert_eq!(
            connect_http_rejection_code("/api/runners/connect/token", 403),
            "RUNNER_CONNECT_TOKEN_REJECTED_403"
        );
        assert_eq!(
            connect_http_rejection_code("/api/runners/runner/access/refresh", 403),
            "RUNNER_CONNECT_REQUEST_REJECTED_403"
        );
    }

    #[test]
    fn classifies_dns_and_connection_failures_without_transport_details() {
        assert_eq!(
            map_connect_request_error(ureq::Error::HostNotFound),
            "RUNNER_CONNECT_DNS_FAILED"
        );

        assert_eq!(
            map_connect_request_error(ureq::Error::ConnectionFailed),
            "RUNNER_CONNECT_CONNECTION_FAILED"
        );
    }

    #[test]
    fn classifies_tls_failure_from_local_mock_server() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut client_hello = [0; 2048];
            let _ = stream.read(&mut client_hello);
            let _ = stream.write_all(b"not a TLS record");
        });
        let endpoint = format!("https://{address}/refresh");
        let request = ureq::http::Request::builder()
            .method("POST")
            .uri(&endpoint)
            .body(b"{}".to_vec())
            .unwrap();
        let raw_error = test_agent(Duration::from_secs(1)).run(request).unwrap_err();
        assert_eq!(
            map_connect_request_error(raw_error),
            "RUNNER_CONNECT_TLS_FAILED"
        );
        server.join().unwrap();
    }

    #[test]
    fn classifies_request_timeout_from_local_mock_server() {
        let (endpoint, server) =
            mock_http_server(json_response(200, "{}"), Duration::from_millis(150));
        let result = send_mock_request(&test_agent(Duration::from_millis(25)), &endpoint, None);
        assert_eq!(result.unwrap_err(), "RUNNER_CONNECT_TIMEOUT");
        server.join().unwrap();
    }

    #[test]
    fn classifies_malformed_response_without_including_body() {
        let secret_body = "malformed-response-secret";
        let (endpoint, server) = mock_http_server(json_response(200, secret_body), Duration::ZERO);
        let result = send_mock_request(&test_agent(Duration::from_secs(1)), &endpoint, None);
        let error = result.unwrap_err();
        assert_eq!(error, "RUNNER_CONNECT_RESPONSE_INVALID");
        assert!(!error.contains(secret_body));
        server.join().unwrap();
    }

    fn test_token(jti: &str, expires_at: u64) -> String {
        let payload = URL_SAFE_NO_PAD
            .encode(serde_json::to_vec(&json!({ "jti": jti, "exp": expires_at })).unwrap());
        format!("e30.{payload}.test-signature")
    }

    #[test]
    fn stored_credentials_refresh_and_rotate_without_repairing() {
        let root = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let refresh_token = test_token("refresh-old", u64::MAX);
        let next_control_token = test_token("access-new", u64::MAX);
        let next_refresh_token = test_token("refresh-new", u64::MAX);
        let expected_refresh_token = refresh_token.clone();
        let response_body = json!({
            "controlToken": next_control_token,
            "refreshToken": next_refresh_token,
            "runnerSessionId": "session-next"
        })
        .to_string();
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{}",
            response_body.len(),
            response_body
        );
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 8192];
            let length = stream.read(&mut request).unwrap();
            let request = String::from_utf8_lossy(&request[..length]).to_ascii_lowercase();
            assert!(request.starts_with("post /api/runners/local-runner/access/refresh "));
            assert!(request.contains(&format!(
                "authorization: bearer {}",
                expected_refresh_token.to_ascii_lowercase()
            )));
            stream.write_all(response.as_bytes()).unwrap();
        });

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let material = generate_device_proof_material(Some("device-1")).unwrap();
        let connection = StoredRunnerConnection {
            server_url: format!("http://{address}"),
            runner_id: "local-runner".into(),
            display_name: "Local Runner".into(),
            device_id: material.device_id.clone(),
            machine_fingerprint: material.machine_fingerprint.clone(),
            public_key_pem: material.public_key_pem,
            private_key_pem: material.private_key_pem,
            control_token: test_token("access-old", now),
            refresh_token,
            runner_session_id: Some("session-old".into()),
            tenant_id: Some("tenant-test".into()),
        };
        let mut config = RunnerConfig::local(
            &connection.runner_id,
            &connection.device_id,
            &connection.server_url,
        );
        config.data_root = root.path().to_string_lossy().into_owned();
        save_connection(&config.connection_store_root(), &connection).unwrap();

        let refreshed = load_or_refresh(&config).unwrap().unwrap();
        server.join().unwrap();

        assert_eq!(refreshed.control_token, test_token("access-new", u64::MAX));
        assert_eq!(refreshed.refresh_token, test_token("refresh-new", u64::MAX));
        assert_eq!(refreshed.runner_session_id.as_deref(), Some("session-next"));
        assert_eq!(
            load_connection(&config.connection_store_root())
                .unwrap()
                .unwrap()
                .control_token,
            refreshed.control_token
        );
    }

    #[test]
    fn simultaneous_refreshes_share_one_rotation_and_preserve_runner_identity() {
        let root = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let material = generate_device_proof_material(Some("device-existing")).unwrap();
        let connection = StoredRunnerConnection {
            server_url: format!("http://{address}"),
            runner_id: "runner-existing".into(),
            display_name: "Existing Windows Runner".into(),
            device_id: material.device_id.clone(),
            machine_fingerprint: material.machine_fingerprint.clone(),
            public_key_pem: material.public_key_pem,
            private_key_pem: material.private_key_pem,
            control_token: test_token("access-old", now),
            refresh_token: test_token("refresh-old", u64::MAX),
            runner_session_id: Some("session-existing".into()),
            tenant_id: Some("tenant-existing".into()),
        };
        let refreshed_control = test_token("access-new", u64::MAX);
        let refreshed_token = test_token("refresh-new", u64::MAX);
        let server = thread::spawn(move || {
            let mut requests = 0;
            let until = std::time::Instant::now() + Duration::from_millis(500);
            while std::time::Instant::now() < until && requests < 2 {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        requests += 1;
                        let mut request = [0; 8192];
                        let _ = stream.read(&mut request);
                        let (status, body) = if requests == 1 {
                            (
                                "200 OK",
                                json!({
                                    "controlToken": refreshed_control.clone(),
                                    "refreshToken": refreshed_token.clone(),
                                    "runnerSessionId": "session-existing"
                                })
                                .to_string(),
                            )
                        } else {
                            (
                                "401 Unauthorized",
                                r#"{"error":"runner_auth_invalid"}"#.into(),
                            )
                        };
                        let response = format!(
                            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(response.as_bytes());
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
            requests
        });
        let mut config = RunnerConfig::local(
            &connection.runner_id,
            &connection.device_id,
            &connection.server_url,
        );
        config.data_root = root.path().to_string_lossy().into_owned();
        save_connection(&config.connection_store_root(), &connection).unwrap();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(3));
        let first = {
            let config = config.clone();
            let barrier = barrier.clone();
            thread::spawn(move || {
                barrier.wait();
                load_or_refresh(&config)
            })
        };
        let second = {
            let config = config.clone();
            let barrier = barrier.clone();
            thread::spawn(move || {
                barrier.wait();
                load_or_refresh(&config)
            })
        };
        barrier.wait();
        let first = first.join().unwrap().unwrap().unwrap();
        let second = second.join().unwrap().unwrap().unwrap();
        assert_eq!(server.join().unwrap(), 1);
        for refreshed in [first, second] {
            assert_eq!(refreshed.runner_id, "runner-existing");
            assert_eq!(refreshed.device_id, "device-existing");
            assert_eq!(
                refreshed.runner_session_id.as_deref(),
                Some("session-existing")
            );
            assert_eq!(refreshed.control_token, test_token("access-new", u64::MAX));
        }
    }
}

pub fn load_or_refresh(config: &RunnerConfig) -> Result<Option<StoredRunnerConnection>, String> {
    load_or_refresh_data_root(&config.connection_store_root())
}

/// Revalidate and rotate the persisted local connection when its access token
/// is near expiry. The active control loop uses this same path as startup and
/// explicit rescan so a long-running Runner does not keep an expired bearer.
pub fn load_or_refresh_data_root(
    data_root: &str,
) -> Result<Option<StoredRunnerConnection>, String> {
    let _refresh_guard = CREDENTIAL_REFRESH_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "RUNNER_CREDENTIAL_REFRESH_LOCK_FAILED")?;
    let Some(connection) = load_connection(data_root)? else {
        return Ok(None);
    };
    if token_valid_for(&connection.control_token, 60) {
        return Ok(Some(connection));
    }
    refresh_connection(data_root, connection).map(Some)
}

/// Rotate credentials after the server rejects the currently active access
/// token, even if its local JWT expiration is still in the future. If another
/// caller already rotated it, reuse that persisted token instead of rotating
/// the same refresh credential twice.
pub fn refresh_rejected_access_token(
    data_root: &str,
    rejected_access_token: &str,
) -> Result<Option<StoredRunnerConnection>, String> {
    let _refresh_guard = CREDENTIAL_REFRESH_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "RUNNER_CREDENTIAL_REFRESH_LOCK_FAILED")?;
    let Some(connection) = load_connection(data_root)? else {
        return Ok(None);
    };
    if connection.control_token != rejected_access_token
        && token_valid_for(&connection.control_token, 60)
    {
        return Ok(Some(connection));
    }
    refresh_connection(data_root, connection).map(Some)
}

fn refresh_connection(
    data_root: &str,
    mut connection: StoredRunnerConnection,
) -> Result<StoredRunnerConnection, String> {
    let material = DeviceProofMaterial {
        device_id: connection.device_id.clone(),
        machine_fingerprint: connection.machine_fingerprint.clone(),
        public_key_pem: connection.public_key_pem.clone(),
        private_key_pem: connection.private_key_pem.clone(),
    };
    let proof = DeviceProofSigner::from_material(&material, &connection.refresh_token)?;
    let endpoint = format!(
        "{}/api/runners/{}/access/refresh",
        connection.server_url,
        percent_encode(&connection.runner_id)
    );
    let body = b"{}";
    let response: RefreshResponse = request_json(
        "POST",
        &endpoint,
        Some(&connection.refresh_token),
        Some(&proof),
        body,
    )?;
    connection.control_token = response
        .control_token
        .ok_or_else(|| "RUNNER_REFRESH_CONTROL_TOKEN_MISSING".to_string())?;
    if let Some(refresh_token) = response.refresh_token {
        connection.refresh_token = refresh_token;
    }
    if let Some(runner_session_id) = response.runner_session_id {
        connection.runner_session_id = Some(runner_session_id);
    }
    save_connection(data_root, &connection)?;
    Ok(connection)
}

pub fn safe_refresh_error_code(error: &str) -> String {
    let code = error.trim();
    const SAFE_CODES: &[&str] = &[
        "RUNNER_CONNECT_REQUEST_FAILED",
        "RUNNER_CONNECT_DNS_FAILED",
        "RUNNER_CONNECT_CONNECTION_FAILED",
        "RUNNER_CONNECT_TLS_FAILED",
        "RUNNER_CONNECT_TIMEOUT",
        "RUNNER_CONNECT_HTTP_REDIRECT_FAILED",
        "RUNNER_CONNECT_PROXY_INVALID",
        "RUNNER_CONNECT_ENDPOINT_INVALID",
        "RUNNER_CONNECT_REQUEST_BUILD_FAILED",
        "RUNNER_CONNECT_RESPONSE_READ_FAILED",
        "RUNNER_CONNECT_RESPONSE_INVALID",
        "RUNNER_CONNECTION_STORE_READ_FAILED",
        "RUNNER_CONNECTION_STORE_INVALID",
        "RUNNER_CONNECTION_STORE_REPLACE_FAILED",
        "RUNNER_CONNECTION_STORE_PROTECT_FAILED",
        "RUNNER_CONNECTION_STORE_UNPROTECT_FAILED",
        "RUNNER_CREDENTIAL_REFRESH_LOCK_FAILED",
        "RUNNER_CONNECTION_STORE_CREATE_FAILED",
        "RUNNER_CONNECTION_STORE_WRITE_FAILED",
        "RUNNER_CONNECTION_STORE_SERIALIZE_FAILED",
        "RUNNER_CONTROL_ENDPOINT_INVALID",
        "RUNNER_ACCESS_TOKEN_INVALID",
        "RUNNER_ACCESS_TOKEN_MISSING_JTI",
        "RUNNER_DEVICE_PROOF_CONFIGURATION_INCOMPLETE",
        "RUNNER_DEVICE_PROOF_PUBLIC_KEY_INVALID",
        "RUNNER_DEVICE_PROOF_HEADER_INVALID",
        "RUNNER_DEVICE_PRIVATE_KEY_INVALID",
        "RUNNER_DEVICE_PUBLIC_KEY_INVALID",
        "RUNNER_DEVICE_KEY_PAIR_MISMATCH",
        "RUNNER_REFRESH_CONTROL_TOKEN_MISSING",
        "RUNNER_REFRESH_CREDENTIAL_REJECTED",
        "RUNNER_REFRESH_CREDENTIAL_EXPIRED",
        "RUNNER_REFRESH_CREDENTIAL_REVOKED",
        "RUNNER_REFRESH_CREDENTIAL_SIGNATURE_INVALID",
        "RUNNER_REFRESH_DEVICE_BINDING_MISSING",
        "RUNNER_REFRESH_DEVICE_PROOF_REQUIRED",
        "RUNNER_REFRESH_DEVICE_BINDING_MISMATCH",
        "RUNNER_REFRESH_TENANT_OR_RUNNER_MISMATCH",
        "RUNNER_REFRESH_SESSION_MISMATCH",
        "RUNNER_REFRESH_RUNNER_REVOKED",
        "RUNNER_REFRESH_RUNNER_OR_TENANT_NOT_ENROLLED",
        "RUNNER_REFRESH_SESSION_STALE",
        "RUNNER_REFRESH_SERVER_STATE_UNAVAILABLE",
        "RUNNER_REFRESH_ENDPOINT_OR_RUNNER_NOT_FOUND",
        "RUNNER_CONNECT_TOKEN_EXPIRED",
        "RUNNER_CONNECT_TOKEN_SESSION_NOT_FOUND",
        "RUNNER_CONNECT_TOKEN_CHALLENGE_INVALID",
    ];
    let is_http_rejection = code
        .strip_prefix("RUNNER_CONNECT_REQUEST_REJECTED_")
        .is_some_and(|status| {
            status.len() == 3 && status.bytes().all(|byte| byte.is_ascii_digit())
        });
    if SAFE_CODES.contains(&code) || is_http_rejection {
        code.to_owned()
    } else {
        "RUNNER_CREDENTIAL_REFRESH_FAILED".into()
    }
}

/// Exposes only stable, non-secret pairing error codes to the desktop UI.
/// Server error messages are untrusted and may include implementation details.
pub fn safe_connect_error_code(error: &str) -> String {
    let trimmed = error.trim();
    let normalized = trimmed.to_ascii_lowercase();
    if normalized.contains("owned by another user")
        || normalized.contains("owned by another account")
    {
        return "RUNNER_PERMISSION_DENIED".into();
    }
    if normalized.contains("runner is revoked") || normalized.contains("runner_revoked") {
        return "RUNNER_REVOKED".into();
    }
    if normalized.contains("approval_timeout") {
        return "RUNNER_CONNECT_APPROVAL_TIMEOUT".into();
    }
    if normalized.contains("approval_failed") || normalized.contains("expired") {
        return "RUNNER_CONNECT_APPROVAL_FAILED".into();
    }
    if normalized.contains("open this url") {
        return "RUNNER_CONNECT_BROWSER_OPEN_FAILED".into();
    }

    let code = trimmed
        .split(|character: char| character.is_whitespace() || character == ':' || character == ';')
        .next()
        .unwrap_or_default();
    const SAFE_CODES: &[&str] = &[
        "RUNNER_CONNECT_APPROVAL_TIMEOUT",
        "RUNNER_CONNECT_APPROVAL_FAILED",
        "RUNNER_CONNECT_TOKEN_EXPIRED",
        "RUNNER_CONNECT_TOKEN_SESSION_NOT_FOUND",
        "RUNNER_CONNECT_TOKEN_CHALLENGE_INVALID",
        "RUNNER_CONNECT_BROWSER_OPEN_FAILED",
        "RUNNER_CONNECT_CONTROL_TOKEN_MISSING",
        "RUNNER_CONNECT_REFRESH_TOKEN_MISSING",
        "RUNNER_CONNECT_SCHEMA_INVALID",
        "RUNNER_CONNECT_REQUIRES_LOCAL_DEVICE",
        "RUNNER_CONTROL_URL_REQUIRED",
        "RUNNER_CONNECT_DNS_FAILED",
        "RUNNER_CONNECT_CONNECTION_FAILED",
        "RUNNER_CONNECT_TLS_FAILED",
        "RUNNER_CONNECT_TIMEOUT",
        "RUNNER_CONNECT_HTTP_REDIRECT_FAILED",
        "RUNNER_CONNECT_PROXY_INVALID",
        "RUNNER_CONNECT_ENDPOINT_INVALID",
        "RUNNER_CONNECT_REQUEST_BUILD_FAILED",
        "RUNNER_CONNECT_REQUEST_FAILED",
        "RUNNER_CONNECT_RESPONSE_READ_FAILED",
        "RUNNER_CONNECT_RESPONSE_INVALID",
        "RUNNER_PERMISSION_DENIED",
        "RUNNER_REVOKED",
        "RUNNER_DEVICE_REQUIRED",
        "RUNNER_SESSION_MISMATCH",
        "RUNNER_CONNECT_TENANT_REQUIRED",
        "RUNNER_DEVICE_PROOF_KEY_PAIR_MISMATCH",
        "UNSUPPORTED_RUNNER_CONTRACT",
        "CONTROL_PLANE_TOO_OLD",
        "RUNNER_UPGRADE_REQUIRED",
        "RUNNER_CONNECTION_STORE_READ_FAILED",
        "RUNNER_CONNECTION_STORE_INVALID",
        "RUNNER_CONNECTION_STORE_CREATE_FAILED",
        "RUNNER_CONNECTION_STORE_WRITE_FAILED",
        "RUNNER_CONNECTION_STORE_SERIALIZE_FAILED",
        "RUNNER_CONNECTION_STORE_REPLACE_FAILED",
    ];
    let is_http_rejection = [
        "RUNNER_CONNECT_REQUEST_REJECTED_",
        "RUNNER_CONNECT_START_REJECTED_",
        "RUNNER_CONNECT_TOKEN_REJECTED_",
    ]
    .iter()
    .any(|prefix| {
        code.strip_prefix(prefix).is_some_and(|status| {
            status.len() == 3 && status.bytes().all(|byte| byte.is_ascii_digit())
        })
    });
    if SAFE_CODES.contains(&code) || is_http_rejection {
        code.to_owned()
    } else {
        "RUNNER_CONNECT_FAILED".into()
    }
}

pub fn token_tenant_id(token: &str) -> Option<String> {
    let payload = token.split('.').nth(1)?;
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .ok()?;
    let claims = serde_json::from_slice::<serde_json::Value>(&decoded).ok()?;
    claims
        .get("tenantId")
        .or_else(|| claims.get("tenant_id"))
        .and_then(serde_json::Value::as_str)
        .map(ToString::to_string)
}

pub fn token_runner_session_id(token: &str) -> Option<String> {
    let payload = token.split('.').nth(1)?;
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .ok()?;
    let claims = serde_json::from_slice::<serde_json::Value>(&decoded).ok()?;
    claims
        .get("runnerSessionId")
        .or_else(|| claims.get("runner_session_id"))
        .and_then(serde_json::Value::as_str)
        .map(ToString::to_string)
}

pub fn token_expiry_ms(token: &str) -> Option<u64> {
    let payload = token.split('.').nth(1)?;
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .ok()?;
    let claims = serde_json::from_slice::<serde_json::Value>(&decoded).ok()?;
    claims
        .get("exp")
        .and_then(serde_json::Value::as_u64)
        .map(|seconds| seconds.saturating_mul(1000))
}

fn request_json<T: for<'de> Deserialize<'de>>(
    method: &str,
    endpoint: &str,
    token: Option<&str>,
    proof: Option<&DeviceProofSigner>,
    body: &[u8],
) -> Result<T, String> {
    request_json_with_timeout(
        method,
        endpoint,
        token,
        proof,
        body,
        Duration::from_secs(30),
    )
}

fn request_json_with_timeout<T: for<'de> Deserialize<'de>>(
    method: &str,
    endpoint: &str,
    token: Option<&str>,
    proof: Option<&DeviceProofSigner>,
    body: &[u8],
    timeout: Duration,
) -> Result<T, String> {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .build()
        .new_agent();
    request_json_with_agent(&agent, method, endpoint, token, proof, body)
}

fn request_json_with_agent<T: for<'de> Deserialize<'de>>(
    agent: &ureq::Agent,
    method: &str,
    endpoint: &str,
    token: Option<&str>,
    proof: Option<&DeviceProofSigner>,
    body: &[u8],
) -> Result<T, String> {
    request_json_with_agent_and_header(agent, method, endpoint, token, proof, None, body)
}

#[allow(dead_code)]
fn request_json_with_extra_header<T: for<'de> Deserialize<'de>>(
    method: &str,
    endpoint: &str,
    header_name: &str,
    header_value: &str,
    body: &[u8],
) -> Result<T, String> {
    request_json_with_extra_header_timeout(
        method,
        endpoint,
        header_name,
        header_value,
        body,
        Duration::from_secs(30),
    )
}

fn request_json_with_extra_header_timeout<T: for<'de> Deserialize<'de>>(
    method: &str,
    endpoint: &str,
    header_name: &str,
    header_value: &str,
    body: &[u8],
    timeout: Duration,
) -> Result<T, String> {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .build()
        .new_agent();
    request_json_with_agent_and_header(
        &agent,
        method,
        endpoint,
        None,
        None,
        Some((header_name, header_value)),
        body,
    )
}

fn request_json_with_agent_and_header<T: for<'de> Deserialize<'de>>(
    agent: &ureq::Agent,
    method: &str,
    endpoint: &str,
    token: Option<&str>,
    proof: Option<&DeviceProofSigner>,
    extra_header: Option<(&str, &str)>,
    body: &[u8],
) -> Result<T, String> {
    let path = endpoint_path(endpoint).map_err(|_| "RUNNER_CONNECT_ENDPOINT_INVALID")?;
    let mut request_builder = ureq::http::Request::builder()
        .method(method)
        .uri(endpoint)
        .header("Content-Type", "application/json");
    if let Some(token) = token {
        request_builder = request_builder.header("Authorization", format!("Bearer {token}"));
    }
    if let Some((name, value)) = extra_header {
        request_builder = request_builder.header(name, value);
    }
    if let Some(proof) = proof {
        let headers = proof.headers(method, &path, body)?;
        request_builder = request_builder
            .header("X-Runner-Device-Id", headers.device_id)
            .header("X-Runner-Device-Public-Key", headers.public_key)
            .header("X-Runner-Machine-Fingerprint", headers.machine_fingerprint)
            .header("X-Runner-Device-Nonce", headers.nonce)
            .header("X-Runner-Device-Timestamp", headers.timestamp)
            .header("X-Runner-Device-Signature", headers.signature)
            .header("X-Runner-Body-Sha256", headers.body_hash);
    }
    let request = request_builder
        .body(body.to_vec())
        .map_err(|_| "RUNNER_CONNECT_REQUEST_BUILD_FAILED")?;
    use ureq::RequestExt;
    let response = request
        .with_agent(agent)
        .configure()
        .http_status_as_error(false)
        .run()
        .map_err(map_connect_request_error)?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        let body = response
            .into_body()
            .with_config()
            .limit(MAX_RESPONSE_BYTES as u64)
            .read_to_vec()
            .unwrap_or_default();
        return Err(safe_http_rejection_code(&path, status, &body));
    }
    let bytes = response
        .into_body()
        .with_config()
        .limit(MAX_RESPONSE_BYTES as u64)
        .read_to_vec()
        .map_err(map_connect_response_read_error)?;
    serde_json::from_slice(&bytes).map_err(|_| "RUNNER_CONNECT_RESPONSE_INVALID".into())
}

fn safe_http_rejection_code(path: &str, status: u16, body: &[u8]) -> String {
    if path == "/api/runners/connect/token" {
        let server_code = serde_json::from_slice::<serde_json::Value>(body)
            .ok()
            .and_then(|value| value.get("error")?.as_str().map(ToString::to_string));
        match server_code.as_deref() {
            Some("runner_connect_expired") => return "RUNNER_CONNECT_TOKEN_EXPIRED".into(),
            Some("runner_connect_not_found") => {
                return "RUNNER_CONNECT_TOKEN_SESSION_NOT_FOUND".into()
            }
            Some("runner_pairing_challenge_invalid") => {
                return "RUNNER_CONNECT_TOKEN_CHALLENGE_INVALID".into()
            }
            _ => {}
        }
    }
    let is_refresh_route = path.starts_with("/api/runners/") && path.ends_with("/access/refresh");
    if is_refresh_route {
        let server_code = serde_json::from_slice::<serde_json::Value>(body)
            .ok()
            .and_then(|value| value.get("error")?.as_str().map(ToString::to_string));
        let safe_code = match server_code.as_deref() {
            Some("runner_auth_invalid") => Some("RUNNER_REFRESH_CREDENTIAL_REJECTED"),
            Some("runner_refresh_expired") => Some("RUNNER_REFRESH_CREDENTIAL_EXPIRED"),
            Some("runner_refresh_revoked") => Some("RUNNER_REFRESH_CREDENTIAL_REVOKED"),
            Some("runner_refresh_signature_invalid") => {
                Some("RUNNER_REFRESH_CREDENTIAL_SIGNATURE_INVALID")
            }
            Some("runner_device_binding_missing") => Some("RUNNER_REFRESH_DEVICE_BINDING_MISSING"),
            Some("runner_device_proof_required") => Some("RUNNER_REFRESH_DEVICE_PROOF_REQUIRED"),
            Some("runner_device_mismatch") => Some("RUNNER_REFRESH_DEVICE_BINDING_MISMATCH"),
            Some("runner_scope_mismatch") => Some("RUNNER_REFRESH_TENANT_OR_RUNNER_MISMATCH"),
            Some("runner_session_mismatch") => Some("RUNNER_REFRESH_SESSION_MISMATCH"),
            Some("runner_revoked") => Some("RUNNER_REFRESH_RUNNER_REVOKED"),
            Some("RUNNER_REVOKED") => Some("RUNNER_REFRESH_RUNNER_REVOKED"),
            Some("RUNNER_NOT_ENROLLED") => Some("RUNNER_REFRESH_RUNNER_OR_TENANT_NOT_ENROLLED"),
            Some("RUNNER_SESSION_STALE") => Some("RUNNER_REFRESH_SESSION_STALE"),
            Some("runner_refresh_state_unavailable") => {
                Some("RUNNER_REFRESH_SERVER_STATE_UNAVAILABLE")
            }
            _ => None,
        };
        if let Some(code) = safe_code {
            return code.into();
        }
        if status == 404 || status == 405 {
            return "RUNNER_REFRESH_ENDPOINT_OR_RUNNER_NOT_FOUND".into();
        }
    }
    connect_http_rejection_code(path, status)
}

fn connect_http_rejection_code(path: &str, status: u16) -> String {
    let phase = match path {
        "/api/runners/connect/start" => Some("START"),
        "/api/runners/connect/token" => Some("TOKEN"),
        _ => None,
    };
    match phase {
        Some(phase) => format!("RUNNER_CONNECT_{phase}_REJECTED_{status}"),
        None => format!("RUNNER_CONNECT_REQUEST_REJECTED_{status}"),
    }
}

fn map_connect_request_error(error: ureq::Error) -> String {
    use ureq::Error;

    match error {
        Error::StatusCode(status) => format!("RUNNER_CONNECT_REQUEST_REJECTED_{status}"),
        Error::HostNotFound => "RUNNER_CONNECT_DNS_FAILED".into(),
        Error::Timeout(_) => "RUNNER_CONNECT_TIMEOUT".into(),
        Error::Io(error) if error.kind() == std::io::ErrorKind::InvalidData => {
            "RUNNER_CONNECT_TLS_FAILED".into()
        }
        Error::Io(error) if error.kind() == std::io::ErrorKind::TimedOut => {
            "RUNNER_CONNECT_TIMEOUT".into()
        }
        Error::Io(_) | Error::ConnectionFailed | Error::ConnectProxyFailed(_) => {
            "RUNNER_CONNECT_CONNECTION_FAILED".into()
        }
        Error::Tls(_) | Error::Rustls(_) | Error::TlsRequired => "RUNNER_CONNECT_TLS_FAILED".into(),
        Error::Protocol(_) | Error::LargeResponseHeader(_, _) | Error::Json(_) => {
            "RUNNER_CONNECT_RESPONSE_INVALID".into()
        }
        Error::BadUri(_) => "RUNNER_CONNECT_ENDPOINT_INVALID".into(),
        Error::InvalidProxyUrl => "RUNNER_CONNECT_PROXY_INVALID".into(),
        Error::RedirectFailed | Error::TooManyRedirects => {
            "RUNNER_CONNECT_HTTP_REDIRECT_FAILED".into()
        }
        Error::Http(_) | Error::BodyExceedsLimit(_) => "RUNNER_CONNECT_REQUEST_BUILD_FAILED".into(),
        _ => "RUNNER_CONNECT_REQUEST_FAILED".into(),
    }
}

fn map_connect_response_read_error(error: ureq::Error) -> String {
    use ureq::Error;

    match error {
        Error::Timeout(_) => "RUNNER_CONNECT_TIMEOUT".into(),
        Error::Io(error) if error.kind() == std::io::ErrorKind::InvalidData => {
            "RUNNER_CONNECT_TLS_FAILED".into()
        }
        Error::Io(error) if error.kind() == std::io::ErrorKind::TimedOut => {
            "RUNNER_CONNECT_TIMEOUT".into()
        }
        Error::Tls(_) | Error::Rustls(_) | Error::TlsRequired => "RUNNER_CONNECT_TLS_FAILED".into(),
        Error::Protocol(_) | Error::LargeResponseHeader(_, _) | Error::Json(_) => {
            "RUNNER_CONNECT_RESPONSE_INVALID".into()
        }
        _ => "RUNNER_CONNECT_RESPONSE_READ_FAILED".into(),
    }
}

fn server_base_url(control_url: &str) -> Result<String, String> {
    let (scheme, authority_and_path) = control_url
        .split_once("://")
        .ok_or_else(|| "RUNNER_CONTROL_ENDPOINT_INVALID".to_string())?;
    let authority = authority_and_path
        .split('/')
        .next()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "RUNNER_CONTROL_ENDPOINT_INVALID".to_string())?;
    Ok(format!("{scheme}://{authority}"))
}

fn open_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

        let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if result as isize > 32 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    };
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).spawn();
    result
        .map(|_| ())
        .map_err(|_| "RUNNER_BROWSER_OPEN_FAILED".into())
}

pub fn token_valid_for(token: &str, minimum_seconds: u64) -> bool {
    let Some(payload) = token.split('.').nth(1) else {
        return false;
    };
    let Ok(decoded) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload) else {
        return false;
    };
    let Ok(claims) = serde_json::from_slice::<serde_json::Value>(&decoded) else {
        return false;
    };
    let Some(exp) = claims.get("exp").and_then(serde_json::Value::as_u64) else {
        return false;
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    exp > now.saturating_add(minimum_seconds)
}

fn percent_encode(value: &str) -> String {
    value
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (byte as char).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}
