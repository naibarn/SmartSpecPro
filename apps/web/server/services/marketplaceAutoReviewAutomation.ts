import { selectHybridInsert } from "./marketplaceAutoReviewHybridInsert";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createHash } from "node:crypto";

import { getDb } from "../db";
import {
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
  workerJobs,
} from "../../drizzle/schema";
import { buildProductionStableHash } from "../../shared/mediaProduction";
import {
  StagedSequentialStoryboardMetadataV1Schema,
  type HumanApprovalCheckpointV1,
  type StagedSequentialStoryboardMetadataV1,
  type StagedSequentialStoryboardStateV1,
} from "@shared/marketplaceAutoReview/stagedContracts";
import {
  canManuallyResumeMarketplaceAutoContinuation,
  isMarketplaceAutoContinuationStale,
} from "@shared/marketplaceAutoReview/autoContinuationPresentation";
import { stagedMetadataStateDigest } from "./marketplaceAutoReviewStagedCheckpointOperations";
import { transitionStagedCheckpoint } from "./marketplaceAutoReviewStagedCheckpointService";
import { getCachedPublicAppUrl } from "./appRuntimeConfig";
import { readMarketplacePrivateRenderDraft } from "./marketplaceAutoReviewPrivateRenderDraft";
import {
  getStagedDialogueSpeakerLabels,
  removeStagedMinorDialogueLines,
  type StagedCastMember,
  type StagedStoryArcPlan,
  type StagedStoryConceptOption,
} from "./marketplaceAutoReviewStoryArcPlanner";
import { findConfirmedStagedReviewConcept } from "./marketplaceAutoReviewUsedConcepts";
import {
  approveStagedAutoReviewCheckpoint,
  buildStagedApprovalExpectation,
  detectStagedAutoReviewShotPeople,
  generateStagedAutoReviewShotPrompt,
  redraftStagedAutoReviewPlan,
  startStagedAutoReviewBulkGeneration,
} from "./marketplaceAutoReviewStagedCheckpointRouterService";
import { unresolvedWardrobeReferencePrerequisiteShotId } from "./marketplaceAutoReviewStagedPipelineService";
import { shouldQueueMarketplaceBasicVideo } from "./marketplaceAutoReviewBasicVideo";
import { enqueueMarketplaceAutoReviewWorkerJob, findMarketplaceAutoReviewWorkerJobByIdempotencyKey } from "./marketplaceAutoReviewWorkerJob";
import { removeMarketplaceViewerSideLabels } from "./marketplaceAutoReviewVideoPromptSkillRunner";
import { getStagedProductFidelity } from "@shared/marketplaceAutoReview/stagedProductFidelity";
import {
  recoverMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewStagedShotImages,
  type RecoveredMediaTaskRow,
} from "./marketplaceAutoReviewMediaTaskRecovery";

const ACTIVE_WORKER_STATUSES = [
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "waiting_external",
  "retry_scheduled",
  "uploading",
  "publishing",
  "indexing",
] as const;

const TASK_IN_FLIGHT_STATUSES = new Set([
  "pending",
  "queued",
  "processing",
  "submitted",
  "waiting_external",
  "retry_scheduled",
]);

const AUTO_CONTINUATION_IMAGE_RESULT_RECOVERY_ATTEMPTS = 4;

type AutoContinuationStage =
  | "story_draft"
  | "image_prompts"
  | "images"
  | "speaker_matching"
  | "video_prompts"
  | "video_generation"
  | "complete";

type AutoContinuationStatus = "running" | "paused_error" | "completed";

type AutoContinuation = {
  schemaVersion: 1;
  status: AutoContinuationStatus;
  stage: AutoContinuationStage;
  waitingFor?: "wardrobe_reference_approval";
  waitingShotIds?: number[];
  waitingOnShotIds?: number[];
  planRevision: number;
  imageModel: string;
  promptModel?: string;
  workerJobIds?: Record<string, unknown>;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  failedAt?: string;
  errorCode?: string;
  errorDiagnosticCode?: string;
  safeMessage?: string;
};

type RunRow = typeof marketplaceAutoReviewRuns.$inferSelect;
type SpeakerCastPlan = {
  shots?: Array<{ shotId: number; castInShot?: string[] }>;
};

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function continuationFromRun(run: RunRow): AutoContinuation | null {
  const value = record(
    record(run.metadataJson).stagedPipeline
  ).autoContinuation;
  const continuation = record(value);
  if (
    continuation.schemaVersion !== 1 ||
    !["running", "paused_error", "completed"].includes(
      String(continuation.status)
    ) ||
    ![
      "story_draft",
      "image_prompts",
      "images",
      "speaker_matching",
      "video_prompts",
      "video_generation",
      "complete",
    ].includes(String(continuation.stage))
  ) {
    return null;
  }
  return continuation as AutoContinuation;
}

function continuationKey(
  runId: string,
  revision: number,
  step: string,
  manualResumeAttempt = 0
) {
  const attemptScopedStep =
    manualResumeAttempt > 0
      ? `${step}:manual-resume:${manualResumeAttempt}`
      : step;
  const stepDigest = createHash("sha256")
    .update(attemptScopedStep)
    .digest("hex")
    .slice(0, 32);
  const stepName = step.startsWith("speaker-")
    ? `speaker-${step.split("-")[1]}`
    : step;
  return `mar:${runId}:r${revision}:${stepName}:${stepDigest}`;
}

function isActiveJob(status: unknown): boolean {
  return ACTIVE_WORKER_STATUSES.includes(
    status as (typeof ACTIVE_WORKER_STATUSES)[number]
  );
}

function isFailedJob(status: unknown): boolean {
  return ["failed", "cancelled", "canceled", "expired"].includes(
    String(status)
  );
}

function isSucceededJob(status: unknown): boolean {
  return status === "succeeded" || status === "completed";
}

export function resolveStagedStoryConceptForResume(
  plan: Pick<StagedStoryArcPlan, "conceptOptions" | "selectedConceptId" | "shots">,
  previousFailedSelectionId?: string | null,
): StagedStoryConceptOption | undefined {
  const options = Array.isArray(plan.conceptOptions) ? plan.conceptOptions : [];
  return (
    findConfirmedStagedReviewConcept(plan) ??
    options.find(option => option.conceptId === plan.selectedConceptId) ??
    options.find(option => option.conceptId === text(previousFailedSelectionId)) ??
    options[0]
  );
}

async function previousFailedStorySelectionId(
  db: any,
  input: { runId: string; userId: number; tenantId: string },
): Promise<string | null> {
  const [job] = await db
    .select({
      conceptId: sql<string | null>`${workerJobs.inputJson}->'selectedConcept'->>'conceptId'`,
    })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        eq(workerJobs.status, "failed"),
        sql`${workerJobs.inputJson}->>'runId' = ${input.runId}`,
        sql`${workerJobs.inputJson}->>'operation' = 'staged_story_redraft'`,
      ),
    )
    .orderBy(desc(workerJobs.createdAt))
    .limit(1);
  return text(job?.conceptId) || null;
}

export function nextAutomaticRecoveryAttempt(value: unknown): number | null {
  const previous = Number.isSafeInteger(Number(value)) ? Number(value) : 0;
  return previous < 0 ? 1 : previous < 2 ? previous + 1 : null;
}

function isTransientPromptFailure(job: {
  errorCode?: unknown;
  errorMessage?: unknown;
} | null): boolean {
  const code = text(job?.errorCode).toLowerCase();
  const message = text(job?.errorMessage).toLowerCase();
  if (
    /credit|budget|unauthorized|forbidden|policy|moderation|tenant.*(?:scope|mismatch)/i.test(
      `${code} ${message}`
    )
  ) {
    return false;
  }
  return /MARKETPLACE_IMAGE_PROMPT_GENERATION_FAILED|MARKETPLACE_IMAGE_PROMPT_SKILL_OUTPUT_INCOMPLETE|MARKETPLACE_SINGLE_SHOT_SKILL_(?:OUTPUT_INVALID|INVALID_JSON|EMPTY_OUTPUT)|timeout|timed out|temporar|unavailable|overload|rate.?limit|network|fetch failed|econn(?:reset|refused)|\b(?:408|425|429|5\d\d)\b|provider.*busy|capacity/i.test(
    `${code} ${message}`
  );
}

function automaticPromptRetryDelayMs(attempt: number): number {
  const normalizedAttempt = Number.isSafeInteger(attempt)
    ? Math.max(1, attempt)
    : 1;
  return Math.min(
    30 * 60_000,
    60_000 * 2 ** Math.min(9, normalizedAttempt - 1)
  );
}

export function canAutoResumeContinuation(input: {
  status: unknown;
  errorCode: unknown;
  workerJobIds?: unknown;
}): boolean {
  const attempts = Number(record(input.workerJobIds).automaticRecoveryAttempts ?? 0);
  return (
    input.status === "paused_error" &&
    input.errorCode === "automatic_step_failed" &&
    Number.isSafeInteger(attempts) &&
    attempts < 1
  );
}

async function getJobById(db: any, tenantId: string, jobId: string) {
  if (!jobId) return null;
  const [job] = await db
    .select({
      id: workerJobs.id,
      status: workerJobs.status,
      errorCode: workerJobs.errorCode,
      errorMessage: workerJobs.errorMessage,
      finishedAt: workerJobs.finishedAt,
    })
    .from(workerJobs)
    .where(and(eq(workerJobs.id, jobId), eq(workerJobs.tenantId, tenantId)))
    .limit(1);
  return job ?? null;
}

async function getJobByKey(db: any, tenantId: string, idempotencyKey: string) {
  return findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    idempotencyKey
  );
}

async function updateContinuation(
  db: any,
  input: { runId: string; userId: number; tenantId: string },
  update: (current: AutoContinuation) => Partial<AutoContinuation>,
  options: { allowPaused?: boolean; allowCompleted?: boolean } = {}
): Promise<boolean> {
  const [run] = await db
    .select()
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, input.runId),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
        eq(marketplaceAutoReviewRuns.tenantId, input.tenantId)
      )
    )
    .limit(1);
  if (!run) return false;
  const current = continuationFromRun(run);
  if (
    !current ||
    (current.status !== "running" &&
      !(options.allowPaused && current.status === "paused_error") &&
      !(options.allowCompleted && current.status === "completed"))
  ) {
    return false;
  }
  return saveContinuation(db, run, current, update(current));
}

async function saveContinuation(
  db: any,
  run: RunRow,
  current: AutoContinuation,
  changed: Partial<AutoContinuation>,
  review?: Pick<
    StagedSequentialStoryboardMetadataV1,
    "planReview" | "stagedSequentialStoryboard"
  >
): Promise<boolean> {
  if (!run.tenantId) return false;
  const metadata = record(run.metadataJson);
  const pipeline = record(metadata.stagedPipeline);
  const nextContinuation: AutoContinuation = {
    ...current,
    ...changed,
    workerJobIds: {
      ...record(current.workerJobIds),
      ...record(changed.workerJobIds),
    },
    updatedAt: new Date().toISOString(),
  };
  const [saved] = await db
    .update(marketplaceAutoReviewRuns)
    .set({
      metadataJson: {
        ...metadata,
        ...review,
        stagedPipeline: {
          ...pipeline,
          autoContinuation: nextContinuation,
        },
      },
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, run.id),
        eq(marketplaceAutoReviewRuns.userId, run.userId),
        eq(marketplaceAutoReviewRuns.tenantId, run.tenantId),
        eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
      )
    )
    .returning({ id: marketplaceAutoReviewRuns.id });
  return Boolean(saved);
}

