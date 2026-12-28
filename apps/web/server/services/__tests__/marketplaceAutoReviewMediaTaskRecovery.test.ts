import { describe, expect, it } from "vitest";
import {
  mergeMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewImageTaskRefs,
} from "../marketplaceAutoReviewMediaTaskRecovery";

describe("Marketplace Auto Review media task recovery", () => {
  it("recovers only completed image results tagged to the requested run", () => {
    const refs = recoverMarketplaceAutoReviewImageTaskRefs("run-1", [
      {
        id: "task-1",
        task_id: "provider-1",
        media_type: "image",
        status: "completed",
        model: "google-banana-3",
        result_url: "https://media.example/image.png",
        parameters: {
          extra_params: {
            __auto_review_run_id: "run-1",
            __unit_id: "staged-shot-1",
            __attempt: 2,
          },
        },
      },
      {
        id: "task-other-run",
        media_type: "image",
        status: "completed",
        result_url: "https://media.example/other.png",
        parameters: { __auto_review_run_id: "run-2" },
      },
      {
        id: "task-pending",
        media_type: "image",
        status: "processing",
        result_url: null,
        parameters: { __auto_review_run_id: "run-1" },
      },
      {
        id: "task-video",
        media_type: "video",
        status: "completed",
        result_url: "https://media.example/video.mp4",
        parameters: { __auto_review_run_id: "run-1" },
      },
    ]);

    expect(refs).toEqual([
      {
        unitId: "staged-shot-1",
        mediaType: "image",
        stageKey: "image_generation",
        role: "recovered_image",
        attempt: 2,
        taskId: "task-1",
        providerTaskId: "provider-1",
        model: "google-banana-3",
        status: "completed",
        resultUrl: "https://media.example/image.png",
        recoveredFromMediaTasks: true,
      },
    ]);
  });

  it("preserves existing references and does not duplicate recovered tasks", () => {
    const existing = [{ taskId: "task-1", unitId: "saved-shot" }];
    const recovered = [
      { taskId: "task-1", unitId: "recovered-shot" },
      { taskId: "task-2", unitId: "missing-shot" },
    ];

    expect(
      mergeMarketplaceAutoReviewImageTaskRefs(existing, recovered)
    ).toEqual([...existing, recovered[1]]);
  });
});
