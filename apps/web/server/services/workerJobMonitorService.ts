import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import { db } from "../db";
import {
  loadPromptRetryStates,
  promptJobFailure,
  promptRetryBlock,
} from "./marketplaceAutoReviewPromptRetry";
import {
  libraryItems,
  workerArtifacts,
  workerJobEvents,
  workerJobs,
  workers,
  type WorkerJob,
} from "../../drizzle/schema";
import { HYPERFRAMES_FINAL_VIDEO_MIN_BYTES } from "./hyperframesWorkerVerificationService";
import { createJobControlPlane } from "./jobControlPlane";

export const USER_WORKER_JOB_STATUSES = [
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "uploading",
  "publishing",
  "indexing",
  "waiting_external",
  "completed",
  "succeeded",
  "failed",
  "retry_scheduled",
  "cancelled",
  "canceled",
  "expired",
] as const;

export type UserWorkerJobStatus = (typeof USER_WORKER_JOB_STATUSES)[number];

export type WorkerJobMonitorAuth = {
  tenantId: string;
  userId: number;
};

type JsonRecord = Record<string, unknown>;

type WorkerJobRow = Pick<
  WorkerJob,
  | "id"
  | "tenantId"
  | "workerId"
  | "runtimeType"
  | "workflowRunId"
  | "requestedByUserId"
  | "jobType"
  | "status"
  | "statusReason"
  | "resourceProfile"
  | "outputJson"
  | "instructionsJson"
  | "failureReason"
  | "errorCode"
  | "errorMessage"
  | "operatorReviewRequired"
  | "operatorReviewReason"
  | "inputJson"
  | "progressJson"
  | "createdAt"
  | "startedAt"
  | "finishedAt"
>;

export type UserWorkerJobRetryMode =
  | "retry_scheduled"
  | "dispatch_recovery"
  | "review_recovery"
  | "artifact_publication_recovery"
  | "prompt_replacement"
  | "replacement_job";

export type UserWorkerJobRetryReason =
  | "automatic_retry"
  | "adapter_contract_unsupported"
  | "known_runtime_failure"
  | "remotion_runtime_repaired"
  | "vertical_drama_prestart_timeout"
  | "cloudflare_compile_rejected"
  | "cloudflare_bootstrap_receipt"
  | "artifact_qc_failure"
  | "prompt_recovery"
  | "protection_provider_unavailable";

export type UserWorkerJobRetryPolicy = {
  mode: UserWorkerJobRetryMode;
  reason: UserWorkerJobRetryReason;
};

