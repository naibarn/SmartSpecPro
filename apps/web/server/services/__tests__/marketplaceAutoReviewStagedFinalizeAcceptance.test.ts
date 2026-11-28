import { describe, expect, it } from "vitest";
import { stagedContinuityQaEnvelopesForTest } from "../marketplaceAutoReviewService";

describe("staged Auto Review finalization acceptance", () => {
  it("accepts approved shot videos and assembly without separate image approvals", () => {
    const metadata = {
      resolvedAudioStrategy: "native_video_audio",
      stagedSequentialStoryboard: {
        shots: [1, 2].map(shotId => ({
          shotId,
          videoArtifactHash: `video-hash-${shotId}`,
        })),
        reviewCheckpoints: [
          ...[1, 2].flatMap(shotId => [
            { kind: "image_result", state: "awaiting", shotId },
            {
              kind: "video_result",
              state: "approved",
              shotId,
              approvedByUserId: 42,
            },
          ]),
          {
            kind: "final_assembly",
            state: "approved",
            approvedByUserId: 42,
          },
        ],
      },
    } as any;

    const envelopes = stagedContinuityQaEnvelopesForTest(
      metadata,
      "mar-reviewed-video"
    );

    expect(envelopes.generatedMediaAcceptanceEnvelope).toMatchObject({
      status: "accepted",
      acceptedShotCount: 2,
      provenance: { detail: expect.stringContaining("video_result") },
    });
  });
});
