use crate::adapters::{
    apply_probe, build_browser_authorization_grant, build_external_agent_authorization_ref,
    probe_browser_candidate, probe_candidate, AdapterProbeResult, BrowserAuthorizationGrant,
    BrowserExecutionHandle,
};
use crate::config::RunnerConfig;
use crate::control_channel::{ControlChannel, RunnerExecutionBinding};
use crate::device_proof::DeviceProofSigner;
use crate::device_proof::{canonical_json_bytes, endpoint_path};
use crate::discovery::{
    scan_environment, CapabilityDimension, ProbeState, ToolCandidate, TrustState,
};
use crate::external_agent::{start_external_agent, ExternalAgentProcess, ExternalAgentResult};
use crate::journal::{ExternalAgentCommandClaim, RunnerReceiptJournal};
use crate::protocol::{
    AckState, Envelope, NodeKind, RunnerJobCommand, RunnerJobReceipt, RunnerJobReceiptEventType,
};
use crate::transport::{
    ControlEndpoint, ControlTransport, NativeControlTransport, TransportCoordinator,
    TransportError, TransportMode,
};
use crate::update::apply_verified_update;
use crate::{
    MIN_COMPATIBLE_RUNNER_VERSION, RUNNER_CONNECT_SCHEMA_REVISION, RUNNER_CONTROL_CONTRACT_VERSION,
    RUNNER_VERSION,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const DEFAULT_REFRESH_INTERVAL_SECONDS: u64 = 300;
const MIN_REFRESH_INTERVAL_SECONDS: u64 = 15;
const MAX_REFRESH_INTERVAL_SECONDS: u64 = 86_400;
const PAIRING_RELAY_POLL_INTERVAL: Duration = Duration::from_secs(2);
const CONTROL_CHANNEL_KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);
const CAPABILITY_SNAPSHOT_TTL: Duration = Duration::from_secs(300);
const CAPABILITY_SNAPSHOT_REFRESH_INTERVAL: Duration = Duration::from_secs(120);
const MODULAR_DEV_DISCOVERY_ORIGIN: &str = "https://aimarkethubs.com";
const MODULAR_DEV_DISCOVERY_COMMAND: &str = "modular-dev-discovery";
const MODULAR_DEV_DISCOVERY_INTERVAL: Duration = Duration::from_secs(30);
const TASK_PROBE_EVIDENCE_FILE: &str = "tool-task-probe-evidence.json";
const TASK_PROBE_EVIDENCE_TTL: Duration = Duration::from_secs(60 * 60);
const TASK_PROBE_RENEW_BEFORE: Duration = Duration::from_secs(10 * 60);
const TASK_PROBE_RETRY_BACKOFF: Duration = Duration::from_secs(5 * 60);
// Keep expired probe outcomes long enough to report EXPIRED instead of
// silently turning historical PASS/FAIL evidence into NEVER_RUN. This is
// diagnostic retention only; authorization still checks expires_at_ms.
const TASK_PROBE_EVIDENCE_RETENTION: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const MAX_TASK_PROBE_EVIDENCE_BYTES: u64 = 256 * 1024;
static RUNNER_CREDENTIAL_DIAGNOSTICS: OnceLock<Mutex<serde_json::Value>> = OnceLock::new();
static LAST_CONTROL_FAILURE: OnceLock<Mutex<Option<(&'static str, String)>>> = OnceLock::new();
static TASK_PROBE_EVIDENCE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static TASK_PROBE_RENEWAL_ATTEMPTS: OnceLock<
    Mutex<std::collections::HashMap<String, std::time::Instant>>,
> = OnceLock::new();
static CAPABILITY_REFRESH_REQUESTED: AtomicBool = AtomicBool::new(false);
static CONTROL_RETRY_REQUESTED: AtomicBool = AtomicBool::new(false);

/// Wake a control reconnect backoff without creating a second Runner worker.
pub fn request_control_retry() {
    CONTROL_RETRY_REQUESTED.store(true, Ordering::Release);
}

/// Returns the current process-local credential handoff status for sanitized
/// Desktop debug export. The object never contains credentials or key material.
pub fn runner_credential_diagnostics() -> serde_json::Value {
    let mut diagnostics = RUNNER_CREDENTIAL_DIAGNOSTICS
        .get_or_init(|| {
            Mutex::new(json!({
                "credentialRevision": 0,
                "credentialRefreshObserved": false,
                "runtimeCredentialUpdated": false,
                "runtimeCredentialUpdatedAt": null,
                "wssTransportRecreated": false,
                "wssAuthenticationAcknowledged": false,
                "lastWssAuthenticationAcknowledgedAt": null,
                "lastControlPlaneHeartbeatAcknowledgedAtMs": null,
                "lastCapabilityPublicationAcknowledgedAt": null,
                "lastCapabilitySnapshotRevision": null,
                "lastCapabilityPublicationCorrelationId": null,
                "lastCapabilityPublicationAckState": null,
                "lastCapabilityPublicationHttpStatus": null,
                "lastCapabilityPublicationErrorCode": null,
                "lastFailureCode": null,
                "lastFailureAt": null
            }))
        })
        .lock()
        .map(|value| value.clone())
        .unwrap_or_else(|_| json!({ "diagnosticsState": "unavailable" }));
    if let Ok(failure) = LAST_CONTROL_FAILURE.get_or_init(|| Mutex::new(None)).lock() {
        if let Some((code, at)) = failure.as_ref() {
            diagnostics["lastControlLoopFailureCode"] = json!(code);
            diagnostics["lastControlLoopFailureAt"] = json!(at);
        }
    }
    diagnostics
}

fn record_control_loop_failure(error: &str) {
    let code = control_loop_failure_code(error);
    if let Ok(mut failure) = LAST_CONTROL_FAILURE.get_or_init(|| Mutex::new(None)).lock() {
        *failure = Some((code, current_time_iso()));
    }
}

fn control_loop_failure_code(error: &str) -> &'static str {
    // Export only fixed categories, never raw error strings or remote data.
    if error.contains("RUNNER_CREDENTIAL_SESSION_BINDING_MISMATCH") {
        "RUNNER_CREDENTIAL_SESSION_BINDING_MISMATCH"
    } else if error.starts_with("RUNNER_CONTROL_CHANNEL_") {
        "RUNNER_CONTROL_CHANNEL_FAILED"
    } else if error.starts_with("RUNNER_KEEPALIVE_") {
        "RUNNER_KEEPALIVE_FAILED"
    } else if error.starts_with("RUNNER_CAPABILITY_REFRESH_") {
        "RUNNER_CAPABILITY_REFRESH_FAILED"
    } else if error.starts_with("RUNNER_RECEIPT_") {
        "RUNNER_RECEIPT_DELIVERY_FAILED"
    } else {
        runtime_error_reason(error)
    }
}

fn should_stop_control_loop(error: &str) -> bool {
    // Protocol incompatibility cannot recover by replaying the same local
    // connection. Credential/session drift is different: the next attempt
    // reloads the owner-approved connection store and repeats authentication.
    runtime_error_reason(error) == "RUNNER_PROTOCOL_INCOMPATIBLE"
}

/// Invalidates the process-local capability acknowledgment after the local
/// inventory or credential binding changes. The next accepted publication
/// records its own snapshot revision and timestamp.
pub fn reset_capability_publication_diagnostics() {
    if let Ok(mut diagnostics) = RUNNER_CREDENTIAL_DIAGNOSTICS
        .get_or_init(|| {
            Mutex::new(json!({
                "lastCapabilityPublicationAcknowledgedAt": null,
                "lastCapabilitySnapshotRevision": null,
                "lastCapabilityPublicationCorrelationId": null,
                "lastCapabilityPublicationAckState": null,
                "lastCapabilityPublicationHttpStatus": null,
                "lastCapabilityPublicationErrorCode": null
            }))
        })
        .lock()
    {
        diagnostics["lastCapabilityPublicationAcknowledgedAt"] = serde_json::Value::Null;
        diagnostics["lastCapabilitySnapshotRevision"] = serde_json::Value::Null;
        diagnostics["lastCapabilityPublicationCorrelationId"] = serde_json::Value::Null;
        diagnostics["lastCapabilityPublicationAckState"] = serde_json::Value::Null;
        diagnostics["lastCapabilityPublicationHttpStatus"] = serde_json::Value::Null;
        diagnostics["lastCapabilityPublicationErrorCode"] = serde_json::Value::Null;
    }
}

/// Clears the process-local heartbeat evidence when a new control loop starts.
pub fn reset_control_plane_heartbeat_diagnostics() {
    if let Ok(mut diagnostics) = RUNNER_CREDENTIAL_DIAGNOSTICS
        .get_or_init(|| {
            Mutex::new(json!({
                "lastControlPlaneHeartbeatAcknowledgedAtMs": null
            }))
        })
        .lock()
    {
        diagnostics["lastControlPlaneHeartbeatAcknowledgedAtMs"] = serde_json::Value::Null;
    }
}

/// Requests an immediate capability refresh from the active control loop.
/// The loop owns the authenticated transport and performs the publication.
pub fn request_capability_refresh() {
    CAPABILITY_REFRESH_REQUESTED.store(true, Ordering::Release);
}
#[cfg(target_os = "linux")]
const MAX_SAFE_JS_INTEGER: u64 = 9_007_199_254_740_991;

fn keepalive_due(idle_for: Duration, interval: Duration) -> bool {
    idle_for >= interval
}

#[cfg(target_os = "linux")]
fn valid_inventory_uuid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && [8, 13, 18, 23].iter().all(|index| bytes[*index] == b'-')
        && bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| [8, 13, 18, 23].contains(&index) || byte.is_ascii_hexdigit())
        && matches!(bytes[14].to_ascii_lowercase(), b'1'..=b'8')
        && matches!(bytes[19].to_ascii_lowercase(), b'8'..=b'b')
}

#[cfg(target_os = "linux")]
fn valid_inventory_session_state(value: &str) -> bool {
    matches!(
        value,
        "provisioning"
            | "starting"
            | "running"
            | "disconnected"
            | "recovering"
            | "quiescing"
            | "quiesced"
            | "checkpointing"
            | "completed"
            | "failed"
            | "cancelled"
            | "incompatible"
            | "unknown"
    )
}

#[cfg(target_os = "linux")]
fn build_local_session_inventories(
    data_root: &Path,
    runner_id: &str,
    runner_session_id: &str,
) -> Result<Vec<serde_json::Value>, String> {
    let registry = crate::session_registry::SessionRegistry::open(data_root)?;
    let records = registry
        .verified_process_inventory()?
        .into_iter()
        .filter(|session| {
            session.runner_id == runner_id
                && session.host_process.is_some()
                && valid_inventory_uuid(&session.worker_job_id)
                && session.session_id.len() <= 160
                && !session.session_id.is_empty()
                && session
                    .session_id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
                && valid_inventory_session_state(&session.last_state)
                && [
                    session.session_generation,
                    session.lease_fencing_version,
                    session.authority_epoch,
                    session.placement_epoch,
                    session.job_control_revision,
                    session.command_sequence,
                    session.event_sequence,
                ]
                .into_iter()
                .all(|revision| revision <= MAX_SAFE_JS_INTEGER)
        })
        .map(|session| {
            json!({
                "sessionId": session.session_id,
                "workerJobId": session.worker_job_id,
                "generation": session.session_generation,
                "workerJobAttempt": session.worker_job_attempt,
                "leaseFencingVersion": session.lease_fencing_version,
                "authorityEpoch": session.authority_epoch,
                "placementEpoch": session.placement_epoch,
                "jobControlRevision": session.job_control_revision,
                "lastState": session.last_state,
                "commandSequence": session.command_sequence,
                "eventSequence": session.event_sequence,
                "processIdentity": session.process,
                "hostIdentity": session.host_process,
            })
        })
        .collect::<Vec<_>>();
    let chunks = if records.is_empty() {
        vec![&records[..]]
    } else {
        records.chunks(64).collect::<Vec<_>>()
    };
    Ok(chunks
        .into_iter()
        .map(|records| {
            json!({
                "type": "runner.session.inventory",
                "runnerSessionId": runner_session_id,
                "records": records,
            })
        })
        .collect())
}

pub fn redacted_status(config: &RunnerConfig, command: &str) -> String {
    let tools = inspect_local_tools(config);
    let ready_tools = tools
        .iter()
        .filter(|tool| tool_ready_for_authorized_execution(tool))
        .count();
    let version_probe_passed = tools
        .iter()
        .filter(|tool| tool.version_probe_state == ProbeState::Passed)
        .count();
    let authenticated = tools
        .iter()
        .filter(|tool| tool.auth_state == CapabilityDimension::Ready)
        .count();
    let task_probe_passed = tools
        .iter()
        .filter(|tool| tool.task_probe_state == ProbeState::Passed)
        .count();
    json!({
        "command": command,
        "profile": config.profile,
        "runnerId": config.runner_id,
        "runnerVersion": RUNNER_VERSION,
        "contractVersion": RUNNER_CONTROL_CONTRACT_VERSION,
        "connectSchemaRevision": RUNNER_CONNECT_SCHEMA_REVISION,
        "minRunnerVersion": MIN_COMPATIBLE_RUNNER_VERSION,
        "supportedRunnerContractVersions": [RUNNER_CONTROL_CONTRACT_VERSION],
        "supportedConnectSchemaRevisions": [RUNNER_CONNECT_SCHEMA_REVISION],
        "state": runner_status_state(ready_tools),
        "toolCount": tools.len(),
        "readyToolCount": ready_tools,
        "readiness": {
            "versionProbePassedToolCount": version_probe_passed,
            "authenticatedToolCount": authenticated,
            "realTaskProbePassedToolCount": task_probe_passed,
            "authorizedExecutionReadyToolCount": ready_tools,
            "executionGrant": "per_task_control_plane_admission_required"
        },
        "tools": tools,
        "credentials": "redacted"
    })
    .to_string()
}

fn tool_ready_for_authorized_execution(tool: &ToolCandidate) -> bool {
    if tool.trust_state != TrustState::Ready {
        return false;
    }
    if matches!(
        tool.adapter_id.as_deref(),
        Some("codex.v1" | "claude.v1" | "microsoft-copilot.v1")
    ) {
        return tool.version_probe_state == ProbeState::Passed
            && tool.auth_state == CapabilityDimension::Ready
            && tool.task_probe_state == ProbeState::Passed
            && tool.task_probe_evidence_ref.is_some()
            && tool
                .task_probe_expires_at_ms
                .is_some_and(|expires_at| expires_at > current_time_ms());
    }
    true
}

#[cfg(test)]
mod redacted_status_tests {
    use super::runner_status_state;

    #[test]
    fn status_does_not_claim_ready_without_any_ready_capabilities() {
        assert_eq!(runner_status_state(0), "degraded");
        assert_eq!(runner_status_state(1), "ready");
    }
}

fn runner_status_state(ready_tools: usize) -> &'static str {
    if ready_tools > 0 {
        "ready"
    } else {
        "degraded"
    }
}

/// Inspects local tools for desktop/status surfaces without exposing executable
/// paths or adapter output. Authentication remains unknown unless a separate
/// approved authorization check proves it.
pub fn inspect_local_tools(config: &RunnerConfig) -> Vec<ToolCandidate> {
    let mut tools = scan_environment(config.profile);
    for tool in &mut tools {
        if tool.executable_path.is_some() && tool.adapter_id.is_some() {
            apply_bounded_probe(tool);
        }
    }
    apply_cached_task_probe_evidence(config, &mut tools, None, None);
    tools
}

/// Returns locally discovered tool candidates without launching them. Discovery
/// is safe to repeat and must remain separate from any command or auth probe.
pub fn discover_local_tools(config: &RunnerConfig) -> Vec<ToolCandidate> {
    let mut tools = scan_environment(config.profile);
    apply_cached_task_probe_evidence(config, &mut tools, None, None);
    tools
}

fn apply_cached_task_probe_evidence(
    config: &RunnerConfig,
    tools: &mut [ToolCandidate],
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
) {
    let connection_identity = if runner_session_id.is_none() || tenant_id.is_none() {
        crate::connection::load_connection(&config.connection_store_root())
            .ok()
            .flatten()
    } else {
        None
    };
    let current_session = runner_session_id
        .map(str::to_string)
        .or_else(|| {
            connection_identity
                .as_ref()
                .and_then(|value| value.runner_session_id.clone())
        })
        .or_else(|| {
            connection_identity
                .as_ref()
                .and_then(|value| crate::connection::token_runner_session_id(&value.control_token))
        });
    let current_tenant = tenant_id
        .map(str::to_string)
        .or_else(|| {
            connection_identity
                .as_ref()
                .and_then(|value| value.tenant_id.clone())
        })
        .or_else(|| {
            connection_identity
                .as_ref()
                .and_then(|value| crate::connection::token_tenant_id(&value.control_token))
        });
    let entries = load_task_probe_evidence(&config.data_root);
    for tool in tools {
        apply_task_probe_evidence(
            tool,
            &entries,
            &config.runner_id,
            current_session.as_deref(),
            current_tenant.as_deref(),
        );
    }
}

fn apply_fresh_task_probe_evidence(
    config: &RunnerConfig,
    tools: &mut [ToolCandidate],
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
) {
    let now_ms = current_time_ms();
    let entries = load_task_probe_evidence(&config.data_root)
        .into_iter()
        .filter(|entry| entry.expires_at_ms > now_ms)
        .collect::<Vec<_>>();
    for tool in tools {
        apply_task_probe_evidence(
            tool,
            &entries,
            &config.runner_id,
            runner_session_id,
            tenant_id,
        );
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolTaskCheck {
    pub state: String,
    pub prompt: String,
    pub response: Option<String>,
    pub reason_code: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolVerificationResult {
    pub tool: ToolCandidate,
    pub task_check: Option<ToolTaskCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskProbeEvidence {
    runner_id: String,
    runner_session_id: Option<String>,
    tenant_id: Option<String>,
    tool_id: String,
    adapter_id: String,
    fingerprint: String,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    version_probe_state: ProbeState,
    #[serde(default)]
    auth_state: Option<CapabilityDimension>,
    #[serde(default)]
    health_state: Option<CapabilityDimension>,
    #[serde(default)]
    availability_state: Option<CapabilityDimension>,
    state: ProbeState,
    reason_code: Option<String>,
    evidence_ref: String,
    observed_at_ms: u64,
    expires_at_ms: u64,
}

fn current_time_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .min(u128::from(u64::MAX)) as u64
}

fn task_probe_evidence_path(data_root: &str) -> PathBuf {
    Path::new(data_root).join(TASK_PROBE_EVIDENCE_FILE)
}

fn task_probe_evidence_ref(evidence: &TaskProbeEvidence) -> String {
    let identity = json!({
        "runnerId": evidence.runner_id.as_str(),
        "runnerSessionId": evidence.runner_session_id.as_deref(),
        "tenantId": evidence.tenant_id.as_deref(),
        "toolId": evidence.tool_id.as_str(),
        "adapterId": evidence.adapter_id.as_str(),
        "fingerprint": evidence.fingerprint.as_str(),
        "version": evidence.version.as_deref(),
        "versionProbeState": evidence.version_probe_state,
        "authState": evidence.auth_state,
        "healthState": evidence.health_state,
        "availabilityState": evidence.availability_state,
        "taskProbeState": evidence.state,
        "reasonCode": evidence.reason_code.as_deref(),
        "observedAtMs": evidence.observed_at_ms,
        "expiresAtMs": evidence.expires_at_ms,
    });
    let bytes = serde_json::to_vec(&identity).unwrap_or_default();
    format!("runner-task-probe:sha256:{:x}", Sha256::digest(bytes))
}

fn load_task_probe_evidence(data_root: &str) -> Vec<TaskProbeEvidence> {
    let path = task_probe_evidence_path(data_root);
    let Ok(metadata) = fs::metadata(&path) else {
        return Vec::new();
    };
    if metadata.len() > MAX_TASK_PROBE_EVIDENCE_BYTES {
        return Vec::new();
    }
    let Ok(bytes) = fs::read(path) else {
        return Vec::new();
    };
    let Ok(entries) = serde_json::from_slice::<Vec<TaskProbeEvidence>>(&bytes) else {
        return Vec::new();
    };
    let now_ms = current_time_ms();
    entries
        .into_iter()
        .filter(|entry| {
            entry
                .expires_at_ms
                .saturating_add(TASK_PROBE_EVIDENCE_RETENTION.as_millis() as u64)
                > now_ms
                && entry.expires_at_ms > entry.observed_at_ms
                && entry.expires_at_ms.saturating_sub(entry.observed_at_ms)
                    <= TASK_PROBE_EVIDENCE_TTL.as_millis() as u64
                && entry.evidence_ref == task_probe_evidence_ref(entry)
                && entry.evidence_ref.len() <= 96
                && entry.tool_id.len() <= 128
                && entry.adapter_id.len() <= 128
                && entry.fingerprint.len() <= 256
                && entry
                    .reason_code
                    .as_deref()
                    .is_none_or(|reason| reason.starts_with("task_probe_") && reason.len() <= 96)
        })
        .take(128)
        .collect()
}

fn save_task_probe_evidence(
    config: &RunnerConfig,
    tool: &ToolCandidate,
    state: ProbeState,
    reason_code: Option<&str>,
) -> Result<TaskProbeEvidence, String> {
    let adapter_id = tool
        .adapter_id
        .as_deref()
        .ok_or_else(|| "RUNNER_TASK_PROBE_ADAPTER_MISSING".to_string())?;
    let connection = crate::connection::load_connection(&config.connection_store_root())
        .ok()
        .flatten();
    let runner_session_id = connection
        .as_ref()
        .and_then(|value| value.runner_session_id.clone())
        .or_else(|| {
            connection
                .as_ref()
                .and_then(|value| crate::connection::token_runner_session_id(&value.control_token))
        });
    let tenant_id = connection
        .as_ref()
        .and_then(|value| value.tenant_id.clone())
        .or_else(|| {
            connection
                .as_ref()
                .and_then(|value| crate::connection::token_tenant_id(&value.control_token))
        });
    let observed_at_ms = current_time_ms();
    let expires_at_ms = observed_at_ms.saturating_add(TASK_PROBE_EVIDENCE_TTL.as_millis() as u64);
    let mut evidence = TaskProbeEvidence {
        runner_id: config.runner_id.clone(),
        runner_session_id,
        tenant_id,
        tool_id: tool.tool_id.clone(),
        adapter_id: adapter_id.to_string(),
        fingerprint: tool.fingerprint.clone(),
        version: tool.version.clone(),
        version_probe_state: tool.version_probe_state,
        auth_state: Some(tool.auth_state),
        health_state: Some(tool.health_state),
        availability_state: Some(tool.availability_state),
        state,
        reason_code: reason_code.map(str::to_string),
        evidence_ref: String::new(),
        observed_at_ms,
        expires_at_ms,
    };
    evidence.evidence_ref = task_probe_evidence_ref(&evidence);

    let _guard = TASK_PROBE_EVIDENCE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_LOCK_FAILED")?;
    let path = task_probe_evidence_path(&config.data_root);
    let root = path
        .parent()
        .ok_or_else(|| "RUNNER_TASK_PROBE_EVIDENCE_PATH_INVALID".to_string())?;
    fs::create_dir_all(root).map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_WRITE_FAILED")?;
    let mut entries = load_task_probe_evidence(&config.data_root);
    entries.retain(|entry| entry.tool_id != tool.tool_id);
    entries.push(evidence.clone());
    let bytes =
        serde_json::to_vec(&entries).map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_SERIALIZE_FAILED")?;
    let temp = root.join(format!(
        ".{TASK_PROBE_EVIDENCE_FILE}.tmp-{}",
        std::process::id()
    ));
    fs::write(&temp, bytes).map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_WRITE_FAILED")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&temp, fs::Permissions::from_mode(0o600))
            .map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_PERMISSION_FAILED")?;
    }
    #[cfg(windows)]
    if path.exists() {
        fs::remove_file(&path).map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_REPLACE_FAILED")?;
    }
    fs::rename(temp, path).map_err(|_| "RUNNER_TASK_PROBE_EVIDENCE_REPLACE_FAILED")?;
    Ok(evidence)
}

fn apply_task_probe_evidence(
    tool: &mut ToolCandidate,
    entries: &[TaskProbeEvidence],
    runner_id: &str,
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
) {
    let Some(evidence) = entries.iter().rev().find(|entry| {
        entry.runner_id == runner_id
            && entry.tool_id == tool.tool_id
            && Some(entry.adapter_id.as_str()) == tool.adapter_id.as_deref()
            && entry.fingerprint == tool.fingerprint
            && entry.runner_session_id.as_deref() == runner_session_id
            && entry.tenant_id.as_deref() == tenant_id
    }) else {
        return;
    };
    tool.task_probe_state = evidence.state;
    tool.task_probe_observed_at_ms = Some(evidence.observed_at_ms);
    tool.task_probe_expires_at_ms = Some(evidence.expires_at_ms);
    tool.task_probe_evidence_ref = Some(evidence.evidence_ref.clone());
    if tool.version_probe_state == ProbeState::NotRun {
        tool.version = evidence.version.clone();
        tool.version_probe_state = evidence.version_probe_state;
    }
    if tool.auth_state == CapabilityDimension::Unknown {
        if let Some(auth_state) = evidence.auth_state {
            tool.auth_state = auth_state;
        }
    }
    if tool.health_state == CapabilityDimension::Unknown {
        if let Some(health_state) = evidence.health_state {
            tool.health_state = health_state;
        }
    }
    if tool.availability_state == CapabilityDimension::Unknown {
        if let Some(availability_state) = evidence.availability_state {
            tool.availability_state = availability_state;
        }
    }
    tool.reason_codes
        .retain(|code| !code.starts_with("task_probe_"));
    if let Some(reason_code) = evidence.reason_code.as_ref() {
        tool.reason_codes.push(reason_code.clone());
    } else if evidence.state == ProbeState::Passed {
        tool.reason_codes.push("task_probe_ok".into());
    }
    if evidence.state == ProbeState::Passed
        && tool.version_probe_state == ProbeState::Passed
        && tool.auth_state == CapabilityDimension::Ready
        && tool.health_state == CapabilityDimension::Ready
        && tool.availability_state == CapabilityDimension::Ready
    {
        tool.trust_state = TrustState::Ready;
    } else if matches!(
        tool.adapter_id.as_deref(),
        Some("codex.v1" | "claude.v1" | "microsoft-copilot.v1")
    ) && tool.trust_state == TrustState::Ready
    {
        tool.trust_state = TrustState::Probed;
    }
}

fn task_probe_renewal_due(state: ProbeState, expires_at_ms: Option<u64>, now_ms: u64) -> bool {
    state != ProbeState::Passed
        || expires_at_ms.is_none_or(|expires_at| {
            expires_at <= now_ms.saturating_add(TASK_PROBE_RENEW_BEFORE.as_millis() as u64)
        })
}

fn task_probe_renewal_key(
    runner_id: &str,
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
    tool: &ToolCandidate,
) -> String {
    format!(
        "{}\0{}\0{}\0{}\0{}",
        runner_id,
        runner_session_id.unwrap_or(""),
        tenant_id.unwrap_or(""),
        tool.tool_id,
        tool.fingerprint
    )
}

fn renew_task_probe_if_due(
    config: &RunnerConfig,
    tool: &mut ToolCandidate,
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
) {
    if !matches!(
        tool.adapter_id.as_deref(),
        Some("codex.v1" | "claude.v1" | "microsoft-copilot.v1")
    ) || !task_probe_renewal_due(
        tool.task_probe_state,
        tool.task_probe_expires_at_ms,
        current_time_ms(),
    ) {
        return;
    }
    let key = task_probe_renewal_key(&config.runner_id, runner_session_id, tenant_id, tool);
    let attempts =
        TASK_PROBE_RENEWAL_ATTEMPTS.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
    let Ok(mut attempts) = attempts.lock() else {
        tool.task_probe_state = ProbeState::Failed;
        tool.reason_codes
            .push("task_probe_renewal_state_unavailable".into());
        return;
    };
    let now = std::time::Instant::now();
    attempts
        .retain(|_, last_attempt| now.duration_since(*last_attempt) < Duration::from_secs(60 * 60));
    if attempts.len() >= 64 {
        attempts.clear();
    }
    if attempts
        .get(&key)
        .is_some_and(|last_attempt| now.duration_since(*last_attempt) < TASK_PROBE_RETRY_BACKOFF)
    {
        return;
    }
    attempts.insert(key, now);
    drop(attempts);

    // This uses the registered native adapter's harmless task smoke test. The
    // evidence writer binds the result to this Runner's persisted session,
    // tenant and tool fingerprint; it grants no execution authority.
    match verify_local_tool(config, &tool.tool_id) {
        Ok(result) => *tool = result.tool,
        Err(_) => {
            tool.task_probe_state = ProbeState::Failed;
            tool.reason_codes
                .retain(|code| !code.starts_with("task_probe_"));
            tool.reason_codes.push("task_probe_renewal_failed".into());
            if let Ok(evidence) = save_task_probe_evidence(
                config,
                tool,
                ProbeState::Failed,
                Some("task_probe_renewal_failed"),
            ) {
                apply_task_probe_evidence(
                    tool,
                    std::slice::from_ref(&evidence),
                    &config.runner_id,
                    runner_session_id,
                    tenant_id,
                );
            }
        }
    }
}

#[cfg(test)]
mod task_probe_renewal_tests {
    use super::{task_probe_renewal_due, ProbeState, TASK_PROBE_RENEW_BEFORE};
    use std::time::Duration;

    #[test]
    fn renewal_starts_before_expiry_and_missing_evidence_is_probed() {
        let now = 1_000_000;
        let renew_before = TASK_PROBE_RENEW_BEFORE.as_millis() as u64;
        assert!(task_probe_renewal_due(ProbeState::Passed, None, now));
        assert!(task_probe_renewal_due(
            ProbeState::Passed,
            Some(now + renew_before),
            now
        ));
        assert!(!task_probe_renewal_due(
            ProbeState::Passed,
            Some(now + renew_before + 1),
            now
        ));
        assert!(task_probe_renewal_due(
            ProbeState::Passed,
            Some(now - 1),
            now
        ));
        assert!(task_probe_renewal_due(
            ProbeState::Failed,
            Some(now + 30 * 60_000),
            now
        ));
        assert_eq!(TASK_PROBE_RENEW_BEFORE, Duration::from_secs(600));
    }
}

/// Runs the approved bounded command probe and, when a documented one-shot
/// entrypoint exists, sends a harmless real prompt so a version string is never
/// mistaken for task readiness.
pub fn verify_local_tool(
    config: &RunnerConfig,
    tool_id: &str,
) -> Result<ToolVerificationResult, String> {
    let mut tool = discover_local_tools(config)
        .into_iter()
        .find(|candidate| candidate.tool_id == tool_id)
        .ok_or_else(|| "RUNNER_TOOL_NOT_FOUND".to_string())?;
    let mut task_check = None;
    if tool.executable_path.is_some() && tool.adapter_id.is_some() {
        if !crate::adapters::approved_manifest(&tool) {
            tool.reason_codes = vec!["verify_unsupported".into()];
            tool.task_probe_state = ProbeState::Unsupported;
            return Ok(ToolVerificationResult { tool, task_check });
        }
        match probe_candidate(&tool, Duration::from_secs(5)) {
            Ok(probe) => {
                apply_probe(&mut tool, probe)?;
            }
            Err(error) => {
                let reason = crate::adapters::probe_failure_reason(&error);
                let _ = apply_probe(
                    &mut tool,
                    AdapterProbeResult {
                        version: "version_unavailable".into(),
                        authenticated: false,
                        healthy: false,
                        available: false,
                        reason_codes: vec![reason.into()],
                    },
                );
            }
        }
        if tool.trust_state != TrustState::Degraded {
            let supported = crate::adapters::supports_task_smoke_test(tool.adapter_id.as_deref());
            let (state, response, reason_code) = if supported {
                crate::adapters::run_task_smoke_test(&tool)
            } else {
                ("unsupported", None, Some("task_probe_unsupported".into()))
            };
            if state == "passed" {
                let version = tool.version.clone().unwrap_or_default();
                apply_probe(
                    &mut tool,
                    AdapterProbeResult {
                        version,
                        authenticated: true,
                        healthy: true,
                        available: true,
                        reason_codes: vec!["version_probe_ok".into(), "task_probe_ok".into()],
                    },
                )?;
            }
            task_check = Some(ToolTaskCheck {
                state: state.into(),
                prompt:
                    "สวัสดี ช่วยตอบกลับเป็นภาษาไทยสั้น ๆ ว่า ระบบพร้อมแล้วมีอะไรให้ช่วยไหม โดยไม่ต้องใช้เครื่องมือ"
                        .into(),
                response,
                reason_code,
            });
        }
    }
    if let Some(check) = task_check.as_ref() {
        let state = match check.state.as_str() {
            "passed" => ProbeState::Passed,
            "failed" => ProbeState::Failed,
            "unsupported" => ProbeState::Unsupported,
            _ => ProbeState::NotRun,
        };
        if state != ProbeState::NotRun {
            let evidence = save_task_probe_evidence(
                config,
                &tool,
                state,
                check
                    .reason_code
                    .as_deref()
                    .or_else(|| (state == ProbeState::Passed).then_some("task_probe_ok")),
            )?;
            apply_task_probe_evidence(
                &mut tool,
                std::slice::from_ref(&evidence),
                &config.runner_id,
                evidence.runner_session_id.as_deref(),
                evidence.tenant_id.as_deref(),
            );
        }
    }
    Ok(ToolVerificationResult { tool, task_check })
}

fn apply_bounded_probe(tool: &mut ToolCandidate) {
    match probe_candidate(tool, Duration::from_secs(1)) {
        Ok(probe) => {
            let _ = apply_probe(tool, probe);
        }
        Err(error) => {
            let reason = crate::adapters::probe_failure_reason(&error);
            let _ = apply_probe(
                tool,
                AdapterProbeResult {
                    version: "version_unavailable".into(),
                    authenticated: false,
                    healthy: false,
                    available: false,
                    reason_codes: vec![reason.into()],
                },
            );
        }
    }
}

pub fn connection_status(config: &RunnerConfig, command: &str) -> Result<String, String> {
    connection_status_inner(config, command, None, &mut || {})
}

pub fn connection_status_cancellable(
    config: &RunnerConfig,
    command: &str,
    stop: &AtomicBool,
) -> Result<String, String> {
    connection_status_inner(config, command, Some(stop), &mut || {})
}

fn scan_capability_tools(
    config: &RunnerConfig,
    access_token: &str,
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
    stop: Option<&AtomicBool>,
) -> Result<Option<(Vec<ToolCandidate>, Option<BrowserAuthorizationGrant>)>, String> {
    let browser_grant = runner_session_id.and_then(|session_id| {
        tenant_id.and_then(|tenant_id| {
            crate::connection::token_expiry_ms(access_token).map(|expires_at_ms| {
                build_browser_authorization_grant(
                    &config.runner_id,
                    session_id,
                    tenant_id,
                    expires_at_ms,
                )
            })
        })
    });
    let task_probe_evidence = load_task_probe_evidence(&config.data_root);
    let mut tools = scan_environment(config.profile);
    for tool in &mut tools {
        if tool.executable_path.is_some() && tool.adapter_id.is_some() {
            if matches!(tool.kind, crate::discovery::ToolKind::Browser) {
                if let Some(grant) = browser_grant.as_ref() {
                    match probe_browser_candidate(tool, Duration::from_secs(10), grant) {
                        Ok(probe) => {
                            let _ = apply_probe(tool, probe.result);
                            tool.authorization_evidence_ref =
                                Some(grant.authorization_evidence_ref.clone());
                            tool.probe_evidence_ref = Some(probe.evidence.probe_evidence_ref);
                        }
                        Err(error) => {
                            let reason = crate::adapters::probe_failure_reason(&error);
                            // A failed readiness check must not launch the browser
                            // again merely to collect an optional version string.
                            let _ = apply_probe(
                                tool,
                                AdapterProbeResult {
                                    version: "version_unavailable".into(),
                                    authenticated: true,
                                    healthy: false,
                                    available: false,
                                    reason_codes: vec![
                                        "runner_session_authorized".into(),
                                        reason.into(),
                                    ],
                                },
                            );
                            tool.authorization_evidence_ref =
                                Some(grant.authorization_evidence_ref.clone());
                        }
                    }
                } else {
                    apply_bounded_probe(tool);
                }
            } else {
                apply_bounded_probe(tool);
            }
            if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
                return Ok(None);
            }
            apply_task_probe_evidence(
                tool,
                &task_probe_evidence,
                &config.runner_id,
                runner_session_id,
                tenant_id,
            );
            if matches!(
                tool.adapter_id.as_deref(),
                Some("codex.v1" | "claude.v1" | "microsoft-copilot.v1")
            ) {
                renew_task_probe_if_due(config, tool, runner_session_id, tenant_id);
                tool.authorization_evidence_ref = external_agent_readiness_ref(
                    config,
                    tool,
                    runner_session_id,
                    tenant_id,
                    crate::connection::token_expiry_ms(access_token),
                );
            }
        }
    }
    if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
        return Ok(None);
    }
    Ok(Some((tools, browser_grant)))
}

