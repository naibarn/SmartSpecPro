use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROTOCOL_VERSION: &str = "sah-runner-v1";
pub const RUNNER_JOB_COMMAND_CONTRACT_VERSION: &str = "runner-job-v1";
pub const MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Profile {
    LocalDevice,
    SharedContainer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    LocalDevice,
    ManagedContainer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AckState {
    Accepted,
    Applied,
    Rejected,
    Unknown,
    Duplicate,
    OutOfOrder,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunnerJobReceiptEventType {
    CommandReceived,
    CommandAccepted,
    InputMaterialized,
    ExecutionStarted,
    Progress,
    EvidenceCreated,
    ExecutionCompleted,
    CommandRejected,
    ExecutionFailed,
    CancelAcknowledged,
    UnknownOutcome,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerJobCommand {
    pub command_id: String,
    pub command_type: String,
    pub contract_version: String,
    pub job_id: String,
    pub attempt: u32,
    pub lease_id: String,
    pub fencing_token: u64,
    pub tenant_id: String,
    pub user_id: Option<u64>,
    pub project_ref: Option<String>,
    pub workspace_ref: Option<String>,
    pub runner_id: String,
    pub runner_session_id: String,
    pub capability_snapshot_id: String,
    pub capability_snapshot_revision: String,
    pub control_plane_origin: String,
    pub execution_kind: String,
    pub adapter_id: String,
    pub adapter_version_constraint: Option<String>,
    pub browser_engine_constraint: Option<String>,
    pub idempotency_key: String,
    pub deadline: String,
    pub authorization_grant_ref: String,
    pub input_ref: String,
    pub payload: Value,
}

impl RunnerJobCommand {
    pub fn validate(&self) -> Result<(), String> {
        if self.command_id.trim().is_empty()
            || self.job_id.trim().is_empty()
            || self.lease_id.trim().is_empty()
            || self.tenant_id.trim().is_empty()
            || self.runner_id.trim().is_empty()
            || self.runner_session_id.trim().is_empty()
            || self.capability_snapshot_id.trim().is_empty()
            || self.capability_snapshot_revision.trim().is_empty()
            || self.control_plane_origin.trim().is_empty()
            || self.idempotency_key.trim().is_empty()
            || self.authorization_grant_ref.trim().is_empty()
            || self.input_ref.trim().is_empty()
        {
            return Err("RUNNER_COMMAND_IDENTITY_INVALID".into());
        }
        if self.contract_version != RUNNER_JOB_COMMAND_CONTRACT_VERSION {
            return Err("RUNNER_COMMAND_CONTRACT_UNSUPPORTED".into());
        }
        if self.command_type != "execute" && self.command_type != "cancel" {
            return Err("RUNNER_COMMAND_TYPE_INVALID".into());
        }
        if self.command_type == "cancel"
            && !self
                .payload
                .get("targetCommandId")
                .and_then(Value::as_str)
                .is_some_and(|value| valid_command_id(value) && value != self.command_id)
        {
            return Err("RUNNER_CANCEL_TARGET_REQUIRED".into());
        }
        if self.attempt == 0 || self.fencing_token == 0 {
            return Err("RUNNER_COMMAND_FENCE_INVALID".into());
        }
        if let Some(binding) = self.payload.get("executionSession") {
            validate_execution_session_binding(binding, self)?;
            if let Some(grant) = self.payload.get("executionAuthorityGrant") {
                validate_execution_authority_binding(binding, grant, self)?;
            }
        } else if self.payload.get("executionAuthorityGrant").is_some() {
            return Err("RUNNER_AUTHORITY_GRANT_SESSION_REQUIRED".into());
        }
        let browser_command =
            self.execution_kind == "computer_use.browser" && self.adapter_id == "browser.v1";
        #[cfg(feature = "spec208-moli-acceptance")]
        let moli_acceptance_command = self.execution_kind == "computer_use.moli.acceptance"
            && self.adapter_id == "moli.acceptance.v1"
            && self
                .payload
                .get("nonProductionTestAuthority")
                .and_then(Value::as_str)
                == Some("spec208-rootless-acceptance-v1");
        #[cfg(not(feature = "spec208-moli-acceptance"))]
        let moli_acceptance_command = false;
        let external_agent_command = self.execution_kind == "external_agent_task"
            && matches!(
                self.adapter_id.as_str(),
                "codex.v1" | "claude.v1" | "microsoft-copilot.v1"
            );
        if !browser_command && !external_agent_command && !moli_acceptance_command {
            return Err("RUNNER_COMMAND_ADAPTER_UNSUPPORTED".into());
        }
        if browser_command
            && self
                .browser_engine_constraint
                .as_deref()
                .is_some_and(|engine| engine != "chromium")
        {
            return Err("RUNNER_BROWSER_ENGINE_UNSUPPORTED".into());
        }
        if contains_secret_key(&self.payload) {
            return Err("RUNNER_COMMAND_SECRET_FIELD".into());
        }
        validate_media_image_generation_payload(self)?;
        if let Some(policy) = self.payload.get("spec224Execution") {
            let object = policy
                .as_object()
                .ok_or_else(|| "SPEC224_EXECUTION_POLICY_INVALID".to_string())?;
            const POLICY_KEYS: &[&str] = &[
                "mode",
                "sourceFingerprint",
                "allowedWriteSet",
                "platformScope",
                "sourceSnapshotRevision",
                "sourceSha",
                "executionLease",
                "workspaceAccessMode",
            ];
            if object
                .keys()
                .any(|key| !POLICY_KEYS.contains(&key.as_str()))
                || !["mode", "sourceFingerprint", "allowedWriteSet"]
                    .iter()
                    .all(|key| object.contains_key(*key))
                || !policy
                    .get("sourceFingerprint")
                    .and_then(Value::as_str)
                    .is_some_and(|value| {
                        value.len() == 64
                            && value
                                .bytes()
                                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
                    })
                || !matches!(
                    policy.get("mode").and_then(Value::as_str),
                    Some("prompt" | "work_package")
                )
                || policy.get("workspaceAccessMode").is_some_and(|mode| {
                    !matches!(mode.as_str(), Some("workspace" | "exclude_risky"))
                })
            {
                return Err("SPEC224_EXECUTION_POLICY_INVALID".into());
            }
            let paths = policy
                .get("allowedWriteSet")
                .and_then(Value::as_array)
                .ok_or_else(|| "SPEC224_EXECUTION_POLICY_INVALID".to_string())?;
            if paths.is_empty()
                || paths.len() > 256
                || paths.iter().any(|path| {
                    let Some(path) = path.as_str() else {
                        return true;
                    };
                    path.len() > 240
                        || path.is_empty()
                        || path.starts_with('/')
                        || path.contains('\\')
                        || path
                            .split('/')
                            .any(|part| part.is_empty() || part == "." || part == "..")
                        || !path.bytes().all(|byte| {
                            byte.is_ascii_alphanumeric()
                                || matches!(byte, b'*' | b'?' | b'.' | b'_' | b'-' | b'/')
                        })
                })
            {
                return Err("SPEC224_EXECUTION_POLICY_INVALID".into());
            }
            if policy
                .get("workspaceAccessMode")
                .is_some_and(|_| paths.len() != 1 || paths[0].as_str() != Some("**"))
                || (policy.get("workspaceAccessMode").is_none()
                    && paths.iter().any(|path| path.as_str() == Some("**")))
            {
                return Err("SPEC224_EXECUTION_POLICY_INVALID".into());
            }
            if policy.get("platformScope") == Some(&Value::Bool(true)) {
                let source_sha = policy.get("sourceSha").and_then(Value::as_str);
                let source_revision = policy.get("sourceSnapshotRevision").and_then(Value::as_str);
                let lease = policy.get("executionLease").and_then(Value::as_object);
                let lease_keys = [
                    "leaseId",
                    "fencingGeneration",
                    "attemptId",
                    "runId",
                    "jobId",
                    "tenantId",
                    "actorId",
                    "workspaceId",
                    "sourceSha",
                    "sourceFingerprint",
                    "allowedWriteSet",
                ];
                if source_sha.is_none_or(str::is_empty)
                    || source_revision.is_none_or(str::is_empty)
                    || lease.is_none()
                {
                    return Err("SPEC224_EXECUTION_LEASE_REQUIRED".into());
                }
                let lease = lease.expect("checked above");
                if lease.keys().any(|key| !lease_keys.contains(&key.as_str()))
                    || lease_keys.iter().any(|key| !lease.contains_key(*key))
                    || lease
                        .get("fencingGeneration")
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                        == 0
                    || lease.get("sourceSha").and_then(Value::as_str) != source_sha
                    || lease.get("sourceFingerprint").and_then(Value::as_str)
                        != policy.get("sourceFingerprint").and_then(Value::as_str)
                    || lease.get("allowedWriteSet") != policy.get("allowedWriteSet")
                    || self.payload.get("spec224RunId").and_then(Value::as_str)
                        != lease.get("runId").and_then(Value::as_str)
                    || self.payload.get("spec224AttemptId").and_then(Value::as_str)
                        != lease.get("attemptId").and_then(Value::as_str)
                {
                    return Err("SPEC224_EXECUTION_LEASE_INVALID".into());
                }
                for field in [
                    "leaseId",
                    "attemptId",
                    "runId",
                    "jobId",
                    "tenantId",
                    "actorId",
                    "workspaceId",
                ] {
                    if !lease
                        .get(field)
                        .and_then(Value::as_str)
                        .is_some_and(|value| !value.is_empty())
                    {
                        return Err("SPEC224_EXECUTION_LEASE_INVALID".into());
                    }
                }
                if self
                    .payload
                    .get("goalId")
                    .and_then(Value::as_str)
                    .is_none_or(str::is_empty)
                {
                    return Err("SPEC224_EXECUTION_GOAL_REQUIRED".into());
                }
            } else if policy.get("executionLease").is_some()
                || self.payload.get("spec224RunId").is_some()
            {
                return Err("SPEC224_EXECUTION_LEASE_SCOPE_INVALID".into());
            }
        }
        if self.payload.get("requiresIndependentVerification") == Some(&serde_json::json!(true)) {
            let stage = self.payload.get("stage").and_then(Value::as_str);
            match stage {
                Some("observe") | Some("post_action_observe") => {
                    if self.payload.get("action").is_some()
                        || self.payload.get("targetId").is_some()
                        || self.payload.get("selector").is_some()
                    {
                        return Err("RUNNER_SEMANTIC_REQUEST_ACTION_FORBIDDEN".into());
                    }
                }
                Some("action") => {
                    let lineage = self
                        .payload
                        .get("lineage")
                        .and_then(Value::as_object)
                        .ok_or_else(|| "RUNNER_SEMANTIC_LINEAGE_REQUIRED".to_string())?;
                    for field in [
                        "observationId",
                        "observationRevision",
                        "browserGeneration",
                        "candidateSetId",
                        "candidateSetHash",
                        "decisionId",
                        "selectedCandidateId",
                        "policyDecisionId",
                        "actionId",
                        "actionType",
                        "targetRef",
                        "targetIdentity",
                    ] {
                        if lineage.get(field).is_none() {
                            return Err(format!("RUNNER_SEMANTIC_LINEAGE_{field}_REQUIRED"));
                        }
                    }
                }
                _ => return Err("RUNNER_SEMANTIC_STAGE_REQUIRED".into()),
            }
        }
        if serde_json::to_vec(&self.payload)
            .map_err(|_| "RUNNER_COMMAND_PAYLOAD_INVALID")?
            .len()
            > 64 * 1024
        {
            return Err("RUNNER_COMMAND_PAYLOAD_TOO_LARGE".into());
        }
        Ok(())
    }
}

fn validate_media_image_generation_payload(command: &RunnerJobCommand) -> Result<(), String> {
    let Some(raw) = command.payload.get("mediaImageGeneration") else {
        return Ok(());
    };
    if command.execution_kind != "external_agent_task" || command.adapter_id != "codex.v1" {
        return Err("RUNNER_MEDIA_IMAGE_ADAPTER_UNSUPPORTED".into());
    }
    let object = raw
        .as_object()
        .ok_or_else(|| "RUNNER_MEDIA_IMAGE_PAYLOAD_INVALID".to_string())?;
    const KEYS: &[&str] = &[
        "contractVersion",
        "mediaTaskId",
        "instructionText",
        "aspectRatio",
        "outputFormat",
        "referenceImages",
        "artifactUploadUrl",
        "artifactUploadGrant",
    ];
    if object.keys().any(|key| !KEYS.contains(&key.as_str()))
        || object.len() != KEYS.len()
        || object.get("contractVersion").and_then(Value::as_str) != Some("codex-media-image-v1")
        || object
            .get("mediaTaskId")
            .and_then(Value::as_str)
            .is_none_or(|value| value.trim().is_empty() || value.len() > 128)
        || object
            .get("instructionText")
            .and_then(Value::as_str)
            .is_none_or(|value| value.trim().is_empty() || value.len() > 8_000)
        || object
            .get("aspectRatio")
            .and_then(Value::as_str)
            .is_none_or(|value| {
                !matches!(
                    value,
                    "1:1" | "3:2" | "2:3" | "4:3" | "3:4" | "16:9" | "9:16"
                )
            })
        || object
            .get("outputFormat")
            .and_then(Value::as_str)
            .is_none_or(|value| value != "png")
        || object
            .get("artifactUploadUrl")
            .and_then(Value::as_str)
            .is_none_or(|value| value.len() > 2_048 || !value.starts_with("https://"))
        || object
            .get("artifactUploadGrant")
            .and_then(Value::as_str)
            .is_none_or(|value| value.len() < 32 || value.len() > 4_096)
    {
        return Err("RUNNER_MEDIA_IMAGE_PAYLOAD_INVALID".into());
    }
    let references = object
        .get("referenceImages")
        .and_then(Value::as_array)
        .ok_or_else(|| "RUNNER_MEDIA_IMAGE_REFERENCES_INVALID".to_string())?;
    if references.len() > 8 {
        return Err("RUNNER_MEDIA_IMAGE_REFERENCES_INVALID".into());
    }
    for reference in references {
        let fields = reference
            .as_object()
            .ok_or_else(|| "RUNNER_MEDIA_IMAGE_REFERENCES_INVALID".to_string())?;
        if fields.len() != 2
            || fields
                .keys()
                .any(|key| !["referenceUrl", "readGrant"].contains(&key.as_str()))
            || fields
                .get("referenceUrl")
                .and_then(Value::as_str)
                .is_none_or(|value| value.len() > 2_048 || !value.starts_with("https://"))
            || fields
                .get("readGrant")
                .and_then(Value::as_str)
                .is_none_or(|value| value.len() < 32 || value.len() > 4_096)
        {
            return Err("RUNNER_MEDIA_IMAGE_REFERENCES_INVALID".into());
        }
    }
    Ok(())
}

fn validate_execution_session_binding(
    value: &Value,
    command: &RunnerJobCommand,
) -> Result<(), String> {
    use crate::session_contract::{ExecutionSessionProjection, SessionState};

    let object = value.as_object().ok_or("RUNNER_SESSION_COMMAND_INVALID")?;
    const ALLOWED: &[&str] = &[
        "sessionId",
        "tenantId",
        "workerJobId",
        "workerJobAttempt",
        "leaseFencingVersion",
        "runnerId",
        "generation",
        "authorityEpoch",
        "placementEpoch",
        "jobControlRevision",
        "state",
        "continuityClass",
        "enforcementLevel",
        "driverId",
        "driverVersion",
    ];
    if object.keys().any(|key| !ALLOWED.contains(&key.as_str())) {
        return Err("RUNNER_SESSION_COMMAND_INVALID".into());
    }
    if command.execution_kind != "external_agent_task" {
        return Err("RUNNER_SESSION_COMMAND_KIND_UNSUPPORTED".into());
    }
    let projection: ExecutionSessionProjection =
        serde_json::from_value(value.clone()).map_err(|_| "RUNNER_SESSION_COMMAND_INVALID")?;
    projection.validate().map_err(str::to_string)?;
    if projection.state != SessionState::Starting
        || projection.worker_job_id != command.job_id
        || projection.worker_job_attempt != command.attempt
        || projection.lease_fencing_version != command.fencing_token
        || projection.tenant_id != command.tenant_id
        || projection.runner_id.as_deref() != Some(command.runner_id.as_str())
    {
        return Err("RUNNER_SESSION_COMMAND_BINDING_MISMATCH".into());
    }
    Ok(())
}

fn validate_execution_authority_binding(
    session_value: &Value,
    grant_value: &Value,
    command: &RunnerJobCommand,
) -> Result<(), String> {
    use crate::authority_grant::ExecutionAuthorityGrant;
    use crate::session_contract::ExecutionSessionProjection;

    let session: ExecutionSessionProjection = serde_json::from_value(session_value.clone())
        .map_err(|_| "RUNNER_SESSION_COMMAND_INVALID")?;
    let grant: ExecutionAuthorityGrant = serde_json::from_value(grant_value.clone())
        .map_err(|_| "RUNNER_AUTHORITY_GRANT_INVALID")?;
    let claims = grant.claims;
    if claims.worker_job_id != command.job_id
        || claims.session_id != session.session_id
        || claims.runner_id != command.runner_id
        || claims.session_generation != session.generation
        || claims.session_generation != command.attempt as u64
        || claims.authority_epoch != session.authority_epoch
        || claims.placement_epoch != session.placement_epoch
        || claims.job_control_revision != session.job_control_revision
        || claims.effect_class != "external_agent_task"
        || claims.grant_id.trim().is_empty()
        || claims.key_id.trim().is_empty()
        || claims.required_safety_features.len() > 32
    {
        return Err("RUNNER_AUTHORITY_GRANT_SCOPE_INVALID".into());
    }
    Ok(())
}

fn valid_command_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=160).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(*byte, b'_' | b'.' | b':' | b'-'))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerJobReceipt {
    pub event_id: String,
    pub event_type: RunnerJobReceiptEventType,
    pub command_id: String,
    pub job_id: String,
    pub runner_id: String,
    pub runner_session_id: String,
    pub sequence: u64,
    pub observed_at: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub evidence_refs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
}

impl RunnerJobReceipt {
    pub fn validate(&self) -> Result<(), String> {
        if self.event_id.trim().is_empty()
            || self.command_id.trim().is_empty()
            || self.job_id.trim().is_empty()
            || self.runner_id.trim().is_empty()
            || self.runner_session_id.trim().is_empty()
            || self.status.trim().is_empty()
            || self.sequence == 0
        {
            return Err("RUNNER_RECEIPT_INVALID".into());
        }
        if let Some(payload) = &self.payload {
            if contains_secret_key(payload) {
                return Err("RUNNER_RECEIPT_SECRET_FIELD".into());
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub protocol_version: String,
    pub profile: Profile,
    pub node_kind: NodeKind,
    pub runner_id: String,
    pub node_id: String,
    pub job_id: Option<String>,
    pub attempt_id: Option<String>,
    pub lease_id: Option<String>,
    pub fencing_version: Option<u64>,
    pub correlation_id: String,
    pub sequence: u64,
    pub idempotency_key: String,
    pub payload: Value,
    pub ack_state: Option<AckState>,
}

impl Envelope {
    pub fn new(
        node_kind: NodeKind,
        node_id: &str,
        job_id: Option<&str>,
        attempt_id: Option<&str>,
        lease_id: Option<&str>,
        payload: Value,
    ) -> Self {
        let profile = match node_kind {
            NodeKind::LocalDevice => Profile::LocalDevice,
            NodeKind::ManagedContainer => Profile::SharedContainer,
        };
        Self {
            protocol_version: PROTOCOL_VERSION.to_owned(),
            profile,
            node_kind,
            runner_id: node_id.to_owned(),
            node_id: node_id.to_owned(),
            job_id: job_id.map(str::to_owned),
            attempt_id: attempt_id.map(str::to_owned),
            lease_id: lease_id.map(str::to_owned),
            fencing_version: None,
            correlation_id: format!("runner:{node_id}"),
            sequence: 0,
            idempotency_key: format!("runner:{node_id}:0"),
            payload,
            ack_state: None,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.protocol_version != PROTOCOL_VERSION {
            return Err("unsupported protocol version".into());
        }
        if self.runner_id.trim().is_empty() || self.node_id.trim().is_empty() {
            return Err("runner identity is required".into());
        }
        if matches!(
            (self.profile, self.node_kind),
            (Profile::LocalDevice, NodeKind::ManagedContainer)
                | (Profile::SharedContainer, NodeKind::LocalDevice)
        ) {
            return Err("profile and node kind are incompatible".into());
        }
        if self.profile == Profile::SharedContainer
            && (self.job_id.is_none() || self.attempt_id.is_none() || self.lease_id.is_none())
        {
            return Err("shared container envelope requires job scope".into());
        }
        if self.idempotency_key.len() > 200 || self.correlation_id.len() > 160 {
            return Err("envelope identity is too long".into());
        }
        let encoded =
            serde_json::to_vec(&self.payload).map_err(|_| "payload is not serializable")?;
        if encoded.len() > MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES {
            return Err("payload is too large".into());
        }
        if contains_secret_key(&self.payload) {
            return Err("payload contains a forbidden secret field".into());
        }
        Ok(())
    }
}

fn contains_secret_key(value: &Value) -> bool {
    const FORBIDDEN: &[&str] = &[
        "accessToken",
        "apiKey",
        "authorization",
        "credential",
        "password",
        "prompt",
        "refreshToken",
        "secret",
        "token",
    ];
    match value {
        Value::Object(map) => map
            .iter()
            .any(|(key, child)| FORBIDDEN.contains(&key.as_str()) || contains_secret_key(child)),
        Value::Array(items) => items.iter().any(contains_secret_key),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn moli_acceptance_command() -> RunnerJobCommand {
        RunnerJobCommand {
            command_id: "moli-acceptance-1".into(),
            command_type: "execute".into(),
            contract_version: RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "synthetic-job".into(),
            attempt: 1,
            lease_id: "synthetic-lease".into(),
            fencing_token: 1,
            tenant_id: "synthetic-tenant".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: None,
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "snapshot-1".into(),
            capability_snapshot_revision: "1".into(),
            control_plane_origin: "https://example.test".into(),
            execution_kind: "computer_use.moli.acceptance".into(),
            adapter_id: "moli.acceptance.v1".into(),
            adapter_version_constraint: Some("1.1.15".into()),
            browser_engine_constraint: None,
            idempotency_key: "moli-acceptance-1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "runner-auth:sha256:test".into(),
            input_ref: "synthetic-input".into(),
            payload: serde_json::json!({"nonProductionTestAuthority":"spec208-rootless-acceptance-v1","runtimeDigest":"sha256:0000000000000000000000000000000000000000000000000000000000000000"}),
        }
    }

    #[test]
    fn moli_execution_requires_explicit_nonproduction_feature_and_authority() {
        let mut command = moli_acceptance_command();
        #[cfg(feature = "spec208-moli-acceptance")]
        assert!(command.validate().is_ok());
        #[cfg(not(feature = "spec208-moli-acceptance"))]
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_COMMAND_ADAPTER_UNSUPPORTED"
        );
        command.payload["nonProductionTestAuthority"] = serde_json::json!("missing");
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_COMMAND_ADAPTER_UNSUPPORTED"
        );
    }

    #[test]
    fn rejects_profile_mismatch_and_secret_payload() {
        let mut envelope = Envelope::new(
            NodeKind::ManagedContainer,
            "node",
            Some("j"),
            Some("a"),
            Some("l"),
            serde_json::json!({"token": "secret"}),
        );
        assert!(envelope.validate().is_err());
        envelope.payload = serde_json::json!({"event": "ready"});
        envelope.profile = Profile::LocalDevice;
        assert!(envelope.validate().is_err());
    }

    #[test]
    fn accepts_complete_dirty_path_snapshot_within_bounded_envelope_budget() {
        let dirty_paths = (0..400)
            .map(|index| format!("apps/module/{index:04}-{}.ts", "x".repeat(300)))
            .collect::<Vec<_>>();
        let payload = serde_json::json!({
            "type": "runner.capabilities.update",
            "snapshot": { "workspaces": [{ "dirtyPaths": dirty_paths }] }
        });
        let encoded_len = serde_json::to_vec(&payload).unwrap().len();
        assert!(encoded_len > 64 * 1024);
        assert!(encoded_len < MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES);
        let envelope = Envelope::new(NodeKind::LocalDevice, "runner", None, None, None, payload);
        assert!(envelope.validate().is_ok());
    }

    #[test]
    fn accepts_complete_large_dirty_path_snapshot_within_aligned_budget() {
        let dirty_paths = (0..2_000)
            .map(|index| format!("apps/module/{index:04}-{}.txt", "x".repeat(100)))
            .collect::<Vec<_>>();
        let payload = serde_json::json!({
            "type": "runner.capabilities.update",
            "snapshot": { "workspaces": [{ "dirtyPaths": dirty_paths }] }
        });
        let encoded_len = serde_json::to_vec(&payload).unwrap().len();
        assert!(encoded_len > 224 * 1024);
        assert!(encoded_len < MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES);
        let envelope = Envelope::new(NodeKind::LocalDevice, "runner", None, None, None, payload);
        assert!(envelope.validate().is_ok());
    }

    #[test]
    fn serializes_wire_envelope_with_backend_camel_case_keys() {
        let envelope = Envelope::new(
            NodeKind::LocalDevice,
            "runner",
            None,
            None,
            None,
            serde_json::json!({"event": "ready"}),
        );
        let value = serde_json::to_value(envelope).unwrap();
        assert_eq!(
            value.get("protocolVersion").and_then(Value::as_str),
            Some(PROTOCOL_VERSION)
        );
        assert!(value.get("protocol_version").is_none());
        assert_eq!(
            value.get("nodeKind").and_then(Value::as_str),
            Some("local_device")
        );
        assert_eq!(
            value.get("idempotencyKey").and_then(Value::as_str),
            Some("runner:runner:0")
        );
    }

    #[test]
    fn accepts_allowlisted_external_agent_command_without_accepting_mismatched_adapter() {
        let mut command = RunnerJobCommand {
            command_id: "command-1".into(),
            command_type: "execute".into(),
            contract_version: RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: Some("workspace-1".into()),
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: Some("0.1.0".into()),
            browser_engine_constraint: None,
            idempotency_key: "agent:task-1:plan:plan-1:1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "input-1".into(),
            payload: serde_json::json!({"taskId": "task-1"}),
        };
        assert!(command.validate().is_ok());
        command.payload["executionSession"] = serde_json::json!({
            "sessionId": "s278-session-1",
            "tenantId": "tenant-1",
            "workerJobId": "job-1",
            "workerJobAttempt": 1,
            "leaseFencingVersion": 1,
            "runnerId": "runner-1",
            "generation": 1,
            "authorityEpoch": 1,
            "placementEpoch": 1,
            "jobControlRevision": 1,
            "state": "starting",
            "continuityClass": "process_persistent",
            "enforcementLevel": "PROCESS_PAUSE",
            "driverId": "local.pty.v1"
        });
        assert!(command.validate().is_ok());
        command.payload["executionSession"]["leaseFencingVersion"] = serde_json::json!(2);
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_SESSION_COMMAND_BINDING_MISMATCH"
        );
        command.payload["executionSession"]["leaseFencingVersion"] = serde_json::json!(1);
        command.adapter_id = "browser.v1".into();
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_COMMAND_ADAPTER_UNSUPPORTED"
        );
    }

    #[test]
    fn validates_spec224_fingerprint_and_write_set_on_runner_command() {
        let mut command = RunnerJobCommand {
            command_id: "command-1".into(),
            command_type: "execute".into(),
            contract_version: RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: Some("workspace-1".into()),
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: Some("0.1.0".into()),
            browser_engine_constraint: None,
            idempotency_key: "agent:task-1:plan:plan-1:1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "spec224-input:one".into(),
            payload: serde_json::json!({"taskId":"task-1", "spec224Execution":{"sourceFingerprint":"a".repeat(64),"mode":"work_package","allowedWriteSet":["apps/web/server/auth.ts"]}}),
        };
        assert!(command.validate().is_ok());
        command.payload["spec224Execution"]["workspaceAccessMode"] =
            serde_json::json!("exclude_risky");
        command.payload["spec224Execution"]["allowedWriteSet"] = serde_json::json!(["**"]);
        assert!(command.validate().is_ok());
        command.payload["spec224Execution"]["allowedWriteSet"] =
            serde_json::json!(["src/feature.js"]);
        assert_eq!(
            command.validate().unwrap_err(),
            "SPEC224_EXECUTION_POLICY_INVALID"
        );
        command.payload["spec224Execution"]
            .as_object_mut()
            .unwrap()
            .remove("workspaceAccessMode");
        command.payload["spec224Execution"]["allowedWriteSet"] = serde_json::json!(["../escape"]);
        assert_eq!(
            command.validate().unwrap_err(),
            "SPEC224_EXECUTION_POLICY_INVALID"
        );
    }

    #[test]
    fn platform_goal_requires_a_fully_bound_execution_lease() {
        let mut command = RunnerJobCommand {
            command_id: "command-platform-goal".into(),
            command_type: "execute".into(),
            contract_version: RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: Some(7),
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
            idempotency_key: "goal:job-1:attempt-1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "input-1".into(),
            payload: serde_json::json!({
                "goalId": "goal-1",
                "spec224RunId": "run-1",
                "spec224Execution": {
                    "mode": "prompt", "platformScope": true,
                    "sourceSnapshotRevision": "snapshot-1", "sourceSha": "a".repeat(40),
                    "sourceFingerprint": "b".repeat(64), "allowedWriteSet": ["src/feature.js"],
                }
            }),
        };
        assert_eq!(
            command.validate().unwrap_err(),
            "SPEC224_EXECUTION_LEASE_REQUIRED"
        );
        command.payload["spec224AttemptId"] = serde_json::json!("attempt-1");
        command.payload["spec224Execution"]["executionLease"] = serde_json::json!({
            "leaseId": "execution-lease-1", "fencingGeneration": 1,
            "attemptId": "attempt-1", "runId": "run-1", "jobId": "job-1",
            "tenantId": "tenant-1", "actorId": "7", "workspaceId": "workspace-1",
            "sourceSha": "a".repeat(40), "sourceFingerprint": "b".repeat(64),
            "allowedWriteSet": ["src/feature.js"],
        });
        assert!(command.validate().is_ok());
        command.payload["spec224Execution"]["executionLease"]["attemptId"] =
            serde_json::json!("attempt-old");
        assert_eq!(
            command.validate().unwrap_err(),
            "SPEC224_EXECUTION_LEASE_INVALID"
        );
    }

    #[test]
    fn cancel_command_requires_the_original_execute_command_id() {
        let mut command = RunnerJobCommand {
            command_id: "cancel-1".into(),
            command_type: "cancel".into(),
            contract_version: RUNNER_JOB_COMMAND_CONTRACT_VERSION.into(),
            job_id: "job-1".into(),
            attempt: 1,
            lease_id: "lease-1".into(),
            fencing_token: 1,
            tenant_id: "tenant-1".into(),
            user_id: Some(1),
            project_ref: None,
            workspace_ref: Some("workspace-1".into()),
            runner_id: "runner-1".into(),
            runner_session_id: "session-1".into(),
            capability_snapshot_id: "capability-1".into(),
            capability_snapshot_revision: "revision-1".into(),
            control_plane_origin: "http://localhost:3000".into(),
            execution_kind: "external_agent_task".into(),
            adapter_id: "codex.v1".into(),
            adapter_version_constraint: Some("0.1.0".into()),
            browser_engine_constraint: None,
            idempotency_key: "cancel:job-1:1".into(),
            deadline: "2099-01-01T00:00:00.000Z".into(),
            authorization_grant_ref: "grant-1".into(),
            input_ref: "input-1".into(),
            payload: serde_json::json!({"targetCommandId": "execute-1"}),
        };
        assert!(command.validate().is_ok());
        command.payload = serde_json::json!({});
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_CANCEL_TARGET_REQUIRED"
        );
        command.payload = serde_json::json!({"targetCommandId": "cancel-1"});
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_CANCEL_TARGET_REQUIRED"
        );
        command.payload = serde_json::json!({"targetCommandId": "bad target"});
        assert_eq!(
            command.validate().unwrap_err(),
            "RUNNER_CANCEL_TARGET_REQUIRED"
        );
    }
}
