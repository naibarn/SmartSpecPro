import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildNineShotStoryboardFixture,
  buildStagedCheckpointFixture,
} from "@shared/marketplaceAutoReview/stagedFixtures";
import { marketplaceAutoReviewRuns } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { detectStagedAutoReviewShotPeople } from "../marketplaceAutoReviewStagedCheckpointRouterService";
import { enqueueMarketplaceAutoReviewWorkerJob } from "../marketplaceAutoReviewWorkerJob";

vi.mock("../../db", () => ({ getDb: vi.fn() }));
vi.mock("../marketplaceAutoReviewWorkerJob", async importOriginal => ({
  ...(await importOriginal<typeof import("../marketplaceAutoReviewWorkerJob")>()),
  enqueueMarketplaceAutoReviewWorkerJob: vi.fn(),
}));

const input = {
  runId: "run-1",
  shotId: 1,
  expectedImageArtifactHash: "current-image",
  idempotencyKey: "detect-current-image",
  auth: { userId: 7, tenantId: "tenant-1" },
};

function setImageResult(
  state: "awaiting" | "rejected",
  contentHash: string,
  status = "running",
  videoArtifact?: string
) {
  const metadata = buildNineShotStoryboardFixture();
  const storyboard = metadata.stagedSequentialStoryboard;
  Object.assign(storyboard.shots[0], {
    imageArtifactHash: "current-image",
    imageArtifactUrl: "/api/media/image.png",
    ...(videoArtifact
      ? { videoArtifactHash: videoArtifact, videoArtifactUrl: "/api/media/video.mp4" }
      : {}),
  });
  storyboard.reviewCheckpoints.push(buildStagedCheckpointFixture({
    checkpointId: "image-result-1",
    kind: "image_result",
    scope: "shot",
    shotId: 1,
    state,
    contentHash,
  }));
  const run = {
    id: input.runId,
    tenantId: input.auth.tenantId,
    userId: input.auth.userId,
    status,
    metadataJson: metadata,
  };
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const limit = async () => table === marketplaceAutoReviewRuns ? [run] : [];
        return { where: () => ({ limit, orderBy: () => ({ limit }) }) };
      },
    }),
  };
  vi.mocked(getDb).mockResolvedValue(db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>);
}

describe("staged speaker detection admission", () => {
  beforeEach(() => vi.clearAllMocks());

  it("queues speaker matching against the current image before image approval", async () => {
    setImageResult("awaiting", "current-image");
    vi.mocked(enqueueMarketplaceAutoReviewWorkerJob).mockResolvedValue({
      jobId: "detection-job",
    } as Awaited<ReturnType<typeof enqueueMarketplaceAutoReviewWorkerJob>>);

    await expect(detectStagedAutoReviewShotPeople(input)).resolves.toMatchObject({
      workerJobId: "detection-job",
      status: "queued",
    });
    expect(enqueueMarketplaceAutoReviewWorkerJob).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: expect.objectContaining({
          operation: "staged_person_detection",
          shotId: 1,
          expectedImageArtifactHash: "current-image",
        }),
      })
    );
  });

  it.each(["completed", "failed"])(
    "allows speaker re-detection on a %s draft when no video is rendered",
    async status => {
      setImageResult("awaiting", "current-image", status);
      vi.mocked(enqueueMarketplaceAutoReviewWorkerJob).mockResolvedValue({
        jobId: "detection-job",
      } as Awaited<ReturnType<typeof enqueueMarketplaceAutoReviewWorkerJob>>);

      await expect(detectStagedAutoReviewShotPeople(input)).resolves.toMatchObject({
        workerJobId: "detection-job",
        status: "queued",
      });
    }
  );

  it("keeps speaker re-detection blocked after a video artifact exists", async () => {
    setImageResult("awaiting", "current-image", "completed", "rendered-video");

    await expect(detectStagedAutoReviewShotPeople(input)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "staged_terminal_speaker_match_cannot_replace_existing_video",
    });
    expect(enqueueMarketplaceAutoReviewWorkerJob).not.toHaveBeenCalled();
  });

  it.each([
    ["awaiting", "old-image"],
    ["rejected", "current-image"],
  ] as const)("rejects a %s result with hash %s", async (state, hash) => {
    setImageResult(state, hash);
    await expect(detectStagedAutoReviewShotPeople(input)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(enqueueMarketplaceAutoReviewWorkerJob).not.toHaveBeenCalled();
  });
});