fn external_agent_readiness_ref(
    config: &RunnerConfig,
    tool: &ToolCandidate,
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
    access_token_expires_at_ms: Option<u64>,
) -> Option<String> {
    let adapter_id = tool.adapter_id.as_deref()?;
    // A login-status/version probe is not proof that the configured harness can
    // complete a model task. Bind this reference to a recent real task probe;
    // it still grants no provider policy, job lease or SPEC-224 authority.
    if tool.trust_state != TrustState::Ready
        || tool.auth_state != CapabilityDimension::Ready
        || tool.version_probe_state != ProbeState::Passed
        || tool.task_probe_state != ProbeState::Passed
        || tool
            .task_probe_evidence_ref
            .as_deref()
            .is_none_or(str::is_empty)
        || tool
            .task_probe_expires_at_ms
            .is_none_or(|expires_at| expires_at <= current_time_ms())
        || !(adapter_id == "codex.v1"
            || adapter_id == crate::copilot_harness::ADAPTER_ID
            || deterministic_certification_adapter_enabled())
        || !matches!(
            adapter_id,
            "codex.v1" | "claude.v1" | "microsoft-copilot.v1"
        )
    {
        return None;
    }
    let session_id = runner_session_id.filter(|value| !value.trim().is_empty())?;
    let tenant_id = tenant_id.filter(|value| !value.trim().is_empty())?;
    let expires_at = access_token_expires_at_ms?.min(snapshot_expiry_ms());
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis();
    if u128::from(expires_at) <= now_ms {
        return None;
    }
    Some(build_external_agent_authorization_ref(
        &config.runner_id,
        session_id,
        tenant_id,
        adapter_id,
        tool.task_probe_evidence_ref.as_deref()?,
        expires_at,
    ))
}

fn connection_status_inner(
    config: &RunnerConfig,
    command: &str,
    stop: Option<&AtomicBool>,
    on_control_recovered: &mut dyn FnMut(),
) -> Result<String, String> {
    let control_url = config
        .control_url
        .as_deref()
        .ok_or_else(|| "RUNNER_CONTROL_URL_REQUIRED".to_string())?;
    let endpoint = ControlEndpoint::from_control_url(control_url)?;
    let modular_discovery = command == MODULAR_DEV_DISCOVERY_COMMAND;
    if modular_discovery {
        validate_modular_dev_discovery_scope(config, &endpoint)?;
    }
    let configured_token = std::env::var("SAH_RUNNER_ACCESS_TOKEN").unwrap_or_default();
    let stored_connection = if configured_token.trim().is_empty() {
        crate::connection::load_or_refresh(config)
            .map_err(|error| crate::connection::safe_refresh_error_code(&error))?
    } else {
        None
    };
    let access_token = if configured_token.trim().is_empty() {
        stored_connection
            .as_ref()
            .map(|connection| connection.control_token.clone())
            .unwrap_or_default()
    } else {
        configured_token.clone()
    };
    if access_token.trim().is_empty() {
        return Err("RUNNER_ACCESS_TOKEN_REQUIRED_FOR_CONTROL".into());
    }

    let runner_session_id = stored_connection
        .as_ref()
        .and_then(|connection| connection.runner_session_id.clone())
        .or_else(|| crate::connection::token_runner_session_id(&access_token));
    let tenant_id = stored_connection
        .as_ref()
        .and_then(|connection| connection.tenant_id.clone())
        .or_else(|| crate::connection::token_tenant_id(&access_token));
    let device_proof = match config.profile {
        crate::config::RunnerProfile::LocalDevice if !configured_token.trim().is_empty() => {
            DeviceProofSigner::from_env(
                config.device_id.as_deref().unwrap_or_default(),
                &access_token,
            )?
        }
        crate::config::RunnerProfile::LocalDevice => stored_connection
            .as_ref()
            .map(|connection| {
                DeviceProofSigner::from_material(
                    &crate::device_proof::DeviceProofMaterial {
                        device_id: connection.device_id.clone(),
                        machine_fingerprint: connection.machine_fingerprint.clone(),
                        public_key_pem: connection.public_key_pem.clone(),
                        private_key_pem: connection.private_key_pem.clone(),
                    },
                    &access_token,
                )
            })
            .transpose()?,
        crate::config::RunnerProfile::SharedContainer => None,
    };
    let native_transport = NativeControlTransport::with_device_proof(
        access_token.clone(),
        std::time::Duration::from_secs(10),
        device_proof,
    )?;
    let mut transport = RotatingControlTransport::new(
        native_transport,
        if configured_token.trim().is_empty() {
            stored_connection.as_ref()
        } else {
            None
        },
        &config.connection_store_root(),
        &access_token,
    );
    transport
        .refresh_credentials_if_changed()
        .map_err(|error| transport_error_code(error).to_owned())?;
    if modular_discovery {
        let (Some(session_id), Some(tenant_id)) = (runner_session_id, tenant_id) else {
            return Err("RUNNER_MODULAR_DISCOVERY_CONNECTION_REQUIRED".into());
        };
        return publish_modular_dev_discovery(
            config,
            &endpoint,
            &mut transport,
            &session_id,
            &tenant_id,
        );
    }
    let snapshot_credential_revision = transport.credential_revision;
    let Some((mut tools, browser_grant)) = scan_capability_tools(
        config,
        transport.access_token(),
        runner_session_id.as_deref(),
        tenant_id.as_deref(),
        stop,
    )?
    else {
        return Ok(json!({"command": command, "state": "stopped"}).to_string());
    };
    let node_kind = match config.profile {
        crate::config::RunnerProfile::LocalDevice => crate::protocol::NodeKind::LocalDevice,
        crate::config::RunnerProfile::SharedContainer => {
            crate::protocol::NodeKind::ManagedContainer
        }
    };
    let mut channel = ControlChannel::default();
    channel.connect();
    channel.authenticated();
    let snapshot = capability_snapshot(
        config,
        &tools,
        runner_session_id.as_deref(),
        tenant_id.as_deref(),
        config.job_id.as_deref(),
        endpoint.control_plane_origin(),
    );
    let mut execution_snapshot = snapshot.clone();
    let snapshot_revision = snapshot
        .get("revision")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let correlation_id = format!(
        "runner:{}:{}:{}",
        config.runner_id,
        command,
        current_time_iso()
    );
    let mut capability_envelope = Envelope::new(
        node_kind,
        &config.runner_id,
        config.job_id.as_deref(),
        config.attempt_id.as_deref(),
        config.lease_id.as_deref(),
        json!({ "type": "runner.capabilities.update", "snapshot": snapshot }),
    );
    capability_envelope.correlation_id = correlation_id.clone();
    let capability_event = channel.next_event(capability_envelope)?;
    let mut reconciliation_envelope = Envelope::new(
        node_kind,
        &config.runner_id,
        config.job_id.as_deref(),
        config.attempt_id.as_deref(),
        config.lease_id.as_deref(),
        json!({
            "type": "runner.reconcile",
            "capabilityRevision": snapshot_revision,
            "activeJobs": [],
            "command": command
        }),
    );
    reconciliation_envelope.correlation_id = correlation_id.clone();
    let reconciliation_event = channel.next_event(reconciliation_envelope)?;
    #[cfg(target_os = "linux")]
    let mut session_inventory_events = Vec::new();
    #[cfg(target_os = "linux")]
    if let Some(session_id) = runner_session_id.as_deref() {
        for (batch_index, payload) in build_local_session_inventories(
            Path::new(&config.data_root),
            &config.runner_id,
            session_id,
        )?
        .into_iter()
        .enumerate()
        {
            let mut envelope = Envelope::new(
                node_kind,
                &config.runner_id,
                config.job_id.as_deref(),
                config.attempt_id.as_deref(),
                config.lease_id.as_deref(),
                payload,
            );
            envelope.correlation_id = format!("{correlation_id}:sessions:{batch_index}");
            session_inventory_events.push(channel.next_event(envelope)?);
        }
    }
    let snapshot_count = capability_event
        .payload
        .get("snapshot")
        .and_then(|snapshot| snapshot.get("toolInventory"))
        .and_then(serde_json::Value::as_array)
        .map_or(0, Vec::len);
    let mut coordinator = TransportCoordinator::new(endpoint.clone(), 128)?;
    coordinator.enqueue(capability_event)?;
    coordinator.enqueue(reconciliation_event)?;
    #[cfg(target_os = "linux")]
    for event in session_inventory_events {
        coordinator.enqueue(event)?;
    }
    let mut delivery = json!({ "delivery": "accepted" });
    let startup_event_count = coordinator.reconcile("startup").pending_events;
    let mut unavailable_retries = 0;
    for _attempt in 0..startup_event_count.saturating_add(1) {
        match coordinator.flush_one(&mut transport) {
            Ok(Some(ack)) => {
                if !matches!(
                    ack,
                    AckState::Accepted | AckState::Applied | AckState::Duplicate
                ) {
                    delivery = json!({
                        "delivery": "rejected",
                        "ackState": format!("{ack:?}")
                    });
                    break;
                }
                if coordinator.reconcile("delivery").pending_events > 0 {
                    continue;
                }
                delivery = json!({
                    "delivery": delivery_transport_label(coordinator.mode()),
                    "ack": ack,
                });
                break;
            }
            Ok(None) => break,
            Err(TransportError::Unavailable) if unavailable_retries == 0 => {
                unavailable_retries += 1;
                continue;
            }
            Err(error) => {
                if error == TransportError::CredentialBindingMismatch {
                    return Err(transport_error_code(error).to_owned());
                }
                delivery = json!({ "delivery": "queued", "error": transport_error_code(error) });
                break;
            }
        }
    }
    if command == "run" {
        if coordinator.reconcile("runner_startup").pending_events > 0 {
            return Err("RUNNER_STARTUP_RECONCILIATION_INCOMPLETE".into());
        }
        return run_live_control_loop(
            config,
            &endpoint,
            &mut transport,
            &mut channel,
            node_kind,
            snapshot_credential_revision,
            &mut tools,
            &mut execution_snapshot,
            browser_grant,
            stop,
            on_control_recovered,
        );
    }
    let report = coordinator.reconcile("runner_startup");
    Ok(json!({
        "command": command,
        "state": if report.pending_events == 0 { "connected" } else { "reconciling" },
        "transport": "wss_fast_path_with_https_fallback",
        "deliveryTransport": delivery_transport_label(coordinator.mode()),
        "delivery": delivery,
        "capabilitySnapshot": snapshot_evidence(&execution_snapshot),
        "snapshotToolCount": snapshot_count,
        "pendingEvents": report.pending_events,
        "unknownActiveScopes": report.unknown_active_scopes,
        "credentials": "accepted_from_environment_and_redacted"
    })
    .to_string())
}

fn validate_modular_dev_discovery_scope(
    config: &RunnerConfig,
    endpoint: &ControlEndpoint,
) -> Result<(), String> {
    if !cfg!(target_os = "linux")
        || config.profile != crate::config::RunnerProfile::LocalDevice
        || endpoint.https_url
            != format!("{MODULAR_DEV_DISCOVERY_ORIGIN}/api/runners/{}/control", config.runner_id)
        || config.job_id.is_some()
        || config.attempt_id.is_some()
        || config.lease_id.is_some()
    {
        return Err("RUNNER_MODULAR_DISCOVERY_SCOPE_INVALID".into());
    }
    Ok(())
}

fn publish_modular_dev_discovery(
    config: &RunnerConfig,
    endpoint: &ControlEndpoint,
    transport: &mut impl ControlTransport,
    session_id: &str,
    tenant_id: &str,
) -> Result<String, String> {
    let root = Path::new(&config.data_root);
    fs::create_dir_all(root).map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(root.join("modular-discovery-sequence.lock"))
        .map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    fs2::FileExt::try_lock_exclusive(&lock).map_err(|_| "RUNNER_MODULAR_SEQUENCE_BUSY")?;
    let sequence = reserve_modular_discovery_sequence(root, current_time_ms())?;

    // PATH discovery does not run the tools or grant execution capabilities.
    let tools = scan_environment(config.profile)
        .into_iter()
        .filter(|tool| tool.adapter_id.is_some() && tool.executable_path.is_some())
        .collect::<Vec<_>>();
    let mut snapshot = capability_snapshot(
        config,
        &tools,
        Some(session_id),
        Some(tenant_id),
        None,
        endpoint.control_plane_origin(),
    );
    let revision = format!("snapshot:{}:discovery:{sequence}", config.runner_id);
    snapshot["revision"] = json!(revision);
    snapshot["capabilitySnapshotId"] =
        json!(format!("capability:{}:discovery:{sequence}", config.runner_id));
    snapshot["capabilities"] = json!([]);
    snapshot["capabilityInventory"] = json!([]);
    snapshot["runWorkspaces"] = json!([]);

    let mut channel = ControlChannel::with_next_sequence(sequence);
    channel.connect();
    channel.authenticated();
    for payload in [
        json!({ "type": "runner.capabilities.update", "snapshot": snapshot }),
        json!({
            "type": "runner.reconcile",
            "capabilityRevision": revision,
            "activeJobs": [],
            "command": MODULAR_DEV_DISCOVERY_COMMAND
        }),
    ] {
        let mut event = Envelope::new(
            NodeKind::LocalDevice,
            &config.runner_id,
            None,
            None,
            None,
            payload,
        );
        event.correlation_id = format!("runner:{}:discovery:{sequence}", config.runner_id);
        let event = channel.next_event(event)?;
        let ack = transport
            .send_https(&endpoint.https_url, &event)
            .map_err(|error| transport_error_code(error).to_owned())?;
        if !matches!(ack, AckState::Applied | AckState::Duplicate) {
            return Err("RUNNER_MODULAR_DISCOVERY_NOT_APPLIED".into());
        }
    }
    Ok(json!({
        "command": MODULAR_DEV_DISCOVERY_COMMAND,
        "state": "observed",
        "deliveryTransport": "https",
        "capabilitySnapshotRevision": revision,
        "harnessesDiscovered": tools.len(),
        "dispatchReady": false,
    })
    .to_string())
}

// Reserve both event numbers before publication. The caller keeps the lock
// through delivery so concurrent instances cannot send the pairs out of order.
fn reserve_modular_discovery_sequence(root: &Path, now_ms: u64) -> Result<u64, String> {
    use std::io::Write;

    let state_path = root.join("modular-discovery-sequence");
    let next = match fs::read_to_string(&state_path) {
        Ok(value) => value
            .trim()
            .parse::<u64>()
            .map_err(|_| "RUNNER_MODULAR_SEQUENCE_INVALID")?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => 1,
        Err(_) => return Err("RUNNER_MODULAR_SEQUENCE_UNAVAILABLE".into()),
    };
    let start = next.max(now_ms);
    let following = start
        .checked_add(2)
        .filter(|value| *value <= MAX_SAFE_JS_INTEGER)
        .ok_or("RUNNER_MODULAR_SEQUENCE_INVALID")?;
    let mut temporary =
        tempfile::NamedTempFile::new_in(root).map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    writeln!(temporary, "{following}").map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    temporary
        .persist(&state_path)
        .map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    fs::File::open(root)
        .and_then(|directory| directory.sync_all())
        .map_err(|_| "RUNNER_MODULAR_SEQUENCE_UNAVAILABLE")?;
    Ok(start)
}

fn delivery_transport_label(mode: TransportMode) -> &'static str {
    match mode {
        TransportMode::WssFastPath => "wss",
        TransportMode::HttpsDurableFallback => "https_fallback",
    }
}

fn snapshot_evidence(snapshot: &serde_json::Value) -> serde_json::Value {
    let browser = snapshot
        .get("computerUse")
        .and_then(|value| value.get("browser"));
    let manifest = browser.and_then(|value| value.get("manifest"));
    let browser_tool = snapshot
        .get("toolInventory")
        .and_then(serde_json::Value::as_array)
        .and_then(|tools| {
            tools.iter().find(|tool| {
                tool.get("toolId").and_then(serde_json::Value::as_str) == Some("browser")
            })
        });
    json!({
        "runnerId": snapshot.get("runnerId"),
        "tenantId": snapshot.get("tenantId"),
        "runnerSessionId": snapshot.get("runnerSessionId"),
        "capabilitySnapshotId": snapshot.get("capabilitySnapshotId"),
        "controlPlaneOrigin": snapshot.get("controlPlaneOrigin"),
        "revision": snapshot.get("revision"),
        "observedAt": snapshot.get("observedAt"),
        "expiresAt": snapshot.get("expiresAt"),
        "browser": {
            "availabilityState": browser.and_then(|value| value.get("availabilityState")),
            "authState": browser.and_then(|value| value.get("authState")),
            "probeState": browser.and_then(|value| value.get("probeState")),
            "discoverySource": browser_tool.and_then(|value| value.get("discoverySource")),
            "browserEngine": manifest.and_then(|value| value.get("browserEngine")),
            "browserVersion": manifest.and_then(|value| value.get("browserVersion")),
            "authorizationEvidenceRef": manifest.and_then(|value| value.get("authorizationEvidenceRef")),
            "probeEvidenceRef": manifest.and_then(|value| value.get("probeEvidenceRef")),
        }
    })
}

fn rebind_capability_snapshot(
    config: &RunnerConfig,
    channel: &mut ControlChannel,
    browser_grant: Option<&BrowserAuthorizationGrant>,
    snapshot: &serde_json::Value,
) -> Result<(), String> {
    let browser_manifest = snapshot
        .get("computerUse")
        .and_then(|value| value.get("browser"))
        .and_then(|value| value.get("manifest"))
        .unwrap_or(&serde_json::Value::Null);
    let browser_ready = snapshot
        .get("computerUse")
        .and_then(|value| value.get("browser"))
        .and_then(|value| value.get("availabilityState"))
        .and_then(serde_json::Value::as_str)
        == Some("available")
        && browser_manifest
            .get("authState")
            .and_then(serde_json::Value::as_str)
            == Some("authenticated")
        && browser_manifest
            .get("probeState")
            .and_then(serde_json::Value::as_str)
            == Some("ready")
        && browser_manifest
            .get("supports")
            .and_then(|value| value.get("structuredObservation"))
            .and_then(serde_json::Value::as_bool)
            == Some(true);
    let required = |key: &str, error: &str| {
        snapshot
            .get(key)
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| error.to_string())
    };
    channel.bind_execution(RunnerExecutionBinding {
        runner_id: config.runner_id.clone(),
        tenant_id: required("tenantId", "RUNNER_TENANT_REQUIRED")?.to_string(),
        runner_session_id: required("runnerSessionId", "RUNNER_SESSION_REQUIRED")?.to_string(),
        capability_snapshot_id: required(
            "capabilitySnapshotId",
            "RUNNER_CAPABILITY_SNAPSHOT_REQUIRED",
        )?
        .to_string(),
        capability_snapshot_revision: required("revision", "RUNNER_CAPABILITY_REVISION_REQUIRED")?
            .to_string(),
        control_plane_origin: required(
            "controlPlaneOrigin",
            "RUNNER_CONTROL_PLANE_ORIGIN_REQUIRED",
        )?
        .to_string(),
        capability_expires_at: required("expiresAt", "RUNNER_CAPABILITY_EXPIRY_REQUIRED")?
            .to_string(),
        browser_ready,
        authorization_grant_ref: browser_grant
            .map(|grant| grant.authorization_evidence_ref.clone())
            .unwrap_or_default(),
    });
    let external_agent_adapters = snapshot
        .get("toolInventory")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|tool| {
            let adapter = tool.get("adapterId").and_then(serde_json::Value::as_str)?;
            let ready = tool.get("trustState").and_then(serde_json::Value::as_str) == Some("ready")
                && tool
                    .get("availabilityState")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|state| matches!(state, "available" | "busy"))
                && tool
                    .get("authState")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|state| matches!(state, "authenticated" | "not_required"))
                && tool
                    .get("versionProbeState")
                    .and_then(serde_json::Value::as_str)
                    == Some("passed")
                && tool
                    .get("taskProbeState")
                    .and_then(serde_json::Value::as_str)
                    == Some("passed")
                && tool
                    .get("taskProbeEvidenceRef")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|value| !value.is_empty())
                && tool
                    .get("taskProbeExpiresAtMs")
                    .and_then(serde_json::Value::as_u64)
                    .is_some_and(|expires_at| expires_at > current_time_ms());
            (ready && matches!(adapter, "codex.v1" | "claude.v1" | "microsoft-copilot.v1"))
                .then(|| adapter.to_string())
        })
        .collect();
    channel.bind_external_agent_adapters(external_agent_adapters);
    channel.bind_external_agent_authorization_refs(
        snapshot
            .get("toolInventory")
            .and_then(serde_json::Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|tool| {
                let adapter = tool.get("adapterId").and_then(serde_json::Value::as_str)?;
                let evidence = tool
                    .get("authorizationEvidenceRef")
                    .and_then(serde_json::Value::as_str)?;
                matches!(adapter, "codex.v1" | "claude.v1" | "microsoft-copilot.v1")
                    .then(|| (adapter.to_string(), evidence.to_string()))
            })
            .collect(),
    );
    Ok(())
}

