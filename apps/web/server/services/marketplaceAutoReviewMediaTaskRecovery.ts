import { buildProductionStableHash } from "../../shared/mediaProduction";
import { buildStagedCheckpoint } from "./marketplaceAutoReviewStoryArcPlanner";

export type RecoveredMediaTaskRow = {
  id?: unknown;
  task_id?: unknown;
  media_type?: unknown;
  status?: unknown;
  model?: unknown;
  result_url?: unknown;
  created_at?: unknown;
  completed_at?: unknown;
  parameters?: unknown;
};

export type SocialPostImageRecoveryCandidate = {
  taskId: string;
  unitId: string;
  variant: SocialPostImageVariant;
  resultUrl: string;
  status: "completed";
};

export type DurableSocialPostImageRecovery =
  SocialPostImageRecoveryCandidate & {
    storageKey: string;
  };

const SOCIAL_POST_IMAGE_VARIANTS = [
  "caption_source",
  "character_reference",
  "product_reference",
  "carousel_1",
  "carousel_2",
  "carousel_3",
  "carousel_4",
  "carousel_5",
  "carousel_6",
] as const;
type SocialPostImageVariant = (typeof SOCIAL_POST_IMAGE_VARIANTS)[number];
const SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE =
  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE";

const RECOVERABLE_IMAGE_TASK_STATUSES = new Set([
  "queued",
  "pending",
  "submitted",
  "processing",
  "running",
  "waiting_provider",
  "completed",
  "failed",
  "cancelled",
  "canceled",
]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function timestampText(value: unknown): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  return cleanText(value);
}

function taskExtraParams(parameters: unknown): Record<string, unknown> {
  const record = asRecord(parameters);
  return {
    ...record,
    ...asRecord(record.extra_params),
    ...asRecord(record.extraParams),
  };
}

function taskTaggedRunIds(parameters: unknown): string[] {
  const record = asRecord(parameters);
  return [
    cleanText(record.__auto_review_run_id),
    cleanText(asRecord(record.extra_params).__auto_review_run_id),
    cleanText(asRecord(record.extraParams).__auto_review_run_id),
  ].filter(Boolean);
}

function taskTaggedUnitIds(parameters: unknown): string[] {
  const record = asRecord(parameters);
  return [
    cleanText(record.__unit_id),
    cleanText(asRecord(record.extra_params).__unit_id),
    cleanText(asRecord(record.extraParams).__unit_id),
  ].filter(Boolean);
}

export function recoverMarketplaceAutoReviewImageTaskRefs(
  runId: string,
  rows: RecoveredMediaTaskRow[]
): Array<Record<string, unknown>> {
  return rows.flatMap(row => {
    const id = cleanText(row.id);
    const resultUrl = cleanText(row.result_url);
    const status = cleanText(row.status).toLowerCase();
    const parameters = taskExtraParams(row.parameters);
    const taggedRunIds = taskTaggedRunIds(row.parameters);
    const taggedUnitIds = taskTaggedUnitIds(row.parameters);
    if (
      !id ||
      taggedRunIds.length === 0 ||
      taggedRunIds.some(taggedRunId => taggedRunId !== runId) ||
      new Set(taggedUnitIds).size > 1 ||
      cleanText(row.media_type) !== "image" ||
      !RECOVERABLE_IMAGE_TASK_STATUSES.has(status) ||
      (status === "completed" && !resultUrl)
    ) {
      return [];
    }

    const attemptValue = Number(parameters.__attempt);
    const attempt =
      Number.isInteger(attemptValue) && attemptValue > 0 ? attemptValue : 1;
    const unitId = cleanText(parameters.__unit_id) || `recovered-image-${id}`;
    const providerTaskId = cleanText(row.task_id);

    return [
      {
        unitId,
        mediaType: "image",
        stageKey: "image_generation",
        role: cleanText(parameters.__role) || "recovered_image",
        attempt,
        taskId: id,
        ...(providerTaskId ? { providerTaskId } : {}),
        model: cleanText(row.model),
        status,
        ...(resultUrl ? { resultUrl } : {}),
        ...(timestampText(row.created_at)
          ? { submittedAt: timestampText(row.created_at) }
          : {}),
        ...(timestampText(row.completed_at)
          ? { completedAt: timestampText(row.completed_at) }
          : {}),
        recoveredFromMediaTasks: true,
      },
    ];
  });
}

