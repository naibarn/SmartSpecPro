import { describe, expect, it } from "vitest";
import { createDeferredSpeakerMatchWarningForTest } from "../marketplaceAutoReviewAutomation";
import { getStagedDialogueSpeakerLabels } from "../marketplaceAutoReviewStoryArcPlanner";
import { findStagedVideoPromptShotsMissingSpeakerBindings } from "../marketplaceAutoReviewStagedCheckpointRouterService";

const cast = [
  {
    castId: "adult-1",
    name: "Adult One",
    role: "support",
    ageRange: "adult",
  },
  {
    castId: "adult-2",
    name: "Adult Two",
    role: "support",
    ageRange: "adult",
  },
];

describe("staged auto-review speaker recovery", () => {
  it("uses the only selected adult as the speaker for an unlabeled line", () => {
    expect(
      getStagedDialogueSpeakerLabels("เริ่มทำอาหารกันเลย", cast, ["adult-2"])
    ).toEqual(["Adult Two"]);
  });

  it("leaves unlabeled dialogue unresolved when multiple adults are in the shot", () => {
    expect(
      getStagedDialogueSpeakerLabels("เริ่มทำอาหารกันเลย", cast, [
        "adult-1",
        "adult-2",
      ])
    ).toEqual([]);
  });

  it("defers ambiguous speaker review instead of blocking the continuation", () => {
    expect(
      createDeferredSpeakerMatchWarningForTest({
        metadata: {},
        shot: {
          shotId: 1,
          dialogue: "เริ่มทำอาหารกันเลย",
          imageArtifactHash: "image-1",
        },
        cast,
        planRevision: 2,
      })
    ).toMatchObject({
      code: "speaker_match_pending_review",
      reason: "attribution_unavailable",
      imageArtifactHash: "image-1",
      planRevision: 2,
    });
  });

  it("uses the plan cast when the persisted storyboard shot omits castInShot", () => {
    const metadata = {
      stagedSequentialStoryboard: {
        shots: [
          {
            shotId: 1,
            dialogue: "เริ่มทำอาหารกันเลย",
            imageArtifactHash: "image-1",
            speakerVisualBindingsImageHash: "image-1",
            speakerVisualBindings: { "Adult Two": "person-1" },
          },
        ],
      },
    };

    expect(
      findStagedVideoPromptShotsMissingSpeakerBindings({
        metadata,
        plan: {
          cast,
          shots: [{ shotId: 1, castInShot: ["adult-2"] }],
        } as any,
        targets: [{ shotId: 1, stage: "video", refreshPrompt: true }],
      })
    ).toEqual([]);
  });
});
