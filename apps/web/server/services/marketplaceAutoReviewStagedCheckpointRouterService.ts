import { openingStill } from "./marketplaceAutoReviewVisualHooks";
import { editOpeningFrame, hookIntensitySchema } from "../../shared/marketplaceAutoReview/visualHooks";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { readMarketplacePrivateRenderDraft } from "./marketplaceAutoReviewPrivateRenderDraft";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { TRPCError } from "@trpc/server";
import { getDefaultModel } from "./modelRegistry";
import { getAppRuntimeConfig } from "./appRuntimeConfig";
import { enhanceMarketplaceProductDescription } from "./marketplaceInsightService";
import { getMarketplaceProductWithAccess } from "./marketplaceProductService";

import {
  readStagedFinalRenderSettings,
  type StagedFinalRenderSettings,
  type StagedStoryAnimationSetting,
} from "./marketplaceAutoReviewStagedRemotionRender";

import { getDb } from "../db";
import { ensureMarketplaceAutoReviewMediaUrlDurable } from "./marketplaceAutoReviewMediaAssetService";
import { promptRetryBlock } from "./marketplaceAutoReviewPromptRetry";
import {
  MarketplaceAutoReviewStateWriteConflict,
  isMarketplaceAutoReviewStateWriteConflict,
} from "./marketplaceAutoReviewStagedConcurrency";
import {
  marketplaceAutoReviewRuns,
  marketplaceProductAffiliateLinks,
  verticalDramaCharacters,
  workerJobOutbox,
  workerJobs,
} from "../../drizzle/schema";
import {
  enqueueMarketplaceAutoReviewWorkerJob,
  enqueueMarketplaceAutoReviewWorkerJobInTransaction,
  findMarketplaceAutoReviewWorkerJobByIdempotencyKey,
  MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE,
} from "./marketplaceAutoReviewWorkerJob";
import {
  StagedSequentialStoryboardMetadataV1Schema,
  type StagedCheckpointApprovalExpectationV1,
} from "@shared/marketplaceAutoReview/stagedContracts";
import {
  canManuallyResumeMarketplaceAutoContinuation,
  marketplaceAutoContinuationFailureCopy,
  marketplaceAutoContinuationWaitingCopy,
} from "@shared/marketplaceAutoReview/autoContinuationPresentation";
import { createMarketplaceDraftQcState } from "@shared/marketplaceAutoReview/draftQualityQc";
import { projectStagedReferenceManifestEntry } from "@shared/marketplaceAutoReview/stagedReferenceManifestProjection";
import { marketplaceStoryWardrobeStylePrompt } from "../../shared/hyperframes/characterCast";
import { insertPromptReceipt, selectHybridInsert } from "./marketplaceAutoReviewHybridInsert";
import { buildProductionStableHash } from "../../shared/mediaProduction";
import { planHybridStoryAnimationPreview } from "./marketplaceAutoReviewHybridShotPlanner";
import {
  buildCharacterVoiceProfile,
  readCharacterVoiceProfile,
} from "../../shared/verticalDramaSeries/characterVoiceProfile";
import { deriveAssemblyDocumentationFromProductTruth } from "../../shared/marketplaceCapture/sequentialEvidencePreview";
import { isMarketplaceAutoReviewNoProductId } from "../../shared/marketplaceAutoReview/productContext";
import {
  deriveStagedCastFromManifest,
  resolveStagedProductCategoryFromTruth,
} from "./marketplaceAutoReviewStagedPipelineService";
import {
  buildStagedCheckpoint,
  buildStagedImagePrompt,
  buildStagedPlanView,
  buildStagedVideoPrompt,
  generateStagedStoryArcPlanWithLLM,
  isStagedCastMemberMinor,
  isStagedProductVisibleInShot,
  resolveProductShowcaseCastIdsForShot,
  getStagedDialogueSpeakerLabels,
  parseStagedDialogueTurns,
  renderStagedDialogueFromTurns,
  removeStagedMinorDialogueLines,
  type StagedCastMember,
  type StagedStoryArcPlan,
  type StagedStoryArcShot,
  type StagedStoryConceptOption,
} from "./marketplaceAutoReviewStoryArcPlanner";
import { normalizeStagedDialogueTranscript } from "../../shared/marketplaceAutoReview/stagedDialogue";
import {
  applyMarketplaceAutoReviewSocialPostImageRecovery,
  findMarketplaceAutoReviewSocialPostImageRecoveryCandidates,
  getMarketplaceAutoReviewSocialPostImageRecoveryTaskIds,
  recoverMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewStagedShotImages,
  type DurableSocialPostImageRecovery,
  type RecoveredMediaTaskRow,
} from "./marketplaceAutoReviewMediaTaskRecovery";
import {
  normalizeEmotionalDirectionConfig,
  normalizeMarketplaceAutoReviewTipsKnowledgeConfig,
  resolveMarketplaceAutoReviewContentMode,
} from "../../shared/marketplaceAutoReview/emotionalDirection";
import {
  isMarketplaceAutoReviewVisualStyle,
  marketplaceAutoReviewVisualStyleShotDirective,
} from "../../shared/marketplaceAutoReview/visualStyle";
import {
  findConfirmedStagedReviewConcept,
  rememberUsedReviewConcept,
} from "./marketplaceAutoReviewUsedConcepts";
import {
  buildCheckpointApprovalMutation,
  mutateStagedCheckpointMetadata,
  projectStagedCheckpoints,
  stagedMetadataStateDigest,
} from "./marketplaceAutoReviewStagedCheckpointOperations";
import {
  buildStagedImagePromptContentHash,
  buildStagedVideoPromptContentHash,
  buildValidatedStagedImagePromptFallback,
  generateStagedImagePromptWithRecovery,
} from "./marketplaceAutoReviewStagedPromptCompiler";
import { selectPrimaryMarketplaceProductVideoReference } from "./marketplaceAutoReviewVideoReferences";
import { resolveMarketplaceProductVideoForUse } from "./marketplaceProductVideoService";
import {
  detectMarketplaceAutoReviewShotPeople,
  generateMarketplaceAutoReviewVideoPrompt,
  inferMarketplaceSingleSpeakerDialogueDefault,
  resolveUnambiguousSingleSpeakerBinding,
  MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL,
  MARKETPLACE_VERTICAL_DRAMA_VIDEO_PROMPT_SKILL,
  type MarketplaceSpeakerVisualReference,
  type MarketplaceVideoPromptSkillRun,
} from "./marketplaceAutoReviewVideoPromptSkillRunner";
import {
  generateMarketplaceSocialCaption,
  MARKETPLACE_SOCIAL_CAPTION_SKILL,
  type GenerateMarketplaceSocialCaptionInput,
} from "./marketplaceAutoReviewSocialCaptionSkillRunner";
import {
  isMarketplaceSocialPostAdCopySafe,
  buildMarketplaceSocialPostAdCopy,
  generateMarketplaceSocialPostImage,
  reviewMarketplaceSocialPostImageArtifact,
  MarketplaceSocialPostImageFailure,
  resolveMarketplaceSocialPostImageModel,
  type MarketplaceSocialPostAspectRatio,
  type MarketplaceSocialPostImageResult,
} from "./marketplaceAutoReviewSocialPostImagesService";
import {
  marketplaceSocialImageBaseVariant,
  type MarketplaceSocialImagePromptResult,
  type MarketplaceSocialImageReferenceRole,
  type MarketplaceSocialImageVariant,
} from "./marketplaceAutoReviewSocialImagePromptSkillRunner";
import {
  refreshSequentialShotPromptWithSkillDirect,
  type SequentialStoryboardLanguage,
  type SequentialReferenceManifestEntry,
} from "./productReviewSequentialStoryboardSkillRunner";
import { resolveImageModelMaxPromptLength } from "./modelPromptBudget";
import {
  buildStagedAudioPlan,
  buildStagedFinalAssemblyHash,
} from "./marketplaceAutoReviewStagedAudioAssembly";
import {
  MARKETPLACE_CHARACTER_CAST_MAX,
  type MarketplaceCharacterCastRole,
} from "../../shared/hyperframes/characterCast";
import { buildStagedOperationEnvelope } from "./marketplaceAutoReviewStagedCheckpointService";
import {
  STAGED_IMAGE_MAX_AUTO_RETRY_ATTEMPTS,
  initializeStagedMarketplaceAutoReviewRun,
  planAndMetadataFromRun,
  modelCost,
  modelProvider,
  requireStagedLanguagePlanFromMetadata,
  resolveStagedDramaUniverseContext,
  resolveStagedPreviousShotWardrobeReferenceShotId,
  resolveShotCastSelectionFromMetadata,
} from "./marketplaceAutoReviewStagedPipelineService";
import { buildShotOrderedReferenceItems } from "../../shared/marketplaceAutoReview/shotCast";
import {
  getStagedProductFidelity,
  stagedProductReferenceNeedsSelection,
} from "@shared/marketplaceAutoReview/stagedProductFidelity";
import {
  assessStagedProductReferenceImages,
  currentStagedProductReferenceAssessment,
  projectStagedProductTruthEvidence,
  stagedProductReferenceSet,
} from "./marketplaceAutoReviewStagedProductFidelity";
import { stageMarketplaceInlineImageReferences } from "./mediaGenerationService";
import { MOTION_TEMPLATE_REGISTRY } from "../remotion/templates";
import {
  MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS,
  marketplaceStoryAnimationSettingSchema,
} from "../../shared/marketplaceAutoReview/storyAnimation";

export type StagedCheckpointAuth = { userId: number; tenantId?: string };
export type StagedCheckpointRuntime = { publicUrl?: string | null };
export type StagedAutoReviewGenerationTarget = {
  shotId: number;
  stage: "image" | "video";
  model?: string;
  promptModel?: string;
  refreshPrompt?: boolean;
  promptOnly?: boolean;
  replaceExisting?: boolean;
};

type StagedCheckpointRun = typeof marketplaceAutoReviewRuns.$inferSelect;

const STAGED_TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
]);

function assertStagedRunMutable(run: StagedCheckpointRun) {
  if (STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_run_terminal",
    });
  }
}

function isUnselectedStoryConceptDraft(metadata: unknown) {
  const plan = record(record(metadata).stagedPipeline).plan;
  return Boolean(
    plan &&
      typeof plan === "object" &&
      Array.isArray(plan.shots) &&
      plan.shots.length === 0 &&
      Array.isArray(plan.conceptOptions) &&
      plan.conceptOptions.length > 0 &&
      !String(plan.selectedConceptId ?? "").trim()
  );
}

function assertStoryConceptRedraftMutable(
  run: StagedCheckpointRun,
  metadata: unknown,
  selectedConcept?: StagedStoryConceptOption
) {
  const options = record(record(record(metadata).stagedPipeline).plan)
    .conceptOptions;
  const selectedOptionIsSaved =
    selectedConcept &&
    Array.isArray(options) &&
    options.some(
      (option: unknown) =>
        record(option).conceptId === selectedConcept.conceptId
    );
  if (
    String(run.status) === "failed" &&
    isUnselectedStoryConceptDraft(metadata) &&
    selectedOptionIsSaved
  ) {
    return;
  }
  assertStagedRunMutable(run);
}

function assertTerminalVideoPromptGenerationAllowed(
  run: StagedCheckpointRun,
  metadata: ReturnType<typeof parseStagedMetadata>,
  targets: Array<{ shotId: number; stage: "image" | "video" }>
) {
  if (!STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) return;
  if (targets.length === 0) {
    assertStagedRunMutable(run);
    return;
  }

  for (const target of targets) {
    const shot = metadata.stagedSequentialStoryboard.shots.find(
      item => item.shotId === target.shotId
    );
    if (!shot) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "staged_invalid_shot_contract",
      });
    }
    if (shot.videoArtifactHash || shot.videoArtifactUrl) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_terminal_prompt_cannot_replace_existing_video",
      });
    }
  }
}

/** Allow completed or failed drafts to refresh only speaker-to-person review data.
 * A rendered shot is immutable here because its identity is already baked in. */
function assertTerminalSpeakerDetectionAllowed(
  run: StagedCheckpointRun,
  metadata: ReturnType<typeof parseStagedMetadata>,
  shotIds: number[]
) {
  if (!STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) return;
  if (
    !["completed", "failed"].includes(String(run.status)) ||
    shotIds.length !== 1
  ) {
    assertStagedRunMutable(run);
    return;
  }
  const shot = metadata.stagedSequentialStoryboard.shots.find(
    item => item.shotId === shotIds[0]
  );
  if (!shot) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_shot_contract",
    });
  }
  if (shot.videoArtifactHash || shot.videoArtifactUrl) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_terminal_speaker_match_cannot_replace_existing_video",
    });
  }
}

function isTerminalSavedImageDispatchTarget(
  targets: StagedAutoReviewGenerationTarget[]
) {
  return (
    targets.length > 0 &&
    new Set(targets.map(target => target.shotId)).size === targets.length &&
    targets.every(
      target =>
        target.stage === "image" &&
        target.promptOnly !== true &&
        target.refreshPrompt !== true
    )
  );
}

function assertSavedImagePromptsAvailable(
  metadata: ReturnType<typeof parseStagedMetadata>,
  targets: StagedAutoReviewGenerationTarget[]
) {
  for (const target of targets) {
    if (
      target.stage !== "image" ||
      target.promptOnly === true ||
      target.refreshPrompt === true
    ) {
      continue;
    }
    const shot = metadata.stagedSequentialStoryboard.shots.find(
      item => item.shotId === target.shotId
    );
    if (!shot) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "staged_invalid_shot_contract",
      });
    }
    if (!String(shot.imagePrompt ?? "").trim()) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_image_prompt_missing",
      });
    }
  }
}

function assertTerminalImageDispatchAllowed(
  run: StagedCheckpointRun,
  metadata: ReturnType<typeof parseStagedMetadata>,
  targets: StagedAutoReviewGenerationTarget[]
) {
  if (!STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) return;
  if (!isTerminalSavedImageDispatchTarget(targets)) {
    assertStagedRunMutable(run);
    return;
  }
  assertSavedImagePromptsAvailable(metadata, targets);
}

function assertStagedBulkGenerationAllowed(
  run: StagedCheckpointRun,
  metadata: ReturnType<typeof parseStagedMetadata>,
  targets: StagedAutoReviewGenerationTarget[]
) {
  if (!STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) return;
  if (
    targets.length > 0 &&
    targets.every(target => target.promptOnly && target.refreshPrompt)
  ) {
    assertTerminalVideoPromptGenerationAllowed(run, metadata, targets);
    return;
  }
  assertTerminalImageDispatchAllowed(run, metadata, targets);
}

function isStagedCheckpointConsumed(
  checkpoint:
    | { consumedAt?: string | null; consumedByOperationId?: string | null }
    | null
    | undefined
) {
  return Boolean(checkpoint?.consumedAt || checkpoint?.consumedByOperationId);
}

function isStagedCheckpointEditable(
  checkpoint: { state: string } | null | undefined
) {
  return Boolean(
    checkpoint &&
    ["awaiting", "rejected", "approved"].includes(checkpoint.state)
  );
}

function isStagedCheckpointRetryable(
  checkpoint:
    | {
        state: string;
        consumedAt?: string | null;
        consumedByOperationId?: string | null;
      }
    | null
    | undefined
) {
  // Any EXISTING checkpoint is retryable, full stop — the state-based
  // allowlist this used to have (only "rejected" or already-consumed) dates
  // from before every non-story checkpoint started auto-approving at
  // construction. Under that older design "approved" always meant "a human
  // just clicked approve, dispatch is about to fire in the same request", so
  // an approved-but-not-yet-consumed checkpoint was never observable state.
  // Now a checkpoint spends real time sitting "approved" but NOT yet
  // consumed — auto-approved at construction, waiting for the next sweep
  // pass (up to ~60s) to actually dispatch it — and a user who clicks retry
  // during that normal window got rejected with checkpoint_not_retryable for
  // no good reason (confirmed live: shot 5's checkpoint was approved at
  // 03:24:05 but not consumed until 03:25:13, and a retry click landing in
  // that gap 400'd). Retrying just supersedes whatever's there — including a
  // task actively in flight — and builds a fresh one; the old task, if any,
  // is simply superseded and its eventual result ignored, the same as any
  // other retry. The only case with nothing to retry is when the checkpoint
  // doesn't exist at all (shot's prompt was never compiled), which this
  // still correctly rejects.
  return Boolean(checkpoint);
}

function requireStagedTenantId(
  authTenantId?: string | null,
  runTenantId?: string | null
): string {
  const authTenant = authTenantId?.trim() ?? "";
  const runTenant = runTenantId?.trim() ?? "";
  if (!authTenant || !runTenant) {
    throw new Error("STAGED_TENANT_CONTEXT_REQUIRED");
  }
  if (authTenant !== runTenant) {
    throw new Error("STAGED_TENANT_CONTEXT_MISMATCH");
  }
  return authTenant;
}

/**
 * Prompt authoring requires approval of the current story plan.
 * `planReview.status` is a legacy summary and cannot override a newer story
 * checkpoint that returned to `awaiting` after a shot/story edit.
 */
function assertStagedStoryPlanApproved(
  metadata: ReturnType<typeof parseStagedMetadata>
) {
  const currentStoryCheckpoint =
    metadata.stagedSequentialStoryboard.reviewCheckpoints
      .filter(
        checkpoint =>
          checkpoint.kind === "story_plan" && checkpoint.state !== "superseded"
      )
      .reduce<
        | (typeof metadata.stagedSequentialStoryboard.reviewCheckpoints)[number]
        | null
      >(
        (latest, checkpoint) =>
          !latest || checkpoint.revision > latest.revision
            ? checkpoint
            : latest,
        null
      );
  if (!currentStoryCheckpoint || currentStoryCheckpoint.state !== "approved") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_story_plan_not_approved",
    });
  }
}

export function assertStagedStoryPlanApprovedForTest(metadata: unknown) {
  assertStagedStoryPlanApproved(
    StagedSequentialStoryboardMetadataV1Schema.parse(metadata)
  );
}

function assertStoryPlanApprovedForPromptRefresh(
  metadata: ReturnType<typeof parseStagedMetadata>,
  targets: StagedAutoReviewGenerationTarget[]
) {
  // A saved prompt is already a complete instruction for media generation.
  // Only authoring a replacement prompt depends on the latest story revision.
  if (targets.some(target => target.refreshPrompt)) {
    assertStagedStoryPlanApproved(metadata);
  }
}

export function assertStoryPlanApprovedForPromptRefreshForTest(
  metadata: unknown,
  targets: StagedAutoReviewGenerationTarget[]
) {
  assertStoryPlanApprovedForPromptRefresh(
    metadata as ReturnType<typeof parseStagedMetadata>,
    targets
  );
}

function tenantAccessClause(auth: StagedCheckpointAuth) {
  const tenantId = auth.tenantId?.trim();
  if (!tenantId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_run_tenant_required",
    });
  }
  return eq(marketplaceAutoReviewRuns.tenantId, tenantId);
}

async function requireOwnedRun(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  runId: string,
  auth: StagedCheckpointAuth
): Promise<StagedCheckpointRun> {
  const [run] = await db
    .select()
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, runId),
        eq(marketplaceAutoReviewRuns.userId, auth.userId),
        tenantAccessClause(auth)
      )
    )
    .limit(1);
  if (!run) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Auto review run not found",
    });
  }
  return run;
}

function parseStagedMetadata(run: StagedCheckpointRun) {
  const parsed = StagedSequentialStoryboardMetadataV1Schema.safeParse(
    run.metadataJson
  );
  if (parsed.success) {
    return parsed.data;
  }
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: "staged_metadata_initializing",
  });
}

function assertStagedMetadataPersisted(run: StagedCheckpointRun) {
  if (
    !StagedSequentialStoryboardMetadataV1Schema.safeParse(run.metadataJson)
      .success
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_initializing",
    });
  }
}

async function ensureStagedRunMetadata(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  run: StagedCheckpointRun
): Promise<{
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  persisted: boolean;
}> {
  const parsed = StagedSequentialStoryboardMetadataV1Schema.safeParse(
    run.metadataJson
  );
  if (parsed.success) {
    return { run, metadata: parsed.data, persisted: true };
  }

  const base = record(run.metadataJson);
  const initialization = record(base.initializationControl);
  const tenantId = String(run.tenantId ?? "").trim();
  if (!tenantId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_run_tenant_missing",
    });
  }
  if (STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_unavailable_for_terminal_run",
    });
  }

  const baseKey =
    typeof initialization.workerJobIdempotencyKey === "string" &&
    initialization.workerJobIdempotencyKey.trim()
      ? initialization.workerJobIdempotencyKey.trim()
      : `marketplace-auto-review:${run.id}:initialize:v1`;
  const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    baseKey
  );
  const activeStatuses = new Set([
    "pending",
    "queued",
    "leased",
    "claimed",
    "preparing",
    "running",
    "waiting_external",
    "retry_scheduled",
  ]);
  if (existingJob && !activeStatuses.has(String(existingJob.status))) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `staged_metadata_initialization_${String(existingJob.status)}`,
    });
  }
  if (!existingJob) {
    const status = String(initialization.status ?? "missing");
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `staged_metadata_initialization_${status}`,
    });
  }

  // Do not fabricate a temporary story/shot plan while the durable skill job
  // is running. The query polls again and returns the persisted result when
  // the one initialization job succeeds.
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: "staged_metadata_initializing",
  });
}

export async function initializeStagedMarketplaceAutoReviewMetadataForWorker(input: {
  runId: string;
  auth: StagedCheckpointAuth;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedRunMutable(run);
  if (
    StagedSequentialStoryboardMetadataV1Schema.safeParse(run.metadataJson)
      .success
  ) {
    return { runId: run.id, alreadyInitialized: true };
  }
  const initializedRun = await initializeStagedMarketplaceAutoReviewRun({
    db,
    run,
  });
  return { runId: initializedRun.id, alreadyInitialized: false };
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function clearStagedShotRenderRefs(
  metadata: ReturnType<typeof parseStagedMetadata>
) {
  const {
    renderJobId: _renderJobId,
    renderEngine: _renderEngine,
    renderSubmittedAt: _renderSubmittedAt,
    renderUrl: _renderUrl,
    renderResultUrl: _renderResultUrl,
    stagedRenderManifestHash: _stagedRenderManifestHash,
    stagedRenderPlanRevision: _stagedRenderPlanRevision,
    stagedRenderProductVideoOverlays: _stagedRenderProductVideoOverlays,
    stagedRenderFinalizationBlocker: _stagedRenderFinalizationBlocker,
    privateRenderDraft: _privateRenderDraft,
    stagedRenderBasicVideo: _stagedRenderBasicVideo,
    resultLibraryItemId: _resultLibraryItemId,
    renderArtifactProbe: _renderArtifactProbe,
    finalRenderQaEnvelope: _finalRenderQaEnvelope,
    finalMediaQaEnvelope: _finalMediaQaEnvelope,
    renderStorageEnvelope: _renderStorageEnvelope,
    renderDistributionProfile: _renderDistributionProfile,
    mediaArtifactInspection: _mediaArtifactInspection,
    qaArtifactManifest: _qaArtifactManifest,
    publishableAssetPackage: _publishableAssetPackage,
    warningOverlayVerification: _warningOverlayVerification,
    videoClipUrls: _videoClipUrls,
    videoUnitIds: _videoUnitIds,
    ...cleanMetadata
  } = metadata as Record<string, unknown>;
  return cleanMetadata as ReturnType<typeof parseStagedMetadata>;
}

function clearStagedShotRenderResult(value: unknown) {
  const {
    renderUrl: _renderUrl,
    libraryItemId: _libraryItemId,
    jobId: _jobId,
    cached: _cached,
    privateRenderDraft: _privateRenderDraft,
    finalizationBlocked: _finalizationBlocked,
    publishableAssetPackage: _publishableAssetPackage,
    ...cleanResult
  } = record(value);
  return cleanResult;
}

function safeArtifactUrl(value: unknown): string | null {
  const url = typeof value === "string" ? value.trim() : "";
  if (/^https?:\/\//i.test(url)) return url;
  if (
    /^\/(?:api\/|uploads\/|storage\/|media\/|assets\/|library\/|renders\/)/i.test(
      url
    )
  )
    return url;
  return null;
}

function safeProductReferenceUrl(value: unknown): string | null {
  const url = typeof value === "string" ? value.trim() : "";
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(url)) return url;
  return safeArtifactUrl(url);
}

function stagedSocialPhotoCaptionsProjection(value: unknown) {
  const photoCaptions = record(value);
  if (!Object.keys(photoCaptions).length) return null;
  const variants = record(photoCaptions.variants);
  const angleByVariant: Record<string, string> = STAGED_SOCIAL_PHOTO_STORY_ANGLES;
  return {
    status: ["queued", "running", "partial", "completed", "failed"].includes(
      String(photoCaptions.status)
    )
      ? String(photoCaptions.status)
      : "pending",
    updatedAt: stagedTextOrEmpty(photoCaptions.updatedAt).slice(0, 64),
    variants: Object.fromEntries(
      STAGED_SOCIAL_PHOTO_CAPTION_VARIANTS.map(variant => {
        const entry = record(variants[variant]);
        const status = ["queued", "running", "completed", "failed"].includes(
          String(entry.status)
        )
          ? String(entry.status)
          : "pending";
        const hashtags = Array.isArray(entry.hashtags)
          ? entry.hashtags
              .filter((item: unknown): item is string => typeof item === "string")
              .map((item: string) =>
                item.trim().replace(/^#+/, "").replace(/\s+/g, "").slice(0, 60)
              )
              .filter((item: string) => item && /^[\p{L}\p{M}\p{N}_]+$/u.test(item))
              .filter((item: string, index: number, all: string[]) => all.indexOf(item) === index)
              .slice(0, 5)
          : [];
        return [
          variant,
          {
            status,
            caption: stagedTextOrEmpty(entry.caption).slice(0, 2000),
            hashtags,
            storyAngle:
              entry.storyAngle === angleByVariant[variant]
                ? entry.storyAngle
                : angleByVariant[variant],
            sourceLabel: stagedTextOrEmpty(entry.sourceLabel).slice(0, 240),
            generatedAt: stagedTextOrEmpty(entry.generatedAt).slice(0, 64),
          },
        ];
      })
    ),
  };
}

export function projectStagedSocialPhotoCaptionsForTest(value: unknown) {
  return stagedSocialPhotoCaptionsProjection(value);
}

function stagedSocialCaptionProjection(
  value: unknown,
  scope?: { tenantId: string; runId: string }
) {
  const caption = record(value);
  const text = stagedTextOrEmpty(caption.caption).slice(0, 2000);
  const hashtags = Array.isArray(caption.hashtags)
    ? caption.hashtags
        .filter((item: unknown): item is string => typeof item === "string")
        .map((item: string) => item.trim().replace(/^#+/, "").slice(0, 60))
        .filter((item: string) => item && /^[\p{L}\p{M}\p{N}_]+$/u.test(item))
        .filter(
          (item: string, index: number, all: string[]) =>
            all.indexOf(item) === index
        )
        .slice(0, 5)
    : [];
  const sourceType =
    caption.sourceType === "product" || caption.sourceType === "shot"
      ? caption.sourceType
      : null;
  if (!text || hashtags.length === 0 || !sourceType) return null;
  const generatedOverlay = record(caption.reelOverlay);
  const reelHeadline = stagedTextOrEmpty(generatedOverlay.headline).slice(0, 96);
  const reelDetail = stagedTextOrEmpty(generatedOverlay.detail).slice(0, 96);
  return {
    caption: text,
    hashtags,
    ...(reelHeadline ? { reelOverlay: { headline: reelHeadline, detail: reelDetail } } : {}),
    sourceType,
    referenceIndex:
      Number.isInteger(caption.referenceIndex) && caption.referenceIndex > 0
        ? caption.referenceIndex
        : null,
    shotId:
      Number.isInteger(caption.shotId) && caption.shotId > 0
        ? caption.shotId
        : null,
    sourceLabel: stagedTextOrEmpty(caption.sourceLabel).slice(0, 240),
    generatedAt: stagedTextOrEmpty(caption.generatedAt).slice(0, 64),
    postImageAdCopyByVariant: Object.fromEntries(
      STAGED_SOCIAL_IMAGE_VARIANTS.flatMap(variant => {
        const adCopy = record(record(caption.postImageAdCopyByVariant)[variant]);
        return stagedTextOrEmpty(adCopy.headline)
          ? [[variant, {
              headline: stagedTextOrEmpty(adCopy.headline).slice(0, 160),
              supporting: stagedTextOrEmpty(adCopy.supporting).slice(0, 500),
              points: Array.isArray(adCopy.points)
                ? adCopy.points.filter((point: unknown): point is string => typeof point === "string").slice(0, 3).map((point: string) => point.slice(0, 180))
                : [],
              cta: stagedTextOrEmpty(adCopy.cta).slice(0, 120),
            }]]
          : [];
      })
    ),
    postImages: stagedSocialPostImagesProjection(caption.postImages, scope, true),
    videoOverlays: stagedSocialPostImagesProjection(caption.videoOverlays, scope),
    photoCaptions: stagedSocialPhotoCaptionsProjection(caption.photoCaptions),
  };
}

export function projectStagedSocialCaptionForTest(value: unknown) {
  return stagedSocialCaptionProjection(value);
}

const STAGED_SOCIAL_IMAGE_VARIANTS = [
  "caption_source",
  "character_reference",
  "product_reference",
  "carousel_1",
  "carousel_2",
  "carousel_3",
  "carousel_4",
  "carousel_5",
  "carousel_6",
] as const satisfies readonly MarketplaceSocialImageVariant[];
const STAGED_SOCIAL_PHOTO_CAPTION_VARIANTS = [
  "caption_source",
  "character_reference",
  "product_reference",
] as const satisfies readonly MarketplaceSocialImageVariant[];
const STAGED_SOCIAL_IMAGE_AUTO_RETRY_PREFIX = "social-post-image-auto-retry:";
const STAGED_SOCIAL_IMAGE_MAX_GENERATION_ATTEMPTS = 3;
const STAGED_SOCIAL_IMAGE_AUTO_RETRYABLE_ERRORS = new Set([
  "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
  "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT",
  "MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE",
  "SOCIAL_POST_IMAGE_GENERATION_FAILED",
]);
const STAGED_SOCIAL_IMAGE_PUBLIC_FAILURE_CODES = new Set([
  "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE",
  "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_NEEDS_REFERENCE_SUPPORT",
  "MARKETPLACE_SOCIAL_POST_IMAGE_REFERENCE_LIMIT",
  "MARKETPLACE_SOCIAL_POST_IMAGE_ASPECT_RATIO_UNSUPPORTED",
  "MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_PRICING_INVALID",
  "MARKETPLACE_SOCIAL_POST_IMAGE_TRANSPARENCY_UNSUPPORTED",
  "MARKETPLACE_SOCIAL_POST_IMAGE_INSUFFICIENT_CREDITS",
  "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT",
  "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
  "MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE",
  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED",
  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN",
  "VIDEO_AD_OVERLAY_ALPHA_MISSING",
  "VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT",
  "VIDEO_AD_OVERLAY_ARTWORK_EMPTY",
  "SOCIAL_POST_IMAGE_STORAGE_KEY_INVALID",
  "SOCIAL_POST_IMAGE_GENERATION_FAILED",
]);
const STAGED_SOCIAL_IMAGE_FAILURE_STAGES = new Set([
  "prompt_generation",
  "provider_submission",
  "provider_polling",
  "output_persistence",
  "brand_review",
  "unknown",
]);

function isStagedSocialImageAutoRetryable(errorCode: string, attempts: number) {
  return (
    STAGED_SOCIAL_IMAGE_AUTO_RETRYABLE_ERRORS.has(errorCode) &&
    Number.isSafeInteger(attempts) &&
    attempts > 0 &&
    attempts < STAGED_SOCIAL_IMAGE_MAX_GENERATION_ATTEMPTS
  );
}

export function isStagedSocialImageAutoRetryableForTest(
  errorCode: string,
  attempts: number
) {
  return isStagedSocialImageAutoRetryable(errorCode, attempts);
}
const ACTIVE_STAGED_SOCIAL_IMAGE_JOB_STATUSES = new Set([
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "waiting_external",
  "retry_scheduled",
]);

function storedSocialPostImageUrl(value: unknown): string | null {
  const key = stagedTextOrEmpty(value).replace(/^\/+/, "");
  if (
    !key.startsWith("marketplace-auto-review/") ||
    key.split("/").some(segment => segment === ".." || !segment)
  ) {
    return null;
  }
  return `/api/storage/files/${key.split("/").map(encodeURIComponent).join("/")}`;
}

// Read the stored keys before the projection adds pending slots for every format.
function savedCarouselSize(images: Record<string, any>): 4 | 5 | 6 | null {
  if (images.postImageMode === "three_variants") return null;
  const variants = record(images.variants);
  const slides = STAGED_SOCIAL_IMAGE_VARIANTS.filter(
    key => key.startsWith("carousel_") && variants[key]
  );
  if (!slides.length && images.postImageMode !== "carousel") return null;
  const total = Number(images.carouselTotal);
  if (total === 4 || total === 5 || total === 6) return total;
  return variants.carousel_6 ? 6 : variants.carousel_5 ? 5 : 4;
}

function stagedSocialPostImagesProjection(
  value: unknown,
  scope?: { tenantId: string; runId: string },
  requireReview = false
) {
  const postImages = record(value);
  if (!stagedTextOrEmpty(postImages.batchId)) return null;
  const variants = record(postImages.variants);
  const carouselTotal = savedCarouselSize(postImages);
  return {
    batchId: stagedTextOrEmpty(postImages.batchId).slice(0, 100),
    requestHash: stagedTextOrEmpty(postImages.requestHash).slice(0, 256),
    modelId: stagedTextOrEmpty(postImages.modelId).slice(0, 200),
    aspectRatio:
      postImages.aspectRatio === "1:1"
        ? ("1:1" as const)
        : postImages.aspectRatio === "3:4"
          ? ("3:4" as const)
        : postImages.aspectRatio === "9:16"
          ? ("9:16" as const)
          : ("4:5" as const),
    postImageMode: carouselTotal ? "carousel" as const : "three_variants" as const,
    carouselTotal,
    transparentTopFraction:
      Number(postImages.transparentTopFraction) === 0.7 ? (0.7 as const) : null,
    characterReferenceIndex:
      Number.isInteger(postImages.characterReferenceIndex) &&
      postImages.characterReferenceIndex > 0
        ? postImages.characterReferenceIndex
        : null,
    productReferenceIndex:
      Number.isInteger(postImages.productReferenceIndex) &&
      postImages.productReferenceIndex > 0
        ? postImages.productReferenceIndex
        : null,
    status: ["queued", "running", "partial", "review_required", "failed", "completed"].includes(
      String(postImages.status)
    )
      ? String(postImages.status)
      : "failed",
    createdAt: stagedTextOrEmpty(postImages.createdAt).slice(0, 64),
    updatedAt: stagedTextOrEmpty(postImages.updatedAt).slice(0, 64),
    variants: Object.fromEntries(
      STAGED_SOCIAL_IMAGE_VARIANTS.map(variant => {
        const entry = record(variants[variant]);
        const status = ["pending", "running", "completed", "review_required", "failed"].includes(
          String(entry.status)
        )
          ? String(entry.status)
          : "pending";
        const scopedStorageKey = scope
          ? safeSocialPostImageStorageKey({
              ...scope,
              variant,
              value: entry.imageStorageKey,
            })
          : null;
        const imageUrl = scope
          ? scopedStorageKey
            ? storedSocialPostImageUrl(scopedStorageKey)
            : null
          : storedSocialPostImageUrl(entry.imageStorageKey);
        const repairInProgressWithPreviousImage = Boolean(
          entry.repairRequested === true &&
            imageUrl &&
            (status === "pending" || status === "running")
        );
        const reviewInProgressWithImage = Boolean(
          entry.reviewRequested === true &&
            imageUrl &&
            (status === "pending" || status === "running")
        );
        const withheld = requireReview && entry.brandReviewPassed !== true &&
          (status === "completed" || repairInProgressWithPreviousImage);
        const projectedStatus = withheld ? "failed" : repairInProgressWithPreviousImage
          ? "completed"
          : reviewInProgressWithImage
            ? "review_required"
            : status;
        const completedImageMissing =
          (status === "completed" || status === "review_required") && !imageUrl;
        const rawErrorCode = stagedTextOrEmpty(entry.errorCode) ||
          (withheld ? "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN" : "");
        const rawLastRepairErrorCode = stagedTextOrEmpty(
          entry.lastRepairErrorCode
        );
        const errorCode = STAGED_SOCIAL_IMAGE_PUBLIC_FAILURE_CODES.has(
          rawErrorCode
        )
          ? rawErrorCode
          : null;
        const lastRepairErrorCode = STAGED_SOCIAL_IMAGE_PUBLIC_FAILURE_CODES.has(
          rawLastRepairErrorCode
        )
          ? rawLastRepairErrorCode
          : null;
        const projectedErrorCode = completedImageMissing
          ? "SOCIAL_POST_IMAGE_STORAGE_KEY_INVALID"
          : errorCode ??
            (!rawErrorCode && status === "failed"
              ? "SOCIAL_POST_IMAGE_GENERATION_FAILED"
              : null);
        const projectedLastRepairErrorCode =
          lastRepairErrorCode ??
          (!rawLastRepairErrorCode && entry.lastRepairStatus === "failed"
            ? "SOCIAL_POST_IMAGE_GENERATION_FAILED"
            : null);
        const projectedAdCopy = record(entry.adCopy ?? entry.adCopyOverride);
        const imagePrompt =
          typeof entry.imagePrompt === "string" ? entry.imagePrompt : "";
        const negativePrompt =
          typeof entry.negativePrompt === "string" ? entry.negativePrompt : "";
        return [
          variant,
          {
            status: completedImageMissing ? "failed" : projectedStatus,
            imageUrl:
              projectedStatus === "completed" || projectedStatus === "review_required"
                ? imageUrl
                : null,
            transparentTopFraction:
              Number(entry.transparentTopFraction) === 0.7 ? (0.7 as const) : null,
            sourceLabel: stagedTextOrEmpty(entry.sourceLabel).slice(0, 240),
            ...(imagePrompt ? { imagePrompt } : {}),
            ...(negativePrompt ? { negativePrompt } : {}),
            ...(projectedAdCopy.headline
              ? {
                  adCopy: {
                    headline: stagedTextOrEmpty(projectedAdCopy.headline).slice(0, 160),
                    supporting: stagedTextOrEmpty(projectedAdCopy.supporting).slice(0, 240),
                    points: Array.isArray(projectedAdCopy.points)
                      ? projectedAdCopy.points
                          .filter(
                            (point: unknown): point is string =>
                              typeof point === "string"
                          )
                          .slice(0, 3)
                          .map((point: string) => point.slice(0, 180))
                      : [],
                    cta: stagedTextOrEmpty(projectedAdCopy.cta).slice(
                      0,
                      120
                    ),
                  },
                }
              : {}),
            ...(projectedErrorCode ? { errorCode: projectedErrorCode } : {}),
            lastRepairStatus:
              entry.lastRepairStatus === "failed" ||
              entry.lastRepairStatus === "completed"
                ? entry.lastRepairStatus
                : null,
            ...(projectedLastRepairErrorCode
              ? { lastRepairErrorCode: projectedLastRepairErrorCode }
              : {}),
            failureStage: STAGED_SOCIAL_IMAGE_FAILURE_STAGES.has(
              stagedTextOrEmpty(entry.failureStage)
            )
              ? stagedTextOrEmpty(entry.failureStage)
              : null,
            repairRequested: entry.repairRequested === true,
            reviewRequested: entry.reviewRequested === true,
            progress: Number.isFinite(Number(entry.progress))
              ? Math.max(0, Math.min(100, Number(entry.progress)))
              : null,
            promptCreditsUsed:
              Number.isFinite(Number(entry.promptCreditsUsed)) &&
              Number(entry.promptCreditsUsed) >= 0
                ? Number(entry.promptCreditsUsed)
                : null,
            imageCreditsUsed:
              Number.isFinite(Number(entry.imageCreditsUsed)) &&
              Number(entry.imageCreditsUsed) >= 0
                ? Number(entry.imageCreditsUsed)
                : null,
            createdAt: stagedTextOrEmpty(entry.createdAt).slice(0, 64),
          },
        ];
      })
    ),
  };
}

export function projectStagedSocialPostImagesForTest(value: unknown) {
  return stagedSocialPostImagesProjection(value);
}

function requireStagedImageArtifactHash(shot: {
  shotId: number;
  imageArtifactHash?: string | null;
}): string {
  const hash = shot.imageArtifactHash?.trim();
  if (!hash) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `staged_approved_image_hash_missing:shot-${shot.shotId}`,
    });
  }
  return hash;
}

function assertStagedVideoPromptImageReady(input: {
  shotId: number;
  shot:
    | {
        imageArtifactUrl?: string | null;
        imageArtifactHash?: string | null;
        productFidelity?: unknown;
      }
    | undefined;
  checkpoints: Array<{
    shotId?: number | null;
    kind: string;
    state: string;
    revision?: number;
    contentHash?: string | null;
  }>;
  forSpeakerDetection?: boolean;
  allowAwaitingImageResult?: boolean;
  allowProductFidelityReview?: boolean;
}) {
  const currentImageResult = input.checkpoints
    .filter(
      checkpoint =>
        checkpoint.shotId === input.shotId &&
        checkpoint.kind === "image_result" &&
        checkpoint.state !== "superseded"
    )
    .sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0];
  const imageHash = input.shot?.imageArtifactHash?.trim();
  if (
    !imageHash ||
    !safeArtifactUrl(input.shot.imageArtifactUrl) ||
    currentImageResult?.contentHash !== imageHash ||
    (currentImageResult.state !== "approved" &&
      !(
        (input.forSpeakerDetection || input.allowAwaitingImageResult) &&
        currentImageResult.state === "awaiting"
      ))
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: input.forSpeakerDetection
        ? "staged_image_artifact_missing"
        : `staged_video_prompt_requires_approved_image:shot-${input.shotId}`,
    });
  }
}

export function assertStagedVideoPromptImageReadyForTest(input: {
  shotId: number;
  shot:
    | {
        imageArtifactUrl?: string | null;
        imageArtifactHash?: string | null;
        productFidelity?: unknown;
      }
    | undefined;
  checkpoints: Array<{
    shotId?: number | null;
    kind: string;
    state: string;
    revision?: number;
    contentHash?: string | null;
  }>;
  forSpeakerDetection?: boolean;
  allowAwaitingImageResult?: boolean;
  allowProductFidelityReview?: boolean;
}) {
  assertStagedVideoPromptImageReady(input);
}

function stagedTextOrEmpty(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stagedTaskStatus(
  stagedPipeline: Record<string, any> | null | undefined,
  key: string
): string | null {
  const task = stagedPipeline?.tasks?.[key];
  const status = typeof task?.status === "string" ? task.status.trim() : "";
  return status || null;
}

function areAllWorkerTargetsPromptOnly(targets: unknown[]) {
  return (
    targets.length > 0 &&
    targets.every(target => record(target).promptOnly === true)
  );
}

export function areAllWorkerTargetsPromptOnlyForTest(targets: unknown[]) {
  return areAllWorkerTargetsPromptOnly(targets);
}

class StagedMediaTaskInFlightError extends Error {
  readonly class = "retryable" as const;
  readonly diagnosticCode = "staged_media_task_in_flight";

  constructor() {
    super("Waiting for the current shot media task to finish");
    this.name = "StagedMediaTaskInFlightError";
  }
}

/**
 * A media-producing operation that also replaces its prompt must not race a
 * render already submitted for the same shot. Prompt-only repairs do not use
 * this guard: they are independent worker jobs and supersede the active media
 * task reference when the replacement prompt is committed.
 */
export function assertStagedShotMediaSettledBeforePromptApply(
  stagedPipeline: Record<string, any> | null | undefined,
  shotId: number
) {
  const hasActiveTask = [`image:${shotId}`, `video:${shotId}`].some(key =>
    ["pending", "processing", "submitted"].includes(
      stagedTaskStatus(stagedPipeline, key) ?? ""
    )
  );
  if (hasActiveTask) throw new StagedMediaTaskInFlightError();
}

function removeStagedTasksInvalidatedByPrompt(
  stagedPipeline: Record<string, any> | null | undefined,
  targets: Array<{
    shotId: number;
    stage: "image" | "video";
    promptOnly?: boolean;
  }>
) {
  const tasks = record(stagedPipeline?.tasks);
  return Object.fromEntries(
    Object.entries(tasks).filter(
      ([key]) =>
        !targets.some(
          target =>
            key === `${target.stage}:${target.shotId}` ||
            (target.stage === "image" &&
              !target.promptOnly &&
              key === `video:${target.shotId}`)
        )
    )
  );
}

export function removeStagedTasksInvalidatedByPromptForTest(
  stagedPipeline: Record<string, any> | null | undefined,
  targets: Array<{ shotId: number; stage: "image" | "video" }>
) {
  return removeStagedTasksInvalidatedByPrompt(stagedPipeline, targets);
}

function operationFromWorkerJob(
  job: { id: string; inputJson: Record<string, unknown> },
  run: StagedCheckpointRun
) {
  const operationId =
    typeof job.inputJson.operationId === "string"
      ? job.inputJson.operationId
      : job.id;
  const metadata = parseStagedMetadata(run);
  return buildStagedOperationEnvelope({
    operationId,
    runId: run.id,
    stateDigest: stagedMetadataStateDigest(metadata),
    planRevision: metadata.stagedSequentialStoryboard.planRevision,
  });
}

function stagedResultIdempotencyKey(requestKey: string): string {
  const digest = createHash("sha256").update(requestKey).digest("hex");
  return `marketplace-auto-review-result:${digest}`;
}

type StagedMetadataInitializationStatus = {
  status:
    | "dispatch_pending"
    | "queued"
    | "running"
    | "waiting_external"
    | "retrying"
    | "delayed"
    | "failed"
    | "cancelled"
    | "needs_attention";
  attempt: number | null;
  maxAttempts: number | null;
  nextRetryAt: string | null;
  lastProgressAt: string | null;
  manualRetryAttempts?: number;
  retryAvailable?: boolean;
};

function stagedInitializationTimestamp(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return null;
}

function stagedInitializationStatusFromJobStatus(
  value: unknown
): StagedMetadataInitializationStatus["status"] {
  const status = String(value ?? "").toLowerCase();
  if (["queued", "pending"].includes(status)) return "queued";
  if (
    ["leased", "claimed", "preparing", "running", "uploading", "publishing", "indexing"].includes(status)
  ) {
    return "running";
  }
  if (status === "waiting_external") return "waiting_external";
  if (["retry_scheduled", "retry"].includes(status)) return "retrying";
  if (["failed", "expired", "dead_lettered"].includes(status)) return "failed";
  if (["cancelled", "canceled"].includes(status)) return "cancelled";
  // A successful Worker without persisted staged metadata is a reconciliation
  // problem. Do not tell the user it is still running or restart it silently.
  return "needs_attention";
}

async function getStagedMetadataInitializationStatus(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  run: StagedCheckpointRun
): Promise<StagedMetadataInitializationStatus> {
  const tenantId = String(run.tenantId ?? "").trim();
  if (!tenantId) {
    return {
      status: "needs_attention",
      attempt: null,
      maxAttempts: null,
      nextRetryAt: null,
      lastProgressAt: null,
    };
  }

  // Manual retries get a new durable idempotency key. Read the current key
  // from the run so status and metadata recovery follow that attempt instead
  // of continuing to report the first failed job.
  const initializationControl = record(
    record(run.metadataJson).initializationControl
  );
  const currentInitializationKey =
    typeof initializationControl.workerJobIdempotencyKey === "string" &&
    initializationControl.workerJobIdempotencyKey.trim()
      ? initializationControl.workerJobIdempotencyKey.trim()
      : null;
  const manualRetryAttempts = Number(
    initializationControl.manualRetryAttempts ?? 0
  );
  const retryAvailable =
    Number.isSafeInteger(manualRetryAttempts) &&
    manualRetryAttempts >= 0 &&
    manualRetryAttempts < 20;
  const workerJob = currentInitializationKey
    ? await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        db,
        tenantId,
        currentInitializationKey
      )
    : (await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        db,
        tenantId,
        `marketplace-auto-review:${run.id}:initialize:v1`
      )) ??
      (await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        db,
        tenantId,
        `marketplace-auto-review:${run.id}:staged-metadata-init:v1`
      ));

  if (workerJob) {
    const workerStatus = stagedInitializationStatusFromJobStatus(workerJob.status);
    if (
      STAGED_TERMINAL_RUN_STATUSES.has(String(run.status)) &&
      ["dispatch_pending", "queued", "running", "waiting_external", "retrying"].includes(workerStatus)
    ) {
      return {
        status: "needs_attention",
        attempt: Number.isFinite(Number(workerJob.attempt))
          ? Number(workerJob.attempt)
          : null,
        maxAttempts: Number.isFinite(Number(workerJob.maxAttempts))
          ? Number(workerJob.maxAttempts)
          : null,
        nextRetryAt: stagedInitializationTimestamp(workerJob.nextRetryAt),
        lastProgressAt: stagedInitializationTimestamp(
          workerJob.heartbeatAt ?? workerJob.startedAt ?? workerJob.scheduledAt ?? workerJob.createdAt
        ),
      };
    }
    if (String(run.status) === "cancelled") {
      return {
        status: "cancelled",
        attempt: Number.isFinite(Number(workerJob.attempt))
          ? Number(workerJob.attempt)
          : null,
        maxAttempts: Number.isFinite(Number(workerJob.maxAttempts))
          ? Number(workerJob.maxAttempts)
          : null,
        nextRetryAt: stagedInitializationTimestamp(workerJob.nextRetryAt),
        lastProgressAt: stagedInitializationTimestamp(
          workerJob.heartbeatAt ?? workerJob.startedAt ?? workerJob.scheduledAt ?? workerJob.createdAt
        ),
      };
    }
    if (String(run.status) === "completed") {
      return {
        status: "needs_attention",
        attempt: Number.isFinite(Number(workerJob.attempt))
          ? Number(workerJob.attempt)
          : null,
        maxAttempts: Number.isFinite(Number(workerJob.maxAttempts))
          ? Number(workerJob.maxAttempts)
          : null,
        nextRetryAt: stagedInitializationTimestamp(workerJob.nextRetryAt),
        lastProgressAt: stagedInitializationTimestamp(
          workerJob.heartbeatAt ?? workerJob.startedAt ?? workerJob.scheduledAt ?? workerJob.createdAt
        ),
      };
    }
    const [dispatchOutbox] = await db
      .select({
        publishedAt: workerJobOutbox.publishedAt,
        cancelledAt: workerJobOutbox.cancelledAt,
        quarantinedAt: workerJobOutbox.quarantinedAt,
        failedReason: workerJobOutbox.failedReason,
        publishAttempts: workerJobOutbox.publishAttempts,
        nextAttemptAt: workerJobOutbox.nextAttemptAt,
        updatedAt: workerJobOutbox.updatedAt,
        createdAt: workerJobOutbox.createdAt,
      })
      .from(workerJobOutbox)
      .where(eq(workerJobOutbox.workerJobId, workerJob.id))
      .orderBy(desc(workerJobOutbox.createdAt))
      .limit(1);

    let status = workerStatus;
    let lastProgressAt = stagedInitializationTimestamp(
      workerJob.heartbeatAt ??
        workerJob.startedAt ??
        workerJob.scheduledAt ??
        workerJob.createdAt
    );
    let attempt = workerJob.attempt;
    let maxAttempts = workerJob.maxAttempts;
    let nextRetryAt = stagedInitializationTimestamp(workerJob.nextRetryAt);

    if (
      ["failed", "cancelled", "needs_attention"].includes(workerStatus)
    ) {
      return {
        status: workerStatus,
        attempt: Number.isFinite(Number(attempt)) ? Number(attempt) : null,
        maxAttempts: Number.isFinite(Number(maxAttempts))
          ? Number(maxAttempts)
          : null,
        nextRetryAt,
        lastProgressAt,
        ...(workerStatus === "failed"
          ? { manualRetryAttempts, retryAvailable }
          : {}),
      };
    }

    if (dispatchOutbox?.quarantinedAt) {
      status = "needs_attention";
      lastProgressAt = stagedInitializationTimestamp(dispatchOutbox.updatedAt);
    } else if (dispatchOutbox?.cancelledAt) {
      status = "cancelled";
      lastProgressAt = stagedInitializationTimestamp(dispatchOutbox.updatedAt);
    } else if (!dispatchOutbox?.publishedAt && dispatchOutbox) {
      status = dispatchOutbox.failedReason ? "retrying" : "dispatch_pending";
      attempt = dispatchOutbox.publishAttempts;
      maxAttempts = null;
      nextRetryAt = stagedInitializationTimestamp(
        dispatchOutbox.nextAttemptAt
      );
      lastProgressAt = stagedInitializationTimestamp(
        dispatchOutbox.updatedAt ?? dispatchOutbox.createdAt
      );
    }

    const isDelayed =
      ["dispatch_pending", "queued", "running", "waiting_external", "retrying"].includes(status) &&
      lastProgressAt !== null &&
      Date.now() - Date.parse(lastProgressAt) > 10 * 60_000;
    return {
      status: isDelayed ? "delayed" : status,
      attempt: Number.isFinite(Number(attempt)) ? Number(attempt) : null,
      maxAttempts: Number.isFinite(Number(maxAttempts))
        ? Number(maxAttempts)
        : null,
      nextRetryAt,
      lastProgressAt,
      ...(status === "failed" ? { manualRetryAttempts, retryAvailable } : {}),
    };
  }

  const control = record(record(run.metadataJson).initializationControl);
  const controlStatus = String(control.status ?? "").toLowerCase();
  const queuedAt = stagedInitializationTimestamp(
    control.queuedAt ?? run.updatedAt ?? run.createdAt
  );
  const isDelayed =
    ["queued", "running"].includes(controlStatus) &&
    queuedAt !== null &&
    Date.now() - Date.parse(queuedAt) > 10 * 60_000;

  if (controlStatus === "failed" || String(run.status) === "failed") {
    return {
      status: "failed",
      attempt: null,
      maxAttempts: null,
      nextRetryAt: null,
      lastProgressAt: stagedInitializationTimestamp(run.updatedAt),
      manualRetryAttempts,
      retryAvailable,
    };
  }
  if (String(run.status) === "cancelled" || controlStatus === "cancelled") {
    return {
      status: "cancelled",
      attempt: null,
      maxAttempts: null,
      nextRetryAt: null,
      lastProgressAt: stagedInitializationTimestamp(run.updatedAt),
    };
  }
  if (String(run.status) === "completed") {
    return {
      status: "needs_attention",
      attempt: null,
      maxAttempts: null,
      nextRetryAt: null,
      lastProgressAt: stagedInitializationTimestamp(run.updatedAt),
    };
  }
  if (controlStatus === "queued" || controlStatus === "running") {
    return {
      status: isDelayed ? "delayed" : "dispatch_pending",
      attempt: null,
      maxAttempts: null,
      nextRetryAt: null,
      lastProgressAt: queuedAt,
    };
  }
  return {
    status: "needs_attention",
    attempt: null,
    maxAttempts: null,
    nextRetryAt: null,
    lastProgressAt: stagedInitializationTimestamp(run.updatedAt),
  };
}

const INITIALIZATION_RETRY_ACTIVE_STATUSES = [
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

const INITIALIZATION_RETRY_TERMINAL_STATUSES = new Set([
  "failed",
  "expired",
  "dead_lettered",
  "cancelled",
  "canceled",
]);

/** Retry failed staged story initialization on the same run, with a new queue key. */
export async function retryStagedAutoReviewInitialization(input: {
  runId: string;
  auth: StagedCheckpointAuth;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const tenantId = input.auth.tenantId?.trim();
  if (!tenantId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_run_tenant_required",
    });
  }

  return db.transaction(async tx => {
    const [run] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          eq(marketplaceAutoReviewRuns.tenantId, tenantId)
        )
      )
      .limit(1);
    if (!run) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Auto review run not found" });
    }

    const metadata = record(run.metadataJson);
    const initialization = record(metadata.initializationControl);
    if (
      metadata.planningArchitecture !== "staged_two_skill_v2" ||
      Number(initialization.schemaVersion) !== 1 ||
      !record(initialization.input).outputMode
    ) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_auto_review_initialization_retry_unavailable",
      });
    }
    if (
      StagedSequentialStoryboardMetadataV1Schema.safeParse(run.metadataJson)
        .success
    ) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_auto_review_initialization_already_completed",
      });
    }
    if (!["failed", "running"].includes(String(run.status))) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_auto_review_initialization_not_failed",
      });
    }

    const previousRetryCount = Number(initialization.manualRetryAttempts ?? 0);
    if (
      !Number.isSafeInteger(previousRetryCount) ||
      previousRetryCount < 0 ||
      previousRetryCount >= 20
    ) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_auto_review_initialization_retry_limit",
      });
    }

    const currentKey =
      typeof initialization.workerJobIdempotencyKey === "string" &&
      initialization.workerJobIdempotencyKey.trim()
        ? initialization.workerJobIdempotencyKey.trim()
        : `marketplace-auto-review:${run.id}:initialize:v1`;
    const currentJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
      tx,
      tenantId,
      currentKey
    );
    if (
      !currentJob ||
      !INITIALIZATION_RETRY_TERMINAL_STATUSES.has(String(currentJob.status))
    ) {
      throw new TRPCError({
        code: currentJob ? "CONFLICT" : "PRECONDITION_FAILED",
        message: currentJob
          ? "staged_auto_review_initialization_worker_active"
          : "staged_auto_review_initialization_job_missing",
      });
    }

    const activeJobs = await tx
      .select({ id: workerJobs.id })
      .from(workerJobs)
      .where(
        and(
          eq(workerJobs.tenantId, tenantId),
          eq(workerJobs.jobType, MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE),
          inArray(workerJobs.status, [...INITIALIZATION_RETRY_ACTIVE_STATUSES] as any),
          sql`${workerJobs.inputJson}->>'runId' = ${run.id}`
        )
      )
      .limit(1);
    if (activeJobs.length > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "staged_auto_review_initialization_worker_active",
      });
    }

    const nextRetryCount = previousRetryCount + 1;
    const nextKey = `marketplace-auto-review:${run.id}:initialize:v1:manual-retry:${nextRetryCount}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const nextMetadata = {
      ...metadata,
      initializationControl: {
        ...initialization,
        schemaVersion: 1,
        status: "queued",
        queuedAt: nowIso,
        manualRetryAttempts: nextRetryCount,
        lastManualRetryAt: nowIso,
        workerJobIdempotencyKey: nextKey,
      },
    };
    const [updated] = await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        status: "running",
        errorMessage: null,
        completedAt: null,
        metadataJson: nextMetadata as Record<string, any>,
        updatedAt: now,
      })
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, run.id),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          eq(marketplaceAutoReviewRuns.tenantId, tenantId),
          eq(marketplaceAutoReviewRuns.status, run.status),
          eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
        )
      )
      .returning({ id: marketplaceAutoReviewRuns.id });
    if (!updated) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }

    await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
      query: tx,
      admission: {
        tenantId,
        userId: input.auth.userId,
        runId: run.id,
        operation: { operation: "initialize_run", runId: run.id },
        idempotencyKey: nextKey,
        priority: 20,
      },
    });
    return {
      runId: run.id,
      status: "queued" as const,
      manualRetryAttempt: nextRetryCount,
    };
  });
}

export function buildMarketplaceAutoReviewImageTaskRecoveryPredicate(
  taskIds: readonly string[]
) {
  if (taskIds.length === 0) return sql`false`;
  return sql`id::text IN (${sql.join(
    taskIds.map(taskId => sql`${taskId}`),
    sql`, `
  )})`;
}

export async function getStagedAutoReviewCheckpointState(
  runId: string,
  auth: StagedCheckpointAuth
) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const initialRun = await requireOwnedRun(db, runId, auth);
  const parsedMetadata = StagedSequentialStoryboardMetadataV1Schema.safeParse(
    initialRun.metadataJson
  );
  if (!parsedMetadata.success) {
    return {
      runId: initialRun.id,
      runStatus: initialRun.status,
      currentStage: initialRun.currentStage,
      metadataInitializationPending: true,
      initializationStatus: await getStagedMetadataInitializationStatus(
        db,
        initialRun
      ),
    };
  }
  const run = initialRun;
  let metadata = parsedMetadata.data;
  const persisted = true;

  const initialPipelineTasks = record(record(metadata.stagedPipeline).tasks);
  const missingStoryboardTaskIds =
    metadata.stagedSequentialStoryboard.shots.flatMap(shot => {
      const task = record(initialPipelineTasks[`image:${shot.shotId}`]);
      return stagedTextOrEmpty(task.taskId) &&
        (stagedTextOrEmpty(task.status) !== "completed" ||
          !stagedTextOrEmpty(shot.imageArtifactUrl) ||
          !stagedTextOrEmpty(shot.imageArtifactHash))
        ? [stagedTextOrEmpty(task.taskId)]
        : [];
    });
  const socialPostImageTaskIds =
    getMarketplaceAutoReviewSocialPostImageRecoveryTaskIds(metadata);
  const recoveryTaskIds = [
    ...new Set([...missingStoryboardTaskIds, ...socialPostImageTaskIds]),
  ];
  if (recoveryTaskIds.length > 0) {
    const taskResult = await db.execute(sql`
      SELECT id, task_id, media_type, status, model, result_url, created_at, completed_at, parameters
      FROM media_tasks
      WHERE user_id = ${run.userId}
        AND tenant_id IS NOT DISTINCT FROM ${run.tenantId}
        AND media_type = 'image'
        AND ${buildMarketplaceAutoReviewImageTaskRecoveryPredicate(
          recoveryTaskIds
        )}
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
    const recoveredStoryboardMetadata = recoverMarketplaceAutoReviewStagedShotImages(
      metadata,
      recoveredRefs
    ) as typeof metadata;
    const socialCandidates =
      findMarketplaceAutoReviewSocialPostImageRecoveryCandidates(
        metadata,
        recoveredRefs
      );
    const durableSocialRecoveries: DurableSocialPostImageRecovery[] = [];
    if (socialCandidates.length > 0) {
      const tenantId = requireStagedTenantId(auth.tenantId, run.tenantId);
      for (const candidate of socialCandidates) {
        try {
          const durable = await ensureMarketplaceAutoReviewMediaUrlDurable({
            tenantId,
            runId: run.id,
            sourceUrl: candidate.resultUrl,
            mediaType: "image",
            purpose: candidate.unitId,
            identity: candidate.taskId,
          });
          const storageKey = safeSocialPostImageStorageKey({
            tenantId,
            runId: run.id,
            variant: candidate.variant,
            value: durable.storageKey,
          });
          if (!storageKey) continue;
          durableSocialRecoveries.push({ ...candidate, storageKey });
        } catch {
          console.warn("[auto-review] completed social image recovery storage failed", {
            runId: run.id,
            taskId: candidate.taskId,
          });
        }
      }
    }
    const recoveredMetadata = applyMarketplaceAutoReviewSocialPostImageRecovery(
      recoveredStoryboardMetadata,
      durableSocialRecoveries
    ) as typeof metadata;
    if (JSON.stringify(recoveredMetadata) !== JSON.stringify(metadata)) {
      // Compare the complete JSON value before writing so a prompt edit or a
      // parallel tab's task replacement cannot be overwritten by this repair.
      const repaired = await db
        .update(marketplaceAutoReviewRuns)
        .set({ metadataJson: recoveredMetadata, updatedAt: new Date() })
        .where(
          and(
            eq(marketplaceAutoReviewRuns.id, run.id),
            eq(marketplaceAutoReviewRuns.userId, auth.userId),
            sql`${marketplaceAutoReviewRuns.tenantId} IS NOT DISTINCT FROM ${run.tenantId}`,
            sql`${marketplaceAutoReviewRuns.metadataJson} = ${JSON.stringify(initialRun.metadataJson)}::jsonb`
          )
        )
        .returning({ id: marketplaceAutoReviewRuns.id });
      if (repaired.length > 0) metadata = recoveredMetadata;
    }
  }

  const base = record(run.metadataJson);
  const finalRenderSettings = readStagedFinalRenderSettings(metadata, { includeSuggestions: true });
  const anchors = record(base.referenceAnchors);
  const emotionalDirection = record(anchors.emotionalDirection);
  const reviewTone =
    typeof emotionalDirection.primaryEmotion === "string"
      ? emotionalDirection.primaryEmotion
      : typeof anchors.reviewTone === "string"
        ? anchors.reviewTone
        : null;
  const storytellingStructure =
    typeof anchors.storytellingStructure === "string"
      ? anchors.storytellingStructure
      : null;
  const visualStyle = isMarketplaceAutoReviewVisualStyle(anchors.visualStyle)
    ? anchors.visualStyle
    : null;
  const languagePlan = requireStagedLanguagePlanFromMetadata(
    metadata as Record<string, any>
  );
  const stagedPipeline = metadata.stagedPipeline;
  const affiliateLinkRows = run.productId
    ? await db
        .select({ affiliateUrl: marketplaceProductAffiliateLinks.affiliateUrl })
        .from(marketplaceProductAffiliateLinks)
        .where(
          and(
            eq(marketplaceProductAffiliateLinks.productId, run.productId),
            eq(marketplaceProductAffiliateLinks.userId, auth.userId)
          )
        )
        .orderBy(
          asc(marketplaceProductAffiliateLinks.createdAt),
          asc(marketplaceProductAffiliateLinks.id)
        )
    : [];
  const affiliateUrls: string[] = [];
  for (const row of affiliateLinkRows) {
    const affiliateUrl = row.affiliateUrl?.trim();
    if (!affiliateUrl || affiliateUrls.includes(affiliateUrl)) continue;
    try {
      const parsedUrl = new URL(affiliateUrl);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        continue;
      }
    } catch {
      continue;
    }
    affiliateUrls.push(affiliateUrl);
    if (affiliateUrls.length === 10) break;
  }
  // The rendered MP4 exists as soon as the worker job completes and publishes
  // its artifact. `metadata.renderUrl` is only written LATER, by Library
  // finalization, which enforces separate compliance gates (warning-overlay
  // OCR evidence, continuity QA). Field incident 2026-07-30: a render finished
  // successfully and was published as a library item, but finalization kept
  // failing its warning-overlay gate, so the panel showed nothing at all and
  // the user had no way to watch or download a video they had already paid
  // for. Surface the artifact directly; finalization staying blocked is a
  // separate (and correct) signal, not a reason to hide the file.
  const renderJobIdForArtifact =
    stagedTextOrEmpty((metadata as Record<string, any>).renderJobId) ||
    stagedTextOrEmpty((run as Record<string, any>).renderJobId);
  const privateRenderDraft = readMarketplacePrivateRenderDraft(base.privateRenderDraft, renderJobIdForArtifact);
  let publishedRenderArtifactUrl = "";
  if (
    renderJobIdForArtifact &&
    !privateRenderDraft &&
    !stagedTextOrEmpty((metadata as Record<string, any>).renderUrl)
  ) {
    const [renderJobRow] = await db
      .select({ outputJson: workerJobs.outputJson, status: workerJobs.status })
      .from(workerJobs)
      .where(and(
        eq(workerJobs.id, renderJobIdForArtifact),
        eq(workerJobs.requestedByUserId, auth.userId),
        eq(workerJobs.tenantId, requireStagedTenantId(auth.tenantId, run.tenantId))
      ))
      .limit(1);
    if (renderJobRow && renderJobRow.status === "completed") {
      const output = (renderJobRow.outputJson ?? {}) as Record<string, any>;
      const published = Array.isArray(output.publishedArtifacts)
        ? output.publishedArtifacts
        : [];
      publishedRenderArtifactUrl =
        published
          .map((entry: any) => stagedTextOrEmpty(entry?.sourceUrl))
          .find(Boolean) ?? "";
    }
  }

  const productReferences = currentStagedProductReferenceAssessment(base);
  const stagedShots = metadata.stagedSequentialStoryboard.shots.map(shot => {
    const imageEditCandidate = record(
      record((metadata as any).sequentialImageEditCandidates)[String(shot.shotId)]
    );
    const detail = stagedPipeline?.plan?.shots?.find((item: StagedStoryArcPlan["shots"][number]) => item.shotId === shot.shotId) ?? {};
    const promptGeneration = record(stagedPipeline?.promptGeneration);
    const standaloneDetection = record(
      promptGeneration[`person_detection:${shot.shotId}`]
    );
    const currentFrameDetection =
      standaloneDetection.sourceImageHash === shot.imageArtifactHash &&
      Array.isArray(standaloneDetection.detectedPeople)
        ? standaloneDetection.detectedPeople
        : null;
    const videoDetectionRecord = record(
      promptGeneration[`video:${shot.shotId}`]
    );
    const generatedDetection =
      currentFrameDetection ??
      (videoDetectionRecord.sourceImageHash === shot.imageArtifactHash
        ? videoDetectionRecord.detectedPeople
        : null);
    const plan = record(stagedPipeline?.plan) as unknown as StagedStoryArcPlan;
    const productVisible = Boolean(detail.shotId && plan.product &&
      isStagedProductVisibleInShot(detail, plan.product.productName, plan.contentMode));
    const imageTask = record(stagedPipeline?.tasks?.[`image:${shot.shotId}`]);
    const sentReferences = Array.isArray(imageTask.productReferenceSet?.urls)
      ? imageTask.productReferenceSet.urls as unknown[]
      : null;
    const currentBindings = readCurrentStagedSpeakerVisualBindings({
      shot: shot as unknown as Record<string, any>,
      metadata: metadata as unknown as Record<string, any>,
      plan,
      shotId: shot.shotId,
    });
    const planCast = Array.isArray(plan.cast) ? plan.cast : [];
    const safeDialogue = removeStagedMinorDialogueLines(shot.dialogue, planCast);
    const namedDialogueTurns = parseStagedDialogueTurns(safeDialogue, planCast);
    const displayDialogue = namedDialogueTurns?.length
      ? renderStagedDialogueFromTurns(namedDialogueTurns)
      : normalizeStagedDialogueTranscript(shot.dialogue);
    const storyAnimationPlan = base.hybridShotPlanning === true
      ? planHybridStoryAnimationPreview([
          {
            shotId: shot.shotId,
            dialogue: safeDialogue,
            dialogueTurns: namedDialogueTurns,
            visualIntent:
              stagedTextOrEmpty(detail.approvedShotAction) ||
              stagedTextOrEmpty(detail.visualSummary),
          },
        ])[0]
      : null;
    const shotCastInShot = (shot as any).castInShot ?? (detail as any).castInShot;
    const declaredShotCastIds = Array.isArray(shotCastInShot) && shotCastInShot.length > 0
      ? new Set(shotCastInShot)
      : null;
    const visibleCast = planCast.filter(
      member => !declaredShotCastIds || declaredShotCastIds.has(member.castId)
    );
    const hasOnlyMinorsInShot = visibleCast.length > 0 && visibleCast.every(isStagedCastMemberMinor);
    const dialogueSpeakers = getStagedDialogueSpeakerLabels(
      safeDialogue,
      planCast,
      shotCastInShot
    );
    const dialogueDeliveryMode = !safeDialogue.trim()
      ? "silent"
      : dialogueSpeakers.length > 0 && !selectHybridInsert(base, shot.shotId)
        ? "on_camera"
        : "off_camera_voiceover";
    const promptCheckpointReady = (
      kind: "image_prompt" | "video_prompt",
      prompt: string | null | undefined,
      promptHash: string | null | undefined
    ) => Boolean(
      prompt?.trim() &&
      promptHash &&
      metadata.stagedSequentialStoryboard.reviewCheckpoints.some(
        checkpoint =>
          checkpoint.kind === kind &&
          checkpoint.shotId === shot.shotId &&
          checkpoint.state === "approved" &&
          checkpoint.contentHash === promptHash
      )
    );
    const speakerVisualBindingsComplete =
      findStagedVideoPromptShotsMissingSpeakerBindings({
        metadata: metadata as unknown as Record<string, any>,
        plan,
        targets: [
          { shotId: shot.shotId, stage: "video", refreshPrompt: true },
        ],
      }).length === 0;
    return {
      shotId: shot.shotId,
      revision: shot.revision,
      state: shot.state,
      storySummary: shot.storySummary,
      dialogue: displayDialogue,
      dialogueDeliveryMode,
      hasOnlyMinorsInShot,
      speakerFallbackName: (() => {
        return stagedDialogueSpeakerLabels(safeDialogue).length === 0 && dialogueSpeakers.length === 1
          ? dialogueSpeakers[0]
          : null;
      })(),
      title: detail.title ?? null,
      visualSummary: detail.visualSummary ?? null,
      emotionalDirection: detail.emotionalDirection ?? null,
      emotionalDirectionOverride: detail.emotionalDirectionOverride ?? null,
      approvedShotAction: shot.approvedShotAction ?? null,
      imagePrompt: shot.imagePrompt ?? null,
      videoPrompt: shot.videoPrompt ?? null,
      productPreviewVideoId: productVisible && typeof (shot as any).productPreviewVideoId === "string"
        ? (shot as any).productPreviewVideoId
        : null,
      storyAnimationPlan,
      storyAnimation: finalRenderSettings.storyAnimations?.find(
        item => item.shotId === shot.shotId
      ) ?? null,
      imagePromptReady: promptCheckpointReady(
        "image_prompt",
        shot.imagePrompt,
        shot.imagePromptHash
      ),
      videoPromptReady: promptCheckpointReady(
        "video_prompt",
        shot.videoPrompt,
        shot.videoPromptHash
      ),
      imageArtifactHash: shot.imageArtifactHash,
      videoArtifactHash: shot.videoArtifactHash,
      // Result URLs are returned only as bounded media evidence. Provider
      // task IDs, storage keys, and raw diagnostics remain server-only.
      imageArtifactUrl: safeArtifactUrl(shot.imageArtifactUrl),
      imageEditCandidate: Object.keys(imageEditCandidate).length
        ? {
            status: stagedTextOrEmpty(imageEditCandidate.status),
            instruction: stagedTextOrEmpty(imageEditCandidate.instruction),
            beforeUrl: safeArtifactUrl(imageEditCandidate.beforeUrl),
            afterUrl: safeArtifactUrl(imageEditCandidate.afterUrl),
            errorMessage: stagedTextOrEmpty(imageEditCandidate.errorMessage),
          }
        : null,
      productReferenceUrls: (productVisible
        ? Array.isArray((shot as any).productReferenceUrls)
          ? (shot as any).productReferenceUrls
              .map((url: unknown) => String(url ?? "").trim())
              .filter((url: string) =>
                requireStagedReferenceManifest(base).some((item: any) =>
                  (item.role === "product" || item.role === "product_angle") && item.url === url
                )
              )
          : productReferences.urls
        : [])
        .map(safeProductReferenceUrl).filter((url): url is string => Boolean(url)),
      usesCustomProductReferences: Array.isArray((shot as any).productReferenceUrls),
      generatedProductReferenceUrl: safeArtifactUrl(sentReferences?.[0]),
      productReferenceNeedsSelection: productVisible &&
        stagedProductReferenceNeedsSelection(productReferences.status, productReferences.bundle),
      productFidelity: getStagedProductFidelity(shot),
      ...(productVisible ? {
        productTruthEvidence: projectStagedProductTruthEvidence({
          imageArtifactHash: shot.imageArtifactHash,
          productFidelity: getStagedProductFidelity(shot),
          referenceManifestHash: stagedTextOrEmpty(stagedPipeline?.plan?.referenceManifestHash) || undefined,
          product: { sku: record(base.productTruth).sku, variant: record(base.productTruth).variant },
        }),
      } : {}),
      videoArtifactUrl: safeArtifactUrl(shot.videoArtifactUrl),
      imageTaskStatus: stagedTaskStatus(stagedPipeline, `image:${shot.shotId}`),
      videoTaskStatus: stagedTaskStatus(stagedPipeline, `video:${shot.shotId}`),
      // Per-shot cast (`planning/marketplace-four-character-cast/plan.md`).
      // Presence is authored by the story planner (plan shot) but can be
      // overridden by the user (state shot), so the state wins when present;
      // looks and beats are state-only and plan-only respectively.
      castInShot:
        (shot as any).castInShot ?? (detail as any).castInShot ?? null,
      castLooks: (shot as any).castLooks ?? null,
      supportingBeats: (detail as any).supportingBeats ?? null,
      detectedPeople: Array.isArray(generatedDetection)
        ? generatedDetection
            .filter((person: any) =>
              typeof person?.id === "string" &&
              typeof person?.appearance === "string" &&
              person.boundingBox &&
              [person.boundingBox.x, person.boundingBox.y, person.boundingBox.width, person.boundingBox.height].every((value: unknown) => Number.isFinite(Number(value)))
            )
            .slice(0, 12)
            .map((person: any) => ({
              id: person.id,
              appearance: String(person.appearance).slice(0, 240),
              confidence: Math.max(0, Math.min(1, Number(person.confidence) || 0)),
              boundingBox: {
                x: Math.max(0, Math.min(1, Number(person.boundingBox.x))),
                y: Math.max(0, Math.min(1, Number(person.boundingBox.y))),
                width: Math.max(0, Math.min(1, Number(person.boundingBox.width))),
                height: Math.max(0, Math.min(1, Number(person.boundingBox.height))),
              },
            }))
        : [],
      speakerVisualBindings: currentBindings ?? {},
      speakerVisualBindingsComplete,
      speakerVisualMatchIssue:
        currentFrameDetection && typeof standaloneDetection.speakerVisualMatchIssue === "string"
          ? standaloneDetection.speakerVisualMatchIssue
          : null,
    };
  });
  // Keep the persisted character identity and minor-safety fields in the
  // editor read model so a manifest edit cannot silently drop them.
  const referenceManifest = requireStagedReferenceManifest(base).map(
    (entry: any) => projectStagedReferenceManifestEntry(entry)
  );

  const workerOperationRows = await db
    .select({
      id: workerJobs.id,
      status: workerJobs.status,
      inputJson: workerJobs.inputJson,
      progressJson: workerJobs.progressJson,
      createdAt: workerJobs.createdAt,
    })
    .from(workerJobs)
    .where(
      and(
        eq(
          workerJobs.tenantId,
          requireStagedTenantId(auth.tenantId, run.tenantId)
        ),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        sql`${workerJobs.inputJson}->>'runId' = ${run.id}`
      )
    )
    .orderBy(
      sql`case when ${workerJobs.status} in ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled') then 0 else 1 end`,
      desc(workerJobs.createdAt)
    )
    .limit(32);
  const workerOperations = workerOperationRows.map(job => {
    const input = (job.inputJson ?? {}) as Record<string, unknown>;
    const operationInput = record(input.operationInput ?? input);
    const progress = (job.progressJson ?? {}) as Record<string, unknown>;
    const targets = Array.isArray(operationInput.targets)
      ? operationInput.targets
      : [];
    return {
      jobId: job.id,
      operation:
        typeof input.operation === "string" ? input.operation : "unknown",
      status: job.status,
      shotId: Number.isInteger(Number(operationInput.shotId))
        ? Number(operationInput.shotId)
        : null,
      targetShotIds: targets
        .map(target => Number(record(target).shotId))
        .filter(shotId => Number.isInteger(shotId) && shotId > 0),
      targetStage:
        operationInput.stage === "image" || operationInput.stage === "video"
          ? operationInput.stage
          : targets.length === 1 &&
              (record(targets[0]).stage === "image" ||
                record(targets[0]).stage === "video")
            ? record(targets[0]).stage
            : null,
      targetPromptOnly: areAllWorkerTargetsPromptOnly(targets),
      stage: typeof progress.stage === "string" ? progress.stage : null,
      progress: Number.isFinite(Number(progress.progress))
        ? Number(progress.progress)
        : null,
      createdAt:
        job.createdAt instanceof Date ? job.createdAt.toISOString() : null,
    };
  });
  const automation = record(stagedPipeline?.autoContinuation);
  const autoContinuationImageWarnings =
    automation.status === "paused_error" &&
    automation.stage === "images" &&
    automation.errorCode === "image_results_incomplete"
      ? metadata.stagedSequentialStoryboard.shots.flatMap(shot => {
          const imageCheckpoint = metadata.stagedSequentialStoryboard.reviewCheckpoints
            .filter(checkpoint =>
              checkpoint.kind === "image_result" &&
              checkpoint.shotId === shot.shotId &&
              checkpoint.state !== "superseded"
            )
            .sort((a, b) => b.revision - a.revision)[0];
          const fidelity = getStagedProductFidelity(shot);
          return fidelity?.verdict === "mismatch" &&
            imageCheckpoint?.state === "awaiting" &&
            imageCheckpoint.contentHash === shot.imageArtifactHash
            ? [{ shotId: shot.shotId, reason: fidelity.reason ?? undefined }]
            : [];
        })
      : [];
  const autoContinuation =
    ["running", "paused_error", "completed"].includes(
      String(automation.status)
    ) &&
    [
      "story_draft",
      "image_prompts",
      "images",
      "speaker_matching",
      "video_prompts",
      "video_generation",
      "complete",
    ].includes(String(automation.stage))
      ? {
          status: automation.status,
          stage: automation.stage,
          ...(automation.status === "running"
            ? marketplaceAutoContinuationWaitingCopy({
                waitingFor: automation.waitingFor,
                waitingShotIds: automation.waitingShotIds,
                waitingOnShotIds: automation.waitingOnShotIds,
              }) ?? {}
            : {}),
          ...(automation.status === "paused_error"
            ? {
                ...marketplaceAutoContinuationFailureCopy({
                  errorCode: automation.errorCode,
                  stage: automation.stage,
                  blockedImageResults: autoContinuationImageWarnings,
                }),
                canResume: canManuallyResumeMarketplaceAutoContinuation({
                  errorCode: automation.errorCode,
                  stage: automation.stage,
                }),
                errorCode: automation.errorCode,
                ...(autoContinuationImageWarnings.length > 0
                  ? {
                      warningShotIds: autoContinuationImageWarnings.map(
                        item => item.shotId
                      ),
                    }
                  : {}),
              }
            : {}),
          ...(typeof automation.updatedAt === "string"
            ? { updatedAt: automation.updatedAt }
            : {}),
          ...(typeof automation.failedAt === "string"
            ? { failedAt: automation.failedAt }
            : {}),
        }
      : null;

  return {
    runId: run.id,
    runStatus: run.status,
    currentStage: run.currentStage,
    outputMode: run.outputMode,
    generateVideo: base.generateVideo === true,
    reviewTone,
    storytellingStructure,
    visualStyle,
    hybridShotPlanning: base.hybridShotPlanning === true,
    creationInputs:
      Object.keys(record(anchors.creationInputs)).length > 0
        ? record(anchors.creationInputs)
        : null,
    additionalIdeaGuidance:
      typeof base.additionalIdeaGuidance === "string"
        ? base.additionalIdeaGuidance.slice(0, 4000)
        : null,
    planningArchitecture: metadata.planningArchitecture,
    planningArchitectureVersion: metadata.planningArchitectureVersion,
    humanApprovalPolicy: metadata.humanApprovalPolicy,
    referenceManifest,
    productReferenceIssue: stagedProductReferenceNeedsSelection(productReferences.status, productReferences.bundle)
      ? productReferences.status
      : null,
    productReferenceCrops: productReferences.status === "multiple_products" && !productReferences.bundle
      ? productReferences.crops
      : [],
    languagePlan,
    planRevision: metadata.stagedSequentialStoryboard.planRevision,
    stateDigest: stagedMetadataStateDigest(metadata),
    metadataInitializationPending: !persisted,
    planReview: metadata.planReview,
    autoContinuation,
    creativeQc: (metadata as any).creativeQc ?? null,
    workerOperations,
    affiliateUrls,
    audioPlan:
      stagedPipeline?.audioPlan && typeof stagedPipeline.audioPlan === "object"
        ? buildStagedAudioPlan(stagedPipeline.audioPlan as any)
        : null,
    finalAssembly:
      stagedPipeline?.finalAssembly &&
      typeof stagedPipeline.finalAssembly === "object"
        ? {
            contentHash:
              typeof stagedPipeline.finalAssembly.contentHash === "string"
                ? stagedPipeline.finalAssembly.contentHash
                : null,
            shotCount: Array.isArray(stagedPipeline.finalAssembly.shots)
              ? stagedPipeline.finalAssembly.shots.length
              : 0,
            shots: Array.isArray(stagedPipeline.finalAssembly.shots)
              ? stagedPipeline.finalAssembly.shots
                  .map((shot: any) => ({
                    shotId: Number.isInteger(shot?.shotId) ? shot.shotId : null,
                  }))
                  .filter((shot: any) => shot.shotId !== null)
              : [],
            hasAudio: Boolean(stagedPipeline.finalAssembly.audio),
            includeAudio: stagedPipeline.finalAssembly.includeAudio !== false,
          }
        : null,
    // Render settings + queue status for the "การ Render ขั้นสุดท้าย" panel.
    // Always present (never null) so the panel can show the settings form as
    // soon as the run exists, rather than only after a render was submitted.
    finalRender: {
      ...(renderJobIdForArtifact && base.hybridPlan?.jobId === renderJobIdForArtifact &&
        Array.isArray(base.hybridPlan.shots) ? {
          hybridInsertShots: base.hybridPlan.shots.flatMap((shot: any) =>
            shot?.renderMode === "explainer_insert" && Number.isSafeInteger(shot.shotId)
              ? [shot.shotId] : []),
          hybridOverlayShots: base.hybridPlan.shots.flatMap((shot: any) =>
            shot?.renderMode === "animation_overlay" && Number.isSafeInteger(shot.shotId)
              ? [shot.shotId] : []),
        } : {}),
      settings: finalRenderSettings,
      engine:
        stagedTextOrEmpty((metadata as Record<string, any>).renderEngine) ||
        null,
      jobId:
        stagedTextOrEmpty((metadata as Record<string, any>).renderJobId) ||
        null,
      submittedAt:
        Number((metadata as Record<string, any>).renderSubmittedAt) || null,
      // `renderUrl` is written only after render finalization. The published
      // artifact URL remains visible while finalization is still pending.
      outputUrl:
        stagedTextOrEmpty((metadata as Record<string, any>).renderUrl) ||
        privateRenderDraft?.outputUrl ||
        publishedRenderArtifactUrl ||
        null,
      privateDraftReady: Boolean(privateRenderDraft),
      /** True when the file is playable but Library finalization has not
       *  completed yet — the panel says so instead of implying it is done. */
      awaitingFinalization: Boolean(
        publishedRenderArtifactUrl &&
        !stagedTextOrEmpty((metadata as Record<string, any>).renderUrl)
      ),
      probe:
        (metadata as Record<string, any>).renderArtifactProbe &&
        typeof (metadata as Record<string, any>).renderArtifactProbe ===
          "object"
          ? {
              durationSeconds:
                Number(
                  (metadata as Record<string, any>).renderArtifactProbe
                    .durationSeconds
                ) || null,
              width:
                Number(
                  (metadata as Record<string, any>).renderArtifactProbe.width
                ) || null,
              height:
                Number(
                  (metadata as Record<string, any>).renderArtifactProbe.height
                ) || null,
              sizeBytes:
                Number(
                  (metadata as Record<string, any>).renderArtifactProbe
                    .sizeBytes
                ) || null,
            }
          : null,
      clipCount: Array.isArray((metadata as Record<string, any>).videoClipUrls)
        ? (metadata as Record<string, any>).videoClipUrls.filter(
            (url: unknown) => typeof url === "string" && url.trim()
          ).length
        : 0,
    },
    correctionRequired:
      (stagedPipeline as Record<string, any> | null)?.correctionRequired ??
      null,
    storyPlan: stagedPipeline?.planView ?? null,
    socialCaption: stagedSocialCaptionProjection(stagedPipeline?.socialCaption, {
      tenantId: requireStagedTenantId(auth.tenantId, run.tenantId),
      runId: run.id,
    }),
    shots: stagedShots,
    checkpoints: projectStagedCheckpoints(
      metadata.stagedSequentialStoryboard.reviewCheckpoints
    ),
  };
}

export async function generateStagedAutoReviewSocialCaption(input: {
  runId: string;
  sourceType: "product" | "shot";
  referenceIndex?: number;
  shotId?: number;
  /** Accepted for compatibility with clients that still send a run digest. */
  expectedStateDigest?: string;
  expectedSourceHash?: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
  workerExecution?: boolean;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  if (input.idempotencyKey.trim().length < 8) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid idempotency key",
    });
  }
  const sourceRef: StagedSocialCaptionSourceRef | null =
    input.sourceType === "product" &&
    Number.isSafeInteger(input.referenceIndex) &&
    input.referenceIndex! > 0 &&
    input.shotId === undefined
      ? { sourceType: "product", referenceIndex: input.referenceIndex! }
      : input.sourceType === "shot" &&
          Number.isSafeInteger(input.shotId) &&
          input.shotId! > 0 &&
          input.referenceIndex === undefined
        ? { sourceType: "shot", shotId: input.shotId! }
        : null;
  if (!sourceRef) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_caption_source_invalid",
    });
  }

  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const sourceContext = resolveStagedSocialCaptionContext(
    run,
    metadata,
    sourceRef
  );

  if (!input.workerExecution) {
    // Capture the selected source's current hash and let the worker revalidate
    // that source. A full-run digest also changes for unrelated storyboard
    // progress, which can otherwise reject a valid caption request.
    const existingJob =
      await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        db,
        tenantId,
        input.idempotencyKey
      );
    if (existingJob) {
      if (
        existingJob.jobType !== "marketplace.auto_review.execute" ||
        record(existingJob.inputJson).operation !==
          "staged_social_caption_generation"
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "idempotency_conflict",
        });
      }
      return {
        runId: run.id,
        workerJobId: existingJob.id,
        operation: "staged_social_caption_generation",
        status: existingJob.status,
      };
    }
    const queued = await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId,
      userId: run.userId,
      runId: run.id,
      operation: {
        operation: "staged_social_caption_generation",
        runId: run.id,
        sourceType: sourceRef.sourceType,
        ...(sourceRef.sourceType === "product"
          ? { referenceIndex: sourceRef.referenceIndex }
          : { shotId: sourceRef.shotId }),
        expectedSourceHash: sourceContext.sourceHash,
        requestIdempotencyKey: input.idempotencyKey,
      },
      idempotencyKey: input.idempotencyKey,
      priority: 35,
    });
    return {
      runId: run.id,
      workerJobId: queued.jobId,
      operation: "staged_social_caption_generation",
      status: "queued",
    };
  }

  if (
    !input.expectedSourceHash ||
    sourceContext.sourceHash !== input.expectedSourceHash
  ) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const existingCaption = record(
    record(run.metadataJson).stagedPipeline
  ).socialCaption;
  if (
    existingCaption?.requestIdempotencyKey === input.idempotencyKey &&
    existingCaption?.sourceHash === input.expectedSourceHash
  ) {
    return {
      runId: run.id,
      operation: "staged_social_caption_generation",
      status: "completed",
    };
  }

  const generated = await generateMarketplaceSocialCaption({
    userId: run.userId,
    tenantId,
    publicUrl: input.runtime?.publicUrl,
    runId: run.id,
    requestIdempotencyKey: input.idempotencyKey,
    language: sourceContext.language,
    product: sourceContext.product,
    source: sourceContext.source,
    ...(sourceContext.contentContext
      ? { contentContext: sourceContext.contentContext }
      : {}),
    onProgress: input.onProgress,
  });

  await db.transaction(async tx => {
    const [lockedRun] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .for("update")
      .limit(1);
    if (!lockedRun) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Auto review run not found",
      });
    }
    const currentMetadata = parseStagedMetadata(lockedRun);
    const currentContext = resolveStagedSocialCaptionContext(
      lockedRun,
      currentMetadata,
      sourceRef
    );
    if (currentContext.sourceHash !== input.expectedSourceHash) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    const raw = record(lockedRun.metadataJson);
    const pipeline = record(raw.stagedPipeline);
    const generatedAt = new Date().toISOString();
    const nextMetadata = {
      ...raw,
      stagedPipeline: {
        ...pipeline,
        socialCaption: {
          caption: generated.caption,
          hashtags: generated.hashtags,
          ...(generated.reelOverlay ? { reelOverlay: generated.reelOverlay } : {}),
          sourceType: sourceRef.sourceType,
          ...(sourceRef.sourceType === "product"
            ? { referenceIndex: sourceRef.referenceIndex }
            : { shotId: sourceRef.shotId }),
          sourceLabel: sourceContext.source.label,
          sourceHash: input.expectedSourceHash,
          requestIdempotencyKey: input.idempotencyKey,
          skill: MARKETPLACE_SOCIAL_CAPTION_SKILL,
          generatedAt,
          creditsUsed: generated.creditsUsed,
        },
      },
    };
    await tx
      .update(marketplaceAutoReviewRuns)
      .set({ metadataJson: nextMetadata, updatedAt: new Date() })
      .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));
  });
  await input.onProgress?.({
    progress: 100,
    stage: MARKETPLACE_SOCIAL_CAPTION_SKILL,
    message: "บันทึก Caption และ Hashtag เรียบร้อยแล้ว",
  });
  return {
    runId: run.id,
    operation: "staged_social_caption_generation",
    status: "completed",
  };
}

const STAGED_SOCIAL_PHOTO_STORY_ANGLES: Record<
  MarketplaceSocialImageVariant,
  "lifestyle_daily_story" | "conversational_discovery" | "desire_driven_story"
> = {
  caption_source: "lifestyle_daily_story",
  character_reference: "conversational_discovery",
  product_reference: "desire_driven_story",
  carousel_1: "lifestyle_daily_story",
  carousel_2: "conversational_discovery",
  carousel_3: "desire_driven_story",
  carousel_4: "lifestyle_daily_story",
  carousel_5: "conversational_discovery",
  carousel_6: "desire_driven_story",
};

function safeSocialPostImageStorageKey(input: {
  tenantId: string;
  runId: string;
  variant: MarketplaceSocialImageVariant;
  value: unknown;
}): string | null {
  const key = stagedTextOrEmpty(input.value).replace(/^\/+/, "");
  const safePart = (value: string) =>
    value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100);
  const prefix = `marketplace-auto-review/${safePart(input.tenantId)}/${safePart(input.runId)}/media/image/`;
  const name = key.startsWith(prefix) ? key.slice(prefix.length) : "";
  return /^social-post-[a-zA-Z0-9_-]+-[a-z0-9_]+-[a-f0-9]{64}\.png$/.test(name) &&
    name.includes(`-${input.variant}-`)
    ? key
    : null;
}

type StagedSocialPhotoCaptionContext = {
  requestHash: string;
  captionSourceHash: string;
  storyAngle: (typeof STAGED_SOCIAL_PHOTO_STORY_ANGLES)[MarketplaceSocialImageVariant];
  source: {
    type: "facebook_photo_post";
    label: string;
    imageUrl: string;
  };
  product: {
    productName: string;
    description?: string | null;
    specs?: Record<string, unknown>;
  };
  language: "th" | "en";
  captionsToAvoid: string[];
  contentContext?: GenerateMarketplaceSocialCaptionInput["contentContext"];
};

function resolveStagedSocialPhotoCaptionContexts(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  variants: MarketplaceSocialImageVariant[];
}): {
  requestHash: string;
  contexts: Record<MarketplaceSocialImageVariant, StagedSocialPhotoCaptionContext>;
} {
  const raw = record(input.run.metadataJson);
  const pipeline = record(raw.stagedPipeline);
  const socialCaption = record(pipeline.socialCaption);
  const postImages = record(socialCaption.postImages);
  const captionSourceRef: StagedSocialCaptionSourceRef | null =
    socialCaption.sourceType === "product" &&
    Number.isSafeInteger(socialCaption.referenceIndex) &&
    socialCaption.referenceIndex > 0
      ? {
          sourceType: "product",
          referenceIndex: socialCaption.referenceIndex,
        }
      : socialCaption.sourceType === "shot" &&
          Number.isSafeInteger(socialCaption.shotId) &&
          socialCaption.shotId > 0
        ? { sourceType: "shot", shotId: socialCaption.shotId }
        : null;
  if (!captionSourceRef || !stagedTextOrEmpty(socialCaption.caption)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_social_caption_required",
    });
  }
  const captionContext = resolveStagedSocialCaptionContext(
    input.run,
    input.metadata,
    captionSourceRef
  );
  if (socialCaption.sourceHash !== captionContext.sourceHash) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const photoVariants = record(postImages.variants);
  const contexts = {} as Record<
    MarketplaceSocialImageVariant,
    StagedSocialPhotoCaptionContext
  >;
  for (const variant of input.variants) {
    const image = record(photoVariants[variant]);
    const imageStorageKey = safeSocialPostImageStorageKey({
      tenantId: input.run.tenantId,
      runId: input.run.id,
      variant,
      value: image.imageStorageKey,
    });
    if (image.status !== "completed" || image.brandReviewPassed !== true || !imageStorageKey) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `staged_social_photo_image_unavailable:${variant}`,
      });
    }
    const imageUrl = storedSocialPostImageUrl(imageStorageKey);
    if (!imageUrl) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `staged_social_photo_image_unavailable:${variant}`,
      });
    }
    const storyAngle = STAGED_SOCIAL_PHOTO_STORY_ANGLES[variant];
    const captionsToAvoid = [
      stagedTextOrEmpty(socialCaption.caption),
      ...Object.entries(record(record(socialCaption.photoCaptions).variants))
        .filter(([otherVariant]) => otherVariant !== variant)
        .map(([, value]) => stagedTextOrEmpty(record(value).caption)),
    ]
      .filter(Boolean)
      .slice(0, 3);
    const requestHash = buildProductionStableHash({
      kind: "marketplace-auto-review-facebook-photo-caption-v1",
      runId: input.run.id,
      variant,
      imageStorageKey,
      captionSourceHash: captionContext.sourceHash,
      videoCaptionHash: createHash("sha256")
        .update(stagedTextOrEmpty(socialCaption.caption))
        .digest("hex"),
      product: captionContext.product,
      language: captionContext.language,
      storyAngle,
    });
    contexts[variant] = {
      requestHash,
      captionSourceHash: captionContext.sourceHash,
      storyAngle,
      source: {
        type: "facebook_photo_post",
        label:
          stagedTextOrEmpty(image.sourceLabel) ||
          `ภาพโพสต์ Facebook · ${variant}`,
        imageUrl,
      },
      product: captionContext.product,
      language: captionContext.language,
      captionsToAvoid,
      ...(captionContext.contentContext
        ? { contentContext: captionContext.contentContext }
        : {}),
    };
  }
  return {
    requestHash: buildProductionStableHash(
      input.variants.map(variant => ({
        variant,
        requestHash: contexts[variant].requestHash,
      }))
    ),
    contexts,
  };
}

export function resolveStagedSocialPhotoCaptionContextsForTest(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  variants: MarketplaceSocialImageVariant[];
}) {
  return resolveStagedSocialPhotoCaptionContexts(input);
}

async function queueStagedSocialPhotoCaptionGeneration(input: {
  runId: string;
  auth: StagedCheckpointAuth;
  variants: MarketplaceSocialImageVariant[];
  requestIdempotencyKey: string;
  expectedPostImagesRequestHash?: string;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  if (input.requestIdempotencyKey.trim().length < 8) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid idempotency key",
    });
  }
  const variants = [...new Set(input.variants)];
  if (!variants.length || variants.length !== input.variants.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_photo_caption_variants_invalid",
    });
  }
  return db.transaction(async tx => {
    const [run] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .for("update")
      .limit(1);
    if (!run) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Auto review run not found",
      });
    }
    assertStagedMetadataPersisted(run);
    const metadata = parseStagedMetadata(run);
    const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
    const captionContext = resolveStagedSocialPhotoCaptionContexts({
      run,
      metadata,
      variants,
    });
    const raw = record(run.metadataJson);
    const pipeline = record(raw.stagedPipeline);
    const socialCaption = record(pipeline.socialCaption);
    const postImages = record(socialCaption.postImages);
    if (
      input.expectedPostImagesRequestHash &&
      postImages.requestHash !== input.expectedPostImagesRequestHash
    ) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    const operation = {
      operation: "staged_social_photo_captions_generation" as const,
      runId: run.id,
      expectedPhotoRequestHash: captionContext.requestHash,
      requestIdempotencyKey: input.requestIdempotencyKey,
      variants,
    };
    const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
      tx,
      tenantId,
      input.requestIdempotencyKey
    );
    if (existingJob) {
      const existingInput = record(existingJob.inputJson);
      if (
        existingJob.jobType !== "marketplace.auto_review.execute" ||
        existingInput.operation !== operation.operation ||
        existingInput.runId !== operation.runId ||
        existingInput.expectedPhotoRequestHash !==
          operation.expectedPhotoRequestHash ||
        existingInput.requestIdempotencyKey !==
          operation.requestIdempotencyKey ||
        !Array.isArray(existingInput.variants) ||
        existingInput.variants.join(",") !== variants.join(",")
      ) {
        throw new TRPCError({ code: "CONFLICT", message: "idempotency_conflict" });
      }
      return {
        runId: run.id,
        workerJobId: existingJob.id,
        operation: operation.operation,
        status: existingJob.status,
      };
    }
    const oldPhotoCaptions = record(socialCaption.photoCaptions);
    const oldVariants = record(oldPhotoCaptions.variants);
    for (const variant of variants) {
      const current = record(oldVariants[variant]);
      if (
        ["queued", "running"].includes(String(current.status)) &&
        current.requestHash === captionContext.contexts[variant].requestHash
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_social_photo_caption_generation_in_progress",
        });
      }
    }
    const nextVariants = { ...oldVariants };
    for (const variant of variants) {
      nextVariants[variant] = {
        status: "queued",
        caption: "",
        hashtags: [],
        storyAngle: captionContext.contexts[variant].storyAngle,
        requestHash: captionContext.contexts[variant].requestHash,
        requestIdempotencyKey: input.requestIdempotencyKey,
        sourceLabel: captionContext.contexts[variant].source.label,
        errorCode: null,
        generatedAt: null,
      };
    }
    await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: {
          ...raw,
          stagedPipeline: {
            ...pipeline,
            socialCaption: {
              ...socialCaption,
              photoCaptions: {
                ...oldPhotoCaptions,
                status: "queued",
                updatedAt: new Date().toISOString(),
                variants: nextVariants,
              },
            },
          },
        },
        updatedAt: new Date(),
      })
      .where(eq(marketplaceAutoReviewRuns.id, run.id));
    const queued = await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
      query: tx,
      admission: {
        tenantId,
        userId: run.userId,
        runId: run.id,
        operation,
        idempotencyKey: input.requestIdempotencyKey,
        priority: 35,
      },
    });
    return {
      runId: run.id,
      workerJobId: queued.jobId,
      operation: operation.operation,
      status: "queued" as const,
    };
  });
}

export async function generateStagedAutoReviewSocialPhotoPostCaptions(input: {
  runId: string;
  expectedPhotoRequestHash?: string;
  requestIdempotencyKey: string;
  variants: MarketplaceSocialImageVariant[];
  /** Legacy client field; current requests are validated by source-specific hashes. */
  expectedStateDigest?: string;
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
  workerExecution?: boolean;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}) {
  if (!input.workerExecution) {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Database unavailable",
      });
    }
    const run = await requireOwnedRun(db, input.runId, input.auth);
    assertStagedMetadataPersisted(run);
    return queueStagedSocialPhotoCaptionGeneration({
      runId: input.runId,
      auth: input.auth,
      variants: input.variants,
      requestIdempotencyKey: input.requestIdempotencyKey,
    });
  }

  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const variants = [...new Set(input.variants)];
  if (!variants.length || variants.length !== input.variants.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_photo_caption_variants_invalid",
    });
  }
  const captionContext = resolveStagedSocialPhotoCaptionContexts({
    run,
    metadata,
    variants,
  });
  if (
    !input.expectedPhotoRequestHash ||
    captionContext.requestHash !== input.expectedPhotoRequestHash
  ) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const storedCaptions = record(
    record(record(run.metadataJson).stagedPipeline).socialCaption
  ).photoCaptions;
  const storedVariants = record(record(storedCaptions).variants);
  if (
    variants.every(variant => {
      const current = record(storedVariants[variant]);
      return (
        current.status === "completed" &&
        current.requestIdempotencyKey === input.requestIdempotencyKey &&
        current.requestHash === captionContext.contexts[variant].requestHash &&
        stagedTextOrEmpty(current.caption)
      );
    })
  ) {
    return {
      runId: run.id,
      operation: "staged_social_photo_captions_generation",
      status: "completed" as const,
      completedCount: variants.length,
      totalCount: variants.length,
    };
  }

  const persistVariant = async (
    variant: MarketplaceSocialImageVariant,
    patch: Record<string, unknown>
  ) =>
    db.transaction(async tx => {
      const [lockedRun] = await tx
        .select()
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.id, input.runId),
            eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
            tenantAccessClause(input.auth)
          )
        )
        .for("update")
        .limit(1);
      if (!lockedRun) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Auto review run not found",
        });
      }
      const currentMetadata = parseStagedMetadata(lockedRun);
      const currentContext = resolveStagedSocialPhotoCaptionContexts({
        run: lockedRun,
        metadata: currentMetadata,
        variants: [variant],
      }).contexts[variant];
      const raw = record(lockedRun.metadataJson);
      const pipeline = record(raw.stagedPipeline);
      const socialCaption = record(pipeline.socialCaption);
      const photoCaptions = record(socialCaption.photoCaptions);
      const currentVariants = record(photoCaptions.variants);
      const current = record(currentVariants[variant]);
      if (
        currentContext.requestHash !== captionContext.contexts[variant].requestHash ||
        current.requestHash !== currentContext.requestHash ||
        current.requestIdempotencyKey !== input.requestIdempotencyKey
      ) {
        throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
      }
      const nextVariants = {
        ...currentVariants,
        [variant]: {
          ...current,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      const statuses = STAGED_SOCIAL_PHOTO_CAPTION_VARIANTS.map(item =>
        stagedTextOrEmpty(record(nextVariants[item]).status)
      );
      const completedCount = statuses.filter(status => status === "completed").length;
      const groupStatus = statuses.some(status => ["queued", "running"].includes(status))
        ? "running"
        : completedCount === STAGED_SOCIAL_PHOTO_CAPTION_VARIANTS.length
          ? "completed"
          : completedCount > 0
            ? "partial"
            : statuses.some(status => status === "failed")
              ? "failed"
              : "pending";
      await tx
        .update(marketplaceAutoReviewRuns)
        .set({
          metadataJson: {
            ...raw,
            stagedPipeline: {
              ...pipeline,
              socialCaption: {
                ...socialCaption,
                photoCaptions: {
                  ...photoCaptions,
                  status: groupStatus,
                  updatedAt: new Date().toISOString(),
                  variants: nextVariants,
                },
              },
            },
          },
          updatedAt: new Date(),
        })
        .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));
      return nextVariants[variant];
    });

  let completedCount = 0;
  const generatedCaptionTexts: string[] = [];
  for (const [index, variant] of variants.entries()) {
    const context = captionContext.contexts[variant];
    const previous = record(storedVariants[variant]);
    if (
      previous.status === "completed" &&
      previous.requestIdempotencyKey === input.requestIdempotencyKey &&
      previous.requestHash === context.requestHash &&
      stagedTextOrEmpty(previous.caption)
    ) {
      completedCount += 1;
      continue;
    }
    await persistVariant(variant, { status: "running", errorCode: null });
    try {
      const generated = await generateMarketplaceSocialCaption({
        userId: run.userId,
        tenantId,
        publicUrl: input.runtime?.publicUrl,
        runId: run.id,
        requestIdempotencyKey: `${input.requestIdempotencyKey}:${variant}`,
        language: context.language,
        writingMode: "facebook_photo_storytelling",
        storyAngle: context.storyAngle,
        captionsToAvoid: [
          ...context.captionsToAvoid,
          ...generatedCaptionTexts,
        ].slice(0, 3),
        product: context.product,
        source: context.source,
        ...(context.contentContext
          ? { contentContext: context.contentContext }
          : {}),
        onProgress: async progress =>
          input.onProgress?.({
            progress: Math.round(((index + progress.progress / 100) / variants.length) * 100),
            stage: `facebook_photo_caption:${variant}`,
            message: progress.message,
          }),
      });
      generatedCaptionTexts.push(generated.caption);
      await persistVariant(variant, {
        status: "completed",
        caption: generated.caption,
        hashtags: generated.hashtags,
        model: generated.model,
        provider: generated.provider,
        creditsUsed: generated.creditsUsed,
        skill: MARKETPLACE_SOCIAL_CAPTION_SKILL,
        errorCode: null,
        generatedAt: new Date().toISOString(),
      });
      completedCount += 1;
    } catch (error) {
      const rawCode =
        error instanceof Error ? error.message : "SOCIAL_PHOTO_CAPTION_GENERATION_FAILED";
      const errorCode = /^[A-Z0-9_:-]{1,160}$/.test(rawCode)
        ? rawCode
        : "SOCIAL_PHOTO_CAPTION_GENERATION_FAILED";
      await persistVariant(variant, { status: "failed", errorCode });
    }
  }
  await input.onProgress?.({
    progress: 100,
    stage: "facebook_photo_captions",
    message: `บันทึก Caption Facebook ${completedCount}/${variants.length} ชุดแล้ว`,
  });
  return {
    runId: run.id,
    operation: "staged_social_photo_captions_generation",
    status:
      completedCount === variants.length
        ? "completed" as const
        : completedCount > 0
          ? "partial" as const
          : "failed" as const,
    completedCount,
    totalCount: variants.length,
  };
}

function reusableSocialImagePromptFromVariant(
  value: unknown
): MarketplaceSocialImagePromptResult | null {
  const image = record(value);
  const imagePrompt = stagedTextOrEmpty(image.imagePrompt);
  const model = stagedTextOrEmpty(image.promptModel);
  const provider = stagedTextOrEmpty(image.promptProvider);
  if (!imagePrompt || !model || !provider) return null;
  const creditsUsed = Number(image.promptCreditsUsed);
  return {
    imagePrompt,
    negativePrompt: stagedTextOrEmpty(image.negativePrompt),
    model,
    provider,
    creditsUsed:
      Number.isFinite(creditsUsed) && creditsUsed >= 0 ? creditsUsed : 0,
  };
}

async function queueStagedSocialPostImageAutoRetry(input: {
  db: ReturnType<typeof getDb>;
  runId: string;
  batchId: string;
  requestHash: string;
  requestIdempotencyKey: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageSet: "social_post" | "video_overlay";
  auth: StagedCheckpointAuth;
  tenantId: string;
  failedVariants: Array<{
    variant: MarketplaceSocialImageVariant;
    attempts: number;
    errorCode: string;
  }>;
}) {
  return input.db.transaction(async tx => {
    const [lockedRun] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .for("update")
      .limit(1);
    if (!lockedRun) return null;

    const metadata = parseStagedMetadata(lockedRun);
    const context = resolveStagedSocialPostImagesContext({
      run: lockedRun,
      metadata,
      modelId: input.modelId,
      aspectRatio: input.aspectRatio,
      imageSet: input.imageSet,
    });
    const raw = record(lockedRun.metadataJson);
    const pipeline = record(raw.stagedPipeline);
    const socialCaption = record(pipeline.socialCaption);
    const imageKey = input.imageSet === "video_overlay" ? "videoOverlays" : "postImages";
    const currentImages = record(socialCaption[imageKey]);
    if (
      context.requestHash !== input.requestHash ||
      currentImages.batchId !== input.batchId ||
      currentImages.requestHash !== input.requestHash ||
      currentImages.modelId !== input.modelId ||
      currentImages.aspectRatio !== input.aspectRatio
    ) {
      return null;
    }

    const currentVariants = record(currentImages.variants);
    const retryableVariants = input.failedVariants
      .filter(
        candidate =>
          isStagedSocialImageAutoRetryable(
            candidate.errorCode,
            candidate.attempts
          )
      )
      .filter(candidate => {
        const current = record(currentVariants[candidate.variant]);
        return (
          current.status === "failed" &&
          current.errorCode === candidate.errorCode &&
          Number(current.generationAttempts) === candidate.attempts
        );
      });
    if (retryableVariants.length === 0) return null;

    const retryVariants = retryableVariants
      .map(candidate => candidate.variant)
      .sort();
    const retryAttemptKey = retryableVariants
      .map(candidate => `${candidate.variant}:${candidate.attempts + 1}`)
      .sort()
      .join(",");
    const retryIdempotencyKey = `${STAGED_SOCIAL_IMAGE_AUTO_RETRY_PREFIX}${createHash(
      "sha256"
    )
      .update(
        `${input.requestIdempotencyKey}\n${input.requestHash}\n${retryAttemptKey}`
      )
      .digest("hex")
      .slice(0, 48)}`;
    const retryOperation = {
      operation: input.imageSet === "video_overlay"
        ? "staged_social_video_overlays_generation" as const
        : "staged_social_post_images_generation" as const,
      ...(input.imageSet === "video_overlay" ? { imageSet: "video_overlay" as const } : {}),
      runId: lockedRun.id,
      batchId: input.batchId,
      expectedRequestHash: input.requestHash,
      requestIdempotencyKey: retryIdempotencyKey,
      modelId: input.modelId,
      aspectRatio: input.aspectRatio,
      variants: retryVariants,
    };
    const maxCompletedAttempts = Math.max(
      ...retryableVariants.map(candidate => candidate.attempts)
    );
    const retryDelayMs = 15_000 * 2 ** Math.max(0, maxCompletedAttempts - 1);
    const queued = await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
      query: tx,
      admission: {
        tenantId: input.tenantId,
        userId: lockedRun.userId,
        runId: lockedRun.id,
        operation: retryOperation,
        idempotencyKey: retryIdempotencyKey,
        priority: 35,
        scheduledAt: new Date(Date.now() + retryDelayMs),
      },
    });

    const now = new Date().toISOString();
    const nextVariants = { ...currentVariants };
    for (const candidate of retryableVariants) {
      const current = record(currentVariants[candidate.variant]);
      nextVariants[candidate.variant] = {
        ...current,
        status: "pending",
        progress: 0,
        lastFailureCode: candidate.errorCode,
        errorCode: undefined,
        autoRetryWorkerJobId: queued.jobId,
        updatedAt: now,
      };
    }
    await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: {
          ...raw,
          stagedPipeline: {
            ...pipeline,
            socialCaption: {
              ...socialCaption,
              [imageKey]: {
                ...currentImages,
                status: "queued",
                lastRequestIdempotencyKey: retryIdempotencyKey,
                autoRetryWorkerJobId: queued.jobId,
                updatedAt: now,
                variants: nextVariants,
              },
            },
          },
        },
        updatedAt: new Date(),
      })
      .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));

    return {
      workerJobId: queued.jobId,
      variants: retryVariants,
      retryIdempotencyKey,
    };
  });
}

const MIN_PRODUCT_DESCRIPTION_FACT_CHARACTERS_FOR_IMAGE_COPY = 180;

function isSparseProductDescriptionForImageCopy(value: unknown): boolean {
  const normalized = stagedTextOrEmpty(value).normalize("NFKC");
  const factCharacters = normalized.replace(/[^\p{L}\p{N}]/gu, "");
  return Array.from(factCharacters).length <
    MIN_PRODUCT_DESCRIPTION_FACT_CHARACTERS_FOR_IMAGE_COPY;
}

export async function prepareStagedAutoReviewSocialPostAdCopy(input: {
  runId: string;
  expectedStateDigest: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  variants: MarketplaceSocialImageVariant[];
  auth: StagedCheckpointAuth;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const variants = [...new Set(input.variants)];
  if (variants.length === 0 || variants.length !== input.variants.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_image_variants_invalid",
    });
  }

  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  if (stagedMetadataStateDigest(metadata) !== input.expectedStateDigest) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const context = resolveStagedSocialPostImagesContext({
    run,
    metadata,
    modelId: input.modelId,
    aspectRatio: input.aspectRatio,
    imageSet: "social_post",
  });
  await resolveMarketplaceSocialPostImageModel({
    modelId: input.modelId,
    aspectRatio: input.aspectRatio,
    tenantId,
    userId: input.auth.userId,
  });

  const storyBasedImageCopy = Boolean(
    context.contentContext &&
      context.contentContext.contentMode !== "product_review" &&
      context.contentContext.productLinked === false
  );
  const productReference = context.sources.product_reference.references.find(
    reference => reference.roles.includes("product_reference")
  );
  const storyReference = context.sources.caption_source.references.find(
    reference => reference.roles.includes("caption_context")
  );
  if (!storyBasedImageCopy && !productReference) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_social_product_reference_required",
    });
  }
  if (storyBasedImageCopy && !storyReference) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_social_story_reference_required",
    });
  }
  const savedSocialCaption = record(
    record(record(run.metadataJson).stagedPipeline).socialCaption
  );
  let productForCopy = storyBasedImageCopy
    ? { productName: "", description: "", specs: {} }
    : context.product;
  let productBrandForCopy = storyBasedImageCopy
    ? null
    : context.productBrand ?? null;
  let enhancedDescriptionForCopy: string | null = null;
  let productDescriptionWasEnriched = false;
  if (
    !storyBasedImageCopy &&
    run.productId &&
    !isMarketplaceAutoReviewNoProductId(run.productId)
  ) {
    const currentProductBundle = await getMarketplaceProductWithAccess(
      run.productId,
      input.auth
    );
    const currentProduct = record(currentProductBundle.product);
    productDescriptionWasEnriched = Boolean(
      stagedTextOrEmpty(
        record(currentProduct.platformRawJson).descriptionEnrichedAt
      )
    );
    productForCopy = {
      ...context.product,
      productName:
        stagedTextOrEmpty(currentProduct.productName) ||
        context.product.productName,
      description:
        stagedTextOrEmpty(currentProduct.descriptionText) ||
        context.product.description,
      specs: {
        ...record(context.product.specs),
        ...record(currentProduct.specsJson),
      },
    };
    productBrandForCopy =
      stagedTextOrEmpty(currentProduct.brand) || productBrandForCopy;
  }
  const descriptionAlreadyEnhanced = Boolean(
    stagedTextOrEmpty(savedSocialCaption.imageAdCopyDescriptionEnrichedAt) ||
      productDescriptionWasEnriched
  );
  if (
    !storyBasedImageCopy &&
    !descriptionAlreadyEnhanced &&
    run.productId &&
    !isMarketplaceAutoReviewNoProductId(run.productId) &&
    isSparseProductDescriptionForImageCopy(productForCopy.description)
  ) {
    const enrichment = await enhanceMarketplaceProductDescription(
      run.productId,
      input.auth
    );
    const enhancedDescription = enrichment.descriptionText.trim();
    if (enhancedDescription) {
      enhancedDescriptionForCopy = enhancedDescription;
      productForCopy = { ...productForCopy, description: enhancedDescription };
    }
  }
  const requestHash = buildProductionStableHash({
    sourceRequestHash: context.requestHash,
    ...(storyBasedImageCopy
      ? { contentContext: context.contentContext }
      : { product: productForCopy, productBrand: productBrandForCopy }),
  });
  const requestIdempotencyKey = `facebook-image-copy:${createHash("sha256")
    .update(`${run.id}\n${input.expectedStateDigest}\n${requestHash}`)
    .digest("hex")}`;
  const appRuntime = await getAppRuntimeConfig();
  const generated = await generateMarketplaceSocialCaption({
    userId: run.userId,
    tenantId,
    publicUrl:
      appRuntime.publicUrl || appRuntime.appPublicUrl || appRuntime.appUrl,
    runId: run.id,
    requestIdempotencyKey,
    language: context.language,
    platform: "Facebook Photo Post",
    writingMode: "facebook_image_ad_copy",
    captionAngle: storyBasedImageCopy
      ? "Create three distinct Facebook image text variants from this job's approved story or knowledge context. Use a story moment, character, event, question, or takeaway. Do not use product details or a purchase CTA."
      : "Create three meaningfully different Facebook image copy variants: story-led, character-with-product context, and product-detail-led. Focus on clear, concrete product information.",
    ...(context.contentContext
      ? { contentContext: context.contentContext }
      : {}),
    product: productForCopy,
    productBrand: productBrandForCopy,
    source: {
      type: storyBasedImageCopy ? "shot" : "product",
      label: storyBasedImageCopy
        ? storyReference!.label
        : productReference!.label,
      imageUrl: storyBasedImageCopy
        ? storyReference!.imageUrl
        : productReference!.imageUrl,
      ...(storyBasedImageCopy && context.sources.caption_source.context
        ? { shotContext: context.sources.caption_source.context }
        : {}),
    },
  });
  if (!generated.adCopyByVariant) {
    throw new Error("MARKETPLACE_SKILL_AD_COPY_OUTPUT_MISSING:social-commerce-caption");
  }
  const adCopyByVariant = Object.fromEntries(
    variants.map(variant => {
      const generatedCopy = generated.adCopyByVariant![marketplaceSocialImageBaseVariant(variant)];
      if (isMarketplaceSocialPostAdCopySafe(generatedCopy)) {
        return [variant, generatedCopy];
      }

      // Keep the existing compliance checks strict. A model can occasionally
      // include prohibited claims in one variant; replace only that variant
      // with copy assembled from the active product or story context.
      const fallbackCopy = buildMarketplaceSocialPostAdCopy({
        variant: marketplaceSocialImageBaseVariant(variant),
        language: context.language,
        caption: context.caption,
        ...(context.contentContext
          ? { contentContext: context.contentContext }
          : {}),
        product: productForCopy,
        productBrand: productBrandForCopy,
      });
      if (!isMarketplaceSocialPostAdCopySafe(fallbackCopy)) {
        throw new Error("MARKETPLACE_SKILL_AD_COPY_UNSAFE:social-commerce-caption");
      }
      return [variant, fallbackCopy];
    })
  );
  await db.transaction(async tx => {
    const [lockedRun] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .for("update")
      .limit(1);
    if (!lockedRun) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Auto review run not found" });
    }
    const currentMetadata = parseStagedMetadata(lockedRun);
    if (stagedMetadataStateDigest(currentMetadata) !== input.expectedStateDigest) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    const raw = record(lockedRun.metadataJson);
    const pipeline = record(raw.stagedPipeline);
    const socialCaption = record(pipeline.socialCaption);
    const plan = record(pipeline.plan);
    const planProduct = record(plan.product);
    const savedCopies = record(socialCaption.postImageAdCopyByVariant);
    await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: {
          ...raw,
          ...(enhancedDescriptionForCopy
            ? {
                productTruth: {
                  ...record(raw.productTruth),
                  description: enhancedDescriptionForCopy,
                },
              }
            : {}),
          stagedPipeline: {
            ...pipeline,
            ...(enhancedDescriptionForCopy
              ? {
                  plan: {
                    ...plan,
                    product: {
                      ...planProduct,
                      description: enhancedDescriptionForCopy,
                    },
                  },
                }
              : {}),
            socialCaption: {
              ...socialCaption,
              ...(enhancedDescriptionForCopy
                ? {
                    imageAdCopyDescriptionEnrichedAt:
                      new Date().toISOString(),
                  }
                : {}),
              postImageAdCopyByVariant: { ...savedCopies, ...adCopyByVariant },
            },
          },
        },
        updatedAt: new Date(),
      })
      .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));
  });
  return {
    requestHash: context.requestHash,
    adCopyByVariant,
  };
}

export async function generateStagedAutoReviewSocialPostImages(input: {
  runId: string;
  batchId: string;
  expectedStateDigest?: string;
  expectedRequestHash?: string;
  requestIdempotencyKey: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageSet?: "social_post" | "video_overlay";
  carouselTotal?: 4 | 5 | 6;
  reviewExistingImages?: boolean;
  variants: MarketplaceSocialImageVariant[];
  replaceCompletedVariants?: boolean;
  repairInstructions?: Partial<Record<MarketplaceSocialImageVariant, string>>;
  adCopyOverrides?: Partial<Record<MarketplaceSocialImageVariant, {
    headline: string;
    supporting: string;
    points: string[];
    cta: string;
  }>>;
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
  workerExecution?: boolean;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}) {
  const imageSet = input.imageSet ?? "social_post";
  const imageKey = imageSet === "video_overlay" ? "videoOverlays" : "postImages";
  const operationName = imageSet === "video_overlay"
    ? "staged_social_video_overlays_generation"
    : "staged_social_post_images_generation";
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  if (
    input.requestIdempotencyKey.trim().length < 8 ||
    input.batchId.trim().length < 1
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid request key",
    });
  }
  const requestedVariants = new Set(input.variants);
  const variants = STAGED_SOCIAL_IMAGE_VARIANTS.filter(variant =>
    requestedVariants.has(variant)
  );
  if (
    variants.length === 0 ||
    variants.length !== input.variants.length ||
    new Set(variants).size !== variants.length
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_image_variants_invalid",
    });
  }
  if (!input.modelId.trim()) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_image_selection_invalid",
    });
  }

  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const context = resolveStagedSocialPostImagesContext({
    run,
    metadata,
    modelId: input.modelId,
    aspectRatio: input.aspectRatio,
    imageSet,
  });
  if (input.reviewExistingImages !== true) {
    await resolveMarketplaceSocialPostImageModel({
      modelId: input.modelId,
      aspectRatio: input.aspectRatio,
      tenantId,
      userId: input.auth.userId,
      transparentOverlay: imageSet === "video_overlay",
    });
  }
  if (
    input.expectedRequestHash &&
    context.requestHash !== input.expectedRequestHash
  ) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const requestHash = context.requestHash;
  if (input.workerExecution && !input.expectedRequestHash) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_social_image_request_hash_required",
    });
  }

  if (!input.workerExecution) {
    if (
      !input.expectedStateDigest ||
      stagedMetadataStateDigest(metadata) !== input.expectedStateDigest
    ) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    const currentImages = record(
      record(record(record(run.metadataJson).stagedPipeline).socialCaption)[imageKey]
    );

    return db.transaction(async tx => {
      const [lockedRun] = await tx
        .select()
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.id, input.runId),
            eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
            tenantAccessClause(input.auth)
          )
        )
        .for("update")
        .limit(1);
      if (!lockedRun) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Auto review run not found",
        });
      }
      const lockedMetadata = parseStagedMetadata(lockedRun);
      if (
        stagedMetadataStateDigest(lockedMetadata) !== input.expectedStateDigest
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_state_drift",
        });
      }
      const lockedContext = resolveStagedSocialPostImagesContext({
        run: lockedRun,
        metadata: lockedMetadata,
        modelId: input.modelId,
        aspectRatio: input.aspectRatio,
        imageSet,
      });
      if (lockedContext.requestHash !== requestHash) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_state_drift",
        });
      }
      const existingJob =
        await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
          tx,
          tenantId,
          input.requestIdempotencyKey
        );
      if (existingJob) {
        if (
          existingJob.jobType !== "marketplace.auto_review.execute" ||
          record(existingJob.inputJson).operation !== operationName
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "idempotency_conflict",
          });
        }
        return {
          runId: lockedRun.id,
          batchId: input.batchId,
          workerJobId: existingJob.id,
          operation: operationName,
          status: existingJob.status,
          requestHash,
        };
      }

      const raw = record(lockedRun.metadataJson);
      const pipeline = record(raw.stagedPipeline);
      const socialCaption = record(pipeline.socialCaption);
      const previousImages = record(socialCaption[imageKey]);
      const sameBatch = previousImages.batchId === input.batchId;
      if (input.reviewExistingImages === true && !sameBatch) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_social_image_review_existing_requires_existing_batch",
        });
      }
      if (sameBatch) {
        if (
          previousImages.requestHash !== requestHash ||
          previousImages.modelId !== input.modelId ||
          previousImages.aspectRatio !== input.aspectRatio
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "staged_state_drift",
          });
        }
        const previousVariants = record(previousImages.variants);
        if (
          input.reviewExistingImages === true &&
          variants.some(variant => {
            const previous = record(previousVariants[variant]);
            return (
              previous.status !== "review_required" ||
              !safeSocialPostImageStorageKey({
                tenantId,
                runId: lockedRun.id,
                variant,
                value: previous.imageStorageKey,
              })
            );
          })
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "staged_social_image_review_existing_artifact_unavailable",
          });
        }
        const hasPendingVariant = STAGED_SOCIAL_IMAGE_VARIANTS.some(variant =>
          ["pending", "running"].includes(
            stagedTextOrEmpty(record(previousVariants[variant]).status)
          )
        );
        if (hasPendingVariant) {
          const previousRequestKey = stagedTextOrEmpty(
            previousImages.lastRequestIdempotencyKey
          );
          const previousJob = previousRequestKey
            ? await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
                tx,
                tenantId,
                previousRequestKey
              )
            : null;
          if (
            previousJob &&
            ACTIVE_STAGED_SOCIAL_IMAGE_JOB_STATUSES.has(previousJob.status)
          ) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "staged_social_images_in_progress",
            });
          }
        }
        if (
          input.replaceCompletedVariants !== true &&
          variants.some(
            variant =>
              record(previousVariants[variant]).status === "completed" &&
              (imageSet === "video_overlay" || record(previousVariants[variant]).brandReviewPassed === true) &&
              safeSocialPostImageStorageKey({
                tenantId,
                runId: lockedRun.id,
                variant,
                value: record(previousVariants[variant]).imageStorageKey,
              })
          )
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "staged_social_image_variant_already_completed",
          });
        }
        if (input.replaceCompletedVariants === true) {
          const allTargetsHaveStoredImages = variants.every(variant => {
            const previous = record(previousVariants[variant]);
            return (
              (previous.status === "completed" ||
                previous.status === "review_required") &&
              Boolean(
                safeSocialPostImageStorageKey({
                  tenantId,
                  runId: lockedRun.id,
                  variant,
                  value: previous.imageStorageKey,
                })
              )
            );
          });
          if (!allTargetsHaveStoredImages) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "staged_social_image_replacement_requires_completed_image",
            });
          }
        }
      } else if (input.replaceCompletedVariants === true) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_social_image_replacement_requires_existing_batch",
        });
      }

      const now = new Date().toISOString();
      const variantStates: Record<string, unknown> = sameBatch
        ? { ...record(previousImages.variants) }
        : createPendingStagedSocialImageVariantStates(
            variants,
            lockedContext.sources
          );
      const isAutomaticRetry = input.requestIdempotencyKey.startsWith(
        STAGED_SOCIAL_IMAGE_AUTO_RETRY_PREFIX
      );
      for (const variant of variants) {
        const previousVariantState = record(variantStates[variant]);
        const repairInstruction =
          input.repairInstructions?.[variant]?.trim().slice(0, 500) ?? "";
        const previousAttempts = Number(
          previousVariantState.generationAttempts
        );
        variantStates[variant] = {
          ...previousVariantState,
          generationAttempts: input.reviewExistingImages === true
            ? Number.isSafeInteger(previousAttempts) && previousAttempts >= 0
              ? previousAttempts
              : 0
            : isAutomaticRetry
            ? Number.isSafeInteger(previousAttempts) && previousAttempts > 0
              ? previousAttempts
              : 0
            : 0,
          status: "pending",
          repairRequested: input.replaceCompletedVariants === true,
          reviewRequested: input.reviewExistingImages === true,
          repairInstruction: repairInstruction || undefined,
          adCopyOverride: input.adCopyOverrides?.[variant] ?? previousVariantState.adCopyOverride,
          lastRepairStatus: undefined,
          lastRepairErrorCode: undefined,
          sourceLabel: lockedContext.sources[variant].label,
          progress: 0,
          errorCode: undefined,
          updatedAt: now,
        };
      }
      const postImages = {
        ...(sameBatch ? previousImages : {}),
        batchId: input.batchId,
        requestHash: lockedContext.requestHash,
        modelId: input.modelId,
        aspectRatio: input.aspectRatio,
        ...(imageSet === "social_post"
          ? variants.every(variant => variant.startsWith("carousel_"))
            ? {
                postImageMode: "carousel",
                carouselTotal: Math.max(
                  input.carouselTotal ?? (sameBatch ? savedCarouselSize(previousImages) : null) ?? 4,
                  ...variants.map(variant => Number(variant.slice("carousel_".length)))
                ),
              }
            : { postImageMode: "three_variants", carouselTotal: null }
          : {}),
        ...(imageSet === "video_overlay"
          ? { transparentTopFraction: 0.7 }
          : {}),
        status: "queued",
        createdAt: sameBatch
          ? stagedTextOrEmpty(previousImages.createdAt) || now
          : now,
        updatedAt: now,
        lastRequestIdempotencyKey: input.requestIdempotencyKey,
        variants: variantStates,
      };
      const nextMetadata = {
        ...raw,
        stagedPipeline: {
          ...pipeline,
          socialCaption: { ...socialCaption, [imageKey]: postImages },
        },
      };
      await tx
        .update(marketplaceAutoReviewRuns)
        .set({ metadataJson: nextMetadata, updatedAt: new Date() })
        .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));
      const queued = await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
        query: tx,
        admission: {
          tenantId,
          userId: lockedRun.userId,
          runId: lockedRun.id,
          operation: {
            operation: operationName,
            ...(imageSet === "video_overlay" ? { imageSet } : {}),
            runId: lockedRun.id,
            batchId: input.batchId,
            expectedRequestHash: lockedContext.requestHash,
            requestIdempotencyKey: input.requestIdempotencyKey,
            ...(input.reviewExistingImages === true
              ? { reviewExistingImages: true }
              : {}),
            ...(input.adCopyOverrides
              ? { adCopyOverrides: input.adCopyOverrides }
              : {}),
            modelId: input.modelId,
            aspectRatio: input.aspectRatio,
            variants,
          },
          idempotencyKey: input.requestIdempotencyKey,
          priority: 35,
        },
      });
      return {
        runId: lockedRun.id,
        batchId: input.batchId,
        workerJobId: queued.jobId,
        operation: operationName,
        status: "queued" as const,
        requestHash: lockedContext.requestHash,
      };
    });
  }

  const postImages = record(
    record(record(record(run.metadataJson).stagedPipeline).socialCaption)[imageKey]
  );
  if (
    postImages.batchId !== input.batchId ||
    postImages.requestHash !== requestHash ||
    postImages.modelId !== input.modelId ||
    postImages.aspectRatio !== input.aspectRatio
  ) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }

  const persistVariant = async (
    variant: MarketplaceSocialImageVariant,
    patch: Record<string, unknown>
  ) =>
    db.transaction(async tx => {
      const [lockedRun] = await tx
        .select()
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.id, input.runId),
            eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
            tenantAccessClause(input.auth)
          )
        )
        .for("update")
        .limit(1);
      if (!lockedRun) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Auto review run not found",
        });
      }
      const lockedMetadata = parseStagedMetadata(lockedRun);
      const currentContext = resolveStagedSocialPostImagesContext({
        run: lockedRun,
        metadata: lockedMetadata,
        modelId: input.modelId,
        aspectRatio: input.aspectRatio,
        imageSet,
      });
      const raw = record(lockedRun.metadataJson);
      const pipeline = record(raw.stagedPipeline);
      const socialCaption = record(pipeline.socialCaption);
      const currentImages = record(socialCaption[imageKey]);
      if (
        currentContext.requestHash !== requestHash ||
        currentImages.batchId !== input.batchId ||
        currentImages.requestHash !== requestHash
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_state_drift",
        });
      }
      const currentVariants = record(currentImages.variants);
      const nextVariants = {
        ...currentVariants,
        [variant]: {
          ...record(currentVariants[variant]),
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      let nextPhotoCaptions = socialCaption.photoCaptions;
      if (
        imageSet === "social_post" &&
        patch.status === "completed" &&
        typeof patch.imageStorageKey === "string" &&
        patch.imageStorageKey !== record(currentVariants[variant]).imageStorageKey
      ) {
        const photoCaptions = record(socialCaption.photoCaptions);
        const photoVariants = record(photoCaptions.variants);
        const oldCaption = record(photoVariants[variant]);
        if (oldCaption.status === "completed") {
          nextPhotoCaptions = {
            ...photoCaptions,
            status: "partial",
            updatedAt: new Date().toISOString(),
            variants: {
              ...photoVariants,
              [variant]: {
                ...oldCaption,
                status: "pending",
                caption: "",
                hashtags: [],
                requestHash: null,
                requestIdempotencyKey: null,
                generatedAt: null,
              },
            },
          };
        }
      }
      const nextSocialCaption = {
        ...socialCaption,
        [imageKey]: { ...currentImages, variants: nextVariants },
        ...(nextPhotoCaptions !== socialCaption.photoCaptions
          ? { photoCaptions: nextPhotoCaptions }
          : {}),
      };
      const statuses = variants.map(item =>
        stagedTextOrEmpty(record(nextVariants[item]).status)
      );
      const groupStatus = statuses.every(status => status === "completed")
        ? "completed"
        : statuses.some(status => status === "running")
          ? "running"
          : statuses.some(status => status === "pending")
            ? "queued"
            : statuses.some(status => status === "review_required")
              ? "review_required"
            : statuses.some(status => status === "completed")
              ? "partial"
              : "failed";
      const nextPostImages = {
        ...currentImages,
        status: groupStatus,
        updatedAt: new Date().toISOString(),
        variants: nextVariants,
      };
      await tx
        .update(marketplaceAutoReviewRuns)
        .set({
          metadataJson: {
            ...raw,
            stagedPipeline: {
              ...pipeline,
              socialCaption: { ...nextSocialCaption, [imageKey]: nextPostImages },
            },
          },
          updatedAt: new Date(),
        })
        .where(eq(marketplaceAutoReviewRuns.id, lockedRun.id));
      return nextPostImages;
    });

  const finalVariantStates = { ...record(postImages.variants) };
  for (const [index, variant] of variants.entries()) {
    const previousVariant = record(record(postImages.variants)[variant]);
    if (
      previousVariant.status === "completed" &&
      (imageSet === "video_overlay" || previousVariant.brandReviewPassed === true) &&
      storedSocialPostImageUrl(previousVariant.imageStorageKey)
    ) {
      finalVariantStates[variant] = previousVariant;
      continue;
    }
    if (input.reviewExistingImages === true) {
      const imageStorageKey = safeSocialPostImageStorageKey({
        tenantId,
        runId: run.id,
        variant,
        value: previousVariant.imageStorageKey,
      });
      const imageUrl = imageStorageKey
        ? storedSocialPostImageUrl(imageStorageKey)
        : null;
      if (!imageStorageKey || !imageUrl) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_social_image_review_existing_artifact_unavailable",
        });
      }
      await persistVariant(variant, {
        status: "running",
        progress: 10,
        reviewRequested: true,
        sourceLabel: context.sources[variant].label,
      });
      try {
        await input.onProgress?.({
          progress: Math.round((index / variants.length) * 100),
          stage: "brand_review",
          message: "กำลังตรวจแบรนด์และตำแหน่งโลโก้จาก PNG ที่สร้างไว้",
        });
      } catch {
        // Progress delivery must not block review of an already generated image.
      }
      try {
        const brandReview = await reviewMarketplaceSocialPostImageArtifact({
          userId: run.userId,
          tenantId,
          publicUrl: input.runtime?.publicUrl,
          runId: run.id,
          requestIdempotencyKey: input.requestIdempotencyKey,
          variant,
          generatedImageUrl: imageUrl,
          productReferenceUrls: context.sources[variant].references
            .filter(source => source.roles?.includes("product_reference"))
            .map(source => source.imageUrl),
          productBrand: context.productBrand,
        });
        const oldPromptCredits = Number(previousVariant.promptCreditsUsed);
        const promptCreditsUsed =
          (Number.isFinite(oldPromptCredits) && oldPromptCredits >= 0
            ? oldPromptCredits
            : 0) + brandReview.creditsUsed;
        const reviewPassed = brandReview.status === "pass";
        const errorCode = reviewPassed
          ? undefined
          : brandReview.status === "reject"
            ? "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED"
            : "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN";
        const nextVariant = {
          ...previousVariant,
          status: reviewPassed ? "completed" : "failed",
          progress: 100,
          imageStorageKey,
          brandReviewPassed: reviewPassed,
          reviewRequested: false,
          ...(errorCode ? { errorCode } : { errorCode: undefined }),
          promptCreditsUsed,
          totalCreditsUsed:
            promptCreditsUsed +
            (Number.isFinite(Number(previousVariant.imageCreditsUsed))
              ? Number(previousVariant.imageCreditsUsed)
              : 0),
          sourceLabel: context.sources[variant].label,
        };
        await persistVariant(variant, nextVariant);
        finalVariantStates[variant] = nextVariant;
        try {
          await input.onProgress?.({
            progress: Math.round(((index + 1) / variants.length) * 100),
            stage: "brand_review",
            message: reviewPassed
              ? "ตรวจแบรนด์ PNG แล้ว ภาพพร้อมใช้งาน"
              : "ภาพไม่ผ่านการตรวจ กรุณาสร้างใหม่",
          });
        } catch {
          // Progress delivery is advisory; the stored review result is authoritative.
        }
      } catch (error) {
        let reviewCreditsUsed = 0;
        if (
          error &&
          typeof error === "object" &&
          "creditsUsed" in error &&
          Number.isFinite(Number(error.creditsUsed)) &&
          Number(error.creditsUsed) >= 0
        ) {
          reviewCreditsUsed = Number(error.creditsUsed);
        }
        const oldPromptCredits = Number(previousVariant.promptCreditsUsed);
        const promptCreditsUsed =
          (Number.isFinite(oldPromptCredits) && oldPromptCredits >= 0
            ? oldPromptCredits
            : 0) + reviewCreditsUsed;
        const errorCode =
          "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE";
        const nextVariant = {
          ...previousVariant,
          status: "review_required",
          brandReviewPassed: false,
          progress: 100,
          imageStorageKey,
          reviewRequested: false,
          errorCode,
          promptCreditsUsed,
          totalCreditsUsed:
            promptCreditsUsed +
            (Number.isFinite(Number(previousVariant.imageCreditsUsed))
              ? Number(previousVariant.imageCreditsUsed)
              : 0),
          sourceLabel: context.sources[variant].label,
        };
        await persistVariant(variant, nextVariant);
        finalVariantStates[variant] = nextVariant;
      }
      continue;
    }
    const previousAttempts = Number(previousVariant.generationAttempts);
    const generationAttempts =
      (Number.isSafeInteger(previousAttempts) && previousAttempts > 0
        ? previousAttempts
        : 0) + 1;
    const previousFailureCode = stagedTextOrEmpty(
      previousVariant.errorCode || previousVariant.lastFailureCode
    );
    const previousProviderRequestKey = stagedTextOrEmpty(
      previousVariant.providerRequestIdempotencyKey ||
        previousVariant.attemptKey
    );
    const previousProviderTaskId = stagedTextOrEmpty(previousVariant.taskId);
    const canResumeProviderTask =
      [
        "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT",
        "MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE",
        "SOCIAL_POST_IMAGE_GENERATION_FAILED",
      ].includes(previousFailureCode) || previousVariant.status === "running";
    const resumeProviderTask =
      canResumeProviderTask &&
      previousProviderTaskId &&
      previousProviderRequestKey
        ? {
            taskId: previousProviderTaskId,
            requestIdempotencyKey: previousProviderRequestKey,
          }
        : undefined;
    const providerRequestIdempotencyKey =
      resumeProviderTask?.requestIdempotencyKey ??
      input.requestIdempotencyKey;
    const reusablePrompt =
      reusableSocialImagePromptFromVariant(previousVariant);
    await persistVariant(variant, {
      status: "running",
      progress: 0,
      generationAttempts,
      sourceLabel: context.sources[variant].label,
      attemptKey: input.requestIdempotencyKey,
      providerRequestIdempotencyKey,
      taskId: resumeProviderTask?.taskId ?? null,
      errorCode: undefined,
    });
    let generated: MarketplaceSocialPostImageResult;
    try {
      generated = await generateMarketplaceSocialPostImage({
        userId: run.userId,
        tenantId,
        publicUrl: input.runtime?.publicUrl,
        runId: run.id,
        batchId: input.batchId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        ...(variant.startsWith("carousel_") ? { carouselTotal: savedCarouselSize(postImages) ?? variants.length } : {}),
        resumeProviderTask,
        onProviderTaskCreated: async taskId => {
          await persistVariant(variant, {
            status: "running",
            taskId,
            attemptKey: input.requestIdempotencyKey,
            providerRequestIdempotencyKey,
            failureStage: "provider_polling",
          });
        },
        modelId: input.modelId,
        aspectRatio: input.aspectRatio,
        transparentOverlay: imageSet === "video_overlay",
        variant,
        language: context.language,
        caption: context.caption,
        ...(context.contentContext
          ? { contentContext: context.contentContext }
          : {}),
        product: context.product,
        productBrand: context.productBrand,
        reusablePrompt,
        repairInstruction: stagedTextOrEmpty(
          previousVariant.repairInstruction
        ).slice(0, 500),
        adCopyOverride: input.adCopyOverrides?.[variant] ?? previousVariant.adCopyOverride,
        sources: context.sources[variant].references,
        onProgress: async progress => {
          const variantProgress = Math.max(
            0,
            Math.min(100, Math.round(Number(progress.progress) || 0))
          );
          await persistVariant(variant, {
            status: "running",
            progress: variantProgress,
          });
          const overallProgress = Math.round(
            ((index + variantProgress / 100) / variants.length) * 100
          );
          await input.onProgress?.({
            progress: overallProgress,
            stage: progress.stage,
            message: progress.message,
          });
        },
      });
    } catch (error) {
      const rawCode =
        error instanceof Error
          ? error.message
          : "SOCIAL_POST_IMAGE_GENERATION_FAILED";
      const errorCode = /^[A-Z0-9_:-]{1,160}$/.test(rawCode)
        ? rawCode
        : "SOCIAL_POST_IMAGE_GENERATION_FAILED";
      const canKeepPreviousImage = Boolean(
        previousVariant.repairRequested === true &&
          safeSocialPostImageStorageKey({
            tenantId,
            runId: run.id,
            variant,
            value: previousVariant.imageStorageKey,
          })
      );
      const generatedArtifact =
        error instanceof MarketplaceSocialPostImageFailure
          ? error.generatedArtifact
          : null;
      const safeGeneratedArtifact = generatedArtifact &&
        safeSocialPostImageStorageKey({
          tenantId,
          runId: run.id,
          variant,
          value: generatedArtifact.imageStorageKey,
        })
        ? generatedArtifact
        : null;
      const hasGeneratedArtifact = Boolean(safeGeneratedArtifact);
      const generatedImageNeedsReview =
        safeGeneratedArtifact?.brandReviewStatus === "unavailable";
      const failedStatus = hasGeneratedArtifact
        ? generatedImageNeedsReview
          ? "review_required"
          : "completed"
        : canKeepPreviousImage
          ? "completed"
          : "failed";
      const failedErrorCode = hasGeneratedArtifact
        ? generatedImageNeedsReview
          ? "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE"
          : safeGeneratedArtifact?.transparencyErrorCode
        : canKeepPreviousImage
          ? undefined
          : errorCode;
      await persistVariant(variant, {
        status: failedStatus,
        progress: 100,
        generationAttempts,
        ...(safeGeneratedArtifact
          ? {
              imageStorageKey: safeGeneratedArtifact.imageStorageKey,
              ...(imageSet === "video_overlay"
                ? {
                    transparentTopFraction:
                      safeGeneratedArtifact.transparencyVerified === true ? 0.7 : null,
                  }
                : {}),
              transparencyVerified: safeGeneratedArtifact.transparencyVerified,
              transparencyErrorCode: safeGeneratedArtifact.transparencyErrorCode,
              taskId: safeGeneratedArtifact.taskId,
              modelId: safeGeneratedArtifact.modelId,
              aspectRatio: safeGeneratedArtifact.aspectRatio,
              brandReviewPassed: safeGeneratedArtifact.brandReviewStatus === "pass",
              imageCreditsUsed: safeGeneratedArtifact.imageCreditsUsed,
              promptCreditsUsed: safeGeneratedArtifact.promptCreditsUsed,
              totalCreditsUsed:
                safeGeneratedArtifact.imageCreditsUsed +
                safeGeneratedArtifact.promptCreditsUsed,
              imagePrompt: safeGeneratedArtifact.imagePrompt,
              negativePrompt: safeGeneratedArtifact.negativePrompt,
              promptModel: safeGeneratedArtifact.promptModel,
              promptProvider: safeGeneratedArtifact.promptProvider,
              adCopy: safeGeneratedArtifact.adCopy,
            }
          : {}),
        ...(error instanceof MarketplaceSocialPostImageFailure
          ? {
              promptCreditsUsed: error.promptCreditsUsed,
              imageCreditsUsed: error.imageCreditsUsed,
              totalCreditsUsed:
                error.promptCreditsUsed + error.imageCreditsUsed,
              ...(error.reusablePrompt
                ? {
                    imagePrompt: error.reusablePrompt.imagePrompt,
                    negativePrompt: error.reusablePrompt.negativePrompt,
                    promptModel: error.reusablePrompt.model,
                    promptProvider: error.reusablePrompt.provider,
                  }
                : {}),
            }
          : {}),
        taskId:
          error instanceof MarketplaceSocialPostImageFailure
            ? error.providerTaskId
            : null,
        attemptKey: input.requestIdempotencyKey,
        providerRequestIdempotencyKey,
        lastFailureCode: errorCode,
        failureStage:
          error instanceof MarketplaceSocialPostImageFailure
            ? error.failureStage
            : "unknown",
        errorCode: failedErrorCode,
        reviewRequested: false,
        repairRequested: false,
        repairInstruction: undefined,
        ...(canKeepPreviousImage
          ? hasGeneratedArtifact
            ? { lastRepairStatus: "completed", lastRepairErrorCode: undefined }
            : { lastRepairStatus: "failed", lastRepairErrorCode: errorCode }
          : {}),
      });
      finalVariantStates[variant] = {
        ...previousVariant,
        ...(safeGeneratedArtifact
          ? {
              imageStorageKey: safeGeneratedArtifact.imageStorageKey,
              ...(imageSet === "video_overlay"
                ? {
                    transparentTopFraction:
                      safeGeneratedArtifact.transparencyVerified === true ? 0.7 : null,
                  }
                : {}),
              transparencyVerified: safeGeneratedArtifact.transparencyVerified,
              transparencyErrorCode: safeGeneratedArtifact.transparencyErrorCode,
              taskId: safeGeneratedArtifact.taskId,
              modelId: safeGeneratedArtifact.modelId,
              aspectRatio: safeGeneratedArtifact.aspectRatio,
              brandReviewPassed: safeGeneratedArtifact.brandReviewStatus === "pass",
              imageCreditsUsed: safeGeneratedArtifact.imageCreditsUsed,
              promptCreditsUsed: safeGeneratedArtifact.promptCreditsUsed,
              totalCreditsUsed:
                safeGeneratedArtifact.imageCreditsUsed +
                safeGeneratedArtifact.promptCreditsUsed,
              imagePrompt: safeGeneratedArtifact.imagePrompt,
              negativePrompt: safeGeneratedArtifact.negativePrompt,
              promptModel: safeGeneratedArtifact.promptModel,
              promptProvider: safeGeneratedArtifact.promptProvider,
              adCopy: safeGeneratedArtifact.adCopy,
            }
          : {}),
        status: failedStatus,
        generationAttempts,
        taskId:
          error instanceof MarketplaceSocialPostImageFailure
            ? error.providerTaskId
            : null,
        attemptKey: input.requestIdempotencyKey,
        providerRequestIdempotencyKey,
        lastFailureCode: errorCode,
        failureStage:
          error instanceof MarketplaceSocialPostImageFailure
            ? error.failureStage
            : "unknown",
        errorCode: failedErrorCode,
        reviewRequested: false,
        repairRequested: false,
        repairInstruction: undefined,
        ...(canKeepPreviousImage
          ? { lastRepairStatus: "failed", lastRepairErrorCode: errorCode }
          : {}),
        ...(error instanceof MarketplaceSocialPostImageFailure &&
        error.reusablePrompt
          ? {
              promptCreditsUsed: error.promptCreditsUsed,
              imagePrompt: error.reusablePrompt.imagePrompt,
              negativePrompt: error.reusablePrompt.negativePrompt,
              promptModel: error.reusablePrompt.model,
              promptProvider: error.reusablePrompt.provider,
            }
          : {}),
      };
      continue;
    }
    await persistVariant(variant, {
      status: "completed",
      progress: 100,
      generationAttempts,
      imageStorageKey: generated.imageStorageKey,
      ...(imageSet === "video_overlay"
        ? {
            transparentTopFraction: generated.transparencyVerified === true ? 0.7 : null,
            transparencyVerified: generated.transparencyVerified,
            transparencyErrorCode: generated.transparencyErrorCode,
          }
        : {}),
      taskId: generated.taskId,
      attemptKey: input.requestIdempotencyKey,
      providerRequestIdempotencyKey: input.requestIdempotencyKey,
      modelId: generated.modelId,
      brandReviewPassed: generated.brandReview.status === "pass",
      aspectRatio: generated.aspectRatio,
      imageCreditsUsed: generated.imageCreditsUsed,
      promptCreditsUsed: generated.promptCreditsUsed,
      totalCreditsUsed:
        generated.imageCreditsUsed + generated.promptCreditsUsed,
      imagePrompt: generated.imagePrompt,
      negativePrompt: generated.negativePrompt,
      promptModel: generated.promptModel,
      promptProvider: generated.promptProvider,
      adCopy: generated.adCopy,
      sourceLabel: context.sources[variant].label,
      errorCode: generated.transparencyErrorCode,
      repairRequested: false,
      repairInstruction: undefined,
      lastRepairStatus:
        previousVariant.repairRequested === true ? "completed" : undefined,
      lastRepairErrorCode: undefined,
    });
    finalVariantStates[variant] = {
      ...previousVariant,
      status: "completed",
      generationAttempts,
      taskId: generated.taskId,
      attemptKey: input.requestIdempotencyKey,
      providerRequestIdempotencyKey: input.requestIdempotencyKey,
      lastFailureCode: undefined,
      failureStage: undefined,
      imageStorageKey: generated.imageStorageKey,
      adCopy: generated.adCopy,
      ...(imageSet === "video_overlay"
        ? {
            transparentTopFraction: generated.transparencyVerified === true ? 0.7 : null,
            transparencyVerified: generated.transparencyVerified,
            transparencyErrorCode: generated.transparencyErrorCode,
            errorCode: generated.transparencyErrorCode,
          }
        : {}),
      brandReviewPassed: generated.brandReview.status === "pass",
      repairRequested: false,
      repairInstruction: undefined,
      lastRepairStatus:
        previousVariant.repairRequested === true ? "completed" : undefined,
      lastRepairErrorCode: undefined,
    };
  }
  const failedVariantsForRetry = variants.flatMap(variant => {
    const state = record(finalVariantStates[variant]);
    const attempts = Number(state.generationAttempts);
    const errorCode = stagedTextOrEmpty(state.errorCode);
    return state.status === "failed" && Number.isSafeInteger(attempts)
      ? [{ variant, attempts, errorCode }]
      : [];
  });
  const autoRetry = failedVariantsForRetry.length
    ? await queueStagedSocialPostImageAutoRetry({
        db,
        runId: run.id,
        batchId: input.batchId,
        requestHash,
        requestIdempotencyKey: input.requestIdempotencyKey,
        modelId: input.modelId,
        aspectRatio: input.aspectRatio,
        imageSet,
        auth: input.auth,
        tenantId,
        failedVariants: failedVariantsForRetry,
      })
    : null;
  if (autoRetry) {
    for (const variant of autoRetry.variants) {
      finalVariantStates[variant] = {
        ...record(finalVariantStates[variant]),
        status: "pending",
        errorCode: undefined,
      };
    }
  }
  const completedCount = variants.filter(
    variant =>
      record(finalVariantStates[variant]).status === "completed" &&
      storedSocialPostImageUrl(
        record(finalVariantStates[variant]).imageStorageKey
      )
  ).length;
  const captionTargets = imageSet === "social_post" ? variants.filter(
    variant =>
      !variant.startsWith("carousel_") &&
      record(finalVariantStates[variant]).status === "completed" &&
      record(finalVariantStates[variant]).lastRepairStatus !== "failed" &&
      storedSocialPostImageUrl(
        record(finalVariantStates[variant]).imageStorageKey
      )
  ) : [];
  let photoCaptionWorkerJobId: string | null = null;
  if (captionTargets.length) {
    const captionRequestDigest = createHash("sha256")
      .update(`${input.requestIdempotencyKey}\n${captionTargets.join(",")}`)
      .digest("hex")
      .slice(0, 48);
    const captionJob = await queueStagedSocialPhotoCaptionGeneration({
      runId: run.id,
      auth: input.auth,
      variants: captionTargets,
      requestIdempotencyKey: `photo-caption:${captionRequestDigest}`,
      expectedPostImagesRequestHash: requestHash,
    });
    photoCaptionWorkerJobId = captionJob.workerJobId;
  }
  return {
    runId: run.id,
    batchId: input.batchId,
    operation: operationName,
    status:
      autoRetry
        ? "queued"
        : completedCount === variants.length
        ? "completed"
        : completedCount > 0
          ? "partial"
          : "failed",
    completedCount,
    totalCount: variants.length,
    ...(autoRetry ? { autoRetryWorkerJobId: autoRetry.workerJobId } : {}),
    ...(photoCaptionWorkerJobId ? { photoCaptionWorkerJobId } : {}),
  };
}

async function mutateOwnedCheckpoint(input: {
  runId: string;
  checkpointId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  mutation: Parameters<typeof mutateStagedCheckpointMetadata>[0]["mutation"];
  jobType: string;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  if (input.idempotencyKey.trim().length < 8) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid idempotency key",
    });
  }

  return db.transaction(async tx => {
    const [run] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .limit(1);
    if (!run) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Auto review run not found",
      });
    }
    assertStagedRunMutable(run);
    assertStagedMetadataPersisted(run);
    const metadata = parseStagedMetadata(run);
    const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
    const existingJob =
      await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        tx,
        tenantId,
        input.idempotencyKey
      );
    if (existingJob) {
      if (existingJob.jobType !== "marketplace.auto_review.execute") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "idempotency_conflict",
        });
      }
      return {
        runId: run.id,
        operation: operationFromWorkerJob(existingJob, run),
        status: existingJob.status,
      };
    }
    const operationId = `staged-op-${nanoid(12)}`;
    const result = mutateStagedCheckpointMetadata({
      metadata,
      checkpointId: input.checkpointId,
      expectedStateDigest: input.expectedStateDigest,
      operationId,
      mutation: input.mutation,
    });
    if (!result.ok) {
      throw new TRPCError({
        code:
          result.reasonCode === "staged_state_drift"
            ? "CONFLICT"
            : "BAD_REQUEST",
        message: result.reasonCode,
      });
    }
    const metadataWithClearedCorrection = {
      ...result.metadata,
      stagedPipeline: {
        ...((result.metadata as any).stagedPipeline ?? {}),
        correctionRequired: null,
      },
    };
    const operation = buildStagedOperationEnvelope({
      operationId,
      runId: run.id,
      stateDigest: stagedMetadataStateDigest(metadataWithClearedCorrection),
      planRevision: result.operation.planRevision,
    });
    const now = new Date();
    const [updated] = await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: metadataWithClearedCorrection as Record<string, any>,
        updatedAt: now,
      })
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, run.id),
          eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
        )
      )
      .returning({ id: marketplaceAutoReviewRuns.id });
    if (!updated) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
      query: tx,
      admission: {
        tenantId,
        userId: input.auth.userId,
        runId: run.id,
        operation: {
          operation: "advance_run",
          runId: run.id,
          operationId,
        },
        idempotencyKey: input.idempotencyKey,
        priority: 40,
      },
    });
    return { runId: run.id, operation, status: "queued" as const };
  });
}

async function mutateOwnedStagedMetadata(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  queueAdvance?: boolean;
  /** Allow a signed manual shot upload to resume terminal runs. */
  allowTerminalShotMediaUpload?: boolean;
  /** Resume only a failed run whose persisted plan still awaits concept selection. */
  resumeFailedStoryConcept?: StagedStoryConceptOption;
  targetShotIds?: number[];
  terminalImageDispatchTargets?: StagedAutoReviewGenerationTarget[];
  terminalVideoPromptTargets?: Array<{
    shotId: number;
    stage: "image" | "video";
  }>;
  /** Permit speaker review metadata updates on completed drafts without video artifacts. */
  terminalSpeakerDetectionTargets?: number[];
  /** Permit a user-owned product video overlay patch after shot generation has completed. */
  allowTerminalProductVideoOverlayChange?: boolean;
  /** Permit a per-shot story-animation setting change without reopening generation. */
  allowTerminalStoryAnimationChange?: boolean;
  /** Reopen a completed run after a per-shot narrative/action edit invalidates downstream media. */
  allowTerminalShotReviewEdit?: boolean;
  /** Revalidate the queued prompt even when the storyboard digest did not change. */
  validatePromptSnapshot?: (metadata: ReturnType<typeof parseStagedMetadata>) => void;
  /** Merge queued shot prompts when only unrelated shot state changed. */
  allowStateDrift?: (
    metadata: ReturnType<typeof parseStagedMetadata>
  ) => boolean;
  mutate: (
    metadata: ReturnType<typeof parseStagedMetadata>,
    operationId: string
  ) =>
    | {
        metadata: ReturnType<typeof parseStagedMetadata>;
        planRevision: number;
      }
    | Promise<{
        metadata: ReturnType<typeof parseStagedMetadata>;
        planRevision: number;
      }>;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  return db.transaction(async tx => {
    const [run] = await tx
      .select()
      .from(marketplaceAutoReviewRuns)
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, input.runId),
          eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
          tenantAccessClause(input.auth)
        )
      )
      .limit(1);
    if (!run)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Auto review run not found",
      });
    assertStagedMetadataPersisted(run);
    const existingMetadata = parseStagedMetadata(run);
    // Manual media replacement resumes terminal runs so the uploaded asset can
    // be attached and reviewed immediately.
    const reopenForShotMediaUpload = Boolean(
      input.allowTerminalShotMediaUpload &&
        STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))
    );
    const reopenForShotReviewEdit = Boolean(
      input.allowTerminalShotReviewEdit &&
        STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))
    );
    if (
      input.terminalImageDispatchTargets &&
      input.queueAdvance !== false
    ) {
      assertTerminalImageDispatchAllowed(
        run,
        existingMetadata,
        input.terminalImageDispatchTargets
      );
    } else if (input.terminalVideoPromptTargets && input.queueAdvance === false) {
      assertTerminalVideoPromptGenerationAllowed(
        run,
        existingMetadata,
        input.terminalVideoPromptTargets
      );
    } else if (
      input.terminalSpeakerDetectionTargets &&
      input.queueAdvance === false
    ) {
      assertTerminalSpeakerDetectionAllowed(
        run,
        existingMetadata,
        input.terminalSpeakerDetectionTargets
      );
    } else if (
      !reopenForShotMediaUpload &&
      !reopenForShotReviewEdit &&
      !input.allowTerminalProductVideoOverlayChange &&
      !input.allowTerminalStoryAnimationChange
    ) {
      assertStoryConceptRedraftMutable(
        run,
        existingMetadata,
        input.resumeFailedStoryConcept
      );
    }
    const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
    const existingJob =
      await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
        tx,
        tenantId,
        input.idempotencyKey
      );
    if (existingJob) {
      if (existingJob.jobType !== "marketplace.auto_review.execute") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "idempotency_conflict",
        });
      }
      return {
        runId: run.id,
        operation: operationFromWorkerJob(existingJob, run),
        status: existingJob.status,
      };
    }
    if (input.validatePromptSnapshot) {
      input.validatePromptSnapshot(existingMetadata);
    } else if (
      stagedMetadataStateDigest(existingMetadata) !==
        input.expectedStateDigest &&
      !input.allowStateDrift?.(existingMetadata)
    ) {
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    const operationId = `staged-op-${nanoid(12)}`;
    const changed = await input.mutate(existingMetadata, operationId);
    const planRevisionChanged =
      changed.planRevision !==
      existingMetadata.stagedSequentialStoryboard.planRevision;
    const changedMetadata =
      planRevisionChanged && changed.metadata.creativeQc
        ? { ...changed.metadata, creativeQc: createMarketplaceDraftQcState() }
        : changed.metadata;
    const metadata = {
      ...(reopenForShotReviewEdit
        ? clearStagedShotRenderRefs(changedMetadata)
        : changedMetadata),
      stagedPipeline: {
        ...((changed.metadata as any).stagedPipeline ?? {}),
        correctionRequired: null,
      },
      planReview: {
        ...changedMetadata.planReview,
        lastOperationId: operationId,
      },
    };
    const operation = buildStagedOperationEnvelope({
      operationId,
      runId: run.id,
      stateDigest: stagedMetadataStateDigest(metadata),
      planRevision: changed.planRevision,
    });
    const now = new Date();
    const reviveForImageDispatch = Boolean(
      input.terminalImageDispatchTargets &&
        STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))
    );
    const reviveForStoryConcept = Boolean(
      input.resumeFailedStoryConcept && String(run.status) === "failed"
    );
    const [updated] = await tx
      .update(marketplaceAutoReviewRuns)
      .set({
        metadataJson: metadata as Record<string, any>,
        ...(reopenForShotMediaUpload
          ? {
              status: "running",
              currentStage: "storyboard_review",
              stageIndex: 6,
              completedAt: null,
              errorMessage: null,
            }
          : reviveForImageDispatch
          ? {
              status: "running",
              currentStage: "image_generation",
              stageIndex: 5,
              completedAt: null,
            }
          : reviveForStoryConcept
          ? {
              status: "running",
              currentStage: "concept_story",
              stageIndex: 3,
              completedAt: null,
              errorMessage: null,
            }
          : {}),
        ...(reopenForShotReviewEdit
          ? {
              status: "running",
              currentStage: "storyboard_review",
              stageIndex: 6,
              completedAt: null,
              errorMessage: null,
              renderJobId: null,
              resultLibraryItemId: null,
              resultJson: clearStagedShotRenderResult(run.resultJson),
            }
          : {}),
        ...(input.allowTerminalShotMediaUpload
          ? {
              renderJobId: null,
              resultLibraryItemId: null,
              resultJson: clearStagedShotRenderResult(run.resultJson),
            }
          : {}),
        updatedAt: now,
      })
      .where(
        and(
          eq(marketplaceAutoReviewRuns.id, run.id),
          eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
        )
      )
      .returning({ id: marketplaceAutoReviewRuns.id });
    if (!updated) {
      if (input.validatePromptSnapshot) throw new MarketplaceAutoReviewStateWriteConflict();
      throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    }
    if (input.queueAdvance !== false) {
      await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
        query: tx,
        admission: {
          tenantId,
          userId: input.auth.userId,
          runId: run.id,
        operation: {
          operation: "advance_run",
          runId: run.id,
          operationId,
          ...(input.targetShotIds
            ? { targetShotIds: input.targetShotIds }
            : input.terminalImageDispatchTargets
            ? {
                targetShotIds: input.terminalImageDispatchTargets.map(
                  target => target.shotId
                  ),
                }
              : {}),
          },
          idempotencyKey: input.idempotencyKey,
          priority: 40,
        },
      });
    }
    return {
      runId: run.id,
      operation,
      status:
        input.queueAdvance === false
          ? ("completed" as const)
          : ("queued" as const),
    };
  });
}

export async function startStagedAutoReviewBulkGeneration(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  targets: StagedAutoReviewGenerationTarget[];
  auth: StagedCheckpointAuth;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  assertSavedImagePromptsAvailable(metadata, input.targets);
  assertStagedBulkGenerationAllowed(run, metadata, input.targets);
  const videoDispatchTargets = input.targets.filter(
    target => target.stage === "video" && !target.promptOnly
  );
  if (videoDispatchTargets.length > 0) {
    reportStagedVideoPromptSpeakerBindingGaps({
      metadata: metadata as unknown as Record<string, any>,
      plan: planAndMetadataFromRun(run).plan,
      targets: videoDispatchTargets,
    });
  }
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    input.idempotencyKey
  );
  if (existingJob) {
    if (
      existingJob.jobType !== "marketplace.auto_review.execute" ||
      record(existingJob.inputJson).operation !== "staged_bulk_generation"
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "idempotency_conflict",
      });
    }
    return {
      runId: run.id,
      workerJobId: existingJob.id,
      operation: "staged_bulk_generation",
      status: existingJob.status,
    };
  }

  // This mutation only admits a durable job. Its targets and prerequisites
  // have just been validated against the latest persisted metadata above,
  // and the worker validates them again before applying anything. Comparing
  // the whole-storyboard digest here made an unrelated shot update reject an
  // otherwise valid job (the common case when users generate prompts for
  // several shots while worker results are being saved).
  assertStoryPlanApprovedForPromptRefresh(metadata, input.targets);
  if (input.targets.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_bulk_targets_required",
    });
  }
  const seenShots = new Set<number>();
  for (const target of input.targets) {
    if (seenShots.has(target.shotId)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "staged_bulk_duplicate_shot",
      });
    }
    seenShots.add(target.shotId);
    if (target.promptOnly && !target.refreshPrompt) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `staged_prompt_generation_requires_refresh:shot-${target.shotId}`,
      });
    }
    if (!target.promptOnly) {
      const model = target.model?.trim();
      if (!model) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `STAGED_${target.stage.toUpperCase()}_MODEL_REQUIRED`,
        });
      }
      modelProvider(model);
      modelCost(model);
    }
    const shot = metadata.stagedSequentialStoryboard.shots.find(
      item => item.shotId === target.shotId
    );
    if (!shot) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "staged_invalid_shot_contract",
      });
    }
    if (target.stage === "video") {
      assertStagedVideoPromptImageReady({
        shotId: target.shotId,
        shot,
        checkpoints: metadata.stagedSequentialStoryboard.reviewCheckpoints,
        allowAwaitingImageResult: target.promptOnly && target.refreshPrompt,
        allowProductFidelityReview: target.promptOnly && target.refreshPrompt,
      });
      if (!target.promptOnly) {
        reportStagedVideoPromptSpeakerBindingGaps({
          metadata: metadata as unknown as Record<string, any>,
          plan: record(record((metadata as any).stagedPipeline).plan) as unknown as StagedStoryArcPlan,
          targets: [target],
        });
      }
    }
    const taskKeys =
      target.stage === "image"
        ? [`image:${target.shotId}`, `video:${target.shotId}`]
        : [`image:${target.shotId}`, `video:${target.shotId}`];
    const hasTaskInFlight = taskKeys.some(key =>
      ["pending", "processing", "submitted"].includes(
        stagedTaskStatus(record((metadata as any).stagedPipeline), key) ?? ""
      )
    );
    if (hasTaskInFlight && !target.promptOnly) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "staged_media_task_in_flight",
      });
    }
    if (
      target.stage === "image" &&
      !target.refreshPrompt &&
      !target.replaceExisting &&
      (shot.imageArtifactHash || shot.imageArtifactUrl)
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "staged_bulk_target_already_has_image",
      });
    }
    if (
      target.stage === "video" &&
      !target.promptOnly &&
      !target.replaceExisting &&
      (shot.videoArtifactHash || shot.videoArtifactUrl)
    ) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_bulk_video_target_not_ready",
      });
    }
  }

  const queued = await enqueueMarketplaceAutoReviewWorkerJob({
    tenantId,
    userId: run.userId,
    runId: run.id,
    operation: {
      operation: "staged_bulk_generation",
      runId: run.id,
      expectedStateDigest: input.expectedStateDigest,
      requestIdempotencyKey: input.idempotencyKey,
      targets: input.targets,
    },
    idempotencyKey: input.idempotencyKey,
    priority: 35,
  });
  return {
    runId: run.id,
    workerJobId: queued.jobId,
    operation: "staged_bulk_generation",
    status: "queued",
    targetCount: input.targets.length,
  };
}

/**
 * Worker-side bulk prompt preparation. The complete target set is committed
 * in one staged metadata transaction, then one canonical advance job submits
 * the generated images/videos. Closing or refreshing the browser cannot
 * interrupt this batch.
 */
export async function executeStagedAutoReviewBulkGeneration(input: {
  runId: string;
  expectedStateDigest: string;
  requestIdempotencyKey: string;
  targets: StagedAutoReviewGenerationTarget[];
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  let run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  let metadata = parseStagedMetadata(run);
  assertSavedImagePromptsAvailable(metadata, input.targets);
  assertStagedBulkGenerationAllowed(run, metadata, input.targets);
  assertStoryPlanApprovedForPromptRefresh(metadata, input.targets);
  const videoDispatchTargets = input.targets.filter(
    target => target.stage === "video" && !target.promptOnly
  );
  if (videoDispatchTargets.length > 0) {
    reportStagedVideoPromptSpeakerBindingGaps({
      metadata: metadata as unknown as Record<string, any>,
      plan: planAndMetadataFromRun(run).plan,
      targets: videoDispatchTargets,
    });
  }
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const requestHash = createHash("sha256")
    .update(input.requestIdempotencyKey)
    .digest("hex");
  const receipts = record(record(metadata.stagedPipeline).bulkGenerationReceipts);
  if (receipts[requestHash]) {
    return {
      runId: run.id,
      alreadyQueued: true,
      shotCount: Array.isArray(receipts[requestHash].shotIds)
        ? receipts[requestHash].shotIds.length
        : 0,
    };
  }

  const references = currentStagedProductReferenceAssessment(metadata);
  const lookupPlan = planAndMetadataFromRun(run).plan;
  if (!references.status && references.urls.length > 0 && lookupPlan.shots.some(shot =>
    input.targets.some(target => target.stage === "image" && target.shotId === shot.shotId) &&
    isStagedProductVisibleInShot(
      shot,
      lookupPlan.product.productName,
      lookupPlan.contentMode,
    )
  )) {
    // Check before replacing any saved artifact or starting a paid render.
    const assessment = await assessStagedProductReferenceImages({
      ...references, userId: run.userId, tenantId, publicUrl: input.runtime?.publicUrl,
      preferredModel: metadata.visionQaModelOverride,
    });
    const [updated] = await db.update(marketplaceAutoReviewRuns).set({
      metadataJson: {
        ...metadata,
        stagedPipeline: {
          ...record(metadata.stagedPipeline),
          productReferenceAssessment: { hash: references.hash, ...assessment },
        },
      },
      updatedAt: new Date(),
    }).where(and(eq(marketplaceAutoReviewRuns.id, run.id), eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt))).returning();
    if (!updated) throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
    run = updated;
    metadata = parseStagedMetadata(run);
  }
  const stagedPipeline = record(metadata.stagedPipeline);

  const promptByShot = new Map<
    number,
    {
      prompt: string;
      model: string;
      provider: string;
      estimatedCredits: number;
      skillRuns: MarketplaceVideoPromptSkillRun[];
      source?: "skill" | "shot_contract_fallback";
      generated: boolean;
      detectedPeople?: Array<{ id: string; appearance: string }>;
    }
  >();
  const promptContextDigests = new Map<number, string>();
  // Validate the complete batch before any skill call. Prompt-only jobs can
  // run alongside media work; media dispatch requires the shot to be settled.
  for (const target of input.targets) {
    if (!target.promptOnly) {
      const model = target.model?.trim();
      if (!model) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `STAGED_${target.stage.toUpperCase()}_MODEL_REQUIRED`,
        });
      }
      modelProvider(model);
      modelCost(model);
      assertStagedShotMediaSettledBeforePromptApply(
        stagedPipeline,
        target.shotId
      );
    }
  }
  for (const target of input.targets) {
    const shot = metadata.stagedSequentialStoryboard.shots.find(
      item => item.shotId === target.shotId
    );
    if (!shot) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "staged_invalid_shot_contract",
      });
    }
    const taskKeys =
      target.stage === "image"
        ? [`image:${target.shotId}`, `video:${target.shotId}`]
        : [`image:${target.shotId}`, `video:${target.shotId}`];
    const hasTaskInFlight = taskKeys.some(key =>
      ["pending", "processing", "submitted"].includes(
        stagedTaskStatus(stagedPipeline, key) ?? ""
      )
    );
    if (hasTaskInFlight && !target.promptOnly) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `staged_media_task_in_flight:shot-${target.shotId}`,
      });
    }
    if (target.promptOnly && !target.refreshPrompt) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `staged_prompt_generation_requires_refresh:shot-${target.shotId}`,
      });
    }
    if (
      target.stage === "image" &&
      !target.refreshPrompt &&
      !target.replaceExisting &&
      (shot.imageArtifactHash || shot.imageArtifactUrl)
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `staged_image_already_exists:shot-${target.shotId}`,
      });
    }
    if (
      target.stage === "video" &&
      !target.promptOnly &&
      !target.replaceExisting &&
      (shot.videoArtifactHash || shot.videoArtifactUrl)
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `staged_video_already_exists:shot-${target.shotId}`,
      });
    }
    const currentPrompt =
      target.stage === "image"
        ? String(shot.imagePrompt ?? "").trim()
        : String(shot.videoPrompt ?? "").trim();
    if (!target.refreshPrompt) {
      if (!currentPrompt) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `staged_${target.stage}_prompt_missing:shot-${target.shotId}`,
        });
      }
      const activePromptCheckpoint =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.shotId === target.shotId &&
            checkpoint.kind ===
              (target.stage === "image" ? "image_prompt" : "video_prompt") &&
            checkpoint.state === "approved"
        );
      if (target.promptOnly && !activePromptCheckpoint) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `staged_${target.stage}_prompt_checkpoint_missing:shot-${target.shotId}`,
        });
      }
      const model = target.model?.trim();
      if (!target.promptOnly && !model) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `STAGED_${target.stage.toUpperCase()}_MODEL_REQUIRED`,
        });
      }
      const resolvedModel = target.promptOnly
        ? activePromptCheckpoint?.approvedModel
        : model;
      const resolvedProvider = target.promptOnly
        ? activePromptCheckpoint?.approvedProvider
        : modelProvider(resolvedModel!);
      const estimatedCredits = target.promptOnly
        ? activePromptCheckpoint?.estimatedCredits
        : modelCost(resolvedModel!);
      if (!resolvedModel || !resolvedProvider || estimatedCredits === null) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `staged_${target.stage}_prompt_provenance_missing:shot-${target.shotId}`,
        });
      }
      promptByShot.set(target.shotId, {
        prompt: currentPrompt,
        model: resolvedModel,
        provider: resolvedProvider,
        estimatedCredits,
        skillRuns: [],
        generated: false,
      });
      continue;
    }
    if (target.promptOnly) {
      promptContextDigests.set(
        target.shotId,
        buildStagedShotPromptContextDigest({
          run,
          metadata,
          shotId: target.shotId,
          stage: target.stage,
          publicUrl: input.runtime?.publicUrl,
          tenantId: input.auth.tenantId,
          model: target.promptModel,
        })
      );
    }
    const generatedPrompt = await generateCompleteStagedShotPrompt({
      run,
      metadata,
      shotId: target.shotId,
      publicUrl: input.runtime?.publicUrl,
      tenantId: input.auth.tenantId,
      stage: target.stage,
      model: target.promptModel,
      requestIdempotencyKey: `marketplace-auto-review-bulk:${requestHash}:shot-${target.shotId}:${target.stage}`,
    });
    promptByShot.set(target.shotId, { ...generatedPrompt, generated: true });
  }

  if (promptByShot.size === 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_bulk_generation_produced_no_prompts",
    });
  }

  const expectedStateDigest = stagedMetadataStateDigest(metadata);
  const applyIdempotencyKey = `marketplace-auto-review-bulk-apply:${requestHash}`;
  const terminalImageDispatchTargets =
    STAGED_TERMINAL_RUN_STATUSES.has(String(run.status)) &&
    isTerminalSavedImageDispatchTarget(input.targets)
      ? input.targets
      : undefined;
  return mutateOwnedStagedMetadata({
    runId: run.id,
    expectedStateDigest,
    idempotencyKey: applyIdempotencyKey,
    auth: input.auth,
    queueAdvance: input.targets.some(target => !target.promptOnly),
    targetShotIds: input.targets
      .filter(target => !target.promptOnly)
      .map(target => target.shotId),
    ...(terminalImageDispatchTargets
      ? { terminalImageDispatchTargets }
      : {}),
    ...(input.targets.every(target => target.promptOnly && target.refreshPrompt)
      ? { terminalVideoPromptTargets: input.targets }
      : {}),
    allowStateDrift: input.targets.every(target => target.promptOnly)
      ? current =>
          input.targets.every(target => {
            const expectedContextDigest = promptContextDigests.get(
              target.shotId
            );
            const currentShot = current.stagedSequentialStoryboard.shots.find(
              shot => shot.shotId === target.shotId
            );
            return (
              typeof expectedContextDigest === "string" &&
              currentShot !== undefined &&
              buildStagedShotPromptContextDigest({
                run,
                metadata: current,
                shotId: target.shotId,
                stage: target.stage,
                publicUrl: input.runtime?.publicUrl,
                tenantId: input.auth.tenantId,
                model: target.promptModel,
              }) === expectedContextDigest
            );
          })
      : undefined,
    mutate(current, operationId) {
      const nextTargets = input.targets;
      const replacementByShot = new Map<number, any>();
      const nextShots = current.stagedSequentialStoryboard.shots.map(shot => {
        const target = nextTargets.find(item => item.shotId === shot.shotId);
        if (!target) return shot;
        const preparedPrompt = promptByShot.get(target.shotId);
        if (!preparedPrompt) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `staged_bulk_prompt_result_missing:shot-${target.shotId}`,
          });
        }
        const prompt = preparedPrompt.prompt;
        const revision = shot.revision + 1;
        const imagePrompt = target.stage === "image";
        const kind = imagePrompt ? "image_prompt" : "video_prompt";
        const selectedModel = target.model?.trim() ?? "";
        const resolvedModel = target.promptOnly
          ? preparedPrompt.model
          : selectedModel;
        if (!resolvedModel) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `STAGED_${target.stage.toUpperCase()}_MODEL_REQUIRED`,
          });
        }
        const replacement = buildStagedCheckpoint({
          checkpointId: `${kind}:${run.id}:shot-${target.shotId}:r${revision}:bulk-${operationId}`,
          kind,
          shotId: target.shotId,
          revision,
          contentHash: imagePrompt
            ? buildStagedImagePromptContentHash({
                revision,
                shotId: target.shotId,
                prompt,
                referenceManifestHash: requireStagedReferenceManifestHash(
                  current.stagedSequentialStoryboard.referenceManifestHash
                ),
              })
            : buildStagedVideoPromptContentHash({
                revision,
                shotId: target.shotId,
                prompt,
                imageArtifactHash: requireStagedImageArtifactHash(shot),
                productPreviewVideoId: typeof (shot as any).productPreviewVideoId === "string"
                  ? (shot as any).productPreviewVideoId
                  : null,
              }),
          provider: target.promptOnly
            ? preparedPrompt.provider
            : modelProvider(resolvedModel),
          model: resolvedModel,
          estimatedCredits: target.promptOnly
            ? preparedPrompt.estimatedCredits
            : modelCost(resolvedModel),
          referenceManifestHash:
            current.stagedSequentialStoryboard.referenceManifestHash,
          autoApprove: { userId: input.auth.userId },
          ...(!target.promptOnly
            ? {
                mediaDispatchIntent: {
                  requestedByUserId: input.auth.userId,
                },
              }
            : {}),
        });
        replacementByShot.set(target.shotId, replacement);
        return imagePrompt && !target.promptOnly
          ? {
              ...shot,
              revision,
              imagePrompt: prompt,
              imagePromptHash: replacement.contentHash,
              imageArtifactHash: null,
              imageArtifactUrl: null,
              videoPrompt: null,
              videoPromptHash: null,
              videoArtifactHash: null,
              videoArtifactUrl: null,
              state: "image_prompt_awaiting",
            }
          : imagePrompt
            ? {
                ...shot,
                revision,
                imagePrompt: prompt,
                imagePromptHash: replacement.contentHash,
              }
            : {
              ...shot,
              revision,
              videoPrompt: prompt,
              videoPromptHash: replacement.contentHash,
              videoArtifactHash: null,
              videoArtifactUrl: null,
              state: "video_prompt_awaiting",
            };
      });
      const targetByShot = new Map(
        nextTargets.map(target => [target.shotId, target])
      );
      const invalidated = current.stagedSequentialStoryboard.reviewCheckpoints.map(
        checkpoint => {
          const target = targetByShot.get(checkpoint.shotId);
          const invalidatedByImage =
            target?.stage === "image" &&
            (target.promptOnly
              ? checkpoint.kind === "image_prompt"
              : [
                  "image_prompt",
                  "image_result",
                  "video_prompt",
                  "video_result",
                ].includes(checkpoint.kind));
          const invalidatedByVideo =
            target?.stage === "video" &&
            ["video_prompt", "video_result"].includes(checkpoint.kind);
          if (
            (invalidatedByImage || invalidatedByVideo) &&
            checkpoint.state !== "superseded"
          ) {
            return {
              ...checkpoint,
              state: "superseded" as const,
              rejectionReasonCode: "staged_bulk_generation",
            };
          }
          return checkpoint;
        }
      );
      const tasks = removeStagedTasksInvalidatedByPrompt(
        record((current as any).stagedPipeline),
        nextTargets.map(target => ({
          ...target,
          promptOnly: target.promptOnly,
        }))
      );
      const currentStagedPipeline = record((current as any).stagedPipeline);
      const imageAutoRetryAttempts = {
        ...record(currentStagedPipeline.imageAutoRetryAttempts),
      };
      for (const target of nextTargets) {
        if (target.stage === "image" && !target.promptOnly) {
          delete imageAutoRetryAttempts[String(target.shotId)];
        }
      }
      const existingReceipts = record(
        currentStagedPipeline.bulkGenerationReceipts
      );
      const receiptEntries = Object.entries(existingReceipts).slice(-19);
      const bulkGenerationReceipts = Object.fromEntries([
        ...receiptEntries,
        [
          requestHash,
          {
            queuedAt: new Date().toISOString(),
            shotIds: nextTargets.map(target => target.shotId),
          },
        ],
      ]);
      const generatedAt = new Date().toISOString();
      const promptGeneration = {
        ...record(record((current as any).stagedPipeline).promptGeneration),
      };
      for (const target of nextTargets) {
        const prepared = promptByShot.get(target.shotId);
        if (prepared?.generated) {
          promptGeneration[`${target.stage}:${target.shotId}`] = {
            generatedAt,
            operationId,
            source:
              prepared.source ??
              prepared.skillRuns.map(run => run.skill).join(" + "),
            model: prepared.model,
            provider: prepared.provider,
            estimatedCredits: prepared.estimatedCredits,
            ...insertPromptReceipt(current, target.shotId, prepared.prompt),
            skillRuns: prepared.skillRuns,
            ...(prepared.detectedPeople
              ? {
                  detectedPeople: prepared.detectedPeople,
                  sourceImageHash: current.stagedSequentialStoryboard.shots.find(
                    shot => shot.shotId === target.shotId
                  )?.imageArtifactHash,
                }
              : {}),
          };
        }
      }
      return {
        metadata: {
          ...current,
          stagedPipeline: {
            ...currentStagedPipeline,
            tasks,
            imageAutoRetryAttempts,
            finalAssembly: null,
            promptGeneration,
            bulkGenerationReceipts,
          },
          stagedSequentialStoryboard: {
            ...current.stagedSequentialStoryboard,
            shots: nextShots,
            reviewCheckpoints: [
              ...invalidated,
              ...nextTargets
                .map(target => replacementByShot.get(target.shotId))
                .filter(Boolean),
            ],
          },
        },
        planRevision: current.planReview.planRevision,
      };
    },
  });
}

function replaceCheckpointState(
  metadata: ReturnType<typeof parseStagedMetadata>,
  checkpointId: string,
  state: "superseded"
) {
  return {
    ...metadata,
    stagedSequentialStoryboard: {
      ...metadata.stagedSequentialStoryboard,
      reviewCheckpoints:
        metadata.stagedSequentialStoryboard.reviewCheckpoints.map(checkpoint =>
          checkpoint.checkpointId === checkpointId
            ? { ...checkpoint, state, rejectionReasonCode: "staged_shot_retry" }
            : checkpoint
        ),
    },
  };
}

export async function editStagedAutoReviewShot(input: {
  runId: string;
  shotId?: number;
  expectedStateDigest: string;
  idempotencyKey: string;
  storySummary?: string;
  approvedShotAction?: string;
  dialogue?: string;
  imagePrompt?: string;
  videoPrompt?: string;
  speakerVisualBindings?: Record<string, string>;
  emotionalDirectionOverride?: unknown;
  auth: StagedCheckpointAuth;
}) {
  if (
    ![
      input.storySummary,
      input.approvedShotAction,
      input.dialogue,
      input.imagePrompt,
      input.videoPrompt,
      input.speakerVisualBindings,
      input.emotionalDirectionOverride,
    ].some(value => value !== undefined)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_edit",
    });
  }
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    allowTerminalShotReviewEdit: Boolean(
      input.shotId !== undefined &&
        ((input.storySummary !== undefined || input.dialogue !== undefined) &&
          input.approvedShotAction === undefined ||
          input.approvedShotAction !== undefined &&
            input.storySummary === undefined &&
            input.dialogue === undefined) &&
        input.imagePrompt === undefined &&
        input.videoPrompt === undefined &&
        input.speakerVisualBindings === undefined &&
        input.emotionalDirectionOverride === undefined
    ),
    queueAdvance:
      input.speakerVisualBindings === undefined &&
      input.emotionalDirectionOverride === undefined,
    mutate(metadata, operationId) {
      const storyEdit =
        input.storySummary !== undefined || input.dialogue !== undefined;
      const approvedShotActionEdit = input.approvedShotAction !== undefined;
      const plan = ((metadata as any).stagedPipeline?.plan ??
        null) as StagedStoryArcPlan | null;
      const storyCheckpoint =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.kind === "story_plan" &&
            checkpoint.state !== "superseded"
        );
      if (!plan || !storyCheckpoint) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "checkpoint_not_ready",
        });
      }

      if (storyEdit && input.shotId === undefined) {
        const revision = metadata.planReview.planRevision + 1;
        const storySummary =
          input.storySummary?.trim().slice(0, 4000) || plan.storySummary;
        const nextPlan: StagedStoryArcPlan = {
          ...plan,
          planRevision: revision,
          storySummary,
        };
        nextPlan.storyPlanHash = buildProductionStableHash(nextPlan);
        const replacement = buildStagedCheckpoint({
          checkpointId: `story-plan:${input.runId}:r${revision}:op-${operationId}`,
          kind: "story_plan",
          revision,
          contentHash: nextPlan.storyPlanHash,
          model: "user-edit",
          provider: "user",
          estimatedCredits: 0,
          referenceManifestHash:
            metadata.stagedSequentialStoryboard.referenceManifestHash,
        });
        const invalidatedCheckpoints =
          metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
            checkpoint => {
              const invalidated =
                checkpoint.kind === "story_plan" ||
                checkpoint.kind === "video_prompt" ||
                checkpoint.kind === "video_result" ||
                checkpoint.kind === "audio_plan" ||
                checkpoint.kind === "final_assembly";
              return invalidated && checkpoint.state !== "superseded"
                ? {
                    ...checkpoint,
                    state: "superseded" as const,
                    rejectionReasonCode: "staged_story_updated",
                  }
                : checkpoint;
            }
          );
        const pipeline = record((metadata as any).stagedPipeline);
        const tasks = Object.fromEntries(
          Object.entries(record(pipeline.tasks)).filter(([key]) =>
            !/^(?:image|video|audio):/.test(key)
          )
        );
        return {
          metadata: {
            ...metadata,
            planReview: {
              ...metadata.planReview,
              planRevision: revision,
              status: "awaiting" as const,
              approvedRevision: null,
            },
            stagedPipeline: {
              ...pipeline,
              plan: nextPlan,
              planView: buildStagedPlanView(nextPlan),
              tasks,
              audioPlan: null,
              audioUrl: null,
              finalAssembly: null,
            },
            stagedSequentialStoryboard: {
              ...metadata.stagedSequentialStoryboard,
              planRevision: revision,
              storyPlanStatus: "awaiting" as const,
              storyPlanHash: nextPlan.storyPlanHash,
              shots: metadata.stagedSequentialStoryboard.shots.map(item => ({
                ...item,
                revision: item.revision + 1,
                state:
                  item.imageArtifactHash && item.imageArtifactUrl
                    ? "image_result_approved"
                    : "story_awaiting",
                videoPrompt: null,
                videoPromptHash: null,
                videoArtifactHash: null,
                videoArtifactUrl: null,
              })),
              reviewCheckpoints: [...invalidatedCheckpoints, replacement],
            },
          },
          planRevision: revision,
        };
      }

      if (input.shotId === undefined) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_invalid_shot_contract",
        });
      }
      const shot = metadata.stagedSequentialStoryboard.shots.find(
        item => item.shotId === input.shotId
      );
      if (!shot) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_invalid_shot_contract",
        });
      }

      if (input.emotionalDirectionOverride !== undefined) {
        const normalizedOverride =
          input.emotionalDirectionOverride === null
            ? null
            : normalizeEmotionalDirectionConfig(
                input.emotionalDirectionOverride
              ) ?? null;
        const nextPlan: StagedStoryArcPlan = {
          ...plan,
          shots: plan.shots.map(item =>
            item.shotId === input.shotId
              ? { ...item, emotionalDirectionOverride: normalizedOverride }
              : item
          ),
        };
        const pipeline = record((metadata as any).stagedPipeline);
        return {
          metadata: {
            ...metadata,
            stagedPipeline: {
              ...pipeline,
              plan: nextPlan,
              planView: buildStagedPlanView(nextPlan),
            },
          },
          planRevision: metadata.planReview.planRevision,
        };
      }

      if (approvedShotActionEdit) {
        if (
          input.storySummary !== undefined ||
          input.dialogue !== undefined ||
          input.imagePrompt !== undefined ||
          input.videoPrompt !== undefined ||
          input.speakerVisualBindings !== undefined
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "staged_shot_action_edit_must_be_isolated",
          });
        }
        const approvedShotAction = input.approvedShotAction!.trim();
        if (!approvedShotAction || approvedShotAction.length > 420) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "staged_shot_action_required",
          });
        }
        const revision = shot.revision + 1;
        const invalidatedCheckpoints =
          metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
            checkpoint => {
              const invalidatedVideo =
                checkpoint.shotId === input.shotId &&
                ["video_prompt", "video_result"].includes(checkpoint.kind);
              const invalidatedFinal = checkpoint.kind === "final_assembly";
              return (invalidatedVideo || invalidatedFinal) &&
                checkpoint.state !== "superseded"
                ? {
                    ...checkpoint,
                    state: "superseded" as const,
                    rejectionReasonCode: "staged_shot_action_updated",
                  }
                : checkpoint;
            }
          );
        const tasks = removeStagedTasksInvalidatedByPrompt(
          record((metadata as any).stagedPipeline),
          [{ shotId: input.shotId, stage: "video" }]
        );
        return {
          metadata: {
            ...metadata,
            stagedPipeline: {
              ...record((metadata as any).stagedPipeline),
              tasks,
              finalAssembly: null,
            },
            stagedSequentialStoryboard: {
              ...metadata.stagedSequentialStoryboard,
              shots: metadata.stagedSequentialStoryboard.shots.map(item =>
                item.shotId === input.shotId
                  ? {
                      ...item,
                      revision,
                      approvedShotAction,
                      state:
                        shot.videoPrompt ||
                        shot.videoArtifactHash ||
                        shot.videoArtifactUrl
                          ? "video_prompt_awaiting"
                          : shot.state,
                      videoPrompt: null,
                      videoPromptHash: null,
                      videoArtifactHash: null,
                      videoArtifactUrl: null,
                    }
                  : item
              ),
              reviewCheckpoints: invalidatedCheckpoints,
            },
          },
          planRevision: metadata.planReview.planRevision,
        };
      }

      if (input.speakerVisualBindings !== undefined) {
        if (
          input.storySummary !== undefined || input.dialogue !== undefined ||
          input.imagePrompt !== undefined || input.videoPrompt !== undefined
        ) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "staged_speaker_binding_edit_must_be_isolated" });
        }
        const safeDialogue = removeStagedMinorDialogueLines(
          shot.dialogue,
          plan.cast
        );
        const dialogueSpeakers = getStagedDialogueSpeakerLabels(
          safeDialogue,
          plan.cast,
          stagedShotCastInShot(shot, plan)
        );
        const bindings = input.speakerVisualBindings;
        const promptGeneration = record((metadata as any).stagedPipeline?.promptGeneration);
        const standaloneDetection = record(promptGeneration[`person_detection:${input.shotId}`]);
        const videoDetection = record(promptGeneration[`video:${input.shotId}`]);
        const detectionKey =
          standaloneDetection.sourceImageHash === shot.imageArtifactHash &&
          Array.isArray(standaloneDetection.detectedPeople)
            ? `person_detection:${input.shotId}`
            : `video:${input.shotId}`;
        const currentDetection =
          detectionKey === `person_detection:${input.shotId}`
            ? standaloneDetection
            : videoDetection;
        const detected =
          currentDetection.sourceImageHash === shot.imageArtifactHash &&
          Array.isArray(currentDetection.detectedPeople)
            ? currentDetection.detectedPeople
            : null;
        if (!Array.isArray(detected)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "staged_person_detection_required" });
        }
        if (bindings !== undefined) {
          const detectedIds = new Set(
            detected.map((person: any) => person?.id)
          );
          const selectedIds = Object.values(bindings);
          if (
            Object.keys(bindings).length !== dialogueSpeakers.length ||
            dialogueSpeakers.some(speaker => typeof bindings[speaker] !== "string" || !detectedIds.has(bindings[speaker])) ||
            new Set(selectedIds).size !== selectedIds.length
          ) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "staged_invalid_speaker_visual_bindings" });
          }
        }
        const revision = shot.revision + 1;
        const bindingsSourceHash = buildStagedSpeakerBindingsSourceHash({
          imageArtifactHash: shot.imageArtifactHash,
          dialogue: safeDialogue,
          speakerLabels: dialogueSpeakers,
        });
        const invalidatedCheckpoints = metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
          checkpoint =>
            checkpoint.shotId === input.shotId &&
            ["video_prompt", "video_result"].includes(checkpoint.kind) &&
            checkpoint.state !== "superseded"
              ? {
                  ...checkpoint,
                  state: "superseded" as const,
                  rejectionReasonCode: "staged_speaker_binding_updated",
                }
              : checkpoint
        );
        const tasks = removeStagedTasksInvalidatedByPrompt(
          record((metadata as any).stagedPipeline),
          [{ shotId: input.shotId, stage: "video" }]
        );
        const nextShot = {
          ...shot,
          revision,
          state: "video_prompt_awaiting" as const,
          videoPrompt: null,
          videoPromptHash: null,
          videoArtifactHash: null,
          videoArtifactUrl: null,
          ...(bindings !== undefined
            ? {
                speakerVisualBindings: bindings,
                speakerVisualBindingsImageHash: shot.imageArtifactHash,
                speakerVisualBindingsMatchType: "manual",
                speakerVisualBindingsSourceHash: bindingsSourceHash,
              }
            : {}),
        };
        return {
          metadata: {
            ...metadata,
            stagedPipeline: {
              ...record((metadata as any).stagedPipeline),
              tasks,
              finalAssembly: null,
            },
            stagedSequentialStoryboard: {
              ...metadata.stagedSequentialStoryboard,
              shots: metadata.stagedSequentialStoryboard.shots.map(item =>
                item.shotId === input.shotId
                  ? nextShot
                  : item
              ),
              reviewCheckpoints: invalidatedCheckpoints,
            },
          },
          planRevision: metadata.planReview.planRevision,
        };
      }

      if (storyEdit) {
        const revision = metadata.planReview.planRevision + 1;
        const shotRevision = shot.revision + 1;
        const storySummary = input.storySummary ?? shot.storySummary;
        const visualStoryChanged = storySummary !== shot.storySummary;
        const safeDialogue = removeStagedMinorDialogueLines(
          input.dialogue ?? shot.dialogue,
          plan.cast
        );
        const nextShot = {
          ...shot,
          revision: shotRevision,
          storySummary,
          dialogue: safeDialogue,
          ...(visualStoryChanged
            ? {
                state: "story_awaiting" as const,
                imagePrompt: null,
                imagePromptHash: null,
                imageArtifactHash: null,
                imageArtifactUrl: null,
              }
            : {
                state:
                  shot.imageArtifactHash || shot.imageArtifactUrl
                    ? ("image_result_approved" as const)
                    : ("story_awaiting" as const),
              }),
          videoPrompt: null,
          videoPromptHash: null,
          videoArtifactHash: null,
          videoArtifactUrl: null,
        };
        const nextShots = metadata.stagedSequentialStoryboard.shots.map(item =>
          item.shotId === input.shotId ? nextShot : item
        );
        const nextPlan: StagedStoryArcPlan = {
          ...plan,
          planRevision: revision,
          shots: plan.shots.map((item: any) => {
            if (item.shotId !== input.shotId) return item;
            const updated = {
              ...item,
              storySummary: nextShot.storySummary,
              dialogue: nextShot.dialogue,
            };
            if (input.dialogue !== undefined) {
              const dialogueTurns = parseStagedDialogueTurns(
                nextShot.dialogue,
                plan.cast
              );
              if (dialogueTurns) updated.dialogueTurns = dialogueTurns;
              else delete updated.dialogueTurns;
            }
            return updated;
          }),
        };
        nextPlan.storyPlanHash = buildProductionStableHash(nextPlan);
        const replacement = buildStagedCheckpoint({
          checkpointId: `story-plan:${input.runId}:r${revision}:shot-${input.shotId}:op-${operationId}`,
          kind: "story_plan",
          revision,
          contentHash: nextPlan.storyPlanHash,
          model: "user-edit",
          provider: "user",
          estimatedCredits: 0,
          referenceManifestHash:
            metadata.stagedSequentialStoryboard.referenceManifestHash,
        });
        const dialogueChanged = input.dialogue !== undefined;
        const checkpoints =
          metadata.stagedSequentialStoryboard.reviewCheckpoints
            .filter(checkpoint => {
              if (checkpoint.state === "superseded") return true;
              if (checkpoint.kind === "story_plan") return false;
              if (
                checkpoint.shotId === input.shotId &&
                ["video_prompt", "video_result"].includes(checkpoint.kind)
              ) {
                return false;
              }
              if (
                visualStoryChanged &&
                checkpoint.shotId === input.shotId &&
                ["image_prompt", "image_result"].includes(checkpoint.kind)
              ) {
                return false;
              }
              if (dialogueChanged && checkpoint.kind === "audio_plan")
                return false;
              if (checkpoint.kind === "final_assembly") return false;
              return true;
            })
            .concat(replacement);
        const pipeline = (metadata as any).stagedPipeline ?? {};
        const tasks = Object.fromEntries(
          Object.entries(
            (pipeline.tasks ?? {}) as Record<string, unknown>
          ).filter(
            ([key]) =>
              key !== `image:${input.shotId}` &&
              key !== `video:${input.shotId}` &&
              (!dialogueChanged || key !== "audio:0")
          )
        );
        return {
          metadata: {
            ...metadata,
            planReview: {
              ...metadata.planReview,
              planRevision: revision,
              status: "awaiting" as const,
              approvedRevision: null,
            },
            stagedPipeline: {
              ...pipeline,
              plan: nextPlan,
              planView: buildStagedPlanView(nextPlan),
              tasks,
              finalAssembly: null,
              ...(dialogueChanged ? { audioPlan: null, audioUrl: null } : {}),
            },
            stagedSequentialStoryboard: {
              ...metadata.stagedSequentialStoryboard,
              planRevision: revision,
              storyPlanStatus: "awaiting" as const,
              storyPlanHash: nextPlan.storyPlanHash,
              // A visual story edit invalidates the shot's old image and
              // prompt so it cannot be mistaken for a frame that matches the
              // new action. Dialogue-only edits keep the approved image.
              shots: nextShots,
              reviewCheckpoints: checkpoints,
            },
          },
          planRevision: revision,
        };
      }

      const kind =
        input.imagePrompt !== undefined ? "image_prompt" : "video_prompt";
      const revision = shot.revision + 1;
      const imagePrompt = input.imagePrompt !== undefined;
      const content = imagePrompt
        ? input.imagePrompt!.trim()
        : input.videoPrompt!.trim();
      if (!content) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `staged_${imagePrompt ? "image" : "video"}_prompt_required`,
        });
      }
      if (!imagePrompt) requireStagedImageArtifactHash(shot);
      const replacement = buildStagedCheckpoint({
        checkpointId: `${kind}:${input.runId}:shot-${input.shotId}:r${revision}:op-${operationId}`,
        kind,
        shotId: input.shotId,
        revision,
        contentHash: imagePrompt
          ? buildStagedImagePromptContentHash({
              revision,
              shotId: input.shotId,
              prompt: content,
              referenceManifestHash: requireStagedReferenceManifestHash(
                metadata.stagedSequentialStoryboard.referenceManifestHash
              ),
            })
          : buildStagedVideoPromptContentHash({
              revision,
              shotId: input.shotId,
              prompt: content,
              imageArtifactHash: requireStagedImageArtifactHash(shot),
              productPreviewVideoId: typeof (shot as any).productPreviewVideoId === "string"
                ? (shot as any).productPreviewVideoId
                : null,
            }),
        model: "user-edit",
        provider: "user",
        estimatedCredits: 0,
        referenceManifestHash:
          metadata.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
      });
      const checkpoints =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
          checkpoint => {
            const invalidatedByEdit = imagePrompt
              ? checkpoint.shotId === input.shotId &&
                checkpoint.kind === "image_prompt"
              : checkpoint.shotId === input.shotId &&
                (checkpoint.kind === "video_prompt" ||
                  checkpoint.kind === "video_result");
            const invalidatesFinal = checkpoint.kind === "final_assembly";
            return (invalidatedByEdit || invalidatesFinal) &&
              checkpoint.state !== "superseded"
              ? {
                  ...checkpoint,
                  state: "superseded" as const,
                  rejectionReasonCode: "staged_shot_edit",
                }
              : checkpoint;
          }
        );
      const nextShot = {
        ...shot,
        revision,
        ...(imagePrompt
          ? {
              imagePrompt: content,
              imagePromptHash: replacement.contentHash,
            }
          : {
              videoPrompt: content,
              videoPromptHash: replacement.contentHash,
              videoArtifactHash: null,
              videoArtifactUrl: null,
              state: "video_prompt_awaiting",
            }),
      };
      const pipeline = (metadata as any).stagedPipeline ?? {};
      const tasks = Object.fromEntries(
        Object.entries(
          (pipeline.tasks ?? {}) as Record<string, unknown>
        ).filter(([key]) =>
          imagePrompt
            ? key !== `image:${input.shotId}`
            : key !== `video:${input.shotId}`
        )
      );
      return {
        metadata: {
          ...metadata,
          stagedPipeline: {
            ...pipeline,
            tasks,
            finalAssembly: null,
          },
          stagedSequentialStoryboard: {
            ...metadata.stagedSequentialStoryboard,
            shots: metadata.stagedSequentialStoryboard.shots.map(item =>
              item.shotId === input.shotId ? nextShot : item
            ),
            reviewCheckpoints: [...checkpoints, replacement],
          },
        },
        planRevision: metadata.planReview.planRevision,
      };
    },
  });
}

function stagedAbsoluteReferenceUrl(
  value: string,
  publicUrl?: string | null
): string {
  if (/^https?:\/\//i.test(value)) return value;
  const base = publicUrl?.trim();
  if (!base) throw new Error("MARKETPLACE_PUBLIC_BASE_URL_REQUIRED");
  return new URL(value, `${base.replace(/\/+$/, "")}/`).toString();
}

function requireStagedReferenceManifest(
  metadata: Record<string, any>
): Array<Record<string, any>> {
  const manifest = metadata.customReferenceManifest;
  if (!Array.isArray(manifest) || manifest.length === 0) {
    if (
      metadata.productContextMode === "none" ||
      isMarketplaceAutoReviewNoProductId(metadata.productId)
    ) {
      return [];
    }
    throw new Error("STAGED_REFERENCE_MANIFEST_REQUIRED");
  }
  return manifest.map((entry: unknown, index: number) => {
    const item = record(entry);
    if (
      !Number.isSafeInteger(item.index) ||
      item.index < 1 ||
      typeof item.url !== "string" ||
      !item.url.trim() ||
      typeof item.role !== "string" ||
      !item.role.trim() ||
      typeof item.active !== "boolean"
    ) {
      throw new Error(`STAGED_REFERENCE_MANIFEST_ENTRY_INVALID:${index + 1}`);
    }
    return item;
  });
}

type StagedSocialCaptionSourceRef =
  | { sourceType: "product"; referenceIndex: number; shotId?: never }
  | { sourceType: "shot"; shotId: number; referenceIndex?: never };

function boundedCaptionFacts(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.trim().slice(0, 1000);
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map(item => boundedCaptionFacts(item, depth + 1));
  }
  if (value && typeof value === "object" && depth < 3) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .slice(0, 40)
        .map(([key, item]) => [
          key.slice(0, 100),
          boundedCaptionFacts(item, depth + 1),
        ])
    );
  }
  return undefined;
}

function resolveStagedSocialCaptionContext(
  run: StagedCheckpointRun,
  _metadata: ReturnType<typeof parseStagedMetadata>,
  sourceRef: StagedSocialCaptionSourceRef
) {
  const base = record(run.metadataJson);
  const pipeline = record(base.stagedPipeline);
  const plan = record(pipeline.plan);
  const product = record(plan.product);
  const productName = stagedTextOrEmpty(product.productName).slice(0, 240);
  if (!productName) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_caption_product_info_missing",
    });
  }
  const productInfo = {
    productName,
    description: stagedTextOrEmpty(product.description).slice(0, 3000),
    specs: boundedCaptionFacts(product.specs) as
      Record<string, unknown> | undefined,
  };
  const languagePlan = record(plan.languagePlan);
  const language = languagePlan.summaryLanguage === "en" ? "en" : "th";
  const anchors = record(base.referenceAnchors);
  const contentMode = resolveMarketplaceAutoReviewContentMode({
    contentMode: plan.contentMode ?? anchors.contentMode,
    legacyEmotionalDirection: anchors.emotionalDirection,
  });
  const productLinked = Boolean(
    run.productId && !isMarketplaceAutoReviewNoProductId(run.productId)
  );
  const conceptOptions = Array.isArray(plan.conceptOptions)
    ? plan.conceptOptions.map(record)
    : [];
  const selectedConceptId = stagedTextOrEmpty(plan.selectedConceptId);
  const selectedConcept = conceptOptions.find(
    concept => stagedTextOrEmpty(concept.conceptId) === selectedConceptId
  );
  const storyCharacters = (Array.isArray(base.customReferenceManifest)
    ? base.customReferenceManifest
    : [])
    .map(record)
    .filter(item => item.active === true && item.role === "character")
    .map(item =>
      stagedTextOrEmpty(item.characterName) || stagedTextOrEmpty(item.label)
    )
    .filter(Boolean)
    .slice(0, 8);
  const creativeMetadata = record(plan.creativeMetadata);
  const textList = (value: unknown): string[] => {
    const values = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(/[,;\n]/u)
        : [];
    return values
      .filter((item): item is string => typeof item === "string")
      .map(item => item.trim().slice(0, 240))
      .filter(Boolean)
      .slice(0, 12);
  };
  const visualEntertainmentContext = {
    contentMode,
    ...(stagedTextOrEmpty(selectedConcept?.title) || stagedTextOrEmpty(plan.title)
      ? {
          storyTitle: (
            stagedTextOrEmpty(selectedConcept?.title) ||
            stagedTextOrEmpty(plan.title)
          ).slice(0, 240),
        }
      : {}),
    ...(stagedTextOrEmpty(selectedConcept?.storySummary) ||
    stagedTextOrEmpty(plan.storySummary)
      ? {
          storySummary: (
            stagedTextOrEmpty(selectedConcept?.storySummary) ||
            stagedTextOrEmpty(plan.storySummary)
          ).slice(0, 1600),
        }
      : {}),
    ...(stagedTextOrEmpty(selectedConcept?.angle)
      ? { storyAngle: stagedTextOrEmpty(selectedConcept?.angle).slice(0, 500) }
      : {}),
    ...(stagedTextOrEmpty(selectedConcept?.storyDraft)
      ? { storyDraft: stagedTextOrEmpty(selectedConcept?.storyDraft).slice(0, 1800) }
      : {}),
    creativeFormats: [
      stagedTextOrEmpty(creativeMetadata.creativeFormat),
      stagedTextOrEmpty(creativeMetadata.visualEntertainmentFormat),
    ].filter(Boolean).slice(0, 4),
    narrativeDynamics: textList(creativeMetadata.narrativeDynamics),
    visualEvents: [
      ...textList(creativeMetadata.visualEventTypes),
      ...textList(creativeMetadata.visualEvents),
    ].slice(0, 12),
    ...(storyCharacters.length > 0 ? { characters: storyCharacters } : {}),
    storyBeats: (Array.isArray(plan.shots) ? plan.shots : [])
      .slice(0, 8)
      .map((value: unknown) => {
        const shot = record(value);
        return [
          stagedTextOrEmpty(shot.title),
          stagedTextOrEmpty(shot.storySummary) ||
            stagedTextOrEmpty(shot.visualSummary),
          stagedTextOrEmpty(shot.dialogue),
        ]
          .filter(Boolean)
          .join(" — ")
          .slice(0, 360);
      })
      .filter(Boolean),
  };
  const tipsKnowledgeContext = {
    contentMode,
    tipsKnowledge: normalizeMarketplaceAutoReviewTipsKnowledgeConfig(
      plan.tipsKnowledge ?? anchors.tipsKnowledge
    ),
    ...(stagedTextOrEmpty(selectedConcept?.title)
      ? {
          selectedTopicTitle: stagedTextOrEmpty(selectedConcept?.title).slice(
            0,
            240
          ),
        }
      : {}),
    ...(stagedTextOrEmpty(selectedConcept?.storySummary) ||
    stagedTextOrEmpty(plan.storySummary)
      ? {
          selectedTopicSummary: (
            stagedTextOrEmpty(selectedConcept?.storySummary) ||
            stagedTextOrEmpty(plan.storySummary)
          ).slice(0, 1200),
        }
      : {}),
    ...(stagedTextOrEmpty(anchors.pageDna)
      ? { pageDna: stagedTextOrEmpty(anchors.pageDna).slice(0, 2400) }
      : {}),
    ...(stagedTextOrEmpty(anchors.targetAudience)
      ? {
          targetAudience: stagedTextOrEmpty(anchors.targetAudience).slice(
            0,
            1200
          ),
        }
      : {}),
  };
  const documentaryVisualExplainerContext = {
    contentMode,
    ...(stagedTextOrEmpty(selectedConcept?.title) || stagedTextOrEmpty(plan.title)
      ? {
          selectedTopicTitle: (
            stagedTextOrEmpty(selectedConcept?.title) ||
            stagedTextOrEmpty(plan.title)
          ).slice(0, 240),
        }
      : {}),
    ...(stagedTextOrEmpty(selectedConcept?.storySummary) ||
    stagedTextOrEmpty(plan.storySummary)
      ? {
          selectedTopicSummary: (
            stagedTextOrEmpty(selectedConcept?.storySummary) ||
            stagedTextOrEmpty(plan.storySummary)
          ).slice(0, 1400),
        }
      : {}),
    keyFacts: (Array.isArray(plan.shots) ? plan.shots : [])
      .map((value: unknown) => {
        const shot = record(value);
        return stagedTextOrEmpty(shot.learningPoint);
      })
      .filter(Boolean)
      .slice(0, 12),
    ...(Array.isArray(creativeMetadata.documentaryResearch?.sources)
      ? {
          researchSources: creativeMetadata.documentaryResearch.sources.map(
            (source: Record<string, unknown>) => ({
              sourceId: stagedTextOrEmpty(source.sourceId),
              title: stagedTextOrEmpty(source.title),
              url: stagedTextOrEmpty(source.url),
              publisher: stagedTextOrEmpty(source.publisher),
            })
          ),
        }
      : {}),
    ...(Array.isArray(plan.shots)
      ? {
          shotSourceRefs: plan.shots.flatMap((value: unknown) => {
            const shot = record(value);
            return Array.isArray(shot.sourceRefs)
              ? [{ shotId: Number(shot.shotId), sourceRefs: shot.sourceRefs }]
              : [];
          }),
        }
      : {}),
    ...(stagedTextOrEmpty(creativeMetadata.knowledgeTopic)
      ? { knowledgeTopic: stagedTextOrEmpty(creativeMetadata.knowledgeTopic).slice(0, 240) }
      : {}),
    ...(stagedTextOrEmpty(anchors.targetAudience)
      ? { targetAudience: stagedTextOrEmpty(anchors.targetAudience).slice(0, 1200) }
      : {}),
  };
  const contentContext =
    contentMode === "documentary_visual_explainer"
      ? documentaryVisualExplainerContext
      : contentMode === "tips_knowledge_commerce"
        ? tipsKnowledgeContext
        : contentMode !== "product_review"
          ? visualEntertainmentContext
          : undefined;
  const socialContentContext = contentContext
    ? { ...contentContext, productLinked }
    : undefined;

  let source: {
    type: "product" | "shot";
    label: string;
    imageUrl: string;
    shotId?: number;
    shotContext?: string;
  };
  let sourceEvidence: Record<string, unknown>;
  if (sourceRef.sourceType === "product") {
    const item = requireStagedReferenceManifest(base).find(
      entry => entry.index === sourceRef.referenceIndex
    );
    const imageUrl =
      item?.active === true && item.role !== "character"
        ? safeArtifactUrl(item.url)
        : null;
    if (!item || !imageUrl) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "staged_caption_product_image_unavailable",
      });
    }
    const imageLabel = stagedTextOrEmpty(item.label).slice(0, 180);
    source = {
      type: "product",
      label: imageLabel || `รูปสินค้า ${sourceRef.referenceIndex}`,
      imageUrl,
    };
    sourceEvidence = {
      type: "product",
      referenceIndex: item.index,
      imageUrl,
      role: item.role,
      label: imageLabel,
    };
  } else {
    const shot = _metadata.stagedSequentialStoryboard.shots.find(
      item => item.shotId === sourceRef.shotId
    );
    const imageUrl = shot ? safeArtifactUrl(shot.imageArtifactUrl) : null;
    const imageHash = shot?.imageArtifactHash?.trim();
    if (!shot || !imageUrl || !imageHash) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `staged_caption_shot_image_unavailable:shot-${sourceRef.shotId}`,
      });
    }
    const planShot = Array.isArray(plan.shots)
      ? record(plan.shots[sourceRef.shotId - 1])
      : {};
    const shotContext = [
      stagedTextOrEmpty(planShot.title),
      stagedTextOrEmpty(planShot.visualSummary),
      shot.storySummary,
      shot.dialogue,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2400);
    source = {
      type: "shot",
      label: `Shot ${sourceRef.shotId} · ภาพเริ่มต้น`,
      imageUrl,
      shotId: sourceRef.shotId,
      shotContext,
    };
    sourceEvidence = {
      type: "shot",
      shotId: sourceRef.shotId,
      imageUrl,
      imageHash,
      shotContext,
    };
  }

  const sourceHash = createHash("sha256")
    .update(
      JSON.stringify({
        product: productInfo,
        language,
        contentContext: socialContentContext,
        source: sourceEvidence,
      })
    )
    .digest("hex");
  return {
    sourceHash,
    source,
    product: productInfo,
    language,
    contentContext: socialContentContext,
  };
}

export function resolveStagedSocialCaptionContextForTest(
  run: StagedCheckpointRun,
  metadata: ReturnType<typeof parseStagedMetadata>,
  sourceRef: StagedSocialCaptionSourceRef
) {
  return resolveStagedSocialCaptionContext(run, metadata, sourceRef);
}

type StagedSocialImageReference = {
  label: string;
  imageUrl: string;
  context?: string;
  roles: MarketplaceSocialImageReferenceRole[];
};

type StagedSocialPostImagesContext = {
  requestHash: string;
  imageSet: "social_post" | "video_overlay";
  caption: string;
  language: "th" | "en";
  productBrand?: string;
  product: {
    productName: string;
    description?: string | null;
  contentContext?: GenerateMarketplaceSocialCaptionInput["contentContext"];
    specs?: Record<string, unknown>;
  };
  sources: Record<
    MarketplaceSocialImageVariant,
    {
      label: string;
      imageUrls: string[];
      references: StagedSocialImageReference[];
      context?: string;
    }
  >;
};

function createPendingStagedSocialImageVariantStates(
  variants: readonly MarketplaceSocialImageVariant[],
  sources: StagedSocialPostImagesContext["sources"]
): Record<string, unknown> {
  return Object.fromEntries(
    variants.map(variant => [
      variant,
      {
        status: "pending",
        sourceLabel: sources[variant].label,
        progress: 0,
      },
    ])
  );
}

export function createPendingStagedSocialImageVariantStatesForTest(
  variants: readonly MarketplaceSocialImageVariant[],
  sources: StagedSocialPostImagesContext["sources"]
) {
  return createPendingStagedSocialImageVariantStates(variants, sources);
}

function resolveStagedSocialPostImagesContext(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageSet?: "social_post" | "video_overlay";
}): StagedSocialPostImagesContext {
  const pipeline = record(record(input.run.metadataJson).stagedPipeline);
  const socialCaption = record(pipeline.socialCaption);
  const caption = stagedTextOrEmpty(socialCaption.caption).slice(0, 2000);
  const captionSourceRef: StagedSocialCaptionSourceRef | null =
    socialCaption.sourceType === "product" &&
    Number.isSafeInteger(socialCaption.referenceIndex) &&
    socialCaption.referenceIndex > 0
      ? {
          sourceType: "product",
          referenceIndex: socialCaption.referenceIndex,
        }
      : socialCaption.sourceType === "shot" &&
          Number.isSafeInteger(socialCaption.shotId) &&
          socialCaption.shotId > 0
        ? { sourceType: "shot", shotId: socialCaption.shotId }
        : null;
  if (!caption || !captionSourceRef) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_social_caption_required",
    });
  }
  const captionSource = resolveStagedSocialCaptionContext(
    input.run,
    input.metadata,
    captionSourceRef
  );
  let manifest: Array<Record<string, any>> = [];
  try {
    manifest = requireStagedReferenceManifest(record(input.run.metadataJson));
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== "STAGED_REFERENCE_MANIFEST_REQUIRED"
    ) {
      throw error;
    }
  }
  const referenceItems = (role: "character" | "product") =>
    manifest
      .filter(
        item =>
          item.active &&
          (role === "character"
            ? item.role === "character"
            : item.role === "product")
      )
      .map(item => {
        const imageUrl = safeArtifactUrl(item.url);
        if (!imageUrl) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `staged_social_${role}_reference_unavailable`,
          });
        }
        return {
          item,
          imageUrl,
          label:
            (role === "character"
              ? stagedTextOrEmpty(item.characterName)
              : "") ||
            stagedTextOrEmpty(item.label) ||
            `${role === "character" ? "ตัวละคร" : "รูปสินค้า"} ${item.index}`,
        };
      });
  const refFingerprint = (
    reference: ReturnType<typeof referenceItems>[number]
  ) => ({
    index: reference.item.index,
    role: reference.item.role,
    label: stagedTextOrEmpty(reference.item.label),
    characterName: stagedTextOrEmpty(reference.item.characterName),
    imageUrl: reference.imageUrl,
    checksum: stagedTextOrEmpty(
      reference.item.checksum ??
        reference.item.contentHash ??
        reference.item.sha256 ??
        reference.item.imageHash
    ),
    portraitAssetId: stagedTextOrEmpty(reference.item.portraitAssetId),
    vdCharacterId: stagedTextOrEmpty(reference.item.vdCharacterId),
    variantLabel: stagedTextOrEmpty(reference.item.variantLabel),
  });
  const characterReferences = referenceItems("character");
  const contentContext = captionSource.contentContext;
  const storyBasedImageCopy = Boolean(
    contentContext &&
      contentContext.contentMode !== "product_review" &&
      contentContext.productLinked === false
  );
  const productReferences = referenceItems("product");
  const captionSourceContext = captionSource.source;
  const captionSourceImage: StagedSocialImageReference = {
    label: `Caption context only: ${captionSourceContext.label}`,
    imageUrl: captionSourceContext.imageUrl,
    context: captionSourceContext.shotContext,
    roles: ["caption_context"],
  };
  const characterSources: StagedSocialImageReference[] =
    characterReferences.length
      ? characterReferences.map((reference, index) => ({
        label: `Character identity reference ${index + 1}: ${reference.label}`,
        imageUrl: reference.imageUrl,
        roles: ["character_reference"],
      }))
      : [];
  const baseMetadata = record(input.run.metadataJson);
  const stagedPlan = record(record(baseMetadata.stagedPipeline).plan);
  const planProduct = record(stagedPlan.product);
  const productBrand = stagedTextOrEmpty(
    record(baseMetadata.productTruth).brand ??
      record(stagedPlan.productTruth).brand ??
      planProduct.brand
  ).slice(0, 160);
  const jobProductImages = [
    ...(Array.isArray(planProduct.imageUrls) ? planProduct.imageUrls : []),
    ...(Array.isArray(baseMetadata.productImageUrls)
      ? baseMetadata.productImageUrls
      : []),
  ]
    .map(safeArtifactUrl)
    .filter((url): url is string => Boolean(url))
    .filter((url, index, urls) => urls.indexOf(url) === index)
    .slice(0, 5);
  const productSources: StagedSocialImageReference[] = productReferences.length
    ? productReferences.map((reference, index) => ({
        label: `Product package reference ${index + 1}: ${reference.label}`,
        imageUrl: reference.imageUrl,
        roles: ["product_reference"],
      }))
    : jobProductImages.map((imageUrl, index) => ({
        label: `Product package reference ${index + 1}: job product image ${index + 1}`,
        imageUrl,
        roles: ["product_reference"],
      }));
  if (productSources.length === 0 && !storyBasedImageCopy) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_social_product_reference_required",
    });
  }
  const combinedReferences = new Map<string, StagedSocialImageReference>();
  for (const source of [
    captionSourceImage,
    ...characterSources,
    ...productSources,
  ]) {
    const imageUrl = source.imageUrl.trim();
    if (!imageUrl) continue;
    const existing = combinedReferences.get(imageUrl);
    if (existing) {
      if (!existing.label.split(" | ").includes(source.label)) {
        existing.label = `${existing.label} | ${source.label}`;
      }
      existing.roles = [...new Set([...existing.roles, ...source.roles])];
      existing.context ??= source.context;
      continue;
    }
    combinedReferences.set(imageUrl, {
      ...source,
      imageUrl,
      roles: [...source.roles],
    });
  }
  const adReferences = [...combinedReferences.values()];
  const adReferenceLabel = adReferences.map(source => source.label).join(", ");
  const adImageUrls = adReferences.map(source => source.imageUrl);
  const imageSet = input.imageSet ?? "social_post";
  const requestHash = buildProductionStableHash({
    ...(imageSet === "video_overlay" ? { imageSet } : {}),
    caption,
    hashtags: Array.isArray(socialCaption.hashtags)
      ? socialCaption.hashtags
      : [],
    captionRequestIdempotencyKey: stagedTextOrEmpty(
      socialCaption.requestIdempotencyKey
    ),
    ...(contentContext ? { contentContext } : {}),
    captionSourceHash: captionSource.sourceHash,
    product: captionSource.product,
    language: captionSource.language,
    characterReferences: characterReferences.map(refFingerprint),
    productReferences: productReferences.length
      ? productReferences.map(refFingerprint)
      : productSources.map((source, index) => ({
          index: index + 1,
          role: "product",
          imageUrl: source.imageUrl,
          source: "job_product_image",
        })),
    characterFallbackUsed: characterReferences.length === 0,
    productFallbackUsed: productReferences.length === 0,
    imageModelId: input.modelId.trim(),
    aspectRatio: input.aspectRatio,
  });
  return {
    requestHash,
    imageSet,
    caption,
    language: captionSource.language,
    ...(productBrand ? { productBrand } : {}),
    product: captionSource.product,
    sources: {
      caption_source: {
        label: adReferenceLabel,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      character_reference: {
        label: adReferenceLabel,
        imageUrls: adImageUrls,
        references: adReferences,
      },
      product_reference: {
        label: adReferenceLabel,
        imageUrls: adImageUrls,
        references: adReferences,
      },
      carousel_1: {
        label: `${adReferenceLabel} · ภาพชุดที่ 1`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      carousel_2: {
        label: `${adReferenceLabel} · ภาพชุดที่ 2`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      carousel_3: {
        label: `${adReferenceLabel} · ภาพชุดที่ 3`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      carousel_4: {
        label: `${adReferenceLabel} · ภาพชุดที่ 4`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      carousel_5: {
        label: `${adReferenceLabel} · ภาพชุดที่ 5`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
      carousel_6: {
        label: `${adReferenceLabel} · ภาพชุดที่ 6`,
        imageUrls: adImageUrls,
        references: adReferences,
        context: captionSourceContext.shotContext,
      },
    },
  };
}

export function resolveStagedSocialPostImagesContextForTest(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
}) {
  return resolveStagedSocialPostImagesContext(input);
}

function buildStagedShotSpeakerReferences(input: {
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  shotId: number;
}): MarketplaceSpeakerVisualReference[] {
  try {
    const customManifest = requireStagedReferenceManifest(input.metadata);
    const activeCharacters = customManifest.filter(
      item => item.active && item.role === "character"
    );
    const selection = resolveShotCastSelectionFromMetadata({
      metadata: input.metadata,
      plan: input.plan,
      shotId: input.shotId,
    });
    const selectedCharacters = buildShotOrderedReferenceItems({
      productItems: [],
      characterItems: activeCharacters,
      castInShot: selection.castInShot,
      castLooks: selection.castLooks,
    }).shotCharacterItems;
    const normalizeName = (value: string) =>
      value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
    return (input.plan.cast ?? []).flatMap(member => {
      if (
        isStagedCastMemberMinor(member) ||
        !selection.castInShot.includes(member.castId)
      ) return [];
      const matchingItems = selectedCharacters.filter(item => {
        const name =
          typeof item.characterName === "string" && item.characterName.trim()
            ? item.characterName.trim()
            : typeof item.label === "string"
              ? item.label.trim()
              : "";
        return name && normalizeName(name) === normalizeName(member.name);
      });
      if (matchingItems.length !== 1) return [];
      const url = typeof matchingItems[0].url === "string"
        ? matchingItems[0].url.trim()
        : "";
      const sourceHash = [
        matchingItems[0].checksum,
        matchingItems[0].contentHash,
        matchingItems[0].sha256,
        matchingItems[0].imageHash,
      ].find(value => typeof value === "string" && value.trim());
      return url
        ? [{
            speakerLabel: member.name,
            castId: member.castId,
            url,
            ...(typeof sourceHash === "string" ? { sourceHash: sourceHash.trim() } : {}),
          }]
        : [];
    });
  } catch (error) {
    console.warn("[MarketplaceSpeakerAttribution] Cast references unavailable:",
      error instanceof Error ? error.message : error
    );
    return [];
  }
}

function stagedShotCastInShot(
  shot: Record<string, any>,
  plan: StagedStoryArcPlan
): readonly string[] | undefined {
  if (Array.isArray(shot.castInShot)) return shot.castInShot;
  const plannedShot = plan.shots?.find(
    candidate => candidate.shotId === Number(shot.shotId)
  );
  return Array.isArray(plannedShot?.castInShot)
    ? plannedShot.castInShot
    : undefined;
}

function stagedDialogueSpeakerLabels(dialogue: string): string[] {
  return Array.from(
    new Set(
      dialogue
        .split(/\r?\n/)
        .map(line => line.match(/^([^:\n]{1,100}):\s*.+$/)?.[1]?.trim())
        .filter((speaker): speaker is string => Boolean(speaker))
    )
  );
}

function buildStagedSpeakerBindingsSourceHash(input: {
  imageArtifactHash?: string | null;
  dialogue: string;
  speakerReferences?: readonly MarketplaceSpeakerVisualReference[];
  speakerLabels?: readonly string[];
}): string {
  const speakerLabels = [
    ...(input.speakerLabels ?? stagedDialogueSpeakerLabels(input.dialogue)),
  ].sort((a, b) => a.localeCompare(b));
  const speakerReferences = input.speakerReferences
    ? [...input.speakerReferences]
        .map(reference => ({
          speakerLabel: reference.speakerLabel.trim(),
          castId: reference.castId.trim(),
          url: reference.url.trim(),
          sourceHash: reference.sourceHash?.trim() ?? null,
        }))
        .sort((a, b) => a.speakerLabel.localeCompare(b.speakerLabel))
    : null;
  return buildProductionStableHash({
    kind: "marketplace-speaker-visual-bindings-v1",
    imageArtifactHash: input.imageArtifactHash ?? null,
    speakerLabels,
    speakerReferences,
  });
}

function readCurrentStagedDetectedPeople(input: {
  shotId: number;
  imageArtifactHash?: string | null;
  metadata: Record<string, any>;
}): {
  detectedPeople: Array<{
    id: string;
    appearance: string;
    confidence: number;
    boundingBox: { x: number; y: number; width: number; height: number };
  }>;
  detectionSkillRun?: MarketplaceVideoPromptSkillRun;
} | undefined {
  if (!input.imageArtifactHash) return undefined;
  const promptGeneration = record(
    record(input.metadata.stagedPipeline).promptGeneration
  );
  // Older video-prompt generations stored their start-frame detection under
  // video:<shot>. Reuse it just like the newer standalone detection record so
  // prompt generation does not repeat detection after a saved speaker match.
  for (const key of [
    `person_detection:${input.shotId}`,
    `video:${input.shotId}`,
  ]) {
    const detection = record(promptGeneration[key]);
    if (
      detection.sourceImageHash !== input.imageArtifactHash ||
      !Array.isArray(detection.detectedPeople)
    ) {
      continue;
    }
    const detectionSkillRun = Array.isArray(detection.skillRuns)
      ? detection.skillRuns
          .map((skillRun: unknown) => record(skillRun))
          .find(
            (skillRun: Record<string, any>) =>
              skillRun.skill === MARKETPLACE_VERTICAL_DRAMA_DETECTION_SKILL
          )
      : undefined;
    return {
      detectedPeople: detection.detectedPeople,
      ...(detectionSkillRun
        ? { detectionSkillRun: detectionSkillRun as MarketplaceVideoPromptSkillRun }
        : {}),
    };
  }
  return undefined;
}

function readCurrentStagedSpeakerVisualBindings(input: {
  shot: Record<string, any>;
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  shotId: number;
}): Record<string, string> | undefined {
  const shot = input.shot;
  if (
    !shot.imageArtifactHash ||
    shot.speakerVisualBindingsImageHash !== shot.imageArtifactHash
  ) {
    return undefined;
  }
  const bindings = record(shot.speakerVisualBindings) as Record<string, string>;
  const safeDialogue = removeStagedMinorDialogueLines(
    String(shot.dialogue ?? ""),
    input.plan.cast
  );
  const speakers = getStagedDialogueSpeakerLabels(
    safeDialogue,
    input.plan.cast,
    stagedShotCastInShot(shot, input.plan)
  );
  if (
    Object.keys(bindings).length !== speakers.length ||
    speakers.some(speaker => typeof bindings[speaker] !== "string") ||
    new Set(Object.values(bindings)).size !== speakers.length
  ) {
    return undefined;
  }
  const isAuto = shot.speakerVisualBindingsMatchType === "auto";
  const references = isAuto
    ? buildStagedShotSpeakerReferences({
        metadata: input.metadata,
        plan: input.plan,
        shotId: input.shotId,
      })
    : undefined;
  const expectedHash = buildStagedSpeakerBindingsSourceHash({
    imageArtifactHash: shot.imageArtifactHash,
    dialogue: safeDialogue,
    speakerReferences: references,
    speakerLabels: speakers,
  });
  const savedHash =
    typeof shot.speakerVisualBindingsSourceHash === "string"
      ? shot.speakerVisualBindingsSourceHash
      : "";
  if (savedHash && savedHash !== expectedHash) return undefined;
  return bindings;
}

/** Return video-prompt refresh targets whose speaker map needs user review.
 * This status is advisory; it must not block prompt generation. */
export function findStagedVideoPromptShotsMissingSpeakerBindings(input: {
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  targets: StagedAutoReviewGenerationTarget[];
}): number[] {
  const shots = input.metadata.stagedSequentialStoryboard?.shots;
  if (!Array.isArray(shots)) return [];
  const missing: number[] = [];
  for (const target of input.targets) {
    if (target.stage !== "video" || target.refreshPrompt !== true) continue;
    if (selectHybridInsert(input.metadata, target.shotId)) continue;
    const shot = shots.find((item: Record<string, any>) => item.shotId === target.shotId);
    if (!shot) continue;
    const safeDialogue = removeStagedMinorDialogueLines(
      String(shot.dialogue ?? ""),
      input.plan.cast
    );
    if (!safeDialogue.trim()) continue;
    const castInShot = stagedShotCastInShot(shot, input.plan);
    const speakers = getStagedDialogueSpeakerLabels(
      safeDialogue,
      input.plan.cast,
      castInShot
    );
    // If dialogue exists but cannot be attributed (for example, two adults
    // are in the cast and the transcript has no speaker labels), it is not
    // safe to author a video prompt with an implicit speaker.
    const adultsInShot = (input.plan.cast ?? []).filter(
      member =>
        !isStagedCastMemberMinor(member) &&
        (!castInShot || castInShot.includes(member.castId))
    );
    if (speakers.length === 0 && adultsInShot.length > 1) {
      missing.push(target.shotId);
      continue;
    }
    if (
      speakers.length > 0 &&
      !readCurrentStagedSpeakerVisualBindings({
        shot,
        metadata: input.metadata,
        plan: input.plan,
        shotId: target.shotId,
      })
    ) {
      missing.push(target.shotId);
    }
  }
  return [...new Set(missing)].sort((a, b) => a - b);
}

function isAutoContinuationSpeakerMappingDeferred(input: {
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  shot: Record<string, any>;
}): boolean {
  const continuation = record(
    record(input.metadata.stagedPipeline).autoContinuation
  );
  const planRevision = Number(continuation.planRevision);
  const imageArtifactHash = String(input.shot.imageArtifactHash ?? "").trim();
  const shotId = Number(input.shot.shotId);
  const safeDialogue = removeStagedMinorDialogueLines(
    String(input.shot.dialogue ?? ""),
    input.plan.cast
  );
  const warning = record(
    record(
      record(continuation.workerJobIds).speakerMatchWarningsByShot
    )[String(shotId)]
  );
  if (
    continuation.status !== "running" ||
    continuation.stage !== "video_prompts" ||
    !Number.isSafeInteger(planRevision) ||
    !imageArtifactHash ||
    !safeDialogue.trim()
  ) return false;
  if (
    readCurrentStagedSpeakerVisualBindings({
      shot: input.shot,
      metadata: input.metadata,
      plan: input.plan,
      shotId,
    })
  ) return false;
  if (
    warning.code !== "speaker_match_pending_review" ||
    !["ambiguous_match", "attribution_unavailable"].includes(
      String(warning.reason ?? "")
    )
  ) return true;
  const expectedSourceHash = buildProductionStableHash({
    kind: "marketplace-auto-review-speaker-match-warning-v1",
    planRevision,
    imageArtifactHash,
    dialogue: safeDialogue,
  });
  return Boolean(
    warning.imageArtifactHash === imageArtifactHash &&
    Number(warning.planRevision) === planRevision &&
    warning.sourceHash === expectedSourceHash
  );
}

export function isAutoContinuationSpeakerMappingDeferredForTest(
  input: Parameters<typeof isAutoContinuationSpeakerMappingDeferred>[0]
): boolean {
  return isAutoContinuationSpeakerMappingDeferred(input);
}

function stagedSpeakerBindingsChanged(input: {
  shot: Record<string, any>;
  imageArtifactHash: string;
  nextBindings?: Record<string, string>;
  nextSourceHash?: string | null;
}) {
  const currentBindings = record(input.shot.speakerVisualBindings);
  if (!input.nextBindings) {
    return Object.keys(currentBindings).length > 0;
  }
  const stableBindingsJson = (bindings: Record<string, string>) =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(bindings).sort(([left], [right]) =>
          left.localeCompare(right)
        )
      )
    );
  return (
    input.shot.speakerVisualBindingsImageHash !== input.imageArtifactHash ||
    stableBindingsJson(currentBindings) !==
      stableBindingsJson(input.nextBindings) ||
    (input.shot.speakerVisualBindingsMatchType === "auto" &&
      typeof input.nextSourceHash === "string" &&
      input.shot.speakerVisualBindingsSourceHash !== input.nextSourceHash)
  );
}

export function stagedSpeakerBindingsChangedForTest(input: {
  shot: Record<string, any>;
  imageArtifactHash: string;
  nextBindings?: Record<string, string>;
  nextSourceHash?: string | null;
}) {
  return stagedSpeakerBindingsChanged(input);
}

function shouldPreserveStagedSpeakerVisualBindings(input: {
  existingBindings?: Record<string, string>;
  detectedPeople?: Array<{ id: string }>;
}) {
  if (
    !input.existingBindings ||
    Object.keys(input.existingBindings).length === 0
  ) {
    return false;
  }
  if (!Array.isArray(input.detectedPeople)) {
    return true;
  }
  const detectedIds = new Set(input.detectedPeople.map(person => person.id));
  return Object.values(input.existingBindings).every(id => detectedIds.has(id));
}

export function shouldPreserveStagedSpeakerVisualBindingsForTest(input: {
  existingBindings?: Record<string, string>;
  detectedPeople?: Array<{ id: string }>;
}) {
  return shouldPreserveStagedSpeakerVisualBindings(input);
}

function reportStagedVideoPromptSpeakerBindingGaps(input: {
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  targets: StagedAutoReviewGenerationTarget[];
}) {
  const missing = findStagedVideoPromptShotsMissingSpeakerBindings(input);
  if (missing.length > 0) {
    console.info(
      "[MarketplaceAutoReview] continuing without complete speaker visual mappings",
      { shotIds: missing }
    );
  }
}

function hasUnresolvedStagedVideoPromptSpeakerBindings(input: {
  metadata: Record<string, any>;
  plan: StagedStoryArcPlan;
  shot: Record<string, any>;
}): boolean {
  return findStagedVideoPromptShotsMissingSpeakerBindings({
    metadata: input.metadata,
    plan: input.plan,
    targets: [
      {
        shotId: Number(input.shot.shotId),
        stage: "video",
        refreshPrompt: true,
      },
    ],
  }).length > 0;
}

function requireStagedReferenceManifestHash(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("STAGED_REFERENCE_MANIFEST_HASH_REQUIRED");
  }
  return value.trim();
}

// Fix B (marketplace auto-review staged pipeline: shot images ignoring
// dialogue sentiment) — `demonstration_type` DISPATCH heuristic. This is a
// coarse, conservative classification decision (which enum value to declare
// before the LLM authors the actual prompt wording), NOT a creative
// judgment call — the creative "problem_solution" framing wording still
// lives entirely in the skill (skill.md + references/demonstration-
// evidence.md), never here. `StagedStoryArcShot` carries no structured
// narrative-beat/role field to branch on (see SHOT_BEATS in
// marketplaceAutoReviewStoryArcPlanner.ts — shot titles are plain strings,
// not an enum), so the shot's own dialogue text is the only signal
// available. Keyword list is intentionally small and literal (no fuzzy
// matching) to keep false positives rare; defaults to "usage_demo" (the
// prior hardcoded behavior) whenever no problem/defect/frustration signal
// is detected.
const STAGED_PROBLEM_SENTIMENT_PATTERN =
  /พัง|แตก|อันตราย|คมกริบ|เสียหาย|บกพร่อง|หงุดหงิด|เบื่อ|ใช้ไม่ได้|ชำรุด|broken|damage[ds]?|hazard(?:ous)?|dangerous|defect(?:ive)?|frustrat(?:e|ed|ing)?|annoy(?:ed|ing)?/i;

function classifyStagedDemonstrationType(
  dialogue: string
): "problem_solution" | "usage_demo" {
  return STAGED_PROBLEM_SENTIMENT_PATTERN.test(dialogue || "")
    ? "problem_solution"
    : "usage_demo";
}

export function classifyStagedDemonstrationTypeForTest(
  dialogue: string
): "problem_solution" | "usage_demo" {
  return classifyStagedDemonstrationType(dialogue);
}

// Fix B2 — mirrors marketplaceAutoReviewService.ts's private
// `buildGuardianPresenceDirective` / `buildDemonstrationEvidenceDirective`
// (identical marker text and wording) for the staged single-shot regenerate
// path, which never wired the legacy `metadata.evidenceGuard` toggle system
// (the staged metadata schema — `StagedSequentialStoryboardMetadataV1Schema`
// — has no `evidenceGuard` field at all, and those two legacy builders take
// an `AutoReviewPlan`-shaped guard context this pipeline doesn't produce).
// Rather than bolt that whole system onto the staged pipeline (out of scope
// for this fix), this derives the same three underlying facts
// (productChildRelated, assemblyDocumented, guardianReferenceIndex) from
// data already available in `buildStagedSingleShotRefreshInput` below.
const STAGED_GUARDIAN_PRESENCE_LOCK_MARKER = "GUARDIAN PRESENCE LOCK:";
const STAGED_DEMONSTRATION_EVIDENCE_LOCK_MARKER =
  "DEMONSTRATION EVIDENCE LOCK:";

function buildStagedGuardianPresenceDirective(input: {
  productChildRelated: boolean;
  guardianReferenceIndex: number | null;
}): string {
  if (!input.productChildRelated) return "";
  const parts = [
    STAGED_GUARDIAN_PRESENCE_LOCK_MARKER,
    "Any frame that shows the child using the product MUST also show a supervising adult guardian in the same frame; never show an unaccompanied minor using the product.",
  ];
  if (typeof input.guardianReferenceIndex === "number") {
    parts.push(
      `The supervising adult guardian identity is @Image${input.guardianReferenceIndex}; keep that same adult identity consistent whenever the guardian appears.`
    );
  }
  return parts.join(" ");
}

function buildStagedDemonstrationEvidenceDirective(input: {
  assemblyDocumented: boolean;
}): string {
  if (!input.assemblyDocumented) {
    return [
      STAGED_DEMONSTRATION_EVIDENCE_LOCK_MARKER,
      'Assembly is not confirmed for this product: do not depict assembly, disassembly, exploded/spread parts, fasteners, internal mechanisms, or "what\'s in the box" parts-spread content.',
      "Show only the finished, fully assembled product exactly as shown in the reference images; visible-operation demonstrations of the finished product remain allowed.",
    ].join(" ");
  }
  return [
    STAGED_DEMONSTRATION_EVIDENCE_LOCK_MARKER,
    "Assembly is confirmed by the product's own evidence: depict only the documented assembly/parts content; never invent assembly steps, fasteners, or parts beyond what the evidence supports.",
  ].join(" ");
}

function buildStagedProductScaleInstruction(input: {
  productName: string;
  description?: string | null;
  specs?: Record<string, unknown>;
  language: "th" | "en";
}): string {
  const productFacts = [
    input.productName,
    input.description,
    ...Object.values(input.specs ?? {}).map(value =>
      typeof value === "string" || typeof value === "number" ? String(value) : ""
    ),
  ].join(" ");
  const volumeMatch = productFacts.match(
    /(\d+(?:[.,]\d+)?)\s*(?:ml|millilit(?:er|re)s?|มล\.?|มิลลิลิตร)/i
  );
  const volume = volumeMatch
    ? Number(volumeMatch[1].replace(",", "."))
    : null;
  const listedVolume = volumeMatch
    ? `${volumeMatch[1].replace(",", ".")} ml`
    : null;

  if (input.language === "th") {
    const sizeClass = volume !== null && volume <= 100
      ? "ขวดขนาดเล็กที่ถือได้ด้วยมือเดียวและเล็กกว่าช่วงลำตัวอย่างชัดเจน"
      : volume !== null && volume <= 500
        ? "ขวดดูแลส่วนบุคคลแบบถือใช้งานจริง มีขนาดต่ำกว่าช่วงปลายแขนและเล็กกว่าลำตัวอย่างชัดเจน"
        : "สินค้าขนาดใช้งานจริงตามประเภทและภาพอ้างอิง ไม่ขยายให้ใหญ่กว่าคนหรือเฟอร์นิเจอร์";
    return [
      `ล็อกสเกลสินค้า: ภาพอ้างอิงสินค้าเป็นหลัก ห้ามขยายขนาดจริงเพื่อทำให้เด่น${listedVolume ? ` ข้อมูลบรรจุภัณฑ์ระบุ ${listedVolume} จึงต้องแสดงเป็น ${sizeClass}` : ` ให้คง ${sizeClass}`}.`,
      "เมื่อมีมือ คน หรือเคาน์เตอร์อยู่ในฉาก ให้คงสิ่งเหล่านั้นเป็นจุดเทียบขนาดที่มองเห็นได้ สินค้าต้องมีสัดส่วนสมจริงเมื่อเทียบกับมือและช่วงลำตัว เน้นสินค้าด้วยระยะกล้อง แสง หรือโฟกัสเท่านั้น ห้ามใช้ forced perspective หรือทำสินค้าให้ใหญ่เกือบเท่าคน",
    ].join(" ");
  }

  const sizeClass = volume !== null && volume <= 100
    ? "a small bottle that fits in one adult hand and is clearly smaller than the person's torso"
    : volume !== null && volume <= 500
      ? "an ordinary handheld personal-care bottle, shorter than an adult forearm and clearly smaller than the person's torso"
      : "the realistic everyday size for its product type, consistent with the reference image";
  return [
    `PRODUCT SCALE LOCK: Use the reference image as the product-size authority and never enlarge the real item for emphasis.${listedVolume ? ` The package is listed as ${listedVolume}, so show ${sizeClass}.` : ` Keep ${sizeClass}.`}`,
    "When a hand, person, or counter is present, keep a visible scale cue. Preserve believable proportions against the hand and torso; emphasize the product through camera distance, lighting, or focus only. No forced perspective or person-sized packaging.",
  ].join(" ");
}

export function buildStagedSingleShotRefreshInput(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  shotId: number;
  publicUrl?: string | null;
  tenantId?: string;
  /** New capability — free-text per-shot instruction for AI-assisted prompt
   *  adjustment (see `userInstruction` on `SequentialSingleShotRefreshInput`). */
  instruction?: string | null;
  model?: string | null;
  requestIdempotencyKey?: string | null;
  /** Which prompt half is being (re)generated. Defaults to `"image"` for
   *  every pre-existing caller/test that never passed this. Only `"video"`
   *  changes behavior: the shot's own already-approved `imageArtifactUrl`
   *  (the actual rendered start frame, not just a pre-generation reference
   *  photo) is appended to the reference manifest / vision inputs so the
   *  video-prompt half of the skill call can literally SEE what it must stay
   *  visually consistent with. */
  stage?: "image" | "video";
}) {
  const staged = input.metadata.stagedSequentialStoryboard;
  const shot = staged.shots.find(item => item.shotId === input.shotId);
  const plan = (input.metadata as any).stagedPipeline?.plan as
    StagedStoryArcPlan | undefined;
  const sourceShot = plan?.shots.find(item => item.shotId === input.shotId);
  const planShot = plan && sourceShot && input.stage === "image"
    ? openingStill(plan, sourceShot)
    : sourceShot;
  if (!shot || !plan || !planShot) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_shot_contract",
    });
  }
  const referenceAnchors = record(
    (input.metadata as any).referenceAnchors
  );
  const visualStyle = isMarketplaceAutoReviewVisualStyle(
    referenceAnchors.visualStyle
  )
    ? referenceAnchors.visualStyle
    : undefined;
  const visualStyleInstruction = visualStyle
    ? marketplaceAutoReviewVisualStyleShotDirective(
        visualStyle,
        plan.languagePlan?.promptLanguage === "th" ? "th" : "en"
      )
    : null;
  const insert = selectHybridInsert(input.metadata, input.shotId);
  const creativeInstruction = buildStagedCreativePromptInstruction(
    insert ? { ...plan, contentMode: "documentary_visual_explainer" } : plan,
    planShot,
    Boolean(insert)
  );
  const userInstructionParts = [
    input.instruction?.trim(),
    creativeInstruction,
    insert ? null : visualStyleInstruction,
  ].filter(Boolean);
  const customManifest = requireStagedReferenceManifest(
    input.metadata as Record<string, any>
  );

  // Per-shot cast + look overrides, resolved by the SAME helper the dispatch
  // path uses so the `@ImageN` tags the skill authors always address the
  // images that shot actually receives
  // (`planning/marketplace-four-character-cast/plan.md` §5).
  const shotCastSelection = resolveShotCastSelectionFromMetadata({
    metadata: input.metadata as Record<string, any>,
    plan,
    shotId: input.shotId,
  });
  const castInShot = plan.contentMode === "product_showcase"
    ? resolveProductShowcaseCastIdsForShot(plan, planShot)
    : shotCastSelection.castInShot;
  const wardrobeCastIds = new Set(
    (plan.cast ?? [])
      .filter(member => member.storyWardrobeContinuity === true)
      .map(member => member.castId)
  );
  const selectedWardrobeCastIds = shotCastSelection.castInShot.filter(castId =>
    wardrobeCastIds.has(castId)
  );
  const priorWardrobeFrameShotId =
    input.stage === "image"
      ? resolveStagedPreviousShotWardrobeReferenceShotId({
          metadata: input.metadata as any,
          plan,
          shotId: input.shotId,
        })
      : null;
  const priorWardrobeFrame = priorWardrobeFrameShotId === null
    ? undefined
    : plan.shots.find(shot => shot.shotId === priorWardrobeFrameShotId);
  const priorWardrobeFrameUrl = priorWardrobeFrame
    ? safeArtifactUrl(
        staged.shots.find(item => item.shotId === priorWardrobeFrame.shotId)
          ?.imageArtifactUrl
      )
    : null;
  const activeManifestItems = customManifest.filter((item: any) => item.active);
  const productless =
    input.metadata.productContextMode === "none" ||
    isMarketplaceAutoReviewNoProductId(input.metadata.productId);
  const productVisible = !productless && isStagedProductVisibleInShot(
    planShot,
    plan.product.productName,
    plan.contentMode,
  );
  if (input.stage === "image" && productVisible) {
    userInstructionParts.push(
      buildStagedProductScaleInstruction({
        productName: plan.product.productName,
        description: plan.product.description,
        specs: plan.product.specs,
        language: plan.languagePlan?.promptLanguage === "th" ? "th" : "en",
      })
    );
  }
  if (input.stage === "video" && typeof (shot as any).productPreviewVideoId === "string") {
    userInstructionParts.push(
      plan.languagePlan?.promptLanguage === "th"
        ? "ลำดับ input สำหรับสร้างวิดีโอ: วิดีโอ Preview สินค้าที่ผู้ใช้เลือกคือ Reference Video 1 และเป็น input หลักสำหรับรูปลักษณ์กับการเคลื่อนไหวของสินค้า ส่วน Image 1 คือภาพช็อตที่อนุมัติ ใช้เป็น input ภาพลำดับที่สองเพื่อประกอบองค์ประกอบและบริบทเท่านั้น เมื่อภาพเคลื่อนไหวขัดกันให้ยึดวิดีโอ Preview เป็นหลัก ห้ามใช้วิดีโอนี้สร้างภาพ start frame และห้ามเรียกว่า B-roll"
        : "VIDEO INPUT ORDER: The user-selected product preview is Reference Video 1 and the primary input for product appearance and motion. Image 1 is the approved shot image and the second input, used only as a supporting visual for composition and context. Follow the preview video when motion differs. Do not use it to generate the start-frame image or treat it as B-roll."
    );
  }
  const shotOrderedManifestItems = buildShotOrderedReferenceItems({
    productItems: productVisible
      ? (() => {
          const available = customManifest.filter((item: any) =>
            item.role === "product" || item.role === "product_angle"
          );
          const selectedUrls = plan.contentMode !== "product_showcase" && Array.isArray((shot as any).productReferenceUrls)
            ? (shot as any).productReferenceUrls.map((url: unknown) => String(url ?? "").trim())
            : null;
          return selectedUrls
            ? selectedUrls.flatMap((url: string) => available.filter((item: any) => item.url === url))
            : available;
        })()
      : [],
    characterItems: activeManifestItems.filter((item: any) => item.role === "character"),
    environmentItems: activeManifestItems.filter(
      (item: any) => item.role === "environment"
    ),
    castInShot,
    castLooks: plan.contentMode === "product_showcase"
      ? Object.fromEntries(
          Object.entries(shotCastSelection.castLooks ?? {}).filter(([castId]) =>
            castInShot.includes(castId)
          )
        )
      : shotCastSelection.castLooks,
  }).ordered;

  const baseReferenceManifest: SequentialReferenceManifestEntry[] =
    shotOrderedManifestItems.map((item: any, idx: number) => ({
      index: idx + 1,
      role: item.role,
      url: String(item.url).trim(),
      angleLabel:
        typeof item.label === "string" && item.label.trim()
          ? item.label
          : undefined,
      evidenceOnly: false,
      // Cast identity — the skill receives the exact person mapping as facts.
      characterName:
        typeof item.characterName === "string" && item.characterName.trim()
          ? item.characterName
          : undefined,
      characterRole:
        typeof item.characterRole === "string" && item.characterRole.trim()
          ? item.characterRole
          : undefined,
      variantLabel:
        typeof item.variantLabel === "string" && item.variantLabel.trim()
          ? item.variantLabel
          : undefined,
      depictsMinor:
        typeof item.depictsMinor === "boolean" ? item.depictsMinor : undefined,
    }));
  // Video-prompt generation must SEE the shot's own already-approved image
  // (the actual rendered start frame), not just the pre-generation reference
  // manifest — see doc comment on `stage` above. Appended as its own manifest
  // entry (never merged into `baseReferenceManifest`) so its role is
  // unambiguous to the skill and its index never displaces the product/
  // character reference indices the skill already relies on.
  const approvedShotImageUrl =
    input.stage === "video" ? safeArtifactUrl(shot.imageArtifactUrl) : null;
  if (input.stage === "video" && !approvedShotImageUrl) {
    throw new Error(`STAGED_APPROVED_SHOT_IMAGE_REQUIRED:${input.shotId}`);
  }
  const primaryVideoProductReference =
    input.stage === "video" && productVisible
      ? selectPrimaryMarketplaceProductVideoReference(baseReferenceManifest)
      : undefined;
  if (input.stage === "video" && productVisible && !primaryVideoProductReference) {
    throw new Error("STAGED_ACTIVE_PRODUCT_REFERENCE_REQUIRED");
  }
  const referenceManifest: SequentialReferenceManifestEntry[] =
    input.stage === "video"
      ? [
          {
            index: 1,
            role: "approved_shot_image",
            url: approvedShotImageUrl!,
            evidenceOnly: false,
          },
          ...(primaryVideoProductReference
            ? [{ ...primaryVideoProductReference, index: 2 }]
            : []),
          ...baseReferenceManifest
            .filter(entry => entry.role !== "product" && entry.role !== "product_angle")
            .map((entry, index) => ({
              ...entry,
              index: index + 2 + (primaryVideoProductReference ? 1 : 0),
            })),
        ]
      : priorWardrobeFrameUrl
        ? [
            ...baseReferenceManifest,
            {
              index: baseReferenceManifest.length + 1,
              role: "previous_shot_wardrobe_reference",
              url: priorWardrobeFrameUrl,
              evidenceOnly: false,
            },
          ]
        : baseReferenceManifest;
  if (!insert && selectedWardrobeCastIds.length > 0) {
    const thai = plan.languagePlan?.promptLanguage === "th";
    const wardrobeCastNames = (plan.cast ?? [])
      .filter(member => selectedWardrobeCastIds.includes(member.castId))
      .map(member => member.name);
    const wardrobeStyleInstructions = (plan.cast ?? [])
      .filter(member => selectedWardrobeCastIds.includes(member.castId))
      .map(member => `${member.name}: ${marketplaceStoryWardrobeStylePrompt(member.storyWardrobeStyle)}`)
      .join(" ");
    const priorReference = priorWardrobeFrameUrl
      ? thai
        ? ` ภาพอ้างอิงท้ายรายการ (@Image${referenceManifest.length}) คือภาพช็อตก่อนหน้าที่ตัวละครปรากฏ และเป็นแหล่งอ้างอิงชุดหลัก ให้ใช้ภาพนี้คงชุดเดิมและเครื่องประดับหลัก ห้ามยึดชุดจากภาพตัวละครแนบหรือเปลี่ยนชุด`
        : ` The final reference (@Image${referenceManifest.length}) is the previous shot where this character appeared and is the authoritative wardrobe reference. Match its outfit and key accessories exactly; do not copy clothing from the attached character portrait or restyle the character.`
      : thai
        ? " ภาพตัวละครที่แนบมาใช้เป็นแหล่งอ้างอิงเฉพาะใบหน้า อายุ ทรงผม และรูปร่างเท่านั้น ห้ามคัดลอกชุด สีเสื้อผ้า หรือเครื่องประดับจากภาพนั้น ให้ใช้ชุดตามตัวเลือกที่ผู้ใช้เลือกและเนื้อเรื่อง/การกระทำของช็อตนี้แทน แล้วคงชุดนี้ในช็อตถัดไป"
        : " The attached character portrait is an identity reference for face, age, hair, and body proportions only. Do not copy its outfit, clothing colors, or accessories. Replace them with the user-selected wardrobe style and this shot's story/action, then keep that outfit in later shots.";
    userInstructionParts.push(
      thai
        ? `ความต่อเนื่องของชุด (ผู้ใช้เลือก): สำหรับ ${wardrobeCastNames.join(", ")} ให้ทำตามรูปแบบชุดนี้ใน Prompt ภาพ: ${wardrobeStyleInstructions} ภาพตัวละครแนบมาใช้ล็อกตัวตนเท่านั้น ไม่ใช่แหล่งอ้างอิงชุด คงชุดตามภาพช็อตก่อนหน้าเมื่อแนบมาด้วย${priorReference}`
        : `WARDROBE CONTINUITY (selected): For ${wardrobeCastNames.join(", ")}, follow this selected outfit style in the image prompt: ${wardrobeStyleInstructions} The attached character portrait locks identity only and is not a wardrobe reference. Keep the same outfit from the previous-shot image when attached.${priorReference}`
    );
  }
  const userInstruction = userInstructionParts.join("\n\n") || null;
  const skillVisionUrls = referenceManifest.map(entry =>
    stagedAbsoluteReferenceUrl(entry.url, input.publicUrl)
  );
  const productTruth = record((input.metadata as any).productTruth);
  const languagePlan = requireStagedLanguagePlanFromMetadata(
    input.metadata as Record<string, any>
  );
  const previousShot = plan.shots.find(
    item => item.shotId === input.shotId - 1
  );
  const nextShot = plan.shots.find(item => item.shotId === input.shotId + 1);
  // Fix B2 — same three facts the legacy evidence-guard resolver derives,
  // computed here since the staged pipeline has no `evidenceGuard` toggle
  // (see comment on the two builder functions above). `productChildRelated`
  // intentionally mirrors `childSubjectPolicy.productChildRelated` below
  // (currently always `false` — the staged pipeline does not yet derive
  // child-relatedness; fixing that is out of scope here), so
  // `guardianPresenceDirective` stays "" under today's staged behavior,
  // same as before this fix.
  //
  // The guardian is the first ADULT character, not merely the first character
  // (`planning/marketplace-four-character-cast/plan.md`, limit 3). With a
  // 4-person roster the old heuristic could nominate the child itself as its
  // own guardian. `depictsMinor === true` is the only value that excludes a
  // candidate: `undefined` stays unknown and remains eligible, which preserves
  // today's behavior byte-for-byte for every run that never stated the fact
  // (`project_marketplace_minor_safety_qa_grounding`).
  const characterManifestEntries = referenceManifest.filter(
    entry => entry.role === "character"
  );
  const minorCastIdsInShot = new Set(
    (plan.cast ?? [])
      .filter(member =>
        shotCastSelection.castInShot.includes(member.castId) &&
        isStagedCastMemberMinor(member)
      )
      .map(member => member.castId)
  );
  const depictsMinor = minorCastIdsInShot.size > 0;
  const guardianReferenceIndex = depictsMinor
    ? characterManifestEntries.find(
        entry => (entry as any).depictsMinor === false
      )?.index ?? null
    : null;
  const assemblyDocumented = deriveAssemblyDocumentationFromProductTruth({
    productName: plan.product.productName,
    description: plan.product.description,
    specs: {},
  }).documented;
  const guardianPresenceDirective = depictsMinor
    ? [
        "MINOR SUPPORT SAFETY LOCK: A selected person under 18 is present only as a silent supporting character; keep their mouth closed, give them no dialogue or lip movement, and do not show them touching or using the product.",
        guardianReferenceIndex
          ? `Show the supervising adult identity from @Image${guardianReferenceIndex} in the same frame.`
          : "Show an adult supervisor in the same frame.",
      ].join(" ")
    : buildStagedGuardianPresenceDirective({
        productChildRelated: false,
        guardianReferenceIndex,
      });
  const demonstrationEvidenceDirective =
    buildStagedDemonstrationEvidenceDirective({ assemblyDocumented });
  return {
    tenantId: requireStagedTenantId(input.tenantId, input.run.tenantId),
    userId: input.run.userId,
    runId: input.run.id,
    model: input.model ?? null,
    ...(input.requestIdempotencyKey
      ? { requestIdempotencyKey: input.requestIdempotencyKey }
      : {}),
    publicUrl: input.publicUrl,
    originSurface: "marketplace_capture" as const,
    targetShotId: input.shotId,
    ...(input.stage === "image" ? { promptTarget: "image" as const } : {}),
    imageBudget: resolveImageModelMaxPromptLength(
      input.model ?? stagedTextOrEmpty((input.metadata as Record<string, any>).imageModel),
    ),
    referenceManifest,
    skillVisionUrls,
    globalContinuity: {},
    shotContract: {
      purpose: planShot.title,
      story_summary: planShot.storySummary,
      product_in_shot: !insert && productVisible,
      dialogue: normalizeStagedDialogueTranscript(planShot.dialogue),
      duration_seconds: planShot.durationSeconds,
      demonstration_type: classifyStagedDemonstrationType(planShot.dialogue),
      depicts_minor: depictsMinor,
      guardian_required: depictsMinor,
      visual_summary: [
        planShot.visualSummary,
        insert ? creativeInstruction : null,
        !insert && productVisible
          ? `PRODUCT REFERENCE ONLY: @Image1 is the fixed primary source of product appearance and identity; do not ask the user to select a color, variant, or product set. Reproduce the exact product or assortment clearly visible in @Image1; never substitute a similar product or invent an unseen color, variant, or part. Preserve the dominant body color separately from secondary trim colors, material, and finish. A metallic or chrome component is only a localized accent when it appears that way in @Image1; do not recolor a dark or colored product body as silver because another part is metallic. Preserve visible silhouette, proportions, item count, arrangement, and the number, placement, shape, and color of distinct parts. Preserve every existing physical label, logo, package graphic, and printed mark in its visible design and original placement; never remove, blank, cover, blur, replace, relocate, or redesign them. The no-added-text rule applies only to new captions or overlays, never to marks printed on the product. If @Image1 clearly shows multiple product variants together, they are the intended assortment; focus on one only when the approved action requires it, and choose only a pictured variant. Additional references may clarify the same pictured product only. Use the reference image, not the story or product category, as the authority for visual details. Frame the product clearly enough to recognize its identity.`
          : null,
        planShot.cameraDirection
          ? `Camera/framing: ${planShot.cameraDirection}`
          : null,
        planShot.movementDirection
          ? `Visible action: ${planShot.movementDirection}`
          : null,
        planShot.transition ? `Transition: ${planShot.transition}` : null,
      ]
        .filter((part): part is string => Boolean(part))
        .join("; "),
    },
    previousShotVisualSummary: previousShot?.visualSummary ?? null,
    nextShotVisualSummary: nextShot?.visualSummary ?? null,
    childSubjectPolicy: {
      productChildRelated: false,
      childDepictionPlanned: depictsMinor,
      guardianReferenceIndex,
    },
    blockedClaims: [],
    forbiddenClaims: [],
    productCategory: resolveStagedProductCategoryFromTruth(productTruth),
    guardianPresenceDirective: guardianPresenceDirective || undefined,
    demonstrationEvidenceDirective: demonstrationEvidenceDirective || undefined,
    userInstruction,
    summaryLanguage:
      languagePlan.summaryLanguage as SequentialStoryboardLanguage,
    dialogueLanguage:
      languagePlan.dialogueLanguage as SequentialStoryboardLanguage,
    promptLanguage: languagePlan.promptLanguage as SequentialStoryboardLanguage,
  };
}

function buildStagedCreativePromptInstruction(
  plan: StagedStoryArcPlan,
  shot?: StagedStoryArcShot,
  insert = false
): string | null {
  if (
    plan.contentMode !== "visual_entertainment" &&
    plan.contentMode !== "documentary_visual_explainer"
  ) return null;
  const metadata = record(plan.creativeMetadata);
  const thai = plan.languagePlan?.promptLanguage === "th";
  if (plan.contentMode === "documentary_visual_explainer") {
    const topic = stagedTextOrEmpty(metadata.knowledgeTopic);
    const topicDetail = topic ? ` หัวข้อความรู้ที่ยืนยันแล้ว: ${topic}.` : "";
    const mascotName = stagedTextOrEmpty(metadata.documentaryMascotName);
    const mascotDescription = stagedTextOrEmpty(metadata.documentaryMascotDescription);
    const mascotIdentityDetail = mascotName
      ? thai
        ? ` อัตลักษณ์ mascot ตัวเดิมทุกช็อตคือ ${mascotName}${mascotDescription ? ` (${mascotDescription})` : ""} ใช้กับ mascot ขนาดเล็กเท่านั้น`
        : ` Preserve the same mascot identity in every shot: ${mascotName}${mascotDescription ? ` (${mascotDescription})` : ""}. Apply it only to the small mascot.`
      : "";
    const research = record(metadata.documentaryResearch);
    const sourceIds = Array.isArray(shot?.sourceRefs)
      ? shot.sourceRefs.filter((sourceId): sourceId is string => typeof sourceId === "string")
      : [];
    const sourceDetails = Array.isArray(research.sources)
      ? research.sources
          .map((value: unknown) => record(value))
          .filter(source => sourceIds.includes(stagedTextOrEmpty(source.sourceId)))
          .map(source =>
            `[${stagedTextOrEmpty(source.sourceId)}] ${stagedTextOrEmpty(source.title)} (${stagedTextOrEmpty(source.publisher)}): ${stagedTextOrEmpty(source.url)}`
          )
      : [];
    const sourceInstruction = sourceDetails.length
      ? ` Sources supporting this specific shot: ${sourceDetails.join("; ")}. Use these as factual context; do not render URLs or source labels as image text.`
      : "";
    if (insert) {
      const index = plan.shots.findIndex(item => item.shotId === shot?.shotId);
      return [
        "content_mode: documentary_visual_explainer. Full-frame animated cutaway for this shot only.",
        "Explain only the process supported by the approved narration. Preserve uncertainty. No invented claims, statistics, labels, text, logos, lip sync or extra voices. Keep any mascot already present in the approved shot as a small, silent visual helper; do not add or remove speakers.",
        "Show an unmistakable illustration, never a real test. Use consistent fine outlines, the reference palette, soft light and a continuous motion path. Match cut from the previous object and return to the real scene at the end.",
        "Use the approved line once as off-camera narration. Keep the approved duration.",
        "Previous visual: " + (plan.shots[index - 1]?.visualSummary ?? "").slice(0, 140),
        "Return visual: " + (plan.shots[index + 1]?.visualSummary ?? "").slice(0, 140),
        topicDetail, sourceInstruction,
      ].filter(Boolean).join("\n");
    }
    return thai
      ? `content_mode: documentary_visual_explainer. โหมดสารคดีและภาพอธิบายความรู้: ใช้ข้อเท็จจริงและแนวทางที่อนุมัติใน storyboard เป็นหลัก ภาพแต่ละช็อตต้องอธิบายประเด็นของช็อตนั้นอย่างตรงเนื้อหา และกราฟิก/ภาพอธิบายต้องกินพื้นที่อย่างน้อย 75% Mascot ตัวเดิมทุกช็อตเป็นผู้ช่วยภาพขนาดเล็ก ไม่มีบทพูด และแยกจากตัวละครและผู้พูด ห้ามเปลี่ยนบทพูด สลับ cast หรือใช้ mascot แทนผู้พูด หากใช้ตัวละครจากซีรีย์เป็นอัตลักษณ์ mascot ให้แสดงเป็นตัว mascot ขนาดเล็กที่แยกจากตัวละครหลักและอยู่ริมภาพ ห้ามบังแผนภาพ รักษาความไม่แน่นอนและแยกสมมติฐานออกจากข้อเท็จจริง ห้ามเพิ่มข้อมูล ตัวเลข หรือคำกล่าวอ้างที่ไม่มีหลักฐาน${topicDetail}${mascotIdentityDetail}${sourceInstruction}`
      : `content_mode: documentary_visual_explainer. Documentary & Visual Explainer direction: Follow the approved storyboard facts and explanation. Each shot's image must directly clarify its specific knowledge point, with graphics/explanatory imagery occupying at least 75% of the frame. Preserve the same small mascot identity across every shot; it is silent and separate from the cast and speakers. Never change dialogue, recast anyone, or use the mascot in place of a speaker. If a series character identity is selected as mascot, depict a separate tiny mascot representation near the edge. Never cover the diagram. Preserve uncertainty and label speculation separately from verified facts. Do not add unsupported facts, statistics, or claims.${topicDetail}${mascotIdentityDetail}${sourceInstruction}`;
  }
  const details = [
    metadata.visualEntertainmentFormat
      ? `format: ${String(metadata.visualEntertainmentFormat)}`
      : "",
    metadata.narrativePattern
      ? `narrative pattern: ${String(metadata.narrativePattern)}`
      : "",
    metadata.narrativeDynamics
      ? `narrative dynamics: ${String(metadata.narrativeDynamics)}`
      : "",
    metadata.hookType ? `hook: ${String(metadata.hookType)}` : "",
    metadata.narrationMode
      ? `narration: ${String(metadata.narrationMode)}`
      : "",
    Array.isArray(metadata.visualEventTypes)
      ? `visual events: ${metadata.visualEventTypes.map(String).join(", ")}`
      : "",
    metadata.audioMode ? `audio mode: ${String(metadata.audioMode)}` : "",
    metadata.musicDirection ? `music direction: ${String(metadata.musicDirection)}` : "",
    metadata.soundDesignDirection
      ? `sound design: ${String(metadata.soundDesignDirection)}`
      : "",
  ].filter(Boolean).join("; ");
  return thai
    ? `content_mode: visual_entertainment. คำสั่งสำคัญสูงสุดสำหรับโหมด Visual Entertainment & Cinematic Shorts: นี่คือภาพยนตร์สั้นที่ขับเคลื่อนด้วยตัวละครและเหตุการณ์ ไม่ใช่วิดีโอรีวิวสินค้า คำสั่งนี้อยู่เหนือคำแนะนำของ product-review skill ให้ยึดเนื้อเรื่องและภาพที่อนุมัติแล้วเป็นหลัก สินค้าเป็นตัวเลือกและปรากฏเมื่อเข้ากับฉากเท่านั้น ห้ามบังคับสาธิตคุณสมบัติ ขายสินค้า หรือทำ CTA ซื้อ รูปแบบและพลวัตเรื่องเป็นแรงบันดาลใจ ไม่ใช่เช็กลิสต์หรือ cadence บังคับ จะเล่าด้วยบทพูด ผู้บรรยาย แบบผสม หรือภาพอย่างเดียวก็ได้ ห้ามกำหนดจำนวนเหตุการณ์หรือ Plot Twist และรักษาอัตลักษณ์ตัวละครกับสินค้าในภาพอ้างอิง ห้ามอ้างผลลัพธ์จากสินค้าที่ไม่มีข้อมูลรองรับ ใช้เฉพาะเพลงที่มีสิทธิ์นำมาใช้ ${details ? `ทิศทางจากแผน: ${details}` : ""}`
    : `content_mode: visual_entertainment. HIGHEST-PRIORITY VISUAL ENTERTAINMENT & CINEMATIC SHORTS DIRECTION: This is a character- and event-led short film, not a product review. This overrides product-review skill guidance. Follow the approved story and shot action. Product presence is optional and only belongs when it fits; do not force a feature demo, sales pitch, or purchase CTA. Formats and narrative dynamics are inspiration, not a checklist or forced cadence. Dialogue, narrator-led, hybrid, or visual-only storytelling are all valid. Do not prescribe an event or plot-twist count. Preserve character and exact referenced-product identity; never imply an unsupported product result. Use only rights-cleared music. ${details ? `Selected story direction: ${details}` : ""}`;
}

function buildStagedShotPromptContextDigest(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  shotId: number;
  stage: "image" | "video";
  publicUrl?: string | null;
  tenantId?: string;
  instruction?: string | null;
  model?: string | null;
}) {
  const refreshInput = buildStagedSingleShotRefreshInput(input);
  // Public URLs and absolute vision URLs can differ between request and
  // worker runtimes; the relative manifest and prompt context remain stable.
  const context = Object.fromEntries(
    Object.entries(refreshInput).filter(
      ([key]) => key !== "publicUrl" && key !== "skillVisionUrls"
    )
  );
  const targetShot = input.metadata.stagedSequentialStoryboard.shots.find(
    shot => shot.shotId === input.shotId
  );
  return buildProductionStableHash({
    ...context,
    targetShotRevision: targetShot?.revision ?? null,
  });
}

export function buildStagedShotPromptContextDigestForTest(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  shotId: number;
  stage?: "image" | "video";
  publicUrl?: string | null;
  tenantId?: string;
  instruction?: string | null;
  model?: string | null;
}) {
  return buildStagedShotPromptContextDigest({
    ...input,
    stage: input.stage ?? "image",
  });
}

/** Test-only wrapper (repo `...ForTest` convention). */
export function buildStagedSingleShotRefreshInputForTest(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  shotId: number;
  publicUrl?: string | null;
  tenantId?: string;
  instruction?: string | null;
  model?: string | null;
  stage?: "image" | "video";
}) {
  return buildStagedSingleShotRefreshInput(input);
}

async function resolveStagedCastVoiceProfiles(
  cast: readonly StagedCastMember[],
  owner: { tenantId: string; userId: number }
): Promise<StagedCastMember[]> {
  const database = await getDb();
  const verticalDramaMembers = cast.filter(
    member => member.source === "vd_character" && member.vdCharacterId && member.vdSeriesId
  );
  const characterIds = verticalDramaMembers
    .map(member => Number(member.vdCharacterId))
    .filter(id => Number.isSafeInteger(id) && id > 0);
  const seriesIds = verticalDramaMembers
    .map(member => Number(member.vdSeriesId))
    .filter(id => Number.isSafeInteger(id) && id > 0);
  const profileByCharacter = new Map<string, string>();

  if (database && characterIds.length && seriesIds.length) {
    const rows = await database
      .select({
        id: verticalDramaCharacters.id,
        seriesId: verticalDramaCharacters.seriesId,
        name: verticalDramaCharacters.name,
        role: verticalDramaCharacters.role,
        roleTier: verticalDramaCharacters.roleTier,
        data: verticalDramaCharacters.data,
      })
      .from(verticalDramaCharacters)
      .where(
        and(
          eq(verticalDramaCharacters.tenantId, owner.tenantId),
          eq(verticalDramaCharacters.userId, owner.userId),
          inArray(verticalDramaCharacters.id, [...new Set(characterIds)]),
          inArray(verticalDramaCharacters.seriesId, [...new Set(seriesIds)])
        )
      );
    for (const row of rows) {
      const key = `${row.seriesId}:${row.id}`;
      const profile = readCharacterVoiceProfile(row.data) ??
        buildCharacterVoiceProfile({
          name: row.name,
          role: row.role,
          roleTier: row.roleTier,
          data: row.data,
        });
      profileByCharacter.set(key, profile);
    }
  }

  return cast.map(member => {
    const characterId = Number(member.vdCharacterId);
    const seriesId = Number(member.vdSeriesId);
    const savedProfile =
      Number.isSafeInteger(characterId) && characterId > 0 &&
      Number.isSafeInteger(seriesId) && seriesId > 0
        ? profileByCharacter.get(`${seriesId}:${characterId}`)
        : undefined;
    return {
      ...member,
      voiceProfile: savedProfile ?? buildCharacterVoiceProfile({
        name: member.name,
        role: member.role,
        ageRange: member.ageRange,
        data: { description: member.descriptor },
      }),
    };
  });
}

async function generateCompleteStagedShotPrompt(input: {
  run: StagedCheckpointRun;
  metadata: ReturnType<typeof parseStagedMetadata>;
  shotId: number;
  stage: "image" | "video";
  publicUrl?: string | null;
  tenantId?: string;
  instruction?: string | null;
  model?: string | null;
  requestIdempotencyKey: string;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}): Promise<{
  prompt: string;
  model: string;
  provider: string;
  estimatedCredits: number;
  skillRuns: MarketplaceVideoPromptSkillRun[];
  source?: "skill" | "shot_contract_fallback";
  detectedPeople?: Array<{
    id: string;
    appearance: string;
    confidence: number;
    boundingBox: { x: number; y: number; width: number; height: number };
  }>;
  speakerVisualBindings?: Record<string, string>;
}> {
  const plan = record(record(input.metadata).stagedPipeline).plan as
    StagedStoryArcPlan | undefined;
  const planShot = plan?.shots.find(shot => shot.shotId === input.shotId);
  if (!plan || !planShot) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_shot_contract",
    });
  }

  const stagedShot = input.metadata.stagedSequentialStoryboard.shots.find(
    shot => shot.shotId === input.shotId
  );
  const metadataRecord = input.metadata as unknown as Record<string, any>;
  const speakerMappingDeferred = Boolean(
    input.stage === "video" &&
    stagedShot &&
    (isAutoContinuationSpeakerMappingDeferred({
      metadata: metadataRecord,
      plan,
      shot: stagedShot as unknown as Record<string, any>,
    }) || hasUnresolvedStagedVideoPromptSpeakerBindings({
      metadata: metadataRecord,
      plan,
      shot: stagedShot as unknown as Record<string, any>,
    }))
  );
  if (input.stage === "video" && !speakerMappingDeferred) {
    reportStagedVideoPromptSpeakerBindingGaps({
      metadata: metadataRecord,
      plan,
      targets: [
        { shotId: input.shotId, stage: "video", refreshPrompt: true },
      ],
    });
  }
  if (input.stage === "image") {
    await input.onProgress?.({
      progress: 20,
      stage: "product-review-sequential-storyboard",
      message: `กำลังสร้าง Prompt ภาพ · product-review-sequential-storyboard · Shot ${input.shotId}`,
    });
    const tenantId = requireStagedTenantId(input.tenantId, input.run.tenantId);
    if (!tenantId.trim()) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "MARKETPLACE_IMAGE_PROMPT_TENANT_REQUIRED",
      });
    }
    const refreshInput = buildStagedSingleShotRefreshInput({
      ...input,
      tenantId,
      stage: "image",
      requestIdempotencyKey: input.requestIdempotencyKey,
    });
    let prompt: string;
    let model: string;
    let provider: string;
    let estimatedCredits: number;
    let skillRuns: MarketplaceVideoPromptSkillRun[];
    let source: "skill" | "shot_contract_fallback" = "skill";
    let generation: Awaited<ReturnType<typeof generateStagedImagePromptWithRecovery>> | null = null;
    try {
      const skillVisionUrls = await stageMarketplaceInlineImageReferences(
        refreshInput.skillVisionUrls,
        {
          auditContext: {
            source: "marketplace_auto_review_staged",
            tenantId,
            userId: input.run.userId,
          },
        }
      ) ?? [];
      generation = await generateStagedImagePromptWithRecovery({
        requestIdempotencyKey: input.requestIdempotencyKey,
        maxChars: resolveImageModelMaxPromptLength(
          input.model ?? stagedTextOrEmpty((input.metadata as Record<string, any>).imageModel),
        ),
        generate: attempt =>
          refreshSequentialShotPromptWithSkillDirect({
            ...refreshInput,
            skillVisionUrls,
            requestIdempotencyKey: attempt.requestIdempotencyKey,
            ...(attempt.recoveryInstruction
              ? { recoveryInstruction: attempt.recoveryInstruction }
              : {}),
          }),
      });
      const refresh =
        generation.attemptResults[generation.attemptResults.length - 1]!;
      if (generation.validationIssues.length > 0) {
        throw new Error(
          `MARKETPLACE_IMAGE_PROMPT_SKILL_OUTPUT_INCOMPLETE:${generation.validationIssues.join(",")}`
        );
      }
      prompt = refresh.startFrameImagePrompt.trim();
      model = refresh.model;
      provider = refresh.provider;
      estimatedCredits = generation.attemptResults.reduce(
        (total, attempt) => total + attempt.estimatedCredits,
        0
      );
      skillRuns = generation.attemptResults.map(attempt => ({
        skill: "product-review-sequential-storyboard",
        model: attempt.model,
        provider: attempt.provider,
        estimatedCredits: attempt.estimatedCredits,
      }));
    } catch (error) {
      const diagnostic = error instanceof Error ? error.message : String(error);
      const safetyOrAccessFailure =
        /unsafe|moderation|policy[_ ]refusal|content[_ ]blocked|safety[_ ]blocked|unauthorized|forbidden|tenant.*(?:required|mismatch|scope)|credit|budget/i.test(diagnostic);
      if (safetyOrAccessFailure) {
        if (generation?.validationIssues.length) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `MARKETPLACE_IMAGE_PROMPT_SKILL_OUTPUT_INCOMPLETE:shot-${input.shotId}:attempts-${generation.attemptResults.length}:requirements-${generation.validationIssues.join(",")}`,
          });
        }
        throw error;
      }
      if (selectHybridInsert(input.metadata, input.shotId)) throw error;
      prompt = buildValidatedStagedImagePromptFallback({
        plan,
        shot: planShot,
        modelId: input.model ?? stagedTextOrEmpty((input.metadata as Record<string, any>).imageModel),
        customManifest: refreshInput.referenceManifest.map(reference => ({
          url: reference.url,
          role: reference.role,
          label: reference.angleLabel,
          active: true,
        })),
      });
      model = "smartaihub/staged-story-plan-v1";
      provider = "smartaihub";
      estimatedCredits = 0;
      skillRuns = [];
      source = "shot_contract_fallback";
      console.warn("[MarketplaceAutoReview] using complete shot-derived image prompt after optional prompt service failure", {
        runId: input.run.id,
        shotId: input.shotId,
        diagnosticCode: diagnostic.slice(0, 120),
      });
    }
    if (generation?.providerRecovery === "empty_response") {
      console.info(
        "[marketplaceAutoReview] image prompt recovered after validation retry",
        {
          runId: input.run.id,
          shotId: input.shotId,
          attempts: generation.attemptResults.length,
          recoveredIssues: generation.recoveryIssues,
          estimatedCredits,
        }
      );
    }
    return {
      prompt,
      model,
      provider,
      estimatedCredits,
      skillRuns,
      source,
    };
  }

  assertStagedVideoPromptImageReady({
    shotId: input.shotId,
    shot: stagedShot,
    checkpoints: input.metadata.stagedSequentialStoryboard.reviewCheckpoints,
    allowAwaitingImageResult: true,
    allowProductFidelityReview: true,
  });
  const approvedImageUrl = safeArtifactUrl(stagedShot.imageArtifactUrl)!;
  const refreshInput = buildStagedSingleShotRefreshInput({
    ...input,
    stage: "video",
    requestIdempotencyKey: input.requestIdempotencyKey,
  });
  const productFacts = [
    plan.product.description,
    ...Object.entries(plan.product.specs ?? {}).map(([key, value]) =>
      value === null || value === undefined || typeof value === "object"
        ? ""
        : `${key}: ${String(value)}`
    ),
  ].filter(
    (fact): fact is string => typeof fact === "string" && fact.trim().length > 0
  );
  const tenantId = requireStagedTenantId(input.tenantId, input.run.tenantId);
  const castWithVoiceProfiles = await resolveStagedCastVoiceProfiles(
    plan.cast ?? [],
    { tenantId, userId: input.run.userId }
  );
  const savedDetection = readCurrentStagedDetectedPeople({
    shotId: input.shotId,
    imageArtifactHash: stagedShot.imageArtifactHash,
    metadata: input.metadata as unknown as Record<string, any>,
  });
  const savedBindings = readCurrentStagedSpeakerVisualBindings({
    shot: stagedShot as unknown as Record<string, any>,
    metadata: input.metadata as unknown as Record<string, any>,
    plan,
    shotId: input.shotId,
  });
  const safeDialogue = removeStagedMinorDialogueLines(
    planShot.dialogue,
    plan.cast
  );
  const requiredSpeakerLabels = getStagedDialogueSpeakerLabels(
    safeDialogue,
    plan.cast,
    stagedShotCastInShot(
      stagedShot as unknown as Record<string, any>,
      plan
    )
  );
  const allowUnresolvedSpeakerVisualMapping =
    speakerMappingDeferred ||
    (requiredSpeakerLabels.length > 0 && !savedBindings);
  if (requiredSpeakerLabels.length > 0 && !savedBindings) {
    console.info(
      "[MarketplaceAutoReview] generating video prompt with speaker visual mapping pending review",
      { shotId: input.shotId }
    );
  }
  if (!tenantId.trim()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "MARKETPLACE_VIDEO_PROMPT_TENANT_REQUIRED",
    });
  }
  let generated: Awaited<ReturnType<typeof generateMarketplaceAutoReviewVideoPrompt>>;
  try {
    generated = await generateMarketplaceAutoReviewVideoPrompt({
      userId: input.run.userId,
      tenantId,
      publicUrl: input.publicUrl,
      runId: input.run.id,
      shotId: input.shotId,
      approvedImageUrl,
      promptModel: input.model,
      requestIdempotencyKey: input.requestIdempotencyKey,
      ...(selectHybridInsert(input.metadata, input.shotId) ? { documentaryInsert: true } : {}),
      productPreviewVideoSelected: typeof (stagedShot as any).productPreviewVideoId === "string",
      shot: stagedShot?.approvedShotAction
        ? { ...planShot, approvedShotAction: stagedShot.approvedShotAction }
        : planShot,
      speakerVisualBindings: savedBindings,
      allowUnresolvedSpeakerVisualMapping,
      ...(savedDetection
        ? {
            detectedPeople: savedDetection.detectedPeople,
            detectedPeopleSkillRun: savedDetection.detectionSkillRun,
          }
        : {}),
      cast: castWithVoiceProfiles,
      productName: plan.product.productName,
      productFacts,
      promptLanguage: plan.languagePlan?.promptLanguage ?? "en",
      referenceManifest: refreshInput.referenceManifest,
      instruction: refreshInput.userInstruction,
      onProgress: input.onProgress,
    });
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message : String(error);
    if (/unsafe|moderation|policy[_ ]refusal|content[_ ]blocked|safety[_ ]blocked/i.test(diagnostic)) {
      throw error;
    }
    if (typeof (stagedShot as any).productPreviewVideoId === "string") {
      throw error;
    }
    if (selectHybridInsert(input.metadata, input.shotId)) throw error;
    const continuation = record(record(metadataRecord.stagedPipeline).autoContinuation);
    if (continuation.status !== "running") throw error;
    console.warn("[MarketplaceAutoReview] using complete story-derived video prompt after prompt service failure", {
      runId: input.run.id,
      shotId: input.shotId,
      diagnosticCode: diagnostic.slice(0, 120),
    });
    return {
      prompt: buildStagedVideoPrompt({
        plan,
        shot: planShot,
        productReferenceCount: refreshInput.referenceManifest.some(
          reference => reference.role === "product" || reference.role === "product_angle"
        ) ? 1 : 0,
      }),
      model: "smartaihub/staged-story-plan-v1",
      provider: "smartaihub",
      estimatedCredits: 0,
      skillRuns: [],
      source: "shot_contract_fallback",
      ...(savedDetection ? { detectedPeople: savedDetection.detectedPeople } : {}),
    };
  }
  // The skill runner validates the composed prompt against its canonical,
  // normalized dialogue (including filtered minor turns). Rechecking here
  // against raw storyboard dialogue rejects valid prompts when normalization
  // removes punctuation or expands spoken forms.
  return {
    prompt: generated.prompt,
    model: generated.model,
    provider: generated.provider,
    estimatedCredits: generated.estimatedCredits,
    skillRuns: generated.skillRuns,
    source: "skill",
    detectedPeople: generated.detectedPeople,
    ...(generated.speakerVisualBindings
      ? { speakerVisualBindings: generated.speakerVisualBindings }
      : {}),
  };
}

/**
 * Detect people in the current start frame independently of video
 * prompt authoring. The result is persisted before the user maps dialogue
 * speakers, so a later prompt-generation failure cannot discard the review.
 */
export async function detectStagedAutoReviewShotPeople(input: {
  runId: string;
  shotId: number;
  expectedImageArtifactHash: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
  workerExecution?: boolean;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const metadata = parseStagedMetadata(run);
  assertTerminalSpeakerDetectionAllowed(run, metadata, [input.shotId]);
  const shot = metadata.stagedSequentialStoryboard.shots.find(
    item => item.shotId === input.shotId
  );
  if (!shot) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_shot_contract",
    });
  }
  assertStagedVideoPromptImageReady({
    shotId: input.shotId,
    shot,
    checkpoints: metadata.stagedSequentialStoryboard.reviewCheckpoints,
    forSpeakerDetection: true,
  });
  const imageArtifactHash = requireStagedImageArtifactHash(shot);
  if (imageArtifactHash !== input.expectedImageArtifactHash) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }

  const resultIdempotencyKey = stagedResultIdempotencyKey(input.idempotencyKey);
  const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    input.workerExecution ? resultIdempotencyKey : input.idempotencyKey
  );
  if (existingJob) {
    return {
      runId: run.id,
      workerJobId: existingJob.id,
      status: existingJob.status,
    };
  }

  if (!input.workerExecution) {
    const activeDetectionJobs = await db
      .select({ id: workerJobs.id, status: workerJobs.status, inputJson: workerJobs.inputJson })
      .from(workerJobs)
      .where(
        and(
          eq(workerJobs.tenantId, tenantId),
          eq(workerJobs.jobType, "marketplace.auto_review.execute"),
          sql`${workerJobs.inputJson}->>'runId' = ${run.id}`,
          sql`${workerJobs.status} in ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled')`
        )
      )
      .orderBy(desc(workerJobs.createdAt))
      .limit(32);
    const activeDetectionJob = activeDetectionJobs.find(job => {
      const jobInput = record(job.inputJson);
      const operationInput = record(jobInput.operationInput ?? jobInput);
      return (
        jobInput.operation === "staged_person_detection" &&
        Number(operationInput.shotId) === input.shotId
      );
    });
    if (activeDetectionJob) {
      return {
        runId: run.id,
        workerJobId: activeDetectionJob.id,
        operation: "staged_person_detection",
        status: activeDetectionJob.status,
      };
    }
    const queued = await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId,
      userId: input.auth.userId,
      runId: run.id,
      operation: {
        operation: "staged_person_detection",
        runId: run.id,
        shotId: input.shotId,
        expectedImageArtifactHash: imageArtifactHash,
        requestIdempotencyKey: input.idempotencyKey,
      },
      idempotencyKey: input.idempotencyKey,
      priority: 35,
    });
    return {
      runId: run.id,
      workerJobId: queued.jobId,
      operation: "staged_person_detection",
      status: "queued" as const,
    };
  }

  const approvedImageUrl = safeArtifactUrl(shot.imageArtifactUrl);
  if (!approvedImageUrl) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_image_artifact_missing",
    });
  }
  const stagedPipeline = record((metadata as any).stagedPipeline);
  const plan = record(stagedPipeline.plan) as unknown as StagedStoryArcPlan;
  const safeDialogue = removeStagedMinorDialogueLines(shot.dialogue, plan.cast);
  const speakerReferences = buildStagedShotSpeakerReferences({
    metadata: metadata as unknown as Record<string, any>,
    plan,
    shotId: input.shotId,
  });
  const savedDetection = readCurrentStagedDetectedPeople({
    shotId: input.shotId,
    imageArtifactHash,
    metadata: metadata as unknown as Record<string, any>,
  });
  const detection = await detectMarketplaceAutoReviewShotPeople({
    userId: input.auth.userId,
    tenantId,
    publicUrl: input.runtime?.publicUrl,
    runId: run.id,
    shotId: input.shotId,
    approvedImageUrl,
    ...(savedDetection
      ? {
          detectedPeople: savedDetection.detectedPeople,
          detectedPeopleSkillRun: savedDetection.detectionSkillRun,
        }
      : {}),
    requestIdempotencyKey: input.idempotencyKey,
    dialogue: safeDialogue,
    speakerReferences,
    singleSpeakerDialogueFallback:
      inferMarketplaceSingleSpeakerDialogueDefault(plan.cast ?? []),
    onProgress: input.onProgress,
  });

  const dialogueSpeakers = getStagedDialogueSpeakerLabels(
    safeDialogue,
    plan.cast,
    stagedShotCastInShot(shot, plan)
  );
  const deterministicBindings = resolveUnambiguousSingleSpeakerBinding(
    dialogueSpeakers,
    detection.detectedPeople
  );
  const autoBindings =
    deterministicBindings ?? detection.speakerVisualBindings;
  const completeAutoBindings =
    dialogueSpeakers.length > 0 &&
    Object.keys(autoBindings).length === dialogueSpeakers.length &&
    dialogueSpeakers.every(speaker => typeof autoBindings[speaker] === "string") &&
    new Set(Object.values(autoBindings)).size === dialogueSpeakers.length &&
    Object.values(autoBindings).every(personId =>
      detection.detectedPeople.some(person => person.id === personId)
    );
  const autoBindingsSourceHash = completeAutoBindings
    ? buildStagedSpeakerBindingsSourceHash({
        imageArtifactHash,
        dialogue: safeDialogue,
        speakerReferences,
        speakerLabels: dialogueSpeakers,
      })
    : null;

  return mutateOwnedStagedMetadata({
    runId: run.id,
    expectedStateDigest: stagedMetadataStateDigest(metadata),
    idempotencyKey: resultIdempotencyKey,
    auth: input.auth,
    queueAdvance: false,
    terminalSpeakerDetectionTargets: [input.shotId],
    allowStateDrift(current) {
      const currentShot = current.stagedSequentialStoryboard.shots.find(
        item => item.shotId === input.shotId
      );
      const currentReferences = buildStagedShotSpeakerReferences({
        metadata: current as unknown as Record<string, any>,
        plan: record(record((current as any).stagedPipeline).plan) as unknown as StagedStoryArcPlan,
        shotId: input.shotId,
      });
      return (
        currentShot?.imageArtifactHash === imageArtifactHash &&
        currentShot.dialogue === shot.dialogue &&
        currentShot.speakerVisualBindingsImageHash ===
          (shot as any).speakerVisualBindingsImageHash &&
        (currentShot as any).speakerVisualBindingsMatchType ===
          (shot as any).speakerVisualBindingsMatchType &&
        (currentShot as any).speakerVisualBindingsSourceHash ===
          (shot as any).speakerVisualBindingsSourceHash &&
        JSON.stringify(record(currentShot.speakerVisualBindings)) ===
          JSON.stringify(record((shot as any).speakerVisualBindings)) &&
        JSON.stringify(currentReferences) === JSON.stringify(speakerReferences)
      );
    },
    mutate(current) {
      const currentShot = current.stagedSequentialStoryboard.shots.find(
        item => item.shotId === input.shotId
      );
      if (
        !currentShot ||
        currentShot.imageArtifactHash !== imageArtifactHash ||
        currentShot.dialogue !== shot.dialogue
      ) {
        throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
      }
      assertStagedVideoPromptImageReady({
        shotId: input.shotId,
        shot: currentShot,
        checkpoints: current.stagedSequentialStoryboard.reviewCheckpoints,
        forSpeakerDetection: true,
      });
      const promptGeneration = {
        ...record(record((current as any).stagedPipeline).promptGeneration),
        [`person_detection:${input.shotId}`]: {
          detectedAt: new Date().toISOString(),
          sourceImageHash: imageArtifactHash,
          detectedPeople: detection.detectedPeople,
          model: detection.model,
          provider: detection.provider,
          estimatedCredits:
            detection.estimatedCredits +
            (detection.attributionSkillRun?.estimatedCredits ?? 0),
          speakerVisualMatchIssue:
            detection.speakerVisualMatchIssue ??
            (completeAutoBindings ? null : "ambiguous_match"),
          skillRuns: [
            detection.skillRun,
            ...(detection.attributionSkillRun
              ? [detection.attributionSkillRun]
              : []),
          ],
        },
      };
      const bindingChanged = stagedSpeakerBindingsChanged({
        shot: currentShot as Record<string, any>,
        imageArtifactHash,
        nextBindings: completeAutoBindings ? autoBindings : undefined,
        nextSourceHash: autoBindingsSourceHash,
      });
      const invalidatedCheckpoints = bindingChanged
        ? current.stagedSequentialStoryboard.reviewCheckpoints.map(
            checkpoint =>
              checkpoint.shotId === input.shotId &&
              ["video_prompt", "video_result"].includes(checkpoint.kind) &&
              checkpoint.state !== "superseded"
                ? {
                    ...checkpoint,
                    state: "superseded" as const,
                    rejectionReasonCode: "staged_speaker_binding_updated",
                  }
                : checkpoint
          )
        : current.stagedSequentialStoryboard.reviewCheckpoints;
      const tasks = bindingChanged
        ? removeStagedTasksInvalidatedByPrompt(
            record((current as any).stagedPipeline),
            [{ shotId: input.shotId, stage: "video" }]
          )
        : record((current as any).stagedPipeline).tasks;
      const nextShot = { ...currentShot } as Record<string, any>;
      if (bindingChanged) {
        nextShot.revision = currentShot.revision + 1;
        if (currentShot.state !== "image_result_awaiting") {
          nextShot.state = "video_prompt_awaiting";
        }
        nextShot.videoPrompt = null;
        nextShot.videoPromptHash = null;
        nextShot.videoArtifactHash = null;
        nextShot.videoArtifactUrl = null;
      }
      // A new detection can assign different IDs. Invalidate any mapping
      // against the previous detection before exposing the new choices.
      if (completeAutoBindings && bindingChanged) {
        nextShot.speakerVisualBindings = autoBindings;
        nextShot.speakerVisualBindingsImageHash = imageArtifactHash;
        nextShot.speakerVisualBindingsMatchType = "auto";
        nextShot.speakerVisualBindingsSourceHash = autoBindingsSourceHash;
      } else if (!completeAutoBindings && bindingChanged) {
        delete nextShot.speakerVisualBindings;
        delete nextShot.speakerVisualBindingsImageHash;
        delete nextShot.speakerVisualBindingsMatchType;
        delete nextShot.speakerVisualBindingsSourceHash;
      }
      return {
        metadata: {
          ...current,
          stagedPipeline: {
            ...record((current as any).stagedPipeline),
            tasks,
            finalAssembly: null,
            promptGeneration,
          },
          stagedSequentialStoryboard: {
            ...current.stagedSequentialStoryboard,
            shots: current.stagedSequentialStoryboard.shots.map(item =>
              item.shotId === input.shotId ? (nextShot as typeof item) : item
            ),
            reviewCheckpoints: invalidatedCheckpoints,
          },
        },
        planRevision: current.planReview.planRevision,
      };
    },
  });
}

class StagedPromptConflict extends TRPCError {
  // Replaying the same worker input cannot repair a superseded snapshot.
  readonly class = "permanent" as const;

  constructor(
    readonly diagnosticCode:
      | "STAGED_PROMPT_SHOT_CHANGED"
      | "STAGED_PROMPT_IMAGE_INVALIDATED"
      | "STAGED_PROMPT_CONTEXT_CHANGED"
      | "STAGED_PROMPT_SAVE_CONFLICT",
    readonly diagnosticStage: "before_generation" | "save_prompt"
  ) {
    // Existing continuation recovery recognizes this stable message.
    super({ code: "CONFLICT", message: "staged_state_drift" });
  }
}

async function saveGeneratedShotPrompt(
  input: Parameters<typeof mutateOwnedStagedMetadata>[0]
) {
  // Only repeat the transaction. Generation and its provider charges stay outside.
  for (let attempt = 1; ; attempt++) {
    try {
      return await mutateOwnedStagedMetadata(input);
    } catch (error) {
      if (!isMarketplaceAutoReviewStateWriteConflict(error)) throw error;
      if (attempt >= 3) {
        throw new StagedPromptConflict("STAGED_PROMPT_SAVE_CONFLICT", "save_prompt");
      }
      await new Promise(resolve => setTimeout(resolve, 25 * attempt));
    }
  }
}

/**
 * Generates one shot prompt through the existing single-shot skill seam.
 * This operation never submits an image/video task or queues provider spend;
 * only a separate explicit image/video action can authorize media generation.
 */
export async function generateStagedAutoReviewShotPrompt(input: {
  runId: string;
  shotId: number;
  stage: "image" | "video";
  expectedStateDigest: string;
  expectedShotRevision?: number;
  promptContextDigest?: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  runtime?: StagedCheckpointRuntime;
  /** Set only by the canonical worker executor after durable admission. */
  workerExecution?: boolean;
  retryFromQueue?: boolean;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
  /** New capability — optional free-text per-shot instruction for
   *  AI-assisted prompt adjustment (e.g. "there's an 8-month-old baby in
   *  the scene"). Threaded through to the skill call as a distinct,
   *  clearly-delimited section; never merged into the base story/dialogue
   *  content. */
  instruction?: string;
  model?: string;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const resultIdempotencyKey = stagedResultIdempotencyKey(input.idempotencyKey);
  const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    input.workerExecution ? resultIdempotencyKey : input.idempotencyKey
  );
  if (existingJob) {
    return {
      runId: run.id,
      operation: operationFromWorkerJob(existingJob, run),
      status: existingJob.status,
      workerJobId: existingJob.id,
    };
  }
  const metadata = parseStagedMetadata(run);
  const shot = metadata.stagedSequentialStoryboard.shots.find(
    item => item.shotId === input.shotId
  );
  if (input.retryFromQueue) {
    const pipeline = record(record(metadata).stagedPipeline);
    const block = promptRetryBlock({
      status: run.status,
      planStatus: metadata.planReview.status,
      continuation: record(pipeline.autoContinuation).status,
      shot: shot ?? null,
      superseded: false,
    }, input);
    if (block) {
      throw new TRPCError({ code: "CONFLICT", message: "PROMPT_RETRY_REFRESH_REQUIRED" });
    }
    assertStagedStoryPlanApproved(metadata);
  }
  if (input.stage === "video" || STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))) {
    assertTerminalVideoPromptGenerationAllowed(run, metadata, [
      { shotId: input.shotId, stage: input.stage },
    ]);
  } else {
    assertStagedRunMutable(run);
  }
  const hasPromptSnapshot =
    input.expectedShotRevision !== undefined &&
    typeof input.promptContextDigest === "string" &&
    input.promptContextDigest.length > 0;
  function validatePromptSnapshot(
    current: typeof metadata,
    phase: "before_generation" | "save_prompt"
  ) {
    if (!hasPromptSnapshot && stagedMetadataStateDigest(current) !== input.expectedStateDigest) {
      throw new StagedPromptConflict("STAGED_PROMPT_CONTEXT_CHANGED", phase);
    }
    const target = current.stagedSequentialStoryboard.shots.find(
      item => item.shotId === input.shotId
    );
    if (input.stage === "video" && target) {
      try {
        assertStagedVideoPromptImageReady({
          shotId: input.shotId,
          shot: target,
          checkpoints: current.stagedSequentialStoryboard.reviewCheckpoints,
          allowAwaitingImageResult: true,
          allowProductFidelityReview: true,
        });
      } catch (error) {
        if (!(error instanceof TRPCError) || error.code !== "PRECONDITION_FAILED") throw error;
        throw new StagedPromptConflict("STAGED_PROMPT_IMAGE_INVALIDATED", phase);
      }
      if (target.imageArtifactHash !== shot?.imageArtifactHash) {
        throw new StagedPromptConflict("STAGED_PROMPT_CONTEXT_CHANGED", phase);
      }
    }
    if (!target || (hasPromptSnapshot && target.revision !== input.expectedShotRevision)) {
      throw new StagedPromptConflict("STAGED_PROMPT_SHOT_CHANGED", phase);
    }
    if (hasPromptSnapshot && buildStagedShotPromptContextDigest({
      run,
      metadata: current,
      shotId: input.shotId,
      stage: input.stage,
      publicUrl: input.runtime?.publicUrl,
      tenantId: input.auth.tenantId,
      instruction: input.instruction,
      model: input.model,
    }) !== input.promptContextDigest) {
      throw new StagedPromptConflict("STAGED_PROMPT_CONTEXT_CHANGED", phase);
    }
  }
  if (input.workerExecution) validatePromptSnapshot(metadata, "before_generation");
  if (!shot) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "checkpoint_not_editable",
    });
  }
  if (input.stage === "video") {
    const plan = planAndMetadataFromRun(run).plan;
    const metadataRecord = metadata as unknown as Record<string, any>;
    const speakerMappingDeferred =
      isAutoContinuationSpeakerMappingDeferred({
        metadata: metadataRecord,
        plan,
        shot: shot as unknown as Record<string, any>,
      }) ||
      hasUnresolvedStagedVideoPromptSpeakerBindings({
        metadata: metadataRecord,
        plan,
        shot: shot as unknown as Record<string, any>,
      });
    if (!speakerMappingDeferred) {
      reportStagedVideoPromptSpeakerBindingGaps({
        metadata: metadataRecord,
        plan,
        targets: [
          { shotId: input.shotId, stage: "video", refreshPrompt: true },
        ],
      });
    }
  }
  if (!input.workerExecution && input.stage === "video") {
    assertStagedVideoPromptImageReady({
      shotId: input.shotId,
      shot,
      checkpoints: metadata.stagedSequentialStoryboard.reviewCheckpoints,
      allowAwaitingImageResult: true,
      allowProductFidelityReview: true,
    });
  }
  if (!input.workerExecution) {
    const promptContextDigest = buildStagedShotPromptContextDigest({
      run,
      metadata,
      shotId: input.shotId,
      stage: input.stage,
      publicUrl: input.runtime?.publicUrl,
      tenantId: input.auth.tenantId,
      instruction: input.instruction,
      model: input.model,
    });
    const queued = await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId,
      userId: input.auth.userId,
      runId: run.id,
      operation: {
        operation: "staged_prompt_generation",
        runId: run.id,
        shotId: input.shotId,
        stage: input.stage,
        expectedStateDigest: stagedMetadataStateDigest(metadata),
        expectedShotRevision: shot.revision,
        promptContextDigest,
        requestIdempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        model: input.model,
      },
      idempotencyKey: input.idempotencyKey,
      priority: 35,
    });
    return {
      runId: run.id,
      workerJobId: queued.jobId,
      operation: "staged_prompt_generation",
      status: "queued",
    };
  }

  const generated = await generateCompleteStagedShotPrompt({
    run,
    metadata,
    shotId: input.shotId,
    publicUrl: input.runtime?.publicUrl,
    tenantId: input.auth.tenantId,
    instruction: input.instruction,
    model: input.model,
    stage: input.stage,
    requestIdempotencyKey: input.idempotencyKey,
    onProgress: input.onProgress,
  });

  return saveGeneratedShotPrompt({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: resultIdempotencyKey,
    auth: input.auth,
    queueAdvance: false,
    ...(input.stage === "video" || STAGED_TERMINAL_RUN_STATUSES.has(String(run.status))
      ? {
          terminalVideoPromptTargets: [
            { shotId: input.shotId, stage: input.stage },
          ],
        }
      : {}),
    validatePromptSnapshot: current => validatePromptSnapshot(current, "save_prompt"),
    mutate(current, operationId) {
      const currentShot = current.stagedSequentialStoryboard.shots.find(
        item => item.shotId === input.shotId
      );
      if (!currentShot) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_state_drift",
        });
      }
      const revision = currentShot.revision + 1;
      const imagePrompt = input.stage === "image";
      const currentPlan = record(
        record((current as any).stagedPipeline).plan
      ) as unknown as StagedStoryArcPlan;
      const contentHash = imagePrompt
        ? buildStagedImagePromptContentHash({
            revision,
            shotId: input.shotId,
            prompt: generated.prompt,
            referenceManifestHash: requireStagedReferenceManifestHash(
              current.stagedSequentialStoryboard.referenceManifestHash
            ),
          })
        : buildStagedVideoPromptContentHash({
            revision,
            shotId: input.shotId,
            prompt: generated.prompt,
            imageArtifactHash: requireStagedImageArtifactHash(currentShot),
            productPreviewVideoId: typeof (currentShot as any).productPreviewVideoId === "string"
              ? (currentShot as any).productPreviewVideoId
              : null,
          });
      const replacement = buildStagedCheckpoint({
        checkpointId: `${imagePrompt ? "image_prompt" : "video_prompt"}:${input.runId}:shot-${input.shotId}:r${revision}:generate-${operationId}`,
        kind: imagePrompt ? "image_prompt" : "video_prompt",
        shotId: input.shotId,
        revision,
        contentHash,
        model: generated.model,
        provider: generated.provider,
        estimatedCredits: generated.estimatedCredits,
        referenceManifestHash:
          current.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
      });
      const invalidated =
        current.stagedSequentialStoryboard.reviewCheckpoints.map(item => {
          const invalidatedByImage =
            imagePrompt &&
            item.shotId === input.shotId &&
            item.kind === "image_prompt";
          const invalidatedByVideo =
            !imagePrompt &&
            item.shotId === input.shotId &&
            ["video_prompt", "video_result"].includes(item.kind);
          return (invalidatedByImage || invalidatedByVideo) &&
            item.state !== "superseded"
            ? {
                ...item,
                state: "superseded" as const,
                rejectionReasonCode: "staged_prompt_generated",
              }
            : item;
        });
      const tasks = removeStagedTasksInvalidatedByPrompt(
        record((current as any).stagedPipeline),
        [{ shotId: input.shotId, stage: input.stage, promptOnly: true }]
      );
      const correctionRequired = record(
        record((current as any).stagedPipeline).correctionRequired
      );
      const nextShot = {
        ...currentShot,
        revision,
        ...(imagePrompt
          ? {
              imagePrompt: generated.prompt,
              imagePromptHash: contentHash,
            }
          : {
              videoPrompt: generated.prompt,
              videoPromptHash: contentHash,
              videoArtifactHash: null,
              videoArtifactUrl: null,
              state: "video_prompt_awaiting",
            }),
      };
      const generatedBindings = !imagePrompt
        ? record(generated.speakerVisualBindings) as Record<string, string>
        : {};
      const detectedPersonIds = new Set(
        (generated.detectedPeople ?? []).map(person => person.id)
      );
      const safeDialogue = removeStagedMinorDialogueLines(
        String(currentShot.dialogue ?? ""),
        currentPlan.cast
      );
      const speakerLabels = getStagedDialogueSpeakerLabels(
        safeDialogue,
        currentPlan.cast,
        stagedShotCastInShot(currentShot as Record<string, any>, currentPlan)
      );
      const hasCompleteGeneratedBindings =
        !imagePrompt &&
        typeof currentShot.imageArtifactHash === "string" &&
        Boolean(currentShot.imageArtifactHash) &&
        speakerLabels.length > 0 &&
        Object.keys(generatedBindings).length === speakerLabels.length &&
        speakerLabels.every(
          speaker =>
            typeof generatedBindings[speaker] === "string" &&
            detectedPersonIds.has(generatedBindings[speaker])
        ) &&
        new Set(Object.values(generatedBindings)).size === speakerLabels.length;
      const existingBindings = !imagePrompt
        ? readCurrentStagedSpeakerVisualBindings({
            shot: currentShot as Record<string, any>,
            metadata: current as unknown as Record<string, any>,
            plan: currentPlan,
            shotId: input.shotId,
          })
        : undefined;
      if (
        hasCompleteGeneratedBindings &&
        typeof currentShot.imageArtifactHash === "string"
      ) {
        const speakerReferences = buildStagedShotSpeakerReferences({
          metadata: current as unknown as Record<string, any>,
          plan: currentPlan,
          shotId: input.shotId,
        });
        Object.assign(nextShot, {
          speakerVisualBindings: generatedBindings,
          speakerVisualBindingsImageHash: currentShot.imageArtifactHash,
          speakerVisualBindingsMatchType: "auto",
          speakerVisualBindingsSourceHash: buildStagedSpeakerBindingsSourceHash({
            imageArtifactHash: currentShot.imageArtifactHash,
            dialogue: safeDialogue,
            speakerReferences,
            speakerLabels,
          }),
        });
      } else if (
        !imagePrompt &&
        !shouldPreserveStagedSpeakerVisualBindings({
          existingBindings,
          detectedPeople: generated.detectedPeople,
        })
      ) {
        delete nextShot.speakerVisualBindings;
        delete nextShot.speakerVisualBindingsImageHash;
        delete nextShot.speakerVisualBindingsMatchType;
        delete nextShot.speakerVisualBindingsSourceHash;
      }
      const nextShots = current.stagedSequentialStoryboard.shots.map(item =>
        item.shotId === input.shotId ? nextShot : item
      );
      const isLegacyUnscopedPromptCorrection =
        (correctionRequired.reasonCode ===
          "MARKETPLACE_SINGLE_SHOT_SKILL_FAILED" ||
          correctionRequired.reasonCode ===
            "MARKETPLACE_IMAGE_PROMPT_SKILL_OUTPUT_INCOMPLETE") &&
        (correctionRequired.shotId === null ||
          correctionRequired.shotId === undefined) &&
        nextShots.every(shot => Boolean(String(shot.imagePrompt ?? "").trim()));
      const clearsPromptGenerationCorrection =
        input.stage === "image" &&
        correctionRequired.stageKey === "image_generation" &&
        ((correctionRequired.reasonCode ===
          "MARKETPLACE_IMAGE_PROMPT_GENERATION_FAILED" &&
          Number(correctionRequired.shotId) === input.shotId) ||
          isLegacyUnscopedPromptCorrection);
      return {
        metadata: {
          ...current,
          stagedPipeline: {
            ...((current as any).stagedPipeline ?? {}),
            ...(clearsPromptGenerationCorrection
              ? { correctionRequired: null }
              : {}),
            tasks,
            finalAssembly: null,
            promptGeneration: {
              ...record((current as any).stagedPipeline?.promptGeneration),
              [`${input.stage}:${input.shotId}`]: {
                generatedAt: new Date().toISOString(),
                operationId,
                source: generated.skillRuns.map(run => run.skill).join(" + "),
                model: generated.model,
                provider: generated.provider,
                estimatedCredits: generated.estimatedCredits,
                ...insertPromptReceipt(current, input.shotId, generated.prompt),
                skillRuns: generated.skillRuns,
                ...(generated.detectedPeople
                  ? {
                      detectedPeople: generated.detectedPeople,
                      sourceImageHash: currentShot.imageArtifactHash,
                    }
                  : {}),
                ...(hasCompleteGeneratedBindings
                  ? { speakerVisualBindings: generatedBindings }
                  : {}),
              },
            },
          },
          stagedSequentialStoryboard: {
            ...current.stagedSequentialStoryboard,
            shots: nextShots,
            reviewCheckpoints: [...invalidated, replacement],
          },
        },
        planRevision: current.planReview.planRevision,
      };
    },
  });
}

export async function editStagedAutoReviewAudioPlan(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  text: string;
  language?: string;
  auth: StagedCheckpointAuth;
}) {
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    queueAdvance:
      input.storySummary !== undefined || input.dialogue !== undefined,
    mutate(metadata, operationId) {
      const current =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.kind === "audio_plan" &&
            checkpoint.state !== "superseded"
        );
      const currentPlan = ((metadata as any).stagedPipeline?.audioPlan ??
        null) as Record<string, any> | null;
      if (!current || !isStagedCheckpointEditable(current) || !currentPlan) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "checkpoint_not_awaiting",
        });
      }
      const language = input.language ?? currentPlan.language;
      const model = currentPlan.model;
      const provider = currentPlan.provider;
      const estimatedCredits = Number(currentPlan.estimatedCredits);
      if (
        typeof language !== "string" ||
        typeof model !== "string" ||
        typeof provider !== "string" ||
        !Number.isFinite(estimatedCredits)
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "staged_audio_plan_incomplete",
        });
      }
      const nextPlan = buildStagedAudioPlan({
        text: input.text.trim().slice(0, 4000),
        language: language.trim().slice(0, 12),
        model,
        provider,
        estimatedCredits,
      });
      const revision = current.revision + 1;
      const replacement = buildStagedCheckpoint({
        checkpointId: `audio-plan:${input.runId}:r${revision}:edit-${operationId}`,
        kind: "audio_plan",
        revision,
        contentHash: buildProductionStableHash(nextPlan),
        model: nextPlan.model,
        provider: nextPlan.provider,
        estimatedCredits: nextPlan.estimatedCredits,
        referenceManifestHash:
          metadata.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
      });
      return {
        metadata: {
          ...metadata,
          stagedPipeline: {
            ...((metadata as any).stagedPipeline ?? {}),
            audioPlan: nextPlan,
            audioUrl: null,
            finalAssembly: null,
            tasks: Object.fromEntries(
              Object.entries(
                ((metadata as any).stagedPipeline?.tasks ?? {}) as Record<
                  string,
                  unknown
                >
              ).filter(([key]) => key !== "audio:0")
            ),
          },
          stagedSequentialStoryboard: {
            ...metadata.stagedSequentialStoryboard,
            reviewCheckpoints: [
              ...metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
                checkpoint =>
                  checkpoint.checkpointId === current.checkpointId ||
                  (checkpoint.kind === "final_assembly" &&
                    checkpoint.state !== "superseded")
                    ? {
                        ...checkpoint,
                        state: "superseded" as const,
                        rejectionReasonCode: "staged_audio_edit",
                      }
                    : checkpoint
              ),
              replacement,
            ],
          },
        },
        planRevision: metadata.planReview.planRevision,
      };
    },
  });
}

export async function redraftStagedAutoReviewPlan(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  notes?: string;
  model?: string;
  selectedConcept?: StagedStoryConceptOption;
  autoContinuation?: { imageModel?: string; promptModel?: string };
  auth: StagedCheckpointAuth;
  /** Set only by the canonical worker executor after durable admission. */
  workerExecution?: boolean;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const run = await requireOwnedRun(db, input.runId, input.auth);
  assertStagedMetadataPersisted(run);
  const metadata = parseStagedMetadata(run);
  assertStoryConceptRedraftMutable(run, metadata, input.selectedConcept);
  const tenantId = requireStagedTenantId(input.auth.tenantId, run.tenantId);
  const resultIdempotencyKey = stagedResultIdempotencyKey(input.idempotencyKey);
  const existingJob = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
    db,
    tenantId,
    input.workerExecution ? resultIdempotencyKey : input.idempotencyKey
  );
  if (existingJob) {
    return {
      runId: run.id,
      operation: operationFromWorkerJob(existingJob, run),
      status: existingJob.status,
      workerJobId: existingJob.id,
    };
  }
  if (stagedMetadataStateDigest(metadata) !== input.expectedStateDigest) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }
  const current = ((metadata as any).stagedPipeline?.plan ?? null) as
    | (StagedStoryArcPlan & { state?: string })
    | null;
  if (!current || current.state === "superseded") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "checkpoint_not_awaiting",
    });
  }
  const selectedConcept = input.selectedConcept
    ? editOpeningFrame(
        current.conceptOptions?.find(option => option.conceptId === input.selectedConcept?.conceptId),
        input.selectedConcept.openingHook
      )
    : undefined;
  if (input.selectedConcept && !selectedConcept) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_story_concept_not_found",
    });
  }
  const autoContinuationImageModel = input.autoContinuation
    ? stagedTextOrEmpty(input.autoContinuation.imageModel) ||
      stagedTextOrEmpty((metadata as Record<string, any>).imageModel) ||
      getDefaultModel("image")?.id ||
      ""
    : "";
  if (
    (!(typeof current.selectedConceptId === "string" && current.selectedConceptId.trim()) && !selectedConcept) ||
    (Array.isArray(current.shots) && current.shots.length === 0 && !selectedConcept)
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_story_concept_selection_required",
    });
  }
  const redraftCount = metadata.planReview.redraftCount;
  if (!Number.isSafeInteger(redraftCount) || redraftCount < 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_redraft_count_invalid",
    });
  }
  if (!input.workerExecution) {
    if (input.autoContinuation) {
      return db.transaction(async tx => {
        const [currentRun] = await tx
          .select()
          .from(marketplaceAutoReviewRuns)
          .where(
            and(
              eq(marketplaceAutoReviewRuns.id, input.runId),
              eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
              tenantAccessClause(input.auth)
            )
          )
          .limit(1);
        if (!currentRun) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Auto review run not found",
          });
        }
        assertStagedMetadataPersisted(currentRun);
        const currentMetadata = parseStagedMetadata(currentRun);
        assertStoryConceptRedraftMutable(
          currentRun,
          currentMetadata,
          selectedConcept
        );
        if (
          stagedMetadataStateDigest(currentMetadata) !==
          input.expectedStateDigest
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "staged_state_drift",
          });
        }
        const existing = await findMarketplaceAutoReviewWorkerJobByIdempotencyKey(
          tx,
          tenantId,
          input.idempotencyKey
        );
        if (existing) {
          return {
            runId: currentRun.id,
            operation: operationFromWorkerJob(existing, currentRun),
            status: existing.status,
            workerJobId: existing.id,
          };
        }

        const now = new Date().toISOString();
        const automation = {
          schemaVersion: 1,
          status: "running" as const,
          stage: "story_draft" as const,
          planRevision: currentMetadata.planReview.planRevision + 1,
          imageModel: autoContinuationImageModel,
          ...(input.autoContinuation.promptModel?.trim()
            ? { promptModel: input.autoContinuation.promptModel.trim() }
            : {}),
          workerJobIds: {},
          startedAt: now,
          updatedAt: now,
        };
        const queued = await enqueueMarketplaceAutoReviewWorkerJobInTransaction({
          query: tx,
          admission: {
            tenantId,
            userId: currentRun.userId,
            runId: currentRun.id,
            operation: {
              operation: "staged_story_redraft",
              runId: currentRun.id,
              expectedStateDigest: input.expectedStateDigest,
              requestIdempotencyKey: input.idempotencyKey,
              notes: input.notes?.trim().slice(0, 1200),
              model: input.model,
              selectedConcept,
            },
            idempotencyKey: input.idempotencyKey,
            priority: 35,
          },
        });
        const currentPipeline = record(
          (currentMetadata as any).stagedPipeline
        );
        const nextMetadata = {
          ...currentMetadata,
          imageModel: autoContinuationImageModel,
          stagedPipeline: {
            ...currentPipeline,
            autoContinuation: {
              ...automation,
              workerJobIds: { storyDraft: queued.jobId },
            },
          },
        };
        const [updated] = await tx
          .update(marketplaceAutoReviewRuns)
          .set({
            metadataJson: nextMetadata as Record<string, any>,
            status: "running",
            currentStage: "concept_story",
            stageIndex: 3,
            completedAt: null,
            errorMessage: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(marketplaceAutoReviewRuns.id, currentRun.id),
              eq(marketplaceAutoReviewRuns.userId, input.auth.userId),
              eq(marketplaceAutoReviewRuns.updatedAt, currentRun.updatedAt),
              tenantAccessClause(input.auth)
            )
          )
          .returning({ id: marketplaceAutoReviewRuns.id });
        if (!updated) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "staged_state_drift",
          });
        }
        return {
          runId: currentRun.id,
          workerJobId: queued.jobId,
          operation: "staged_story_redraft",
          status: "queued" as const,
        };
      });
    }
    const queued = await enqueueMarketplaceAutoReviewWorkerJob({
      tenantId,
      userId: input.auth.userId,
      runId: run.id,
      operation: {
        operation: "staged_story_redraft",
        runId: run.id,
        expectedStateDigest: input.expectedStateDigest,
        requestIdempotencyKey: input.idempotencyKey,
        notes: input.notes?.trim().slice(0, 1200),
        model: input.model,
        selectedConcept,
      },
      idempotencyKey: input.idempotencyKey,
      priority: 35,
    });
    return {
      runId: run.id,
      workerJobId: queued.jobId,
      operation: "staged_story_redraft",
      status: "queued",
    };
  }

  const anchors = record((metadata as Record<string, any>).referenceAnchors);
  const base = metadata as Record<string, any>;
  const languagePlan = requireStagedLanguagePlanFromMetadata(base);
  const requestedShotCount = anchors.shotCount;
  const shotCount =
    requestedShotCount === "auto"
      ? "auto"
      : typeof requestedShotCount === "number"
        ? requestedShotCount
        : undefined;
  const shotDurationSeconds =
    typeof anchors.shotDurationSeconds === "number"
      ? anchors.shotDurationSeconds
      : undefined;
  const cast = deriveStagedCastFromManifest(base.customReferenceManifest);
  const socialGrowthContext = record(anchors.socialGrowthContext);
  const socialExperiment = record(record(socialGrowthContext.creativePlan).experiment);
  const dramaContext = await resolveStagedDramaUniverseContext({
    db,
    run,
    base,
    cast,
  });
  const storyPlanningModel =
    typeof anchors.storyPlanningModel === "string"
      ? anchors.storyPlanningModel
      : undefined;
  const reviewTone =
    typeof anchors.reviewTone === "string" ? anchors.reviewTone : undefined;
  const storytellingStructure =
    typeof anchors.storytellingStructure === "string"
      ? anchors.storytellingStructure
      : undefined;
  const nextPlan = await generateStagedStoryArcPlanWithLLM({
    planStoryAnimations: true,
    runId: input.runId,
    userId: input.auth.userId,
    tenantId,
    product: current.product,
    ...(record(base.creativeDirection).enabled === true ? { creativeDirection: base.creativeDirection as any } : {}),
    referenceManifestHash: current.referenceManifestHash,
    revision: metadata.planReview.planRevision + 1,
    reviewTone,
    storytellingStructure,
    hookConceptCount: anchors.hookConceptCount === 5 ? 5 : 3,
    hookIntensity: hookIntensitySchema.safeParse(anchors.hookIntensity).data,
    contentMode: current.contentMode ?? anchors.contentMode,
    tipsKnowledgeConfig: normalizeMarketplaceAutoReviewTipsKnowledgeConfig(
      current.tipsKnowledge ?? anchors.tipsKnowledge
    ),
    ...(current.contentMode === "documentary_visual_explainer" &&
    current.creativeMetadata?.documentaryResearch
      ? { documentaryResearchContext: current.creativeMetadata.documentaryResearch }
      : {}),
    pageDna: typeof anchors.pageDna === "string" ? anchors.pageDna : undefined,
    pageDnaSnapshotId:
      stagedTextOrEmpty(anchors.pageDnaSnapshotId) ||
      stagedTextOrEmpty(socialGrowthContext.pageDnaSnapshotId) ||
      undefined,
    experimentId:
      stagedTextOrEmpty(anchors.experimentId) ||
      stagedTextOrEmpty(socialExperiment.id) ||
      undefined,
    targetAudience:
      typeof anchors.targetAudience === "string"
        ? anchors.targetAudience
        : undefined,
    cast: dramaContext.cast,
    ...(dramaContext.dramaUniverseContext
      ? { dramaUniverseContext: dramaContext.dramaUniverseContext }
      : {}),
    shotCount,
    shotDurationSeconds,
    model: input.model ?? storyPlanningModel,
    languagePlan,
    preservedConceptOptions:
      current.conceptOptions ?? (selectedConcept ? [selectedConcept] : undefined),
    previousStorySummary: input.notes?.trim()
      ? input.notes.trim().slice(0, 500)
      : null,
    selectedConcept:
      selectedConcept ??
      findConfirmedStagedReviewConcept(current) ??
      (input.autoContinuation ? current.conceptOptions?.[0] : undefined),
  });
  const storyCheckpoint = buildStagedCheckpoint({
    checkpointId: `story-plan:${input.runId}:r${nextPlan.planRevision}:redraft`,
    kind: "story_plan",
    revision: nextPlan.planRevision,
    contentHash: nextPlan.storyPlanHash,
    model: nextPlan.authoring.model,
    provider: nextPlan.authoring.provider,
    estimatedCredits: 0,
    referenceManifestHash: nextPlan.referenceManifestHash,
  });
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: resultIdempotencyKey,
    auth: input.auth,
    ...(selectedConcept ? { resumeFailedStoryConcept: selectedConcept } : {}),
    mutate(currentMetadata) {
      const currentPipeline = record((currentMetadata as any).stagedPipeline);
      const currentPlan = (currentPipeline.plan ?? null) as typeof current;
      if (!currentPlan || currentPlan.state === "superseded") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "staged_state_drift",
        });
      }
      const currentRedraftCount =
        Number(currentMetadata.planReview.redraftCount) || 0;
      return {
        metadata: {
          ...currentMetadata,
          planReview: {
            ...currentMetadata.planReview,
            status: "awaiting" as const,
            planRevision: nextPlan.planRevision,
            approvedRevision: null,
            redraftCount: currentRedraftCount + 1,
          },
          stagedPipeline: {
            ...currentPipeline,
            usedReviewConcepts: rememberUsedReviewConcept(
              currentPipeline.usedReviewConcepts,
              findConfirmedStagedReviewConcept(currentPlan)
            ),
            plan: nextPlan,
            planView: buildStagedPlanView(nextPlan),
            tasks: {},
            audioPlan: null,
            audioUrl: null,
            finalAssembly: null,
          },
          stagedSequentialStoryboard: {
            ...currentMetadata.stagedSequentialStoryboard,
            planRevision: nextPlan.planRevision,
            storyPlanStatus: "awaiting" as const,
            storyPlanHash: nextPlan.storyPlanHash,
            referenceManifestHash: nextPlan.referenceManifestHash,
            shots: nextPlan.shots.map(shot => ({
              shotId: shot.shotId,
              revision: nextPlan.planRevision,
              state: "story_awaiting",
              storySummary: shot.storySummary,
              dialogue: shot.dialogue,
              imagePromptHash: null,
              imageArtifactHash: null,
              videoPromptHash: null,
              videoArtifactHash: null,
            })),
            reviewCheckpoints: [storyCheckpoint],
          },
        },
        planRevision: nextPlan.planRevision,
      };
    },
  });
}

export async function editStagedAutoReviewFinalAssembly(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  shotOrder: number[];
  includeAudio: boolean;
  // Additive (marketplace-staged-remotion-final-render): which of the 10
  // shared caption presets the staged Remotion final render burns
  // `captionLines` in with; `"no_subtitle_style"` disables burn-in
  // entirely. Optional — omitted requests keep whatever was persisted
  // before (defaulting to `"classic_box"` if never set).
  subtitlePresetId?: string;
  auth: StagedCheckpointAuth;
}) {
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    mutate(metadata, operationId) {
      const current =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.kind === "final_assembly" &&
            checkpoint.state !== "superseded"
        );
      const assembly = ((metadata as any).stagedPipeline?.finalAssembly ??
        null) as Record<string, any> | null;
      if (
        !current ||
        !isStagedCheckpointEditable(current) ||
        !assembly ||
        !Array.isArray(assembly.shots)
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "checkpoint_not_awaiting",
        });
      }
      const subtitlePresetId = input.subtitlePresetId?.trim();
      if (!subtitlePresetId) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "staged_subtitle_preset_required",
        });
      }
      const available = assembly.shots
        .map((shot: any) => Number(shot?.shotId))
        .filter(Number.isInteger);
      const order = input.shotOrder.map(Number);
      if (
        available.length === 0 ||
        order.length !== available.length ||
        new Set(order).size !== available.length ||
        order.some(shotId => !available.includes(shotId))
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_invalid_assembly_order",
        });
      }
      const shotsById = new Map(
        assembly.shots.map((shot: any) => [Number(shot.shotId), shot])
      );
      const nextAssembly = {
        ...assembly,
        shots: order.map(shotId => shotsById.get(shotId)),
        includeAudio: input.includeAudio,
        audio: input.includeAudio ? (assembly.audio ?? null) : null,
        subtitlePresetId,
      };
      const revision = current.revision + 1;
      const replacement = buildStagedCheckpoint({
        checkpointId: `final-assembly:${input.runId}:r${revision}:edit-${operationId}`,
        kind: "final_assembly",
        revision,
        contentHash: buildStagedFinalAssemblyHash(nextAssembly),
        model: "user-edit",
        provider: "user",
        estimatedCredits: 0,
        referenceManifestHash:
          metadata.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
      });
      return {
        metadata: {
          ...metadata,
          stagedPipeline: {
            ...((metadata as any).stagedPipeline ?? {}),
            finalAssembly: {
              ...nextAssembly,
              contentHash: replacement.contentHash,
            },
          },
          stagedSequentialStoryboard: {
            ...metadata.stagedSequentialStoryboard,
            reviewCheckpoints: [
              ...metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
                checkpoint =>
                  checkpoint.checkpointId === current.checkpointId
                    ? {
                        ...checkpoint,
                        state: "superseded" as const,
                        rejectionReasonCode: "staged_assembly_edit",
                      }
                    : checkpoint
              ),
              replacement,
            ],
          },
        },
        planRevision: metadata.planReview.planRevision,
      };
    },
  });
}

/**
 * Pure transform used by `retryStagedAutoReviewFinalAssembly`'s
 * `mutateOwnedStagedMetadata` call — extracted so it can be unit-tested
 * without DB mocking (repo `...ForTest` convention).
 *
 * Clears BOTH `stagedPipeline.finalAssembly` AND the top-level render refs
 * (`renderJobId`/`renderEngine`/`renderSubmittedAt`) — leaving the latter
 * behind would make `advanceMarketplaceAutoReviewStagedArchitecture`'s
 * `hasRenderJobId` gate skip submitting a fresh render and instead re-poll
 * the same dead worker job forever. Belt-and-suspenders with the equivalent
 * clear in `reconcileStagedRemotionFinalRender`'s failed-job branch
 * (`marketplaceAutoReviewService.ts`); harmless/idempotent if both fire.
 */
export function computeRetryStagedAutoReviewFinalAssemblyMetadata(
  metadata: ReturnType<typeof parseStagedMetadata>
): {
  metadata: ReturnType<typeof parseStagedMetadata>;
  planRevision: number;
} {
  const current = metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
    checkpoint =>
      checkpoint.kind === "final_assembly" && checkpoint.state !== "superseded"
  );
  if (!current)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_final_assembly_unavailable",
    });
  const {
    renderJobId: _clearedRenderJobId,
    renderEngine: _clearedRenderEngine,
    renderSubmittedAt: _clearedRenderSubmittedAt,
    ...metadataWithoutRenderRefs
  } = metadata as unknown as Record<string, unknown>;
  return {
    metadata: {
      ...metadataWithoutRenderRefs,
      stagedPipeline: {
        ...((metadata as any).stagedPipeline ?? {}),
        finalAssembly: null,
      },
      stagedSequentialStoryboard: {
        ...metadata.stagedSequentialStoryboard,
        reviewCheckpoints:
          metadata.stagedSequentialStoryboard.reviewCheckpoints.map(
            checkpoint =>
              checkpoint.checkpointId === current.checkpointId
                ? {
                    ...checkpoint,
                    state: "superseded" as const,
                    rejectionReasonCode: "staged_final_assembly_retry",
                  }
                : checkpoint
          ),
      },
    } as unknown as typeof metadata,
    planRevision: metadata.planReview.planRevision,
  };
}

export async function updateStagedAutoReviewFinalRenderSettings(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  settings: {
    subtitlePresetId?: string;
    aiDisclosureEnabled?: boolean;
    silenceTrimEnabled?: boolean;
    barcodeBlurEnabled?: boolean;
    overlayText?: StagedFinalRenderSettings["overlayText"];
    overlayImage?: StagedFinalRenderSettings["overlayImage"];
    productVideoOverlays?: StagedFinalRenderSettings["productVideoOverlays"];
    storyAnimations?: StagedFinalRenderSettings["storyAnimations"];
    productVideoOverlayChange?: {
      shotId: number;
      layout: NonNullable<StagedFinalRenderSettings["productVideoOverlays"]>[number] | null;
    };
    storyAnimationChange?: StagedStoryAnimationSetting;
  };
  auth: StagedCheckpointAuth;
}) {
  const hasProductVideoOverlayChange = input.settings.productVideoOverlayChange !== undefined;
  const hasStoryAnimationChange =
    input.settings.storyAnimationChange !== undefined ||
    input.settings.storyAnimations !== undefined;
  const metadataOnlyShotChange = hasProductVideoOverlayChange || hasStoryAnimationChange;
  for (let attempt = 0; attempt < (metadataOnlyShotChange ? 3 : 1); attempt += 1) {
    try {
      return await mutateOwnedStagedMetadata({
        runId: input.runId,
        expectedStateDigest: input.expectedStateDigest,
        idempotencyKey: input.idempotencyKey,
        auth: input.auth,
        queueAdvance: !metadataOnlyShotChange,
        allowStateDrift: () => metadataOnlyShotChange,
        allowTerminalProductVideoOverlayChange: hasProductVideoOverlayChange,
        allowTerminalStoryAnimationChange: hasStoryAnimationChange,
        mutate(metadata) {
          // Never persist automatic projections as explicit user overrides.
          const current = readStagedFinalRenderSettings(metadata, { overridesOnly: true });
          const overlayTextContent = input.settings.overlayText?.content?.trim();
          const overlayImageUrl = input.settings.overlayImage?.url?.trim();
          const overlayChange = input.settings.productVideoOverlayChange;
          if (overlayChange?.layout && overlayChange.layout.shotId !== overlayChange.shotId) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Product video overlay shot ID must match" });
          }
          const productVideoOverlays = overlayChange
            ? [
                ...(current.productVideoOverlays ?? []).filter(item => item.shotId !== overlayChange.shotId),
                ...(overlayChange.layout ? [overlayChange.layout] : []),
              ]
            : input.settings.productVideoOverlays ?? current.productVideoOverlays ?? [];
          const storyAnimationChange = input.settings.storyAnimationChange;
          const storyAnimationText = storyAnimationChange?.text.trim().slice(0, 42) ?? "";
          const storyAnimations = storyAnimationChange
            ? [
                ...(current.storyAnimations ?? []).filter(item => item.shotId !== storyAnimationChange.shotId),
                {
                  shotId: storyAnimationChange.shotId,
                  enabled: storyAnimationChange.enabled && Boolean(
                    storyAnimationText ||
                    (storyAnimationChange.templateId && storyAnimationChange.templateParams)
                  ),
                  text: storyAnimationText,
                  ...(storyAnimationChange.instruction !== undefined
                    ? { instruction: storyAnimationChange.instruction.trim().slice(0, 1200) }
                    : {}),
                  ...(storyAnimationChange.templateId
                    ? { templateId: storyAnimationChange.templateId }
                    : {}),
                  ...(storyAnimationChange.templateParams
                    ? { templateParams: storyAnimationChange.templateParams }
                    : {}),
                  ...(storyAnimationChange.previewConfig
                    ? { previewConfig: storyAnimationChange.previewConfig }
                    : {}),
                  ...(storyAnimationChange.layout
                    ? { layout: storyAnimationChange.layout }
                    : {}),
                  ...(storyAnimationChange.motion
                    ? { motion: storyAnimationChange.motion }
                    : {}),
                  ...(storyAnimationChange.skillSlug
                    ? { skillSlug: storyAnimationChange.skillSlug }
                    : {}),
                },
              ].sort((left, right) => left.shotId - right.shotId)
            : input.settings.storyAnimations ?? current.storyAnimations ?? [];
          const knownShotIds = new Set(
            metadata.stagedSequentialStoryboard.shots.map(shot => shot.shotId)
          );
          if (storyAnimations.some(item =>
            !Number.isSafeInteger(item.shotId) ||
            item.shotId < 1 ||
            item.text.length > 42 ||
            !knownShotIds.has(item.shotId)
          )) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid per-shot story animation setting" });
          }
          for (const item of storyAnimations) {
            const parsed = marketplaceStoryAnimationSettingSchema.safeParse(item);
            if (!parsed.success) {
              throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid per-shot story animation setting" });
            }
            if (item.templateId) {
              if (!(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS as readonly string[]).includes(item.templateId)) {
                throw new TRPCError({ code: "BAD_REQUEST", message: "Unsupported story animation template" });
              }
              const template = (MOTION_TEMPLATE_REGISTRY as Record<string, (typeof MOTION_TEMPLATE_REGISTRY)[keyof typeof MOTION_TEMPLATE_REGISTRY]>)[item.templateId];
              try {
                template.paramsSchema.parse(item.templateParams ?? {});
              } catch {
                throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid story animation template parameters" });
              }
            }
          }
          const productOverlayShotIds = new Set<number>();
          for (const item of productVideoOverlays) {
            if (!knownShotIds.has(item.shotId) || productOverlayShotIds.has(item.shotId) || item.xPercent + item.widthPercent > 100 || item.yPercent + item.heightPercent > 100) {
              throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid per-shot product video overlay layout" });
            }
            productOverlayShotIds.add(item.shotId);
          }
          const next: StagedFinalRenderSettings = {
            subtitlePresetId:
              input.settings.subtitlePresetId?.trim() || current.subtitlePresetId,
            aiDisclosureEnabled:
              input.settings.aiDisclosureEnabled === undefined
                ? current.aiDisclosureEnabled
                : input.settings.aiDisclosureEnabled,
            silenceTrimEnabled:
              input.settings.silenceTrimEnabled === undefined
                ? current.silenceTrimEnabled
                : input.settings.silenceTrimEnabled,
            barcodeBlurEnabled:
              input.settings.barcodeBlurEnabled === undefined
                ? current.barcodeBlurEnabled
                : input.settings.barcodeBlurEnabled,
            // An explicitly-sent overlay with empty content/url means "turn it
            // off" — that is the only way the UI can clear one.
            overlayText:
              input.settings.overlayText === undefined
                ? current.overlayText
                : overlayTextContent
                  ? { ...input.settings.overlayText!, content: overlayTextContent }
                  : null,
            overlayImage:
              input.settings.overlayImage === undefined
                ? current.overlayImage
                : overlayImageUrl
                  ? { ...input.settings.overlayImage!, url: overlayImageUrl }
                  : null,
            productVideoOverlays,
            storyAnimations,
          };
          return {
            metadata: {
              ...metadata,
              stagedPipeline: {
                ...((metadata as any).stagedPipeline ?? {}),
                finalRenderSettings: next,
              },
            } as typeof metadata,
            planRevision: metadata.planReview.planRevision,
          };
        }
      });
    } catch (error) {
      const retryableOverlayConflict = metadataOnlyShotChange &&
        error instanceof TRPCError && error.code === "CONFLICT" &&
        error.message === "staged_state_drift";
      if (!retryableOverlayConflict || attempt >= 2) throw error;
    }
  }
  throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
}

export async function retryStagedAutoReviewFinalAssembly(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
}) {
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    mutate: computeRetryStagedAutoReviewFinalAssemblyMetadata,
  });
}

export async function retryStagedAutoReviewShot(input: {
  runId: string;
  shotId: number;
  stage: "image" | "video";
  // Retained for API back-compat with existing callers. Every retry now
  // auto-approves the replacement checkpoint unconditionally (auto-approve
  // is the run-wide policy for every non-story checkpoint — see
  // buildStagedCheckpoint's autoApprove param), so this flag's value no
  // longer changes behavior.
  autoApprove?: boolean;
  // The model currently selected in the UI at the moment the user clicks
  // retry. Without this, the replacement checkpoint silently inherits
  // whatever model the shot happened to be approved with on a PRIOR
  // revision — stale, and invisible to the user, since nothing in the
  // retry response shows which model will actually be used.
  model?: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
  /** Internal guard used only for bounded provider-failure retries. */
  automaticRetry?: { failedTaskId: string; attempt: number };
}) {
  const selectedModel =
    typeof input.model === "string" ? input.model.trim() : "";
  const result = await mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    targetShotIds: [input.shotId],
    mutate(metadata, operationId) {
      const shot = metadata.stagedSequentialStoryboard.shots.find(
        item => item.shotId === input.shotId
      );
      if (!shot)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_invalid_shot_contract",
        });
      // The client no longer disables the dispatch buttons on a
      // client-derived "does this shot have a prompt yet" check (2026-07-30
      // dead-button incident — a stale/mismatched client value silently
      // killed the button with no error). The server is now the single
      // authority: dispatching a shot that genuinely has no prompt yet fails
      // loudly here with a code the UI maps to plain Thai, instead of the
      // click doing nothing.
      const promptForStage =
        input.stage === "image"
          ? (shot as { imagePrompt?: string | null }).imagePrompt
          : (shot as { videoPrompt?: string | null }).videoPrompt;
      if (typeof promptForStage !== "string" || !promptForStage.trim()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            input.stage === "image"
              ? "staged_image_prompt_missing"
              : "staged_video_prompt_missing",
        });
      }
      const currentImagePrompt =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.shotId === input.shotId &&
            checkpoint.kind === "image_prompt" &&
            checkpoint.state !== "superseded"
        );
      const currentImageResult =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.shotId === input.shotId &&
            checkpoint.kind === "image_result" &&
            checkpoint.state !== "superseded"
        );
      const currentVideoPrompt =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.shotId === input.shotId &&
            checkpoint.kind === "video_prompt" &&
            checkpoint.state !== "superseded"
        );
      const currentVideoResult =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.shotId === input.shotId &&
            checkpoint.kind === "video_result" &&
            checkpoint.state !== "superseded"
        );
      const correctionRequired = (metadata as any).stagedPipeline
        ?.correctionRequired as Record<string, unknown> | null | undefined;
      const correctionStage = String(correctionRequired?.stageKey ?? "");
      const correctionShotId = Number(correctionRequired?.shotId);
      const providerCorrectionMatches =
        correctionShotId === input.shotId &&
        ((input.stage === "image" && correctionStage === "image_generation") ||
          (input.stage === "video" && correctionStage === "video_generation"));
      if (input.automaticRetry) {
        const stagedPipeline = record((metadata as any).stagedPipeline);
        const retryAttempts = record(stagedPipeline.imageAutoRetryAttempts);
        const priorAttempts = Number(retryAttempts[String(input.shotId)] ?? 0);
        const failedTaskId = stagedTextOrEmpty(
          stagedPipeline.tasks?.[`image:${input.shotId}`]?.taskId
        );
        const approvedDispatchCheckpoint =
          input.stage === "image" &&
          currentImagePrompt?.state === "approved" &&
          currentImagePrompt.approvedHash === currentImagePrompt.contentHash &&
          Number.isSafeInteger(
            currentImagePrompt.mediaDispatchIntent?.requestedByUserId
          ) &&
          Number(currentImagePrompt.mediaDispatchIntent?.requestedByUserId) > 0;
        if (
          input.stage !== "image" ||
          !providerCorrectionMatches ||
          failedTaskId !== input.automaticRetry.failedTaskId ||
          !approvedDispatchCheckpoint ||
          input.automaticRetry.attempt !== priorAttempts + 1 ||
          input.automaticRetry.attempt > STAGED_IMAGE_MAX_AUTO_RETRY_ATTEMPTS
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "staged_image_auto_retry_not_permitted",
          });
        }
      }
      const retryableCheckpointAvailable =
        input.stage === "image"
          ? isStagedCheckpointRetryable(currentImagePrompt) ||
            isStagedCheckpointRetryable(currentImageResult) ||
            (!currentImagePrompt && !currentImageResult)
          : (isStagedCheckpointRetryable(currentVideoPrompt) &&
              (!currentVideoResult ||
                currentVideoResult.state === "approved" ||
                isStagedCheckpointRetryable(currentVideoResult))) ||
            !currentVideoPrompt;
      if (!retryableCheckpointAvailable && !providerCorrectionMatches) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "checkpoint_not_retryable",
        });
      }
      const revision = shot.revision + 1;
      const kind = input.stage === "image" ? "image_prompt" : "video_prompt";
      const source = promptForStage.trim();
      if (input.stage === "video") {
        assertStagedVideoPromptImageReady({
          shotId: input.shotId, shot,
          checkpoints: metadata.stagedSequentialStoryboard.reviewCheckpoints,
        });
      }
      let next = metadata;
      for (const checkpoint of metadata.stagedSequentialStoryboard
        .reviewCheckpoints) {
        if (
          checkpoint.shotId === input.shotId &&
          (input.stage === "image" ||
            checkpoint.kind === "video_prompt" ||
            checkpoint.kind === "video_result") &&
          checkpoint.state !== "superseded"
        ) {
          next = replaceCheckpointState(
            next,
            checkpoint.checkpointId,
            "superseded"
          );
        }
      }
      if (!selectedModel) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `STAGED_${input.stage.toUpperCase()}_MODEL_REQUIRED`,
        });
      }
      const resolvedModel = selectedModel;
      const resolvedProvider = modelProvider(resolvedModel);
      const resolvedEstimatedCredits = modelCost(resolvedModel);
      // Every retry auto-approves unconditionally (see the `autoApprove`
      // field doc-comment above) — build the replacement already `approved`
      // via buildStagedCheckpoint's autoApprove param instead of building it
      // `awaiting` and then separately transitioning it.
      const replacement = buildStagedCheckpoint({
        checkpointId: `${kind}:${input.runId}:shot-${input.shotId}:r${revision}:retry-${operationId}`,
        kind,
        shotId: input.shotId,
        revision,
        contentHash:
          input.stage === "image"
            ? buildStagedImagePromptContentHash({
                revision,
                shotId: input.shotId,
                prompt: source,
                referenceManifestHash: requireStagedReferenceManifestHash(
                  metadata.stagedSequentialStoryboard.referenceManifestHash
                ),
              })
            : buildStagedVideoPromptContentHash({
                revision,
                shotId: input.shotId,
                prompt: source,
                imageArtifactHash: requireStagedImageArtifactHash(shot),
                productPreviewVideoId: typeof (shot as any).productPreviewVideoId === "string"
                  ? (shot as any).productPreviewVideoId
                  : null,
              }),
        model: resolvedModel,
        provider: resolvedProvider,
        estimatedCredits: resolvedEstimatedCredits,
        referenceManifestHash:
          metadata.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
        mediaDispatchIntent: {
          requestedByUserId: input.auth.userId,
        },
      });
      const stagedPipeline = record((next as any).stagedPipeline);
      const imageAutoRetryAttempts = {
        ...record(stagedPipeline.imageAutoRetryAttempts),
      };
      if (input.stage === "image") {
        if (input.automaticRetry) {
          imageAutoRetryAttempts[String(input.shotId)] =
            input.automaticRetry.attempt;
        } else {
          delete imageAutoRetryAttempts[String(input.shotId)];
        }
      }
      return {
        metadata: {
          ...next,
          stagedPipeline: {
            ...stagedPipeline,
            tasks: Object.fromEntries(
              Object.entries(
                (stagedPipeline.tasks ?? {}) as Record<string, unknown>
              ).filter(([key]) => key !== `${input.stage}:${input.shotId}`)
            ),
            imageAutoRetryAttempts,
          },
          stagedSequentialStoryboard: {
            ...next.stagedSequentialStoryboard,
            shots: next.stagedSequentialStoryboard.shots.map(item =>
              item.shotId === input.shotId
                ? {
                    ...item,
                    revision,
                    state:
                      input.stage === "image"
                        ? "image_prompt_awaiting"
                        : "video_prompt_awaiting",
                    ...(input.stage === "image"
                      ? {
                          imageArtifactHash: null,
                          imageArtifactUrl: null,
                          videoPrompt: null,
                          videoPromptHash: null,
                          videoArtifactHash: null,
                          videoArtifactUrl: null,
                        }
                      : {
                          videoArtifactHash: null,
                          videoArtifactUrl: null,
                        }),
                  }
                : item
            ),
            reviewCheckpoints: [
              ...next.stagedSequentialStoryboard.reviewCheckpoints,
              replacement,
            ],
          },
        },
        planRevision: metadata.planReview.planRevision,
      };
    },
  });

  // Every retry auto-approves unconditionally (see the `autoApprove` field
  // doc-comment above), so the follow-up advance is no longer conditional
  // either — wake the run so the newly-approved checkpoint gets dispatched
  // without waiting for the next poll.
  return result;
}

/**
 * Content hash for a manually-uploaded shot media file. `buildProductionStableHash`
 * is a generic deterministic hash of any JSON-serializable value — nothing
 * downstream re-derives or validates it against a provider taskId, only
 * checks equality against what's stored on the corresponding checkpoint —
 * so hashing a manual-upload-shaped payload here (instead of a provider
 * `{taskId, url}` pair, which doesn't exist for a manual upload) makes the
 * resulting checkpoint indistinguishable from an AI-generated one to every
 * downstream reader.
 */
export function buildStagedManualUploadContentHash(input: {
  runId: string;
  shotId: number;
  stage: "image" | "video";
  url: string;
  uploadedAt: string;
}): string {
  return buildProductionStableHash({
    source: "manual_upload",
    runId: input.runId,
    shotId: input.shotId,
    stage: input.stage,
    url: input.url,
    uploadedAt: input.uploadedAt,
  });
}

/**
 * Pure metadata transform for a manual shot-media upload — factored out of
 * `uploadStagedAutoReviewShotMedia` so it's directly unit-testable against
 * plain metadata fixtures without any DB mocking (mirrors this file's
 * existing `buildStagedSingleShotRefreshInputForTest` testability pattern).
 */
export function applyStagedAutoReviewShotMediaUpload(input: {
  metadata: ReturnType<typeof parseStagedMetadata>;
  runId: string;
  shotId: number;
  stage: "image" | "video";
  url: string;
  contentHash: string;
  userId: number;
  operationId: string;
}): {
  metadata: ReturnType<typeof parseStagedMetadata>;
  planRevision: number;
} {
  const {
    metadata,
    runId,
    shotId,
    stage,
    url,
    contentHash,
    userId,
    operationId,
  } = input;
  const shot = metadata.stagedSequentialStoryboard.shots.find(
    item => item.shotId === shotId
  );
  if (!shot)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "staged_invalid_shot_contract",
    });

  // A user-supplied video is a complete shot asset and their review decision.
  // It can be attached without a generated/approved image or prompt; the
  // product-fidelity and image-readiness gates remain on AI video generation.

  const revision = shot.revision + 1;

  // Supersede prior non-superseded checkpoints for this shot. Replacing an
  // image invalidates all shot media derived from it. Replacing a video only
  // supersedes the prior video result; the video prompt is independent of the
  // uploaded file and remains available as the approved prompt draft.
  let next = metadata;
  for (const checkpoint of metadata.stagedSequentialStoryboard
    .reviewCheckpoints) {
    if (
      checkpoint.shotId === shotId &&
      (stage === "image" || checkpoint.kind === "video_result") &&
      checkpoint.state !== "superseded"
    ) {
      next = replaceCheckpointState(
        next,
        checkpoint.checkpointId,
        "superseded"
      );
    }
  }

  // Delete stale in-flight provider task records so a background sweep
  // never lets a dead AI generation task silently overwrite this manual
  // upload once it eventually resolves (reconcileImageProvider /
  // reconcileVideoProvider only act when taskRecord(...)?.taskId is
  // truthy — deleting the key makes the sweep skip straight past). An
  // image replacement drops BOTH the image and video task keys (a new
  // image invalidates any video that was built against the old one); a
  // video replacement drops only the video task key.
  const tasksToDrop =
    stage === "image"
      ? new Set([`image:${shotId}`, `video:${shotId}`])
      : new Set([`video:${shotId}`]);
  const existingTasks = ((next as any).stagedPipeline?.tasks ?? {}) as Record<
    string,
    unknown
  >;

  const checkpointKind = stage === "image" ? "image_result" : "video_result";
  const checkpointIdPrefix =
    stage === "image" ? "image-result" : "video-result";
  const replacement = buildStagedCheckpoint({
    checkpointId: `${checkpointIdPrefix}:${runId}:shot-${shotId}:r${revision}:manual-${operationId}`,
    kind: checkpointKind,
    shotId,
    revision,
    contentHash,
    // Distinct sentinel model/provider values make a manual upload
    // trivially identifiable in checkpoint history/audit views, while
    // `estimatedCredits: 0` + never calling any creditService function
    // ensures this path never spends the user's credits — this is their
    // own media, not platform-generated.
    model: "manual_upload",
    provider: "manual_upload",
    estimatedCredits: 0,
    referenceManifestHash:
      metadata.stagedSequentialStoryboard.referenceManifestHash,
    autoApprove: { userId },
  });

  const invalidatedReviewCheckpoints =
    next.stagedSequentialStoryboard.reviewCheckpoints.map(checkpoint =>
      checkpoint.kind === "final_assembly" &&
      checkpoint.state !== "superseded"
        ? {
            ...checkpoint,
            state: "superseded" as const,
            rejectionReasonCode: "staged_shot_media_replaced",
          }
        : checkpoint
    );
  const updatedMetadata: ReturnType<typeof parseStagedMetadata> = {
    ...next,
    stagedPipeline: {
      ...(next as any).stagedPipeline,
      finalAssembly: null,
      tasks: Object.fromEntries(
        Object.entries(existingTasks).filter(([key]) => !tasksToDrop.has(key))
      ),
    },
    stagedSequentialStoryboard: {
      ...next.stagedSequentialStoryboard,
      shots: next.stagedSequentialStoryboard.shots.map(item =>
        item.shotId === shotId
          ? {
              ...item,
              revision,
              ...(stage === "image"
                ? {
                    // Mirrors reconcileImageProvider's post-completion
                    // shot state exactly, so a manually-uploaded image is
                    // indistinguishable from an AI-generated one to
                    // everything downstream. The 4 fields nulled here are
                    // copied precisely from retryStagedAutoReviewShot's
                    // image-retry cascade (imageArtifactHash/Url are
                    // deliberately NOT in this null list — they're set to
                    // the new upload below instead).
                    state: "image_result_approved",
                    imageArtifactHash: contentHash,
                    imageArtifactUrl: url,
                    videoPrompt: null,
                    videoPromptHash: null,
                    videoArtifactHash: null,
                    videoArtifactUrl: null,
                  }
                : {
                    // Mirrors reconcileVideoProvider's post-completion
                    // shot state exactly — "video_completed" is also what
                    // allShotsHave() gates final assembly on.
                    state: "video_completed",
                    videoArtifactHash: contentHash,
                    videoArtifactUrl: url,
                  }),
            }
          : item
      ),
      reviewCheckpoints: [...invalidatedReviewCheckpoints, replacement],
    },
  };
  return {
    metadata: clearStagedShotRenderRefs(updatedMetadata),
    planRevision: metadata.planReview.planRevision,
  };
}

/**
 * Lets a user manually upload a local image or video file to replace a
 * specific shot's image or video slot in the staged auto-review pipeline.
 * The result is indistinguishable from an AI-generated result to every
 * downstream reader (video-prompt compilation and final assembly both read
 * shot.imageArtifactHash/videoArtifactHash directly off the shot record; no
 * code path validates hash provenance) — see
 * `applyStagedAutoReviewShotMediaUpload` for the actual metadata transform.
 *
 * Never charges or reserves any credits: this is the user's own media, not
 * platform-generated. Do not add any creditService import/call to this
 * function or to `applyStagedAutoReviewShotMediaUpload`.
 */
export async function uploadStagedAutoReviewShotMedia(input: {
  runId: string;
  shotId: number;
  stage: "image" | "video";
  url: string;
  expectedStateDigest: string;
  expectedShotRevision?: number;
  expectedPlanRevision?: number;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
}) {
  const uploadedAt = new Date().toISOString();
  const contentHash = buildStagedManualUploadContentHash({
    runId: input.runId,
    shotId: input.shotId,
    stage: input.stage,
    url: input.url,
    uploadedAt,
  });

  const result = await mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    allowTerminalShotMediaUpload: true,
    ...(Number.isInteger(input.expectedShotRevision)
      ? {
          allowStateDrift: metadata =>
            metadata.stagedSequentialStoryboard.planRevision ===
              input.expectedPlanRevision &&
            metadata.stagedSequentialStoryboard.shots.find(
              shot => shot.shotId === input.shotId
            )?.revision === input.expectedShotRevision,
        }
      : {}),
    mutate(metadata, operationId) {
      return applyStagedAutoReviewShotMediaUpload({
        metadata,
        runId: input.runId,
        shotId: input.shotId,
        stage: input.stage,
        url: input.url,
        contentHash,
        userId: input.auth.userId,
        operationId,
      });
    },
  });

  // Wake the run so downstream stages continue immediately — same pattern
  // as retryStagedAutoReviewShot's background advance below — instead of
  // waiting for the outbox sweep/poll: a manually-uploaded image should
  // immediately let the run proceed to compiling a video prompt, and a
  // manually-uploaded video should immediately let the run proceed toward
  // final assembly, same as an AI-generated result would.
  return result;
}

export async function retryStagedAutoReviewAudioPlan(input: {
  runId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  auth: StagedCheckpointAuth;
}) {
  return mutateOwnedStagedMetadata({
    runId: input.runId,
    expectedStateDigest: input.expectedStateDigest,
    idempotencyKey: input.idempotencyKey,
    auth: input.auth,
    mutate(metadata) {
      const current =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.find(
          checkpoint =>
            checkpoint.kind === "audio_plan" &&
            checkpoint.state !== "superseded"
        );
      const audioPlan = (metadata as any).stagedPipeline?.audioPlan;
      if (!current || !audioPlan) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "staged_audio_plan_unavailable",
        });
      }
      const revision = current.revision + 1;
      const superseded =
        metadata.stagedSequentialStoryboard.reviewCheckpoints.map(checkpoint =>
          checkpoint.checkpointId === current.checkpointId
            ? {
                ...checkpoint,
                state: "superseded" as const,
                rejectionReasonCode: "staged_audio_retry",
              }
            : checkpoint
        );
      const replacement = buildStagedCheckpoint({
        checkpointId: `audio-plan:${input.runId}:r${revision}:retry`,
        kind: "audio_plan",
        revision,
        contentHash: buildProductionStableHash(audioPlan),
        model: current.approvedModel,
        provider: current.approvedProvider,
        estimatedCredits: current.estimatedCredits,
        referenceManifestHash:
          metadata.stagedSequentialStoryboard.referenceManifestHash,
        autoApprove: { userId: input.auth.userId },
      });
      return {
        metadata: {
          ...metadata,
          stagedPipeline: {
            ...(metadata as any).stagedPipeline,
            audioUrl: null,
            tasks: Object.fromEntries(
              Object.entries(
                ((metadata as any).stagedPipeline?.tasks ?? {}) as Record<
                  string,
                  unknown
                >
              ).filter(([key]) => key !== "audio:0")
            ),
          },
          stagedSequentialStoryboard: {
            ...metadata.stagedSequentialStoryboard,
            reviewCheckpoints: [...superseded, replacement],
          },
        },
        planRevision: metadata.planReview.planRevision,
      };
    },
  });
}

export function buildStagedApprovalExpectation(input: {
  revision: number;
  contentHash: string;
  model: string;
  provider: string;
  safetyVerdict: string;
  referenceManifestHash: string;
  estimatedCredits: number;
}): StagedCheckpointApprovalExpectationV1 {
  return input;
}

export async function approveStagedAutoReviewCheckpoint(input: {
  runId: string;
  checkpointId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  expected: StagedCheckpointApprovalExpectationV1;
  auth: StagedCheckpointAuth;
}) {
  const result = await mutateOwnedCheckpoint({
    ...input,
    mutation: buildCheckpointApprovalMutation({
      expected: input.expected,
      userId: input.auth.userId,
      approvedAt: new Date().toISOString(),
    }),
    // Reuse the existing worker advance job contract. The outbox worker only
    // claims the architecture-aware advance job family; a separate job type
    // would make a successful approval durable but never wake the run.
    jobType: "advance_run",
  });

  return result;
}

/**
 * Patch ONE shot's cast presence and/or per-shot look overrides
 * (`planning/marketplace-four-character-cast/plan.md` §6).
 *
 * Free and non-destructive: it only touches `castInShot`/`castLooks` on the
 * addressed shot inside `stagedSequentialStoryboard.shots`, leaving every other
 * field (and every other shot) byte-identical. Deliberately does NOT invalidate
 * the shot's prompt/artifact hashes — the user is telling us who is in the
 * frame, and the next prompt compile/dispatch reads these fields through
 * `resolveShotCastSelectionFromMetadata` on its own.
 */
export async function updateStagedAutoReviewShotCast(input: {
  runId: string;
  auth: StagedCheckpointAuth;
  shotId: number;
  castInShot?: string[];
  castLooks?: Record<
    string,
    {
      url: string;
      portraitAssetId?: string;
      vdCharacterId?: string;
      variantLabel?: string;
    }
  >;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const initialRun = await requireOwnedRun(db, input.runId, input.auth);
  const { run, persisted } = await ensureStagedRunMetadata(db, initialRun);
  if (!persisted) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_initializing",
    });
  }
  const baseRecord = record(run.metadataJson);
  const staged = record(baseRecord.stagedSequentialStoryboard);
  const shots = Array.isArray(staged.shots) ? (staged.shots as Array<any>) : [];
  const shotIndex = shots.findIndex(
    shot => Number(shot?.shotId) === Number(input.shotId)
  );
  if (shotIndex < 0) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Shot ${input.shotId} not found on run ${input.runId}`,
    });
  }

  const nextShots = shots.map((shot, index) => {
    if (index !== shotIndex) return shot;
    const next = { ...shot };
    if (input.castInShot) next.castInShot = input.castInShot;
    if (input.castLooks) {
      // An empty map CLEARS the overrides, so "switch back to the main look"
      // leaves no stale entry behind.
      if (Object.keys(input.castLooks).length === 0) delete next.castLooks;
      else next.castLooks = input.castLooks;
    }
    return next;
  });

  const nextRunMetadataJson = {
    ...baseRecord,
    stagedSequentialStoryboard: { ...staged, shots: nextShots },
  };

  await db
    .update(marketplaceAutoReviewRuns)
    .set({ metadataJson: nextRunMetadataJson, updatedAt: new Date() })
    .where(eq(marketplaceAutoReviewRuns.id, run.id));

  return { ok: true as const, shotId: input.shotId };
}

export async function updateStagedAutoReviewShotProductReferences(input: {
  runId: string;
  auth: StagedCheckpointAuth;
  shotId: number;
  productReferenceUrls: string[] | null;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const initialRun = await requireOwnedRun(db, input.runId, input.auth);
  const { run, persisted } = await ensureStagedRunMetadata(db, initialRun);
  if (!persisted) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_initializing",
    });
  }

  const baseRecord = record(run.metadataJson);
  const staged = record(baseRecord.stagedSequentialStoryboard);
  const shots = Array.isArray(staged.shots) ? (staged.shots as Array<any>) : [];
  const shotIndex = shots.findIndex(
    shot => Number(shot?.shotId) === Number(input.shotId)
  );
  if (shotIndex < 0) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Shot ${input.shotId} not found on run ${input.runId}`,
    });
  }

  let normalizedUrls: string[] | null = null;
  if (input.productReferenceUrls !== null) {
    const availableProductUrls = new Set(
      requireStagedReferenceManifest(baseRecord)
        .filter((item: any) =>
          item.role === "product" || item.role === "product_angle"
        )
        .map((item: any) => String(item.url ?? "").trim())
        .filter(Boolean)
    );
    normalizedUrls = [...new Set(input.productReferenceUrls.map(url => url.trim()))];
    if (
      normalizedUrls.length === 0 ||
      normalizedUrls.length > 5 ||
      normalizedUrls.some(url => !availableProductUrls.has(url))
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "STAGED_SHOT_PRODUCT_REFERENCES_INVALID",
      });
    }
  }

  const nextShots = shots.map((shot, index) => {
    if (index !== shotIndex) return shot;
    const next = { ...shot };
    if (normalizedUrls === null) delete next.productReferenceUrls;
    else next.productReferenceUrls = normalizedUrls;
    return next;
  });
  await db
    .update(marketplaceAutoReviewRuns)
    .set({
      metadataJson: {
        ...baseRecord,
        stagedSequentialStoryboard: { ...staged, shots: nextShots },
      },
      updatedAt: new Date(),
    })
    .where(eq(marketplaceAutoReviewRuns.id, run.id));

  return { ok: true as const, shotId: input.shotId };
}

export async function updateStagedAutoReviewShotProductPreviewVideo(input: {
  runId: string;
  auth: StagedCheckpointAuth;
  shotId: number;
  productPreviewVideoId: string | null;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  }
  const initialRun = await requireOwnedRun(db, input.runId, input.auth);
  const { run, persisted } = await ensureStagedRunMetadata(db, initialRun);
  if (!persisted) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "staged_metadata_initializing" });
  }

  const baseRecord = record(run.metadataJson);
  const staged = record(baseRecord.stagedSequentialStoryboard);
  const shots = Array.isArray(staged.shots) ? (staged.shots as Array<any>) : [];
  const shot = shots.find(candidate => Number(candidate?.shotId) === Number(input.shotId));
  if (!shot) {
    throw new TRPCError({ code: "NOT_FOUND", message: `Shot ${input.shotId} not found on run ${input.runId}` });
  }
  const nextVideoId = input.productPreviewVideoId?.trim() || null;
  const currentVideoId = typeof shot.productPreviewVideoId === "string"
    ? shot.productPreviewVideoId
    : null;
  if (nextVideoId === currentVideoId) return { ok: true as const, shotId: input.shotId };

  const stagedPipeline = record(baseRecord.stagedPipeline);
  const taskStatus = stagedTaskStatus(stagedPipeline, `video:${input.shotId}`);
  if (["pending", "processing", "submitted"].includes(taskStatus ?? "") ||
      record(stagedPipeline.autoContinuation).status === "running") {
    throw new TRPCError({ code: "CONFLICT", message: "staged_video_task_in_flight" });
  }

  if (nextVideoId) {
    const plan = record(stagedPipeline.plan) as unknown as StagedStoryArcPlan;
    const productName = stagedTextOrEmpty(plan.product?.productName);
    const planShot = Array.isArray(plan.shots)
      ? plan.shots.find(item => item.shotId === input.shotId)
      : undefined;
    if (!run.productId || !productName || !planShot || !isStagedProductVisibleInShot(planShot, productName, plan.contentMode)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "STAGED_PRODUCT_PREVIEW_VIDEO_NOT_AVAILABLE_FOR_SHOT" });
    }
    await resolveMarketplaceProductVideoForUse(nextVideoId, run.productId, input.auth);
  }

  const invalidatedCheckpoints = (Array.isArray(staged.reviewCheckpoints)
    ? staged.reviewCheckpoints
    : []).map((checkpoint: any) => {
      const invalidatedShotVideo =
        Number(checkpoint?.shotId) === input.shotId &&
        ["video_prompt", "video_result"].includes(String(checkpoint?.kind));
      const invalidatedFinal = checkpoint?.kind === "final_assembly";
      if ((invalidatedShotVideo || invalidatedFinal) && checkpoint?.state !== "superseded") {
        return {
          ...checkpoint,
          state: "superseded",
          rejectionReasonCode: invalidatedFinal
            ? "staged_shot_video_reference_changed"
            : "staged_product_preview_video_changed",
        };
      }
      return checkpoint;
    });
  const nextShots = shots.map(candidate => {
    if (Number(candidate?.shotId) !== input.shotId) return candidate;
    const next = { ...candidate, revision: Number(candidate.revision ?? 1) + 1 };
    if (nextVideoId) next.productPreviewVideoId = nextVideoId;
    else delete next.productPreviewVideoId;
    next.videoPrompt = null;
    next.videoPromptHash = null;
    next.videoArtifactHash = null;
    next.videoArtifactUrl = null;
    if (candidate.videoPrompt || candidate.videoArtifactHash || candidate.videoArtifactUrl) {
      next.state = "video_prompt_awaiting";
    }
    return next;
  });

  await db.update(marketplaceAutoReviewRuns).set({
    metadataJson: {
      ...baseRecord,
      stagedPipeline: {
        ...stagedPipeline,
        tasks: removeStagedTasksInvalidatedByPrompt(stagedPipeline, [
          { shotId: input.shotId, stage: "video" },
        ]),
        finalAssembly: null,
      },
      stagedSequentialStoryboard: {
        ...staged,
        shots: nextShots,
        reviewCheckpoints: invalidatedCheckpoints,
      },
    },
    updatedAt: new Date(),
  }).where(eq(marketplaceAutoReviewRuns.id, run.id));

  return { ok: true as const, shotId: input.shotId };
}

export function applyStagedReferenceManifestUpdate(
  baseRecord: Record<string, any>,
  metadata: ReturnType<typeof parseStagedMetadata>,
  updatedManifest: Array<{
    role: string;
    url: string;
    active: boolean;
    productBundle?: boolean;
  }>
) {
  // `castId`s are POSITIONAL over the character entries (`cast-1`..`cast-4`,
  // minted by `deriveStagedCastFromManifest`). So the moment the character
  // roster changes shape — someone added, removed, or reordered — every
  // per-shot `castInShot`/`castLooks` that referenced a position now points at
  // a DIFFERENT person. Dropping that per-shot state is the honest response:
  // stale presence would silently put the wrong character in a frame, and a
  // stale look would dress them in someone else's outfit
  // (`planning/marketplace-four-character-cast/plan.md`).
  const characterIdentity = (items: Array<{ role?: string; url?: string }>) =>
    items
      .filter(item => item.role === "character")
      .map(item => String(item.url ?? ""))
      .join("|");
  const previousManifest = Array.isArray(baseRecord.customReferenceManifest)
    ? (baseRecord.customReferenceManifest as Array<any>)
    : [];
  const rosterChanged =
    characterIdentity(previousManifest) !== characterIdentity(updatedManifest);

  const productReferences = (
    items: Array<{ role?: string; url?: string; active?: boolean; productBundle?: boolean }>
  ) =>
    items
      .filter(item => item?.role === "product" || item?.role === "product_angle")
      .flatMap(item =>
        item?.url?.trim() ? [{ role: item.role, url: item.url.trim(), bundle: item.productBundle === true }] : []
      );
  const availableProductUrls = new Set(
    productReferences(updatedManifest).map(item => item.url)
  );

  const staged = metadata.stagedSequentialStoryboard;
  return {
    ...baseRecord,
    customReferenceManifest: updatedManifest,
    stagedSequentialStoryboard: {
      ...record(baseRecord.stagedSequentialStoryboard),
      shots: staged.shots.map(shot => {
        const next = { ...shot };
        if (rosterChanged) {
          delete next.castInShot;
          delete next.castLooks;
        }
        if (Array.isArray(next.productReferenceUrls)) {
          next.productReferenceUrls = next.productReferenceUrls.filter(
            (url: unknown) => availableProductUrls.has(String(url ?? "").trim())
          );
          if (next.productReferenceUrls.length === 0) delete next.productReferenceUrls;
        }
        return next;
      }),
      reviewCheckpoints: staged.reviewCheckpoints,
    },
  };
}

export function assertStagedActiveProductReference(
  metadata: Record<string, any>,
  manifest: Array<{ role: string; active: boolean }>
) {
  const productless =
    metadata.productContextMode === "none" ||
    isMarketplaceAutoReviewNoProductId(metadata.productId);
  if (
    !productless &&
    !manifest.some(item => item.role !== "character" && item.active)
  ) {
    throw new Error("STAGED_ACTIVE_PRODUCT_REFERENCE_REQUIRED");
  }
}

export async function updateStagedAutoReviewReferenceManifest(input: {
  runId: string;
  auth: StagedCheckpointAuth;
  referenceManifest: Array<{
    index: number;
    url: string;
    role: string;
    label?: string;
    active: boolean;
    productBundle?: boolean;
    characterName?: string;
    characterRole?: MarketplaceCharacterCastRole;
    vdCharacterId?: string;
    vdBaseCharacterId?: string;
    variantLabel?: string;
    vdSeriesId?: string;
    portraitAssetId?: string;
    ageRange?: string | null;
    depictsMinor?: boolean;
    descriptor?: string;
  }>;
}) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable",
    });
  }
  const initialRun = await requireOwnedRun(db, input.runId, input.auth);
  const { run, metadata, persisted } = await ensureStagedRunMetadata(
    db,
    initialRun
  );
  if (!persisted) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "staged_metadata_initializing",
    });
  }

  const baseRecord = record(run.metadataJson);
  const updatedManifest = input.referenceManifest.map(item => ({
    index: item.index,
    url: item.url.trim(),
    role: item.role.trim(),
    label: item.label ? String(item.label).trim() : undefined,
    active: item.active,
    ...(item.role !== "character" && item.productBundle === true ? { productBundle: true } : {}),
    characterName: item.characterName
      ? String(item.characterName).trim()
      : undefined,
    characterRole: item.characterRole,
    vdCharacterId: item.vdCharacterId
      ? String(item.vdCharacterId).trim()
      : undefined,
    // Look identity — the family root and the look's own label. Dropping
    // these is what made per-shot look switching impossible before
    // `planning/marketplace-four-character-cast/plan.md` §4.
    vdBaseCharacterId: item.vdBaseCharacterId
      ? String(item.vdBaseCharacterId).trim()
      : undefined,
    variantLabel: item.variantLabel
      ? String(item.variantLabel).trim()
      : undefined,
    vdSeriesId: item.vdSeriesId ? String(item.vdSeriesId).trim() : undefined,
    portraitAssetId: item.portraitAssetId
      ? String(item.portraitAssetId).trim()
      : undefined,
    ageRange:
      item.ageRange === null
        ? null
        : item.ageRange
          ? String(item.ageRange).trim()
          : undefined,
    // Never coerced to a boolean: `undefined` means "not stated", which the
    // guardian/minor-safety resolver must keep treating conservatively.
    depictsMinor:
      typeof item.depictsMinor === "boolean" ? item.depictsMinor : undefined,
    descriptor: item.descriptor ? String(item.descriptor).trim() : undefined,
  }));
  if (updatedManifest.length === 0) {
    throw new Error("STAGED_REFERENCE_MANIFEST_REQUIRED");
  }
  if (updatedManifest.some(item => !item.url || !item.role)) {
    throw new Error("STAGED_REFERENCE_MANIFEST_ENTRY_INVALID");
  }
  assertStagedActiveProductReference(metadata, updatedManifest);
  if (
    new Set(updatedManifest.map(item => item.index)).size !==
    updatedManifest.length
  ) {
    throw new Error("STAGED_REFERENCE_MANIFEST_INDEX_DUPLICATE");
  }
  const characterCount = updatedManifest.filter(
    item => item.role === "character"
  ).length;
  if (characterCount > MARKETPLACE_CHARACTER_CAST_MAX) {
    throw new Error(
      `MARKETPLACE_CHARACTER_CAST_LIMIT_EXCEEDED:${MARKETPLACE_CHARACTER_CAST_MAX}`
    );
  }

  const urls = await stageMarketplaceInlineImageReferences(
    updatedManifest.map(item => item.url),
    {
      auditContext: {
        source: "marketplace_auto_review_staged",
        tenantId: requireStagedTenantId(input.auth.tenantId, run.tenantId),
        userId: run.userId,
      },
    },
    "managed"
  );
  const nextRunMetadataJson = applyStagedReferenceManifestUpdate(
    baseRecord,
    metadata,
    updatedManifest.map((item, index) => ({
      ...item,
      url: urls?.[index] ?? item.url,
    }))
  );

  const [updated] = await db
    .update(marketplaceAutoReviewRuns)
    .set({
      metadataJson: nextRunMetadataJson,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, run.id),
        eq(marketplaceAutoReviewRuns.updatedAt, run.updatedAt)
      )
    )
    .returning({ id: marketplaceAutoReviewRuns.id });
  if (!updated) {
    throw new TRPCError({ code: "CONFLICT", message: "staged_state_drift" });
  }

  return getStagedAutoReviewCheckpointState(input.runId, input.auth);
}

export async function rejectStagedAutoReviewCheckpoint(input: {
  runId: string;
  checkpointId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  reasonCode: string;
  auth: StagedCheckpointAuth;
}) {
  return mutateOwnedCheckpoint({
    ...input,
    mutation: { type: "reject", reasonCode: input.reasonCode },
    // A rejection is a durable state transition that may unblock a retry or
    // correction path. Use the same worker-recognized advance job family as
    // approval; an unknown outbox job type would leave the run parked forever.
    jobType: "advance_run",
  });
}

export async function acceptStagedAutoReviewImage(input: {
  runId: string;
  checkpointId: string;
  expectedStateDigest: string;
  idempotencyKey: string;
  expected: StagedCheckpointApprovalExpectationV1;
  auth: StagedCheckpointAuth;
}) {
  return approveStagedAutoReviewCheckpoint(input);
}
