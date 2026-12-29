import { buildProductionStableHash } from "../../shared/mediaProduction";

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
      ...(cleanText(latest.status)
        ? { status: cleanText(latest.status) }
        : {}),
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
    const nextHash = currentHash || (nextUrl === resultUrl ? recoveredHash : "");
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
    if (currentUrl && currentHash) return rawShot;

    changed = true;
    return {
      ...shot,
      imageArtifactUrl: nextUrl,
      ...(nextHash ? { imageArtifactHash: nextHash } : {}),
    };
  });

  if (!changed) return metadata;
  return {
    ...metadata,
    stagedSequentialStoryboard: {
      ...storyboard,
      shots: nextShots,
    },
    stagedPipeline: {
      ...stagedPipeline,
      tasks: nextTasks,
    },
  };
}
