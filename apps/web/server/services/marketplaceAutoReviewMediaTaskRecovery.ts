export type RecoveredMediaTaskRow = {
  id?: unknown;
  task_id?: unknown;
  media_type?: unknown;
  status?: unknown;
  model?: unknown;
  result_url?: unknown;
  parameters?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function taskExtraParams(parameters: unknown): Record<string, unknown> {
  const record = asRecord(parameters);
  return asRecord(record.extra_params ?? record.extraParams ?? record);
}

export function recoverMarketplaceAutoReviewImageTaskRefs(
  runId: string,
  rows: RecoveredMediaTaskRow[]
): Array<Record<string, unknown>> {
  return rows.flatMap(row => {
    const id = cleanText(row.id);
    const resultUrl = cleanText(row.result_url);
    const parameters = taskExtraParams(row.parameters);
    const taggedRunId = cleanText(parameters.__auto_review_run_id);
    if (
      !id ||
      taggedRunId !== runId ||
      cleanText(row.media_type) !== "image" ||
      cleanText(row.status) !== "completed" ||
      !resultUrl
    ) {
      return [];
    }

    const attemptValue = Number(parameters.__attempt);
    const attempt = Number.isInteger(attemptValue) && attemptValue > 0
      ? attemptValue
      : 1;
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
        status: "completed",
        resultUrl,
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
  const taskIds = new Set(
    existingRefs
      .map(item => cleanText(asRecord(item).taskId))
      .filter(Boolean)
  );
  return [
    ...existingRefs,
    ...recovered.filter(ref => {
      const taskId = cleanText(ref.taskId);
      if (!taskId || taskIds.has(taskId)) return false;
      taskIds.add(taskId);
      return true;
    }),
  ];
}
