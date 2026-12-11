import { isAbsolute, relative, resolve } from "node:path";

import {
  JobControlPlaneError,
  type LeaseContext,
} from "./jobControlPlaneTypes";

export const RUNNER_CONTRACT_VERSION = "sah-runner-v1";
export const CONNECT_SCHEMA_REVISION = "sah-runner-connect-v2";
export const MIN_COMPATIBLE_RUNNER_VERSION = "0.1.0";
const SUPPORTED_MEDIA_IMAGE_CONTRACTS = ["codex-media-image-v1"] as const;

export const SUPPORTED_RUNNER_CONTRACT_VERSIONS = [
  RUNNER_CONTRACT_VERSION,
] as const;
export const SUPPORTED_CONNECT_SCHEMA_REVISIONS = [
  CONNECT_SCHEMA_REVISION,
] as const;

export type RunnerCompatibilityMetadata = {
  controlPlaneContractVersion: typeof RUNNER_CONTRACT_VERSION;
  connectSchemaRevision: typeof CONNECT_SCHEMA_REVISION;
  minRunnerVersion: typeof MIN_COMPATIBLE_RUNNER_VERSION;
};

export type RunnerCompatibilityFailureCode =
  | "CONTROL_PLANE_TOO_OLD"
  | "RUNNER_UPGRADE_REQUIRED"
  | "UNSUPPORTED_RUNNER_CONTRACT";

export type RunnerCompatibilityResult =
  | { compatible: true }
  | {
      compatible: false;
      code: RunnerCompatibilityFailureCode;
      reason: string;
    };

export class RunnerCompatibilityError extends Error {
  readonly code: RunnerCompatibilityFailureCode;

  constructor(code: RunnerCompatibilityFailureCode, message: string) {
    super(message);
    this.name = "RunnerCompatibilityError";
    this.code = code;
  }
}

export function getRunnerCompatibilityMetadata(): RunnerCompatibilityMetadata {
  return {
    controlPlaneContractVersion: RUNNER_CONTRACT_VERSION,
    connectSchemaRevision: CONNECT_SCHEMA_REVISION,
    minRunnerVersion: MIN_COMPATIBLE_RUNNER_VERSION,
  };
}

function compareVersions(left: string, right: string): number | null {
  const parse = (value: string) => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
    return match ? match.slice(1).map(Number) : null;
  };
  const leftParts = parse(left);
  const rightParts = parse(right);
  if (!leftParts || !rightParts) return null;
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] > rightParts[index] ? 1 : -1;
    }
  }
  return 0;
}

