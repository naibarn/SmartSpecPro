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
    if (
      !id ||
      taggedRunIds.length === 0 ||
      taggedRunIds.some(taggedRunId => taggedRunId !== runId) ||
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