export function mergeMarketplaceAutoReviewImageTaskRefs(
  existing: unknown,
  recovered: Array<Record<string, unknown>>
): unknown[] {
  const existingRefs = Array.isArray(existing) ? existing : [];
  const recoveredByTaskId = new Map(
    recovered
      .map(ref => [cleanText(ref.taskId), ref] as const)
      .filter(([taskId]) => Boolean(taskId))
  );
  const mergedTaskIds = new Set<string>();
  const mergedExisting = existingRefs.map(item => {
    const current = asRecord(item);
    const taskId = cleanText(current.taskId);
    const latest = recoveredByTaskId.get(taskId);
    if (!taskId || !latest) return item;
    mergedTaskIds.add(taskId);
    return {
      ...current,
      ...(cleanText(latest.status) ? { status: cleanText(latest.status) } : {}),
      ...(cleanText(latest.resultUrl)
        ? { resultUrl: cleanText(latest.resultUrl) }
        : {}),
      ...(cleanText(latest.providerTaskId) && !cleanText(current.providerTaskId)
        ? { providerTaskId: cleanText(latest.providerTaskId) }
        : {}),
      ...(cleanText(latest.completedAt)
        ? { completedAt: cleanText(latest.completedAt) }
        : {}),
      ...(latest.recoveredFromMediaTasks === true
        ? { recoveredFromMediaTasks: true }
        : {}),
    };
  });
  return [
    ...mergedExisting,
    ...recovered.filter(ref => {
      const taskId = cleanText(ref.taskId);
      if (!taskId || mergedTaskIds.has(taskId)) return false;
      mergedTaskIds.add(taskId);
      return true;
    }),
  ];
}

/**
 * Restores staged shot image fields only when the shot's persisted task ID
 * matches the completed Media History row. A run ID alone is not enough here:
 * retries and parallel tabs can produce several images with the same shape.
 */
