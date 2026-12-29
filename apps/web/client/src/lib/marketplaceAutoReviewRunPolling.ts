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

function text(...values: unknown[]): string {
  return (
    values
      .find(value => typeof value === "string" && value.trim())
      ?.toString()
      .trim() ?? ""
  );
}

export function isMarketplaceAutoReviewRunAwaitingUserInput(
  runValue: unknown
): boolean {
  const run = asRecord(runValue);
  if (text(run.status) === "blocked_needs_user") return true;

  const apiProjection = asRecord(run.apiProjection);
  const timeline = asRecord(run.timeline);
  const projectedTimeline = asRecord(apiProjection.timeline);
  const currentStage = text(
    run.currentStage,
    timeline.currentStage,
    projectedTimeline.currentStage
  );
  const stages = Array.isArray(run.stages) ? run.stages.map(asRecord) : [];
  const timelineItems = Array.isArray(timeline.items)
    ? timeline.items.map(asRecord)
    : Array.isArray(projectedTimeline.items)
      ? projectedTimeline.items.map(asRecord)
      : [];
  const currentStageRow = stages.find(
    stage => text(stage.stageKey) === currentStage
  );
  const currentTimelineItem = timelineItems.find(
    item => text(item.stageKey) === currentStage
  );
  const currentDetail = asRecord(
    currentStageRow?.outputJson?.statusDetail ?? currentTimelineItem?.detail
  );
  const runDetail = asRecord(
    run.statusDetail ??
      apiProjection.statusDetail ??
      timeline.statusDetail ??
      projectedTimeline.statusDetail
  );

  return (
    text(currentDetail.state) === "input_change_recheck_required" ||
    text(runDetail.state) === "input_change_recheck_required" ||
    (currentStage === "product_preflight" &&
      [
        text(currentStageRow?.status),
        text(currentTimelineItem?.status),
      ].some(status => ["blocked", "blocked_needs_user"].includes(status)))
  );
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
  if (
    status === "blocked_needs_user" ||
    isMarketplaceAutoReviewRunAwaitingUserInput(run)
  ) {
    return false;
  }
  if (!status || !TERMINAL_RUN_STATUSES.has(status)) return true;

  return (
    hasPendingSequentialImageEdit || hasPendingImageTaskRecovery(run)
  );
}