async function completePromptOnlyRun(input: {
  db: any;
  run: RunRow;
  continuation: AutoContinuation;
  auth: { runId: string; userId: number; tenantId: string };
  promptCount: number;
}): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const metadata = record(input.run.metadataJson);
  const pipeline = record(metadata.stagedPipeline);
  const safeMessage = "วิดีโอ Prompt ครบทุกช็อตแล้ว ระบบหยุดก่อนสร้างคลิปตามตัวเลือก";
  const nextContinuation: AutoContinuation = {
    ...input.continuation,
    status: "completed",
    stage: "complete",
    completedAt: nowIso,
    updatedAt: nowIso,
    safeMessage,
    errorCode: undefined,
    errorDiagnosticCode: undefined,
    failedAt: undefined,
  };
  const nextMetadata = {
    ...metadata,
    generateVideo: false,
    videoGenerationMode: "prompts_only",
    stagedPipeline: {
      ...pipeline,
      autoContinuation: nextContinuation,
    },
  };
  const skippedStages = [
    "video_generation",
    "audio_generation",
    "video_edit",
    "render",
    "library_finalize",
  ];
  const persist = async (query: any) => {
    const [saved] = await query
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: nextMetadata,
        resultJson: {
          ...record(input.run.resultJson),
          outputMode: input.run.outputMode,
          videoGenerationMode: "prompts_only",
          promptOnly: true,
          videoPromptsReadyCount: input.promptCount,
          videoClipUrls: [],
        },
        status: "completed",
        currentStage: "video_generation",
        stageIndex: Math.max(Number(input.run.stageIndex) || 0, 7),
        completedAt: now,
        errorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.run.id),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          eq(marketplaceAutoReviewRuns.tenantId, input.auth.tenantId),
          eq(marketplaceAutoReviewRuns.status, input.run.status),
          eq(marketplaceAutoReviewRuns.updatedAt, input.run.updatedAt)
        )
      )
      .returning({ id: marketplaceAutoReviewRuns.id });
    if (!saved) return false;
    await query
      .update(marketplaceAutoReviewStages)
      .set({
        status: "skipped",
        outputJson: {
          statusDetail: {
            state: "skipped",
            severity: "info",
            reasonCodes: [],
            safeMessage,
            userActionRequired: false,
            retryable: false,
          },
        },
        completedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(marketplaceAutoReviewStages.runId, input.run.id),
          inArray(marketplaceAutoReviewStages.stageKey, skippedStages)
        )
      )
      .returning({ id: marketplaceAutoReviewStages.id });
    return true;
  };

  if (typeof input.db.transaction === "function") {
    await input.db.transaction((tx: any) => persist(tx));
  } else {
    await persist(input.db);
  }
}

async function pauseContinuation(
  db: any,
  input: { runId: string; userId: number; tenantId: string },
  errorCode: string,
  errorDiagnosticCode?: string
) {
  await updateContinuation(db, input, () => ({
    status: "paused_error",
    errorCode: /^[A-Za-z0-9_]{1,80}$/.test(errorCode)
      ? errorCode
      : "automatic_step_failed",
    errorDiagnosticCode:
      errorDiagnosticCode && /^[A-Za-z0-9_]{2,96}$/.test(errorDiagnosticCode)
        ? errorDiagnosticCode
        : undefined,
    failedAt: new Date().toISOString(),
  }));
}

function safeAutomationDiagnosticCode(error: unknown): string {
  const errorRecord = record(error);
  const message = text(errorRecord.message);
  const messageCode = /^(staged_[a-z0-9_]+|automatic_[a-z0-9_]+|(?:MARKETPLACE|STAGED|JOB)_[A-Z0-9_]+)(?=[:\s]|$)/.exec(
    message
  )?.[1];
  if (messageCode) return messageCode;

  const errorCode = text(errorRecord.code);
  if (/^[A-Za-z0-9_]{2,96}$/.test(errorCode)) return errorCode;

  const name = text(errorRecord.name);
  return /^[A-Za-z][A-Za-z0-9_]{1,95}$/.test(name)
    ? name
    : "unclassified_error";
}

/** Resume an opted-in staged continuation from its persisted checkpoint. */
export async function resumeStagedAutoReviewAutomation(input: {
  runId: string;
  expectedStateDigest: string;
  expectedContinuationUpdatedAt: string;
  userId: number;
  tenantId: string;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const tenantId = input.tenantId.trim();
  if (!tenantId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "STAGED_TENANT_CONTEXT_REQUIRED",
    });
  }
  const [run] = await db
    .select()
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, input.runId),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
        eq(marketplaceAutoReviewRuns.tenantId, tenantId)
      )
    )
    .limit(1);
  if (!run) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Auto review run not found",
    });
  }
  const metadata = record(run.metadataJson);
  if (metadata.planningArchitecture !== "staged_two_skill_v2") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_auto_continuation_not_available",
    });
  }
  if (!StagedSequentialStoryboardMetadataV1Schema.safeParse(metadata).success) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_unavailable",
    });
  }
  if (stagedMetadataStateDigest(metadata) !== input.expectedStateDigest) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  let resumeMetadata = metadata;
  const initialPipeline = record(metadata.stagedPipeline);
  const initialContinuation = record(initialPipeline.autoContinuation);
  if (initialContinuation.stage === "images") {
    const storyboard = record(metadata.stagedSequentialStoryboard);
    const shots = Array.isArray(storyboard.shots) ? storyboard.shots : [];
    const checkpoints = Array.isArray(storyboard.reviewCheckpoints)
      ? storyboard.reviewCheckpoints
      : [];
    const tasks = record(initialPipeline.tasks);
    const taskIds = shots.flatMap(shotValue => {
      const shot = record(shotValue);
      const shotId = Number(shot.shotId);
      if (!Number.isSafeInteger(shotId) || shotId <= 0) return [];
      const hasActiveResult = checkpoints.some(checkpointValue => {
        const checkpoint = record(checkpointValue);
        return (
          checkpoint.kind === "image_result" &&
          Number(checkpoint.shotId) === shotId &&
          checkpoint.state !== "superseded"
        );
      });
      const taskId = text(record(tasks[`image:${shotId}`]).taskId);
      return !hasActiveResult && taskId ? [taskId] : [];
    });
    if (taskIds.length > 0) {
      const taskResult = await db.execute(sql`
        SELECT id, task_id, media_type, status, model, result_url, created_at, completed_at, parameters
        FROM media_tasks
        WHERE user_id = ${run.userId}
          AND tenant_id IS NOT DISTINCT FROM ${run.tenantId}
          AND id::text IN (${sql.join(
            taskIds.map(taskId => sql`${taskId}`),
            sql`, `
          )})
          AND media_type = 'image'
          AND (
            parameters->>'__auto_review_run_id' = ${run.id}
            OR parameters->'extra_params'->>'__auto_review_run_id' = ${run.id}
            OR parameters->'extraParams'->>'__auto_review_run_id' = ${run.id}
          )
      `);
      const taskResultRecord = record(taskResult);
      const taskRows = (
        Array.isArray(taskResult)
          ? taskResult
          : Array.isArray(taskResultRecord.rows)
            ? taskResultRecord.rows
            : []
      ) as RecoveredMediaTaskRow[];
      const recoveredRefs = recoverMarketplaceAutoReviewImageTaskRefs(
        run.id,
        taskRows
      );
      const recoveredMetadata = recoverMarketplaceAutoReviewStagedShotImages(
        metadata,
        recoveredRefs
      );
      if (
        StagedSequentialStoryboardMetadataV1Schema.safeParse(recoveredMetadata)
          .success
      ) {
        resumeMetadata = recoveredMetadata;
      }
    }
  }
  const pipeline = record(resumeMetadata.stagedPipeline);
  const continuation = record(pipeline.autoContinuation);
  const staleRunningContinuation = isMarketplaceAutoContinuationStale({
    status: continuation.status,
    updatedAt: continuation.updatedAt,
  });
  if (
    (continuation.status !== "paused_error" && !staleRunningContinuation) ||
    typeof continuation.stage !== "string"
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_auto_continuation_not_resumable",
    });
  }
  if (continuation.updatedAt !== input.expectedContinuationUpdatedAt) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  if (
    !canManuallyResumeMarketplaceAutoContinuation({
      stage: continuation.stage,
      errorCode: staleRunningContinuation
        ? "automatic_step_stalled"
        : continuation.errorCode,
    })
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_auto_continuation_not_resumable",
    });
  }
  if (["completed", "cancelled", "canceled"].includes(String(run.status))) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_auto_continuation_parent_run_terminal",
    });
  }
  const activeWorkerJob = await db
    .select({ id: workerJobs.id })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        inArray(workerJobs.status, [...ACTIVE_WORKER_STATUSES] as any),
        sql`${workerJobs.inputJson}->>'runId' = ${run.id}`
      )
    )
    .limit(1);
  if (activeWorkerJob.length > 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "staged_auto_continuation_worker_active",
    });
  }

  const previousAttempt = Number(
    record(continuation.workerJobIds).manualResumeAttempts ?? 0
  );
  if (!Number.isSafeInteger(previousAttempt) || previousAttempt < 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_auto_continuation_state_invalid",
    });
  }
  const nextAttempt = previousAttempt + 1;
  const now = new Date();
  const nowIso = now.toISOString();
  // Resuming the automation is not approval of generated images. Each
  // image_result checkpoint must be explicitly accepted or regenerated from
  // its own review controls before the continuation can use it.
  const resumedWorkerJobIds = { ...record(continuation.workerJobIds) };
  delete resumedWorkerJobIds.acceptedImageResultsByShot;
  if (continuation.stage === "images") {
    resumedWorkerJobIds.images = null;
    resumedWorkerJobIds.imageResultRecoveryAttempts = 0;
  }
  if (
    continuation.stage === "speaker_matching" &&
    continuation.errorCode === "speaker_matching_failed"
  ) {
    const plan = record(pipeline.plan);
    const cast = Array.isArray(plan.cast) ? plan.cast as StagedCastMember[] : [];
    const storyboard = record(metadata.stagedSequentialStoryboard);
    const shots = Array.isArray(storyboard.shots) ? storyboard.shots : [];
    const stagedPlan = plan as unknown as SpeakerCastPlan;
    const checkpoints = Array.isArray(storyboard.reviewCheckpoints)
      ? storyboard.reviewCheckpoints
      : [];
    const warnings = {
      ...record(resumedWorkerJobIds.speakerMatchWarningsByShot),
    };
    for (const shot of shots) {
      if (
        selectHybridInsert(metadata, shot.shotId) ||
        completeSpeakerBindings(shot, cast, stagedPlan) ||
        !imageResultApproved(shot, checkpoints)
      ) continue;
      const castInShot = castInShotForShot(shot, stagedPlan);
      if (dialogueSpeakers(shot.dialogue, cast, castInShot).length > 0) {
        // A deterministic speaker is available from the selected cast. Retry
        // visual matching instead of deferring this shot without attempting it.
        delete warnings[String(shot.shotId)];
        continue;
      }
      const warning = createDeferredSpeakerMatchWarning({
        metadata,
        shot,
        cast,
        planRevision: Number(continuation.planRevision),
        recordedAt: nowIso,
      });
      if (warning) warnings[String(shot.shotId)] = warning;
    }
    if (Object.keys(warnings).length > 0) {
      resumedWorkerJobIds.speakerMatchWarningsByShot = warnings;
    }
  }
  const nextContinuation = {
    ...continuation,
    status: "running",
    errorCode: undefined,
    errorDiagnosticCode: undefined,
    failedAt: undefined,
    updatedAt: nowIso,
    workerJobIds: {
      ...resumedWorkerJobIds,
      manualResumeAttempts: nextAttempt,
    },
  };
  const nextMetadata = {
    ...resumeMetadata,
    stagedPipeline: {
      ...pipeline,
      autoContinuation: nextContinuation,
    },
  };
  const [resumed] = await db
    .update(marketplaceAutoReviewRuns)
    .set({
      status: run.status === "failed" ? "running" : run.status,
      errorMessage: run.status === "failed" ? null : run.errorMessage,
      completedAt: run.status === "failed" ? null : run.completedAt,
      metadataJson: nextMetadata as Record<string, any>,
      updatedAt: now,
    })
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, run.id),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
        eq(marketplaceAutoReviewRuns.tenantId, tenantId),
        eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
      )
    )
    .returning({ id: marketplaceAutoReviewRuns.id });
  if (!resumed) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }

  await reconcileStagedAutoReviewAutomation({
    db,
    runId: run.id,
    userId: input.userId,
    tenantId,
  });
  const [latestRun] = await db
    .select()
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, run.id),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
        eq(marketplaceAutoReviewRuns.tenantId, tenantId)
      )
    )
    .limit(1);
  const latestContinuation = latestRun
    ? continuationFromRun(latestRun)
    : null;
  if (latestContinuation?.status === "paused_error") {
    if (
      latestContinuation.stage === "images" &&
      latestContinuation.errorCode === "image_results_incomplete"
    ) {
      return {
        runId: run.id,
        status: "awaiting_user_review" as const,
        stage: "images" as const,
        manualResumeAttempt: nextAttempt,
      };
    }
    if (
      latestContinuation.stage === "story_draft" &&
      [
        "story_draft_job_missing",
        "story_draft_failed",
        "story_draft_incomplete",
      ].includes(String(latestContinuation.errorCode)) &&
      latestRun
    ) {
      const latestMetadata = record(latestRun.metadataJson);
      const latestPipeline = record(latestMetadata.stagedPipeline);
      const stagedPlan = record(latestPipeline.plan) as unknown as StagedStoryArcPlan;
      const previousSelectionId = await previousFailedStorySelectionId(db, {
        runId: run.id,
        userId: input.userId,
        tenantId,
      });
      const selectedConcept = resolveStagedStoryConceptForResume(
        stagedPlan,
        previousSelectionId,
      );
      if (!selectedConcept) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "staged_story_concept_selection_required",
        });
      }
      const latestReferenceAnchors = record(latestMetadata.referenceAnchors);
      const retry = await redraftStagedAutoReviewPlan({
        runId: run.id,
        expectedStateDigest: stagedMetadataStateDigest(latestMetadata),
        idempotencyKey: continuationKey(
          run.id,
          latestContinuation.planRevision,
          "story-draft-recovery",
          nextAttempt
        ),
        ...(text(latestReferenceAnchors.storyPlanningModel)
          ? { model: text(latestReferenceAnchors.storyPlanningModel) }
          : {}),
        selectedConcept: selectedConcept as StagedStoryConceptOption,
        autoContinuation: {
          imageModel: continuation.imageModel,
          ...(continuation.promptModel
            ? { promptModel: continuation.promptModel }
            : {}),
        },
        auth: { userId: input.userId, tenantId },
      });
      return {
        runId: run.id,
        status: "resumed" as const,
        stage: "story_draft" as const,
        manualResumeAttempt: nextAttempt,
        workerJobId: retry.workerJobId,
      };
    }
    const diagnosticCode =
      latestContinuation.errorDiagnosticCode ??
      latestContinuation.errorCode ??
      "unclassified_error";
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `staged_auto_continuation_resume_failed:${diagnosticCode}`,
    });
  }
  return {
    runId: run.id,
    status: "resumed" as const,
    stage: continuation.stage,
    manualResumeAttempt: nextAttempt,
  };
}

