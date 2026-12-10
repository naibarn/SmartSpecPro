export type SocialGrowthAutomationBlockReason =
  | "disabled"
  | "action_not_permitted"
  | "action_not_open"
  | "product_unavailable"
  | "product_paused_or_excluded"
  | "existing_work"
  | "daily_limit_reached"
  | "cost_unknown"
  | "daily_budget_exceeded"
  | "plan_blocked";

export function socialGrowthAutomationRunOutcome(input: {
  runStatus: string;
  stageStatuses: string[];
  workerStatus: string | null;
  videoReadyForUser: boolean;
}): { outcome: "queued" | "prepared" | "attention"; code: string } {
  const terminalFailure = new Set([
    "failed",
    "paused_error",
    "cancelled",
    "canceled",
    "expired",
    "blocked",
    "error",
  ]);
  if (
    terminalFailure.has(input.runStatus) ||
    (input.workerStatus !== null && terminalFailure.has(input.workerStatus)) ||
    input.stageStatuses.some(status => terminalFailure.has(status))
  ) {
    return { outcome: "attention", code: "preparation_failed" };
  }
  if (input.videoReadyForUser) {
    return { outcome: "prepared", code: "video_ready" };
  }
  if (input.stageStatuses.includes("blocked_needs_user")) {
    return { outcome: "attention", code: "auto_review_user_action_required" };
  }
  return { outcome: "queued", code: "preparation_submitted" };
}

export function socialGrowthAutomationBlockReason(input: {
  enabled: boolean;
  prepareContent: boolean;
  actionType: string;
  actionState: string;
  productFound: boolean;
  productControlState: string;
  productRecommendation: string;
  existingWork: boolean;
  dailyPreparations: number;
  dailyCreditsUsed: number;
  estimatedCredits: number | null;
  maxPreparationsPerDay: number;
  maxEstimatedCreditsPerDay: number;
  planCanStart: boolean;
}): SocialGrowthAutomationBlockReason | null {
  if (!input.enabled) return "disabled";
  if (!input.prepareContent || input.actionType !== "create_content") return "action_not_permitted";
  if (!["recommended", "accepted", "overridden"].includes(input.actionState)) return "action_not_open";
  if (!input.productFound) return "product_unavailable";
  if (["paused", "excluded"].includes(input.productControlState) ||
      ["paused", "excluded"].includes(input.productRecommendation)) {
    return "product_paused_or_excluded";
  }
  if (input.existingWork || ["continue_existing_work", "continue_prepared_content"].includes(input.productRecommendation)) {
    return "existing_work";
  }
  if (!input.planCanStart) return "plan_blocked";
  if (input.dailyPreparations >= input.maxPreparationsPerDay) return "daily_limit_reached";
  if (input.estimatedCredits === null || !Number.isFinite(input.estimatedCredits) || input.estimatedCredits < 0) {
    return "cost_unknown";
  }
  if (input.dailyCreditsUsed + input.estimatedCredits > input.maxEstimatedCreditsPerDay) {
    return "daily_budget_exceeded";
  }
  return null;
}