function isRetryableContentProtectionFailure(
  row: Pick<WorkerJobRow, "status" | "jobType" | "errorCode" | "failureReason" | "errorMessage" | "statusReason">,
): boolean {
  if (
    row.jobType !== "content_protection.protect" ||
    !["failed", "expired"].includes(row.status)
  ) {
    return false;
  }
  const failureText = [
    row.errorCode,
    row.errorMessage,
    row.failureReason,
    row.statusReason,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  // A missing/unready optional native runtime used to sit queued until the
  // control-plane deadline and become `expired`. It is safe to retry this
  // sibling job after the user installs the runtime; the completed render is
  // never submitted again.
  return [
    "PROTECTION_PROVIDER_CAPABILITY_UNAVAILABLE",
    "JOB_DEADLINE_EXPIRED",
    "JOB_TIMEOUT",
    "Job deadline has elapsed",
    "Job hard deadline has elapsed",
  ].some(marker => failureText.includes(marker));
}

/**
 * User retry is deliberately narrower than admin recovery. A retry from a
 * user-facing page may only reopen a transport failure that never reached a
 * worker, an already-approved automatic retry, or the known pre-submission
 * Remotion runtime regression fixed in the current release.
 */
export function getUserWorkerJobRetryPolicy(
  row: Pick<
    WorkerJobRow,
    | "status"
    | "jobType"
    | "statusReason"
    | "errorCode"
    | "errorMessage"
    | "failureReason"
    | "operatorReviewRequired"
    | "operatorReviewReason"
  >,
  evidence: {
    hasVerifiedOutput?: boolean;
    hasUnpublishedRemotionArtifact?: boolean;
    workerId?: string | null;
    startedAt?: Date | null;
  } = {},
): UserWorkerJobRetryPolicy | null {
  if (row.statusReason?.startsWith("remotion_replaced:")) {
    return null;
  }

  if (row.status === "retry_scheduled" && !row.operatorReviewRequired) {
    return { mode: "retry_scheduled", reason: "automatic_retry" };
  }

  if (
    row.status === "queued" &&
    row.operatorReviewRequired === true &&
    row.operatorReviewReason === "adapter_contract_unsupported"
  ) {
    return { mode: "dispatch_recovery", reason: "adapter_contract_unsupported" };
  }

  if (
    row.status === "expired" &&
    row.statusReason === "job_deadline" &&
    row.operatorReviewRequired === true &&
    row.operatorReviewReason === "adapter_contract_unsupported" &&
    evidence.hasVerifiedOutput === false &&
    evidence.workerId === null &&
    evidence.startedAt === null
  ) {
    return { mode: "dispatch_recovery", reason: "adapter_contract_unsupported" };
  }

  if (
    row.status === "failed" &&
    row.operatorReviewRequired === true &&
    row.errorCode === "UNSUPPORTED_JOB_CONTRACT" &&
    row.operatorReviewReason === "adapter_contract_unsupported"
  ) {
    return { mode: "review_recovery", reason: "adapter_contract_unsupported" };
  }

  if (
    row.status === "failed" &&
    row.jobType === "remotion_render_video" &&
    [row.errorCode, row.errorMessage, row.failureReason, row.operatorReviewReason]
      .filter((value): value is string => typeof value === "string")
      .some(value => value.includes("revisionId is not defined"))
  ) {
    return { mode: "review_recovery", reason: "known_runtime_failure" };
  }

  if (
    row.status === "expired" &&
    row.jobType === "remotion_render_video" &&
    row.statusReason === "job_deadline" &&
    row.errorCode === "JOB_DEADLINE_EXPIRED" &&
    evidence.workerId === null &&
    evidence.startedAt === null &&
    evidence.hasVerifiedOutput !== true &&
    evidence.hasUnpublishedRemotionArtifact !== true
  ) {
    return { mode: "review_recovery", reason: "remotion_runtime_repaired" };
  }

  if (
    row.status === "expired" &&
    row.jobType === "vertical_drama.character_prompt" &&
    row.statusReason === "job_deadline" &&
    row.errorCode === "JOB_DEADLINE_EXPIRED" &&
    evidence.workerId === null &&
    evidence.startedAt === null &&
    evidence.hasVerifiedOutput !== true &&
    evidence.hasUnpublishedRemotionArtifact !== true
  ) {
    return { mode: "review_recovery", reason: "vertical_drama_prestart_timeout" };
  }

  if (row.status === "failed" && row.jobType === "cloudflare.staging.deploy" && row.errorCode === "CLOUDFLARE_HTTP_400_API_10021") {
    return { mode: "review_recovery", reason: "cloudflare_compile_rejected" };
  }

  if (row.status === "failed" && row.jobType === "cloudflare.staging.deploy" && row.errorCode === "CLOUDFLARE_BOOTSTRAP_EXISTING_WORKER_DENIED") {
    return { mode: "review_recovery", reason: "cloudflare_bootstrap_receipt" };
  }

  // Content protection is a downstream sibling of the render. When its
  // provider capability is unavailable, the raw render remains usable and a
  // user retry must reopen only this protection job, never rerender the video.
  if (isRetryableContentProtectionFailure(row)) {
    return { mode: "review_recovery", reason: "protection_provider_unavailable" };
  }

  // A worker can report `job.completed` before the artifact protocol/QC
  // projection proves a usable Remotion output. The canonical job is already
  // terminal in that case, so reopening it would violate the control-plane
  // transition table. A bounded replacement job is the safe recovery path,
  // but only for this output-producing job type and only when the server has
  // confirmed that no verified output exists.
  if (
    row.status === "completed" &&
    row.jobType === "remotion_render_video" &&
    evidence.hasUnpublishedRemotionArtifact === true
  ) {
    return { mode: "artifact_publication_recovery", reason: "artifact_qc_failure" };
  }

  if (
    row.status === "completed" &&
    row.jobType === "remotion_render_video" &&
    evidence.hasVerifiedOutput === false
  ) {
    return { mode: "replacement_job", reason: "artifact_qc_failure" };
  }

  return null;
}

// Vertical Drama Render Queue plan §4.5, Wave 3 — `cancelQueuedJob`'s
// `.returning()` (no column list) already returns EVERY `workerJobs` column
// at runtime, including `inputJson`; this widened type just lets
// `cancelQueuedUserWorkerJob` read it back to detect + reset a canceled
// `vertical_drama_ffmpeg_assembly` job's linked VD state (§4.5) without
// re-querying the row.
type WorkerJobRowWithInput = WorkerJobRow & Pick<WorkerJob, "inputJson">;

type WorkerSummaryRow = {
  id: string | null;
  displayName: string | null;
  machineName: string | null;
  status: string | null;
  runtimeType: string | null;
  lastSeenAt: Date | null;
};

type EventRow = {
  id: string;
  workerJobId: string;
  eventSequence: number | null;
  eventType: string;
  payloadJson: JsonRecord;
  createdAt: Date;
};

type ArtifactRow = {
  id: string;
  workerJobId: string;
  artifactType: string;
  storageRef: string;
  metadataJson: JsonRecord;
  publishedItemId: number | null;
  sourceUrl?: string | null;
  createdAt: Date;
};

export type WorkerJobMonitorRepository = {
  listUserJobs(input: {
    auth: WorkerJobMonitorAuth;
    statuses?: UserWorkerJobStatus[];
    jobType?: string;
    limit: number;
    offset: number;
  }): Promise<Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>>;
  listUserJobsByIds?(input: {
    auth: WorkerJobMonitorAuth;
    jobIds: string[];
  }): Promise<Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>>;
  getUserJob(input: {
    auth: WorkerJobMonitorAuth;
    jobId: string;
  }): Promise<(WorkerJobRow & { worker: WorkerSummaryRow | null }) | null>;
  loadPromptRetryStates?: typeof loadPromptRetryStates;
  listEvents(jobIds: string[], limitPerJob?: number): Promise<EventRow[]>;
  listArtifacts(jobIds: string[]): Promise<ArtifactRow[]>;
  cancelQueuedJob(input: {
    auth: WorkerJobMonitorAuth;
    jobId: string;
  }): Promise<WorkerJobRowWithInput | null>;
};

type UserWorkerJobControlPlane = Pick<
  ReturnType<typeof createJobControlPlane>,
  "makeRetryDue" | "recoverReviewGatedJob"
>;

type RetryCompletedRemotionJob = (input: {
  job: WorkerJob;
  tenantId: string;
  userId: number;
  actionId: string;
}) => Promise<{ jobId: string }>;

type PublishRawWorkerArtifacts = (input: {
  tenantId: string;
  userId: number;
  jobId: string;
}) => Promise<void>;

export type SafeWorkerJobEvent = {
  id: string;
  eventType: string;
  sidecarEventType: string | null;
  message: string | null;
  progressPercent: number | null;
  phase: string | null;
  shotId: string | null;
  shotIndex: number | null;
  shotTotal: number | null;
  cacheHit: boolean | null;
  errorCode: string | null;
  rootCause: string | null;
  concatMode: string | null;
  createdAt: Date;
};

export type SafeWorkerOutputRef = {
  artifactId?: string;
  artifactType: string;
  storageRef?: string;
  publishedItemId?: number | null;
  sourceUrl?: string | null;
  downloadUrl?: string | null;
  contentHash?: string;
  mimeType?: string;
  sizeBytes?: number;
  verificationState?: string;
  createdAt?: Date;
};

export type SafeWorkerJobOrchestration = {
  planId: string | null;
  stepId: string | null;
  stepIndex: number | null;
  totalSteps: number | null;
  dependsOnJobIds: string[];
  metadataState: "none" | "valid" | "degraded";
};

export type UserWorkerJobSummary = {
  id: string;
  jobType: string;
  /** Safe user-facing purpose derived from allowlisted Marketplace operation fields. */
  purposeLabel: string | null;
  /** Owner-authored Goal text used to distinguish delegated development jobs. */
  contextLabel: string | null;
  goalId: string | null;
  runId: string | null;
  runnerBound: boolean;
  requestedSpec: { specId: string; title: string } | null;
  specSources: Array<{ specId: string; fileName: string }>;
  workPackageExternalId: string | null;
  status: UserWorkerJobStatus;
  statusReason: string | null;
  errorCode: string | null;
  operatorReviewRequired: boolean;
  operatorReviewReason: string | null;
  failureReason: string | null;
  runtimeType: string;
  resourceProfile: string;
  workflowRunId: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  progressPercent: number | null;
  progressPhase: string | null;
  orchestration: SafeWorkerJobOrchestration;
  latestEvent: SafeWorkerJobEvent | null;
  worker: WorkerSummaryRow | null;
  outputRefs: SafeWorkerOutputRef[];
  canCancel: boolean;
  canRetry: boolean;
  retryReason: UserWorkerJobRetryReason | null;
};

export type UserWorkerJobDetail = UserWorkerJobSummary & {
  events: SafeWorkerJobEvent[];
};

export type UserWorkerTaskGroup = {
  groupId: string;
  groupKind: "plan" | "workflow" | "single";
  title: string;
  status: UserWorkerJobStatus;
  progressPercent: number | null;
  completedSteps: number;
  totalSteps: number;
  activeStepId: string | null;
  latestEvent: SafeWorkerJobEvent | null;
  metadataState: "clean" | "degraded";
  jobs: UserWorkerJobSummary[];
};

export type UserWorkerTaskGroupsPage = {
  groups: UserWorkerTaskGroup[];
  hasMore: boolean;
  nextOffset: number;
  sourceTruncated: boolean;
};

const OPEN_USER_WORKER_JOB_STATUSES: UserWorkerJobStatus[] = [
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "uploading",
  "publishing",
  "indexing",
  "waiting_external",
  "retry_scheduled",
];

const MAX_TASK_GROUP_SOURCE_JOBS = 500;
const MAX_DEPENDENCY_JOBS = 200;

export const defaultWorkerJobMonitorRepo: WorkerJobMonitorRepository = {
  loadPromptRetryStates,
  async listUserJobs(input) {
    const conditions = [
      eq(workerJobs.tenantId, input.auth.tenantId),
      eq(workerJobs.requestedByUserId, input.auth.userId),
    ];

    if (input.statuses?.length) {
      conditions.push(inArray(workerJobs.status, input.statuses) as any);
    }
    if (input.jobType) {
      conditions.push(eq(workerJobs.jobType, input.jobType));
    }

    return await db
      .select({
        id: workerJobs.id,
        tenantId: workerJobs.tenantId,
        workerId: workerJobs.workerId,
        runtimeType: workerJobs.runtimeType,
        workflowRunId: workerJobs.workflowRunId,
        requestedByUserId: workerJobs.requestedByUserId,
        jobType: workerJobs.jobType,
        status: workerJobs.status,
        statusReason: workerJobs.statusReason,
        resourceProfile: workerJobs.resourceProfile,
        outputJson: workerJobs.outputJson,
        instructionsJson: workerJobs.instructionsJson,
        failureReason: workerJobs.failureReason,
        errorCode: workerJobs.errorCode,
        errorMessage: workerJobs.errorMessage,
        operatorReviewRequired: workerJobs.operatorReviewRequired,
        operatorReviewReason: workerJobs.operatorReviewReason,
        inputJson: workerJobs.inputJson,
        progressJson: workerJobs.progressJson,
        createdAt: workerJobs.createdAt,
        startedAt: workerJobs.startedAt,
        finishedAt: workerJobs.finishedAt,
        worker: {
          id: workers.id,
          displayName: workers.displayName,
          machineName: workers.machineName,
          status: workers.status,
          runtimeType: workers.runtimeType,
          lastSeenAt: workers.lastSeenAt,
        },
      })
      .from(workerJobs)
      .leftJoin(workers, eq(workers.id, workerJobs.workerId))
      .where(and(...conditions))
      .orderBy(desc(workerJobs.createdAt))
      .limit(input.limit)
      .offset(input.offset) as Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>;
  },

  async listUserJobsByIds(input) {
    const jobIds = Array.from(new Set(input.jobIds)).slice(0, MAX_DEPENDENCY_JOBS);
    if (jobIds.length === 0) return [];

    return await db
      .select({
        id: workerJobs.id,
        tenantId: workerJobs.tenantId,
        workerId: workerJobs.workerId,
        runtimeType: workerJobs.runtimeType,
        workflowRunId: workerJobs.workflowRunId,
        requestedByUserId: workerJobs.requestedByUserId,
        jobType: workerJobs.jobType,
        status: workerJobs.status,
        statusReason: workerJobs.statusReason,
        resourceProfile: workerJobs.resourceProfile,
        outputJson: workerJobs.outputJson,
        instructionsJson: workerJobs.instructionsJson,
        failureReason: workerJobs.failureReason,
        errorCode: workerJobs.errorCode,
        errorMessage: workerJobs.errorMessage,
        operatorReviewRequired: workerJobs.operatorReviewRequired,
        operatorReviewReason: workerJobs.operatorReviewReason,
        inputJson: workerJobs.inputJson,
        progressJson: workerJobs.progressJson,
        createdAt: workerJobs.createdAt,
        startedAt: workerJobs.startedAt,
        finishedAt: workerJobs.finishedAt,
        worker: {
          id: workers.id,
          displayName: workers.displayName,
          machineName: workers.machineName,
          status: workers.status,
          runtimeType: workers.runtimeType,
          lastSeenAt: workers.lastSeenAt,
        },
      })
      .from(workerJobs)
      .leftJoin(workers, eq(workers.id, workerJobs.workerId))
      .where(and(
        inArray(workerJobs.id, jobIds),
        eq(workerJobs.tenantId, input.auth.tenantId),
        eq(workerJobs.requestedByUserId, input.auth.userId),
      ))
      .orderBy(desc(workerJobs.createdAt))
      .limit(MAX_DEPENDENCY_JOBS) as Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>;
  },

  async getUserJob(input) {
    const [row] = await db
      .select({
        id: workerJobs.id,
        tenantId: workerJobs.tenantId,
        workerId: workerJobs.workerId,
        runtimeType: workerJobs.runtimeType,
        workflowRunId: workerJobs.workflowRunId,
        requestedByUserId: workerJobs.requestedByUserId,
        jobType: workerJobs.jobType,
        status: workerJobs.status,
        statusReason: workerJobs.statusReason,
        resourceProfile: workerJobs.resourceProfile,
        outputJson: workerJobs.outputJson,
        instructionsJson: workerJobs.instructionsJson,
        failureReason: workerJobs.failureReason,
        errorCode: workerJobs.errorCode,
        errorMessage: workerJobs.errorMessage,
        operatorReviewRequired: workerJobs.operatorReviewRequired,
        operatorReviewReason: workerJobs.operatorReviewReason,
        inputJson: workerJobs.inputJson,
        progressJson: workerJobs.progressJson,
        createdAt: workerJobs.createdAt,
        startedAt: workerJobs.startedAt,
        finishedAt: workerJobs.finishedAt,
        worker: {
          id: workers.id,
          displayName: workers.displayName,
          machineName: workers.machineName,
          status: workers.status,
          runtimeType: workers.runtimeType,
          lastSeenAt: workers.lastSeenAt,
        },
      })
      .from(workerJobs)
      .leftJoin(workers, eq(workers.id, workerJobs.workerId))
      .where(and(
        eq(workerJobs.id, input.jobId),
        eq(workerJobs.tenantId, input.auth.tenantId),
        eq(workerJobs.requestedByUserId, input.auth.userId),
      ))
      .limit(1);

    return (row as (WorkerJobRow & { worker: WorkerSummaryRow | null }) | undefined) ?? null;
  },

  async listEvents(jobIds, limitPerJob = 25) {
    if (jobIds.length === 0) return [];
    const eventScope = inArray(workerJobEvents.workerJobId, jobIds);
    const eventQueryScope = limitPerJob === 1
      ? and(eventScope, notInArray(workerJobEvents.eventType, [
        "RECONCILED",
        "SPEC224_CONTINUATION_RECONCILED",
      ]))
      : eventScope;
    const rows = await db
      .select({
        id: workerJobEvents.id,
        workerJobId: workerJobEvents.workerJobId,
        eventSequence: workerJobEvents.eventSequence,
        eventType: workerJobEvents.eventType,
        payloadJson: workerJobEvents.payloadJson,
        createdAt: workerJobEvents.createdAt,
      })
      .from(workerJobEvents)
      .where(eventQueryScope)
      .orderBy(desc(workerJobEvents.createdAt));

    const countByJob = new Map<string, number>();
    return (rows as EventRow[]).filter((row: EventRow) => {
      const count = countByJob.get(row.workerJobId) ?? 0;
      if (count >= limitPerJob) return false;
      countByJob.set(row.workerJobId, count + 1);
      return true;
    });
  },

  async listArtifacts(jobIds) {
    if (jobIds.length === 0) return [];
    return await db
      .select({
        id: workerArtifacts.id,
        workerJobId: workerArtifacts.workerJobId,
        artifactType: workerArtifacts.artifactType,
        storageRef: workerArtifacts.storageRef,
        metadataJson: workerArtifacts.metadataJson,
        publishedItemId: workerArtifacts.publishedItemId,
        sourceUrl: libraryItems.sourceUrl,
        createdAt: workerArtifacts.createdAt,
      })
      .from(workerArtifacts)
      .leftJoin(libraryItems, eq(workerArtifacts.publishedItemId, libraryItems.id))
      .where(inArray(workerArtifacts.workerJobId, jobIds))
      .orderBy(desc(workerArtifacts.createdAt)) as ArtifactRow[];
  },

  async cancelQueuedJob(input) {
    const [updated] = await db
      .update(workerJobs)
      .set({
        status: "canceled",
        statusReason: "Canceled by requester",
        leaseOwnerToken: null,
        leaseExpiresAt: null,
        finishedAt: new Date(),
      })
      .where(and(
        eq(workerJobs.id, input.jobId),
        eq(workerJobs.tenantId, input.auth.tenantId),
        eq(workerJobs.requestedByUserId, input.auth.userId),
        inArray(workerJobs.status, [
          "queued",
          "claimed",
          "preparing",
          "running",
          "uploading",
          "publishing",
          "indexing",
        ]),
      ))
      .returning();

    return (updated as WorkerJobRowWithInput | undefined) ?? null;
  },
};

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function safeString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function safeBoundedString(value: unknown, maxLength: number): string | undefined {
  const result = safeString(value);
  return result && result.length <= maxLength && !/[\u0000-\u001f\u007f]/.test(result)
    ? result
    : undefined;
}

function safeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function safeInteger(value: unknown, min: number, max: number): number | undefined {
  const result = safeNumber(value);
  return result !== undefined && Number.isInteger(result) && result >= min && result <= max
    ? result
    : undefined;
}

function safePercent(value: unknown): number | undefined {
  const result = safeNumber(value);
  return result === undefined ? undefined : Math.max(0, Math.min(100, result));
}

function safeBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function isHyperframesFinalVideoType(value: unknown): boolean {
  return value === "hyperframes_final_video";
}

function hasValidHyperframesFinalVideoSize(sizeBytes: unknown): boolean {
  const size = safeNumber(sizeBytes);
  return typeof size === "number" && size >= HYPERFRAMES_FINAL_VIDEO_MIN_BYTES;
}

function isVerifiedArtifact(artifact: ArtifactRow): boolean {
  if (isHyperframesFinalVideoType(artifact.artifactType)) {
    const metadata = asRecord(artifact.metadataJson);
    if (!hasValidHyperframesFinalVideoSize(metadata.sizeBytes ?? metadata.size)) {
      return false;
    }
  }
  const metadata = asRecord(artifact.metadataJson);
  const verificationState = safeString(metadata.verificationState ?? metadata.verificationStatus ?? metadata.status);
  return artifact.publishedItemId != null
    || verificationState === "verified"
    || verificationState === "passed"
    || verificationState === "server_verification_passed";
}

function isPublishableRemotionArtifact(artifact: ArtifactRow): boolean {
  if (artifact.publishedItemId != null) return false;
  if (![
    "remotion_render_mp4",
    "vertical_drama_final_video",
  ].includes(artifact.artifactType)) {
    return false;
  }

  const metadata = asRecord(artifact.metadataJson);
  const contentType = safeString(metadata.contentType ?? metadata.mimeType);
  const checksum = safeString(metadata.checksumSha256 ?? metadata.sha256 ?? metadata.contentHash);
  const sizeBytes = safeNumber(metadata.sizeBytes ?? metadata.size);
  return contentType?.startsWith("video/") === true
    && /^[a-f0-9]{64}$/i.test(checksum ?? "")
    && typeof sizeBytes === "number"
    && sizeBytes >= 0;
}

function projectOutputJson(outputJson: unknown): SafeWorkerOutputRef[] {
  const output = asRecord(outputJson);
  const refs = Array.isArray(output.outputRefs)
    ? output.outputRefs
    : Array.isArray(output.artifacts)
      ? output.artifacts
      : Array.isArray(output.publishedArtifacts)
        ? output.publishedArtifacts
        : [];

  return refs.reduce<SafeWorkerOutputRef[]>((items, ref) => {
      const record = asRecord(ref);
      const artifactType = safeString(record.artifactType ?? record.type) ?? "output";
      if (isHyperframesFinalVideoType(artifactType) && !hasValidHyperframesFinalVideoSize(record.sizeBytes ?? record.size)) {
        return items;
      }
      const verificationState = safeString(record.verificationState ?? record.verificationStatus);
      const publishedItemId = safeNumber(record.publishedItemId);
      if (!publishedItemId && verificationState !== "verified" && verificationState !== "passed") {
        return items;
      }
      items.push({
        artifactType,
        publishedItemId: publishedItemId ?? null,
        sourceUrl: safeString(record.sourceUrl ?? record.source_url),
        downloadUrl: safeString(record.downloadUrl),
        contentHash: safeString(record.contentHash ?? record.sha256),
        mimeType: safeString(record.mimeType),
        sizeBytes: safeNumber(record.sizeBytes),
        verificationState,
      });
      return items;
    }, []);
}

function projectArtifact(artifact: ArtifactRow): SafeWorkerOutputRef | null {
  if (!isVerifiedArtifact(artifact)) return null;
  const metadata = asRecord(artifact.metadataJson);
  return {
    artifactId: artifact.id,
    artifactType: artifact.artifactType,
    storageRef: artifact.storageRef,
    publishedItemId: artifact.publishedItemId,
    sourceUrl: safeString(metadata.sourceUrl ?? metadata.source_url ?? artifact.sourceUrl),
    downloadUrl: safeString(metadata.downloadUrl),
    contentHash: safeString(metadata.contentHash ?? metadata.sha256),
    mimeType: safeString(metadata.mimeType ?? metadata.contentType),
    sizeBytes: safeNumber(metadata.sizeBytes ?? metadata.size),
    verificationState: safeString(metadata.verificationState ?? metadata.verificationStatus ?? metadata.status),
    createdAt: artifact.createdAt,
  };
}

function projectEvent(event: EventRow): SafeWorkerJobEvent {
  const payload = asRecord(event.payloadJson);
  return {
    id: event.id,
    eventType: event.eventType,
    sidecarEventType: safeBoundedString(payload.eventType ?? payload.sidecarEventType, 128) ?? null,
    message: safeBoundedString(payload.message ?? payload.safeMessage ?? payload.phaseLabel, 500) ?? null,
    progressPercent: safePercent(payload.progressPercent ?? payload.progress ?? payload.percent) ?? null,
    phase: safeBoundedString(payload.phase ?? payload.stage ?? payload.status, 128) ?? null,
    shotId: safeBoundedString(payload.shotId, 128) ?? null,
    shotIndex: safeInteger(payload.shotIndex, 0, 10_000) ?? null,
    shotTotal: safeInteger(payload.shotTotal, 0, 10_000) ?? null,
    cacheHit: safeBoolean(payload.cacheHit) ?? null,
    errorCode: safeBoundedString(payload.errorCode ?? payload.failureCode ?? payload.code, 128) ?? null,
    rootCause: safeBoundedString(payload.rootCause, 500) ?? null,
    concatMode: safeBoundedString(payload.concatMode, 128) ?? null,
    createdAt: event.createdAt,
  };
}

function projectOrchestration(row: WorkerJobRow): SafeWorkerJobOrchestration {
  const orchestration = asRecord(asRecord(row.inputJson).orchestration);
  if (Object.keys(orchestration).length === 0) {
    return {
      planId: null,
      stepId: null,
      stepIndex: null,
      totalSteps: null,
      dependsOnJobIds: [],
      metadataState: "none",
    };
  }

  const planId = safeBoundedString(orchestration.planId, 128);
  const stepId = safeBoundedString(orchestration.stepId, 128);
  const rawDependencies = orchestration.dependsOnJobIds;
  const dependencies = Array.isArray(rawDependencies)
    ? rawDependencies.map(value => safeBoundedString(value, 128))
    : [];
  const dependenciesValid = rawDependencies === undefined || (
    Array.isArray(rawDependencies) &&
    rawDependencies.length <= MAX_DEPENDENCY_JOBS &&
    dependencies.every(value => value !== undefined)
  );
  const parsedStepIndex = safeInteger(orchestration.stepIndex, 1, 200)
    ?? (stepId?.match(/:step:(\d+)$/)?.[1]
      ? safeInteger(Number(stepId.match(/:step:(\d+)$/)?.[1]), 1, 200)
      : undefined);
  const rawStepIndex = orchestration.stepIndex;
  const stepIndexValid = rawStepIndex === undefined || parsedStepIndex !== undefined;
  const totalSteps = safeInteger(orchestration.totalSteps, 1, 200);
  const totalStepsValid = orchestration.totalSteps === undefined || totalSteps !== undefined;
  const metadataState = planId && stepId && dependenciesValid && stepIndexValid && totalStepsValid
    ? "valid"
    : "degraded";

  return {
    planId: metadataState === "valid" ? planId ?? null : null,
    stepId: metadataState === "valid" ? stepId ?? null : null,
    stepIndex: metadataState === "valid" ? parsedStepIndex ?? null : null,
    totalSteps: metadataState === "valid" ? totalSteps ?? null : null,
    dependsOnJobIds: metadataState === "valid"
      ? dependencies.filter((value): value is string => value !== undefined)
      : [],
    metadataState,
  };
}

function projectProgress(row: WorkerJobRow): {
  progressPercent: number | null;
  progressPhase: string | null;
} {
  const progress = asRecord(row.progressJson);
  const spec224 = asRecord(progress.spec224);
  return {
    progressPercent: safePercent(
      progress.progressPercent ?? progress.progress ?? progress.percent
    ) ?? null,
    progressPhase: safeBoundedString(
      progress.phase ?? progress.stage ?? progress.status ?? spec224.state,
      128
    ) ?? null,
  };
}

function projectWorkerJobPurpose(row: WorkerJobRow): string | null {
  if (row.jobType !== "marketplace.auto_review.execute") return null;
  const input = asRecord(row.inputJson);
  const operation = safeBoundedString(input.operation, 80);
  const shotId = safeInteger(input.shotId, 1, 30);
  const operationId = safeBoundedString(input.operationId, 120);
  if (
    operation === "advance_run" &&
    operationId?.startsWith("staged_provider_poll:")
  ) {
    const targetShotIds = Array.isArray(input.targetShotIds)
      ? input.targetShotIds
          .slice(0, 30)
          .map(value => safeInteger(value, 1, 30))
          .filter((value): value is number => value !== undefined)
      : [];
    const shotLabel = targetShotIds.length > 0
      ? ` · Shot ${Array.from(new Set(targetShotIds)).join(", ")}`
      : "";
    return `ตรวจสถานะงานสื่อเดิมอัตโนมัติ${shotLabel} (ไม่ส่งสร้างซ้ำ)`;
  }
  if (operation === "staged_prompt_generation" && shotId) {
    if (input.stage === "video") {
      return `ตรวจจับบุคคลในภาพและสร้าง Prompt วิดีโอ · Shot ${shotId}`;
    }
    if (input.stage === "image") {
      return `สร้าง Prompt ภาพ · Shot ${shotId}`;
    }
  }
  if (operation === "staged_bulk_generation") {
    const targets = Array.isArray(input.targets)
      ? input.targets.map(asRecord)
      : [];
    const labels = new Set<string>();
    for (const target of targets) {
      if (target.stage === "image" && target.promptOnly === true) {
        labels.add("สร้าง Prompt ภาพ");
      } else if (target.stage === "image" && target.refreshPrompt === true) {
        labels.add("ปรับ Prompt ภาพและส่งสร้างภาพ");
      } else if (target.stage === "image") {
        labels.add("ส่งสร้างภาพจาก Prompt ที่บันทึกไว้");
      } else if (target.stage === "video" && target.promptOnly === true) {
        labels.add("ตรวจจับบุคคลในภาพและสร้าง Prompt วิดีโอ");
      } else if (target.stage === "video" && target.refreshPrompt === true) {
        labels.add("ปรับ Prompt วิดีโอและส่งสร้างวิดีโอ");
      } else if (target.stage === "video") {
        labels.add("ส่งสร้างวิดีโอจาก Prompt ที่บันทึกไว้");
      }
    }
    if (labels.size === 0) return "Marketplace Auto Review · ไม่พบรายการงาน";
    return `${Array.from(labels).join("; ")} · ${targets.length} ช็อต`;
  }
  if (operation === "staged_story_redraft") return "สร้างแผนเรื่อง Auto Review ใหม่";
  if (operation === "draft_quality_qc") return "ตรวจคุณภาพ Draft Auto Review (QC)";
  if (operation === "advance_run") return "ตรวจสถานะและขั้นตอน Auto Review";
  if (operation === "initialize_run" || operation === "initialize_staged_metadata") {
    return "เตรียมข้อมูล Auto Review";
  }
  if (operation === "sequential_image_edit_reconciliation") {
    return shotId ? `ตรวจผลแก้ภาพ Auto Review · Shot ${shotId}` : "ตรวจผลแก้ภาพ Auto Review";
  }
  return null;
}

async function promptRecoveryByJob(
  repo: WorkerJobMonitorRepository,
  jobs: WorkerJobRow[],
  events: Map<string, EventRow[]>,
) {
  const failures = new Map<string, { reason: string; canRetry: boolean }>();
  const candidates = jobs.filter(job => {
    const failed = events.get(job.id)?.find(event => event.eventType === "FAILED");
    const failure = promptJobFailure(job, failed?.payloadJson?.class === "retryable");
    if (!failure?.reason) return false;
    failures.set(job.id, { reason: failure.reason, canRetry: false });
    return failure.canRecover;
  });
  if (!candidates.length || !repo.loadPromptRetryStates) return failures;
  const states = await repo.loadPromptRetryStates(candidates.map(job => job.id));
  for (const job of candidates) {
    const state = states.get(job.id);
    if (!state) continue;
    const block = promptRetryBlock(state, job.inputJson);
    const failure = failures.get(job.id)!;
    failure.canRetry = !block;
    const expected = safeInteger(job.inputJson.expectedShotRevision, 1, Number.MAX_SAFE_INTEGER);
    const latest = safeInteger(state.shot?.revision, 1, Number.MAX_SAFE_INTEGER);
    if (expected && latest && expected !== latest) {
      failure.reason += ` งานนี้ใช้เวอร์ชัน ${expected} ปัจจุบันเป็นเวอร์ชัน ${latest}`;
    }
    if (block) failure.reason += ` ${block}`;
  }
  return failures;
}

function projectJob(
  row: WorkerJobRow & { worker: WorkerSummaryRow | null },
  eventsByJobId: Map<string, EventRow[]>,
  artifactsByJobId: Map<string, ArtifactRow[]>,
  promptFailure?: { reason: string; canRetry: boolean },
): UserWorkerJobSummary {
  const events = (eventsByJobId.get(row.id) ?? [])
    .slice()
    .sort((a, b) => (b.eventSequence ?? Number.MAX_SAFE_INTEGER) - (a.eventSequence ?? Number.MAX_SAFE_INTEGER) || b.createdAt.getTime() - a.createdAt.getTime())
    .map(projectEvent);
  const artifactRefs = (artifactsByJobId.get(row.id) ?? [])
    .map(projectArtifact)
    .filter((ref): ref is SafeWorkerOutputRef => ref != null);
  const rawOutputRefs = [...artifactRefs, ...projectOutputJson(row.outputJson)];
  const outputRefs = Array.from(
    rawOutputRefs.reduce((map, ref) => {
      const key = ref.publishedItemId
        ? `pub:${ref.publishedItemId}`
        : ref.artifactId
          ? `art:${ref.artifactId}`
          : `typ:${ref.artifactType}`;
      if (!map.has(key) || (!map.get(key)!.downloadUrl && ref.downloadUrl)) {
        map.set(key, ref);
      }
      return map;
    }, new Map<string, SafeWorkerOutputRef>()).values()
  );
  const status =
    row.jobType === "hyperframes_final_composite" &&
    row.status === "completed" &&
    outputRefs.length === 0
      ? "failed"
      : row.status;
  const orchestration = projectOrchestration(row);
  const persistedProgress = projectProgress(row);
  // Reconciliation records belong in the timeline, but are not execution
  // progress and must not hide the Runner's latest milestone or failure.
  const latestEvent = events.find(event =>
    event.eventType !== "RECONCILED" && event.eventType !== "SPEC224_CONTINUATION_RECONCILED"
  ) ?? events[0] ?? null;
  const retryPolicy = getUserWorkerJobRetryPolicy(row, {
    hasVerifiedOutput: outputRefs.length > 0,
    hasUnpublishedRemotionArtifact:
      row.jobType === "remotion_render_video"
      && (artifactsByJobId.get(row.id) ?? []).some(isPublishableRemotionArtifact),
    workerId: row.workerId,
    startedAt: row.startedAt,
  });
  const isSuccessful = ["succeeded", "completed"].includes(status);
  const input = asRecord(row.inputJson);
  const spec224Run = asRecord(input.spec224Run);
  const contextLabel = safeBoundedString(spec224Run.goal, 180) ?? null;
  const runMetadata = asRecord(spec224Run.metadata);
  const workspaceMetadata = asRecord(runMetadata.spec224Workspace);
  const manifest = asRecord(input.manifest);
  const manifestBinding = asRecord(manifest.policyBinding);
  const requestedSpecRecord = asRecord(workspaceMetadata.requestedSpec);
  const requestedSpecId = safeBoundedString(requestedSpecRecord.specId, 160);
  const requestedSpecTitle = safeBoundedString(requestedSpecRecord.title, 200);
  const requestedSpec = requestedSpecId && requestedSpecTitle && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(requestedSpecId)
    ? { specId: requestedSpecId, title: requestedSpecTitle }
    : null;
  const specSources = Array.isArray(workspaceMetadata.specSources)
    ? workspaceMetadata.specSources.slice(0, 64).flatMap(source => {
      const record = asRecord(source);
      const specId = safeBoundedString(record.specId, 160);
      const sourcePath = safeBoundedString(record.sourcePath, 512);
      if (!specId || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(specId) || !sourcePath || sourcePath.startsWith("/") || sourcePath.split("/").includes("..")) return [];
      const fileName = sourcePath.split("/").at(-1);
      return fileName ? [{ specId, fileName }] : [];
    })
    : [];
  const goalId = safeBoundedString(spec224Run.goalId, 120) ?? null;
  const runId = safeBoundedString(spec224Run.runId, 128) ?? null;
  const runnerBound = Boolean(safeBoundedString(workspaceMetadata.runnerId ?? manifestBinding.runnerId, 160));
  const workPackageExternalId = safeBoundedString(workspaceMetadata.workPackageExternalId ?? manifest.workPackageId, 96) ?? null;

  return {
    id: row.id,
    jobType: row.jobType,
    purposeLabel: projectWorkerJobPurpose(row),
    contextLabel,
    goalId,
    runId,
    runnerBound,
    requestedSpec,
    specSources,
    workPackageExternalId,
    status: status as UserWorkerJobStatus,
    statusReason: row.statusReason,
    errorCode: (() => {
      if (isSuccessful) return null;
      const code = safeBoundedString(row.errorCode, 160);
      return code && /^[A-Z][A-Z0-9_]{1,159}$/.test(code) ? code : null;
    })(),
    operatorReviewRequired: row.operatorReviewRequired,
    operatorReviewReason: promptFailure?.reason && row.operatorReviewRequired
      ? promptFailure.reason : row.operatorReviewReason,
    failureReason: isSuccessful
      ? null
      : promptFailure?.reason ?? (status === "failed" && !row.failureReason
        ? row.jobType === "hyperframes_final_composite"
          ? "HyperFrames final video verification failed."
          : "งานหยุดก่อนเสร็จ ระบบไม่ได้บันทึกสาเหตุเพิ่มเติม"
        : row.failureReason),
    runtimeType: row.runtimeType,
    resourceProfile: row.resourceProfile,
    workflowRunId: row.workflowRunId,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    progressPercent: latestEvent?.progressPercent ?? persistedProgress.progressPercent,
    progressPhase: latestEvent?.phase ?? persistedProgress.progressPhase,
    orchestration,
    latestEvent,
    worker: row.worker?.id ? row.worker : null,
    outputRefs,
    canCancel: ["pending", "queued", "leased", "running", "waiting_external", "retry_scheduled", "claimed", "preparing", "uploading", "publishing", "indexing"].includes(status),
    canRetry: promptFailure ? promptFailure.canRetry && outputRefs.length === 0 : retryPolicy !== null,
    retryReason: promptFailure
      ? promptFailure.canRetry && outputRefs.length === 0 ? "prompt_recovery" : null
      : retryPolicy?.reason ?? null,
  };
}

function groupByJobId<T extends { workerJobId: string }>(rows: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const items = grouped.get(row.workerJobId) ?? [];
    items.push(row);
    grouped.set(row.workerJobId, items);
  }
  return grouped;
}

