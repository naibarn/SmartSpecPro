import { describe, expect, it } from "vitest";
import {
  mergeMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewImageTaskRefs,
} from "../marketplaceAutoReviewMediaTaskRecovery";

describe("Marketplace Auto Review media task recovery", () => {
  it("recovers linked image tasks only for the exact requested run", () => {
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
        id: "task-conflicting-run-tags",
        media_type: "image",
        status: "completed",
        result_url: "https://media.example/wrong-run.png",
        parameters: {
          __auto_review_run_id: "run-1",
          extra_params: { __auto_review_run_id: "run-2" },
        },
      },
      {
        id: "task-top-level-run-tag",
        media_type: "image",
        status: "completed",
        result_url: "https://media.example/top-level.png",
        parameters: {
          __auto_review_run_id: "run-1",
          extra_params: { __unit_id: "staged-shot-3" },
        },
      },
      {
        id: "task-pending",
        media_type: "image",
        status: "processing",
        result_url: null,
        parameters: {
          extra_params: {
            __auto_review_run_id: "run-1",
            __unit_id: "staged-shot-2",
          },
        },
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
      {
        unitId: "staged-shot-3",
        mediaType: "image",
        stageKey: "image_generation",
        role: "recovered_image",
        attempt: 1,
        taskId: "task-top-level-run-tag",
        model: "",
        status: "completed",
        resultUrl: "https://media.example/top-level.png",
        recoveredFromMediaTasks: true,
      },
      {
        unitId: "staged-shot-2",
        mediaType: "image",
        stageKey: "image_generation",
        role: "recovered_image",
        attempt: 1,
        taskId: "task-pending",
        model: "",
        status: "processing",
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

  it("updates a stale task reference when Media History has the completed result", () => {
    const existing = [
      {
        taskId: "task-1",
        unitId: "shot-1",
        role: "start_frame",
        status: "processing",
      },
    ];
    const recovered = [
      {
        taskId: "task-1",
        unitId: "recovered-image-task-1",
        role: "recovered_image",
        status: "completed",
        resultUrl: "/api/storage/files/image-1.png",
        recoveredFromMediaTasks: true,
      },
    ];

    expect(
      mergeMarketplaceAutoReviewImageTaskRefs(existing, recovered)
    ).toEqual([
      {
        ...existing[0],
        status: "completed",
        resultUrl: "/api/storage/files/image-1.png",
        recoveredFromMediaTasks: true,
      },
    ]);
  });
});