function advertisedStringList(value: unknown): string[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function negotiateRunnerCompatibility(input: {
  runnerVersion?: unknown;
  supportedRunnerContractVersions?: unknown;
  supportedConnectSchemaRevisions?: unknown;
}): RunnerCompatibilityResult {
  const contracts = advertisedStringList(input.supportedRunnerContractVersions);
  if (contracts && !contracts.includes(RUNNER_CONTRACT_VERSION)) {
    return {
      compatible: false,
      code: "UNSUPPORTED_RUNNER_CONTRACT",
      reason: "Runner does not support the active control-plane contract",
    };
  }

  const schemas = advertisedStringList(input.supportedConnectSchemaRevisions);
  if (schemas && !schemas.includes(CONNECT_SCHEMA_REVISION)) {
    return {
      compatible: false,
      code: "UNSUPPORTED_RUNNER_CONTRACT",
      reason: "Runner does not support the active connect schema revision",
    };
  }

  if (typeof input.runnerVersion === "string") {
    const comparison = compareVersions(
      input.runnerVersion,
      MIN_COMPATIBLE_RUNNER_VERSION,
    );
    if (comparison !== null && comparison < 0) {
      return {
        compatible: false,
        code: "RUNNER_UPGRADE_REQUIRED",
        reason: `Runner ${input.runnerVersion} is below ${MIN_COMPATIBLE_RUNNER_VERSION}`,
      };
    }
  }

  return { compatible: true };
}

export type RunnerProfile = "local_device" | "shared_container";
export type RunnerNodeKind = "local_device" | "managed_container";
export type RunnerAckState =
  | "accepted"
  | "applied"
  | "rejected"
  | "unknown"
  | "duplicate"
  | "out_of_order";

export type RunnerProtocolEnvelope = {
  protocolVersion: typeof RUNNER_CONTRACT_VERSION;
  profile: RunnerProfile;
  nodeKind: RunnerNodeKind;
  runnerId: string;
  nodeId: string;
  jobId: string | null;
  attemptId: string | null;
  leaseId: string | null;
  fencingVersion: number | null;
  correlationId: string;
  sequence: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  ackState?: RunnerAckState;
};

export type RunnerTrustState =
  "pending" | "trusted" | "revoked" | "quarantined";
export type RunnerRuntime = "desktop" | "container" | "worker";

export type RunnerToolKind =
  | "agent_cli"
  | "agent_harness"
  | "agent_runtime"
  | "media"
  | "browser"
  | "desktop"
  | "local_ai"
  | "mcp"
  | "generic_cli";
export type RunnerInventoryTrustState =
  | "discovered"
  | "probed"
  | "verified"
  | "ready"
  | "busy"
  | "degraded"
  | "auth_required"
  | "unsupported"
  | "disabled";
export type RunnerInstallState = "unknown" | "not_installed" | "installed";
export type RunnerConfigurationState =
  "unknown" | "not_configured" | "configured";
export type RunnerAuthState =
  | "unknown"
  | "not_required"
  | "auth_required"
  | "authenticated"
  | "auth_failed";
export type RunnerHealthState = "unknown" | "unhealthy" | "healthy";
export type RunnerAvailabilityState =
  "unknown" | "unavailable" | "available" | "busy" | "stale" | "disabled";
export type RunnerProbeState = "not_run" | "passed" | "failed" | "unsupported";
export type RunnerPolicyDecision = "pending" | "allowed" | "denied";

export type RunnerToolInventoryEntry = {
  toolId: string;
  kind: RunnerToolKind;
  displayName: string;
  version: string | null;
  adapterId: string | null;
  adapterVersion: string | null;
  discoverySource: string;
  installState: RunnerInstallState;
  configurationState: RunnerConfigurationState;
  authState: RunnerAuthState;
  healthState: RunnerHealthState;
  availabilityState: RunnerAvailabilityState;
  trustState: RunnerInventoryTrustState;
  fingerprint: string;
  versionProbeState: RunnerProbeState;
  taskProbeState: RunnerProbeState;
  taskProbeObservedAtMs?: number;
  taskProbeExpiresAtMs?: number;
  taskProbeEvidenceRef?: string;
  /** Immutable, redacted proof that this adapter passed its auth/readiness gate. */
  authorizationEvidenceRef?: string;
  /** Read-only discovered catalog. Its presence does not certify entitlement. */
  modelCatalog?: RunnerModelCatalog;
  observedAt: string;
  expiresAt: string;
  reasonCodes: string[];
};

/** Native Harness adapters implemented by the authenticated Runner protocol. */
export const NATIVE_HARNESS_ADAPTER_IDS = [
  "codex.v1",
  "claude.v1",
  "microsoft-copilot.v1",
] as const;

export type RunnerModelCatalog = {
  state: "discovered" | "error" | "not_ready";
  adapterId: string;
  adapterVersion: string;
  cliVersion: string | null;
  observedAt: string;
  expiresAt: string;
  errorCode?: string;
  accountProviderFingerprint?: string | null;
  accountScopeState?: string;
  source?: string;
  revision?: string;
  verificationState?: string;
  models?: Array<{
    id: string;
    displayName: string;
    capabilities: string[];
    reasoningEfforts: string[];
    defaultReasoningEffort?: string | null;
    isDefault: boolean;
  }>;
};

export type RunnerCapabilityInventoryEntry = {
  capabilityId: string;
  contractVersion: string;
  implementationId: string;
  controlProfile: string;
  resourceProfile: string;
  maxConcurrency: number;
  availabilityState: RunnerAvailabilityState;
  policyDecision: RunnerPolicyDecision;
  confidence: number;
  observedAt: string;
  expiresAt: string;
  reasonCodes: string[];
};

export type RunnerComputerUseManifest = {
  runnerId: string;
  runnerSessionId?: string;
  capabilitySnapshotId?: string;
  runtimeVersion: string;
  adapterVersion: string | null;
  browserEngine: string | null;
  browserVersion: string | null;
  authorizationEvidenceRef?: string;
  probeEvidenceRef?: string;
  supports: {
    structuredObservation: boolean;
    semanticClick: boolean;
    semanticType: boolean;
    screenshot: boolean;
    visualFallback: boolean;
    cancellation: boolean;
    evidence: boolean;
  };
  authState: RunnerAuthState | "unavailable";
  probeState: "ready" | "pairing_required" | "degraded" | "unavailable" | "probe_required";
  observedAt: string;
  expiresAt: string;
};

export type RunnerComputerUseCapability = {
  availabilityState: RunnerAvailabilityState;
  authState: RunnerAuthState | "unavailable";
  probeState: RunnerComputerUseManifest["probeState"];
  reasonCodes: string[];
  manifest?: RunnerComputerUseManifest;
};

export type RunnerComputerUseSnapshot = {
  browser: RunnerComputerUseCapability;
  desktop: RunnerComputerUseCapability;
};

export type RunnerIdentity = {
  runnerId: string;
  tenantId: string;
  deviceId: string;
  runtime: RunnerRuntime;
  trustState: RunnerTrustState;
  registeredAt: string;
};

export const RUNNER_WORKSPACE_CONVERGENCE_STATES = [
  "USER_WORKSPACE_CONVERGED",
  "RECOVERY_PENDING",
  "RETIRED",
  "CONVERGENCE_PENDING",
  "DIVERGED",
  "DIRTY",
  "UNKNOWN",
] as const;

export type RunnerWorkspaceFact = {
  workspaceId: string;
  projectId: string | null;
  repositoryId: string | null;
  rootId?: string | null;
  kind?: "workspace" | "project";
  displayName: string | null;
  gitHead: string | null;
  gitBranch: string | null;
  dirty: boolean | null;
  /** Complete bounded repository-relative dirty path set; null means unknown. */
  dirtyPaths?: string[] | null;
  contentFingerprint: string | null;
  taskId?: string | null;
  convergenceState?: typeof RUNNER_WORKSPACE_CONVERGENCE_STATES[number] | "NOT_REPORTED";
  convergenceCanonicalSha?: string | null;
};

export type RunnerRunWorkspaceFact = {
  workspaceId: string;
  runId: string;
  attemptId: number;
  sourceWorkspaceId: string;
  projectId: string | null;
  lifecycle: "ACTIVE" | "RECOVERY_REQUIRED" | "COMPLETED" | "CANCELLED" | "FAILED";
};

export function isRunnerWorkspaceConvergenceState(value: unknown): value is NonNullable<RunnerWorkspaceFact["convergenceState"]> {
  return value === "NOT_REPORTED" || (typeof value === "string" && (RUNNER_WORKSPACE_CONVERGENCE_STATES as readonly string[]).includes(value));
}

export type RunnerCapabilitySnapshot = {
  runnerId: string;
  /** Tenant binding emitted by an authenticated local Runner session. */
  tenantId?: string | null;
  /** Session fence for local-device capabilities; absent only for legacy/container snapshots. */
  runnerSessionId?: string | null;
  /** Immutable capability identity used by localRunner command fencing. */
  capabilitySnapshotId?: string | null;
  /** Additive version identity; legacy snapshots normalize this to null. */
  runnerVersion?: string | null;
  /** Media image execution contracts explicitly supported by this Runner. */
  supportedMediaImageContracts?: (typeof SUPPORTED_MEDIA_IMAGE_CONTRACTS)[number][];
  /** Normalized origin of the control plane that produced this snapshot. */
  controlPlaneOrigin?: string | null;
  revision: string;
  observedAt: string;
  expiresAt: string;
  capabilities: string[];
  workspaceIds: string[];
  /** Sanitized, Runner-authenticated workspace facts; workspace IDs remain the execution identity. */
  workspaces?: RunnerWorkspaceFact[];
  /** Locally observed run contexts; never includes filesystem paths. */
  runWorkspaces?: RunnerRunWorkspaceFact[];
  resourceClass: "small" | "medium" | "large";
  /** Redacted platform identity safe for Task Control and scheduling projection. */
  platform?: {
    os: string;
    architecture: string;
    target: string;
    machineName?: string | null;
  };
  /** Additive fields; omitted by legacy snapshots and normalized to empty lists. */
  toolInventory?: RunnerToolInventoryEntry[];
  capabilityInventory?: RunnerCapabilityInventoryEntry[];
  computerUse?: RunnerComputerUseSnapshot;
};

export type WorkOffer = {
  offerId: string;
  jobId: string;
  tenantId: string;
  runnerId: string;
  capabilitySnapshotRevision: string;
  expiresAt: string;
  requiredCapabilities: string[];
};

export type RunnerControlCommand = {
  commandId: string;
  jobId: string;
  attemptId: string;
  fencingVersion: number;
  kind: "cancel" | "pause" | "resume" | "steer" | "reconcile";
  sequence: number;
  payload?: Record<string, unknown>;
};

export type RunnerControlEvent = {
  eventId: string;
  commandId: string;
  jobId: string;
  sequence: number;
  observed: "accepted" | "applied" | "rejected" | "unknown";
  reason?: string;
};

/** Generic command/receipt contract carried by the existing Runner channel. */
export const RUNNER_JOB_COMMAND_CONTRACT_VERSION = "runner-job-v1" as const;

export type RunnerJobCommandType = "execute" | "cancel";
export type RunnerJobExecutionKind = "computer_use.browser" | (string & {});

export type RunnerJobCommand = {
  commandId: string;
  commandType: RunnerJobCommandType;
  contractVersion: typeof RUNNER_JOB_COMMAND_CONTRACT_VERSION;
  jobId: string;
  attempt: number;
  leaseId: string;
  fencingToken: number;
  tenantId: string;
  userId?: number;
  projectRef?: string;
  workspaceRef?: string;
  runnerId: string;
  runnerSessionId: string;
  capabilitySnapshotId: string;
  capabilitySnapshotRevision: string;
  /** Fences Feature 195 dispatch to the same control plane as the Runner. */
  controlPlaneOrigin: string;
  executionKind: RunnerJobExecutionKind;
  adapterId: string;
  adapterVersionConstraint?: string;
  browserEngineConstraint?: string;
  idempotencyKey: string;
  deadline: string;
  authorizationGrantRef: string;
  inputRef: string;
  payload: Record<string, unknown>;
};

export type RunnerJobReceiptEventType =
  | "COMMAND_RECEIVED"
  | "COMMAND_ACCEPTED"
  | "INPUT_MATERIALIZED"
  | "EXECUTION_STARTED"
  | "PROGRESS"
  | "EVIDENCE_CREATED"
  | "EXECUTION_COMPLETED"
  | "COMMAND_REJECTED"
  | "EXECUTION_FAILED"
  | "CANCEL_ACKNOWLEDGED"
  | "UNKNOWN_OUTCOME";

export type RunnerJobReceiptStatus =
  | "received"
  | "accepted"
  | "materialized"
  | "running"
  | "progress"
  | "evidence"
  | "completed"
  | "rejected"
  | "failed"
  | "cancelled"
  | "unknown";

export type RunnerJobReceipt = {
  eventId: string;
  eventType: RunnerJobReceiptEventType;
  commandId: string;
  jobId: string;
  runnerId: string;
  runnerSessionId: string;
  sequence: number;
  observedAt: string;
  status: RunnerJobReceiptStatus;
  resultRef?: string;
  evidenceRefs?: string[];
  errorCode?: string;
  errorSummary?: string;
  correlation?: Record<string, string>;
  payload?: Record<string, unknown>;
};

function invalid(message: string): never {
  throw new JobControlPlaneError("RUNNER_CONTRACT_INVALID", message);
}

/** Returns the origin only; paths, credentials, queries and fragments are not
 * valid control-plane identities. */
export function normalizeControlPlaneOrigin(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    invalid("control plane origin is invalid");
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    invalid("control plane origin is invalid");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    || parsed.username
    || parsed.password
    || parsed.pathname !== "/"
    || parsed.search
    || parsed.hash
  ) {
    invalid("control plane origin is invalid");
  }
  return parsed.origin;
}