function isSuccessfulStatus(status: UserWorkerJobStatus): boolean {
  return status === "completed" || status === "succeeded";
}

function isTerminalStatus(status: UserWorkerJobStatus): boolean {
  return isSuccessfulStatus(status) || ["failed", "cancelled", "canceled", "expired"].includes(status);
}

function compareTaskJobs(a: UserWorkerJobSummary, b: UserWorkerJobSummary): number {
  const aIndex = a.orchestration.stepIndex ?? Number.MAX_SAFE_INTEGER;
  const bIndex = b.orchestration.stepIndex ?? Number.MAX_SAFE_INTEGER;
  return aIndex - bIndex
    || a.createdAt.getTime() - b.createdAt.getTime()
    || a.id.localeCompare(b.id);
}

function taskGroupKey(job: UserWorkerJobSummary): {
  groupId: string;
  groupKind: UserWorkerTaskGroup["groupKind"];
  title: string;
} {
  if (job.orchestration.metadataState === "valid" && job.orchestration.planId) {
    return {
      groupId: `plan:${job.orchestration.planId}`,
      groupKind: "plan",
      title: `Plan ${job.orchestration.planId}`,
    };
  }
  if (job.orchestration.metadataState !== "degraded" && job.workflowRunId) {
    return {
      groupId: `workflow:${job.workflowRunId}`,
      groupKind: "workflow",
      title: `Workflow ${job.workflowRunId}`,
    };
  }
  return {
    groupId: `job:${job.id}`,
    groupKind: "single",
    title: job.jobType,
  };
}