struct RotatingControlTransport {
    inner: NativeControlTransport,
    data_root: Option<String>,
    binding: Option<crate::connection::StoredRunnerConnection>,
    current_token: String,
    credential_revision: u64,
    last_rotation_at: Option<String>,
    last_wss_auth_acknowledged_at: Option<String>,
    last_control_plane_heartbeat_acknowledged_at_ms: Option<u64>,
    last_capability_acknowledged_at: Option<String>,
    last_capability_snapshot_revision: Option<String>,
    last_capability_correlation_id: Option<String>,
    last_capability_ack_state: Option<String>,
    last_capability_http_status: Option<u16>,
    last_capability_error_code: Option<String>,
    wss_transport_recreated: bool,
    last_failure_code: Option<String>,
    last_failure_at: Option<String>,
}

impl RotatingControlTransport {
    fn new(
        inner: NativeControlTransport,
        binding: Option<&crate::connection::StoredRunnerConnection>,
        data_root: &str,
        access_token: &str,
    ) -> Self {
        let transport = Self {
            inner,
            data_root: binding.map(|_| data_root.to_owned()),
            binding: binding.cloned(),
            current_token: access_token.to_owned(),
            credential_revision: u64::from(binding.is_some()),
            last_rotation_at: None,
            last_wss_auth_acknowledged_at: None,
            last_control_plane_heartbeat_acknowledged_at_ms: None,
            last_capability_acknowledged_at: None,
            last_capability_snapshot_revision: None,
            last_capability_correlation_id: None,
            last_capability_ack_state: None,
            last_capability_http_status: None,
            last_capability_error_code: None,
            wss_transport_recreated: false,
            last_failure_code: None,
            last_failure_at: None,
        };
        transport.publish_runtime_diagnostics();
        transport
    }

    fn access_token(&self) -> &str {
        &self.current_token
    }

    fn refresh_credentials_if_changed(&mut self) -> Result<bool, TransportError> {
        match self.refresh_credentials_from_store() {
            Ok(changed) => {
                if changed {
                    self.last_failure_code = None;
                    self.last_failure_at = None;
                }
                self.publish_runtime_diagnostics();
                Ok(changed)
            }
            Err(error) => {
                if !self
                    .last_failure_code
                    .as_deref()
                    .is_some_and(|code| code.starts_with("RUNNER_REFRESH_"))
                {
                    self.last_failure_code = Some(transport_error_code(error).to_owned());
                }
                self.last_failure_at = Some(current_time_iso());
                self.publish_runtime_diagnostics();
                Err(error)
            }
        }
    }

    fn refresh_credentials_from_store(&mut self) -> Result<bool, TransportError> {
        self.refresh_credentials_from_store_inner(None)
    }

    fn refresh_credentials_after_rejection(&mut self) -> Result<bool, TransportError> {
        let rejected_token = self.current_token.clone();
        self.refresh_credentials_from_store_inner(Some(&rejected_token))
    }

    fn refresh_credentials_from_store_inner(
        &mut self,
        rejected_token: Option<&str>,
    ) -> Result<bool, TransportError> {
        let (Some(data_root), Some(binding)) = (&self.data_root, &self.binding) else {
            return Ok(false);
        };
        let mut latest = None;
        for attempt in 0..4 {
            match crate::connection::load_connection(data_root) {
                Ok(Some(connection)) => {
                    latest = Some(connection);
                    break;
                }
                Ok(None) => {}
                Err(error) if error == "RUNNER_CONNECTION_STORE_INVALID" => {
                    return Err(TransportError::CredentialInvalid);
                }
                Err(_) => {}
            }
            if attempt < 3 {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        let mut latest = latest.ok_or(TransportError::CredentialStoreUnavailable)?;
        if !same_stored_connection_identity(binding, &latest) {
            return Err(TransportError::CredentialBindingMismatch);
        }
        if rejected_token.is_some()
            || !crate::connection::token_valid_for(&latest.control_token, 60)
        {
            latest = match if let Some(rejected_token) = rejected_token {
                crate::connection::refresh_rejected_access_token(data_root, rejected_token)
            } else {
                crate::connection::load_or_refresh_data_root(data_root)
            } {
                Ok(Some(refreshed)) => refreshed,
                Ok(None) => return Err(TransportError::CredentialStoreUnavailable),
                Err(error) => {
                    let safe_code = crate::connection::safe_refresh_error_code(&error);
                    self.last_failure_code = Some(safe_code.clone());
                    return Err(refresh_error_transport(&safe_code));
                }
            };
            if !same_stored_connection_identity(binding, &latest) {
                return Err(TransportError::CredentialBindingMismatch);
            }
        }
        if latest.control_token == self.current_token {
            return Ok(false);
        }
        let session_matches = binding.runner_session_id.as_deref().is_some_and(|session| {
            crate::connection::token_runner_session_id(&latest.control_token)
                .as_deref()
                .is_none_or(|token_session| token_session == session)
        });
        let tenant_matches = binding.tenant_id.as_deref().is_none_or(|tenant| {
            crate::connection::token_tenant_id(&latest.control_token)
                .as_deref()
                .is_none_or(|token_tenant| token_tenant == tenant)
        });
        if !crate::connection::token_valid_for(&latest.control_token, 60)
            || !session_matches
            || !tenant_matches
        {
            return Err(TransportError::CredentialInvalid);
        }
        let proof = DeviceProofSigner::from_material(
            &crate::device_proof::DeviceProofMaterial {
                device_id: latest.device_id.clone(),
                machine_fingerprint: latest.machine_fingerprint.clone(),
                public_key_pem: latest.public_key_pem.clone(),
                private_key_pem: latest.private_key_pem.clone(),
            },
            &latest.control_token,
        )
        .map_err(|_| TransportError::CredentialInvalid)?;
        self.inner
            .replace_credentials(latest.control_token.clone(), Some(proof))
            .map_err(|_| TransportError::CredentialInvalid)?;
        self.current_token = latest.control_token;
        self.credential_revision = self.credential_revision.saturating_add(1);
        self.last_rotation_at = Some(current_time_iso());
        self.last_wss_auth_acknowledged_at = None;
        self.last_control_plane_heartbeat_acknowledged_at_ms = None;
        self.last_capability_acknowledged_at = None;
        self.last_capability_snapshot_revision = None;
        self.last_capability_correlation_id = None;
        self.last_capability_ack_state = None;
        self.last_capability_http_status = None;
        self.last_capability_error_code = None;
        self.wss_transport_recreated = true;
        Ok(true)
    }

    fn recover_rejected_access_token(&mut self) -> Result<bool, TransportError> {
        match self.refresh_credentials_after_rejection() {
            Ok(changed) => {
                if changed {
                    self.last_failure_code = None;
                    self.last_failure_at = None;
                }
                self.publish_runtime_diagnostics();
                Ok(changed)
            }
            Err(error) => {
                self.last_failure_at = Some(current_time_iso());
                if self.last_failure_code.is_none() {
                    self.last_failure_code = Some(transport_error_code(error).to_owned());
                }
                self.publish_runtime_diagnostics();
                Err(error)
            }
        }
    }

    fn publish_runtime_diagnostics(&self) {
        let value = self.credential_diagnostics(self.last_failure_code.as_deref());
        if let Ok(mut current) = RUNNER_CREDENTIAL_DIAGNOSTICS
            .get_or_init(|| Mutex::new(json!({})))
            .lock()
        {
            *current = value;
        }
    }

    fn receive_server_message(&mut self) -> Result<serde_json::Value, TransportError> {
        // Credential renewal replaces the WSS socket. Let the control loop
        // reconnect on its next pass instead of treating that expected socket
        // replacement as a fatal transport failure.
        if self.refresh_credentials_if_changed()? {
            return Err(TransportError::Idle);
        }
        let message = match self.inner.receive_server_message() {
            Ok(message) => message,
            Err(TransportError::Idle) => return Err(TransportError::Idle),
            Err(error) => {
                self.last_failure_code = Some(transport_error_code(error).to_owned());
                self.last_failure_at = Some(current_time_iso());
                self.publish_runtime_diagnostics();
                return Err(error);
            }
        };
        // A Desktop refresh may race a blocking WSS read. Recheck before the
        // received command is parsed, acknowledged, or executed.
        if self.refresh_credentials_if_changed()? {
            return Err(TransportError::Idle);
        }
        Ok(message)
    }

    fn credential_diagnostics(&self, last_failure_code: Option<&str>) -> serde_json::Value {
        json!({
            "credentialRevision": self.credential_revision,
            "credentialRefreshObserved": self.credential_revision > 1,
            "lastCredentialRotationAt": self.last_rotation_at,
            "runtimeCredentialUpdated": self.credential_revision > 1,
            "runtimeCredentialUpdatedAt": self.last_rotation_at,
            "wssTransportRecreated": self.wss_transport_recreated,
            "wssAuthenticationAcknowledged": self.inner.wss_auth_acknowledged(),
            "lastWssAuthenticationAcknowledgedAt": self.last_wss_auth_acknowledged_at,
            "lastControlPlaneHeartbeatAcknowledgedAtMs": self.last_control_plane_heartbeat_acknowledged_at_ms,
            "lastCapabilityPublicationAcknowledgedAt": self.last_capability_acknowledged_at,
            "lastCapabilitySnapshotRevision": self.last_capability_snapshot_revision,
            "lastCapabilityPublicationCorrelationId": self.last_capability_correlation_id,
            "lastCapabilityPublicationAckState": self.last_capability_ack_state,
            "lastCapabilityPublicationHttpStatus": self.last_capability_http_status,
            "lastCapabilityPublicationErrorCode": self.last_capability_error_code,
            "lastFailureCode": last_failure_code,
            "lastFailureAt": self.last_failure_at,
        })
    }
}

fn transport_error_code(error: TransportError) -> &'static str {
    match error {
        TransportError::Unavailable => "RUNNER_TRANSPORT_UNAVAILABLE",
        TransportError::Idle => "RUNNER_TRANSPORT_IDLE",
        TransportError::Unauthorized(_) => "RUNNER_TRANSPORT_UNAUTHORIZED",
        TransportError::Protocol => "RUNNER_TRANSPORT_PROTOCOL_ERROR",
        TransportError::Rejected => "RUNNER_TRANSPORT_REJECTED",
        TransportError::HttpRejected(_) => "RUNNER_TRANSPORT_HTTP_REJECTED",
        TransportError::CredentialStoreUnavailable => "RUNNER_CREDENTIAL_STORE_UNAVAILABLE",
        TransportError::CredentialBindingMismatch => "RUNNER_CREDENTIAL_SESSION_BINDING_MISMATCH",
        TransportError::CredentialInvalid => "RUNNER_CREDENTIAL_INVALID",
    }
}

fn ack_state_label(state: AckState) -> &'static str {
    match state {
        AckState::Accepted => "accepted",
        AckState::Applied => "applied",
        AckState::Rejected => "rejected",
        AckState::Unknown => "unknown",
        AckState::Duplicate => "duplicate",
        AckState::OutOfOrder => "out_of_order",
    }
}

fn transport_http_status(error: TransportError) -> Option<u16> {
    match error {
        TransportError::Unauthorized(status) | TransportError::HttpRejected(status) => Some(status),
        _ => None,
    }
}

fn refresh_error_transport(safe_code: &str) -> TransportError {
    if safe_code.starts_with("RUNNER_CONNECT_REQUEST_REJECTED_401")
        || safe_code.starts_with("RUNNER_CONNECT_REQUEST_REJECTED_403")
        || safe_code.starts_with("RUNNER_CONNECT_REQUEST_REJECTED_409")
        || safe_code.contains("CREDENTIAL_EXPIRED")
        || safe_code.contains("CREDENTIAL_REVOKED")
        || safe_code.contains("SIGNATURE_INVALID")
        || safe_code.contains("DEVICE_BINDING_MISMATCH")
        || safe_code.contains("SESSION_MISMATCH")
        || safe_code.contains("RUNNER_REVOKED")
        || safe_code.contains("NOT_ENROLLED")
        || safe_code.contains("SESSION_STALE")
    {
        TransportError::CredentialInvalid
    } else if safe_code.starts_with("RUNNER_CONNECT_")
        || safe_code == "RUNNER_REFRESH_SERVER_STATE_UNAVAILABLE"
    {
        TransportError::Unavailable
    } else if safe_code == "RUNNER_CONNECTION_STORE_READ_FAILED"
        || safe_code == "RUNNER_CONNECTION_STORE_CREATE_FAILED"
        || safe_code == "RUNNER_CONNECTION_STORE_WRITE_FAILED"
        || safe_code == "RUNNER_CONNECTION_STORE_REPLACE_FAILED"
    {
        TransportError::CredentialStoreUnavailable
    } else {
        TransportError::CredentialInvalid
    }
}

impl ControlTransport for RotatingControlTransport {
    fn send_wss(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError> {
        self.refresh_credentials_if_changed()?;
        let is_capability_publication = event
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
            == Some("runner.capabilities.update");
        let is_heartbeat = event
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
            == Some("runner.reconcile");
        if is_capability_publication {
            self.last_capability_acknowledged_at = None;
            self.last_capability_correlation_id = Some(event.correlation_id.clone());
            self.last_capability_ack_state = None;
            self.last_capability_http_status = None;
            self.last_capability_error_code = None;
            self.last_capability_snapshot_revision = event
                .payload
                .get("snapshot")
                .and_then(|snapshot| snapshot.get("revision"))
                .and_then(serde_json::Value::as_str)
                .map(str::to_string);
            self.publish_runtime_diagnostics();
        }
        let ack = match self.inner.send_wss(endpoint, event) {
            Ok(ack) => ack,
            Err(TransportError::Unauthorized(401)) => match self.recover_rejected_access_token() {
                Ok(true) => return Err(TransportError::Idle),
                Ok(false) => return Err(TransportError::Unauthorized(401)),
                Err(error) => {
                    self.last_failure_code = Some(transport_error_code(error).to_owned());
                    self.last_failure_at = Some(current_time_iso());
                    if is_capability_publication {
                        self.last_capability_http_status = Some(401);
                        self.last_capability_error_code =
                            Some(transport_error_code(error).to_owned());
                    }
                    self.publish_runtime_diagnostics();
                    return Err(error);
                }
            },
            Err(error) => {
                self.last_failure_code = Some(transport_error_code(error).to_owned());
                self.last_failure_at = Some(current_time_iso());
                if is_capability_publication {
                    self.last_capability_http_status = transport_http_status(error);
                    self.last_capability_error_code = Some(transport_error_code(error).to_owned());
                }
                self.publish_runtime_diagnostics();
                return Err(error);
            }
        };
        if self.inner.wss_auth_acknowledged() && self.last_wss_auth_acknowledged_at.is_none() {
            self.last_wss_auth_acknowledged_at = Some(current_time_iso());
        }
        let accepted = matches!(
            ack,
            AckState::Accepted | AckState::Applied | AckState::Duplicate
        );
        if is_capability_publication && accepted {
            self.last_capability_acknowledged_at = Some(current_time_iso());
        }
        if is_capability_publication {
            self.last_capability_ack_state = Some(ack_state_label(ack).to_owned());
            self.last_capability_error_code =
                (!accepted).then(|| "RUNNER_CONTROL_EVENT_REJECTED".to_owned());
        }
        if is_heartbeat && accepted {
            self.last_control_plane_heartbeat_acknowledged_at_ms = Some(current_time_ms());
        }
        if accepted {
            self.last_failure_code = None;
            self.last_failure_at = None;
        } else {
            self.last_failure_code = Some("RUNNER_CONTROL_EVENT_REJECTED".into());
            self.last_failure_at = Some(current_time_iso());
        }
        self.publish_runtime_diagnostics();
        Ok(ack)
    }

    fn send_https(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError> {
        self.refresh_credentials_if_changed()?;
        let is_capability_publication = event
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
            == Some("runner.capabilities.update");
        let is_heartbeat = event
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
            == Some("runner.reconcile");
        if is_capability_publication {
            self.last_capability_acknowledged_at = None;
            self.last_capability_correlation_id = Some(event.correlation_id.clone());
            self.last_capability_ack_state = None;
            self.last_capability_http_status = None;
            self.last_capability_error_code = None;
            self.last_capability_snapshot_revision = event
                .payload
                .get("snapshot")
                .and_then(|snapshot| snapshot.get("revision"))
                .and_then(serde_json::Value::as_str)
                .map(str::to_string);
            self.publish_runtime_diagnostics();
        }
        match self.inner.send_https(endpoint, event) {
            Ok(ack) => {
                let accepted = matches!(
                    ack,
                    AckState::Accepted | AckState::Applied | AckState::Duplicate
                );
                if is_capability_publication && accepted {
                    self.last_capability_acknowledged_at = Some(current_time_iso());
                }
                if is_capability_publication {
                    self.last_capability_ack_state = Some(ack_state_label(ack).to_owned());
                    self.last_capability_error_code =
                        (!accepted).then(|| "RUNNER_CONTROL_EVENT_REJECTED".to_owned());
                }
                if is_heartbeat && accepted {
                    self.last_control_plane_heartbeat_acknowledged_at_ms = Some(current_time_ms());
                }
                if accepted {
                    self.last_failure_code = None;
                    self.last_failure_at = None;
                } else {
                    self.last_failure_code = Some("RUNNER_CONTROL_EVENT_REJECTED".into());
                    self.last_failure_at = Some(current_time_iso());
                }
                self.publish_runtime_diagnostics();
                Ok(ack)
            }
            Err(TransportError::Unauthorized(401)) => match self.recover_rejected_access_token() {
                Ok(true) => Err(TransportError::Idle),
                Ok(false) => Err(TransportError::Unauthorized(401)),
                Err(error) => {
                    self.last_failure_code = Some(transport_error_code(error).to_owned());
                    self.last_failure_at = Some(current_time_iso());
                    if is_capability_publication {
                        self.last_capability_http_status = Some(401);
                        self.last_capability_error_code =
                            Some(transport_error_code(error).to_owned());
                    }
                    self.publish_runtime_diagnostics();
                    Err(error)
                }
            },
            Err(error) => {
                self.last_failure_code = Some(transport_error_code(error).to_owned());
                self.last_failure_at = Some(current_time_iso());
                if is_capability_publication {
                    self.last_capability_http_status = transport_http_status(error);
                    self.last_capability_error_code = Some(transport_error_code(error).to_owned());
                }
                self.publish_runtime_diagnostics();
                Err(error)
            }
        }
    }
}

fn same_stored_connection_identity(
    expected: &crate::connection::StoredRunnerConnection,
    actual: &crate::connection::StoredRunnerConnection,
) -> bool {
    expected.server_url == actual.server_url
        && expected.runner_id == actual.runner_id
        && expected.device_id == actual.device_id
        && expected.machine_fingerprint == actual.machine_fingerprint
        && expected.public_key_pem == actual.public_key_pem
        && expected.private_key_pem == actual.private_key_pem
        && expected.runner_session_id == actual.runner_session_id
        && expected.tenant_id == actual.tenant_id
}

fn run_live_control_loop(
    config: &RunnerConfig,
    endpoint: &ControlEndpoint,
    transport: &mut RotatingControlTransport,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    snapshot_credential_revision: u64,
    tools: &mut Vec<ToolCandidate>,
    snapshot: &mut serde_json::Value,
    browser_grant: Option<BrowserAuthorizationGrant>,
    stop: Option<&AtomicBool>,
    on_control_recovered: &mut dyn FnMut(),
) -> Result<String, String> {
    let mut external_processes = std::collections::HashMap::<String, ActiveExternalAgent>::new();
    let mut browser_processes = std::collections::HashMap::<String, ActiveBrowserExecution>::new();
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        run_live_control_loop_inner(
            config,
            endpoint,
            transport,
            channel,
            node_kind,
            snapshot_credential_revision,
            tools,
            snapshot,
            browser_grant,
            stop,
            on_control_recovered,
            &mut external_processes,
            &mut browser_processes,
        )
    }));
    match result {
        Ok(result) => {
            if result.is_err() {
                if let Err(error) = &result {
                    record_control_loop_failure(error);
                }
                finish_active_processes(&mut external_processes, &mut browser_processes);
            }
            result
        }
        Err(_) => {
            finish_active_processes(&mut external_processes, &mut browser_processes);
            Err("RUNNER_CONTROL_LOOP_PANICKED".into())
        }
    }
}