function requiredText(
  value: unknown,
  field: string,
  maxLength: number
): string {
  if (typeof value !== "string") invalid(`${field} is invalid`);
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maxLength)
    invalid(`${field} is invalid`);
  return normalized;
}

function stringList(
  value: unknown,
  field: string,
  maxItems = 128,
  maxItemLength = 160
): string[] {
  if (!Array.isArray(value) || value.length > maxItems)
    invalid(`${field} is invalid`);
  const values = (value as unknown[]).map(item =>
    requiredText(item, `${field}[]`, maxItemLength)
  );
  if (new Set(values).size !== values.length) invalid(`${field} is invalid`);
  return values;
}

function workspaceFacts(value: unknown, workspaceIds: string[]): RunnerWorkspaceFact[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64) invalid("snapshot.workspaces is invalid");
  const ids = new Set(workspaceIds);
  const seen = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) invalid("snapshot.workspaces is invalid");
    const record = candidate as Record<string, unknown>;
    if (Object.keys(record).some(key => !["workspaceId", "projectId", "repositoryId", "rootId", "kind", "displayName", "gitHead", "gitBranch", "dirty", "dirtyPaths", "contentFingerprint", "taskId", "convergenceState", "convergenceCanonicalSha"].includes(key))) invalid("snapshot.workspaces is invalid");
    const workspaceId = requiredText(record.workspaceId, `snapshot.workspaces[${index}].workspaceId`, 160);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(workspaceId) || !ids.has(workspaceId) || seen.has(workspaceId)) invalid("snapshot.workspaces is invalid");
    seen.add(workspaceId);
    const projectId = record.projectId === undefined || record.projectId === null ? null : requiredText(record.projectId, `snapshot.workspaces[${index}].projectId`, 200);
    const repositoryId = record.repositoryId === undefined || record.repositoryId === null ? null : requiredText(record.repositoryId, `snapshot.workspaces[${index}].repositoryId`, 200);
    const rootId = record.rootId === undefined || record.rootId === null ? null : requiredText(record.rootId, `snapshot.workspaces[${index}].rootId`, 160);
    const kind = record.kind === undefined ? undefined : requiredText(record.kind, `snapshot.workspaces[${index}].kind`, 32);
    if (kind !== undefined && kind !== "workspace" && kind !== "project") invalid("snapshot.workspaces is invalid");
    if ([projectId, repositoryId].some(value => value !== null && (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(value) || value.includes("://") || value.includes("@") || value.includes("//") || value.includes("..")))) invalid("snapshot.workspaces is invalid");
    if (rootId !== null && (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(rootId) || rootId.includes(".."))) invalid("snapshot.workspaces is invalid");
    const displayName = record.displayName === undefined || record.displayName === null ? null : requiredText(record.displayName, `snapshot.workspaces[${index}].displayName`, 160);
    const gitHead = record.gitHead === undefined || record.gitHead === null ? null : requiredText(record.gitHead, `snapshot.workspaces[${index}].gitHead`, 64);
    if (gitHead !== null && !/^[a-f0-9]{40,64}$/.test(gitHead)) invalid("snapshot.workspaces is invalid");
    const gitBranch = record.gitBranch === undefined || record.gitBranch === null ? null : requiredText(record.gitBranch, `snapshot.workspaces[${index}].gitBranch`, 160);
    if (gitBranch !== null && (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/.test(gitBranch) || gitBranch.includes("..") || gitBranch.includes("//"))) invalid("snapshot.workspaces is invalid");
    if (record.dirty !== undefined && record.dirty !== null && typeof record.dirty !== "boolean") invalid("snapshot.workspaces is invalid");
    const dirtyPaths = record.dirtyPaths === undefined || record.dirtyPaths === null
      ? null
      : stringList(record.dirtyPaths, `snapshot.workspaces[${index}].dirtyPaths`, 4_096, 512);
    if (dirtyPaths && dirtyPaths.some(path => path.startsWith("/") || path.includes("\\") || path.split("/").some(part => !part || part === "." || part === "..") || path.includes("\0"))) invalid("snapshot.workspaces is invalid");
    if (dirtyPaths && new Set(dirtyPaths).size !== dirtyPaths.length) invalid("snapshot.workspaces is invalid");
    if (record.dirty === false && dirtyPaths?.length) invalid("snapshot.workspaces is invalid");
    const contentFingerprint = record.contentFingerprint === undefined || record.contentFingerprint === null ? null : requiredText(record.contentFingerprint, `snapshot.workspaces[${index}].contentFingerprint`, 64);
    if (contentFingerprint !== null && !/^[a-f0-9]{64}$/.test(contentFingerprint)) invalid("snapshot.workspaces is invalid");
    const taskId = record.taskId === undefined || record.taskId === null ? null : requiredText(record.taskId, `snapshot.workspaces[${index}].taskId`, 160);
    if (taskId !== null && !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(taskId)) invalid("snapshot.workspaces is invalid");
    const convergenceState = record.convergenceState === undefined || record.convergenceState === null
      ? "NOT_REPORTED" as const
      : requiredText(record.convergenceState, `snapshot.workspaces[${index}].convergenceState`, 64);
    if (!isRunnerWorkspaceConvergenceState(convergenceState)) invalid("snapshot.workspaces is invalid");
    const convergenceCanonicalSha = record.convergenceCanonicalSha === undefined || record.convergenceCanonicalSha === null
      ? null
      : requiredText(record.convergenceCanonicalSha, `snapshot.workspaces[${index}].convergenceCanonicalSha`, 64);
    if (convergenceCanonicalSha !== null && !/^[a-f0-9]{40,64}$/.test(convergenceCanonicalSha)) invalid("snapshot.workspaces is invalid");
    if (convergenceState === "USER_WORKSPACE_CONVERGED" && !convergenceCanonicalSha) invalid("snapshot.workspaces is invalid");
    return { workspaceId, projectId, repositoryId, ...(rootId ? { rootId } : {}), ...(kind ? { kind } : {}), displayName, gitHead, gitBranch, dirty: record.dirty ?? null, dirtyPaths, contentFingerprint, taskId, convergenceState: convergenceState as RunnerWorkspaceFact["convergenceState"], convergenceCanonicalSha };
  });
}

