import { describe, expect, it } from "vitest";

import { socialGrowthAutomationSettingsSchema } from "../../../shared/socialGrowth";
import {
  socialGrowthAutomationBlockReason,
  socialGrowthAutomationRunOutcome,
} from "./automationPolicy";

const allowed = {
  enabled: true,
  prepareContent: true,
  actionType: "create_content",
  actionState: "recommended",
  productFound: true,
  productControlState: "active",
  productRecommendation: "try_new_product",
  existingWork: false,
  dailyPreparations: 0,
  dailyCreditsUsed: 0,
  estimatedCredits: 24,
  maxPreparationsPerDay: 1,
  maxEstimatedCreditsPerDay: 80,
  planCanStart: true,
};

describe("Social Growth automation policy", () => {
  it("keeps automation off and budgetless by default; enabled settings require explicit scope and limits", () => {
    expect(socialGrowthAutomationSettingsSchema.safeParse({
      pageId: 12,
      enabled: false,
      prepareContent: false,
      maxPreparationsPerDay: 0,
      maxEstimatedCreditsPerDay: 0,
    }).success).toBe(true);
    expect(socialGrowthAutomationSettingsSchema.safeParse({
      pageId: 12,
      enabled: true,
      prepareContent: true,
      maxPreparationsPerDay: 1,
      maxEstimatedCreditsPerDay: 80,
    }).success).toBe(true);
    expect(socialGrowthAutomationSettingsSchema.safeParse({
      pageId: 12,
      enabled: true,
      prepareContent: true,
      maxPreparationsPerDay: 0,
      maxEstimatedCreditsPerDay: 0,
    }).success).toBe(false);
  });

  it("only prepares within enabled scope and respects exclusions, existing work, daily caps, and unknown cost", () => {
    expect(socialGrowthAutomationBlockReason(allowed)).toBeNull();
    expect(socialGrowthAutomationBlockReason({ ...allowed, enabled: false })).toBe("disabled");
    expect(socialGrowthAutomationBlockReason({ ...allowed, productControlState: "excluded" })).toBe("product_paused_or_excluded");
    expect(socialGrowthAutomationBlockReason({ ...allowed, existingWork: true })).toBe("existing_work");
    expect(socialGrowthAutomationBlockReason({ ...allowed, dailyPreparations: 1 })).toBe("daily_limit_reached");
    expect(socialGrowthAutomationBlockReason({ ...allowed, estimatedCredits: null })).toBe("cost_unknown");
    expect(socialGrowthAutomationBlockReason({ ...allowed, dailyCreditsUsed: 70 })).toBe("daily_budget_exceeded");
  });

  it("reports failures from run, stage, or worker state and marks only user-ready content as prepared", () => {
    expect(socialGrowthAutomationRunOutcome({
      runStatus: "running",
      stageStatuses: ["completed", "failed"],
      workerStatus: "running",
      videoReadyForUser: false,
    })).toEqual({ outcome: "attention", code: "preparation_failed" });
    expect(socialGrowthAutomationRunOutcome({
      runStatus: "processing",
      stageStatuses: ["completed"],
      workerStatus: "failed",
      videoReadyForUser: false,
    })).toEqual({ outcome: "attention", code: "preparation_failed" });
    expect(socialGrowthAutomationRunOutcome({
      runStatus: "running",
      stageStatuses: ["completed"],
      workerStatus: "running",
      videoReadyForUser: true,
    })).toEqual({ outcome: "prepared", code: "video_ready" });
    expect(socialGrowthAutomationRunOutcome({
      runStatus: "running",
      stageStatuses: ["blocked_needs_user"],
      workerStatus: "waiting_external",
      videoReadyForUser: false,
    })).toEqual({ outcome: "attention", code: "auto_review_user_action_required" });
    expect(socialGrowthAutomationRunOutcome({
      runStatus: "running",
      stageStatuses: ["completed"],
      workerStatus: "running",
      videoReadyForUser: false,
    })).toEqual({ outcome: "queued", code: "preparation_submitted" });
  });
});