/// Keep ownership of child processes until cancellation has completed. A
/// failed kill remains observable as a live Runner worker; the Desktop stop
/// command can time out without reporting the process as stopped.
fn finish_active_processes(
    external_processes: &mut std::collections::HashMap<String, ActiveExternalAgent>,
    browser_processes: &mut std::collections::HashMap<String, ActiveBrowserExecution>,
) {
    loop {
        let external_ids = external_processes.keys().cloned().collect::<Vec<_>>();
        for command_id in external_ids {
            let cancelled = external_processes
                .get_mut(&command_id)
                .is_some_and(|active| active.process.cancel().is_ok());
            if cancelled {
                external_processes.remove(&command_id);
            }
        }

        let browser_ids = browser_processes.keys().cloned().collect::<Vec<_>>();
        for command_id in &browser_ids {
            if let Some(active) = browser_processes.get_mut(command_id) {
                active.process.request_cancel();
            }
        }
        for command_id in browser_ids {
            match browser_processes
                .get_mut(&command_id)
                .map(|active| active.process.try_collect())
            {
                Some(Ok(Some(_))) | Some(Err(_)) => {
                    browser_processes.remove(&command_id);
                }
                Some(Ok(None)) | None => {}
            }
        }

        if external_processes.is_empty() && browser_processes.is_empty() {
            return;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
fn credential_failure_requires_cancellation(error: &str) -> bool {
    error.starts_with("RUNNER_CREDENTIAL_")
}

#[cfg(test)]
mod credential_failure_safety_tests {
    use super::credential_failure_requires_cancellation;

    #[test]
    fn credential_authority_failures_cancel_active_processes() {
        for code in [
            "RUNNER_CREDENTIAL_STORE_UNAVAILABLE",
            "RUNNER_CREDENTIAL_SESSION_BINDING_MISMATCH",
            "RUNNER_CREDENTIAL_INVALID",
        ] {
            assert!(credential_failure_requires_cancellation(code));
        }
        assert!(!credential_failure_requires_cancellation(
            "RUNNER_TRANSPORT_UNAVAILABLE"
        ));
    }
}

#[allow(clippy::too_many_arguments)]
fn run_live_control_loop_inner(
    config: &RunnerConfig,
    endpoint: &ControlEndpoint,
    transport: &mut RotatingControlTransport,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    snapshot_credential_revision: u64,
    tools: &mut Vec<ToolCandidate>,
    snapshot: &mut serde_json::Value,
    mut browser_grant: Option<BrowserAuthorizationGrant>,
    stop: Option<&AtomicBool>,
    on_control_recovered: &mut dyn FnMut(),
    external_processes: &mut std::collections::HashMap<String, ActiveExternalAgent>,
    browser_processes: &mut std::collections::HashMap<String, ActiveBrowserExecution>,
) -> Result<String, String> {
    let tenant_id = snapshot
        .get("tenantId")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_TENANT_REQUIRED".to_string())?
        .to_string();
    let runner_session_id = snapshot
        .get("runnerSessionId")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_SESSION_REQUIRED".to_string())?
        .to_string();
    let control_plane_origin = snapshot
        .get("controlPlaneOrigin")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_CONTROL_PLANE_ORIGIN_REQUIRED".to_string())?
        .to_string();
    let _pairing_relay_poller = crate::connection::PairingRelayPoller::start(config);
    rebind_capability_snapshot(config, channel, browser_grant.as_ref(), snapshot)?;
    let mut receipt_sequences = std::collections::HashMap::<String, u64>::new();
    // Raw input grants arrive over the authenticated socket and remain only in
    // this process memory. They are deliberately excluded from the command and
    // receipt journals.
    let mut input_fetch_grants = std::collections::HashMap::<String, String>::new();
    let mut receipt_journal =
        RunnerReceiptJournal::open(PathBuf::from(&config.data_root).as_path())?;
    receipt_journal
        .rebind_pending_recovery_unknown_receipts(&config.runner_id, &runner_session_id)?;
    replay_pending_runner_receipts(endpoint, transport, &mut receipt_journal)?;
    recover_interrupted_external_agent_commands(
        config,
        endpoint,
        transport,
        channel,
        node_kind,
        &config.runner_id,
        &tenant_id,
        &runner_session_id,
        &control_plane_origin,
        &mut receipt_sequences,
        &mut receipt_journal,
        external_processes,
    )?;
    // The durable startup reconciliation can use HTTPS, but assignments need
    // an authenticated WSS channel. Do not announce recovery before pending
    // receipts and interrupted commands have also been reconciled.
    if transport.inner.wss_auth_acknowledged()
        && transport
            .last_control_plane_heartbeat_acknowledged_at_ms
            .is_some()
    {
        on_control_recovered();
    }
    let mut last_keepalive = std::time::Instant::now();
    let mut last_capability_refresh = std::time::Instant::now();
    let mut revision = snapshot
        .get("revision")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_CAPABILITY_REVISION_REQUIRED".to_string())?
        .to_string();
    let mut last_seen_credential_revision = snapshot_credential_revision;
    let mut force_capability_refresh =
        transport.credential_revision != snapshot_credential_revision;
    loop {
        if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
            finish_active_processes(external_processes, browser_processes);
            return Ok(json!({"command": "run", "state": "stopped"}).to_string());
        }
        if CAPABILITY_REFRESH_REQUESTED.swap(false, Ordering::AcqRel) {
            force_capability_refresh = true;
        }
        let credentials_changed = match transport.refresh_credentials_if_changed() {
            Ok(changed) => changed,
            Err(error) => {
                return Err(transport
                    .last_failure_code
                    .clone()
                    .unwrap_or_else(|| transport_error_code(error).to_owned()));
            }
        };
        if credentials_changed || transport.credential_revision != last_seen_credential_revision {
            // Credential rotation discards the authenticated WSS socket; the
            // replacement server channel restarts outbound sequence numbering.
            channel.reconnect();
            force_capability_refresh = true;
            last_seen_credential_revision = transport.credential_revision;
        }
        if keepalive_due(last_keepalive.elapsed(), CONTROL_CHANNEL_KEEPALIVE_INTERVAL) {
            let keepalive =
                build_keepalive_envelope(channel, node_kind, &config.runner_id, &revision)?;
            match transport.send_wss(&endpoint.wss_url, &keepalive) {
                Ok(AckState::Accepted | AckState::Applied | AckState::Duplicate) => {
                    last_keepalive = std::time::Instant::now();
                    on_control_recovered();
                }
                Ok(other) => return Err(format!("RUNNER_KEEPALIVE_REJECTED_{other:?}")),
                Err(error) => {
                    return Err(format!(
                        "RUNNER_KEEPALIVE_DELIVERY_{}",
                        transport_error_code(error)
                    ))
                }
            }
        }
        if force_capability_refresh
            || keepalive_due(
                last_capability_refresh.elapsed(),
                CAPABILITY_SNAPSHOT_REFRESH_INTERVAL,
            )
        {
            let revision_before_publication = transport.credential_revision;
            let Some((refreshed_tools, refreshed_browser_grant)) = scan_capability_tools(
                config,
                transport.access_token(),
                Some(&runner_session_id),
                Some(&tenant_id),
                stop,
            )?
            else {
                return Ok(json!({"command": "run", "state": "stopped"}).to_string());
            };
            let refreshed_snapshot = capability_snapshot(
                config,
                &refreshed_tools,
                Some(&runner_session_id),
                Some(&tenant_id),
                config.job_id.as_deref(),
                endpoint.control_plane_origin(),
            );
            let mut envelope = Envelope::new(
                node_kind,
                &config.runner_id,
                config.job_id.as_deref(),
                config.attempt_id.as_deref(),
                config.lease_id.as_deref(),
                json!({ "type": "runner.capabilities.update", "snapshot": refreshed_snapshot.clone() }),
            );
            envelope.correlation_id = format!(
                "runner:{}:capabilities:{}",
                config.runner_id,
                current_time_iso()
            );
            let event = channel.next_event(envelope)?;
            match transport.send_wss(&endpoint.wss_url, &event) {
                Ok(AckState::Accepted | AckState::Applied | AckState::Duplicate) => {
                    *tools = refreshed_tools;
                    *snapshot = refreshed_snapshot;
                    browser_grant = refreshed_browser_grant;
                    rebind_capability_snapshot(config, channel, browser_grant.as_ref(), snapshot)?;
                    revision = snapshot
                        .get("revision")
                        .and_then(serde_json::Value::as_str)
                        .ok_or_else(|| "RUNNER_CAPABILITY_REVISION_REQUIRED".to_string())?
                        .to_string();
                    last_capability_refresh = std::time::Instant::now();
                    force_capability_refresh = false;
                    if transport.credential_revision != revision_before_publication {
                        force_capability_refresh = true;
                        last_seen_credential_revision = transport.credential_revision;
                        continue;
                    }
                }
                Ok(other) => return Err(format!("RUNNER_CAPABILITY_REFRESH_REJECTED_{other:?}")),
                Err(error) => {
                    return Err(format!(
                        "RUNNER_CAPABILITY_REFRESH_DELIVERY_{}",
                        transport_error_code(error)
                    ))
                }
            }
        }
        poll_external_agents(
            endpoint,
            transport,
            channel,
            node_kind,
            &mut receipt_sequences,
            external_processes,
            &mut receipt_journal,
        )?;
        poll_browser_executions(
            endpoint,
            transport,
            channel,
            node_kind,
            &mut receipt_sequences,
            browser_processes,
            &mut receipt_journal,
        )?;
        let incoming = match transport.receive_server_message() {
            Ok(incoming) => incoming,
            Err(TransportError::Idle) => continue,
            Err(error) => {
                return Err(format!(
                    "RUNNER_CONTROL_CHANNEL_{}",
                    transport_error_code(error)
                ))
            }
        };
        let envelope: Envelope = serde_json::from_value(incoming.clone())
            .map_err(|_| "RUNNER_SERVER_ENVELOPE_INVALID".to_string())?;
        let Some(payload) = envelope
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
        else {
            continue;
        };
        if payload == "runner.spec224.input-grant" {
            if channel.accept_remote(&envelope) != AckState::Applied {
                continue;
            }
            let input_ref = envelope
                .payload
                .get("inputRef")
                .and_then(serde_json::Value::as_str)
                .filter(|value| !value.is_empty() && value.len() <= 160)
                .ok_or_else(|| "RUNNER_INPUT_GRANT_INVALID".to_string())?;
            let input_fetch_grant = envelope
                .payload
                .get("inputFetchGrant")
                .and_then(serde_json::Value::as_str)
                .filter(|value| {
                    value.len() >= 40
                        && value.len() <= 96
                        && value.bytes().all(|byte| {
                            byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'
                        })
                })
                .ok_or_else(|| "RUNNER_INPUT_GRANT_INVALID".to_string())?;
            let grant_session = envelope
                .payload
                .get("runnerSessionId")
                .and_then(serde_json::Value::as_str)
                .ok_or_else(|| "RUNNER_INPUT_GRANT_INVALID".to_string())?;
            if grant_session != runner_session_id {
                return Err("RUNNER_INPUT_GRANT_SESSION_STALE".into());
            }
            input_fetch_grants.insert(input_ref.to_string(), input_fetch_grant.to_string());
            continue;
        }
        if payload != "runner.job.command" {
            continue;
        }
        let command: RunnerJobCommand = serde_json::from_value(
            envelope
                .payload
                .get("command")
                .cloned()
                .ok_or_else(|| "RUNNER_COMMAND_MISSING".to_string())?,
        )
        .map_err(|_| "RUNNER_COMMAND_INVALID".to_string())?;
        let remote_ack = channel.accept_remote(&envelope);
        if remote_ack == AckState::Duplicate {
            // Replayed envelopes have already consumed this sequence. Ignore
            // them instead of turning a harmless retry into a failed job.
            continue;
        }
        if remote_ack != AckState::Applied {
            send_runner_receipt(
                endpoint,
                transport,
                channel,
                node_kind,
                &command,
                &mut receipt_sequences,
                &mut receipt_journal,
                RunnerJobReceiptEventType::CommandRejected,
                "rejected",
                Some("RUNNER_COMMAND_OUT_OF_ORDER"),
                None,
            )?;
            continue;
        }
        let accepted = channel.accept_job_command(&command, &current_time_iso());
        let accepted_state = match accepted {
            Ok(AckState::Duplicate) => continue,
            Ok(AckState::Accepted) => true,
            Ok(_) => false,
            Err(error) => {
                send_runner_receipt(
                    endpoint,
                    transport,
                    channel,
                    node_kind,
                    &command,
                    &mut receipt_sequences,
                    &mut receipt_journal,
                    RunnerJobReceiptEventType::CommandRejected,
                    "rejected",
                    Some(&error),
                    None,
                )?;
                false
            }
        };
        if !accepted_state {
            continue;
        }
        if command.command_type == "execute" && command.execution_kind == "external_agent_task" {
            match receipt_journal.claim_external_agent_command(&command) {
                Ok(ExternalAgentCommandClaim::Acquired) => {}
                // A prior process may have crossed the external-effect boundary
                // before it died. Never infer that it is safe to execute again.
                Ok(ExternalAgentCommandClaim::AlreadyClaimed) => continue,
                Err(error) if error == "RUNNER_COMMAND_IDEMPOTENCY_CONFLICT" => {
                    send_runner_receipt(
                        endpoint,
                        transport,
                        channel,
                        node_kind,
                        &command,
                        &mut receipt_sequences,
                        &mut receipt_journal,
                        RunnerJobReceiptEventType::CommandRejected,
                        "rejected",
                        Some(&error),
                        None,
                    )?;
                    continue;
                }
                Err(error) => return Err(error),
            }
        }
        send_runner_receipt(
            endpoint,
            transport,
            channel,
            node_kind,
            &command,
            &mut receipt_sequences,
            &mut receipt_journal,
            RunnerJobReceiptEventType::CommandReceived,
            "received",
            None,
            None,
        )?;
        send_runner_receipt(
            endpoint,
            transport,
            channel,
            node_kind,
            &command,
            &mut receipt_sequences,
            &mut receipt_journal,
            RunnerJobReceiptEventType::CommandAccepted,
            "accepted",
            None,
            None,
        )?;
        if command.command_type == "cancel" {
            let mut interrupted_target = None;
            let mut interrupted_recovery_ref = None;
            let mut defer_browser_cancel_receipt = false;
            let target_command_id = cancellation_target_command_id(&command);
            let disposition = match (command.execution_kind.as_str(), target_command_id) {
                ("external_agent_task", Some(target_command_id)) => {
                    let matching_target =
                        external_processes
                            .get(target_command_id)
                            .is_some_and(|active| {
                                cancellation_target_matches(&command, &active.command)
                            });
                    if !matching_target {
                        (
                            RunnerJobReceiptEventType::CommandRejected,
                            "rejected",
                            Some("RUNNER_CANCEL_TARGET_UNKNOWN_OR_MISMATCHED"),
                        )
                    } else if let Some(mut active) = external_processes.remove(target_command_id) {
                        interrupted_target = Some(active.command.clone());
                        interrupted_recovery_ref = active.process.recovery_ref();
                        match active.process.cancel() {
                            Ok(()) => (
                                RunnerJobReceiptEventType::CancelAcknowledged,
                                "cancelled",
                                None,
                            ),
                            Err(_) => (
                                RunnerJobReceiptEventType::UnknownOutcome,
                                "unknown",
                                Some("RUNNER_CANCEL_OUTCOME_UNKNOWN"),
                            ),
                        }
                    } else {
                        (
                            RunnerJobReceiptEventType::CommandRejected,
                            "rejected",
                            Some("RUNNER_CANCEL_TARGET_UNKNOWN_OR_MISMATCHED"),
                        )
                    }
                }
                ("computer_use.browser", Some(target_command_id))
                    if command.adapter_id == "browser.v1" =>
                {
                    if let Some(active) = browser_processes
                        .get_mut(target_command_id)
                        .filter(|active| cancellation_target_matches(&command, &active.command))
                    {
                        active.cancel_requested = true;
                        active.process.request_cancel();
                        active.cancel_commands.push(command.clone());
                        defer_browser_cancel_receipt = true;
                        (
                            RunnerJobReceiptEventType::CancelAcknowledged,
                            "cancelled",
                            None,
                        )
                    } else {
                        (
                            RunnerJobReceiptEventType::CommandRejected,
                            "rejected",
                            Some("RUNNER_CANCEL_TARGET_UNKNOWN_OR_MISMATCHED"),
                        )
                    }
                }
                (_, None) => (
                    RunnerJobReceiptEventType::CommandRejected,
                    "rejected",
                    Some("RUNNER_CANCEL_TARGET_REQUIRED"),
                ),
                _ => (
                    RunnerJobReceiptEventType::CommandRejected,
                    "rejected",
                    Some("RUNNER_CANCEL_EXECUTION_KIND_UNSUPPORTED"),
                ),
            };
            if defer_browser_cancel_receipt {
                continue;
            }
            send_cancel_receipt(
                endpoint,
                transport,
                channel,
                node_kind,
                &command,
                &mut receipt_sequences,
                &mut receipt_journal,
                disposition.0,
                disposition.1,
                disposition.2,
                None,
                interrupted_target.as_ref(),
                interrupted_recovery_ref.as_deref(),
            )?;
            continue;
        }
        send_runner_receipt(
            endpoint,
            transport,
            channel,
            node_kind,
            &command,
            &mut receipt_sequences,
            &mut receipt_journal,
            RunnerJobReceiptEventType::ExecutionStarted,
            "running",
            None,
            None,
        )?;
        if command.execution_kind == "external_agent_task" {
            let mut spec224_candidate = None;
            if command.input_ref.starts_with("spec224-input:") {
                let prepared_candidate =
                    crate::spec224_candidate::create_for_command(config, &command);
                let prepared_candidate = match prepared_candidate {
                    Ok(candidate) => candidate,
                    Err(error) => {
                        send_external_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &command,
                            &mut receipt_sequences,
                            &mut receipt_journal,
                            RunnerJobReceiptEventType::ExecutionFailed,
                            "failed",
                            None,
                            Some(&error),
                        )?;
                        continue;
                    }
                };
                let materialized = input_fetch_grants
                    .get(&command.input_ref)
                    .ok_or_else(|| "RUNNER_INPUT_FETCH_GRANT_UNAVAILABLE".to_string())
                    .and_then(|grant| {
                        crate::run_input::materialize_command_input_into(
                            config,
                            &command,
                            grant,
                            Some(&prepared_candidate.root),
                        )
                    });
                match materialized {
                    Ok(input) => {
                        spec224_candidate = Some(prepared_candidate);
                        input_fetch_grants.remove(&command.input_ref);
                        send_input_materialized_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &command,
                            &mut receipt_sequences,
                            &mut receipt_journal,
                            &input,
                        )?;
                    }
                    Err(error) => {
                        input_fetch_grants.remove(&command.input_ref);
                        send_external_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &command,
                            &mut receipt_sequences,
                            &mut receipt_journal,
                            RunnerJobReceiptEventType::ExecutionFailed,
                            "failed",
                            None,
                            Some(&error),
                        )?;
                        continue;
                    }
                }
            }
            let candidate = scan_environment(config.profile)
                .into_iter()
                .find(|tool| tool.adapter_id.as_deref() == Some(command.adapter_id.as_str()));
            let result = candidate
                .ok_or_else(|| "RUNNER_AGENT_NOT_DISCOVERED".to_string())
                .and_then(|mut candidate| {
                    let probe = probe_candidate(&candidate, std::time::Duration::from_secs(1))?;
                    apply_probe(&mut candidate, probe)?;
                    apply_fresh_task_probe_evidence(
                        config,
                        std::slice::from_mut(&mut candidate),
                        Some(&runner_session_id),
                        Some(&tenant_id),
                    );
                    start_external_agent(
                        config,
                        &command,
                        &candidate,
                        spec224_candidate,
                        std::time::Instant::now(),
                    )
                });
            match result {
                Ok(process) => {
                    external_processes.insert(
                        command.command_id.clone(),
                        ActiveExternalAgent { command, process },
                    );
                }
                Err(error) => {
                    send_external_receipt(
                        endpoint,
                        transport,
                        channel,
                        node_kind,
                        &command,
                        &mut receipt_sequences,
                        &mut receipt_journal,
                        RunnerJobReceiptEventType::ExecutionFailed,
                        "failed",
                        None,
                        Some(&error),
                    )?;
                }
            }
            continue;
        }
        if !browser_execution_capacity_available(browser_processes.len()) {
            send_runner_receipt(
                endpoint,
                transport,
                channel,
                node_kind,
                &command,
                &mut receipt_sequences,
                &mut receipt_journal,
                RunnerJobReceiptEventType::ExecutionFailed,
                "failed",
                Some("RUNNER_BROWSER_CONCURRENCY_LIMIT"),
                None,
            )?;
            continue;
        }
        let candidate = scan_environment(config.profile)
            .into_iter()
            .find(|tool| tool.adapter_id.as_deref() == Some("browser.v1"))
            .ok_or_else(|| "RUNNER_BROWSER_NOT_DISCOVERED".to_string());
        let result = candidate.and_then(|candidate| {
            let grant = browser_grant
                .clone()
                .ok_or_else(|| "RUNNER_BROWSER_AUTHORIZATION_REQUIRED".to_string())?;
            BrowserExecutionHandle::start(
                candidate,
                std::time::Duration::from_secs(30),
                grant,
                command.payload.clone(),
            )
        });
        match result {
            Ok(process) => {
                browser_processes.insert(
                    command.command_id.clone(),
                    ActiveBrowserExecution {
                        command,
                        process,
                        cancel_requested: false,
                        cancel_commands: Vec::new(),
                    },
                );
            }
            Err(error) => {
                send_runner_receipt(
                    endpoint,
                    transport,
                    channel,
                    node_kind,
                    &command,
                    &mut receipt_sequences,
                    &mut receipt_journal,
                    RunnerJobReceiptEventType::ExecutionFailed,
                    "failed",
                    Some(&error),
                    None,
                )?;
            }
        }
    }
}

fn build_keepalive_envelope(
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    runner_id: &str,
    capability_revision: &str,
) -> Result<Envelope, String> {
    let mut envelope = Envelope::new(
        node_kind,
        runner_id,
        None,
        None,
        None,
        json!({
            "type": "runner.reconcile",
            "capabilityRevision": capability_revision,
            "activeJobs": [],
            "command": "keepalive"
        }),
    );
    envelope.correlation_id = format!("runner:{runner_id}:keepalive:{}", current_time_iso());
    channel.next_event(envelope)
}

struct ActiveExternalAgent {
    command: RunnerJobCommand,
    process: ExternalAgentProcess,
}

struct ActiveBrowserExecution {
    command: RunnerJobCommand,
    process: BrowserExecutionHandle,
    cancel_requested: bool,
    cancel_commands: Vec<RunnerJobCommand>,
}

const MAX_ACTIVE_BROWSER_EXECUTIONS: usize = 1;

fn browser_execution_capacity_available(active_count: usize) -> bool {
    active_count < MAX_ACTIVE_BROWSER_EXECUTIONS
}

fn poll_browser_executions<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    processes: &mut std::collections::HashMap<String, ActiveBrowserExecution>,
    receipt_journal: &mut RunnerReceiptJournal,
) -> Result<(), String> {
    let command_ids = processes.keys().cloned().collect::<Vec<_>>();
    for command_id in command_ids {
        let outcome = processes
            .get_mut(&command_id)
            .map(|active| active.process.try_collect());
        let Some(outcome) = outcome else { continue };
        match outcome {
            Ok(None) => {}
            Ok(Some(result)) => {
                let active = processes
                    .remove(&command_id)
                    .expect("active browser execution exists");
                if active.cancel_requested {
                    let cancelled_cleanly = matches!(
                        &result,
                        Err(error) if error == "RUNNER_BROWSER_EXECUTION_CANCELLED"
                    );
                    for cancel_command in &active.cancel_commands {
                        let (event_type, status, error) = if cancelled_cleanly {
                            (
                                RunnerJobReceiptEventType::CancelAcknowledged,
                                "cancelled",
                                None,
                            )
                        } else if result.is_ok() {
                            (
                                RunnerJobReceiptEventType::CommandRejected,
                                "rejected",
                                Some("RUNNER_CANCEL_TARGET_ALREADY_COMPLETED"),
                            )
                        } else {
                            (
                                RunnerJobReceiptEventType::UnknownOutcome,
                                "unknown",
                                Some("RUNNER_CANCEL_OUTCOME_UNKNOWN"),
                            )
                        };
                        send_cancel_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            cancel_command,
                            receipt_sequences,
                            receipt_journal,
                            event_type,
                            status,
                            error,
                            None,
                            None,
                            None,
                        )?;
                    }
                }
                if active.cancel_requested
                    && matches!(
                        &result,
                        Err(error) if error == "RUNNER_BROWSER_EXECUTION_CANCELLED"
                    )
                {
                    continue;
                }
                match result {
                    Ok(evidence) => {
                        if let Some(observation) = evidence.semantic_observation.as_ref() {
                            channel.record_semantic_observation(&active.command, observation)?;
                        }
                        send_runner_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &active.command,
                            receipt_sequences,
                            receipt_journal,
                            RunnerJobReceiptEventType::EvidenceCreated,
                            "evidence",
                            None,
                            Some(&evidence),
                        )?;
                        send_runner_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &active.command,
                            receipt_sequences,
                            receipt_journal,
                            RunnerJobReceiptEventType::ExecutionCompleted,
                            "completed",
                            None,
                            Some(&evidence),
                        )?;
                    }
                    Err(error) => {
                        send_runner_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &active.command,
                            receipt_sequences,
                            receipt_journal,
                            RunnerJobReceiptEventType::ExecutionFailed,
                            "failed",
                            Some(&error),
                            None,
                        )?;
                    }
                }
            }
            Err(error) => {
                let active = processes
                    .remove(&command_id)
                    .expect("active browser execution exists");
                send_runner_receipt(
                    endpoint,
                    transport,
                    channel,
                    node_kind,
                    &active.command,
                    receipt_sequences,
                    receipt_journal,
                    RunnerJobReceiptEventType::UnknownOutcome,
                    "unknown",
                    Some(&error),
                    None,
                )?;
            }
        }
    }
    Ok(())
}

fn cancellation_target_command_id(command: &RunnerJobCommand) -> Option<&str> {
    if command.command_type != "cancel" {
        return None;
    }
    command
        .payload
        .get("targetCommandId")
        .and_then(serde_json::Value::as_str)
        .filter(|value| !value.trim().is_empty())
}

fn cancellation_target_matches(cancel: &RunnerJobCommand, target: &RunnerJobCommand) -> bool {
    cancel.command_type == "cancel"
        && target.command_type == "execute"
        && cancel.command_id != target.command_id
        && cancel.contract_version == target.contract_version
        && cancel
            .payload
            .get("targetCommandId")
            .and_then(serde_json::Value::as_str)
            == Some(target.command_id.as_str())
        && cancel.job_id == target.job_id
        && cancel.attempt == target.attempt
        && cancel.lease_id == target.lease_id
        && cancel.fencing_token == target.fencing_token
        && cancel.tenant_id == target.tenant_id
        && cancel.user_id == target.user_id
        && cancel.project_ref == target.project_ref
        && cancel.workspace_ref == target.workspace_ref
        && cancel.runner_id == target.runner_id
        && cancel.runner_session_id == target.runner_session_id
        && cancel.capability_snapshot_id == target.capability_snapshot_id
        && cancel.capability_snapshot_revision == target.capability_snapshot_revision
        && cancel.control_plane_origin == target.control_plane_origin
        && cancel.execution_kind == target.execution_kind
        && cancel.adapter_id == target.adapter_id
        && cancel.adapter_version_constraint == target.adapter_version_constraint
        && cancel.browser_engine_constraint == target.browser_engine_constraint
        && cancel.authorization_grant_ref == target.authorization_grant_ref
}

fn poll_external_agents<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    processes: &mut std::collections::HashMap<String, ActiveExternalAgent>,
    receipt_journal: &mut RunnerReceiptJournal,
) -> Result<(), String> {
    let command_ids = processes.keys().cloned().collect::<Vec<_>>();
    for command_id in command_ids {
        let stream_events = processes
            .get_mut(&command_id)
            .map(|active| active.process.drain_harness_events())
            .unwrap_or_else(|| Ok(Vec::new()));
        match stream_events {
            Ok(events) => {
                for event in events {
                    if let Some(active) = processes.get(&command_id) {
                        send_external_progress_receipt(
                            endpoint,
                            transport,
                            channel,
                            node_kind,
                            &active.command,
                            receipt_sequences,
                            receipt_journal,
                            event,
                        )?;
                    }
                }
            }
            Err(_) => {
                // Progress is observational. A stream read fault must not
                // change execution or the canonical terminal receipt.
            }
        }
        let outcome = processes
            .get_mut(&command_id)
            .map(|active| active.process.try_collect(std::time::Instant::now()));
        let Some(outcome) = outcome else { continue };
        match outcome {
            Ok(Some(result)) => {
                let active = processes
                    .remove(&command_id)
                    .expect("active process exists");
                send_external_receipt(
                    endpoint,
                    transport,
                    channel,
                    node_kind,
                    &active.command,
                    receipt_sequences,
                    receipt_journal,
                    RunnerJobReceiptEventType::ExecutionCompleted,
                    "completed",
                    Some(&result),
                    None,
                )?;
            }
            Ok(None) => {}
            Err(error) => {
                let active = processes
                    .remove(&command_id)
                    .expect("active process exists");
                let unknown_outcome = matches!(
                    error.as_str(),
                    "RUNNER_AGENT_TIMEOUT" | "RUNNER_AGENT_STATUS_FAILED"
                );
                send_external_receipt(
                    endpoint,
                    transport,
                    channel,
                    node_kind,
                    &active.command,
                    receipt_sequences,
                    receipt_journal,
                    if unknown_outcome {
                        RunnerJobReceiptEventType::UnknownOutcome
                    } else {
                        RunnerJobReceiptEventType::ExecutionFailed
                    },
                    if unknown_outcome { "unknown" } else { "failed" },
                    None,
                    Some(&error),
                )?;
            }
        }
    }
    Ok(())
}

fn send_external_progress_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    harness_event: serde_json::Value,
) -> Result<(), String> {
    let next_sequence = receipt_journal.next_receipt_sequence(&command.command_id)?;
    let sequence = receipt_sequences
        .entry(command.command_id.clone())
        .or_insert(0);
    *sequence = next_sequence.max(sequence.saturating_add(1));
    let receipt = RunnerJobReceipt {
        event_id: format!("receipt:{}:{}", command.command_id, *sequence),
        event_type: RunnerJobReceiptEventType::Progress,
        command_id: command.command_id.clone(),
        job_id: command.job_id.clone(),
        runner_id: command.runner_id.clone(),
        runner_session_id: command.runner_session_id.clone(),
        sequence: *sequence,
        observed_at: current_time_iso(),
        status: "running".into(),
        result_ref: None,
        evidence_refs: None,
        error_code: None,
        error_summary: None,
        correlation: Some(json!({
            "taskId": command.payload.get("taskId"),
            "adapterId": command.adapter_id,
        })),
        payload: Some(runner_receipt_payload(
            command,
            Some(json!({
                "workspaceRef": command.workspace_ref,
                "harnessEvent": harness_event,
            })),
            None,
        )),
    };
    let envelope = channel.build_receipt(node_kind, command, receipt)?;
    persist_and_send_runner_receipt(endpoint, transport, receipt_journal, envelope)
}

fn recover_interrupted_external_agent_commands<T: ControlTransport>(
    config: &crate::config::RunnerConfig,
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    expected_runner_id: &str,
    current_tenant_id: &str,
    current_runner_session_id: &str,
    current_control_plane_origin: &str,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    external_processes: &mut std::collections::HashMap<String, ActiveExternalAgent>,
) -> Result<(), String> {
    for mut command in receipt_journal.unresolved_external_agent_commands()? {
        let original_runner_session_id = command.runner_session_id.clone();
        if current_runner_session_id.trim().is_empty()
            || command.runner_id != expected_runner_id
            || command.tenant_id != current_tenant_id
            || command.control_plane_origin != current_control_plane_origin
            || original_runner_session_id.trim().is_empty()
            || !channel.matches_recovery_identity(
                expected_runner_id,
                current_tenant_id,
                current_runner_session_id,
                current_control_plane_origin,
            )
        {
            // A stale or mismatched claim is not safe to report under the
            // current identity. Keep its durable claim (so it cannot execute
            // again) while allowing unrelated Runner work to continue.
            continue;
        }
        command.runner_session_id = current_runner_session_id.to_string();
        #[cfg(target_os = "linux")]
        if let Ok(Some(process)) = crate::external_agent::reattach_session_host(config, &command) {
            external_processes.insert(
                command.command_id.clone(),
                ActiveExternalAgent { command, process },
            );
            continue;
        }
        if original_runner_session_id != current_runner_session_id {
            let Some(command_payload) = command.payload.as_object_mut() else {
                continue;
            };
            command_payload.insert(
                "recoveredFromRunnerSessionId".into(),
                serde_json::Value::String(original_runner_session_id),
            );
        }
        send_external_receipt(
            endpoint,
            transport,
            channel,
            node_kind,
            &command,
            receipt_sequences,
            receipt_journal,
            RunnerJobReceiptEventType::UnknownOutcome,
            "unknown",
            None,
            Some("RUNNER_AGENT_PROCESS_INTERRUPTED_OUTCOME_UNKNOWN"),
        )?;
    }
    Ok(())
}

fn send_external_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    event_type: RunnerJobReceiptEventType,
    status: &str,
    result: Option<&ExternalAgentResult>,
    error_summary: Option<&str>,
) -> Result<(), String> {
    let unknown_outcome = event_type == RunnerJobReceiptEventType::UnknownOutcome;
    let next_sequence = receipt_journal.next_receipt_sequence(&command.command_id)?;
    let sequence = receipt_sequences
        .entry(command.command_id.clone())
        .or_insert(0);
    *sequence = next_sequence.max(sequence.saturating_add(1));
    let mut payload = json!({
        "executionKind": command.execution_kind,
        "adapterId": command.adapter_id,
        "attempt": command.attempt,
        "leaseId": command.lease_id,
        "fenceVersion": command.fencing_token,
        "capabilitySnapshotId": command.capability_snapshot_id,
        "capabilitySnapshotRevision": command.capability_snapshot_revision,
        "workspaceRef": command.workspace_ref,
        "exitCode": result.map(|value| value.exit_code),
    });
    if let Some(session) = command.payload.get("executionSession") {
        payload["executionSession"] = session.clone();
    }
    if let Some(original_session) = command
        .payload
        .get("recoveredFromRunnerSessionId")
        .and_then(serde_json::Value::as_str)
    {
        payload["recoveredFromRunnerSessionId"] = json!(original_session);
    }
    if let Some(artifact) = result.and_then(|value| value.media_image_artifact.as_ref()) {
        payload["mediaImageArtifact"] =
            serde_json::to_value(artifact).map_err(|_| "RUNNER_MEDIA_IMAGE_RECEIPT_INVALID")?;
    }
    let receipt = RunnerJobReceipt {
        event_id: format!("receipt:{}:{}", command.command_id, *sequence),
        event_type: event_type.clone(),
        command_id: command.command_id.clone(),
        job_id: command.job_id.clone(),
        runner_id: command.runner_id.clone(),
        runner_session_id: command.runner_session_id.clone(),
        sequence: *sequence,
        observed_at: current_time_iso(),
        status: status.into(),
        result_ref: result.map(|value| value.result_ref.clone()),
        evidence_refs: result.map(|value| vec![value.evidence_ref.clone()]),
        error_code: error_summary.map(|_| {
            if unknown_outcome {
                "RUNNER_EXTERNAL_AGENT_OUTCOME_UNKNOWN".into()
            } else {
                "RUNNER_EXTERNAL_AGENT_FAILED".into()
            }
        }),
        error_summary: error_summary.map(|value| value.chars().take(500).collect()),
        correlation: Some(json!({
            "taskId": command.payload.get("taskId"),
            "adapterId": command.adapter_id,
        })),
        payload: Some(payload),
    };
    let envelope = channel.build_receipt(node_kind, command, receipt)?;
    let terminal_outcome = match event_type {
        RunnerJobReceiptEventType::ExecutionCompleted => "completed",
        RunnerJobReceiptEventType::ExecutionFailed => "failed",
        RunnerJobReceiptEventType::UnknownOutcome => "unknown",
        _ => return Err("RUNNER_EXTERNAL_AGENT_RECEIPT_NOT_TERMINAL".into()),
    };
    receipt_journal.complete_external_agent_command_with_receipt(
        &command.command_id,
        &command.idempotency_key,
        terminal_outcome,
        &envelope,
    )?;
    send_enqueued_runner_receipt(endpoint, transport, receipt_journal, envelope)
}

fn send_runner_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    event_type: RunnerJobReceiptEventType,
    status: &str,
    error_summary: Option<&str>,
    evidence: Option<&crate::adapters::BrowserExecutionEvidence>,
) -> Result<(), String> {
    let envelope = build_runner_receipt_envelope(
        channel,
        node_kind,
        command,
        receipt_sequences,
        receipt_journal,
        event_type,
        status,
        error_summary,
        evidence,
    )?;
    persist_and_send_runner_receipt(endpoint, transport, receipt_journal, envelope)
}

#[allow(clippy::too_many_arguments)]
fn send_input_materialized_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    input: &crate::run_input::MaterializedRunnerInput,
) -> Result<(), String> {
    let mut envelope = build_runner_receipt_envelope(
        channel,
        node_kind,
        command,
        receipt_sequences,
        receipt_journal,
        RunnerJobReceiptEventType::InputMaterialized,
        "materialized",
        None,
        None,
    )?;
    let payload = envelope
        .payload
        .get_mut("receipt")
        .and_then(|receipt| receipt.get_mut("payload"))
        .and_then(serde_json::Value::as_object_mut)
        .ok_or_else(|| "RUNNER_INPUT_RECEIPT_INVALID".to_string())?;
    payload.insert("inputRef".into(), json!(input.input_ref));
    payload.insert("inputDigest".into(), json!(input.input_digest));
    payload.insert("totalBytes".into(), json!(input.total_bytes));
    payload.insert("fileCount".into(), json!(input.file_count));
    persist_and_send_runner_receipt(endpoint, transport, receipt_journal, envelope)
}