function runWorkspaceFacts(value: unknown): RunnerRunWorkspaceFact[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64) invalid("snapshot.runWorkspaces is invalid");
  const seen = new Set<string>();
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) invalid("snapshot.runWorkspaces is invalid");
    const record = candidate as Record<string, unknown>;
    if (Object.keys(record).some(key => !["workspaceId", "runId", "attemptId", "sourceWorkspaceId", "projectId", "lifecycle"].includes(key))) invalid("snapshot.runWorkspaces is invalid");
    const workspaceId = requiredText(record.workspaceId, `snapshot.runWorkspaces[${index}].workspaceId`, 160);
    const runId = requiredText(record.runId, `snapshot.runWorkspaces[${index}].runId`, 160);
    const sourceWorkspaceId = requiredText(record.sourceWorkspaceId, `snapshot.runWorkspaces[${index}].sourceWorkspaceId`, 160);
    if (![workspaceId, runId, sourceWorkspaceId].every(value => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value) && !value.includes("..")) || seen.has(workspaceId)) invalid("snapshot.runWorkspaces is invalid");
    seen.add(workspaceId);
    const attemptId = record.attemptId;
    if (!Number.isSafeInteger(attemptId) || (attemptId as number) < 1) invalid("snapshot.runWorkspaces is invalid");
    const projectId = record.projectId === undefined || record.projectId === null ? null : requiredText(record.projectId, `snapshot.runWorkspaces[${index}].projectId`, 200);
    if (projectId !== null && (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(projectId) || projectId.includes("..") || projectId.includes("//") || projectId.includes("://") || projectId.includes("@"))) invalid("snapshot.runWorkspaces is invalid");
    const lifecycle = requiredText(record.lifecycle, `snapshot.runWorkspaces[${index}].lifecycle`, 40);
    if (!["ACTIVE", "RECOVERY_REQUIRED", "COMPLETED", "CANCELLED", "FAILED"].includes(lifecycle)) invalid("snapshot.runWorkspaces is invalid");
    return { workspaceId, runId, attemptId: attemptId as number, sourceWorkspaceId, projectId, lifecycle: lifecycle as RunnerRunWorkspaceFact["lifecycle"] };
  });
}

const RUNNER_ENVELOPE_SECRET_KEYS = new Set([
  "accessToken",
  "apiKey",
  "authorization",
  "credential",
  "credentials",
  "executablePath",
  "mcpUrl",
  "password",
  "privateKey",
  "prompt",
  "rawConfiguration",
  "refreshToken",
  "secret",
  "token",
]);
const MAX_RUNNER_PAYLOAD_DEPTH = 8;
const MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES = 512 * 1024;

function assertSafeRunnerPayload(
  value: unknown,
  path = "payload",
  depth = 0
): void {
  if (depth > MAX_RUNNER_PAYLOAD_DEPTH)
    invalid(`${path} is too deeply nested`);
  if (typeof value === "string") {
    if (value.length > 8_000) invalid(`${path} is too large`);
    return;
  }
  if (Array.isArray(value)) {
    const maxItems = path.endsWith(".dirtyPaths") ? 4_096 : 64;
    if (value.length > maxItems) invalid(`${path} has too many items`);
    value.forEach((item, index) =>
      assertSafeRunnerPayload(item, `${path}[${index}]`, depth + 1)
    );
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (RUNNER_ENVELOPE_SECRET_KEYS.has(key))
      invalid(`${path}.${key} is not allowed`);
    assertSafeRunnerPayload(child, `${path}.${key}`, depth + 1);
  }
}

export function validateRunnerProtocolEnvelope(
  envelope: RunnerProtocolEnvelope
): RunnerProtocolEnvelope {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope))
    invalid("runner protocol envelope is invalid");
  const raw = envelope as unknown as Record<string, unknown>;
  const profile = enumText(raw.profile, "envelope.profile", [
    "local_device",
    "shared_container",
  ] as const);
  const nodeKind = enumText(raw.nodeKind, "envelope.nodeKind", [
    "local_device",
    "managed_container",
  ] as const);
  if (
    (profile === "local_device" && nodeKind !== "local_device") ||
    (profile === "shared_container" && nodeKind !== "managed_container")
  )
    invalid("envelope profile and node kind are incompatible");
  const jobId = nullableText(raw.jobId, "envelope.jobId", 128);
  const attemptId = nullableText(raw.attemptId, "envelope.attemptId", 128);
  const leaseId = nullableText(raw.leaseId, "envelope.leaseId", 128);
  if (profile === "shared_container" && (!jobId || !attemptId || !leaseId))
    invalid("shared container envelope requires job, attempt and lease");
  const fencingVersion =
    raw.fencingVersion === null || raw.fencingVersion === undefined
      ? null
      : raw.fencingVersion;
  if (
    fencingVersion !== null &&
    (!Number.isSafeInteger(fencingVersion) || Number(fencingVersion) < 0)
  )
    invalid("envelope.fencingVersion is invalid");
  const sequence = raw.sequence;
  if (!Number.isSafeInteger(sequence) || Number(sequence) < 0)
    invalid("envelope.sequence is invalid");
  const payload = raw.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    invalid("envelope.payload is invalid");
  assertSafeRunnerPayload(payload);
  const encodedPayload = JSON.stringify(payload);
  if (typeof encodedPayload !== "string" || Buffer.byteLength(encodedPayload, "utf8") > MAX_RUNNER_ENVELOPE_PAYLOAD_BYTES)
    invalid("envelope.payload is too large");
  const protocolVersion = requiredText(
    raw.protocolVersion,
    "envelope.protocolVersion",
    40
  );
  if (protocolVersion !== RUNNER_CONTRACT_VERSION)
    invalid("envelope.protocolVersion is unsupported");
  const normalized = {
    protocolVersion: RUNNER_CONTRACT_VERSION,
    profile,
    nodeKind,
    runnerId: requiredText(raw.runnerId, "envelope.runnerId", 128),
    nodeId: requiredText(raw.nodeId, "envelope.nodeId", 160),
    jobId,
    attemptId,
    leaseId,
    fencingVersion: fencingVersion as number | null,
    correlationId: requiredText(
      raw.correlationId,
      "envelope.correlationId",
      160
    ),
    sequence: sequence as number,
    idempotencyKey: requiredText(
      raw.idempotencyKey,
      "envelope.idempotencyKey",
      200
    ),
    payload: payload as Record<string, unknown>,
    ackState:
      raw.ackState === undefined || raw.ackState === null
        ? undefined
        : enumText(raw.ackState, "envelope.ackState", [
            "accepted",
            "applied",
            "rejected",
            "unknown",
            "duplicate",
            "out_of_order",
          ] as const),
  } satisfies RunnerProtocolEnvelope;
  if (
    normalized.profile === "local_device" &&
    normalized.fencingVersion !== null &&
    !normalized.jobId
  )
    invalid("local device envelope cannot fence a job without a job id");
  return normalized;
}