export function recoverMarketplaceAutoReviewStagedShotImages(
  metadataValue: unknown,
  recoveredRefs: Array<Record<string, unknown>>
): Record<string, unknown> {
  const metadata = asRecord(metadataValue);
  if (metadata.planningArchitecture !== "staged_two_skill_v2") return metadata;

  const storyboard = asRecord(metadata.stagedSequentialStoryboard);
  const rawShots = Array.isArray(storyboard.shots) ? storyboard.shots : [];
  const rawCheckpoints = Array.isArray(storyboard.reviewCheckpoints)
    ? storyboard.reviewCheckpoints
    : [];
  const stagedPipeline = asRecord(metadata.stagedPipeline);
  const taskRecords = asRecord(stagedPipeline.tasks);
  if (rawShots.length === 0) return metadata;

  const recoveredByTaskId = new Map(
    recoveredRefs
      .map(ref => [cleanText(ref.taskId), ref] as const)
      .filter(([taskId]) => Boolean(taskId))
  );
  let changed = false;
  const nextTasks = { ...taskRecords };
  const nextCheckpoints = [...rawCheckpoints];
  const nextShots = rawShots.map(rawShot => {
    const shot = asRecord(rawShot);
    const shotId = Number(shot.shotId);
    if (!Number.isSafeInteger(shotId) || shotId <= 0) return rawShot;

    const taskKey = `image:${shotId}`;
    const currentTask = asRecord(taskRecords[taskKey]);
    const taskId = cleanText(currentTask.taskId);
    if (!taskId) return rawShot;

    const recovered = recoveredByTaskId.get(taskId);
    const resultUrl = cleanText(recovered?.resultUrl);
    if (
      !recovered ||
      cleanText(recovered.unitId) !== `staged-shot-${shotId}` ||
      cleanText(recovered.status).toLowerCase() !== "completed" ||
      !resultUrl
    ) {
      return rawShot;
    }

    const currentUrl = cleanText(shot.imageArtifactUrl);
    const currentHash = cleanText(shot.imageArtifactHash);
    const recoveredHash = buildProductionStableHash({ taskId, url: resultUrl });
    const nextUrl = currentUrl || resultUrl;
    const nextHash =
      currentHash || (nextUrl === resultUrl ? recoveredHash : "");
    const currentStatus = cleanText(currentTask.status).toLowerCase();
    const recoveredAt = cleanText(recovered.completedAt);

    if (
      currentStatus !== "completed" ||
      cleanText(currentTask.resultUrl) !== resultUrl
    ) {
      nextTasks[taskKey] = {
        ...currentTask,
        status: "completed",
        resultUrl,
        ...(recoveredAt ? { completedAt: recoveredAt } : {}),
      };
      changed = true;
    }
    let nextShot = shot;
    if (!currentUrl || !currentHash) {
      changed = true;
      nextShot = {
        ...shot,
        imageArtifactUrl: nextUrl,
        ...(nextHash ? { imageArtifactHash: nextHash } : {}),
      };
    }

    // A recovered artifact can fill a missing result checkpoint only when it
    // still matches the exact approved prompt and reference set. Never
    // replace an active result checkpoint: that may represent a user's
    // rejection or an explicit review decision.
    const imageResultCheckpoints = rawCheckpoints
      .map(asRecord)
      .filter(
        checkpoint =>
          checkpoint.kind === "image_result" &&
          Number(checkpoint.shotId) === shotId
      );
    const hasActiveImageResult = imageResultCheckpoints.some(
      checkpoint => checkpoint.state !== "superseded"
    );
    const promptCheckpoint = rawCheckpoints
      .map(asRecord)
      .filter(
        checkpoint =>
          checkpoint.kind === "image_prompt" &&
          Number(checkpoint.shotId) === shotId &&
          checkpoint.state === "approved"
      )
      .sort((a, b) => Number(b.revision) - Number(a.revision))[0];
    const referenceManifestHash = cleanText(storyboard.referenceManifestHash);
    const model = cleanText(promptCheckpoint?.approvedModel);
    const provider = cleanText(promptCheckpoint?.approvedProvider);
    const promptMatches = Boolean(
      promptCheckpoint &&
      cleanText(promptCheckpoint.contentHash) &&
      cleanText(promptCheckpoint.contentHash) ===
        cleanText(shot.imagePromptHash) &&
      promptCheckpoint.approvedHash === promptCheckpoint.contentHash &&
      promptCheckpoint.approvedSafetyVerdict === "passed" &&
      referenceManifestHash &&
      promptCheckpoint.approvedReferenceManifestHash ===
        referenceManifestHash &&
      model &&
      provider &&
      (!cleanText(recovered.model) || cleanText(recovered.model) === model)
    );
    const artifactMatches = nextUrl === resultUrl && nextHash === recoveredHash;
    if (
      !hasActiveImageResult &&
      promptMatches &&
      artifactMatches &&
      ["image_prompt_awaiting", "image_result_awaiting"].includes(
        cleanText(shot.state)
      )
    ) {
      const latestResultRevision = imageResultCheckpoints.reduce(
        (highest, checkpoint) =>
          Math.max(highest, Number(checkpoint.revision) || 0),
        0
      );
      const revision = Math.max(
        1,
        Number(storyboard.planRevision) || 1,
        latestResultRevision + 1
      );
      nextCheckpoints.push(
        buildStagedCheckpoint({
          checkpointId: `image-result:recovered:${taskId}:shot-${shotId}:r${revision}`,
          kind: "image_result",
          shotId,
          revision,
          contentHash: recoveredHash,
          model,
          provider,
          estimatedCredits: 0,
          referenceManifestHash,
        })
      );
      nextShot = { ...nextShot, state: "image_result_awaiting" };
      changed = true;
    }
    return changed ? nextShot : rawShot;
  });

  if (!changed) return metadata;
  return {
    ...metadata,
    stagedSequentialStoryboard: {
      ...storyboard,
      shots: nextShots,
      reviewCheckpoints: nextCheckpoints,
    },
    stagedPipeline: {
      ...stagedPipeline,
      tasks: nextTasks,
    },
  };
}

function stagedSocialPostImageEntries(metadataValue: unknown) {
  const metadata = asRecord(metadataValue);
  const stagedPipeline = asRecord(metadata.stagedPipeline);
  const socialCaption = asRecord(stagedPipeline.socialCaption);
  const postImages = asRecord(socialCaption.postImages);
  const batchId = cleanText(postImages.batchId);
  const variants = asRecord(postImages.variants);
  return {
    metadata,
    stagedPipeline,
    socialCaption,
    postImages,
    batchId,
    variants,
    isStaged: metadata.planningArchitecture === "staged_two_skill_v2",
  };
}