function allPromptsReady(
  shots: Array<Record<string, any>>,
  checkpoints: Array<Record<string, any>>,
  stage: "image" | "video"
): boolean {
  return (
    shots.length > 0 &&
    shots.every(shot => isPromptReady(shot, checkpoints, stage))
  );
}

export function isPromptReady(
  shot: Record<string, any>,
  checkpoints: Array<Record<string, any>>,
  stage: "image" | "video"
): boolean {
  const kind = stage === "image" ? "image_prompt" : "video_prompt";
  const promptKey = stage === "image" ? "imagePrompt" : "videoPrompt";
  const hashKey = stage === "image" ? "imagePromptHash" : "videoPromptHash";
  const promptHash = text(shot[hashKey]);
  const hasMatchingApprovedCheckpoint = checkpoints.some(
    item =>
      item.kind === kind &&
      Number(item.shotId) === Number(shot.shotId) &&
      item.state === "approved" &&
      item.contentHash === promptHash
  );
  return Boolean(
    text(shot[promptKey]) && promptHash && hasMatchingApprovedCheckpoint
  );
}

function canAutomaticallyRetryPrompt(
  shot: Record<string, any>,
  checkpoints: Array<Record<string, any>>,
  stage: "image" | "video"
): boolean {
  const kind = stage === "image" ? "image_prompt" : "video_prompt";
  const latestCheckpoint = checkpoints
    .filter(
      item =>
        item.kind === kind &&
        Number(item.shotId) === Number(shot.shotId) &&
        item.state !== "superseded"
    )
    .reduce<Record<string, any> | null>(
      (latest, item) =>
        !latest || Number(item.revision) > Number(latest.revision)
          ? item
          : latest,
      null
    );
  // An explicit human review decision must remain a boundary for auto mode.
  return !latestCheckpoint || !["awaiting", "rejected"].includes(String(latestCheckpoint.state));
}

function dialogueSpeakers(
  dialogue: unknown,
  cast: StagedCastMember[],
  castInShot?: readonly string[] | null
): string[] {
  return getStagedDialogueSpeakerLabels(dialogue, cast, castInShot);
}

function castInShotForShot(
  shot: Record<string, any>,
  plan: SpeakerCastPlan
): readonly string[] | undefined {
  if (Array.isArray(shot.castInShot)) return shot.castInShot;
  const plannedShot = plan.shots?.find(
    candidate => candidate.shotId === Number(shot.shotId)
  );
  return Array.isArray(plannedShot?.castInShot)
    ? plannedShot.castInShot
    : undefined;
}

function completeSpeakerBindings(
  shot: Record<string, any>,
  cast: StagedCastMember[],
  plan?: SpeakerCastPlan
): boolean {
  const safeDialogue = removeStagedMinorDialogueLines(text(shot.dialogue), cast);
  if (!safeDialogue.trim()) return true;
  const speakers = dialogueSpeakers(
    safeDialogue,
    cast,
    plan ? castInShotForShot(shot, plan) : shot.castInShot
  );
  if (speakers.length === 0) return false;
  const bindings = record(shot.speakerVisualBindings);
  const values = speakers.map(speaker => text(bindings[speaker]));
  return Boolean(
    shot.speakerVisualBindingsImageHash === shot.imageArtifactHash &&
    values.every(Boolean) &&
    new Set(values).size === values.length
  );
}

function speakerMatchWarningSourceHash(input: {
  shot: Record<string, any>;
  cast: StagedCastMember[];
  planRevision: number;
}): string {
  const imageArtifactHash = text(input.shot.imageArtifactHash);
  const dialogue = removeStagedMinorDialogueLines(
    text(input.shot.dialogue),
    input.cast
  );
  return buildProductionStableHash({
    kind: "marketplace-auto-review-speaker-match-warning-v1",
    planRevision: input.planRevision,
    imageArtifactHash,
    dialogue,
  });
}

function createDeferredSpeakerMatchWarning(input: {
  metadata: Record<string, any>;
  shot: Record<string, any>;
  cast: StagedCastMember[];
  planRevision: number;
  recordedAt?: string;
}): Record<string, unknown> | null {
  const shotId = Number(input.shot.shotId);
  const imageArtifactHash = text(input.shot.imageArtifactHash);
  const safeDialogue = removeStagedMinorDialogueLines(
    text(input.shot.dialogue),
    input.cast
  );
  if (
    !Number.isInteger(shotId) ||
    !imageArtifactHash ||
    !safeDialogue.trim()
  ) return null;

  const promptGeneration = record(
    record(record(input.metadata).stagedPipeline).promptGeneration
  );
  const detection = record(promptGeneration[`person_detection:${shotId}`]);
  const recordedIssue = detection.sourceImageHash === imageArtifactHash
    ? text(detection.speakerVisualMatchIssue)
    : "";
  const issue = ["ambiguous_match", "attribution_unavailable"].includes(recordedIssue)
    ? recordedIssue
    : "attribution_unavailable";

  return {
    code: "speaker_match_pending_review",
    reason: issue,
    imageArtifactHash,
    planRevision: input.planRevision,
    sourceHash: speakerMatchWarningSourceHash(input),
    recordedAt: input.recordedAt ?? new Date().toISOString(),
  };
}

export function createDeferredSpeakerMatchWarningForTest(input: {
  metadata: Record<string, any>;
  shot: Record<string, any>;
  cast: StagedCastMember[];
  planRevision: number;
}) {
  return createDeferredSpeakerMatchWarning(input);
}

function hasCurrentDeferredSpeakerMatchWarning(input: {
  automation: AutoContinuation;
  shot: Record<string, any>;
  cast: StagedCastMember[];
}): boolean {
  const warning = record(
    record(input.automation.workerJobIds).speakerMatchWarningsByShot
  )[String(input.shot.shotId)];
  return Boolean(
    warning &&
    warning.code === "speaker_match_pending_review" &&
    warning.imageArtifactHash === text(input.shot.imageArtifactHash) &&
    Number(warning.planRevision) === input.automation.planRevision &&
    warning.sourceHash === speakerMatchWarningSourceHash({
      shot: input.shot,
      cast: input.cast,
      planRevision: input.automation.planRevision,
    })
  );
}

function imageResultApproved(
  shot: Record<string, any>,
  checkpoints: Array<Record<string, any>>
): boolean {
  const checkpoint = checkpoints.find(
    item =>
      item.kind === "image_result" &&
      Number(item.shotId) === Number(shot.shotId) &&
      item.state === "approved"
  );
  return Boolean(
    text(shot.imageArtifactHash) &&
    text(shot.imageArtifactUrl) &&
    checkpoint?.contentHash === shot.imageArtifactHash
  );
}

function unresolvedWardrobeImageReferences(input: {
  metadata: StagedSequentialStoryboardMetadataV1 & Record<string, any>;
  plan: StagedStoryArcPlan;
  shots: Array<Record<string, any>>;
}) {
  const waitingShotIds: number[] = [];
  const waitingOnShotIds = new Set<number>();
  const missingShotIds = new Set(
    input.shots
      .map(shot => Number(shot.shotId))
      .filter(shotId => Number.isInteger(shotId) && shotId > 0)
  );
  for (const shot of input.shots) {
    const shotId = Number(shot.shotId);
    if (!Number.isInteger(shotId) || shotId < 1) continue;
    const prerequisiteShotId = unresolvedWardrobeReferencePrerequisiteShotId({
      metadata: input.metadata,
      plan: input.plan,
      shotId,
    });
    if (prerequisiteShotId === null) continue;
    waitingShotIds.push(shotId);
    if (!missingShotIds.has(prerequisiteShotId)) {
      waitingOnShotIds.add(prerequisiteShotId);
    }
  }
  return {
    waitingShotIds: waitingShotIds.sort((left, right) => left - right),
    waitingOnShotIds: [...waitingOnShotIds].sort((left, right) => left - right),
  };
}