function nullableText(
  value: unknown,
  field: string,
  maxLength: number
): string | null {
  if (value === null || value === undefined) return null;
  return requiredText(value, field, maxLength);
}

function enumText<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[]
): T {
  if (typeof value !== "string" || !allowed.includes(value as T))
    invalid(`${field} is invalid`);
  return value as T;
}

function isoTimestamp(value: unknown, field: string): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    invalid(`${field} is invalid`);
  return new Date(value).toISOString();
}

function validateInventoryWindow(
  raw: Record<string, unknown>,
  prefix: string
): { observedAt: string; expiresAt: string } {
  const observedAt = isoTimestamp(raw.observedAt, `${prefix}.observedAt`);
  const expiresAt = isoTimestamp(raw.expiresAt, `${prefix}.expiresAt`);
  if (Date.parse(expiresAt) <= Date.parse(observedAt))
    invalid(`${prefix} timestamps are invalid`);
  return { observedAt, expiresAt };
}

function validateRunnerModelCatalog(
  value: unknown,
  prefix: string
): RunnerModelCatalog {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid(`${prefix} is invalid`);
  const raw = value as Record<string, unknown>;
  const state = enumText(raw.state, `${prefix}.state`, [
    "discovered",
    "error",
    "not_ready",
  ] as const);
  const { observedAt, expiresAt } = validateInventoryWindow(raw, prefix);
  const base = {
    state,
    adapterId: requiredText(raw.adapterId, `${prefix}.adapterId`, 128),
    adapterVersion: requiredText(raw.adapterVersion, `${prefix}.adapterVersion`, 80),
    cliVersion: nullableText(raw.cliVersion, `${prefix}.cliVersion`, 80),
    observedAt,
    expiresAt,
  };
  if (state === "error") {
    if (typeof raw.errorCode !== "string" || !/^[A-Z][A-Z0-9_]{2,100}$/.test(raw.errorCode))
      invalid(`${prefix}.errorCode is invalid`);
    return { ...base, errorCode: raw.errorCode };
  }
  if (state !== "discovered") return base;
  if (!Array.isArray(raw.models) || raw.models.length === 0 || raw.models.length > 256)
    invalid(`${prefix}.models is invalid`);
  const models = raw.models.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      invalid(`${prefix}.models[${index}] is invalid`);
    const model = item as Record<string, unknown>;
    return {
      id: requiredText(model.id, `${prefix}.models[${index}].id`, 160),
      displayName: requiredText(model.displayName, `${prefix}.models[${index}].displayName`, 160),
      capabilities: stringList(model.capabilities ?? [], `${prefix}.models[${index}].capabilities`, 16, 48),
      reasoningEfforts: stringList(model.reasoningEfforts ?? [], `${prefix}.models[${index}].reasoningEfforts`, 16, 32),
      defaultReasoningEffort: model.defaultReasoningEffort === undefined || model.defaultReasoningEffort === null
        ? null
        : requiredText(model.defaultReasoningEffort, `${prefix}.models[${index}].defaultReasoningEffort`, 32),
      isDefault: typeof model.isDefault === "boolean"
        ? model.isDefault
        : invalid(`${prefix}.models[${index}].isDefault is invalid`),
    };
  });
  const ids = new Set<string>();
  for (const model of models) {
    if (ids.has(model.id)) invalid(`${prefix}.models contains duplicates`);
    ids.add(model.id);
  }
  return {
    ...base,
    accountProviderFingerprint: nullableText(
      raw.accountProviderFingerprint,
      `${prefix}.accountProviderFingerprint`,
      128
    ),
    accountScopeState: requiredText(raw.accountScopeState, `${prefix}.accountScopeState`, 80),
    source: requiredText(raw.source, `${prefix}.source`, 80),
    revision: requiredText(raw.revision, `${prefix}.revision`, 160),
    verificationState: requiredText(raw.verificationState, `${prefix}.verificationState`, 80),
    models,
  };
}

function safeEpochMs(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    invalid(`${field} is invalid`);
  return value;
}