#[allow(clippy::too_many_arguments)]
fn send_cancel_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &mut RunnerReceiptJournal,
    event_type: RunnerJobReceiptEventType,
    status: &str,
    error_summary: Option<&str>,
    evidence: Option<&crate::adapters::BrowserExecutionEvidence>,
    interrupted_target: Option<&RunnerJobCommand>,
    recovery_ref: Option<&str>,
) -> Result<(), String> {
    let mut envelope = build_runner_receipt_envelope(
        channel,
        node_kind,
        command,
        receipt_sequences,
        receipt_journal,
        event_type,
        status,
        error_summary,
        evidence,
    )?;
    if let Some(recovery_ref) = recovery_ref {
        let payload = envelope
            .payload
            .get_mut("receipt")
            .and_then(|value| value.get_mut("payload"))
            .and_then(serde_json::Value::as_object_mut)
            .ok_or("RUNNER_CANCEL_RECEIPT_INVALID")?;
        payload.insert("recoveryRef".into(), json!(recovery_ref));
    }
    if let Some(target) = interrupted_target {
        receipt_journal.complete_external_agent_command_with_receipt(
            &target.command_id,
            &target.idempotency_key,
            "unknown",
            &envelope,
        )?;
        send_enqueued_runner_receipt(endpoint, transport, receipt_journal, envelope)
    } else {
        persist_and_send_runner_receipt(endpoint, transport, receipt_journal, envelope)
    }
}

#[allow(clippy::too_many_arguments)]
fn build_runner_receipt_envelope(
    channel: &mut ControlChannel,
    node_kind: NodeKind,
    command: &RunnerJobCommand,
    receipt_sequences: &mut std::collections::HashMap<String, u64>,
    receipt_journal: &RunnerReceiptJournal,
    event_type: RunnerJobReceiptEventType,
    status: &str,
    error_summary: Option<&str>,
    evidence: Option<&crate::adapters::BrowserExecutionEvidence>,
) -> Result<Envelope, String> {
    let next_sequence = receipt_journal.next_receipt_sequence(&command.command_id)?;
    let sequence = receipt_sequences
        .entry(command.command_id.clone())
        .or_insert(0);
    *sequence = next_sequence.max(sequence.saturating_add(1));
    let semantic_payload = semantic_receipt_payload(command, &event_type);
    let receipt = RunnerJobReceipt {
        event_id: format!("receipt:{}:{}", command.command_id, *sequence),
        event_type,
        command_id: command.command_id.clone(),
        job_id: command.job_id.clone(),
        runner_id: command.runner_id.clone(),
        runner_session_id: command.runner_session_id.clone(),
        sequence: *sequence,
        observed_at: current_time_iso(),
        status: status.into(),
        result_ref: evidence.map(|value| value.result_ref.clone()),
        evidence_refs: evidence.map(|value| value.evidence_refs.clone()),
        error_code: error_summary.map(|_| "RUNNER_BROWSER_EXECUTION_FAILED".into()),
        error_summary: error_summary.map(|value| value.chars().take(500).collect()),
        correlation: Some(
            command
                .payload
                .get("correlation")
                .cloned()
                .unwrap_or_else(|| json!({})),
        ),
        payload: Some(runner_receipt_payload(
            command,
            semantic_payload,
            evidence.and_then(|value| value.semantic_observation.clone()),
        )),
    };
    let envelope = channel.build_receipt(node_kind, command, receipt)?;
    Ok(envelope)
}

fn persist_and_send_runner_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    receipt_journal: &mut RunnerReceiptJournal,
    envelope: Envelope,
) -> Result<(), String> {
    receipt_journal.enqueue(&envelope)?;
    send_enqueued_runner_receipt(endpoint, transport, receipt_journal, envelope)
}

fn send_enqueued_runner_receipt<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    receipt_journal: &mut RunnerReceiptJournal,
    envelope: Envelope,
) -> Result<(), String> {
    let idempotency_key = envelope.idempotency_key.clone();
    match transport.send_wss(&endpoint.wss_url, &envelope) {
        Ok(AckState::Accepted | AckState::Applied | AckState::Duplicate) => {
            receipt_journal.acknowledge(&idempotency_key)
        }
        Ok(AckState::Rejected) if is_progress_receipt_envelope(&envelope) => {
            receipt_journal.reject_progress_observation(&idempotency_key)
        }
        Ok(other) => Err(format!("RUNNER_RECEIPT_REJECTED_{other:?}")),
        Err(error) => Err(format!(
            "RUNNER_RECEIPT_DELIVERY_{}",
            transport_error_code(error)
        )),
    }
}

fn replay_pending_runner_receipts<T: ControlTransport>(
    endpoint: &ControlEndpoint,
    transport: &mut T,
    receipt_journal: &mut RunnerReceiptJournal,
) -> Result<(), String> {
    for envelope in receipt_journal.pending()? {
        let idempotency_key = envelope.idempotency_key.clone();
        match transport.send_wss(&endpoint.wss_url, &envelope) {
            Ok(AckState::Accepted | AckState::Applied | AckState::Duplicate) => {
                receipt_journal.acknowledge(&idempotency_key)?;
            }
            Ok(AckState::Rejected) if is_progress_receipt_envelope(&envelope) => {
                receipt_journal.reject_progress_observation(&idempotency_key)?;
            }
            Ok(other) => return Err(format!("RUNNER_RECEIPT_REPLAY_REJECTED_{other:?}")),
            Err(error) => {
                return Err(format!(
                    "RUNNER_RECEIPT_REPLAY_DELIVERY_{}",
                    transport_error_code(error)
                ))
            }
        }
    }
    Ok(())
}

fn is_progress_receipt_envelope(envelope: &Envelope) -> bool {
    envelope
        .payload
        .get("type")
        .and_then(|value| value.as_str())
        == Some("runner.job.receipt")
        && envelope
            .payload
            .get("receipt")
            .and_then(|receipt| receipt.get("eventType"))
            .and_then(|value| value.as_str())
            == Some("PROGRESS")
}

fn runner_receipt_payload(
    command: &RunnerJobCommand,
    mut payload: Option<serde_json::Value>,
    observation: Option<serde_json::Value>,
) -> serde_json::Value {
    let mut payload = payload.take().unwrap_or_else(|| json!({}));
    payload["executionKind"] = json!(command.execution_kind);
    payload["adapterId"] = json!(command.adapter_id);
    payload["attempt"] = json!(command.attempt);
    payload["leaseId"] = json!(command.lease_id);
    payload["fenceVersion"] = json!(command.fencing_token);
    payload["capabilitySnapshotId"] = json!(command.capability_snapshot_id);
    payload["capabilitySnapshotRevision"] = json!(command.capability_snapshot_revision);
    if let Some(session) = command.payload.get("executionSession") {
        payload["executionSession"] = session.clone();
    }
    if command.command_type == "cancel" {
        if let Some(operation_id) = command.payload.get("cancellationOperationId") {
            payload["cancellationOperationId"] = operation_id.clone();
        }
        if let Some(target_command_id) = command.payload.get("targetCommandId") {
            payload["targetCommandId"] = target_command_id.clone();
        }
    }
    if let Some(observation) = observation {
        payload["observation"] = observation;
    }
    payload
}

/// Echoes only the bounded semantic-verification contract. Raw command input
/// (including targets, text, selectors, or credentials) must not be copied into
/// a receipt payload; execution evidence remains in the typed refs.
fn semantic_receipt_payload(
    command: &RunnerJobCommand,
    event_type: &RunnerJobReceiptEventType,
) -> Option<serde_json::Value> {
    if !matches!(
        event_type,
        RunnerJobReceiptEventType::EvidenceCreated | RunnerJobReceiptEventType::ExecutionCompleted
    ) || command.payload.get("requiresIndependentVerification") != Some(&json!(true))
    {
        return None;
    }
    let mut payload = json!({
        "requiresIndependentVerification": true,
        "stage": command.payload.get("stage").cloned().unwrap_or_else(|| json!("observe")),
    });
    for key in ["decisionRequest", "verification"] {
        if let Some(value) = command.payload.get(key) {
            payload[key] = value.clone();
        }
    }
    Some(payload)
}

/// Runs the local-device lifecycle. Each refresh creates a fresh authenticated
/// control attempt, so a transient WSS failure is handled by the same bounded
/// HTTPS fallback and reconciliation path as `connect`/`reconnect`.
pub fn run_local_entrypoint(config: &RunnerConfig) -> Result<(), String> {
    run_local_entrypoint_until(config, None, true, |_| {})
}

pub fn run_local_entrypoint_cancellable(
    config: &RunnerConfig,
    stop: &AtomicBool,
) -> Result<(), String> {
    run_local_entrypoint_until(config, Some(stop), true, |_| {})
}

pub fn run_local_entrypoint_observed<F>(
    config: &RunnerConfig,
    stop: &AtomicBool,
    observer: F,
) -> Result<(), String>
where
    F: FnMut(Option<&'static str>),
{
    run_local_entrypoint_until(config, Some(stop), true, observer)
}

/// Runs the desktop-hosted lifecycle without replacing the GUI executable with
/// the standalone CLI update artifact. Desktop application updates are delivered
/// through the desktop installer channel instead.
pub fn run_local_entrypoint_desktop<F>(
    config: &RunnerConfig,
    stop: &AtomicBool,
    observer: F,
) -> Result<(), String>
where
    F: FnMut(Option<&'static str>),
{
    run_local_entrypoint_until(config, Some(stop), false, observer)
}

fn run_local_entrypoint_until<F>(
    config: &RunnerConfig,
    stop: Option<&AtomicBool>,
    check_updates: bool,
    mut observer: F,
) -> Result<(), String>
where
    F: FnMut(Option<&'static str>),
{
    if config.profile != crate::config::RunnerProfile::LocalDevice {
        return Err("RUNNER_ENTRYPOINT_REQUIRES_LOCAL_DEVICE".into());
    }
    let modular_discovery = std::env::var("SAH_RUNNER_MODULAR_DEV_DISCOVERY").as_deref() == Ok("1");
    if modular_discovery {
        let control_url = config.control_url.as_deref().unwrap_or_default();
        validate_modular_dev_discovery_scope(config, &ControlEndpoint::from_control_url(control_url)?)?;
    } else {
        crate::spec224_candidate::recover_pending(config)?;
        if let Ok(current) = std::env::current_exe() {
            cleanup_update_helpers(&current);
        }
    }
    let (command, interval) = if modular_discovery {
        (MODULAR_DEV_DISCOVERY_COMMAND, MODULAR_DEV_DISCOVERY_INTERVAL)
    } else {
        ("run", refresh_interval_seconds()?)
    };
    let mut consecutive_refresh_failures = 0_u32;
    CONTROL_RETRY_REQUESTED.store(false, Ordering::Release);
    loop {
        if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
            return Ok(());
        }
        match crate::connection::process_pairing_relay(config) {
            Ok(true) => {
                consecutive_refresh_failures = 0;
                observer(None);
            }
            Ok(false) => {}
            Err(error) => {
                observer(Some(runtime_error_reason(&error)));
                eprintln!("runner pairing relay error: {error}");
            }
        }
        let status = connection_status_inner(config, command, stop, &mut || {
            consecutive_refresh_failures = 0;
            observer(None);
        });
        match status {
            Ok(status) => {
                consecutive_refresh_failures = 0;
                observer(None);
                println!("{status}");
            }
            Err(error) => {
                consecutive_refresh_failures = consecutive_refresh_failures.saturating_add(1);
                record_control_loop_failure(&error);
                observer(Some(runtime_error_reason(&error)));
                eprintln!("runner refresh error: {error}");
                if should_stop_control_loop(&error) {
                    return Err(error);
                }
            }
        }
        if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
            return Ok(());
        }
        if check_updates && !modular_discovery {
            match poll_and_apply_update(config) {
                Ok(status) if status.contains("scheduled") => {
                    println!("{status}");
                    return Ok(());
                }
                Ok(status) if status != "{\"state\":\"idle\"}" => println!("{status}"),
                Ok(_) => {}
                Err(error) => {
                    observer(Some(runtime_error_reason(&error)));
                    eprintln!("runner update check error: {error}");
                }
            }
        }
        let delay = if consecutive_refresh_failures == 0 {
            interval
        } else {
            control_retry_delay(interval, consecutive_refresh_failures)
        };
        if !wait_for_control_retry_with_pairing(
            config,
            delay,
            consecutive_refresh_failures > 0,
            stop,
            &CONTROL_RETRY_REQUESTED,
        ) {
            return Ok(());
        }
    }
}

fn wait_for_control_retry(
    mut remaining: Duration,
    retrying: bool,
    stop: Option<&AtomicBool>,
    requested: &AtomicBool,
) -> bool {
    while !remaining.is_zero() {
        if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
            return false;
        }
        if retrying && requested.swap(false, Ordering::AcqRel) {
            return true;
        }
        let slice = remaining.min(Duration::from_millis(250));
        std::thread::sleep(slice);
        remaining = remaining.saturating_sub(slice);
    }
    true
}

fn wait_for_control_retry_with_pairing(
    config: &RunnerConfig,
    mut remaining: Duration,
    retrying: bool,
    stop: Option<&AtomicBool>,
    requested: &AtomicBool,
) -> bool {
    if remaining <= PAIRING_RELAY_POLL_INTERVAL {
        return wait_for_control_retry(remaining, retrying, stop, requested);
    }
    let mut pairing_poll_after = PAIRING_RELAY_POLL_INTERVAL;
    while !remaining.is_zero() {
        if stop.is_some_and(|stop| stop.load(Ordering::Acquire)) {
            return false;
        }
        if retrying && requested.swap(false, Ordering::AcqRel) {
            return true;
        }
        let slice = remaining.min(pairing_poll_after).min(Duration::from_millis(250));
        std::thread::sleep(slice);
        remaining = remaining.saturating_sub(slice);
        pairing_poll_after = pairing_poll_after.saturating_sub(slice);
        if pairing_poll_after.is_zero() {
            match crate::connection::process_pairing_relay(config) {
                Ok(_) => {}
                Err(error) => eprintln!("runner pairing relay error: {error}"),
            }
            pairing_poll_after = PAIRING_RELAY_POLL_INTERVAL;
        }
    }
    true
}

fn control_retry_delay(refresh_interval: Duration, consecutive_failures: u32) -> Duration {
    let mut random = [0_u8; 1];
    let jitter_percent = if getrandom::fill(&mut random).is_ok() {
        i16::from(random[0] % 41) - 20
    } else {
        0
    };
    control_retry_delay_with_jitter(refresh_interval, consecutive_failures, jitter_percent)
}

fn control_retry_delay_with_jitter(
    refresh_interval: Duration,
    consecutive_failures: u32,
    jitter_percent: i16,
) -> Duration {
    const FIRST_RETRY_SECONDS: u64 = 5;
    const MAX_RETRY_SECONDS: u64 = 300;
    let shift = consecutive_failures.saturating_sub(1).min(6);
    let base_seconds = FIRST_RETRY_SECONDS
        .saturating_mul(1_u64 << shift)
        .min(MAX_RETRY_SECONDS);
    let adjusted = (i128::from(base_seconds) * i128::from(100 + jitter_percent) / 100)
        .clamp(1, i128::from(MAX_RETRY_SECONDS)) as u64;
    let backoff_seconds = adjusted;
    Duration::from_secs(backoff_seconds.min(refresh_interval.as_secs().max(1)))
}

fn runtime_error_reason(error: &str) -> &'static str {
    if error.contains("UNSUPPORTED_RUNNER_CONTRACT")
        || error.contains("RUNNER_UPGRADE_REQUIRED")
        || error.contains("CONTROL_PLANE_TOO_OLD")
        || error.contains("RUNNER_CONNECT_SCHEMA_INVALID")
        || error.contains("RUNNER_TRANSPORT_PROTOCOL_ERROR")
    {
        "RUNNER_PROTOCOL_INCOMPATIBLE"
    } else if error.contains("CREDENTIAL_SESSION_BINDING_MISMATCH") {
        "RUNNER_CONNECTION_REQUIRED"
    } else if error.contains("CREDENTIAL")
        || error.contains("ACCESS_TOKEN")
        || error.contains("CONNECTION")
        || error.contains("REJECTED_401")
        || error.contains("REJECTED_403")
    {
        "RUNNER_CONNECTION_REQUIRED"
    } else if error.contains("CONTROL")
        || error.contains("CONNECT_")
        || error.contains("TRANSPORT")
        || error.contains("WSS")
    {
        "RUNNER_CONNECTION_INTERRUPTED"
    } else if error.contains("UPDATE") {
        "RUNNER_UPDATE_FAILED"
    } else {
        "RUNNER_OPERATION_FAILED"
    }
}

#[cfg(test)]
mod refresh_runtime_reason_tests {
    use super::{
        control_loop_failure_code, control_retry_delay, control_retry_delay_with_jitter,
        refresh_error_transport, runtime_error_reason, should_stop_control_loop,
        wait_for_control_retry,
    };
    use crate::transport::TransportError;
    use std::sync::atomic::AtomicBool;
    use std::time::Duration;

    #[test]
    fn maps_refresh_http_auth_errors_to_required_and_transport_to_interrupted() {
        assert_eq!(
            runtime_error_reason("RUNNER_CONNECT_REQUEST_REJECTED_401"),
            "RUNNER_CONNECTION_REQUIRED"
        );
        assert_eq!(
            runtime_error_reason("RUNNER_CONNECT_REQUEST_REJECTED_403"),
            "RUNNER_CONNECTION_REQUIRED"
        );
        assert_eq!(
            runtime_error_reason("RUNNER_CONNECT_TIMEOUT"),
            "RUNNER_CONNECTION_INTERRUPTED"
        );
        assert_eq!(
            runtime_error_reason("RUNNER_CONNECT_REQUEST_REJECTED_503"),
            "RUNNER_CONNECTION_INTERRUPTED"
        );
    }

    #[test]
    fn control_reconnect_uses_bounded_backoff_and_resets_after_success() {
        let normal_refresh = Duration::from_secs(300);
        assert!((4..=6).contains(&control_retry_delay(normal_refresh, 1).as_secs()));
        assert!((8..=12).contains(&control_retry_delay(normal_refresh, 2).as_secs()));
        assert!((16..=24).contains(&control_retry_delay(normal_refresh, 3).as_secs()));
        assert!(control_retry_delay(normal_refresh, 20) <= Duration::from_secs(300));
        assert_eq!(
            control_retry_delay(Duration::from_secs(15), 20),
            Duration::from_secs(15)
        );
    }

    #[test]
    fn credential_binding_change_is_retried_and_reported_without_exposing_raw_errors() {
        let error = "RUNNER_CREDENTIAL_SESSION_BINDING_MISMATCH";
        assert!(!should_stop_control_loop(error));
        assert_eq!(control_loop_failure_code(error), error);
        assert!(should_stop_control_loop("CONTROL_PLANE_TOO_OLD"));
    }

    #[test]
    fn reconnect_jitter_is_bounded_and_protocol_mismatch_is_distinct() {
        assert_eq!(
            control_retry_delay_with_jitter(Duration::from_secs(300), 1, -20),
            Duration::from_secs(4)
        );
        assert_eq!(
            control_retry_delay_with_jitter(Duration::from_secs(300), 1, 20),
            Duration::from_secs(6)
        );
        assert_eq!(
            runtime_error_reason("UNSUPPORTED_RUNNER_CONTRACT"),
            "RUNNER_PROTOCOL_INCOMPATIBLE"
        );
        assert_eq!(
            runtime_error_reason("RUNNER_TRANSPORT_UNAVAILABLE"),
            "RUNNER_CONNECTION_INTERRUPTED"
        );
        assert_eq!(
            refresh_error_transport("RUNNER_REFRESH_CREDENTIAL_REVOKED"),
            TransportError::CredentialInvalid
        );
        assert_eq!(
            refresh_error_transport("RUNNER_CONNECT_REQUEST_REJECTED_503"),
            TransportError::Unavailable
        );
        assert_eq!(
            refresh_error_transport("RUNNER_CONNECTION_STORE_WRITE_FAILED"),
            TransportError::CredentialStoreUnavailable
        );
    }

    #[test]
    fn manual_retry_wakes_backoff_and_stop_takes_precedence() {
        let requested = AtomicBool::new(true);
        let started = std::time::Instant::now();
        assert!(wait_for_control_retry(
            Duration::from_secs(5),
            true,
            None,
            &requested
        ));
        assert!(started.elapsed() < Duration::from_secs(1));
        let stop = AtomicBool::new(true);
        requested.store(true, std::sync::atomic::Ordering::Release);
        assert!(!wait_for_control_retry(
            Duration::from_secs(5),
            true,
            Some(&stop),
            &requested
        ));
    }
}

#[cfg(test)]
mod rotating_transport_tests {
    use super::*;
    use base64::Engine as _;
    use rsa::pkcs1v15::{Signature, VerifyingKey};
    use rsa::pkcs8::DecodePublicKey;
    use rsa::signature::Verifier;
    use sha2::Sha256;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn token(jti: &str) -> String {
        token_for(jti, "session-rotation-test", "tenant-rotation-test")
    }