function approveAutomaticResult(
  checkpoint: HumanApprovalCheckpointV1,
  referenceManifestHash: string | null,
  userId: number,
  approvedAt: string
): HumanApprovalCheckpointV1 | null {
  const model = checkpoint.approvedModel;
  const provider = checkpoint.approvedProvider;
  if (
    !model ||
    !provider ||
    checkpoint.approvedSafetyVerdict !== "passed" ||
    !referenceManifestHash ||
    checkpoint.approvedReferenceManifestHash !== referenceManifestHash ||
    checkpoint.estimatedCredits !== 0
  ) {
    return null;
  }
  if (checkpoint.state === "approved") {
    return checkpoint.approvedHash === checkpoint.contentHash ? checkpoint : null;
  }
  const result = transitionStagedCheckpoint(checkpoint, {
    type: "approve",
    userId,
    approvedAt,
    expected: {
      revision: checkpoint.revision,
      contentHash: checkpoint.contentHash,
      model,
      provider,
      safetyVerdict: checkpoint.approvedSafetyVerdict,
      referenceManifestHash,
      estimatedCredits: 0,
    },
  });
  return result.ok ? result.checkpoint : null;
}

function prepareAutomaticImageResults(
  storyboard: StagedSequentialStoryboardStateV1,
  userId: number,
  approvedAt: string
): StagedSequentialStoryboardStateV1 | null {
  if (!storyboard.shots.length) return null;
  const reviewCheckpoints = [...storyboard.reviewCheckpoints];
  const shots: StagedSequentialStoryboardStateV1["shots"] = [];
  for (const shot of storyboard.shots) {
    const checkpoint = reviewCheckpoints
      .filter(item =>
        item.kind === "image_result" &&
        item.shotId === shot.shotId &&
        item.state !== "superseded"
      )
      .sort((a, b) => b.revision - a.revision)[0];
    const contentHash = text(shot.imageArtifactHash);
    if (!contentHash || !text(shot.imageArtifactUrl) || checkpoint?.contentHash !== contentHash) {
      return null;
    }
    // Auto-continuation is the user's explicit instruction to finish the video.
    // Approve this exact generated artifact only after its hash, URL, model,
    // provider, safety verdict, and reference manifest all match.
    const approved = approveAutomaticResult(
      checkpoint, storyboard.referenceManifestHash, userId, approvedAt
    );
    if (!approved) return null;
    const fidelity = getStagedProductFidelity(shot);
    reviewCheckpoints[reviewCheckpoints.indexOf(checkpoint)] =
      fidelity?.verdict === "mismatch"
        ? {
            ...approved,
            autoApprovalWarning: {
              code: "product_fidelity_mismatch",
              reason: fidelity.reason,
              imageArtifactHash: contentHash,
            },
          }
        : approved;
    shots.push(shot.state === "image_result_awaiting"
      ? { ...shot, state: "image_result_approved" }
      : shot);
  }
  return { ...storyboard, shots, reviewCheckpoints };
}

async function hasActiveAdvanceJob(
  db: any,
  tenantId: string,
  runId: string
): Promise<boolean> {
  const jobs = await db
    .select({ status: workerJobs.status })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        sql`${workerJobs.inputJson}->>'runId' = ${runId}`,
        sql`${workerJobs.inputJson}->>'operation' = ${"advance_run"}`
      )
    )
    .orderBy(desc(workerJobs.createdAt))
    .limit(12);
  return jobs.some(job => isActiveJob(job.status));
}

async function hasActiveStagedBulkGeneration(
  db: any,
  tenantId: string,
  runId: string
): Promise<boolean> {
  const jobs = await db
    .select({ id: workerJobs.id })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        inArray(workerJobs.status, [...ACTIVE_WORKER_STATUSES] as any),
        sql`${workerJobs.inputJson}->>'runId' = ${runId}`,
        sql`${workerJobs.inputJson}->>'operation' = 'staged_bulk_generation'`
      )
    )
    .limit(1);
  return jobs.length > 0;
}

async function hasActivePersonDetection(
  db: any,
  tenantId: string,
  runId: string,
  shotId: number
): Promise<boolean> {
  const jobs = await db
    .select({ inputJson: workerJobs.inputJson, status: workerJobs.status })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        sql`${workerJobs.inputJson}->>'runId' = ${runId}`,
        sql`${workerJobs.inputJson}->>'operation' = ${"staged_person_detection"}`
      )
    )
    .orderBy(desc(workerJobs.createdAt))
    .limit(32);
  return jobs.some(
    job =>
      Number(
        record(record(job.inputJson).operationInput ?? job.inputJson).shotId
      ) === shotId && isActiveJob(job.status)
  );
}

function imageTaskStates(
  metadata: Record<string, any>,
  shots: Array<Record<string, any>>
) {
  const tasks = record(record(metadata.stagedPipeline).tasks);
  return shots.map(shot => ({
    shot,
    task: record(tasks[`image:${shot.shotId}`]),
  }));
}

export function missingApprovedVideoPromptShots(
  shots: Array<Record<string, any>>,
  checkpoints: Array<Record<string, any>>
): Array<Record<string, any>> {
  return shots.filter(shot => {
    if (!imageResultApproved(shot, checkpoints)) return false;
    const promptCheckpoint = checkpoints.find(
      item =>
        item.kind === "video_prompt" &&
        Number(item.shotId) === Number(shot.shotId) &&
        item.state === "approved"
    );
    return !(
      text(shot.videoPrompt) &&
      text(shot.videoPromptHash) &&
      promptCheckpoint?.contentHash === shot.videoPromptHash
    );
  });
}

function isFullyUnattributedDialogue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const lines = value
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  return (
    lines.length > 0 &&
    lines.every(line => !/^([^:\n]{1,100}):\s*(.+)$/.test(line))
  );
}

async function recoverVideoPromptsWithViewerSideLabels(input: {
  db: any;
  run: RunRow;
  auth: { userId: number; tenantId: string };
  automation: AutoContinuation;
  metadata: StagedSequentialStoryboardMetadataV1;
  failedJobsByShot: Record<string, Record<string, any>>;
}) {
  const { db, run, auth, automation, metadata } = input;
  const { planRevision, shots, reviewCheckpoints } = metadata.stagedSequentialStoryboard;
  if (planRevision !== automation.planRevision) return;
  if (allPromptsReady(shots, reviewCheckpoints, "video")) {
    await saveContinuation(db, run, automation, {
      status: "running",
      stage: "video_generation",
      errorCode: undefined,
      errorDiagnosticCode: undefined,
      failedAt: undefined,
    });
    return;
  }

  const pipeline = record(record(run.metadataJson).stagedPipeline);
  const promptGeneration = record(pipeline.promptGeneration);
  const plan = record(pipeline.plan);
  const videoPromptJobs = { ...record(record(automation.workerJobIds).videoPromptsByShot) };
  let recovered = false;
  for (const shot of missingApprovedVideoPromptShots(shots, reviewCheckpoints)) {
    const shotId = Number(shot.shotId);
    const previousJob = input.failedJobsByShot[String(shotId)];
    if (!previousJob) continue;

    const detection = record(promptGeneration[`person_detection:${shotId}`]);
    const hasViewerSideLabels =
      detection.sourceImageHash === shot.imageArtifactHash &&
      Array.isArray(detection.detectedPeople) &&
      detection.detectedPeople.some(person => {
        const appearance = text(person?.appearance);
        return removeMarketplaceViewerSideLabels(appearance) !== appearance;
      });
    const isViewerSideFailure =
      previousJob.errorMessage ===
        `MARKETPLACE_VIDEO_PROMPT_SKILL_OUTPUT_INCOMPLETE:shot-${shotId}` &&
      hasViewerSideLabels;
    const safeDialogue = removeStagedMinorDialogueLines(
      text(shot.dialogue),
      Array.isArray(plan.cast) ? plan.cast : []
    );
    const isDialogueFailure =
      previousJob.errorMessage ===
        "MARKETPLACE_VIDEO_PROMPT_APPROVED_DIALOGUE_INVALID" &&
      isFullyUnattributedDialogue(safeDialogue);
    if (!isViewerSideFailure && !isDialogueFailure) continue;

    // Use one stable recovery job per exact image and failure type. A failed
    // recovery job is never enqueued again on the periodic reconciler.
    const key = continuationKey(
      run.id,
      planRevision,
      `video-prompt-${isDialogueFailure ? "dialogue" : "viewer-side"}-recovery-${shotId}-${shot.imageArtifactHash}`
    );
    const existing = await getJobByKey(db, auth.tenantId, key);
    if (existing && !isActiveJob(existing.status)) continue;
    let workerJobId = existing?.id;
    if (!workerJobId) {
      const result = await generateStagedAutoReviewShotPrompt({
        runId: run.id,
        shotId,
        stage: "video",
        expectedStateDigest: stagedMetadataStateDigest(metadata),
        idempotencyKey: key,
        auth,
        runtime: { publicUrl: getCachedPublicAppUrl() },
        ...(automation.promptModel ? { model: automation.promptModel } : {}),
      });
      if ("workerJobId" in result) workerJobId = result.workerJobId;
    }
    if (!workerJobId) continue;
    videoPromptJobs[shotId] = workerJobId;
    recovered = true;
  }
  if (recovered) {
    await saveContinuation(db, run, automation, {
      status: "running",
      errorCode: undefined,
      errorDiagnosticCode: undefined,
      failedAt: undefined,
      workerJobIds: { videoPromptsByShot: videoPromptJobs },
    });
  }
}

export function getCompletedContinuationRecoveryStage(input: {
  shots: Array<Record<string, any>>;
  checkpoints: Array<Record<string, any>>;
  cast: StagedCastMember[];
}): "speaker_matching" | "video_prompts" | null {
  return missingApprovedVideoPromptShots(input.shots, input.checkpoints).length
    ? "video_prompts"
    : null;
}

export function canRebaseCompletedContinuationPlan(input: {
  completedRecoveryAttempts: unknown;
  planMismatchRecoveryAttempts: unknown;
  allImagesApproved: boolean;
}): boolean {
  return (
    Number(input.completedRecoveryAttempts) === 1 &&
    Number(input.planMismatchRecoveryAttempts ?? 0) < 1 &&
    input.allImagesApproved
  );
}

/**
 * Advance the opt-in Auto Review continuation by one durable checkpoint.
 * Each expensive action uses the existing worker_jobs admission and a stable
 * idempotency key; the periodic Auto Review recovery job resumes waiting runs.
 */