function validateRunnerToolInventory(
  value: unknown
): RunnerToolInventoryEntry[] {
  if (!Array.isArray(value) || value.length > 128)
    invalid("snapshot.toolInventory is invalid");
  const ids = new Set<string>();
  return (value as unknown[]).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      invalid(`snapshot.toolInventory[${index}] is invalid`);
    const raw = item as Record<string, unknown>;
    const prefix = `snapshot.toolInventory[${index}]`;
    const toolId = requiredText(raw.toolId, `${prefix}.toolId`, 128);
    if (ids.has(toolId)) invalid("snapshot.toolInventory contains duplicates");
    ids.add(toolId);
    const trustState = enumText(raw.trustState, `${prefix}.trustState`, [
      "discovered",
      "probed",
      "verified",
      "ready",
      "busy",
      "degraded",
      "auth_required",
      "unsupported",
      "disabled",
    ] as const);
    const installState = enumText(raw.installState, `${prefix}.installState`, [
      "unknown",
      "not_installed",
      "installed",
    ] as const);
    const configurationState = enumText(
      raw.configurationState,
      `${prefix}.configurationState`,
      ["unknown", "not_configured", "configured"] as const
    );
    const authState = enumText(raw.authState, `${prefix}.authState`, [
      "unknown",
      "not_required",
      "auth_required",
      "authenticated",
      "auth_failed",
    ] as const);
    const healthState = enumText(raw.healthState, `${prefix}.healthState`, [
      "unknown",
      "unhealthy",
      "healthy",
    ] as const);
    const availabilityState = enumText(
      raw.availabilityState,
      `${prefix}.availabilityState`,
      [
        "unknown",
        "unavailable",
        "available",
        "busy",
        "stale",
        "disabled",
      ] as const
    );
    const adapterId = nullableText(raw.adapterId, `${prefix}.adapterId`, 128);
    const versionProbeState = enumText(
      raw.versionProbeState ?? "not_run",
      `${prefix}.versionProbeState`,
      ["not_run", "passed", "failed", "unsupported"] as const,
    );
    const taskProbeState = enumText(
      raw.taskProbeState ?? "not_run",
      `${prefix}.taskProbeState`,
      ["not_run", "passed", "failed", "unsupported"] as const,
    );
    const taskProbeObservedAtMs = raw.taskProbeObservedAtMs === undefined || raw.taskProbeObservedAtMs === null
      ? undefined
      : safeEpochMs(raw.taskProbeObservedAtMs, `${prefix}.taskProbeObservedAtMs`);
    const taskProbeExpiresAtMs = raw.taskProbeExpiresAtMs === undefined || raw.taskProbeExpiresAtMs === null
      ? undefined
      : safeEpochMs(raw.taskProbeExpiresAtMs, `${prefix}.taskProbeExpiresAtMs`);
    const taskProbeEvidenceRef = raw.taskProbeEvidenceRef === undefined || raw.taskProbeEvidenceRef === null
      ? undefined
      : requiredText(raw.taskProbeEvidenceRef, `${prefix}.taskProbeEvidenceRef`, 240);
    const modelCatalog = raw.modelCatalog === undefined || raw.modelCatalog === null
      ? undefined
      : validateRunnerModelCatalog(raw.modelCatalog, `${prefix}.modelCatalog`);
    if (modelCatalog && modelCatalog.adapterId !== adapterId)
      invalid(`${prefix}.modelCatalog adapter does not match tool adapter`);
    if (taskProbeState === "passed" && (
      taskProbeObservedAtMs === undefined || taskProbeExpiresAtMs === undefined ||
      !taskProbeEvidenceRef || taskProbeExpiresAtMs <= taskProbeObservedAtMs ||
      taskProbeExpiresAtMs - taskProbeObservedAtMs > 60 * 60 * 1000
    )) invalid(`${prefix} claims a passed task probe without fresh evidence`);
    if (
      trustState === "ready" &&
      (adapterId === null ||
        installState !== "installed" ||
        configurationState !== "configured" ||
        (authState !== "authenticated" && authState !== "not_required") ||
        healthState !== "healthy" ||
        (availabilityState !== "available" && availabilityState !== "busy") ||
        ((adapterId === "codex.v1" || adapterId === "claude.v1" || adapterId === "microsoft-copilot.v1") &&
          (versionProbeState !== "passed" || taskProbeState !== "passed")))
    )
      invalid(`${prefix} claims ready without verified execution state`);
    const { observedAt, expiresAt } = validateInventoryWindow(raw, prefix);
    return {
      toolId,
      kind: enumText(raw.kind, `${prefix}.kind`, [
        "agent_cli",
        "agent_harness",
        "agent_runtime",
        "media",
        "browser",
        "desktop",
        "local_ai",
        "mcp",
        "generic_cli",
      ] as const),
      displayName: requiredText(raw.displayName, `${prefix}.displayName`, 160),
      version: nullableText(raw.version, `${prefix}.version`, 80),
      adapterId,
      adapterVersion: nullableText(
        raw.adapterVersion,
        `${prefix}.adapterVersion`,
        80
      ),
      discoverySource: requiredText(
        raw.discoverySource,
        `${prefix}.discoverySource`,
        80
      ),
      installState,
      configurationState,
      authState,
      healthState,
      availabilityState,
      trustState,
      fingerprint: requiredText(raw.fingerprint, `${prefix}.fingerprint`, 256),
      versionProbeState,
      taskProbeState,
      ...(taskProbeObservedAtMs === undefined ? {} : { taskProbeObservedAtMs }),
      ...(taskProbeExpiresAtMs === undefined ? {} : { taskProbeExpiresAtMs }),
      ...(taskProbeEvidenceRef === undefined ? {} : { taskProbeEvidenceRef }),
      ...(raw.authorizationEvidenceRef === undefined || raw.authorizationEvidenceRef === null
        ? {}
        : {
            authorizationEvidenceRef: requiredText(
              raw.authorizationEvidenceRef,
              `${prefix}.authorizationEvidenceRef`,
              240,
            ),
          }),
      ...(modelCatalog ? { modelCatalog } : {}),
      observedAt,
      expiresAt,
      reasonCodes: stringList(raw.reasonCodes, `${prefix}.reasonCodes`, 32, 96),
    };
  });
}

function validateRunnerCapabilityInventory(
  value: unknown
): RunnerCapabilityInventoryEntry[] {
  if (!Array.isArray(value) || value.length > 256)
    invalid("snapshot.capabilityInventory is invalid");
  const ids = new Set<string>();
  return (value as unknown[]).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      invalid(`snapshot.capabilityInventory[${index}] is invalid`);
    const raw = item as Record<string, unknown>;
    const prefix = `snapshot.capabilityInventory[${index}]`;
    const capabilityId = requiredText(
      raw.capabilityId,
      `${prefix}.capabilityId`,
      160
    );
    if (ids.has(capabilityId))
      invalid("snapshot.capabilityInventory contains duplicates");
    ids.add(capabilityId);
    const maxConcurrency = raw.maxConcurrency;
    if (
      typeof maxConcurrency !== "number" ||
      !Number.isSafeInteger(maxConcurrency) ||
      maxConcurrency < 1 ||
      maxConcurrency > 1024
    )
      invalid(`${prefix}.maxConcurrency is invalid`);
    const confidence = raw.confidence;
    if (
      typeof confidence !== "number" ||
      !Number.isFinite(confidence) ||
      confidence < 0 ||
      confidence > 1
    )
      invalid(`${prefix}.confidence is invalid`);
    const { observedAt, expiresAt } = validateInventoryWindow(raw, prefix);
    return {
      capabilityId,
      contractVersion: requiredText(
        raw.contractVersion,
        `${prefix}.contractVersion`,
        80
      ),
      implementationId: requiredText(
        raw.implementationId,
        `${prefix}.implementationId`,
        128
      ),
      controlProfile: requiredText(
        raw.controlProfile,
        `${prefix}.controlProfile`,
        80
      ),
      resourceProfile: requiredText(
        raw.resourceProfile,
        `${prefix}.resourceProfile`,
        80
      ),
      maxConcurrency,
      availabilityState: enumText(
        raw.availabilityState,
        `${prefix}.availabilityState`,
        [
          "unknown",
          "unavailable",
          "available",
          "busy",
          "stale",
          "disabled",
        ] as const
      ),
      policyDecision: enumText(raw.policyDecision, `${prefix}.policyDecision`, [
        "pending",
        "allowed",
        "denied",
      ] as const),
      confidence,
      observedAt,
      expiresAt,
      reasonCodes: stringList(raw.reasonCodes, `${prefix}.reasonCodes`, 32, 96),
    };
  });
}

export function validateRunnerIdentity(
  identity: RunnerIdentity
): RunnerIdentity {
  if (!identity || typeof identity !== "object" || Array.isArray(identity))
    invalid("runner identity is invalid");
  const raw = identity as unknown as Record<string, unknown>;
  const runnerId = requiredText(raw.runnerId, "runnerId", 128);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(runnerId))
    invalid("runnerId is invalid");
  const tenantId = requiredText(raw.tenantId, "tenantId", 36);
  const deviceId = requiredText(raw.deviceId, "deviceId", 160);
  if (!(
    typeof raw.runtime === "string" &&
    ["desktop", "container", "worker"].includes(raw.runtime)
  ))
    invalid("runtime is invalid");
  if (!(
    typeof raw.trustState === "string" &&
    ["pending", "trusted", "revoked", "quarantined"].includes(raw.trustState)
  ))
    invalid("trustState is invalid");
  if (
    typeof raw.registeredAt !== "string" ||
    Number.isNaN(Date.parse(raw.registeredAt))
  )
    invalid("registeredAt is invalid");
  return {
    runnerId,
    tenantId,
    deviceId,
    runtime: raw.runtime as RunnerRuntime,
    trustState: raw.trustState as RunnerTrustState,
    registeredAt: new Date(raw.registeredAt).toISOString(),
  };
}