function aggregateTaskStatus(jobs: UserWorkerJobSummary[], totalSteps: number): UserWorkerJobStatus {
  if (jobs.some(job => job.status === "failed")) return "failed";
  if (jobs.some(job => job.status === "expired")) return "expired";
  if (jobs.some(job => ["cancelled", "canceled"].includes(job.status))) return "canceled";

  const activeJobs = jobs.filter(job => !isTerminalStatus(job.status));
  if (activeJobs.length > 0) {
    for (const status of [
      "running", "publishing", "uploading", "indexing", "preparing", "claimed",
      "leased", "waiting_external", "retry_scheduled", "queued", "pending",
    ] as UserWorkerJobStatus[]) {
      if (activeJobs.some(job => job.status === status)) return status;
    }
    return activeJobs[0].status;
  }
  return jobs.length >= totalSteps && jobs.every(job => isSuccessfulStatus(job.status))
    ? "succeeded"
    : "queued";
}

function latestTaskEvent(jobs: UserWorkerJobSummary[]): SafeWorkerJobEvent | null {
  return jobs
    .map(job => job.latestEvent)
    .filter((event): event is SafeWorkerJobEvent => event != null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))[0]
    ?? null;
}

function aggregateTaskProgress(jobs: UserWorkerJobSummary[], totalSteps: number): number | null {
  if (totalSteps <= 0) return null;
  const knownProgress = jobs.reduce((sum, job) => (
    sum + (isSuccessfulStatus(job.status) ? 100 : job.progressPercent ?? 0)
  ), 0);
  return Math.max(0, Math.min(100, Math.round(knownProgress / totalSteps)));
}