export async function reconcileStagedAutoReviewAutomation(input: {
  runId: string;
  userId: number;
  tenantId: string;
  db?: any;
}): Promise<void> {
  const db = input.db ?? (await getDb());
  if (!db) return;
  const [run] = await db
    .select()
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, input.runId),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
        eq(marketplaceAutoReviewRuns.tenantId, input.tenantId)
      )
    )
    .limit(1);
  if (!run) return;
  const automation = continuationFromRun(run);
  if (!automation) return;
  const persisted = record(run.metadataJson);
  const parsedForWardrobeWait =
    StagedSequentialStoryboardMetadataV1Schema.safeParse(persisted);
  if (
    automation.stage === "images" &&
    parsedForWardrobeWait.success
  ) {
    const stagedMetadata = parsedForWardrobeWait.data;
    const storyboardShots = stagedMetadata.stagedSequentialStoryboard.shots as Array<
      Record<string, any>
    >;
    const missingImageShots = storyboardShots.filter(
      shot => !text(shot.imageArtifactHash) || !text(shot.imageArtifactUrl)
    );
    const rawPlan = record(record(persisted.stagedPipeline).plan);
    const plan = {
      ...rawPlan,
      cast: Array.isArray(rawPlan.cast) ? rawPlan.cast : [],
      shots: Array.isArray(rawPlan.shots) ? rawPlan.shots : [],
    } as unknown as StagedStoryArcPlan;
    const wardrobeWait = unresolvedWardrobeImageReferences({
      metadata: stagedMetadata as StagedSequentialStoryboardMetadataV1 &
        Record<string, any>,
      plan,
      shots: missingImageShots,
    });
    const missingImageTaskStates = imageTaskStates(persisted, missingImageShots);
    const hasImageTaskInFlight = missingImageTaskStates.some(({ task }) =>
      TASK_IN_FLIGHT_STATUSES.has(text(task.status))
    );
    const allMissingImagesWaitForWardrobeApproval =
      missingImageShots.length > 0 &&
      wardrobeWait.waitingShotIds.length === missingImageShots.length &&
      !hasImageTaskInFlight;
    const waitingStateIsCurrent =
      automation.status === "running" &&
      automation.waitingFor === "wardrobe_reference_approval" &&
      automation.errorCode === undefined &&
      automation.errorDiagnosticCode === undefined &&
      JSON.stringify(automation.waitingShotIds ?? []) ===
        JSON.stringify(wardrobeWait.waitingShotIds) &&
      JSON.stringify(automation.waitingOnShotIds ?? []) ===
        JSON.stringify(wardrobeWait.waitingOnShotIds) &&
      record(automation.workerJobIds).images === null &&
      Number(
        record(automation.workerJobIds).imageResultRecoveryAttempts ?? 0
      ) === 0;
    const isWaitingForWardrobeApproval =
      automation.waitingFor === "wardrobe_reference_approval";
    const isLegacyNoTaskImageFailure =
      automation.status === "paused_error" &&
      automation.errorCode === "image_generation_failed" &&
      wardrobeWait.waitingShotIds.length > 0 &&
      !hasImageTaskInFlight;

    if (
      allMissingImagesWaitForWardrobeApproval &&
      (automation.status === "running" ||
        isWaitingForWardrobeApproval ||
        isLegacyNoTaskImageFailure)
    ) {
      if (waitingStateIsCurrent) return;
      await updateContinuation(
        db,
        input,
        () => ({
          status: "running",
          stage: "images",
          waitingFor: "wardrobe_reference_approval",
          waitingShotIds: wardrobeWait.waitingShotIds,
          waitingOnShotIds: wardrobeWait.waitingOnShotIds,
          errorCode: undefined,
          errorDiagnosticCode: undefined,
          failedAt: undefined,
          workerJobIds: {
            images: null,
            imageResultRecoveryAttempts: 0,
          },
        }),
        { allowPaused: automation.status === "paused_error" }
      );
      return;
    }

    if (
      isWaitingForWardrobeApproval &&
      wardrobeWait.waitingShotIds.length > 0 &&
      hasImageTaskInFlight
    ) {
      // Keep waiting while an already-submitted image is being reconciled.
      // The provider poller runs independently and will wake this continuation
      // after the result has been saved and its review checkpoint is approved.
      await updateContinuation(db, input, () => ({
        waitingShotIds: wardrobeWait.waitingShotIds,
        waitingOnShotIds: wardrobeWait.waitingOnShotIds,
      }));
      return;
    }

    const canWakeAfterWardrobeApproval =
      (isWaitingForWardrobeApproval || isLegacyNoTaskImageFailure) &&
      !hasImageTaskInFlight &&
      (wardrobeWait.waitingShotIds.length === 0 ||
        wardrobeWait.waitingShotIds.length < missingImageShots.length);
    if (canWakeAfterWardrobeApproval) {
      const nextDispatchEpoch =
        Number(record(automation.workerJobIds).imageDispatchEpoch ?? 0) + 1;
      // Keep this wake-up in memory until the image result or retry is saved.
      // Persisting it first advances the run's optimistic-concurrency version,
      // so the subsequent save based on `run` would silently fail its CAS.
      automation.status = "running";
      automation.waitingFor = undefined;
      automation.waitingShotIds = undefined;
      automation.waitingOnShotIds = undefined;
      automation.errorCode = undefined;
      automation.failedAt = undefined;
      automation.workerJobIds = {
        ...record(automation.workerJobIds),
        images: null,
        imageResultRecoveryAttempts: 0,
        imageDispatchEpoch: nextDispatchEpoch,
      };
    }
  }
  if (automation.status === "running" && automation.stage === "video_generation") {
    const draft = readMarketplacePrivateRenderDraft(
      persisted.privateRenderDraft,
      text(run.renderJobId ?? persisted.renderJobId)
    );
    const result = record(run.resultJson);
    if (
      run.status === "completed" &&
      Boolean(draft?.outputUrl || text(persisted.renderUrl) || text(result.outputUrl))
    ) {
      await updateContinuation(db, input, () => ({
        status: "completed",
        stage: "complete",
        completedAt: new Date().toISOString(),
        errorCode: undefined,
        errorDiagnosticCode: undefined,
        failedAt: undefined,
      }));
      return;
    }
  }
  const hasSubmittedMedia = Object.values(record(record(persisted.stagedPipeline).tasks))
    .some(task => ["pending", "processing", "submitted", "waiting_external"].includes(text(record(task).status)));
  if (persisted.generateVideo === true && !hasSubmittedMedia && shouldQueueMarketplaceBasicVideo({
    enabled: persisted.allowBasicVideoFallback,
    runStatus: run.status,
    outputMode: run.outputMode,
    continuationStatus: automation.status,
    continuationStage: automation.stage,
    renderJobId: run.renderJobId ?? persisted.renderJobId,
  })) {
    const idempotencyKey = continuationKey(input.runId, automation.planRevision, "basic-video-fallback");
    if (!await getJobByKey(db, input.tenantId, idempotencyKey)) {
      await enqueueMarketplaceAutoReviewWorkerJob({
        ...input,
        idempotencyKey,
        operation: {
          operation: "advance_run",
          runId: input.runId,
          operationId: "basic_video_fallback",
        },
        priority: 50,
      });
      return;
    }
  }
  const storedManualResumeAttempts = Number(
    record(automation.workerJobIds).manualResumeAttempts ?? 0
  );
  const manualResumeAttempt =
    Number.isSafeInteger(storedManualResumeAttempts) &&
    storedManualResumeAttempts > 0
      ? storedManualResumeAttempts
      : 0;
  const previousImageJobId = text(record(automation.workerJobIds).images);
  const previousImageJob =
    automation.status === "paused_error" &&
    automation.stage === "images" &&
    automation.errorCode === "image_generation_failed" &&
    previousImageJobId
      ? await getJobById(db, input.tenantId, previousImageJobId)
      : null;
  const pausedAtProductReferenceSelection = Boolean(
    previousImageJob?.status === "failed" &&
    previousImageJob.errorMessage ===
      "staged_product_reference_selection_required" &&
    Number(
      record(automation.workerJobIds)
        .productReferenceSelectionRecoveryAttempts ?? 0
    ) < 1
  );
  const pausedAtImageResults =
    automation.status === "paused_error" &&
    automation.stage === "images" &&
    ["image_results_incomplete", "image_generation_failed"].includes(
      String(automation.errorCode)
    );
  const pausedAtVideoPrompts =
    automation.status === "paused_error" &&
    automation.stage === "video_prompts" &&
    automation.errorCode === "video_prompt_generation_failed";
  const rawStoryboard = record(persisted.stagedSequentialStoryboard);
  const rawPromptShots = Array.isArray(rawStoryboard.shots)
    ? rawStoryboard.shots as Array<Record<string, any>>
    : [];
  const rawPromptCheckpoints = Array.isArray(rawStoryboard.reviewCheckpoints)
    ? rawStoryboard.reviewCheckpoints as Array<Record<string, any>>
    : [];
  const imagePromptRecoveryAttempts = record(
    record(automation.workerJobIds).imagePromptRecoveryAttemptsByShot
  );
  let pausedAtRecoverableImagePrompts =
    automation.status === "paused_error" &&
    automation.stage === "image_prompts" &&
    allPromptsReady(rawPromptShots, rawPromptCheckpoints, "image");
  if (
    automation.status === "paused_error" &&
    automation.stage === "image_prompts" &&
    !pausedAtRecoverableImagePrompts
  ) {
    const imagePromptJobsByShot = record(
      record(automation.workerJobIds).imagePromptsByShot
    );
    for (const shot of rawPromptShots) {
      const shotId = Number(shot.shotId);
      if (
        isPromptReady(shot, rawPromptCheckpoints, "image") ||
        !canAutomaticallyRetryPrompt(shot, rawPromptCheckpoints, "image")
      ) {
        continue;
      }
      const previousJob = await getJobById(
        db,
        input.tenantId,
        text(imagePromptJobsByShot[String(shotId)])
      );
      const attempts = imagePromptRecoveryAttempts[String(shotId)] ?? 0;
      if (
        nextAutomaticRecoveryAttempt(attempts) !== null ||
        isTransientPromptFailure(previousJob)
      ) {
        pausedAtRecoverableImagePrompts = true;
        break;
      }
    }
  }
  if (automation.status !== "running") {
    if (automation.status === "completed") {
      // Completed continuations can be reopened only for an active parent run,
      // with one bounded repair attempt. The scheduler also filters parent
      // run status, while this CAS protects concurrent edits.
    } else if (
      !pausedAtImageResults &&
      !pausedAtVideoPrompts &&
      !pausedAtRecoverableImagePrompts &&
      !pausedAtProductReferenceSelection &&
      !canAutoResumeContinuation(automation) &&
      !(
        automation.status === "paused_error" &&
        automation.errorCode === "automatic_plan_changed" &&
        Number(record(automation.workerJobIds).completedRecoveryAttempts) === 1 &&
        Number(record(automation.workerJobIds).planMismatchRecoveryAttempts ?? 0) < 1
      )
    ) return;
  }

  const rawMetadata = record(run.metadataJson);
  const parsed =
    StagedSequentialStoryboardMetadataV1Schema.safeParse(rawMetadata);
  if (!parsed.success) {
    if (automation.status === "completed") return;
    await pauseContinuation(db, input, "staged_metadata_unavailable");
    return;
  }
  const metadata = parsed.data;
  const pipeline = record(rawMetadata.stagedPipeline);
  const plan = record(pipeline.plan);
  const shots = metadata.stagedSequentialStoryboard.shots as Array<
    Record<string, any>
  >;
  const checkpoints = metadata.stagedSequentialStoryboard
    .reviewCheckpoints as Array<Record<string, any>>;

  if (
    automation.status === "running" &&
    ["speaker_matching", "video_prompts"].includes(automation.stage)
  ) {
    const storyboard = prepareAutomaticImageResults(
      metadata.stagedSequentialStoryboard,
      run.userId,
      new Date().toISOString()
    );
    if (
      storyboard &&
      buildProductionStableHash(storyboard) !==
        buildProductionStableHash(metadata.stagedSequentialStoryboard)
    ) {
      await saveContinuation(db, run, automation, {}, {
        stagedSequentialStoryboard: storyboard,
      });
      return;
    }
  }

  if (pausedAtVideoPrompts) {
    const videoPromptJobsByShot = record(
      record(automation.workerJobIds).videoPromptsByShot
    );
    const failedJobsByShot: Record<string, Record<string, any>> = {};
    for (const shot of missingApprovedVideoPromptShots(shots, checkpoints)) {
      const previousJob = await getJobById(
        db,
        input.tenantId,
        text(videoPromptJobsByShot[String(shot.shotId)])
      );
      if (previousJob?.status === "failed") {
        failedJobsByShot[String(shot.shotId)] = previousJob;
      }
    }
    const stalePromptJob = Object.values(failedJobsByShot).some(
      job => job.errorMessage === "staged_state_drift"
    );
    if (stalePromptJob) {
      if (await hasActiveStagedBulkGeneration(db, input.tenantId, input.runId)) {
        return;
      }
      await updateContinuation(
        db,
        input,
        () => ({
          status: "running",
          errorCode: undefined,
          errorDiagnosticCode: undefined,
          failedAt: undefined,
        }),
        { allowPaused: true }
      );
      return;
    }
    await recoverVideoPromptsWithViewerSideLabels({
      db,
      run,
      auth: { userId: input.userId, tenantId: input.tenantId },
      automation,
      metadata,
      failedJobsByShot,
    });
    return;
  }

  if (
    automation.stage === "images" &&
    (automation.status === "running" ||
      pausedAtImageResults ||
      pausedAtProductReferenceSelection)
  ) {
    const currentStoryboard = metadata.stagedSequentialStoryboard;
    const revision = currentStoryboard.planRevision;
    // A user-authored story edit preserves the start frames. Only adopt that
    // exact next revision, and only when every frame still matches its result.
    const userEdit =
      pausedAtImageResults &&
      revision === automation.planRevision + 1 &&
      plan.planRevision === revision &&
      plan.storyPlanHash === currentStoryboard.storyPlanHash &&
      metadata.planReview.planRevision === revision
        ? currentStoryboard.reviewCheckpoints.find(item =>
            item.kind === "story_plan" &&
            item.revision === revision &&
            item.contentHash === currentStoryboard.storyPlanHash &&
            item.approvedModel === "user-edit" &&
            item.approvedProvider === "user" &&
            item.state !== "superseded"
          )
        : undefined;
    if (revision === automation.planRevision || userEdit) {
      const imageWorkInFlight = imageTaskStates(rawMetadata, shots).some(({ task }) =>
        TASK_IN_FLIGHT_STATUSES.has(text(task.status))
      );
      const approvedAt = new Date().toISOString();
      const storyboard = imageWorkInFlight ? null : prepareAutomaticImageResults(
        currentStoryboard,
        run.userId,
        approvedAt
      );
      if (storyboard) {
        let planReview = metadata.planReview;
        if (userEdit) {
          const approvedEdit = approveAutomaticResult(
            userEdit, storyboard.referenceManifestHash, run.userId, approvedAt
          );
          if (!approvedEdit) return;
          storyboard.reviewCheckpoints[storyboard.reviewCheckpoints.indexOf(userEdit)] =
            approvedEdit;
          storyboard.storyPlanStatus = "approved";
          planReview = { ...planReview, status: "approved", approvedRevision: revision };
        }
        await saveContinuation(db, run, automation, {
          status: "running",
          stage: "video_prompts",
          planRevision: revision,
          errorCode: undefined,
          errorDiagnosticCode: undefined,
          failedAt: undefined,
        }, { planReview, stagedSequentialStoryboard: storyboard });
        return;
      }
    }
  }
  if (pausedAtImageResults) return;

  if (
    automation.status === "paused_error" &&
    automation.errorCode === "automatic_plan_changed"
  ) {
    const cast = Array.isArray(plan.cast) ? plan.cast : [];
    const allImagesApproved =
      shots.length > 0 && shots.every(shot => imageResultApproved(shot, checkpoints));
    const recoveryStage = getCompletedContinuationRecoveryStage({
      shots,
      checkpoints,
      cast,
    });
    if (!canRebaseCompletedContinuationPlan({
      completedRecoveryAttempts: record(automation.workerJobIds).completedRecoveryAttempts,
      planMismatchRecoveryAttempts: record(automation.workerJobIds).planMismatchRecoveryAttempts,
      allImagesApproved,
    }) || !recoveryStage) return;
    const currentPlanRevision = metadata.stagedSequentialStoryboard.planRevision;
    const resumed = await updateContinuation(
      db,
      input,
      () => ({
        status: "running",
        stage: recoveryStage,
        planRevision: currentPlanRevision,
        errorCode: undefined,
        errorDiagnosticCode: undefined,
        failedAt: undefined,
        workerJobIds: { planMismatchRecoveryAttempts: 1 },
      }),
      { allowPaused: true }
    );
    if (!resumed) return;
    automation.status = "running";
    automation.stage = recoveryStage;
    automation.planRevision = currentPlanRevision;
    automation.workerJobIds = {
      ...record(automation.workerJobIds),
      planMismatchRecoveryAttempts: 1,
    };
  }

  if (automation.status === "completed") {
    if (!["queued", "running", "waiting_provider"].includes(run.status)) {
      return;
    }
    const recoveryAttempts = Number(
      record(automation.workerJobIds).completedRecoveryAttempts ?? 0
    );
    const recoveryStage = getCompletedContinuationRecoveryStage({
      shots,
      checkpoints,
      cast: Array.isArray(plan.cast) ? plan.cast : [],
    });
    if (recoveryAttempts >= 1 || !recoveryStage) return;
    const reopened = await updateContinuation(
      db,
      input,
      current => ({
        status: "running",
        stage: recoveryStage,
        planRevision: metadata.stagedSequentialStoryboard.planRevision,
        completedAt: undefined,
        errorCode: undefined,
        errorDiagnosticCode: undefined,
        workerJobIds: {
          completedRecoveryAttempts: recoveryAttempts + 1,
        },
      }),
      { allowCompleted: true }
    );
    if (!reopened) return;
    automation.status = "running";
    automation.stage = recoveryStage;
    automation.planRevision = metadata.stagedSequentialStoryboard.planRevision;
    automation.workerJobIds = {
      ...record(automation.workerJobIds),
      completedRecoveryAttempts: recoveryAttempts + 1,
    };
  } else if (automation.status !== "running") {
    const recoveryAttempts =
      Number(record(automation.workerJobIds).automaticRecoveryAttempts ?? 0) + 1;
    const resumed = await updateContinuation(
      db,
      input,
      () => ({
        status: "running",
        errorCode: undefined,
        errorDiagnosticCode: undefined,
        failedAt: undefined,
        workerJobIds: { automaticRecoveryAttempts: recoveryAttempts },
      }),
      { allowPaused: true }
    );
    if (!resumed) return;
    automation.status = "running";
  }

  if (
    automation.stage !== "story_draft" &&
    metadata.stagedSequentialStoryboard.planRevision !== automation.planRevision
  ) {
    await pauseContinuation(db, input, "automatic_plan_changed");
    return;
  }

  try {
    if (automation.stage === "story_draft") {
      const storyJobId = text(record(automation.workerJobIds).storyDraft);
      const storyJob = await getJobById(db, input.tenantId, storyJobId);
      if (!storyJob) {
        await pauseContinuation(db, input, "story_draft_job_missing");
        return;
      }
      if (isActiveJob(storyJob.status)) return;
      if (isFailedJob(storyJob.status)) {
        await pauseContinuation(db, input, "story_draft_failed");
        return;
      }
      if (!isSucceededJob(storyJob.status)) return;
      if (
        shots.length === 0 ||
        !text(plan.selectedConceptId) ||
        !Array.isArray(plan.shots) ||
        shots.length !== plan.shots.length
      ) {
        await pauseContinuation(db, input, "story_draft_incomplete");
        return;
      }
      const storyCheckpoint = checkpoints.find(
        item => item.kind === "story_plan"
      );
      if (!storyCheckpoint) {
        await pauseContinuation(db, input, "story_checkpoint_missing");
        return;
      }
      if (storyCheckpoint.state === "awaiting") {
        const model = text(storyCheckpoint.approvedModel);
        const provider = text(storyCheckpoint.approvedProvider);
        const safetyVerdict = text(storyCheckpoint.approvedSafetyVerdict);
        const referenceManifestHash = text(
          storyCheckpoint.approvedReferenceManifestHash
        );
        const estimatedCredits = Number(storyCheckpoint.estimatedCredits);
        if (
          !model ||
          !provider ||
          !safetyVerdict ||
          !referenceManifestHash ||
          !Number.isFinite(estimatedCredits)
        ) {
          await pauseContinuation(db, input, "story_approval_data_missing");
          return;
        }
        await approveStagedAutoReviewCheckpoint({
          runId: input.runId,
          checkpointId: String(storyCheckpoint.checkpointId),
          expectedStateDigest: stagedMetadataStateDigest(metadata),
          idempotencyKey: continuationKey(
            input.runId,
            automation.planRevision,
            "approve-story"
          ),
          expected: buildStagedApprovalExpectation({
            revision: Number(storyCheckpoint.revision),
            contentHash: String(storyCheckpoint.contentHash),
            model,
            provider,
            safetyVerdict,
            referenceManifestHash,
            estimatedCredits,
          }),
          auth: { userId: input.userId, tenantId: input.tenantId },
        });
      } else if (storyCheckpoint.state !== "approved") {
        await pauseContinuation(db, input, "story_checkpoint_not_approvable");
        return;
      }
      await updateContinuation(db, input, () => ({ stage: "image_prompts" }));
      return;
    }

    if (automation.stage === "image_prompts") {
      if (allPromptsReady(shots, checkpoints, "image")) {
        await updateContinuation(
          db,
          input,
          () => ({
            status: "running",
            stage: "images",
            errorCode: undefined,
            errorDiagnosticCode: undefined,
            failedAt: undefined,
          }),
          { allowPaused: true }
        );
        return;
      }
      const missingShots = shots.filter(
        shot => !isPromptReady(shot, checkpoints, "image")
      );
      const imagePromptJobsByShot = {
        ...record(record(automation.workerJobIds).imagePromptsByShot),
      };
      const nextImagePromptRecoveryAttempts = {
        ...imagePromptRecoveryAttempts,
      };
      const legacyBulkPromptJobId = text(
        record(automation.workerJobIds).imagePrompts
      );
      const legacyBulkPromptJob = legacyBulkPromptJobId
        ? await getJobById(db, input.tenantId, legacyBulkPromptJobId)
        : null;
      let latestPromptJobId = "";

      for (const [index, shot] of missingShots.entries()) {
        const shotId = Number(shot.shotId);
        if (!canAutomaticallyRetryPrompt(shot, checkpoints, "image")) {
          await pauseContinuation(
            db,
            input,
            "image_prompt_review_required",
            "image_prompt_checkpoint_requires_user_review"
          );
          return;
        }
        const shotRevision = Number.isSafeInteger(Number(shot.revision))
          ? Number(shot.revision)
          : automation.planRevision;
        const baseKey = continuationKey(
          input.runId,
          automation.planRevision,
          `image-prompt-${shotId}-r${shotRevision}`,
          manualResumeAttempt
        );
        const previousJobId =
          text(imagePromptJobsByShot[String(shotId)]) ||
          (index === 0 ? legacyBulkPromptJobId : "");
        const previousJob = previousJobId
          ? previousJobId === legacyBulkPromptJobId
            ? legacyBulkPromptJob
            : await getJobById(db, input.tenantId, previousJobId)
          : null;
        if (previousJob && isActiveJob(previousJob.status)) continue;

        let key = baseKey;
        if (previousJob) {
          // A successful job without its prompt checkpoint is suspicious during
          // automatic recovery. An explicit user resume gets a new idempotency
          // key and may regenerate only the missing shot prompt.
          if (isSucceededJob(previousJob.status) && manualResumeAttempt === 0) {
            await pauseContinuation(
              db,
              input,
              "image_prompts_incomplete",
              "image_prompt_checkpoint_missing"
            );
            return;
          }
          const completedRecoveryAttempts = Number(
            nextImagePromptRecoveryAttempts[String(shotId)] ?? 0
          );
          let retryAttempt = isTransientPromptFailure(previousJob)
            ? completedRecoveryAttempts + 1
            : nextAutomaticRecoveryAttempt(completedRecoveryAttempts);
          let retryJob: Awaited<ReturnType<typeof getJobByKey>> | null = null;
          let lastFailedJob = previousJob;
          while (retryAttempt !== null) {
            key = continuationKey(
              input.runId,
              automation.planRevision,
              `image-prompt-retry-${shotId}-r${shotRevision}-${retryAttempt}`,
              manualResumeAttempt
            );
            retryJob = await getJobByKey(db, input.tenantId, key);
            if (!retryJob || isActiveJob(retryJob.status)) break;
            if (isSucceededJob(retryJob.status) && manualResumeAttempt === 0) {
              await pauseContinuation(
                db,
                input,
                "image_prompts_incomplete",
                "image_prompt_checkpoint_missing"
              );
              return;
            }
            lastFailedJob = retryJob;
            retryAttempt = isTransientPromptFailure(lastFailedJob)
              ? retryAttempt + 1
              : nextAutomaticRecoveryAttempt(retryAttempt);
          }
          if (retryAttempt === null) {
            await pauseContinuation(
              db,
              input,
              "image_prompt_generation_failed",
              safeAutomationDiagnosticCode({
                message: lastFailedJob?.errorMessage,
              })
            );
            return;
          }
          if (lastFailedJob?.finishedAt) {
            const retryAfter =
              lastFailedJob.finishedAt.getTime() +
              automaticPromptRetryDelayMs(retryAttempt);
            if (Date.now() < retryAfter) {
              await updateContinuation(
                db,
                input,
                () => ({
                  status: "running",
                  errorCode: undefined,
                  errorDiagnosticCode: undefined,
                  failedAt: undefined,
                }),
                { allowPaused: true }
              );
              return;
            }
          }
          nextImagePromptRecoveryAttempts[String(shotId)] = retryAttempt;
        }

        const result = await generateStagedAutoReviewShotPrompt({
          runId: input.runId,
          shotId,
          stage: "image",
          expectedStateDigest: stagedMetadataStateDigest(metadata),
          idempotencyKey: key,
          auth: { userId: input.userId, tenantId: input.tenantId },
          runtime: { publicUrl: getCachedPublicAppUrl() },
          ...(automation.promptModel ? { model: automation.promptModel } : {}),
        });
        const workerJobId = "workerJobId" in result ? result.workerJobId : null;
        if (workerJobId) {
          imagePromptJobsByShot[String(shotId)] = workerJobId;
          latestPromptJobId = workerJobId;
        }
      }

      await updateContinuation(
        db,
        input,
        current => ({
          status: "running",
          errorCode: undefined,
          errorDiagnosticCode: undefined,
          failedAt: undefined,
          workerJobIds: {
            imagePromptsByShot: imagePromptJobsByShot,
            imagePromptRecoveryAttemptsByShot:
              nextImagePromptRecoveryAttempts,
            ...(latestPromptJobId ? { imagePrompts: latestPromptJobId } : {}),
          },
        }),
        { allowPaused: true }
      );
      return;
    }

    if (automation.stage === "images") {
      if (pausedAtProductReferenceSelection) {
        const recoveryAttempt = 1;
        const key = continuationKey(
          input.runId,
          automation.planRevision,
          `images-product-reference-recovery-${recoveryAttempt}`,
          manualResumeAttempt
        );
        const existingRecoveryJob = await getJobByKey(
          db,
          input.tenantId,
          key
        );
        if (existingRecoveryJob && isFailedJob(existingRecoveryJob.status)) {
          await updateContinuation(
            db,
            input,
            () => ({
              errorCode: "image_generation_failed",
              workerJobIds: {
                productReferenceSelectionRecoveryAttempts: recoveryAttempt,
              },
            }),
            { allowPaused: true }
          );
          return;
        }

        const missingImageShots = shots.filter(shot =>
          !text(shot.imageArtifactHash) || !text(shot.imageArtifactUrl)
        );
        if (missingImageShots.length === 0) {
          await updateContinuation(
            db,
            input,
            () => ({
              errorCode: "image_results_incomplete",
              workerJobIds: {
                productReferenceSelectionRecoveryAttempts: recoveryAttempt,
              },
            }),
            { allowPaused: true }
          );
          return;
        }

        const recoveryJob =
          existingRecoveryJob ??
          (await startStagedAutoReviewBulkGeneration({
            runId: input.runId,
            expectedStateDigest: stagedMetadataStateDigest(metadata),
            idempotencyKey: key,
            targets: missingImageShots.map(shot => ({
              shotId: Number(shot.shotId),
              stage: "image" as const,
              model: automation.imageModel,
            })),
            auth: { userId: input.userId, tenantId: input.tenantId },
          }));
        const workerJobId =
          "workerJobId" in recoveryJob
            ? recoveryJob.workerJobId
            : recoveryJob.id;
        await updateContinuation(
          db,
          input,
          () => ({
            status: "running",
            stage: "images",
            errorCode: undefined,
            errorDiagnosticCode: undefined,
            failedAt: undefined,
            workerJobIds: {
              images: workerJobId,
              productReferenceSelectionRecoveryAttempts: recoveryAttempt,
            },
          }),
          { allowPaused: true }
        );
        return;
      }

      const missingImageShots = shots.filter(shot =>
        !text(shot.imageArtifactHash) || !text(shot.imageArtifactUrl)
      );
      if (missingImageShots.length === 0) {
        const storyboard = prepareAutomaticImageResults(
          metadata.stagedSequentialStoryboard,
          run.userId,
          new Date().toISOString()
        );
        if (storyboard) {
          await saveContinuation(db, run, automation, {
            status: "running",
            stage: "video_prompts",
            errorCode: undefined,
            errorDiagnosticCode: undefined,
            failedAt: undefined,
          }, { stagedSequentialStoryboard: storyboard });
          return;
        }
        await pauseContinuation(db, input, "image_result_integrity_unavailable");
        return;
      }
      const taskStates = imageTaskStates(rawMetadata, missingImageShots);
      const recoveryAttempt = Number(
        record(automation.workerJobIds)
          .productReferenceSelectionRecoveryAttempts ?? 0
      );
      if (
        taskStates.some(({ task }) =>
          TASK_IN_FLIGHT_STATUSES.has(text(task.status))
        )
      ) {
        return;
      }
      if (await hasActiveAdvanceJob(db, input.tenantId, input.runId)) return;
      if (await hasActiveStagedBulkGeneration(db, input.tenantId, input.runId)) return;

      // Lookup and dispatch must use the same shot set and attempt. Reusing a
      // terminal job's key returns its old ID without scheduling another worker.
      const missingIds = missingImageShots.map(shot => Number(shot.shotId)).join("-");
      const epoch = Number(record(automation.workerJobIds).imageDispatchEpoch ?? 0);
      const imageKey = (attempt: number) => {
        // The reference-selection recovery above predates shot-scoped keys.
        if (attempt === 0 && recoveryAttempt > 0 && !manualResumeAttempt && !epoch) {
          return continuationKey(input.runId, automation.planRevision, `images-product-reference-recovery-${recoveryAttempt}`);
        }
        const step = attempt > 0 ? `images-result-recovery-${attempt}` : "images";
        return continuationKey(
          input.runId,
          automation.planRevision,
          `${step}${epoch > 0 ? `:wardrobe-ready-${epoch}` : ""}:missing-${missingIds}`,
          manualResumeAttempt
        );
      };
      let generationAttempt = Number(record(automation.workerJobIds).imageResultRecoveryAttempts ?? 0);
      const retryLimit = AUTO_CONTINUATION_IMAGE_RESULT_RECOVERY_ATTEMPTS;
      const failedTask = taskStates.some(({ task }) =>
        ["failed", "cancelled", "canceled", "expired", "completed"].includes(text(task.status))
      );
      let generationKey = imageKey(generationAttempt);
      while (true) {
        const job = await getJobByKey(db, input.tenantId, generationKey);
        if (job && !isFailedJob(job.status) && !isSucceededJob(job.status)) return;
        if (job?.status === "failed" && job.errorMessage === "staged_state_drift") {
          await pauseContinuation(db, input, "automatic_state_changed");
          return;
        }
        if (!job && (!failedTask || generationAttempt > 0)) break;
        if (generationAttempt >= retryLimit) {
          await pauseContinuation(db, input, "image_generation_failed");
          return;
        }
        generationKey = imageKey(++generationAttempt);
      }
      const result = await startStagedAutoReviewBulkGeneration({
        runId: input.runId,
        expectedStateDigest: stagedMetadataStateDigest(metadata),
        idempotencyKey: generationKey,
        targets: missingImageShots.map(shot => ({
          shotId: Number(shot.shotId),
          stage: "image" as const,
          model: automation.imageModel,
        })),
        auth: { userId: input.userId, tenantId: input.tenantId },
      });
      await updateContinuation(db, input, current => ({
        waitingFor: undefined,
        waitingShotIds: undefined,
        waitingOnShotIds: undefined,
        workerJobIds: {
          ...record(current.workerJobIds),
          images: result.workerJobId,
          imageDispatchEpoch: Number(
            record(automation.workerJobIds).imageDispatchEpoch ??
              record(current.workerJobIds).imageDispatchEpoch ??
              0
          ),
          ...(generationAttempt > 0
            ? { imageResultRecoveryAttempts: generationAttempt }
            : {}),
        },
      }));
      return;
    }

    if (automation.stage === "speaker_matching") {
      const cast = Array.isArray(plan.cast) ? plan.cast : [];
      const targetShots = shots.filter(
        shot => !selectHybridInsert(rawMetadata, shot.shotId) &&
          removeStagedMinorDialogueLines(text(shot.dialogue), cast).trim()
      );
      const speakerMatchWarnings = {
        ...record(record(automation.workerJobIds).speakerMatchWarningsByShot),
      };
      const incompleteShots = targetShots.filter(
        shot =>
          !completeSpeakerBindings(shot, cast, plan as unknown as SpeakerCastPlan) &&
          !hasCurrentDeferredSpeakerMatchWarning({ automation, shot, cast })
      );
      if (incompleteShots.length === 0) {
        await updateContinuation(db, input, () => ({ stage: "video_prompts" }));
        return;
      }
      const matchingJobIds = record(
        record(automation.workerJobIds).matchingByShot
      );
      const matchingRecoveryAttempts = {
        ...record(record(automation.workerJobIds).matchingRecoveryAttemptsByShot),
      };
      const nextMatchingJobIds = { ...matchingJobIds };
      for (const shot of incompleteShots) {
        const shotId = Number(shot.shotId);
        const imageHash = text(shot.imageArtifactHash);
        if (!imageHash || !imageResultApproved(shot, checkpoints)) {
          await pauseContinuation(db, input, "speaker_match_image_unavailable");
          return;
        }
        if (
          await hasActivePersonDetection(
            db,
            input.tenantId,
            input.runId,
            shotId
          )
        ) {
          return;
        }
        const baseKey = continuationKey(
          input.runId,
          automation.planRevision,
          `speaker-${shotId}-${imageHash}`,
          manualResumeAttempt
        );
        const previousJobId = text(matchingJobIds[String(shotId)]);
        const previousJob = previousJobId
          ? await getJobById(db, input.tenantId, previousJobId)
          : await getJobByKey(db, input.tenantId, baseKey);
        let key = baseKey;
        if (previousJob && isActiveJob(previousJob.status)) return;
        if (manualResumeAttempt > 0) {
          const manualRetryKey = continuationKey(
            input.runId,
            automation.planRevision,
            `speaker-manual-${shotId}-${imageHash}`,
            manualResumeAttempt
          );
          const manualRetryJob = await getJobByKey(
            db,
            input.tenantId,
            manualRetryKey
          );
          if (manualRetryJob && isActiveJob(manualRetryJob.status)) return;
          if (manualRetryJob) {
            const warning = createDeferredSpeakerMatchWarning({
              metadata: rawMetadata,
              shot,
              cast,
              planRevision: automation.planRevision,
            });
            if (!warning) {
              await pauseContinuation(db, input, "speaker_matching_failed");
              return;
            }
            speakerMatchWarnings[String(shotId)] = warning;
            continue;
          }
          key = manualRetryKey;
        } else if (previousJob && !isActiveJob(previousJob.status)) {
          let retryAttempt = nextAutomaticRecoveryAttempt(
            matchingRecoveryAttempts[String(shotId)] ?? 0
          );
          let retryJob: Awaited<ReturnType<typeof getJobByKey>> | null = null;
          while (retryAttempt !== null) {
            key = continuationKey(
              input.runId,
              automation.planRevision,
              `speaker-retry-${shotId}-${imageHash}-${retryAttempt}`
            );
            retryJob = await getJobByKey(db, input.tenantId, key);
            if (!retryJob || isActiveJob(retryJob.status)) break;
            if (isSucceededJob(retryJob.status)) {
              matchingRecoveryAttempts[String(shotId)] = retryAttempt;
              retryAttempt = nextAutomaticRecoveryAttempt(retryAttempt);
              continue;
            }
            retryAttempt = nextAutomaticRecoveryAttempt(retryAttempt);
          }
          if (retryAttempt === null) {
            const warning = createDeferredSpeakerMatchWarning({
              metadata: rawMetadata,
              shot,
              cast,
              planRevision: automation.planRevision,
            });
            if (!warning) {
              await pauseContinuation(db, input, "speaker_matching_failed");
              return;
            }
            speakerMatchWarnings[String(shotId)] = warning;
            continue;
          }
          matchingRecoveryAttempts[String(shotId)] = retryAttempt;
        }
        const result = await detectStagedAutoReviewShotPeople({
          runId: input.runId,
          shotId,
          expectedImageArtifactHash: imageHash,
          idempotencyKey: key,
          auth: { userId: input.userId, tenantId: input.tenantId },
        });
        nextMatchingJobIds[String(shotId)] = result.workerJobId;
        await updateContinuation(db, input, current => ({
          workerJobIds: {
            ...record(current.workerJobIds),
            matchingByShot: nextMatchingJobIds,
            matchingRecoveryAttemptsByShot: matchingRecoveryAttempts,
            speakerMatchWarningsByShot: speakerMatchWarnings,
          },
        }));
      }
      const automationWithSpeakerWarnings: AutoContinuation = {
        ...automation,
        workerJobIds: {
          ...record(automation.workerJobIds),
          speakerMatchWarningsByShot: speakerMatchWarnings,
        },
      };
      if (targetShots.every(
        shot =>
          completeSpeakerBindings(shot, cast, plan as unknown as SpeakerCastPlan) ||
          hasCurrentDeferredSpeakerMatchWarning({
            automation: automationWithSpeakerWarnings,
            shot,
            cast,
          })
      )) {
        await updateContinuation(db, input, current => ({
          stage: "video_prompts",
          workerJobIds: {
            ...record(current.workerJobIds),
            speakerMatchWarningsByShot: speakerMatchWarnings,
          },
        }));
      }
      return;
    }

    if (automation.stage === "video_prompts") {
      if (await hasActiveStagedBulkGeneration(db, input.tenantId, input.runId)) {
        return;
      }
      if (allPromptsReady(shots, checkpoints, "video")) {
        const cast = Array.isArray(plan.cast) ? plan.cast : [];
        const unresolvedSpeakerShots = shots.filter(
          shot =>
            !selectHybridInsert(rawMetadata, shot.shotId) &&
            !completeSpeakerBindings(
              shot,
              cast,
              plan as unknown as SpeakerCastPlan
            ) &&
            !hasCurrentDeferredSpeakerMatchWarning({
              automation,
              shot,
              cast,
            })
        );
        if (unresolvedSpeakerShots.length > 0) {
          await updateContinuation(db, input, () => ({
            stage: "speaker_matching",
          }));
          return;
        }
        if (rawMetadata.generateVideo !== true) {
          await completePromptOnlyRun({
            db,
            run,
            continuation: automation,
            auth: input,
            promptCount: shots.length,
          });
          return;
        }
        await updateContinuation(db, input, () => ({ stage: "video_generation" }));
        return;
      }
      const missingShots = missingApprovedVideoPromptShots(shots, checkpoints);
      const videoPromptJobs = {
        ...record(record(automation.workerJobIds).videoPromptsByShot),
      };
      const videoPromptRecoveryAttempts = {
        ...record(
          record(automation.workerJobIds).videoPromptRecoveryAttemptsByShot
        ),
      };
      for (const shot of missingShots) {
        const shotId = Number(shot.shotId);
        const baseKey = continuationKey(
          input.runId,
          automation.planRevision,
          `video-prompt-${shotId}-${text(shot.imageArtifactHash)}`,
          manualResumeAttempt
        );
        const previousJobId = text(videoPromptJobs[String(shotId)]);
        const previousJob = previousJobId
          ? await getJobById(db, input.tenantId, previousJobId)
          : await getJobByKey(db, input.tenantId, baseKey);
        let key = baseKey;
        if (previousJob && isActiveJob(previousJob.status)) continue;
        if (manualResumeAttempt > 0) {
          const manualRetryKey = continuationKey(
            input.runId,
            automation.planRevision,
            `video-prompt-manual-${shotId}-${text(shot.imageArtifactHash)}`,
            manualResumeAttempt
          );
          const manualRetryJob = await getJobByKey(
            db,
            input.tenantId,
            manualRetryKey
          );
          if (manualRetryJob && isActiveJob(manualRetryJob.status)) continue;
          if (manualRetryJob) {
            await pauseContinuation(db, input, "video_prompt_generation_failed");
            return;
          }
          key = manualRetryKey;
        } else if (previousJob && !isActiveJob(previousJob.status)) {
          let retryAttempt = nextAutomaticRecoveryAttempt(
            videoPromptRecoveryAttempts[String(shotId)] ?? 0
          );
          let retryJob: Awaited<ReturnType<typeof getJobByKey>> | null = null;
          while (retryAttempt !== null) {
            key = continuationKey(
              input.runId,
              automation.planRevision,
              `video-prompt-retry-${shotId}-${text(shot.imageArtifactHash)}-${retryAttempt}`
            );
            retryJob = await getJobByKey(db, input.tenantId, key);
            if (!retryJob || isActiveJob(retryJob.status)) break;
            if (isSucceededJob(retryJob.status)) {
              videoPromptJobs[String(shotId)] = retryJob.id;
              await updateContinuation(db, input, current => ({
                workerJobIds: {
                  ...record(current.workerJobIds),
                  videoPromptsByShot: videoPromptJobs,
                },
              }));
              return;
            }
            retryAttempt = nextAutomaticRecoveryAttempt(retryAttempt);
          }
          if (retryAttempt === null) {
            await pauseContinuation(db, input, "video_prompt_generation_failed");
            return;
          }
          videoPromptRecoveryAttempts[String(shotId)] = retryAttempt;
        }
        const result = await generateStagedAutoReviewShotPrompt({
          runId: input.runId,
          shotId,
          stage: "video",
          expectedStateDigest: stagedMetadataStateDigest(metadata),
          idempotencyKey: key,
          auth: { userId: input.userId, tenantId: input.tenantId },
          runtime: { publicUrl: getCachedPublicAppUrl() },
          ...(automation.promptModel ? { model: automation.promptModel } : {}),
        });
        if ("workerJobId" in result && result.workerJobId) {
          videoPromptJobs[String(shotId)] = result.workerJobId;
        }
        await updateContinuation(db, input, current => ({
          workerJobIds: {
            ...record(current.workerJobIds),
            videoPromptsByShot: videoPromptJobs,
            videoPromptRecoveryAttemptsByShot: videoPromptRecoveryAttempts,
          },
        }));
      }
      return;
    }

    if (automation.stage === "video_generation") {
      if (rawMetadata.generateVideo !== true) {
        if (allPromptsReady(shots, checkpoints, "video")) {
          await completePromptOnlyRun({
            db,
            run,
            continuation: automation,
            auth: input,
            promptCount: shots.length,
          });
        } else {
          await updateContinuation(db, input, () => ({ stage: "video_prompts" }));
        }
        return;
      }
      const videoModel = text(rawMetadata.videoModel);
      if (!videoModel) {
        await pauseContinuation(db, input, "automatic_model_unavailable");
        return;
      }
      const missingVideoShots = shots.filter(
        shot => !text(shot.videoArtifactHash) || !text(shot.videoArtifactUrl)
      );
      if (missingVideoShots.length === 0) {
        // The staged advance worker owns provider reconciliation, audio, and
        // final assembly. Keep the continuation open until it stores a
        // playable final render artifact.
        if (!await hasActiveAdvanceJob(db, input.tenantId, input.runId)) {
          const advanceWindow = Math.floor(Date.now() / 120_000);
          await enqueueMarketplaceAutoReviewWorkerJob({
            ...input,
            idempotencyKey: continuationKey(
              input.runId,
              automation.planRevision,
              `video-ready-advance-${advanceWindow}`
            ),
            operation: { operation: "advance_run", runId: input.runId },
            priority: 40,
          });
        }
        await updateContinuation(db, input, current => ({
          workerJobIds: {
            ...record(current.workerJobIds),
            videoArtifactsReadyAt:
              record(current.workerJobIds).videoArtifactsReadyAt ??
              new Date().toISOString(),
          },
        }));
        return;
      }
      const videoTasks = record(record(rawMetadata.stagedPipeline).tasks);
      if (missingVideoShots.some(shot =>
        TASK_IN_FLIGHT_STATUSES.has(text(record(videoTasks[`video:${shot.shotId}`]).status))
      )) return;
      if (await hasActiveAdvanceJob(db, input.tenantId, input.runId)) return;

      const recoveryAttempts = Number(
        record(automation.workerJobIds).videoGenerationRecoveryAttempts ?? 0
      );
      const previousJobId = text(record(automation.workerJobIds).videos);
      const previousJob = previousJobId
        ? await getJobById(db, input.tenantId, previousJobId)
        : null;
      const retryRequired = Boolean(
        previousJob && !isActiveJob(previousJob.status) ||
        missingVideoShots.some(shot =>
          ["failed", "cancelled", "canceled", "expired", "completed"].includes(
            text(record(videoTasks[`video:${shot.shotId}`]).status)
          )
        )
      );
      const retryLimit = 2 + manualResumeAttempt * 2;
      if (retryRequired && recoveryAttempts >= retryLimit) {
        await pauseContinuation(db, input, "video_generation_failed");
        return;
      }
      const attempt = retryRequired ? recoveryAttempts + 1 : 0;
      const idempotencyKey = continuationKey(
        input.runId,
        automation.planRevision,
        attempt > 0 ? `video-generation-recovery-${attempt}` : "video-generation",
        manualResumeAttempt
      );
      const result = await startStagedAutoReviewBulkGeneration({
        runId: input.runId,
        expectedStateDigest: stagedMetadataStateDigest(metadata),
        idempotencyKey,
        targets: missingVideoShots.map(shot => ({
          shotId: Number(shot.shotId),
          stage: "video" as const,
          model: videoModel,
        })),
        auth: { userId: input.userId, tenantId: input.tenantId },
      });
      await updateContinuation(db, input, current => ({
        workerJobIds: {
          ...record(current.workerJobIds),
          videos: result.workerJobId,
          ...(attempt > 0 ? { videoGenerationRecoveryAttempts: attempt } : {}),
        },
      }));
      return;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnosticCode = safeAutomationDiagnosticCode(error);
    const errorCode = message.includes("staged_state_drift")
      ? "automatic_state_changed"
      : message.includes("MODEL_REQUIRED") || message.includes("model")
        ? "automatic_model_unavailable"
        : "automatic_step_failed";
    console.error("[marketplaceAutoReview] staged continuation step failed", {
      runId: input.runId,
      stage: automation.stage,
      errorCode,
      diagnosticCode,
    });
    await pauseContinuation(db, input, errorCode, diagnosticCode);
  }
}