    fn token_for(jti: &str, session: &str, tenant: &str) -> String {
        let claims = json!({
            "exp": SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() + 3600,
            "jti": jti,
            "tenantId": tenant,
            "runnerSessionId": session
        });
        format!(
            "e30.{}.test-signature",
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims.to_string())
        )
    }

    fn token_expiring_soon(jti: &str, session: &str, tenant: &str) -> String {
        let claims = json!({
            "exp": SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() + 10,
            "jti": jti,
            "tenantId": tenant,
            "runnerSessionId": session
        });
        format!(
            "e30.{}.test-signature",
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims.to_string())
        )
    }

    fn connection(token: String) -> crate::connection::StoredRunnerConnection {
        let proof =
            crate::device_proof::generate_device_proof_material(Some("device-rotation-test"))
                .unwrap();
        crate::connection::StoredRunnerConnection {
            server_url: "https://control.example.test".into(),
            runner_id: "runner-rotation-test".into(),
            display_name: "rotation test".into(),
            device_id: proof.device_id,
            machine_fingerprint: proof.machine_fingerprint,
            public_key_pem: proof.public_key_pem,
            private_key_pem: proof.private_key_pem,
            control_token: token,
            refresh_token: "synthetic-refresh-token".into(),
            runner_session_id: Some("session-rotation-test".into()),
            tenant_id: Some("tenant-rotation-test".into()),
        }
    }

    fn persist(root: &std::path::Path, connection: &crate::connection::StoredRunnerConnection) {
        std::fs::write(
            crate::connection::connection_path(root.to_str().unwrap()),
            serde_json::to_vec(connection).unwrap(),
        )
        .unwrap();
    }

    fn capability_event() -> Envelope {
        Envelope::new(
            NodeKind::LocalDevice,
            "runner-rotation-test",
            None,
            None,
            None,
            json!({"type": "runner.capabilities.update", "snapshot": {"revision": "r2"}}),
        )
    }

    fn heartbeat_event() -> Envelope {
        Envelope::new(
            NodeKind::LocalDevice,
            "runner-rotation-test",
            None,
            None,
            None,
            json!({"type": "runner.reconcile", "activeJobs": [], "command": "keepalive"}),
        )
    }

    #[test]
    fn control_loop_reports_recovery_after_real_socket_disconnect_and_reconnect() {
        let root = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let endpoint = ControlEndpoint::from_control_url(&origin).unwrap();
        let server = thread::spawn(move || {
            for attempt in 0..2 {
                let (stream, _) = listener.accept().unwrap();
                let mut socket = tungstenite::accept(stream).unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        r#"{"ackState":"accepted"}"#.into(),
                    ))
                    .unwrap();
                socket.read().unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        r#"{"ackState":"applied"}"#.into(),
                    ))
                    .unwrap();
                if attempt == 0 {
                    socket.close(None).unwrap();
                } else {
                    let _ = socket.read();
                }
            }
        });
        let mut config = RunnerConfig::local("runner-rotation-test", "device", &origin);
        config.data_root = root.path().to_string_lossy().into_owned();
        let snapshot = json!({
            "tenantId": "tenant", "runnerSessionId": "session",
            "capabilitySnapshotId": "snapshot", "revision": "revision",
            "controlPlaneOrigin": origin, "expiresAt": "2099-01-01T00:00:00Z",
            "toolInventory": []
        });
        let mut recoveries = 0;
        for attempt in 0..2 {
            let native = NativeControlTransport::new("test-token", Duration::from_secs(2)).unwrap();
            let mut transport =
                RotatingControlTransport::new(native, None, &config.data_root, "test-token");
            assert_eq!(
                transport.send_wss(&endpoint.wss_url, &heartbeat_event()),
                Ok(AckState::Applied)
            );
            let stop = AtomicBool::new(false);
            let mut channel = ControlChannel::default();
            let mut tools = Vec::new();
            let mut snapshot = snapshot.clone();
            let result = run_live_control_loop(
                &config,
                &endpoint,
                &mut transport,
                &mut channel,
                NodeKind::LocalDevice,
                0,
                &mut tools,
                &mut snapshot,
                None,
                Some(&stop),
                &mut || {
                    recoveries += 1;
                    if attempt == 1 {
                        stop.store(true, Ordering::Release);
                    }
                },
            );
            if attempt == 0 {
                assert!(result.is_err());
            } else {
                assert!(result.is_ok());
            }
            assert_eq!(recoveries, attempt + 1);
        }
        server.join().unwrap();
    }

    #[test]
    fn credential_rotation_during_wss_receive_reconnects_and_renews_heartbeat_evidence() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let token_b = token("jti-B");
        let connection_a = connection(token_a.clone());
        persist(root.path(), &connection_a);

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!(
            "ws://{}/api/runners/control",
            listener.local_addr().unwrap()
        );
        let (credential_rotated_tx, credential_rotated_rx) = std::sync::mpsc::channel();
        let server = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut first_socket = tungstenite::accept(stream).unwrap();
            first_socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"accepted"}"#.into(),
                ))
                .unwrap();
            let _heartbeat = first_socket.read().unwrap();
            first_socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"applied"}"#.into(),
                ))
                .unwrap();
            credential_rotated_rx
                .recv_timeout(Duration::from_secs(3))
                .unwrap();
            let _ = first_socket.send(tungstenite::Message::Text(
                r#"{"type":"runner.test.event"}"#.into(),
            ));

            let (stream, _) = listener.accept().unwrap();
            let mut second_socket = tungstenite::accept(stream).unwrap();
            second_socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"accepted"}"#.into(),
                ))
                .unwrap();
            let _heartbeat = second_socket.read().unwrap();
            second_socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"applied"}"#.into(),
                ))
                .unwrap();
        });

        let proof = DeviceProofSigner::from_material(
            &crate::device_proof::DeviceProofMaterial {
                device_id: connection_a.device_id.clone(),
                machine_fingerprint: connection_a.machine_fingerprint.clone(),
                public_key_pem: connection_a.public_key_pem.clone(),
                private_key_pem: connection_a.private_key_pem.clone(),
            },
            &token_a,
        )
        .unwrap();
        let native =
            NativeControlTransport::with_device_proof(token_a, Duration::from_secs(2), Some(proof))
                .unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&connection_a),
            root.path().to_str().unwrap(),
            &connection_a.control_token,
        );

        assert_eq!(
            transport.send_wss(&endpoint, &heartbeat_event()),
            Ok(AckState::Applied)
        );
        assert!(transport
            .last_control_plane_heartbeat_acknowledged_at_ms
            .is_some());

        let connection_path = crate::connection::connection_path(root.path().to_str().unwrap());
        let mut connection_b = connection_a;
        connection_b.control_token = token_b;
        let updater = thread::spawn(move || {
            thread::sleep(Duration::from_millis(250));
            std::fs::write(&connection_path, serde_json::to_vec(&connection_b).unwrap()).unwrap();
            credential_rotated_tx.send(()).unwrap();
        });

        assert_eq!(
            transport.receive_server_message(),
            Err(TransportError::Idle)
        );
        updater.join().unwrap();
        assert_eq!(transport.credential_revision, 2);
        assert!(transport
            .last_control_plane_heartbeat_acknowledged_at_ms
            .is_none());

        assert_eq!(
            transport.send_wss(&endpoint, &heartbeat_event()),
            Ok(AckState::Applied)
        );
        assert!(transport
            .last_control_plane_heartbeat_acknowledged_at_ms
            .is_some());
        server.join().unwrap();
    }

    #[test]
    fn a_server_401_for_unexpired_access_token_rotates_and_reconnects_same_runner() {
        let root = tempfile::tempdir().unwrap();
        let old_token = token("jti-old");
        let new_token = token("jti-new");
        let mut saved = connection(old_token.clone());
        saved.refresh_token = token("jti-refresh");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        saved.server_url = format!("http://{}", listener.local_addr().unwrap());
        let endpoint = format!(
            "ws://{}/api/runners/control",
            listener.local_addr().unwrap()
        );
        persist(root.path(), &saved);
        let expected_new_token = new_token.clone();
        let response_body = json!({
            "controlToken": new_token,
            "refreshToken": "rotated-refresh-token",
            "runnerSessionId": "session-rotation-test"
        })
        .to_string();
        let expected_old_token = old_token.clone();
        let expected_refresh_token = saved.refresh_token.clone();
        let server = thread::spawn(move || {
            let (mut rejected_stream, _) = listener.accept().unwrap();
            let mut request_buf = [0; 8192];
            let length = rejected_stream.read(&mut request_buf).unwrap();
            let request = String::from_utf8_lossy(&request_buf[..length]).to_ascii_lowercase();
            assert!(request.starts_with("get /api/runners/control "));
            assert!(request.contains(&format!(
                "authorization: bearer {}",
                expected_old_token.to_ascii_lowercase()
            )));
            rejected_stream
                .write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .unwrap();

            let (mut refresh_stream, _) = listener.accept().unwrap();
            let length = refresh_stream.read(&mut request_buf).unwrap();
            let request = String::from_utf8_lossy(&request_buf[..length]).to_ascii_lowercase();
            assert!(request.starts_with("post /api/runners/runner-rotation-test/access/refresh "));
            assert!(request.contains(&format!(
                "authorization: bearer {}",
                expected_refresh_token.to_ascii_lowercase()
            )));
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{}",
                response_body.len(), response_body
            );
            refresh_stream.write_all(response.as_bytes()).unwrap();

            let (stream, _) = listener.accept().unwrap();
            let mut socket = tungstenite::accept(stream).unwrap();
            socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"accepted"}"#.into(),
                ))
                .unwrap();
            let _capabilities = socket.read().unwrap();
            socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"applied"}"#.into(),
                ))
                .unwrap();
            let _heartbeat = socket.read().unwrap();
            socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"applied"}"#.into(),
                ))
                .unwrap();
        });
        let proof = DeviceProofSigner::from_material(
            &crate::device_proof::DeviceProofMaterial {
                device_id: saved.device_id.clone(),
                machine_fingerprint: saved.machine_fingerprint.clone(),
                public_key_pem: saved.public_key_pem.clone(),
                private_key_pem: saved.private_key_pem.clone(),
            },
            &old_token,
        )
        .unwrap();
        let native = NativeControlTransport::with_device_proof(
            old_token.clone(),
            Duration::from_secs(2),
            Some(proof),
        )
        .unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&saved),
            root.path().to_str().unwrap(),
            &old_token,
        );

        assert_eq!(
            transport.send_wss(&endpoint, &capability_event()),
            Err(TransportError::Idle)
        );
        assert_eq!(transport.current_token, expected_new_token);
        assert_eq!(transport.credential_revision, 2);
        assert_eq!(
            transport.send_wss(&endpoint, &capability_event()),
            Ok(AckState::Applied)
        );
        assert_eq!(
            transport.send_wss(&endpoint, &heartbeat_event()),
            Ok(AckState::Applied)
        );
        let persisted = crate::connection::load_connection(root.path().to_str().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(persisted.runner_id, saved.runner_id);
        assert_eq!(persisted.device_id, saved.device_id);
        assert_eq!(persisted.runner_session_id, saved.runner_session_id);
        assert_eq!(persisted.control_token, transport.current_token);
        assert!(transport
            .last_control_plane_heartbeat_acknowledged_at_ms
            .is_some());
        assert!(transport.last_capability_acknowledged_at.is_some());
        server.join().unwrap();
    }

    #[test]
    fn active_loop_transport_reads_rotated_connection_and_rebuilds_token_bound_device_proof() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let token_b = token("jti-B");
        let connection_a = connection(token_a.clone());
        persist(root.path(), &connection_a);

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!(
            "ws://{}/api/runners/control",
            listener.local_addr().unwrap()
        );
        let captures = Arc::new(Mutex::new(Vec::<Vec<(String, String)>>::new()));
        let captures_server = Arc::clone(&captures);
        let server = thread::spawn(move || {
            for ack in ["rejected", "applied"] {
                let (stream, _) = listener.accept().unwrap();
                let captures = Arc::clone(&captures_server);
                let mut socket = tungstenite::accept_hdr(
                    stream,
                    move |request: &tungstenite::handshake::server::Request,
                          response: tungstenite::handshake::server::Response| {
                        let headers = [
                            "authorization",
                            "x-runner-device-id",
                            "x-runner-device-public-key",
                            "x-runner-device-nonce",
                            "x-runner-device-timestamp",
                            "x-runner-device-signature",
                            "x-runner-body-sha256",
                        ]
                        .into_iter()
                        .map(|name| {
                            (
                                name.to_owned(),
                                request
                                    .headers()
                                    .get(name)
                                    .and_then(|value| value.to_str().ok())
                                    .unwrap_or_default()
                                    .to_owned(),
                            )
                        })
                        .collect();
                        captures.lock().unwrap().push(headers);
                        Ok(response)
                    },
                )
                .unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        r#"{"ackState":"accepted"}"#.into(),
                    ))
                    .unwrap();
                let _event = socket.read().unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        format!(r#"{{"ackState":"{ack}"}}"#).into(),
                    ))
                    .unwrap();
            }
        });

        let proof_a = DeviceProofSigner::from_material(
            &crate::device_proof::DeviceProofMaterial {
                device_id: connection_a.device_id.clone(),
                machine_fingerprint: connection_a.machine_fingerprint.clone(),
                public_key_pem: connection_a.public_key_pem.clone(),
                private_key_pem: connection_a.private_key_pem.clone(),
            },
            &token_a,
        )
        .unwrap();
        let native = NativeControlTransport::with_device_proof(
            token_a.clone(),
            Duration::from_secs(2),
            Some(proof_a),
        )
        .unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&connection_a),
            root.path().to_str().unwrap(),
            &token_a,
        );

        assert_eq!(
            transport.send_wss(&endpoint, &capability_event()),
            Ok(AckState::Rejected)
        );
        assert!(transport.last_capability_acknowledged_at.is_none());
        assert_eq!(
            transport.last_capability_ack_state.as_deref(),
            Some("rejected")
        );
        assert_eq!(
            transport.last_capability_correlation_id.as_deref(),
            Some("runner:runner-rotation-test")
        );
        assert_eq!(
            transport.last_capability_snapshot_revision.as_deref(),
            Some("r2")
        );
        transport.inner.close_wss();

        let mut connection_b = connection_a.clone();
        connection_b.control_token = token_b.clone();
        persist(root.path(), &connection_b);
        assert_eq!(
            transport.send_wss(&endpoint, &capability_event()),
            Ok(AckState::Applied)
        );
        assert_eq!(
            transport.last_capability_ack_state.as_deref(),
            Some("applied")
        );
        assert!(transport.last_capability_acknowledged_at.is_some());
        server.join().unwrap();

        let captures = captures.lock().unwrap();
        assert_eq!(captures.len(), 2);
        assert_eq!(captures[0][0].1, format!("Bearer {token_a}"));
        assert_eq!(captures[1][0].1, format!("Bearer {token_b}"));
        let headers = &captures[1];
        let header = |name: &str| {
            headers
                .iter()
                .find(|(key, _)| key == name)
                .unwrap()
                .1
                .as_str()
        };
        let public_key_pem = header("x-runner-device-public-key").replace("\\n", "\n");
        let public_key = rsa::RsaPublicKey::from_public_key_pem(&public_key_pem).unwrap();
        let verifying_key = VerifyingKey::<Sha256>::new(public_key);
        let signature_bytes = base64::engine::general_purpose::STANDARD
            .decode(header("x-runner-device-signature"))
            .unwrap();
        let signature = Signature::try_from(signature_bytes.as_slice()).unwrap();
        let signed_payload = [
            "GET",
            "/api/runners/control",
            "jti-B",
            header("x-runner-device-timestamp"),
            header("x-runner-device-nonce"),
            header("x-runner-body-sha256"),
        ]
        .join("\n");
        verifying_key
            .verify(signed_payload.as_bytes(), &signature)
            .expect("the new bearer token must use its matching device proof");
        assert_eq!(transport.credential_revision, 2);
        assert!(transport.last_rotation_at.is_some());
        assert!(transport.last_wss_auth_acknowledged_at.is_some());
        assert!(transport.last_capability_acknowledged_at.is_some());
        assert_eq!(
            transport.last_capability_snapshot_revision.as_deref(),
            Some("r2")
        );
        assert!(!transport
            .credential_diagnostics(None)
            .to_string()
            .contains(&token_a));
        assert!(!transport
            .credential_diagnostics(None)
            .to_string()
            .contains(&token_b));
    }

    #[test]
    fn active_loop_refreshes_near_expiry_credentials_and_persists_rotation() {
        use std::io::{Read, Write};

        let root = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let server_origin = format!("http://{}", listener.local_addr().unwrap());
        let old_access = token_expiring_soon(
            "access-old",
            "session-rotation-test",
            "tenant-rotation-test",
        );
        let old_refresh = token_expiring_soon(
            "refresh-old",
            "session-rotation-test",
            "tenant-rotation-test",
        );
        let new_access = token("access-new");
        let new_refresh = token("refresh-new");
        let response_body = json!({
            "controlToken": new_access.clone(),
            "refreshToken": new_refresh.clone(),
            "runnerSessionId": "session-rotation-test"
        })
        .to_string();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut request = Vec::new();
            let mut chunk = [0; 1024];
            loop {
                let read = stream.read(&mut chunk).unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..read]);
                let text = String::from_utf8_lossy(&request);
                let Some((headers, body)) = text.split_once("\r\n\r\n") else {
                    continue;
                };
                let expected = headers
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        name.eq_ignore_ascii_case("content-length")
                            .then(|| value.trim().parse::<usize>().ok())
                            .flatten()
                    })
                    .unwrap_or(0);
                if body.len() >= expected {
                    break;
                }
            }
            let request = String::from_utf8_lossy(&request);
            assert!(request
                .starts_with("POST /api/runners/runner-rotation-test/access/refresh HTTP/1.1"));
            let reply = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{}",
                response_body.len(),
                response_body
            );
            stream.write_all(reply.as_bytes()).unwrap();
        });

        let mut persisted = connection(old_access.clone());
        persisted.server_url = server_origin.clone();
        persisted.control_token = old_access.clone();
        persisted.refresh_token = old_refresh;
        persist(root.path(), &persisted);
        let native =
            NativeControlTransport::new(old_access.clone(), Duration::from_secs(1)).unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&persisted),
            root.path().to_str().unwrap(),
            &old_access,
        );

        assert_eq!(transport.refresh_credentials_if_changed(), Ok(true));
        server.join().unwrap();
        assert_eq!(transport.access_token(), new_access);
        assert_eq!(transport.credential_revision, 2);
        assert_eq!(
            crate::connection::load_connection(root.path().to_str().unwrap())
                .unwrap()
                .unwrap()
                .refresh_token,
            new_refresh
        );
        assert!(transport.last_rotation_at.is_some());
        assert!(!transport
            .credential_diagnostics(None)
            .to_string()
            .contains("private_key"));
    }

    #[test]
    fn changed_session_or_tenant_fails_closed_without_replacing_current_credentials() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let connection_a = connection(token_a.clone());
        for (session, tenant) in [
            ("session-other", "tenant-rotation-test"),
            ("session-rotation-test", "tenant-other"),
        ] {
            let native =
                NativeControlTransport::new(token_a.clone(), Duration::from_secs(1)).unwrap();
            let mut transport = RotatingControlTransport::new(
                native,
                Some(&connection_a),
                root.path().to_str().unwrap(),
                &token_a,
            );
            let mut changed = connection_a.clone();
            changed.runner_session_id = Some(session.into());
            changed.tenant_id = Some(tenant.into());
            changed.control_token = token_for("jti-other", session, tenant);
            persist(root.path(), &changed);

            assert_eq!(
                transport.refresh_credentials_if_changed(),
                Err(TransportError::CredentialBindingMismatch)
            );
            assert_eq!(transport.access_token(), token_a);
            assert_eq!(transport.credential_revision, 1);
        }
    }

    #[test]
    fn invalid_rotated_token_is_rejected_and_diagnostic_contains_only_safe_fields() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let connection_a = connection(token_a.clone());
        let native = NativeControlTransport::new(token_a.clone(), Duration::from_secs(1)).unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&connection_a),
            root.path().to_str().unwrap(),
            &token_a,
        );
        let mut changed = connection_a.clone();
        changed.control_token = "not-a-jwt".into();
        persist(root.path(), &changed);

        assert_eq!(
            transport.refresh_credentials_if_changed(),
            Err(TransportError::CredentialInvalid)
        );
        assert_eq!(transport.credential_revision, 1);
        let diagnostics = transport.credential_diagnostics(Some("RUNNER_CREDENTIAL_INVALID"));
        assert_eq!(diagnostics["credentialRevision"], 1);
        assert_eq!(diagnostics["lastFailureCode"], "RUNNER_CREDENTIAL_INVALID");
        let serialized = diagnostics.to_string();
        assert!(!serialized.contains(&token_a));
        assert!(!serialized.contains("private_key"));
    }

    #[test]
    fn repeated_rotations_advance_revision_and_restart_uses_latest_persisted_token() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let token_b = token("jti-B");
        let token_c = token("jti-C");
        let connection_a = connection(token_a.clone());
        persist(root.path(), &connection_a);
        let native = NativeControlTransport::new(token_a.clone(), Duration::from_secs(1)).unwrap();
        let mut active = RotatingControlTransport::new(
            native,
            Some(&connection_a),
            root.path().to_str().unwrap(),
            &token_a,
        );

        let mut connection_b = connection_a.clone();
        connection_b.control_token = token_b.clone();
        persist(root.path(), &connection_b);
        assert_eq!(active.refresh_credentials_if_changed(), Ok(true));
        assert_eq!(active.credential_revision, 2);

        let mut connection_c = connection_a.clone();
        connection_c.control_token = token_c.clone();
        persist(root.path(), &connection_c);
        assert_eq!(active.refresh_credentials_if_changed(), Ok(true));
        assert_eq!(active.credential_revision, 3);
        assert_eq!(active.access_token(), token_c);

        let restarted_native =
            NativeControlTransport::new(token_c.clone(), Duration::from_secs(1)).unwrap();
        let restarted = RotatingControlTransport::new(
            restarted_native,
            Some(&connection_c),
            root.path().to_str().unwrap(),
            &token_c,
        );
        assert_eq!(restarted.credential_revision, 1);
        assert_eq!(restarted.access_token(), token_c);
    }

    #[test]
    fn missing_or_expired_rotated_connection_fails_closed() {
        let root = tempfile::tempdir().unwrap();
        let token_a = token("jti-A");
        let connection_a = connection(token_a.clone());
        let native = NativeControlTransport::new(token_a.clone(), Duration::from_secs(1)).unwrap();
        let mut transport = RotatingControlTransport::new(
            native,
            Some(&connection_a),
            root.path().to_str().unwrap(),
            &token_a,
        );
        assert_eq!(
            transport.refresh_credentials_if_changed(),
            Err(TransportError::CredentialStoreUnavailable)
        );

        let expired = format!(
            "e30.{}.test-signature",
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
                json!({
                    "exp": 1,
                    "jti": "jti-expired",
                    "tenantId": "tenant-rotation-test",
                    "runnerSessionId": "session-rotation-test"
                })
                .to_string()
            )
        );
        let mut expired_connection = connection_a;
        expired_connection.control_token = expired;
        persist(root.path(), &expired_connection);
        assert_eq!(
            transport.refresh_credentials_if_changed(),
            Err(TransportError::CredentialInvalid)
        );
        assert_eq!(transport.credential_revision, 1);
    }
}

/// Polls the durable update command queue and applies one signed update. The
/// server remains the authority for target, hash, signature and command state;
/// this function only performs local verification and atomic replacement.
pub fn poll_and_apply_update(config: &RunnerConfig) -> Result<String, String> {
    let control_url = config
        .control_url
        .as_deref()
        .ok_or_else(|| "RUNNER_CONTROL_URL_REQUIRED".to_string())?;
    let token = control_access_token(config)?;
    let command_url = control_url
        .trim_end_matches('/')
        .strip_suffix("/control")
        .map(|base| format!("{base}/update-commands/next"))
        .ok_or_else(|| "RUNNER_CONTROL_URL_INVALID".to_string())?;
    let command = request_json(config, "GET", &command_url, &token, b"{}")?;
    if command.is_null() {
        return Ok("{\"state\":\"idle\"}".into());
    }
    let command_id = command
        .get("commandId")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_UPDATE_COMMAND_INVALID".to_string())?;
    let download_path = command
        .get("downloadUrl")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_UPDATE_DOWNLOAD_URL_MISSING".to_string())?;
    let expected_hash = command
        .get("expectedSha256")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "RUNNER_UPDATE_HASH_MISSING".to_string())?;
    let signature = command.get("signature").and_then(serde_json::Value::as_str);
    let current = std::env::current_exe().map_err(|_| "RUNNER_CURRENT_BINARY_UNAVAILABLE")?;
    let download_url = absolute_download_url(control_url, download_path)?;
    let downloaded = sibling_download_path(&current, command_id);
    let bytes = request_bytes(config, "GET", &download_url, &token, b"{}").map_err(|error| {
        fail_update(config, &command_url, command_id, &token, "download", error)
    })?;
    fs::write(&downloaded, bytes).map_err(|_| {
        fail_update(
            config,
            &command_url,
            command_id,
            &token,
            "download",
            "RUNNER_UPDATE_DOWNLOAD_WRITE_FAILED".to_string(),
        )
    })?;
    let ack_statuses = update_ack_statuses();
    acknowledge_update(
        config,
        &command_url,
        command_id,
        &token,
        ack_statuses[0],
        "verification",
        None,
    )?;

    let signature_arg = signature.unwrap_or("-");
    let helper = sibling_helper_path(&current, command_id);
    fs::copy(&current, &helper).map_err(|_| {
        fail_update(
            config,
            &command_url,
            command_id,
            &token,
            "verification",
            "RUNNER_UPDATE_HELPER_COPY_FAILED".to_string(),
        )
    })?;
    if let Ok(metadata) = fs::metadata(&current) {
        let _ = fs::set_permissions(&helper, metadata.permissions());
    }
    let child = std::process::Command::new(&helper)
        .arg("__sah-runner-update-child")
        .arg(&current)
        .arg(&downloaded)
        .arg(command_id)
        .arg(expected_hash)
        .arg(signature_arg)
        .arg(&helper)
        .spawn()
        .map_err(|_| {
            fail_update(
                config,
                &command_url,
                command_id,
                &token,
                "verification",
                "RUNNER_UPDATE_HELPER_START_FAILED".to_string(),
            )
        })?;
    drop(child);
    Ok(format!(
        "{{\"state\":\"scheduled\",\"commandId\":\"{command_id}\"}}"
    ))
}

fn update_ack_statuses() -> [&'static str; 4] {
    ["verifying", "replacing", "restarting", "completed"]
}

fn sibling_helper_path(current: &std::path::Path, command_id: &str) -> PathBuf {
    let safe = command_id
        .chars()
        .filter(|value| value.is_ascii_alphanumeric() || *value == '-' || *value == '_')
        .collect::<String>();
    let extension = current
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{value}"))
        .unwrap_or_default();
    current.with_file_name(format!(".sah-runner-update-helper-{safe}{extension}"))
}

fn cleanup_update_helpers(current: &std::path::Path) {
    let Some(parent) = current.parent() else {
        return;
    };
    let Ok(entries) = fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with(".sah-runner-update-helper-"))
        {
            let _ = fs::remove_file(path);
        }
    }
}

fn update_command_url(control_url: &str) -> Result<String, String> {
    control_url
        .trim_end_matches('/')
        .strip_suffix("/control")
        .map(|base| format!("{base}/update-commands/next"))
        .ok_or_else(|| "RUNNER_CONTROL_URL_INVALID".to_string())
}

fn update_ack_url(command_url: &str, command_id: &str) -> String {
    format!("{command_url}/{command_id}/ack").replace("/update-commands/next/", "/update-commands/")
}