/**
 * Pure server-side grouping used by both the task-group query and focused
 * tests. It accepts only already scoped/safe summaries.
 */
export function groupUserWorkerJobs(jobs: UserWorkerJobSummary[]): UserWorkerTaskGroup[] {
  const groups = new Map<string, {
    groupKind: UserWorkerTaskGroup["groupKind"];
    title: string;
    jobs: UserWorkerJobSummary[];
  }>();

  for (const job of jobs) {
    const key = taskGroupKey(job);
    const group = groups.get(key.groupId) ?? {
      groupKind: key.groupKind,
      title: key.title,
      jobs: [],
    };
    group.jobs.push(job);
    groups.set(key.groupId, group);
  }

  return Array.from(groups.entries())
    .map(([groupId, group]) => {
      const orderedJobs = group.jobs.slice().sort(compareTaskJobs);
      const explicitTotal = Math.max(
        ...orderedJobs.map(job => job.orchestration.totalSteps ?? 0),
        0,
      );
      const totalSteps = Math.max(explicitTotal, orderedJobs.length, 1);
      const activeStep = orderedJobs.find(job => !isTerminalStatus(job.status));
      return {
        groupId,
        groupKind: group.groupKind,
        title: group.title,
        status: aggregateTaskStatus(orderedJobs, totalSteps),
        progressPercent: aggregateTaskProgress(orderedJobs, totalSteps),
        completedSteps: orderedJobs.filter(job => isSuccessfulStatus(job.status)).length,
        totalSteps,
        activeStepId: activeStep?.orchestration.stepId ?? activeStep?.id ?? null,
        latestEvent: latestTaskEvent(orderedJobs),
        metadataState: orderedJobs.some(job => job.orchestration.metadataState === "degraded")
          ? "degraded"
          : "clean",
        jobs: orderedJobs,
      } satisfies UserWorkerTaskGroup;
    })
    .sort((a, b) => {
      const aDate = Math.max(...a.jobs.map(job => job.createdAt.getTime()), 0);
      const bDate = Math.max(...b.jobs.map(job => job.createdAt.getTime()), 0);
      return bDate - aDate || a.groupId.localeCompare(b.groupId);
    });
}