function validateRunnerComputerUseCapability(
  value: unknown,
  prefix: string,
  runnerId: string
): RunnerComputerUseCapability {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid(`${prefix} is invalid`);
  const raw = value as Record<string, unknown>;
  const availabilityState = enumText(
    raw.availabilityState,
    `${prefix}.availabilityState`,
    ["unknown", "unavailable", "available", "busy", "stale", "disabled"] as const
  );
  const authState = enumText(
    raw.authState,
    `${prefix}.authState`,
    ["unknown", "not_required", "auth_required", "authenticated", "auth_failed", "unavailable"] as const
  );
  const probeState = enumText(
    raw.probeState,
    `${prefix}.probeState`,
    ["ready", "pairing_required", "degraded", "unavailable", "probe_required"] as const
  );
  const reasonCodes = stringList(raw.reasonCodes, `${prefix}.reasonCodes`, 32, 96);
  let manifest: RunnerComputerUseManifest | undefined;
  if (raw.manifest !== undefined && raw.manifest !== null) {
    if (typeof raw.manifest !== "object" || Array.isArray(raw.manifest))
      invalid(`${prefix}.manifest is invalid`);
    const rawManifest = raw.manifest as Record<string, unknown>;
    if (!rawManifest.supports || typeof rawManifest.supports !== "object" || Array.isArray(rawManifest.supports))
      invalid(`${prefix}.manifest.supports is invalid`);
    const rawSupports = rawManifest.supports as Record<string, unknown>;
    const supportKeys = [
      "structuredObservation",
      "semanticClick",
      "semanticType",
      "screenshot",
      "visualFallback",
      "cancellation",
      "evidence",
    ] as const;
    const supports = Object.fromEntries(
      supportKeys.map(key => {
        if (typeof rawSupports[key] !== "boolean")
          invalid(`${prefix}.manifest.supports.${key} is invalid`);
        return [key, rawSupports[key]];
      })
    ) as RunnerComputerUseManifest["supports"];
    const window = validateInventoryWindow(rawManifest, `${prefix}.manifest`);
    manifest = {
      runnerId: requiredText(rawManifest.runnerId, `${prefix}.manifest.runnerId`, 128),
      ...(rawManifest.runnerSessionId === undefined
        ? {}
        : { runnerSessionId: requiredText(rawManifest.runnerSessionId, `${prefix}.manifest.runnerSessionId`, 160) }),
      ...(rawManifest.capabilitySnapshotId === undefined
        ? {}
        : { capabilitySnapshotId: requiredText(rawManifest.capabilitySnapshotId, `${prefix}.manifest.capabilitySnapshotId`, 160) }),
      runtimeVersion: requiredText(rawManifest.runtimeVersion, `${prefix}.manifest.runtimeVersion`, 80),
      adapterVersion: nullableText(rawManifest.adapterVersion, `${prefix}.manifest.adapterVersion`, 80),
      browserEngine: nullableText(rawManifest.browserEngine, `${prefix}.manifest.browserEngine`, 80),
      browserVersion: nullableText(rawManifest.browserVersion, `${prefix}.manifest.browserVersion`, 80),
      ...(rawManifest.authorizationEvidenceRef === undefined || rawManifest.authorizationEvidenceRef === null
        ? {}
        : { authorizationEvidenceRef: requiredText(rawManifest.authorizationEvidenceRef, `${prefix}.manifest.authorizationEvidenceRef`, 240) }),
      ...(rawManifest.probeEvidenceRef === undefined || rawManifest.probeEvidenceRef === null
        ? {}
        : { probeEvidenceRef: requiredText(rawManifest.probeEvidenceRef, `${prefix}.manifest.probeEvidenceRef`, 240) }),
      supports,
      authState: enumText(
        rawManifest.authState,
        `${prefix}.manifest.authState`,
        ["unknown", "not_required", "auth_required", "authenticated", "auth_failed", "unavailable"] as const
      ),
      probeState: enumText(
        rawManifest.probeState,
        `${prefix}.manifest.probeState`,
        ["ready", "pairing_required", "degraded", "unavailable", "probe_required"] as const
      ),
      observedAt: window.observedAt,
      expiresAt: window.expiresAt,
    };
  }
  if (availabilityState === "available") {
    if (!manifest || manifest.runnerId !== runnerId || manifest.probeState !== "ready")
      invalid(`${prefix} claims available without a fresh capability manifest`);
    if (!Object.values(manifest.supports).every(Boolean))
      invalid(`${prefix} claims available without complete execution support`);
    if (!manifest.authorizationEvidenceRef || !manifest.probeEvidenceRef)
      invalid(`${prefix} claims available without immutable authorization and probe evidence`);
  }
  return {
    availabilityState,
    authState,
    probeState,
    reasonCodes,
    ...(manifest ? { manifest } : {}),
  };
}