fn acknowledge_update(
    config: &RunnerConfig,
    command_url: &str,
    command_id: &str,
    token: &str,
    status: &str,
    phase: &str,
    error_code: Option<&str>,
) -> Result<(), String> {
    let mut ack = serde_json::json!({ "status": status, "phase": phase });
    if let Some(error_code) = error_code {
        ack["errorCode"] = serde_json::Value::String(error_code.to_string());
    }
    let body = canonical_json_bytes(&ack)?;
    let endpoint = update_ack_url(command_url, command_id);
    let mut last_error = "RUNNER_UPDATE_ACK_FAILED".to_string();
    for attempt in 0..2 {
        match request_json(config, "POST", &endpoint, token, &body) {
            Ok(_) => return Ok(()),
            Err(error) => {
                last_error = error;
                if attempt == 0 {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
            }
        }
    }
    Err(last_error)
}

fn fail_update(
    config: &RunnerConfig,
    command_url: &str,
    command_id: &str,
    token: &str,
    phase: &str,
    error: String,
) -> String {
    let _ = acknowledge_update(
        config,
        command_url,
        command_id,
        token,
        "failed",
        phase,
        Some(&error),
    );
    error
}

/// Runs after the original process exits so Windows can replace the executable
/// without holding an image-file lock. The same path is used on Unix for one
/// deterministic update contract across all native targets.
pub fn run_update_child(config: &RunnerConfig, args: &[String]) -> Result<(), String> {
    if args.len() != 6 {
        return Err("RUNNER_UPDATE_HELPER_ARGS_INVALID".into());
    }
    let current = PathBuf::from(&args[0]);
    let downloaded = PathBuf::from(&args[1]);
    let command_id = &args[2];
    let expected_hash = &args[3];
    let signature = if args[4] == "-" {
        None
    } else {
        Some(args[4].as_str())
    };
    let _helper = PathBuf::from(&args[5]);
    let control_url = config
        .control_url
        .as_deref()
        .ok_or_else(|| "RUNNER_CONTROL_URL_REQUIRED".to_string())?;
    let command_url = update_command_url(control_url)?;
    let token = std::env::var("SAH_RUNNER_ACCESS_TOKEN").unwrap_or_default();
    if token.trim().is_empty() {
        return Err("RUNNER_ACCESS_TOKEN_REQUIRED_FOR_CONTROL".into());
    }
    std::thread::sleep(std::time::Duration::from_millis(500));
    let ack_statuses = update_ack_statuses();
    acknowledge_update(
        config,
        &command_url,
        command_id,
        &token,
        ack_statuses[1],
        "replacement",
        None,
    )
    .map_err(|error| {
        fail_update(
            config,
            &command_url,
            command_id,
            &token,
            "verification",
            error,
        )
    })?;
    let public_key = std::env::var("SAH_RUNNER_RELEASE_PUBLIC_KEY").ok();
    let backup = match apply_verified_update(
        &current,
        &downloaded,
        expected_hash,
        signature,
        public_key.as_deref(),
    ) {
        Ok(backup) => backup,
        Err(error) => {
            let _ = acknowledge_update(
                config,
                &command_url,
                command_id,
                &token,
                "failed",
                "replacement",
                Some(&error),
            );
            return Err(error);
        }
    };
    acknowledge_update(
        config,
        &command_url,
        command_id,
        &token,
        ack_statuses[2],
        "restarting",
        None,
    )
    .map_err(|error| {
        let _ = crate::update::rollback(&current, &backup);
        let _ = acknowledge_update(
            config,
            &command_url,
            command_id,
            &token,
            "rolled_back",
            "rollback",
            Some(&error),
        );
        error
    })?;
    let confirm = std::process::Command::new(&current)
        .arg("__sah-runner-update-confirm")
        .arg(command_id)
        .spawn()
        .and_then(|mut child| child.wait())
        .map_err(|_| "RUNNER_UPDATE_CONFIRM_FAILED".to_string());
    let confirm = match confirm {
        Ok(status) => status,
        Err(error) => {
            let _ = crate::update::rollback(&current, &backup);
            let _ = acknowledge_update(
                config,
                &command_url,
                command_id,
                &token,
                "rolled_back",
                "rollback",
                Some(&error),
            );
            return Err(error);
        }
    };
    if !confirm.success() {
        crate::update::rollback(&current, &backup)?;
        let _ = acknowledge_update(
            config,
            &command_url,
            command_id,
            &token,
            "rolled_back",
            "rollback",
            Some("RUNNER_UPDATE_HEALTH_CONFIRMATION_FAILED"),
        );
        return Err("RUNNER_UPDATE_HEALTH_CONFIRMATION_FAILED".into());
    }
    acknowledge_update(
        config,
        &command_url,
        command_id,
        &token,
        ack_statuses[3],
        "completed",
        None,
    )?;
    std::process::Command::new(&current)
        .arg("run")
        .spawn()
        .map_err(|_| "RUNNER_UPDATE_RESTART_FAILED".to_string())?;
    Ok(())
}

pub fn confirm_update(config: &RunnerConfig, _command_id: &str) -> Result<(), String> {
    connection_status(config, "update-confirm").map(|_| ())
}

fn sibling_download_path(current: &std::path::Path, command_id: &str) -> PathBuf {
    let safe = command_id
        .chars()
        .filter(|value| value.is_ascii_alphanumeric() || *value == '-' || *value == '_')
        .collect::<String>();
    current.with_file_name(format!(".sah-runner-update-{safe}"))
}

fn absolute_download_url(control_url: &str, path: &str) -> Result<String, String> {
    if !path.starts_with('/') || path.contains("..") || path.contains('?') || path.contains('#') {
        return Err("RUNNER_UPDATE_DOWNLOAD_URL_INVALID".into());
    }
    let authority = control_url
        .split_once("://")
        .and_then(|(_, rest)| rest.split('/').next())
        .ok_or_else(|| "RUNNER_CONTROL_URL_INVALID".to_string())?;
    Ok(format!("https://{authority}{path}"))
}

fn request_json(
    config: &RunnerConfig,
    method: &str,
    endpoint: &str,
    token: &str,
    body: &[u8],
) -> Result<serde_json::Value, String> {
    let bytes = request_bytes(config, method, endpoint, token, body)?;
    serde_json::from_slice(&bytes).map_err(|_| "RUNNER_UPDATE_RESPONSE_INVALID".into())
}

fn request_bytes(
    config: &RunnerConfig,
    method: &str,
    endpoint: &str,
    token: &str,
    body: &[u8],
) -> Result<Vec<u8>, String> {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .build()
        .new_agent();
    let path = endpoint_path(endpoint).map_err(|_| "RUNNER_UPDATE_ENDPOINT_INVALID")?;
    if method != "GET" && method != "POST" {
        return Err("RUNNER_UPDATE_METHOD_INVALID".into());
    }
    let mut request_builder = ureq::http::Request::builder()
        .method(method)
        .uri(endpoint)
        .header("Authorization", format!("Bearer {token}"))
        .header("X-SmartAIHub-Runner-Id", &config.runner_id)
        .header("Content-Type", "application/json");
    let proof = if std::env::var("SAH_RUNNER_ACCESS_TOKEN")
        .unwrap_or_default()
        .trim()
        .is_empty()
    {
        crate::connection::load_connection(&config.connection_store_root())?
            .map(|connection| {
                DeviceProofSigner::from_material(
                    &crate::device_proof::DeviceProofMaterial {
                        device_id: connection.device_id,
                        machine_fingerprint: connection.machine_fingerprint,
                        public_key_pem: connection.public_key_pem,
                        private_key_pem: connection.private_key_pem,
                    },
                    token,
                )
            })
            .transpose()?
    } else {
        DeviceProofSigner::from_env(config.device_id.as_deref().unwrap_or_default(), token)?
    };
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
        .map_err(|_| "RUNNER_UPDATE_REQUEST_BUILD_FAILED")?;
    let response = agent
        .run(request)
        .map_err(|_| "RUNNER_UPDATE_REQUEST_FAILED")?;
    if !response.status().is_success() {
        return Err(format!(
            "RUNNER_UPDATE_REQUEST_REJECTED_{}",
            response.status().as_u16()
        ));
    }
    response
        .into_body()
        .with_config()
        .limit(750 * 1024 * 1024)
        .read_to_vec()
        .map_err(|_| "RUNNER_UPDATE_RESPONSE_READ_FAILED".into())
}

fn control_access_token(config: &RunnerConfig) -> Result<String, String> {
    let configured = std::env::var("SAH_RUNNER_ACCESS_TOKEN").unwrap_or_default();
    if !configured.trim().is_empty() {
        return Ok(configured);
    }
    crate::connection::load_or_refresh(config)?
        .map(|connection| connection.control_token)
        .ok_or_else(|| "RUNNER_ACCESS_TOKEN_REQUIRED_FOR_CONTROL".into())
}

pub fn refresh_interval_seconds() -> Result<std::time::Duration, String> {
    parse_refresh_interval(
        std::env::var("SAH_RUNNER_REFRESH_INTERVAL_SECONDS")
            .ok()
            .as_deref(),
    )
}

fn parse_refresh_interval(raw: Option<&str>) -> Result<std::time::Duration, String> {
    let seconds = match raw {
        None => DEFAULT_REFRESH_INTERVAL_SECONDS,
        Some(value) => value
            .parse::<u64>()
            .map_err(|_| "RUNNER_REFRESH_INTERVAL_INVALID".to_string())?,
    };
    if !(MIN_REFRESH_INTERVAL_SECONDS..=MAX_REFRESH_INTERVAL_SECONDS).contains(&seconds) {
        return Err("RUNNER_REFRESH_INTERVAL_OUT_OF_RANGE".into());
    }
    Ok(std::time::Duration::from_secs(seconds))
}

fn capability_snapshot(
    config: &RunnerConfig,
    tools: &[ToolCandidate],
    runner_session_id: Option<&str>,
    tenant_id: Option<&str>,
    task_id: Option<&str>,
    control_plane_origin: &str,
) -> serde_json::Value {
    let mut workspace_facts = crate::workspace_registry::snapshot_facts(config).unwrap_or_default();
    for workspace in &mut workspace_facts {
        workspace.task_id = task_id.map(str::to_string);
    }
    let workspace_ids = workspace_facts
        .iter()
        .map(|workspace| workspace.workspace_id.clone())
        .collect::<Vec<_>>();
    let observed_at = current_time_iso();
    let expires_at = current_time_iso_after(CAPABILITY_SNAPSHOT_TTL);
    let snapshot_revision = format!("snapshot:{}:{}", config.runner_id, observed_at);
    let capability_snapshot_id = format!("capability:{}:{}", config.runner_id, observed_at);
    let tool_inventory = tools
        .iter()
        .map(|tool| {
            let model_catalog = if tool.adapter_id.as_deref() == Some(crate::copilot_harness::ADAPTER_ID)
                && tool.auth_state == CapabilityDimension::Ready
                && tool.version_probe_state == crate::discovery::ProbeState::Passed
            {
                match tool.executable_path.as_deref()
                    .ok_or_else(|| "RUNNER_ADAPTER_EXECUTABLE_PATH_MISSING".to_string())
                    .and_then(|program| crate::copilot_harness::refresh_model_catalog(program, Duration::from_secs(8)))
                {
                    Ok(catalog) => json!({
                        "state": "discovered",
                        "adapterId": crate::copilot_harness::ADAPTER_ID,
                        "adapterVersion": crate::copilot_harness::ADAPTER_ID,
                        "cliVersion": catalog.cli_version,
                        "accountProviderFingerprint": catalog.account_provider_fingerprint,
                        "accountScopeState": catalog.account_scope_state,
                        "source": catalog.source,
                        "revision": catalog.revision,
                        "verificationState": catalog.verification_state,
                        "observedAt": observed_at,
                        "expiresAt": expires_at,
                        "models": catalog.models,
                    }),
                    Err(error_code) => json!({
                        "state": "error",
                        "adapterId": crate::copilot_harness::ADAPTER_ID,
                        "adapterVersion": crate::copilot_harness::ADAPTER_ID,
                        "cliVersion": tool.version,
                        "observedAt": observed_at,
                        "expiresAt": expires_at,
                        "errorCode": error_code,
                    }),
                }
            } else if tool.adapter_id.as_deref() != Some("codex.v1") {
                serde_json::Value::Null
            } else if tool.auth_state == CapabilityDimension::Ready
                && tool.version_probe_state == crate::discovery::ProbeState::Passed
            {
                match crate::adapters::refresh_model_catalog(tool, Duration::from_secs(8)) {
                    Ok(catalog) => json!({
                        "state": "discovered",
                        "adapterId": "codex.v1",
                        "adapterVersion": "codex.v1",
                        "cliVersion": catalog.cli_version,
                        "accountProviderFingerprint": catalog.account_provider_fingerprint,
                        "accountScopeState": catalog.account_scope_state,
                        "source": catalog.source,
                        "revision": catalog.revision,
                        "verificationState": catalog.verification_state,
                        "observedAt": observed_at,
                        "expiresAt": expires_at,
                        "models": catalog.models,
                    }),
                    Err(error_code) => json!({
                        "state": "error",
                        "adapterId": "codex.v1",
                        "adapterVersion": "codex.v1",
                        "cliVersion": tool.version,
                        "observedAt": observed_at,
                        "expiresAt": expires_at,
                        "errorCode": error_code,
                    }),
                }
            } else {
                json!({
                    "state": "not_ready",
                    "adapterId": "codex.v1",
                    "adapterVersion": "codex.v1",
                    "cliVersion": tool.version,
                    "observedAt": observed_at,
                    "expiresAt": expires_at,
                })
            };
            json!({
                "toolId": tool.tool_id,
                "kind": serde_json::to_value(tool.kind).unwrap_or_else(|_| json!("generic_cli")),
                "displayName": tool.display_name,
                "version": tool.version,
                "adapterId": tool.adapter_id,
                "adapterVersion": serde_json::Value::Null,
                "discoverySource": tool.discovery_source,
                "installState": if tool.install_state == CapabilityDimension::Unavailable { "not_installed" } else { "installed" },
                "configurationState": dimension_to_configuration(tool.configuration_state),
                "authState": dimension_to_auth(tool.auth_state),
                "healthState": dimension_to_health(tool.health_state),
                "availabilityState": dimension_to_availability(tool.availability_state, tool.trust_state),
                "trustState": tool.trust_state,
                "fingerprint": tool.fingerprint,
                "versionProbeState": tool.version_probe_state,
                "taskProbeState": tool.task_probe_state,
                "taskProbeObservedAtMs": tool.task_probe_observed_at_ms,
                "taskProbeExpiresAtMs": tool.task_probe_expires_at_ms,
                "taskProbeEvidenceRef": tool.task_probe_evidence_ref,
                "authorizationEvidenceRef": tool.authorization_evidence_ref,
                "modelCatalog": model_catalog,
                "observedAt": observed_at,
                "expiresAt": expires_at,
                "reasonCodes": tool.reason_codes,
            })
        })
        .collect::<Vec<_>>();
    let capability_inventory = tools
        .iter()
        .map(|tool| {
            json!({
                "capabilityId": format!("tool.execute.{}", tool.tool_id),
                "contractVersion": "sah-cap-v1",
                "implementationId": tool.adapter_id.as_deref().unwrap_or(&tool.tool_id),
                "controlProfile": tool.control_profile,
                "resourceProfile": "medium",
                "maxConcurrency": u64::from(tool.concurrency_limit.max(1)),
                "availabilityState": dimension_to_availability(tool.availability_state, tool.trust_state),
                "policyDecision": "pending",
                "confidence": if tool.trust_state == TrustState::Ready { json!(1) } else { json!(0.5) },
                "observedAt": observed_at,
                "expiresAt": expires_at,
                "reasonCodes": tool.reason_codes,
            })
        })
        .collect::<Vec<_>>();
    let browser_tool = tools
        .iter()
        .find(|tool| matches!(tool.kind, crate::discovery::ToolKind::Browser));
    let browser_ready = browser_tool.is_some_and(|tool| tool.trust_state == TrustState::Ready);
    let browser_capability = browser_tool.map_or_else(
        || {
            json!({
                "availabilityState": "unavailable",
                "authState": "unavailable",
                "probeState": "unavailable",
                "reasonCodes": ["browser_not_discovered"],
            })
        },
        |tool| {
            json!({
                "availabilityState": if browser_ready { "available" } else { "unavailable" },
                "authState": dimension_to_auth(tool.auth_state),
                "probeState": browser_probe_state(tool),
                "reasonCodes": tool.reason_codes,
                "manifest": {
                    "runnerId": config.runner_id,
                    "runnerSessionId": runner_session_id,
                    "capabilitySnapshotId": capability_snapshot_id,
                    "runtimeVersion": RUNNER_VERSION,
                    "adapterVersion": tool.adapter_id,
                    "browserEngine": if browser_ready { json!("chromium") } else { serde_json::Value::Null },
                    "browserVersion": if browser_ready { tool.version.clone() } else { None::<String> },
                    "supports": {
                        "structuredObservation": browser_ready,
                        "semanticClick": browser_ready,
                        "semanticType": browser_ready,
                        "screenshot": browser_ready,
                        "visualFallback": browser_ready,
                        "cancellation": browser_ready,
                        "evidence": browser_ready,
                    },
                    "authState": dimension_to_auth(tool.auth_state),
                    "probeState": browser_probe_state(tool),
                    "observedAt": observed_at,
                    "expiresAt": expires_at,
                    "authorizationEvidenceRef": tool.authorization_evidence_ref,
                    "probeEvidenceRef": tool.probe_evidence_ref,
                }
            })
        },
    );
    json!({
        "runnerId": config.runner_id,
        "tenantId": tenant_id,
        "runnerVersion": RUNNER_VERSION,
        "contractVersion": "sah-runner-v1",
        "supportedMediaImageContracts": ["codex-media-image-v1"],
        "controlPlaneOrigin": control_plane_origin,
        "revision": snapshot_revision,
        "runnerSessionId": runner_session_id,
        "capabilitySnapshotId": capability_snapshot_id,
        "observedAt": observed_at,
        "expiresAt": expires_at,
        "capabilities": tools.iter().map(|tool| format!("tool.execute.{}", tool.tool_id)).collect::<Vec<_>>(),
        "workspaceIds": workspace_ids,
        "workspaces": workspace_facts,
        "runWorkspaces": crate::workspace_registry::list_run_workspaces(config).unwrap_or_default(),
        "resourceClass": "medium",
        "platform": {
            "os": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "target": target_triple(),
            "machineName": std::env::var("COMPUTERNAME")
                .or_else(|_| std::env::var("HOSTNAME"))
                .ok()
                .map(|name| name.trim().chars().take(80).collect::<String>())
                .filter(|name| !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))),
        },
        "toolInventory": tool_inventory,
        "capabilityInventory": capability_inventory,
        "computerUse": {
            "browser": browser_capability,
            "desktop": {
                "availabilityState": "unavailable",
                "authState": "unavailable",
                "probeState": "unavailable",
                "reasonCodes": ["desktop_adapter_not_configured"],
            },
        },
    })
}

fn deterministic_certification_adapter_enabled() -> bool {
    if std::env::var("SAH_RUNNER_CERTIFICATION_ADAPTER").as_deref() != Ok("deterministic") {
        return false;
    }
    let Ok(control_url) = std::env::var("SAH_RUNNER_CONTROL_URL") else {
        return false;
    };
    control_url.starts_with("http://127.0.0.1:")
        || control_url.starts_with("http://localhost:")
        || control_url.starts_with("http://[::1]:")
}

fn snapshot_expiry_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .saturating_add(300_000)
        .min(u128::from(u64::MAX)) as u64
}

fn browser_probe_state(tool: &ToolCandidate) -> &'static str {
    match tool.trust_state {
        TrustState::Ready => "ready",
        TrustState::AuthRequired => "pairing_required",
        TrustState::Degraded => "degraded",
        TrustState::Unsupported => "unavailable",
        _ => "probe_required",
    }
}

fn target_triple() -> String {
    match std::env::consts::OS {
        "windows" => format!("{}-pc-windows-msvc", std::env::consts::ARCH),
        "macos" => format!("{}-apple-darwin", std::env::consts::ARCH),
        "linux" => format!("{}-unknown-linux-gnu", std::env::consts::ARCH),
        other => format!("{}-{}", std::env::consts::ARCH, other),
    }
}

fn dimension_to_configuration(dimension: CapabilityDimension) -> &'static str {
    match dimension {
        CapabilityDimension::Ready => "configured",
        _ => "unknown",
    }
}

fn dimension_to_auth(dimension: CapabilityDimension) -> &'static str {
    match dimension {
        CapabilityDimension::Ready => "authenticated",
        CapabilityDimension::Required => "auth_required",
        CapabilityDimension::Failed => "auth_failed",
        _ => "unknown",
    }
}

fn dimension_to_health(dimension: CapabilityDimension) -> &'static str {
    match dimension {
        CapabilityDimension::Ready => "healthy",
        CapabilityDimension::Failed => "unhealthy",
        _ => "unknown",
    }
}

fn dimension_to_availability(dimension: CapabilityDimension, trust: TrustState) -> &'static str {
    match (dimension, trust) {
        (CapabilityDimension::Ready, TrustState::Busy) => "busy",
        (CapabilityDimension::Ready, _) => "available",
        (CapabilityDimension::Unavailable, _) | (_, TrustState::Unsupported) => "unavailable",
        (_, TrustState::Disabled) => "disabled",
        _ => "unknown",
    }
}

fn current_time_iso() -> String {
    current_time_iso_after(std::time::Duration::ZERO)
}

fn current_time_iso_after(offset: std::time::Duration) -> String {
    let now = std::time::SystemTime::now()
        .checked_add(offset)
        .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
    let duration = now
        .duration_since(std::time::SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    let total_days = (duration.as_secs() / 86_400) as i64;
    let seconds_today = duration.as_secs() % 86_400;
    let (year, month, day) = civil_from_days(total_days);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        seconds_today / 3_600,
        (seconds_today % 3_600) / 60,
        seconds_today % 60,
        duration.subsec_millis()
    )
}

// Howard Hinnant's Gregorian calendar conversion, kept local to avoid a date dependency in the
// headless Runner binary.
fn civil_from_days(days_since_unix_epoch: i64) -> (i64, i64, i64) {
    let shifted = days_since_unix_epoch + 719_468;
    let era = if shifted >= 0 {
        shifted / 146_097
    } else {
        (shifted - 146_096) / 146_097
    };
    let day_of_era = shifted - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_prime = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_prime + 2) / 5 + 1;
    let month = month_prime + if month_prime < 10 { 3 } else { -9 };
    (year + if month <= 2 { 1 } else { 0 }, month, day)
}

#[cfg(test)]
mod lifecycle_tests {
    use super::{
        browser_execution_capacity_available, build_keepalive_envelope,
        cancellation_target_command_id, cancellation_target_matches, capability_snapshot,
        delivery_transport_label, external_agent_readiness_ref, keepalive_due,
        parse_refresh_interval, persist_and_send_runner_receipt,
        recover_interrupted_external_agent_commands, replay_pending_runner_receipts,
        runner_receipt_payload, semantic_receipt_payload, send_external_progress_receipt,
        snapshot_evidence, update_ack_statuses, CAPABILITY_SNAPSHOT_REFRESH_INTERVAL,
        CAPABILITY_SNAPSHOT_TTL,
    };
    #[cfg(target_os = "linux")]
    use super::{build_local_session_inventories, MAX_SAFE_JS_INTEGER};
    use crate::config::{RunnerConfig, RunnerProfile};
    use crate::control_channel::{ControlChannel, RunnerExecutionBinding};
    use crate::discovery::scan_known_tools;
    use crate::journal::RunnerReceiptJournal;
    use crate::protocol::{
        AckState, Envelope, NodeKind, RunnerJobCommand, RunnerJobReceiptEventType,
    };
    use crate::transport::{ControlEndpoint, ControlTransport, TransportError, TransportMode};
    use serde_json::json;
    use std::collections::VecDeque;
    use std::time::Duration;

