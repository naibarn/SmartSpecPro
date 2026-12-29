import { describe, expect, it } from "vitest";
import {
  applyMarketplaceAutoReviewSocialPostImageRecovery,
  findMarketplaceAutoReviewSocialPostImageRecoveryCandidates,
  getMarketplaceAutoReviewSocialPostImageRecoveryTaskIds,
  mergeMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewImageTaskRefs,
  recoverMarketplaceAutoReviewStagedShotImages,
} from "../marketplaceAutoReviewMediaTaskRecovery";
import { buildProductionStableHash } from "../../../shared/mediaProduction";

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
        id: "task-conflicting-unit-tags",
        media_type: "image",
        status: "completed",
        result_url: "https://media.example/wrong-shot.png",
        parameters: {
          __auto_review_run_id: "run-1",
          __unit_id: "staged-shot-1",
          extra_params: { __unit_id: "staged-shot-2" },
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

  it("restores staged shot results only for the task ID already linked to that shot", () => {
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedSequentialStoryboard: {
        shots: [
          { shotId: 1, imagePrompt: "first shot", imageArtifactUrl: null },
          { shotId: 2, imagePrompt: "second shot", imageArtifactUrl: null },
        ],
      },
      stagedPipeline: {
        tasks: {
          "image:1": { taskId: "task-1", status: "waiting_provider" },
          "image:2": { taskId: "task-2", status: "waiting_provider" },
        },
      },
    };
    const restored = recoverMarketplaceAutoReviewStagedShotImages(metadata, [
      {
        taskId: "other-task-for-shot-1",
        unitId: "staged-shot-1",
        status: "completed",
        resultUrl: "/api/storage/files/wrong.png",
      },
      {
        taskId: "task-1",
        unitId: "staged-shot-1",
        status: "completed",
        resultUrl: "/api/storage/files/shot-1.png",
        completedAt: "2026-12-29T01:00:00.000Z",
        recoveredFromMediaTasks: true,
      },
    ]);
    const shots = (restored.stagedSequentialStoryboard as any).shots;
    const tasks = (restored.stagedPipeline as any).tasks;

    expect(shots[0].imageArtifactUrl).toBe("/api/storage/files/shot-1.png");
    expect(shots[0].imageArtifactHash).toBeTruthy();
    expect(shots[1].imageArtifactUrl).toBeNull();
    expect(tasks["image:1"]).toMatchObject({
      taskId: "task-1",
      status: "completed",
      resultUrl: "/api/storage/files/shot-1.png",
    });
    expect(tasks["image:2"].status).toBe("waiting_provider");
  });

  it("rebuilds a missing image result checkpoint from the exact completed staged shot task", () => {
    const resultUrl = "/api/storage/files/shot-1.png";
    const taskId = "task-1";
    const contentHash = buildProductionStableHash({ taskId, url: resultUrl });
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedSequentialStoryboard: {
        planRevision: 7,
        referenceManifestHash: "references-v1",
        shots: [
          {
            shotId: 1,
            revision: 3,
            state: "image_prompt_awaiting",
            imagePrompt: "approved image prompt",
            imagePromptHash: "prompt-hash-1",
            imageArtifactUrl: resultUrl,
            imageArtifactHash: contentHash,
          },
        ],
        reviewCheckpoints: [
          {
            checkpointId: "image-prompt:run-1:shot-1:r7",
            kind: "image_prompt",
            scope: "shot",
            shotId: 1,
            state: "approved",
            revision: 7,
            contentHash: "prompt-hash-1",
            approvedHash: "prompt-hash-1",
            approvedByUserId: 11,
            approvedAt: "2026-12-29T01:00:00.000Z",
            consumedAt: null,
            consumedByOperationId: null,
            rejectionReasonCode: null,
            estimatedCredits: 0,
            approvedModel: "google-banana-3",
            approvedProvider: "google",
            approvedSafetyVerdict: "passed",
            approvedReferenceManifestHash: "references-v1",
          },
        ],
      },
      stagedPipeline: {
        tasks: {
          "image:1": {
            taskId,
            status: "completed",
            resultUrl,
          },
        },
      },
    };

    const restored = recoverMarketplaceAutoReviewStagedShotImages(metadata, [
      {
        taskId,
        unitId: "staged-shot-1",
        status: "completed",
        resultUrl,
        model: "google-banana-3",
        recoveredFromMediaTasks: true,
      },
    ]);
    const storyboard = restored.stagedSequentialStoryboard as any;
    const resultCheckpoint = storyboard.reviewCheckpoints.find(
      (checkpoint: any) => checkpoint.kind === "image_result"
    );

    expect(resultCheckpoint).toMatchObject({
      kind: "image_result",
      shotId: 1,
      state: "awaiting",
      contentHash,
      approvedModel: "google-banana-3",
      approvedProvider: "google",
      approvedSafetyVerdict: "passed",
      approvedReferenceManifestHash: "references-v1",
      estimatedCredits: 0,
    });
    expect(storyboard.shots[0].state).toBe("image_result_awaiting");
    expect(
      recoverMarketplaceAutoReviewStagedShotImages(restored, [
        {
          taskId,
          unitId: "staged-shot-1",
          status: "completed",
          resultUrl,
          model: "google-banana-3",
          recoveredFromMediaTasks: true,
        },
      ])
    ).toBe(restored);
  });

  it("does not replace a rejected image result checkpoint during recovery", () => {
    const resultUrl = "/api/storage/files/shot-1.png";
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedSequentialStoryboard: {
        planRevision: 7,
        referenceManifestHash: "references-v1",
        shots: [
          {
            shotId: 1,
            revision: 3,
            state: "image_prompt_awaiting",
            imagePrompt: "approved image prompt",
            imagePromptHash: "prompt-hash-1",
            imageArtifactUrl: resultUrl,
            imageArtifactHash: buildProductionStableHash({
              taskId: "task-1",
              url: resultUrl,
            }),
          },
        ],
        reviewCheckpoints: [
          {
            checkpointId: "image-prompt:run-1:shot-1:r7",
            kind: "image_prompt",
            scope: "shot",
            shotId: 1,
            state: "approved",
            revision: 7,
            contentHash: "prompt-hash-1",
            approvedHash: "prompt-hash-1",
            approvedByUserId: 11,
            approvedAt: "2026-12-29T01:00:00.000Z",
            consumedAt: null,
            consumedByOperationId: null,
            rejectionReasonCode: null,
            estimatedCredits: 0,
            approvedModel: "google-banana-3",
            approvedProvider: "google",
            approvedSafetyVerdict: "passed",
            approvedReferenceManifestHash: "references-v1",
          },
          {
            checkpointId: "image-result:run-1:shot-1:r7",
            kind: "image_result",
            scope: "shot",
            shotId: 1,
            state: "rejected",
            revision: 7,
            contentHash: "previous-result-hash",
            approvedHash: null,
            approvedByUserId: null,
            approvedAt: null,
            consumedAt: null,
            consumedByOperationId: null,
            rejectionReasonCode: "image_quality",
            estimatedCredits: 0,
            approvedModel: "google-banana-3",
            approvedProvider: "google",
            approvedSafetyVerdict: "passed",
            approvedReferenceManifestHash: "references-v1",
          },
        ],
      },
      stagedPipeline: {
        tasks: {
          "image:1": { taskId: "task-1", status: "completed", resultUrl },
        },
      },
    };

    const restored = recoverMarketplaceAutoReviewStagedShotImages(metadata, [
      {
        taskId: "task-1",
        unitId: "staged-shot-1",
        status: "completed",
        resultUrl,
      },
    ]);

    expect(
      (restored.stagedSequentialStoryboard as any).reviewCheckpoints
    ).toEqual((metadata.stagedSequentialStoryboard as any).reviewCheckpoints);
  });

  it("selects only the exact completed post-image task awaiting brand review", () => {
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedPipeline: {
        socialCaption: {
          postImages: {
            batchId: "batch-1",
            variants: {
              character_reference: {
                status: "failed",
                taskId: "task-current",
                errorCode:
                  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
                failureStage: "brand_review",
                brandReviewPassed: false,
              },
              product_reference: {
                status: "failed",
                taskId: "task-no-review-failure",
                errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED",
              },
              caption_source: {
                status: "failed",
                taskId: "task-already-stored",
                imageStorageKey:
                  "marketplace-auto-review/tenant/run/media/image/social-post-batch-1-caption_source-abc.png",
                errorCode:
                  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
              },
            },
          },
        },
      },
    };

    expect(
      getMarketplaceAutoReviewSocialPostImageRecoveryTaskIds(metadata)
    ).toEqual(["task-current"]);

    const candidates =
      findMarketplaceAutoReviewSocialPostImageRecoveryCandidates(metadata, [
        {
          taskId: "older-task-same-unit",
          unitId: "social-post-batch-1-character_reference",
          status: "completed",
          resultUrl: "https://media.example/old.png",
        },
        {
          taskId: "task-current",
          unitId: "social-post-batch-1-character_reference-other-variant",
          status: "completed",
          resultUrl: "https://media.example/wrong-unit.png",
        },
        {
          taskId: "task-current",
          unitId: "social-post-batch-1-character_reference",
          status: "completed",
          resultUrl: "https://media.example/current.png",
        },
      ]);

    expect(candidates).toEqual([
      {
        taskId: "task-current",
        unitId: "social-post-batch-1-character_reference",
        variant: "character_reference",
        resultUrl: "https://media.example/current.png",
        status: "completed",
      },
    ]);
  });

  it("restores a completed social image as review-required without marking it approved", () => {
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedPipeline: {
        socialCaption: {
          postImages: {
            batchId: "batch-1",
            status: "failed",
            variants: {
              character_reference: {
                status: "failed",
                taskId: "task-current",
                errorCode:
                  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
                failureStage: "brand_review",
                brandReviewPassed: false,
              },
            },
          },
        },
      },
    };
    const restored = applyMarketplaceAutoReviewSocialPostImageRecovery(
      metadata,
      [
        {
          taskId: "task-current",
          unitId: "social-post-batch-1-character_reference",
          variant: "character_reference",
          status: "completed",
          resultUrl: "https://media.example/current.png",
          storageKey:
            "marketplace-auto-review/tenant/run/media/image/social-post-batch-1-character_reference-abc.png",
        },
      ]
    );
    const postImages = (restored.stagedPipeline as any).socialCaption
      .postImages;

    expect(postImages).toMatchObject({ status: "review_required" });
    expect(postImages.variants.character_reference).toMatchObject({
      status: "review_required",
      taskId: "task-current",
      imageStorageKey:
        "marketplace-auto-review/tenant/run/media/image/social-post-batch-1-character_reference-abc.png",
      brandReviewPassed: false,
      recoveredFromMediaTasks: true,
    });
  });

  it("does not attach a late result after another tab replaced the variant task", () => {
    const metadata = {
      planningArchitecture: "staged_two_skill_v2",
      stagedPipeline: {
        socialCaption: {
          postImages: {
            batchId: "batch-1",
            status: "running",
            variants: {
              character_reference: {
                status: "running",
                taskId: "new-task-from-another-tab",
                errorCode:
                  "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE",
                failureStage: "brand_review",
                brandReviewPassed: false,
                reviewRequested: true,
              },
            },
          },
        },
      },
    };
    const restored = applyMarketplaceAutoReviewSocialPostImageRecovery(
      metadata,
      [
        {
          taskId: "old-task",
          unitId: "social-post-batch-1-character_reference",
          variant: "character_reference",
          status: "completed",
          resultUrl: "https://media.example/old.png",
          storageKey:
            "marketplace-auto-review/tenant/run/media/image/social-post-batch-1-character_reference-abc.png",
        },
      ]
    );

    expect(restored).toBe(metadata);
    expect(
      (restored.stagedPipeline as any).socialCaption.postImages.variants
        .character_reference
    ).toMatchObject({ taskId: "new-task-from-another-tab", status: "running" });
  });
});