async function projectJobRows(
  repo: WorkerJobMonitorRepository,
  jobs: Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>,
  eventLimit = 1,
): Promise<UserWorkerJobSummary[]> {
  const jobIds = jobs.map(job => job.id);
  const [events, artifacts] = await Promise.all([
    repo.listEvents(jobIds, eventLimit),
    repo.listArtifacts(jobIds),
  ]);
  const eventsByJobId = groupByJobId(events);
  const artifactsByJobId = groupByJobId(artifacts);
  const failures = await promptRecoveryByJob(repo, jobs, eventsByJobId);
  return jobs.map(job => projectJob(job, eventsByJobId, artifactsByJobId, failures.get(job.id)));
}

function rowIsInScope(
  row: WorkerJobRow,
  auth: WorkerJobMonitorAuth,
): boolean {
  return row.tenantId === auth.tenantId && row.requestedByUserId === auth.userId;
}

async function resolveDependencyRows(
  repo: WorkerJobMonitorRepository,
  auth: WorkerJobMonitorAuth,
  initialRows: Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>,
): Promise<Array<WorkerJobRow & { worker: WorkerSummaryRow | null }>> {
  if (!repo.listUserJobsByIds) return initialRows;

  const rowsById = new Map(initialRows.map(row => [row.id, row]));
  let pending = Array.from(new Set(initialRows.flatMap(row => projectOrchestration(row).dependsOnJobIds)));
  let rounds = 0;
  while (pending.length > 0 && rounds < 4 && rowsById.size < MAX_TASK_GROUP_SOURCE_JOBS + MAX_DEPENDENCY_JOBS) {
    const dependencyRows = await repo.listUserJobsByIds({
      auth,
      jobIds: pending.slice(0, MAX_DEPENDENCY_JOBS),
    });
    const nextPending: string[] = [];
    for (const row of dependencyRows) {
      if (!rowIsInScope(row, auth) || rowsById.has(row.id)) continue;
      rowsById.set(row.id, row);
      nextPending.push(...projectOrchestration(row).dependsOnJobIds);
    }
    pending = Array.from(new Set(nextPending.filter(id => !rowsById.has(id))));
    rounds += 1;
  }
  return Array.from(rowsById.values());
}