    #[cfg(target_os = "linux")]
    #[test]
    fn modular_discovery_is_bound_to_the_dev_runner_control_path() {
        let target = "https://aimarkethubs.com/api/runners/runner-1/control";
        let mut config = RunnerConfig::local("runner-1", "device-1", target);
        let endpoint = ControlEndpoint::from_control_url(target).unwrap();
        assert!(super::validate_modular_dev_discovery_scope(&config, &endpoint).is_ok());
        for wrong in [
            "https://smartaihub.app/api/runners/runner-1/control",
            "https://aimarkethubs.com/api/runners/runner-2/control",
        ] {
            let endpoint = ControlEndpoint::from_control_url(wrong).unwrap();
            assert!(super::validate_modular_dev_discovery_scope(&config, &endpoint).is_err());
        }
        config.lease_id = Some("test-lease".into());
        assert!(super::validate_modular_dev_discovery_scope(&config, &endpoint).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn modular_discovery_uses_durable_sequences_and_only_observation_events() {
        #[derive(Default)]
        struct DiscoveryTransport {
            events: Vec<Envelope>,
            fail_reconciliation: bool,
        }

        impl ControlTransport for DiscoveryTransport {
            fn send_wss(&mut self, _: &str, _: &Envelope) -> Result<AckState, TransportError> {
                panic!("discovery is HTTPS only");
            }

            fn send_https(&mut self, _: &str, event: &Envelope) -> Result<AckState, TransportError> {
                self.events.push(event.clone());
                if self.fail_reconciliation && event.payload["type"] == "runner.reconcile" {
                    return Err(TransportError::HttpRejected(503));
                }
                Ok(AckState::Applied)
            }
        }

        let root = tempfile::tempdir().unwrap();
        let target = "https://aimarkethubs.com/api/runners/runner-1/control";
        let mut config = RunnerConfig::local("runner-1", "device-1", target);
        config.data_root = root.path().to_string_lossy().into_owned();
        let endpoint = ControlEndpoint::from_control_url(target).unwrap();
        let mut transport = DiscoveryTransport {
            fail_reconciliation: true,
            ..Default::default()
        };
        assert!(super::publish_modular_dev_discovery(
            &config, &endpoint, &mut transport, "session-1", "tenant-1",
        )
        .is_err());
        transport.fail_reconciliation = false;
        let status = super::publish_modular_dev_discovery(
            &config, &endpoint, &mut transport, "session-1", "tenant-1",
        )
        .unwrap();
        let status: serde_json::Value = serde_json::from_str(&status).unwrap();
        assert_eq!(status["state"], "observed");
        assert_eq!(status["dispatchReady"], false);
        for pair in transport.events.chunks_exact(2) {
            assert!(pair[0].sequence >= 1);
            assert_eq!(pair[0].sequence + 1, pair[1].sequence);
            assert_eq!(pair[0].payload["type"], "runner.capabilities.update");
            assert_eq!(pair[1].payload["type"], "runner.reconcile");
            assert_eq!(pair[0].payload["snapshot"]["capabilities"], json!([]));
            assert_eq!(pair[0].payload["snapshot"]["capabilityInventory"], json!([]));
            assert_eq!(pair[1].payload["activeJobs"], json!([]));
            assert_eq!(
                pair[0].payload["snapshot"]["revision"],
                pair[1].payload["capabilityRevision"]
            );
        }
        assert_eq!(transport.events.len(), 4);
        assert!(transport.events.windows(2).all(|pair| pair[0].sequence < pair[1].sequence));
        let final_sequence = transport.events.last().unwrap().sequence;
        assert!(super::reserve_modular_discovery_sequence(root.path(), 1).unwrap() > final_sequence);
    }

    #[test]
    fn task_probe_evidence_is_redacted_and_bound_to_runner_session() {
        let root = tempfile::tempdir().unwrap();
        let mut config =
            RunnerConfig::local("runner-evidence-test", "device", "https://example.test");
        config.data_root = root.path().to_string_lossy().into_owned();
        let mut tool = scan_known_tools(RunnerProfile::LocalDevice, &["codex".into()])
            .into_iter()
            .find(|candidate| candidate.tool_id == "codex")
            .unwrap();
        tool.version = Some("test-codex".into());
        tool.version_probe_state = crate::discovery::ProbeState::Passed;
        tool.auth_state = crate::discovery::CapabilityDimension::Ready;
        tool.health_state = crate::discovery::CapabilityDimension::Ready;
        tool.availability_state = crate::discovery::CapabilityDimension::Ready;

        let evidence = super::save_task_probe_evidence(
            &config,
            &tool,
            crate::discovery::ProbeState::Passed,
            Some("task_probe_ok"),
        )
        .unwrap();
        let persisted =
            std::fs::read_to_string(super::task_probe_evidence_path(&config.data_root)).unwrap();
        assert!(!persisted.contains("response"));
        assert!(!persisted.contains("secret task output"));
        assert!(!persisted.contains("control-token"));

        let entries = super::load_task_probe_evidence(&config.data_root);
        let mut matching = tool.clone();
        matching.version = None;
        matching.version_probe_state = crate::discovery::ProbeState::NotRun;
        matching.auth_state = crate::discovery::CapabilityDimension::Unknown;
        matching.health_state = crate::discovery::CapabilityDimension::Unknown;
        matching.availability_state = crate::discovery::CapabilityDimension::Unknown;
        super::apply_task_probe_evidence(&mut matching, &entries, &config.runner_id, None, None);
        assert_eq!(
            matching.task_probe_state,
            crate::discovery::ProbeState::Passed
        );
        assert_eq!(matching.version.as_deref(), Some("test-codex"));
        assert_eq!(
            matching.version_probe_state,
            crate::discovery::ProbeState::Passed
        );
        assert_eq!(
            matching.auth_state,
            crate::discovery::CapabilityDimension::Ready
        );
        assert_eq!(matching.trust_state, crate::discovery::TrustState::Ready);
        assert_eq!(
            matching.task_probe_evidence_ref.as_deref(),
            Some(evidence.evidence_ref.as_str())
        );

        let mut different_session = tool;
        super::apply_task_probe_evidence(
            &mut different_session,
            &entries,
            &config.runner_id,
            Some("new-session"),
            Some("tenant"),
        );
        assert_eq!(
            different_session.task_probe_state,
            crate::discovery::ProbeState::NotRun
        );
    }

    #[test]
    fn fresh_task_probe_evidence_survives_execution_version_recheck() {
        let root = tempfile::tempdir().unwrap();
        let mut config =
            RunnerConfig::local("runner-execution-probe", "device", "https://example.test");
        config.data_root = root.path().to_string_lossy().into_owned();
        let mut verified = scan_known_tools(RunnerProfile::LocalDevice, &["codex".into()])
            .into_iter()
            .find(|candidate| candidate.tool_id == "codex")
            .unwrap();
        verified.version = Some("test-codex".into());
        verified.version_probe_state = crate::discovery::ProbeState::Passed;
        verified.auth_state = crate::discovery::CapabilityDimension::Ready;
        verified.health_state = crate::discovery::CapabilityDimension::Ready;
        verified.availability_state = crate::discovery::CapabilityDimension::Ready;
        let evidence = super::save_task_probe_evidence(
            &config,
            &verified,
            crate::discovery::ProbeState::Passed,
            Some("task_probe_ok"),
        )
        .unwrap();

        // A dispatch-time version/auth probe has no task_probe_ok result and
        // therefore downgrades the candidate until its matching task evidence
        // is restored.
        let mut candidate = verified;
        crate::adapters::apply_probe(
            &mut candidate,
            crate::adapters::AdapterProbeResult {
                version: "test-codex".into(),
                authenticated: true,
                healthy: true,
                available: true,
                reason_codes: vec!["version_probe_ok".into(), "auth_status_ok".into()],
            },
        )
        .unwrap();
        assert_eq!(candidate.trust_state, crate::discovery::TrustState::Probed);
        assert!(!crate::adapters::can_execute(&candidate));

        super::apply_fresh_task_probe_evidence(
            &config,
            std::slice::from_mut(&mut candidate),
            None,
            None,
        );

        assert_eq!(
            candidate.task_probe_state,
            crate::discovery::ProbeState::Passed
        );
        assert_eq!(
            candidate.task_probe_evidence_ref.as_deref(),
            Some(evidence.evidence_ref.as_str())
        );
        assert_eq!(candidate.trust_state, crate::discovery::TrustState::Ready);
        assert!(crate::adapters::can_execute(&candidate));
    }

    #[test]
    fn expired_task_probe_is_retained_for_diagnostics_but_not_authorization() {
        let root = tempfile::tempdir().unwrap();
        let mut config =
            RunnerConfig::local("runner-expired-probe", "device", "https://example.test");
        config.data_root = root.path().to_string_lossy().into_owned();
        let mut tool = scan_known_tools(RunnerProfile::LocalDevice, &["codex".into()])
            .into_iter()
            .find(|candidate| candidate.tool_id == "codex")
            .unwrap();
        tool.version = Some("test-codex".into());
        tool.version_probe_state = crate::discovery::ProbeState::Passed;
        tool.auth_state = crate::discovery::CapabilityDimension::Ready;

        let mut evidence = super::save_task_probe_evidence(
            &config,
            &tool,
            crate::discovery::ProbeState::Passed,
            Some("task_probe_ok"),
        )
        .unwrap();
        evidence.observed_at_ms = super::current_time_ms().saturating_sub(2 * 60 * 60 * 1000);
        evidence.expires_at_ms = evidence.observed_at_ms + 60 * 60 * 1000;
        evidence.evidence_ref = super::task_probe_evidence_ref(&evidence);
        std::fs::write(
            super::task_probe_evidence_path(&config.data_root),
            serde_json::to_vec(&vec![evidence]).unwrap(),
        )
        .unwrap();

        let entries = super::load_task_probe_evidence(&config.data_root);
        assert_eq!(entries.len(), 1, "expired evidence remains diagnosable");
        let mut matching = tool;
        super::apply_task_probe_evidence(&mut matching, &entries, &config.runner_id, None, None);
        assert_eq!(
            matching.task_probe_state,
            crate::discovery::ProbeState::Passed
        );
        assert!(matching.task_probe_expires_at_ms.unwrap() <= super::current_time_ms());
        assert!(
            super::external_agent_readiness_ref(
                &config,
                &matching,
                Some("session"),
                Some("tenant"),
                Some(super::snapshot_expiry_ms()),
            )
            .is_none(),
            "expired task probes must never authorize execution"
        );
    }

    #[test]
    fn authenticated_codex_has_session_bound_evidence_without_certification_mode() {
        let config = RunnerConfig::local("runner-codex", "device-codex", "https://example.test");
        let mut tool = scan_known_tools(RunnerProfile::LocalDevice, &["codex".into()])
            .into_iter()
            .find(|tool| tool.tool_id == "codex")
            .unwrap();
        crate::adapters::apply_probe(
            &mut tool,
            crate::adapters::AdapterProbeResult {
                version: "TEST_ONLY_codex".into(),
                authenticated: true,
                healthy: true,
                available: true,
                reason_codes: vec![
                    "version_probe_ok".into(),
                    "auth_status_ok".into(),
                    "task_probe_ok".into(),
                ],
            },
        )
        .unwrap();
        tool.task_probe_state = crate::discovery::ProbeState::Passed;
        tool.task_probe_observed_at_ms = Some(super::current_time_ms());
        tool.task_probe_expires_at_ms = Some(super::current_time_ms() + 60_000);
        tool.task_probe_evidence_ref = Some("runner-task-probe:sha256:test".into());
        let expiry = super::snapshot_expiry_ms();
        let evidence = external_agent_readiness_ref(
            &config,
            &tool,
            Some("session"),
            Some("tenant"),
            Some(expiry),
        );
        assert!(evidence
            .as_deref()
            .unwrap()
            .starts_with("runner-agent-auth:sha256:"));
        assert!(
            external_agent_readiness_ref(&config, &tool, None, Some("tenant"), Some(expiry))
                .is_none()
        );
        assert!(
            external_agent_readiness_ref(&config, &tool, Some("session"), None, Some(expiry))
                .is_none()
        );
        assert!(external_agent_readiness_ref(
            &config,
            &tool,
            Some("session"),
            Some("tenant"),
            Some(1)
        )
        .is_none());
        tool.authorization_evidence_ref = evidence;
        let snapshot = capability_snapshot(
            &config,
            &[tool.clone()],
            Some("session"),
            Some("tenant"),
            None,
            "https://example.test",
        );
        assert!(snapshot["toolInventory"][0]["authorizationEvidenceRef"].is_string());
        assert_eq!(
            snapshot["capabilityInventory"][0]["policyDecision"],
            "pending"
        );
        tool.auth_state = crate::discovery::CapabilityDimension::Required;
        assert!(external_agent_readiness_ref(
            &config,
            &tool,
            Some("session"),
            Some("tenant"),
            Some(expiry)
        )
        .is_none());
    }

    #[test]
    fn authenticated_copilot_has_session_bound_evidence_after_real_task_probe() {
        let config =
            RunnerConfig::local("runner-copilot", "device-copilot", "https://example.test");
        let mut tool = scan_known_tools(RunnerProfile::LocalDevice, &["copilot".into()])
            .into_iter()
            .find(|tool| tool.tool_id == "copilot")
            .unwrap_or_else(|| {
                let mut tool = scan_known_tools(RunnerProfile::LocalDevice, &["codex".into()])
                    .into_iter()
                    .find(|tool| tool.tool_id == "codex")
                    .unwrap();
                tool.tool_id = "copilot".into();
                tool.adapter_id = Some(crate::copilot_harness::ADAPTER_ID.into());
                tool
            });
        tool.adapter_id = Some(crate::copilot_harness::ADAPTER_ID.into());
        tool.trust_state = crate::discovery::TrustState::Ready;
        tool.auth_state = crate::discovery::CapabilityDimension::Ready;
        tool.version_probe_state = crate::discovery::ProbeState::Passed;
        tool.task_probe_state = crate::discovery::ProbeState::Passed;
        tool.task_probe_expires_at_ms = Some(super::current_time_ms() + 60_000);
        tool.task_probe_evidence_ref = Some("runner-task-probe:sha256:copilot".into());
        let evidence = external_agent_readiness_ref(
            &config,
            &tool,
            Some("session"),
            Some("tenant"),
            Some(super::snapshot_expiry_ms()),
        );
        assert!(evidence.is_some());
    }

    #[test]
    fn cancellation_targets_the_original_execution_command() {
        let command = RunnerJobCommand {
            command_id: "cancel-1".into(),
            command_type: "cancel".into(),
            contract_version: crate::protocol::RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: None,
            project_ref: None,
            workspace_ref: None,
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: None,
            browser_engine_constraint: None,
            idempotency_key: "cancel:job-1:1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "input-1".into(),
            payload: json!({"targetCommandId": "execute-1"}),
        };
        assert_eq!(cancellation_target_command_id(&command), Some("execute-1"));
    }

    #[test]
    fn cancellation_rejects_targets_from_another_binding() {
        let mut cancel = RunnerJobCommand {
            command_id: "cancel-1".into(),
            command_type: "cancel".into(),
            contract_version: crate::protocol::RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: None,
            project_ref: None,
            workspace_ref: None,
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: None,
            browser_engine_constraint: None,
            idempotency_key: "cancel:job-1:1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "input-1".into(),
            payload: json!({"targetCommandId": "execute-1"}),
        };
        let mut target = RunnerJobCommand {
            command_id: "execute-1".into(),
            command_type: "execute".into(),
            payload: json!({}),
            ..cancel.clone()
        };
        target.command_type = "execute".into();
        assert!(cancellation_target_matches(&cancel, &target));
        target.tenant_id = "tenant-other".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.tenant_id = cancel.tenant_id.clone();
        target.runner_session_id = "session-other".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.runner_session_id = cancel.runner_session_id.clone();
        target.fencing_token += 1;
        assert!(!cancellation_target_matches(&cancel, &target));
        cancel.command_id = "execute-1".into();
        assert!(!cancellation_target_matches(&cancel, &target));
    }

    #[test]
    fn browser_cancellation_requires_the_full_original_runner_binding() {
        let mut cancel = RunnerJobCommand {
            command_id: "cancel-browser-1".into(),
            command_type: "cancel".into(),
            contract_version: crate::protocol::RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-browser-1".into(),
            attempt: 2,
            lease_id: "lease-browser-1".into(),
            fencing_token: 9,
            tenant_id: "tenant-browser-1".into(),
            user_id: Some(42),
            project_ref: Some("project-browser-1".into()),
            workspace_ref: Some("workspace-browser-1".into()),
            runner_id: "runner-browser-1".into(),
            runner_session_id: "session-browser-1".into(),
            capability_snapshot_id: "capability-browser-1".into(),
            capability_snapshot_revision: "revision-browser-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "computer_use.browser".into(),
            adapter_id: "browser.v1".into(),
            adapter_version_constraint: Some("=1.2.3".into()),
            browser_engine_constraint: Some("chromium".into()),
            idempotency_key: "cancel:job-browser-1:2".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-browser-1".into(),
            input_ref: "input-browser-1".into(),
            payload: json!({"targetCommandId": "execute-browser-1"}),
        };
        let mut target = RunnerJobCommand {
            command_id: "execute-browser-1".into(),
            command_type: "execute".into(),
            payload: json!({}),
            ..cancel.clone()
        };
        assert!(cancellation_target_matches(&cancel, &target));

        target.contract_version = "runner-job-v0".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.contract_version = cancel.contract_version.clone();
        target.user_id = Some(43);
        assert!(!cancellation_target_matches(&cancel, &target));
        target.user_id = cancel.user_id;
        target.capability_snapshot_revision = "stale-revision".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.capability_snapshot_revision = cancel.capability_snapshot_revision.clone();
        target.browser_engine_constraint = None;
        assert!(!cancellation_target_matches(&cancel, &target));
        target.browser_engine_constraint = cancel.browser_engine_constraint.clone();
        target.adapter_version_constraint = Some("=1.2.4".into());
        assert!(!cancellation_target_matches(&cancel, &target));
        target.adapter_version_constraint = cancel.adapter_version_constraint.clone();
        target.authorization_grant_ref = "other-grant".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.authorization_grant_ref = cancel.authorization_grant_ref.clone();
        target.project_ref = Some("other-project".into());
        assert!(!cancellation_target_matches(&cancel, &target));
        target.project_ref = cancel.project_ref.clone();
        target.workspace_ref = Some("other-workspace".into());
        assert!(!cancellation_target_matches(&cancel, &target));
        target.workspace_ref = cancel.workspace_ref.clone();
        target.control_plane_origin = "http://other-control-plane:3000".into();
        assert!(!cancellation_target_matches(&cancel, &target));
        target.control_plane_origin = cancel.control_plane_origin.clone();
        target.attempt += 1;
        assert!(!cancellation_target_matches(&cancel, &target));
        target.attempt = cancel.attempt;
        target.input_ref = "runner-cancel:operation".into();
        assert!(cancellation_target_matches(&cancel, &target));
        cancel.payload["targetCommandId"] = json!("execute-other");
        assert!(!cancellation_target_matches(&cancel, &target));
    }

    #[test]
    fn browser_execution_capacity_is_bounded_to_one_active_process_per_runner() {
        assert!(browser_execution_capacity_available(0));
        assert!(!browser_execution_capacity_available(1));
        assert!(!browser_execution_capacity_available(2));
    }

    #[test]
    fn refresh_interval_is_bounded_and_defaults_safely() {
        assert_eq!(
            parse_refresh_interval(None).unwrap(),
            Duration::from_secs(300)
        );
        assert_eq!(
            parse_refresh_interval(Some("15")).unwrap(),
            Duration::from_secs(15)
        );
        assert_eq!(
            parse_refresh_interval(Some("86400")).unwrap(),
            Duration::from_secs(86_400)
        );
        assert_eq!(
            parse_refresh_interval(Some("14")).unwrap_err(),
            "RUNNER_REFRESH_INTERVAL_OUT_OF_RANGE"
        );
        assert_eq!(
            parse_refresh_interval(Some("not-a-number")).unwrap_err(),
            "RUNNER_REFRESH_INTERVAL_INVALID"
        );
    }

    #[test]
    fn control_channel_keepalive_is_due_only_after_bounded_idle_interval() {
        assert!(!keepalive_due(
            Duration::from_secs(29),
            Duration::from_secs(30)
        ));
        assert!(keepalive_due(
            Duration::from_secs(30),
            Duration::from_secs(30)
        ));
        assert!(keepalive_due(
            Duration::from_secs(90),
            Duration::from_secs(30)
        ));
    }

    #[test]
    fn capability_snapshot_refresh_is_scheduled_before_snapshot_expiry() {
        assert!(CAPABILITY_SNAPSHOT_REFRESH_INTERVAL < CAPABILITY_SNAPSHOT_TTL);
        assert!(CAPABILITY_SNAPSHOT_REFRESH_INTERVAL <= CAPABILITY_SNAPSHOT_TTL / 2);
        assert!(!keepalive_due(
            CAPABILITY_SNAPSHOT_REFRESH_INTERVAL - Duration::from_secs(1),
            CAPABILITY_SNAPSHOT_REFRESH_INTERVAL
        ));
        assert!(keepalive_due(
            CAPABILITY_SNAPSHOT_REFRESH_INTERVAL,
            CAPABILITY_SNAPSHOT_REFRESH_INTERVAL
        ));
    }

    #[test]
    fn control_channel_keepalive_uses_reconcile_contract() {
        let mut channel = crate::control_channel::ControlChannel::default();
        channel.connect();
        channel.authenticated();
        let envelope = build_keepalive_envelope(
            &mut channel,
            NodeKind::LocalDevice,
            "runner-p213",
            "revision-p213",
        )
        .expect("keepalive should use the existing envelope contract");

        assert_eq!(envelope.payload["type"], "runner.reconcile");
        assert_eq!(envelope.payload["command"], "keepalive");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn startup_inventory_serializes_only_live_registry_processes() {
        let temp = tempfile::tempdir().unwrap();
        let identity =
            crate::session_registry::capture_process_identity(std::process::id()).unwrap();
        let mut registry = crate::session_registry::SessionRegistry::open(temp.path()).unwrap();
        let manifest = crate::session_registry::LocalSessionManifest {
            schema_version: crate::session_registry::SESSION_REGISTRY_SCHEMA_VERSION,
            session_id: "session-live".into(),
            worker_job_id: "123e4567-e89b-42d3-a456-426614174000".into(),
            worker_job_attempt: 1,
            lease_fencing_version: 3,
            runner_id: "runner-1".into(),
            session_generation: 2,
            authority_epoch: 4,
            placement_epoch: 5,
            job_control_revision: 6,
            driver_id: "linux.pty.v1".into(),
            continuity_class: "reattachable".into(),
            session_host_version: "1".into(),
            process: identity.clone(),
            host_process: Some(identity),
            workspace_ref: "workspace-1".into(),
            command_sequence: 7,
            event_sequence: 8,
            last_state: "running".into(),
        };
        registry.upsert(manifest.clone()).unwrap();
        for index in 1..65 {
            let mut additional = manifest.clone();
            additional.session_id = format!("session-live-{index}");
            registry.upsert(additional).unwrap();
        }
        let mut unsupported = manifest;
        unsupported.session_id = "session-invalid-job".into();
        unsupported.worker_job_id = "not-a-uuid".into();
        registry.upsert(unsupported).unwrap();
        let mut unsafe_revision = registry.inventory()[0].clone();
        unsafe_revision.session_id = "session-unsafe-revision".into();
        unsafe_revision.lease_fencing_version = MAX_SAFE_JS_INTEGER + 1;
        registry.upsert(unsafe_revision).unwrap();
        drop(registry);

        let inventories =
            build_local_session_inventories(temp.path(), "runner-1", "auth-session").unwrap();
        assert_eq!(inventories.len(), 2);
        let inventory = &inventories[0];
        assert_eq!(inventory["type"], "runner.session.inventory");
        assert_eq!(inventory["runnerSessionId"], "auth-session");
        assert_eq!(inventory["records"].as_array().unwrap().len(), 64);
        assert_eq!(inventories[1]["records"].as_array().unwrap().len(), 1);
        assert_eq!(inventory["records"][0]["generation"], 2);
        assert_eq!(
            inventory["records"][0]["processIdentity"]["pid"],
            std::process::id()
        );
    }

    #[test]
    fn delivery_evidence_reports_the_actual_transport_mode() {
        assert_eq!(delivery_transport_label(TransportMode::WssFastPath), "wss");
        assert_eq!(
            delivery_transport_label(TransportMode::HttpsDurableFallback),
            "https_fallback"
        );
    }

    #[test]
    fn update_ack_sequence_matches_server_state_machine() {
        assert_eq!(
            update_ack_statuses(),
            ["verifying", "replacing", "restarting", "completed"]
        );
    }

    #[test]
    fn computer_use_browser_is_unavailable_until_probe_and_pairing_are_ready() {
        let config = RunnerConfig::local("runner-1", "device-1", "https://example.test");
        let tools = scan_known_tools(RunnerProfile::LocalDevice, &["browser".into()]);
        let snapshot =
            capability_snapshot(&config, &tools, None, None, None, "https://example.test");
        let evidence = snapshot_evidence(&snapshot);

        assert_eq!(
            snapshot["computerUse"]["browser"]["availabilityState"],
            "unavailable"
        );
        assert_eq!(snapshot["computerUse"]["browser"]["authState"], "unknown");
        assert_eq!(evidence["runnerId"], "runner-1");
        assert_eq!(evidence["revision"], snapshot["revision"]);
        assert_eq!(evidence["browser"]["probeState"], "probe_required");
        assert_eq!(
            snapshot["computerUse"]["desktop"]["availabilityState"],
            "unavailable"
        );
    }

    #[test]
    fn capability_snapshot_publishes_workspace_ids_but_not_local_paths() {
        let temp = tempfile::tempdir().unwrap();
        let project = temp.path().join("private-project-folder");
        let data_root = temp.path().join("runner-data");
        std::fs::create_dir_all(&project).unwrap();
        let mut config = RunnerConfig {
            data_root: data_root.to_string_lossy().into_owned(),
            ..RunnerConfig::local("runner-1", "device-1", "https://example.test")
        };
        config.job_id = Some("job-42".into());
        let registered = crate::workspace_registry::register(&config, &project).unwrap();
        crate::workspace_registry::bind_identity(
            &config,
            &registered.workspace_id,
            Some("project-a"),
            Some("github.com/org/repository"),
        )
        .unwrap();
        let tools = scan_known_tools(RunnerProfile::LocalDevice, &[]);

        let snapshot = capability_snapshot(
            &config,
            &tools,
            None,
            None,
            config.job_id.as_deref(),
            "https://example.test",
        );
        let serialized = serde_json::to_string(&snapshot).unwrap();

        assert_eq!(
            snapshot["workspaceIds"],
            serde_json::json!([registered.workspace_id])
        );
        assert_eq!(
            snapshot["workspaces"][0]["workspaceId"],
            registered.workspace_id
        );
        assert_eq!(
            snapshot["workspaces"][0]["displayName"],
            "private-project-folder"
        );
        assert_eq!(snapshot["workspaces"][0]["projectId"], "project-a");
        assert_eq!(
            snapshot["workspaces"][0]["repositoryId"],
            "github.com/org/repository"
        );
        assert_eq!(
            snapshot["workspaces"][0]["gitHead"],
            serde_json::Value::Null
        );
        assert_eq!(
            snapshot["workspaces"][0]["gitBranch"],
            serde_json::Value::Null
        );
        assert_eq!(snapshot["workspaces"][0]["dirty"], false);
        assert_eq!(snapshot["workspaces"][0]["taskId"], "job-42");
        assert_eq!(
            snapshot["workspaces"][0]["convergenceState"],
            "NOT_REPORTED"
        );
        assert_eq!(
            snapshot["workspaces"][0]["convergenceCanonicalSha"],
            serde_json::Value::Null
        );
        assert!(!serialized.contains(&project.to_string_lossy().to_string()));
    }

    #[test]
    fn semantic_completion_receipt_carries_only_bounded_verification_intent() {
        let command = RunnerJobCommand {
            command_id: "command-1".into(),
            command_type: "execute".into(),
            contract_version: "runner-job-v1".into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: None,
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "https://example.test".into(),
            execution_kind: "computer_use.browser".into(),
            adapter_id: "browser.v1".into(),
            adapter_version_constraint: Some("0.1.0".into()),
            browser_engine_constraint: Some("chromium".into()),
            idempotency_key: "idem-1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "runner-auth:sha256:grant".into(),
            input_ref: "runner-input:sha256:input".into(),
            payload: json!({
                "requiresIndependentVerification": true,
                "decisionRequest": { "requestedProvider": "rules", "goal": "observe page" },
                "verification": { "required": true, "verifier": "spec208-independent-v1" },
                "secret": "must-not-echo",
            }),
        };
        let payload =
            semantic_receipt_payload(&command, &RunnerJobReceiptEventType::ExecutionCompleted)
                .unwrap();
        assert_eq!(payload["requiresIndependentVerification"], true);
        assert_eq!(payload["decisionRequest"]["requestedProvider"], "rules");
        assert_eq!(
            payload["verification"]["verifier"],
            "spec208-independent-v1"
        );
        assert!(payload.get("secret").is_none());
        let bound_payload = runner_receipt_payload(&command, Some(payload), None);
        assert_eq!(bound_payload["attempt"], 1);
        assert_eq!(bound_payload["leaseId"], "lease-1");
        assert_eq!(bound_payload["fenceVersion"], 1);
        assert_eq!(bound_payload["capabilitySnapshotId"], "capability-1");
        assert_eq!(bound_payload["capabilitySnapshotRevision"], "revision-1");
        assert_eq!(
            bound_payload["verification"]["verifier"],
            "spec208-independent-v1"
        );
        assert!(
            semantic_receipt_payload(&command, &RunnerJobReceiptEventType::ExecutionStarted)
                .is_none()
        );
        let mut cancel_command = command.clone();
        cancel_command.command_type = "cancel".into();
        cancel_command.payload = json!({
            "cancellationOperationId": "spec224-cancel-op-1",
            "targetCommandId": "execute-1",
        });
        let cancel_payload = runner_receipt_payload(&cancel_command, None, None);
        assert_eq!(
            cancel_payload["cancellationOperationId"],
            "spec224-cancel-op-1"
        );
        assert_eq!(cancel_payload["targetCommandId"], "execute-1");
    }

    struct ReceiptTransport {
        outcomes: VecDeque<Result<AckState, TransportError>>,
        received: Vec<serde_json::Value>,
    }

    fn external_agent_test_command() -> RunnerJobCommand {
        RunnerJobCommand {
            command_id: "external-command-1".into(),
            command_type: "execute".into(),
            contract_version: crate::protocol::RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "external-job-1".into(),
            attempt: 2,
            lease_id: "external-lease-2".into(),
            fencing_token: 7,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: Some("workspace-1".into()),
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "https://example.test".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: None,
            browser_engine_constraint: None,
            idempotency_key: "external-operation-1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-ref-1".into(),
            input_ref: "input-ref-1".into(),
            payload: json!({ "taskId": "task-1" }),
        }
    }

    impl ControlTransport for ReceiptTransport {
        fn send_wss(&mut self, _: &str, event: &Envelope) -> Result<AckState, TransportError> {
            self.received.push(serde_json::to_value(event).unwrap());
            self.outcomes
                .pop_front()
                .unwrap_or(Err(TransportError::Unavailable))
        }

        fn send_https(
            &mut self,
            endpoint: &str,
            event: &Envelope,
        ) -> Result<AckState, TransportError> {
            self.send_wss(endpoint, event)
        }
    }

    #[test]
    fn interrupted_command_recovery_survives_capability_refresh_and_skips_stale_bindings() {
        let root = tempfile::tempdir().unwrap();
        let mut receipt_journal = RunnerReceiptJournal::open(root.path()).unwrap();
        let command = RunnerJobCommand {
            command_id: "command-same-session".into(),
            command_type: "execute".into(),
            contract_version: crate::protocol::RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-recovery".into(),
            attempt: 2,
            lease_id: "lease-2".into(),
            fencing_token: 5,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: Some("workspace-1".into()),
            runner_id: "runner-1".into(),
            runner_session_id: "session-current".into(),
            capability_snapshot_id: "capability-current".into(),
            capability_snapshot_revision: "revision-current".into(),
            control_plane_origin: "https://example.test".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: None,
            browser_engine_constraint: None,
            idempotency_key: "operation-valid".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-ref".into(),
            input_ref: "input-ref".into(),
            payload: json!({ "taskId": "task-valid", "instruction": "not retained" }),
        };
        let mut stale_command = command.clone();
        stale_command.command_id = "command-stale-capability".into();
        stale_command.idempotency_key = "operation-stale".into();
        stale_command.tenant_id = "tenant-other".into();
        let mut stale_origin_command = command.clone();
        stale_origin_command.command_id = "command-stale-origin".into();
        stale_origin_command.idempotency_key = "operation-stale-origin".into();
        stale_origin_command.control_plane_origin = "https://other.example".into();
        let mut changed_session_command = command.clone();
        changed_session_command.command_id = "command-changed-session".into();
        changed_session_command.idempotency_key = "operation-changed-session".into();
        changed_session_command.runner_session_id = "session-old".into();
        receipt_journal
            .claim_external_agent_command(&stale_command)
            .unwrap();
        receipt_journal
            .claim_external_agent_command(&stale_origin_command)
            .unwrap();
        receipt_journal
            .claim_external_agent_command(&command)
            .unwrap();
        receipt_journal
            .claim_external_agent_command(&changed_session_command)
            .unwrap();

        let mut channel = ControlChannel::default();
        channel.connect();
        channel.authenticated();
        channel.bind_execution(RunnerExecutionBinding {
            runner_id: "runner-1".into(),
            tenant_id: "tenant-1".into(),
            runner_session_id: "session-current".into(),
            capability_snapshot_id: "capability-refreshed".into(),
            capability_snapshot_revision: "revision-refreshed".into(),
            control_plane_origin: "https://example.test".into(),
            capability_expires_at: "2099-01-01T00:00:00.000Z".into(),
            browser_ready: false,
            authorization_grant_ref: String::new(),
        });
        let endpoint =
            ControlEndpoint::from_control_url("https://example.test/api/runners").unwrap();
        let mut transport = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Applied), Ok(AckState::Applied)]),
            received: Vec::new(),
        };
        recover_interrupted_external_agent_commands(
            &crate::config::RunnerConfig::local("runner-1", "device-1", "https://example.test"),
            &endpoint,
            &mut transport,
            &mut channel,
            NodeKind::LocalDevice,
            "runner-1",
            "tenant-1",
            "session-current",
            "https://example.test",
            &mut std::collections::HashMap::new(),
            &mut receipt_journal,
            &mut std::collections::HashMap::new(),
        )
        .unwrap();

        assert_eq!(transport.received.len(), 2);
        let same_session_receipt = transport
            .received
            .iter()
            .map(|envelope| &envelope["payload"]["receipt"])
            .find(|receipt| receipt["commandId"] == "command-same-session")
            .unwrap();
        assert_eq!(same_session_receipt["eventType"], "UNKNOWN_OUTCOME");
        assert_eq!(same_session_receipt["runnerSessionId"], "session-current");
        assert!(same_session_receipt["payload"]
            .get("recoveredFromRunnerSessionId")
            .is_none());
        let changed_session_receipt = transport
            .received
            .iter()
            .map(|envelope| &envelope["payload"]["receipt"])
            .find(|receipt| receipt["commandId"] == "command-changed-session")
            .unwrap();
        assert_eq!(changed_session_receipt["eventType"], "UNKNOWN_OUTCOME");
        assert_eq!(
            changed_session_receipt["runnerSessionId"],
            "session-current"
        );
        assert_eq!(
            changed_session_receipt["payload"]["recoveredFromRunnerSessionId"],
            "session-old"
        );
        let unresolved = receipt_journal
            .unresolved_external_agent_commands()
            .unwrap();
        assert_eq!(unresolved.len(), 2);
        assert!(unresolved
            .iter()
            .any(|item| item.command_id == "command-stale-capability"));
        assert!(unresolved
            .iter()
            .any(|item| item.command_id == "command-stale-origin"));
    }

    #[test]
    fn persisted_receipt_replays_after_transport_loss_and_clears_only_after_duplicate_ack() {
        let root = tempfile::tempdir().unwrap();
        let endpoint =
            ControlEndpoint::from_control_url("http://127.0.0.1:31111/api/runners").unwrap();
        let mut envelope = Envelope::new(
            crate::protocol::NodeKind::LocalDevice,
            "runner-replay-test",
            Some("job-replay-test"),
            None,
            Some("lease-replay-test"),
            json!({
                "type": "runner.job.receipt",
                "receipt": { "eventId": "event-stable", "sequence": 1 }
            }),
        );
        envelope.correlation_id = "command-stable".into();
        envelope.sequence = 7;
        envelope.idempotency_key = "command-stable:7".into();

        let mut outbox = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut disconnected = ReceiptTransport {
            outcomes: VecDeque::from([Err(TransportError::Unavailable)]),
            received: Vec::new(),
        };
        assert!(persist_and_send_runner_receipt(
            &endpoint,
            &mut disconnected,
            &mut outbox,
            envelope.clone(),
        )
        .is_err());
        drop(outbox);

        let mut restarted_outbox = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut reconnected = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Duplicate)]),
            received: Vec::new(),
        };
        replay_pending_runner_receipts(&endpoint, &mut reconnected, &mut restarted_outbox).unwrap();
        assert_eq!(reconnected.received.len(), 1);
        assert_eq!(
            reconnected.received[0],
            serde_json::to_value(&envelope).unwrap()
        );
        assert!(restarted_outbox.pending().unwrap().is_empty());
    }

    #[test]
    fn external_agent_progress_receipt_includes_current_execution_fence() {
        let root = tempfile::tempdir().unwrap();
        let endpoint =
            ControlEndpoint::from_control_url("http://127.0.0.1:31111/api/runners").unwrap();
        let mut journal = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut channel = ControlChannel::default();
        channel.connect();
        channel.authenticated();
        let mut sequences = std::collections::HashMap::new();
        let mut transport = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Accepted)]),
            received: Vec::new(),
        };

        send_external_progress_receipt(
            &endpoint,
            &mut transport,
            &mut channel,
            NodeKind::LocalDevice,
            &external_agent_test_command(),
            &mut sequences,
            &mut journal,
            json!({ "state": "running" }),
        )
        .unwrap();

        let receipt_payload = &transport.received[0]["payload"]["receipt"]["payload"];
        assert_eq!(receipt_payload["attempt"], 2);
        assert_eq!(receipt_payload["leaseId"], "external-lease-2");
        assert_eq!(receipt_payload["fenceVersion"], 7);
        assert_eq!(receipt_payload["capabilitySnapshotId"], "capability-1");
        assert_eq!(receipt_payload["capabilitySnapshotRevision"], "revision-1");
        assert_eq!(receipt_payload["harnessEvent"]["state"], "running");
    }

    #[test]
    fn rejected_progress_replay_is_settled_without_blocking_runner_receipts() {
        let root = tempfile::tempdir().unwrap();
        let endpoint =
            ControlEndpoint::from_control_url("http://127.0.0.1:31111/api/runners").unwrap();
        let mut journal = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut progress = Envelope::new(
            NodeKind::LocalDevice,
            "runner-1",
            Some("external-job-1"),
            Some("2"),
            Some("external-lease-2"),
            json!({
                "type": "runner.job.receipt",
                "receipt": {
                    "eventId": "external-command-1:5",
                    "eventType": "PROGRESS",
                    "commandId": "external-command-1",
                    "sequence": 5,
                    "payload": { "attempt": 2 }
                }
            }),
        );
        progress.correlation_id = "external-command-1".into();
        progress.idempotency_key = "external-command-1:5".into();
        journal.enqueue(&progress).unwrap();
        let mut terminal = progress.clone();
        terminal.payload["receipt"]["eventId"] = json!("external-command-1:6");
        terminal.payload["receipt"]["eventType"] = json!("EXECUTION_COMPLETED");
        terminal.payload["receipt"]["sequence"] = json!(6);
        terminal.sequence = 0;
        terminal.idempotency_key = "external-command-1:6".into();
        journal.enqueue(&terminal).unwrap();
        let mut transport = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Rejected), Ok(AckState::Accepted)]),
            received: Vec::new(),
        };

        replay_pending_runner_receipts(&endpoint, &mut transport, &mut journal).unwrap();

        assert!(journal.pending().unwrap().is_empty());
        assert_eq!(
            journal.next_receipt_sequence("external-command-1").unwrap(),
            7
        );
        assert_eq!(transport.received.len(), 2);
        assert_eq!(
            transport.received[0]["payload"]["receipt"]["eventType"],
            "PROGRESS"
        );
        assert_eq!(
            transport.received[1]["payload"]["receipt"]["eventType"],
            "EXECUTION_COMPLETED"
        );
    }

    #[test]
    fn a_newly_rejected_progress_receipt_does_not_abort_external_agent_execution() {
        let root = tempfile::tempdir().unwrap();
        let endpoint =
            ControlEndpoint::from_control_url("http://127.0.0.1:31111/api/runners").unwrap();
        let mut journal = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut channel = ControlChannel::default();
        channel.connect();
        channel.authenticated();
        let mut sequences = std::collections::HashMap::new();
        let mut transport = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Rejected)]),
            received: Vec::new(),
        };

        send_external_progress_receipt(
            &endpoint,
            &mut transport,
            &mut channel,
            NodeKind::LocalDevice,
            &external_agent_test_command(),
            &mut sequences,
            &mut journal,
            json!({ "state": "running" }),
        )
        .unwrap();

        assert!(journal.pending().unwrap().is_empty());
        assert_eq!(
            journal.next_receipt_sequence("external-command-1").unwrap(),
            2
        );
    }

    #[test]
    fn rejected_terminal_receipt_stays_pending_and_fails_closed() {
        let root = tempfile::tempdir().unwrap();
        let endpoint =
            ControlEndpoint::from_control_url("http://127.0.0.1:31111/api/runners").unwrap();
        let mut journal = RunnerReceiptJournal::open(root.path()).unwrap();
        let mut terminal = Envelope::new(
            NodeKind::LocalDevice,
            "runner-1",
            Some("external-job-1"),
            Some("2"),
            Some("external-lease-2"),
            json!({
                "type": "runner.job.receipt",
                "receipt": {
                    "eventId": "external-command-1:6",
                    "eventType": "EXECUTION_COMPLETED",
                    "commandId": "external-command-1",
                    "sequence": 6,
                    "payload": { "attempt": 2 }
                }
            }),
        );
        terminal.correlation_id = "external-command-1".into();
        terminal.idempotency_key = "external-command-1:6".into();
        journal.enqueue(&terminal).unwrap();
        let mut transport = ReceiptTransport {
            outcomes: VecDeque::from([Ok(AckState::Rejected)]),
            received: Vec::new(),
        };

        assert!(replay_pending_runner_receipts(&endpoint, &mut transport, &mut journal).is_err());
        assert_eq!(journal.pending().unwrap().len(), 1);
    }
}
