import { describe, expect, it } from "vitest";
import {
  isMarketplaceAutoReviewRunAwaitingUserInput,
  matchesMarketplaceAutoReviewRunId,
  shouldPollMarketplaceAutoReviewRun,
} from "./marketplaceAutoReviewRunPolling";

describe("Marketplace Auto Review run polling", () => {
  it("keeps polling a terminal run while its image provider task is unresolved", () => {
    const run = {
      id: "run-a",
      status: "completed",
      stages: [
        {
          stageKey: "image_generation",
          status: "waiting_provider",
          outputJson: { taskPending: true },
        },
      ],
      metadataJson: { directImageTasks: [] },
    };

    expect(shouldPollMarketplaceAutoReviewRun(run)).toBe(true);
  });

  it("keeps polling while a recovered image task is processing", () => {
    const run = {
      id: "run-a",
      status: "completed",
      metadataJson: {
        directImageTasks: [{ taskId: "task-a", status: "processing" }],
      },
    };

    expect(shouldPollMarketplaceAutoReviewRun(run)).toBe(true);
  });

  it("stops polling after all linked image tasks have terminal results", () => {
    const run = {
      id: "run-a",
      status: "completed",
      stages: [
        {
          stageKey: "image_generation",
          status: "waiting_provider",
          outputJson: { taskPending: true },
        },
      ],
      metadataJson: {
        directImageTasks: [
          {
            taskId: "task-a",
            status: "completed",
            resultUrl: "/api/storage/files/image-a.png",
          },
          { taskId: "task-b", status: "failed" },
        ],
      },
    };

    expect(shouldPollMarketplaceAutoReviewRun(run)).toBe(false);
  });

  it("keeps each tab bound to the run id in its route", () => {
    expect(
      matchesMarketplaceAutoReviewRunId("run-a", { id: "run-a" })
    ).toBe(true);
    expect(
      matchesMarketplaceAutoReviewRunId("run-b", { id: "run-a" })
    ).toBe(false);
  });

  it("treats an input-change block as waiting for the user and stops polling", () => {
    const run = {
      id: "run-blocked",
      status: "running",
      currentStage: "product_preflight",
      statusDetail: {
        state: "input_change_recheck_required",
        severity: "blocked",
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    expect(isMarketplaceAutoReviewRunAwaitingUserInput(run)).toBe(true);
    expect(shouldPollMarketplaceAutoReviewRun(run)).toBe(false);
  });

  it("does not resume polling a run persisted as user-blocked", () => {
    expect(
      shouldPollMarketplaceAutoReviewRun({
        id: "run-blocked",
        status: "blocked_needs_user",
      })
    ).toBe(false);
  });

  it("continues polling after a transient read error", () => {
    expect(shouldPollMarketplaceAutoReviewRun(undefined, "error")).toBe(true);
  });
});