function isSocialPostImageAwaitingBrandReview(entry: Record<string, unknown>) {
  const status = cleanText(entry.status).toLowerCase();
  const failureCode =
    cleanText(entry.errorCode) || cleanText(entry.lastFailureCode);
  return (
    (status === "failed" || status === "review_required") &&
    failureCode === SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE &&
    cleanText(entry.failureStage) === "brand_review" &&
    entry.brandReviewPassed !== true &&
    !cleanText(entry.imageStorageKey) &&
    Boolean(cleanText(entry.taskId))
  );
}

/**
 * Returns only media task IDs still linked to a post-image variant that made
 * it through provider generation but could not complete brand review. The
 * task IDs are used to bound the Media History lookup; run/variant labels
 * alone are not sufficient when tabs create similar outputs concurrently.
 */
export function getMarketplaceAutoReviewSocialPostImageRecoveryTaskIds(
  metadataValue: unknown
): string[] {
  const { batchId, variants, isStaged } =
    stagedSocialPostImageEntries(metadataValue);
  if (!isStaged || !batchId) return [];
  return SOCIAL_POST_IMAGE_VARIANTS.flatMap(variant => {
    const entry = asRecord(variants[variant]);
    return isSocialPostImageAwaitingBrandReview(entry)
      ? [cleanText(entry.taskId)]
      : [];
  });
}

export function findMarketplaceAutoReviewSocialPostImageRecoveryCandidates(
  metadataValue: unknown,
  recoveredRefs: Array<Record<string, unknown>>
): SocialPostImageRecoveryCandidate[] {
  const { batchId, variants, isStaged } =
    stagedSocialPostImageEntries(metadataValue);
  if (!isStaged || !batchId) return [];
  const recoveredByTaskId = new Map(
    recoveredRefs
      .map(ref => [cleanText(ref.taskId), ref] as const)
      .filter(([taskId]) => Boolean(taskId))
  );
  return SOCIAL_POST_IMAGE_VARIANTS.flatMap(variant => {
    const entry = asRecord(variants[variant]);
    if (!isSocialPostImageAwaitingBrandReview(entry)) return [];
    const taskId = cleanText(entry.taskId);
    const unitId = `social-post-${batchId}-${variant}`;
    const recovered = recoveredByTaskId.get(taskId);
    const resultUrl = cleanText(recovered?.resultUrl);
    if (
      !recovered ||
      cleanText(recovered.unitId) !== unitId ||
      cleanText(recovered.status).toLowerCase() !== "completed" ||
      !resultUrl
    ) {
      return [];
    }
    return [{ taskId, unitId, variant, resultUrl, status: "completed" }];
  });
}

/**
 * Stores recovered results as previews that still require brand review.
 * Re-checks the original task ID and failure state before changing metadata,
 * so a retry started in another tab cannot receive a stale task's image.
 */
export function applyMarketplaceAutoReviewSocialPostImageRecovery(
  metadataValue: unknown,
  recovered: DurableSocialPostImageRecovery[]
): Record<string, unknown> {
  const {
    metadata,
    stagedPipeline,
    socialCaption,
    postImages,
    batchId,
    variants,
    isStaged,
  } = stagedSocialPostImageEntries(metadataValue);
  if (!isStaged || !batchId || recovered.length === 0) return metadata;

  let changed = false;
  const nextVariants = { ...variants };
  for (const item of recovered) {
    const variant = SOCIAL_POST_IMAGE_VARIANTS.find(
      candidate => candidate === item.variant
    );
    const entry = variant ? asRecord(variants[variant]) : {};
    const storageKey = cleanText(item.storageKey).replace(/^\/+/, "");
    if (
      !variant ||
      item.unitId !== `social-post-${batchId}-${variant}` ||
      item.status !== "completed" ||
      cleanText(entry.taskId) !== item.taskId ||
      !isSocialPostImageAwaitingBrandReview(entry) ||
      !storageKey.startsWith("marketplace-auto-review/") ||
      storageKey.split("/").some(segment => segment === ".." || !segment)
    ) {
      continue;
    }
    nextVariants[variant] = {
      ...entry,
      status: "review_required",
      progress: 100,
      imageStorageKey: storageKey,
      brandReviewPassed: false,
      recoveredFromMediaTasks: true,
    };
    changed = true;
  }

  if (!changed) return metadata;
  return {
    ...metadata,
    stagedPipeline: {
      ...stagedPipeline,
      socialCaption: {
        ...socialCaption,
        postImages: {
          ...postImages,
          status: "review_required",
          updatedAt: new Date().toISOString(),
          variants: nextVariants,
        },
      },
    },
  };
}