export async function listUserWorkerJobs(
  input: {
    auth: WorkerJobMonitorAuth;
    status?: UserWorkerJobStatus;
    jobType?: string;
    limit?: number;
    offset?: number;
  },
  deps: { repo?: WorkerJobMonitorRepository } = {},
): Promise<{ items: UserWorkerJobSummary[] }> {
  const repo = deps.repo ?? defaultWorkerJobMonitorRepo;
  const jobs = await repo.listUserJobs({
    auth: input.auth,
    statuses: input.status ? [input.status] : undefined,
    ...(input.jobType ? { jobType: input.jobType } : {}),
    limit: input.limit ?? 50,
    offset: input.offset ?? 0,
  });

  return {
    items: await projectJobRows(repo, jobs),
  };
}

export async function listUserWorkerTaskGroups(
  input: {
    auth: WorkerJobMonitorAuth;
    limit?: number;
    offset?: number;
  },
  deps: { repo?: WorkerJobMonitorRepository } = {},
): Promise<UserWorkerTaskGroupsPage> {
  const repo = deps.repo ?? defaultWorkerJobMonitorRepo;
  const limit = Math.max(1, Math.min(input.limit ?? 25, 100));
  const offset = Math.max(0, input.offset ?? 0);
  const sourceLimit = MAX_TASK_GROUP_SOURCE_JOBS + 1;
  const openRows = await repo.listUserJobs({
    auth: input.auth,
    statuses: OPEN_USER_WORKER_JOB_STATUSES,
    limit: sourceLimit,
    offset: 0,
  });
  const sourceTruncated = openRows.length > MAX_TASK_GROUP_SOURCE_JOBS;
  const scopedOpenRows = openRows
    .slice(0, MAX_TASK_GROUP_SOURCE_JOBS)
    .filter(row => rowIsInScope(row, input.auth));
  const allRows = await resolveDependencyRows(repo, input.auth, scopedOpenRows);
  const summaries = await projectJobRows(repo, allRows);
  const openJobIds = new Set(scopedOpenRows.map(row => row.id));
  const allGroups = groupUserWorkerJobs(summaries).filter(group =>
    group.jobs.some(job => openJobIds.has(job.id))
  );
  const end = offset + limit;

  return {
    groups: allGroups.slice(offset, end),
    hasMore: allGroups.length > end,
    nextOffset: end,
    sourceTruncated,
  };
}

export async function getUserWorkerJobDetail(
  input: {
    auth: WorkerJobMonitorAuth;
    jobId: string;
  },
  deps: { repo?: WorkerJobMonitorRepository } = {},
): Promise<UserWorkerJobDetail> {
  const repo = deps.repo ?? defaultWorkerJobMonitorRepo;
  const job = await repo.getUserJob(input);
  if (!job) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Worker job not found" });
  }

  const [events, artifacts] = await Promise.all([
    repo.listEvents([job.id], 100),
    repo.listArtifacts([job.id]),
  ]);
  const eventsByJobId = groupByJobId(events);
  const failures = await promptRecoveryByJob(repo, [job], eventsByJobId);
  const summary = projectJob(job, eventsByJobId, groupByJobId(artifacts), failures.get(job.id));
  return {
    ...summary,
    events: events
      .slice()
      .sort((a, b) => (a.eventSequence ?? Number.MAX_SAFE_INTEGER) - (b.eventSequence ?? Number.MAX_SAFE_INTEGER) || a.createdAt.getTime() - b.createdAt.getTime())
      .map(projectEvent),
  };
}

export async function retryUserWorkerJob(
  input: {
    auth: WorkerJobMonitorAuth;
    jobId: string;
    actionId: string;
  },
  deps: {
    repo?: WorkerJobMonitorRepository;
    controlPlane?: UserWorkerJobControlPlane;
    retryCompletedRemotionJob?: RetryCompletedRemotionJob;
    publishRawArtifacts?: PublishRawWorkerArtifacts;
  } = {},
): Promise<{ retried: true; jobId: string; mode: UserWorkerJobRetryMode }> {
  const repo = deps.repo ?? defaultWorkerJobMonitorRepo;
  const current = await repo.getUserJob(input);
  if (!current || !rowIsInScope(current, input.auth)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Worker job not found" });
  }

  const artifacts = await repo.listArtifacts([current.id]);
  const hasVerifiedOutput =
    artifacts.some(isVerifiedArtifact) || projectOutputJson(current.outputJson).length > 0;
  if (current.status === "failed" && current.jobType === "marketplace.auto_review.execute" &&
      current.inputJson?.operation === "staged_prompt_generation") {
    const events = await repo.listEvents([current.id], 1);
    const recovery = (await promptRecoveryByJob(repo, [current], groupByJobId(events))).get(current.id);
    if (hasVerifiedOutput || !recovery?.canRetry) {
      throw new TRPCError({ code: "CONFLICT", message: "PROMPT_RETRY_REFRESH_REQUIRED" });
    }
    const { marketplaceAutoReviewWorkerInputSchema } = await import("./marketplaceAutoReviewWorkerJob");
    const parsed = marketplaceAutoReviewWorkerInputSchema.safeParse(current.inputJson);
    if (!parsed.success || parsed.data.operation !== "staged_prompt_generation") {
      throw new TRPCError({ code: "CONFLICT", message: "PROMPT_RETRY_REFRESH_REQUIRED" });
    }
    const { generateStagedAutoReviewShotPrompt } = await import("./marketplaceAutoReviewStagedCheckpointRouterService");
    const { runId, shotId, stage, model, instruction, expectedStateDigest, expectedShotRevision } = parsed.data;
    const replacement = await generateStagedAutoReviewShotPrompt({
      runId, shotId, stage, model, instruction, auth: input.auth,
      expectedStateDigest, expectedShotRevision, retryFromQueue: true,
      // Independent clicks on this same failed job must converge on one replacement.
      idempotencyKey: `worker-prompt-retry:${current.id}`,
    });
    if (!("workerJobId" in replacement) || !replacement.workerJobId) {
      throw new TRPCError({ code: "CONFLICT", message: "PROMPT_RETRY_REFRESH_REQUIRED" });
    }
    return { retried: true, jobId: replacement.workerJobId, mode: "prompt_replacement" };
  }
  const hasUnpublishedRemotionArtifact =
    current.jobType === "remotion_render_video"
    && artifacts.some(isPublishableRemotionArtifact);
  const retryPolicy = getUserWorkerJobRetryPolicy(current, {
    hasVerifiedOutput,
    hasUnpublishedRemotionArtifact,
    workerId: current.workerId,
    startedAt: current.startedAt,
  });
  if (!retryPolicy) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "งานนี้ยังไม่อยู่ในสถานะที่ retry จากผู้ใช้ได้",
    });
  }

  if (retryPolicy.mode === "artifact_publication_recovery") {
    const publishRawArtifacts = deps.publishRawArtifacts ?? (async input => {
      const { publishWorkerArtifacts } = await import("./workerArtifactService");
      await publishWorkerArtifacts({
        tenantId: input.tenantId,
        jobId: input.jobId,
        actorUserId: input.userId,
      });
    });
    await publishRawArtifacts({
      tenantId: input.auth.tenantId,
      userId: input.auth.userId,
      jobId: current.id,
    });
    return { retried: true, jobId: current.id, mode: retryPolicy.mode };
  }

  if (retryPolicy.mode === "replacement_job") {
    const retryCompletedRemotionJob = deps.retryCompletedRemotionJob ?? (async input => {
      const { retryRemotionRenderJobFromExisting } = await import("./verticalDramaRemotionRender");
      return retryRemotionRenderJobFromExisting(input);
    });
    const replacement = await retryCompletedRemotionJob({
      job: current as WorkerJob,
      tenantId: input.auth.tenantId,
      userId: input.auth.userId,
      actionId: input.actionId,
    });
    return { retried: true, jobId: replacement.jobId, mode: retryPolicy.mode };
  }

  const controlPlane = deps.controlPlane ?? (
    repo === defaultWorkerJobMonitorRepo ? createJobControlPlane() : undefined
  );
  if (!controlPlane) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Worker job retry control plane is unavailable",
    });
  }

  const scope = {
    tenantId: input.auth.tenantId,
    requestedByUserId: input.auth.userId,
    authorizationScope: "worker_jobs.user_retry",
  };
  const reason = "user_requested_retry";
  const recoveryEvidence = retryPolicy.reason === "cloudflare_bootstrap_receipt"
    ? { disposition: "provider_operation_resolved" as const, knownRuntime: "cloudflare_staging_bootstrap_receipt" as const }
    : retryPolicy.reason === "cloudflare_compile_rejected"
    ? { disposition: "pre_submission_failure" as const, knownRuntime: "cloudflare_staging_compile" as const }
    : retryPolicy.reason === "known_runtime_failure"
    ? {
        disposition: "pre_submission_failure" as const,
        knownRuntime: "remotion_revision_id" as const,
      }
      : retryPolicy.reason === "protection_provider_unavailable"
      ? {
          disposition: "provider_operation_resolved" as const,
          knownRuntime: "content_protection_provider" as const,
        }
      : retryPolicy.reason === "remotion_runtime_repaired"
      ? {
          disposition: "pre_submission_failure" as const,
          knownRuntime: "remotion_worker_runtime_repaired" as const,
        }
      : retryPolicy.reason === "vertical_drama_prestart_timeout"
      ? {
          disposition: "pre_submission_failure" as const,
          knownRuntime: "vertical_drama_character_prompt_prestart_timeout" as const,
        }
      : { disposition: "pre_submission_failure" as const };
  const accepted = retryPolicy.mode === "review_recovery"
    ? await controlPlane.recoverReviewGatedJob(
      input.jobId,
      input.actionId,
      reason,
      recoveryEvidence,
      input.auth.userId,
      scope,
    )
    : await controlPlane.makeRetryDue(
      input.jobId,
      input.actionId,
      input.auth.userId,
      reason,
      scope,
    );

  if (!accepted) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "งานเปลี่ยนสถานะแล้วหรือไม่สามารถ retry ได้ในขณะนี้",
    });
  }

  return { retried: true, jobId: input.jobId, mode: retryPolicy.mode };
}