export function validateRunnerCapabilitySnapshot(
  snapshot: RunnerCapabilitySnapshot
): RunnerCapabilitySnapshot {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot))
    invalid("runner capability snapshot is invalid");
  const raw = snapshot as unknown as Record<string, unknown>;
  const runnerId = requiredText(raw.runnerId, "snapshot.runnerId", 128);
  const tenantId = raw.tenantId === undefined || raw.tenantId === null
    ? null
    : requiredText(raw.tenantId, "snapshot.tenantId", 160);
  const runnerVersion = raw.runnerVersion === undefined || raw.runnerVersion === null
    ? null
    : requiredText(raw.runnerVersion, "snapshot.runnerVersion", 64);
  const controlPlaneOrigin = raw.controlPlaneOrigin === undefined || raw.controlPlaneOrigin === null
    ? null
    : normalizeControlPlaneOrigin(raw.controlPlaneOrigin);
  const revision = requiredText(raw.revision, "snapshot.revision", 128);
  const observedAt = raw.observedAt;
  const expiresAt = raw.expiresAt;
  if (
    typeof observedAt !== "string" ||
    Number.isNaN(Date.parse(observedAt)) ||
    typeof expiresAt !== "string" ||
    Number.isNaN(Date.parse(expiresAt)) ||
    Date.parse(expiresAt) <= Date.parse(observedAt)
  )
    invalid("snapshot timestamps are invalid");
  if (!["small", "medium", "large"].includes(String(raw.resourceClass)))
    invalid("snapshot.resourceClass is invalid");
  let platform: RunnerCapabilitySnapshot["platform"];
  if (raw.platform !== undefined) {
    if (!raw.platform || typeof raw.platform !== "object" || Array.isArray(raw.platform))
      invalid("snapshot.platform is invalid");
    const rawPlatform = raw.platform as Record<string, unknown>;
    platform = {
      os: requiredText(rawPlatform.os, "snapshot.platform.os", 40),
      architecture: requiredText(
        rawPlatform.architecture,
        "snapshot.platform.architecture",
        40
      ),
      target: requiredText(rawPlatform.target, "snapshot.platform.target", 80),
      ...(rawPlatform.machineName === undefined || rawPlatform.machineName === null
        ? {}
        : { machineName: requiredText(rawPlatform.machineName, "snapshot.platform.machineName", 80) }),
    };
  }
  const workspaceIds = stringList(raw.workspaceIds, "snapshot.workspaceIds");
  const workspaces = workspaceFacts(raw.workspaces, workspaceIds);
  const runWorkspaces = runWorkspaceFacts(raw.runWorkspaces);
  const toolInventory = raw.toolInventory === undefined
    ? []
    : validateRunnerToolInventory(raw.toolInventory);
  const supportedMediaImageContracts = raw.supportedMediaImageContracts === undefined
    ? []
    : stringList(raw.supportedMediaImageContracts, "snapshot.supportedMediaImageContracts")
      .filter((contract): contract is (typeof SUPPORTED_MEDIA_IMAGE_CONTRACTS)[number] =>
        (SUPPORTED_MEDIA_IMAGE_CONTRACTS as readonly string[]).includes(contract));
  const capabilities = stringList(raw.capabilities, "snapshot.capabilities");
  // Runner wire capabilities are adapter-scoped (tool.execute.*). Expose the
  // high-level external-task capability as availability only when the
  // authenticated Codex adapter is actually ready. This does not approve a
  // policy decision, tenant-owner authorization, or a Recovery Grant.
  const externalAgentReady = toolInventory.some(tool => NATIVE_HARNESS_ADAPTER_IDS.includes(tool.adapterId as typeof NATIVE_HARNESS_ADAPTER_IDS[number]) &&
    capabilities.includes(`tool.execute.${tool.toolId}`) &&
    tool.installState === "installed" && tool.configurationState === "configured" &&
    tool.authState === "authenticated" && tool.healthState === "healthy" &&
    tool.trustState === "ready" && tool.availabilityState === "available" &&
    tool.versionProbeState === "passed" && tool.taskProbeState === "passed" &&
    Boolean(tool.taskProbeEvidenceRef?.trim()) &&
    Boolean(tool.authorizationEvidenceRef?.trim()));
  if (externalAgentReady && !capabilities.includes("agent.external_task")) {
    capabilities.push("agent.external_task");
  }
  return {
    runnerId,
    ...(tenantId ? { tenantId } : {}),
    ...(raw.runnerSessionId === undefined || raw.runnerSessionId === null
      ? {}
      : { runnerSessionId: requiredText(raw.runnerSessionId, "snapshot.runnerSessionId", 160) }),
    ...(raw.capabilitySnapshotId === undefined || raw.capabilitySnapshotId === null
      ? {}
      : { capabilitySnapshotId: requiredText(raw.capabilitySnapshotId, "snapshot.capabilitySnapshotId", 160) }),
    runnerVersion,
    ...(controlPlaneOrigin ? { controlPlaneOrigin } : {}),
    revision,
    observedAt: new Date(observedAt).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    capabilities,
    workspaceIds,
    ...(raw.workspaces === undefined ? {} : { workspaces }),
    ...(raw.runWorkspaces === undefined ? {} : { runWorkspaces }),
    resourceClass:
      raw.resourceClass as RunnerCapabilitySnapshot["resourceClass"],
    ...(platform ? { platform } : {}),
    ...(supportedMediaImageContracts.length > 0 ? { supportedMediaImageContracts } : {}),
    toolInventory,
    capabilityInventory:
      raw.capabilityInventory === undefined
        ? []
        : validateRunnerCapabilityInventory(raw.capabilityInventory),
    ...(raw.computerUse === undefined
      ? {}
      : (() => {
          if (!raw.computerUse || typeof raw.computerUse !== "object" || Array.isArray(raw.computerUse))
            invalid("snapshot.computerUse is invalid");
          const rawComputerUse = raw.computerUse as Record<string, unknown>;
          return {
            computerUse: {
              browser: validateRunnerComputerUseCapability(
                rawComputerUse.browser,
                "snapshot.computerUse.browser",
                runnerId
              ),
              desktop: validateRunnerComputerUseCapability(
                rawComputerUse.desktop,
                "snapshot.computerUse.desktop",
                runnerId
              ),
            },
          };
        })()),
  };
}

export function isRunnerSnapshotFresh(
  snapshot: RunnerCapabilitySnapshot,
  now = new Date()
): boolean {
  try {
    const normalized = validateRunnerCapabilitySnapshot(snapshot);
    return Date.parse(normalized.expiresAt) > now.getTime();
  } catch (error) {
    if (error instanceof JobControlPlaneError) return false;
    throw error;
  }
}

export function buildWorkOffer(input: {
  jobId: string;
  tenantId: string;
  requiredCapabilities: string[];
  runner: RunnerIdentity;
  snapshot: RunnerCapabilitySnapshot;
  now?: Date;
  ttlMs?: number;
}): WorkOffer | null {
  const now = input.now ?? new Date();
  let runner: RunnerIdentity;
  let snapshot: RunnerCapabilitySnapshot;
  let requiredCapabilities: string[];
  try {
    runner = validateRunnerIdentity(input.runner);
    snapshot = validateRunnerCapabilitySnapshot(input.snapshot);
    requiredCapabilities = stringList(
      input.requiredCapabilities,
      "requiredCapabilities"
    );
  } catch (error) {
    if (error instanceof JobControlPlaneError) return null;
    throw error;
  }
  if (
    runner.trustState !== "trusted" ||
    runner.tenantId !== input.tenantId ||
    snapshot.runnerId !== runner.runnerId ||
    !isRunnerSnapshotFresh(snapshot, now)
  )
    return null;
  if (
    !requiredCapabilities.every(capability =>
      snapshot.capabilities.includes(capability)
    )
  )
    return null;
  const expiresAt = new Date(
    Math.min(
      now.getTime() + Math.max(1_000, Math.min(input.ttlMs ?? 30_000, 300_000)),
      Date.parse(snapshot.expiresAt)
    )
  );
  return {
    offerId: `offer:${input.jobId}:${runner.runnerId}:${snapshot.revision}`,
    jobId: input.jobId,
    tenantId: input.tenantId,
    runnerId: runner.runnerId,
    capabilitySnapshotRevision: snapshot.revision,
    expiresAt: expiresAt.toISOString(),
    requiredCapabilities,
  };
}

export function assertOfferClaim(input: {
  offer: WorkOffer;
  tenantId: string;
  runnerId: string;
  snapshotRevision: string;
  lease: LeaseContext;
  now?: Date;
}): void {
  if (
    input.offer.tenantId !== input.tenantId ||
    input.offer.runnerId !== input.runnerId ||
    input.offer.capabilitySnapshotRevision !== input.snapshotRevision ||
    Date.parse(input.offer.expiresAt) <= (input.now ?? new Date()).getTime() ||
    input.lease.jobId !== input.offer.jobId
  ) {
    throw new JobControlPlaneError(
      "RUNNER_OFFER_STALE",
      "Runner offer is no longer eligible"
    );
  }
}

export function acceptRunnerEvent(
  lastSequence: number,
  event: RunnerControlEvent
): "accepted" | "duplicate" | "out_of_order" {
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1)
    invalid("event sequence is invalid");
  if (event.sequence <= lastSequence) return "duplicate";
  if (event.sequence !== lastSequence + 1) return "out_of_order";
  return "accepted";
}

/** Reject absolute paths and traversal outside the server-approved workspace. */
export function isWorkspacePathAllowed(
  workspaceRoot: string,
  candidatePath: string
): boolean {
  if (typeof workspaceRoot !== "string" || typeof candidatePath !== "string")
    return false;
  if (!isAbsolute(workspaceRoot) || !isAbsolute(candidatePath)) return false;
  const root = resolve(workspaceRoot);
  const candidate = resolve(candidatePath);
  const remainder = relative(root, candidate);
  return (
    remainder === "" || (!remainder.startsWith("..") && !isAbsolute(remainder))
  );
}
