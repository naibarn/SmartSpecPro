const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "cancelled"]);
const TERMINAL_IMAGE_TASK_STATUSES = new Set([
  "completed",
  "failed",
  "cancelled",
  "canceled",
]);

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hasPendingImageTaskRecovery(run: Record<string, any>): boolean {
  const metadata = asRecord(run.metadataJson);
  const imageTasks = Array.isArray(metadata.directImageTasks)
    ? metadata.directImageTasks.map(asRecord)
    : [];
  if (
    imageTasks.some(
      task =>
        text(task.status) &&
        !TERMINAL_IMAGE_TASK_STATUSES.has(text(task.status).toLowerCase())
    )
  ) {
    return true;
  }

  const imageStage = (Array.isArray(run.stages) ? run.stages : [])
    .map(asRecord)
    .find(stage => text(stage.stageKey) === "image_generation");
  const imageStageOutput = asRecord(imageStage?.outputJson);
  const providerStillPending =
    text(imageStage?.status) === "waiting_provider" ||
    imageStageOutput.taskPending === true;

  // A terminal parent run can still have an image task in flight. The
  // getAutoReviewRun endpoint recovers tasks by this run's exact ID. Keep the
  // query alive until that endpoint returns a linked task or the task settles.
  return providerStillPending && imageTasks.length === 0;
}

export function matchesMarketplaceAutoReviewRunId(
  requestedRunId: string,
  candidate: unknown
): boolean {
  const requested = text(requestedRunId);
  return Boolean(requested) && text(asRecord(candidate).id) === requested;
}

export function shouldPollMarketplaceAutoReviewRun(
  runValue: unknown,
  queryStatus: unknown = "success",
  hasPendingSequentialImageEdit = false
): boolean {
  if (queryStatus === "error") return true;

  const run = asRecord(runValue);
  const status = text(run.status).toLowerCase();
  if (!status || !TERMINAL_RUN_STATUSES.has(status)) return true;

  return (
    hasPendingSequentialImageEdit || hasPendingImageTaskRecovery(run)
  );
}