export async function cancelQueuedUserWorkerJob(
  input: {
    auth: WorkerJobMonitorAuth;
    jobId: string;
  },
  deps: { repo?: WorkerJobMonitorRepository; controlPlane?: Pick<ReturnType<typeof createJobControlPlane>, "cancel"> } = {},
): Promise<{ canceled: true; jobId: string }> {
  const repo = deps.repo ?? defaultWorkerJobMonitorRepo;
  const current = await repo.getUserJob(input);
  const controlPlane = deps.controlPlane ?? (repo === defaultWorkerJobMonitorRepo ? createJobControlPlane() : undefined);
  if (current && controlPlane && [
    "pending", "queued", "retry_scheduled", "leased", "running", "waiting_external",
    "claimed", "preparing", "uploading", "publishing", "indexing",
  ].includes(current.status)) {
    const actionId = `user-cancel:${input.auth.tenantId}:${input.auth.userId}:${input.jobId}`;
    await controlPlane.cancel(
      input.jobId,
      "cancelled_by_request",
      actionId,
      input.auth.userId,
      { tenantId: input.auth.tenantId, requestedByUserId: input.auth.userId },
    );
    const cancelled = await repo.getUserJob(input);
    if (cancelled) await resetCancelledDomainProjection(input, cancelled as WorkerJobRowWithInput);
    return { canceled: true, jobId: input.jobId };
  }
  const updated = await repo.cancelQueuedJob(input);
  if (!updated) {
    const current = await repo.getUserJob(input);
    if (!current) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Worker job not found" });
    }
    throw new TRPCError({
      code: "CONFLICT",
      message: "Only active jobs can be canceled.",
    });
  }

  return finalizeLegacyCancelledJob(input, updated);
}

async function finalizeLegacyCancelledJob(
  input: { auth: WorkerJobMonitorAuth; jobId: string },
  updated: WorkerJobRowWithInput,
): Promise<{ canceled: true; jobId: string }> {
  // Vertical Drama Render Queue plan §4.5 — a canceled
  // `vertical_drama_ffmpeg_assembly` job leaves its linked episode/series
  // state stuck on "pending"/"processing" unless reset here. Best-effort
  // ONLY: any failure in this block must never fail the cancel itself,
  // since the `worker_jobs` row is already terminal at this point. Lazy
  // `await import(...)` for cross-service wiring.
  try {
    const { VERTICAL_DRAMA_FFMPEG_ASSEMBLY_JOB_TYPE, verticalDramaFfmpegAssemblyJobContractSchema } =
      await import("../../shared/workerRuntime");
    if (updated.jobType === VERTICAL_DRAMA_FFMPEG_ASSEMBLY_JOB_TYPE) {
      const { resetVerticalDramaFfmpegAssemblyStateOnCancel } = await import(
        "./verticalDramaFfmpegAssemblyRunner"
      );
      const contract = verticalDramaFfmpegAssemblyJobContractSchema.parse(updated.inputJson);
      await resetVerticalDramaFfmpegAssemblyStateOnCancel(contract);
    }
    if (updated.jobType === "remotion_render_video") {
      const { resetEpisodePreviewStateOnCancel } = await import(
        "./verticalDramaEpisodePreview"
      );
      await resetEpisodePreviewStateOnCancel({
        tenantId: input.auth.tenantId,
        userId: input.auth.userId,
        jobId: updated.id,
        inputJson: updated.inputJson,
      });
    }
  } catch (error) {
    console.error(
      `[workerJobMonitorService] Failed to reset VD state for canceled job ${updated.id}:`,
      error,
    );
  }

  return { canceled: true, jobId: updated.id };
}

async function resetCancelledDomainProjection(
  input: { auth: WorkerJobMonitorAuth; jobId: string },
  updated: WorkerJobRowWithInput,
): Promise<void> {
  if (!updated.inputJson) return;
  try {
    const { VERTICAL_DRAMA_FFMPEG_ASSEMBLY_JOB_TYPE, verticalDramaFfmpegAssemblyJobContractSchema } =
      await import("../../shared/workerRuntime");
    if (updated.jobType === VERTICAL_DRAMA_FFMPEG_ASSEMBLY_JOB_TYPE) {
      const { resetVerticalDramaFfmpegAssemblyStateOnCancel } = await import("./verticalDramaFfmpegAssemblyRunner");
      await resetVerticalDramaFfmpegAssemblyStateOnCancel(verticalDramaFfmpegAssemblyJobContractSchema.parse(updated.inputJson));
    }
    if (updated.jobType === "remotion_render_video") {
      const { resetEpisodePreviewStateOnCancel } = await import("./verticalDramaEpisodePreview");
      await resetEpisodePreviewStateOnCancel({ tenantId: input.auth.tenantId, userId: input.auth.userId, jobId: updated.id, inputJson: updated.inputJson });
    }
  } catch (error) {
    console.error(`[workerJobMonitorService] Failed to reset VD state for canceled job ${updated.id}:`, error);
  }
}
