import { describe, expect, it } from "vitest";
import {
  getMissingStagedDialogueSpeakerIds,
  requiresStagedCastDialogueCoverage,
  resolveStagedConversationMode,
  selectStagedDialogueCast,
  type StagedCastMember,
  type StagedStoryArcShot,
} from "../marketplaceAutoReviewStoryArcPlanner";

const cast: StagedCastMember[] = [
  {
    castId: "cast-1",
    name: "อร",
    source: "uploaded",
    role: "host",
    depictsMinor: false,
    imageIndex: 2,
  },
  {
    castId: "cast-2",
    name: "เบส",
    source: "uploaded",
    role: "guest",
    depictsMinor: false,
    imageIndex: 3,
  },
  {
    castId: "cast-3",
    name: "จูน",
    source: "uploaded",
    role: "support",
    depictsMinor: false,
    imageIndex: 4,
  },
  {
    castId: "cast-4",
    name: "น้องฟ้า",
    source: "uploaded",
    role: "support",
    depictsMinor: true,
    ageRange: "12 ปี",
    imageIndex: 5,
  },
];

function shot(shotId: number, dialogue: string): StagedStoryArcShot {
  return {
    shotId,
    title: `Shot ${shotId}`,
    storySummary: "A story event",
    visualSummary: "The selected characters react to the event",
    productInShot: false,
    movementDirection: "The camera follows the action",
    dialogue,
    durationSeconds: 10,
  };
}

describe("cast-scaled Visual Entertainment dialogue", () => {
  it("uses every selected adult, including support roles, as eligible story speakers", () => {
    const speakers = selectStagedDialogueCast(cast, "visual_entertainment");

    expect(speakers.map(member => member.castId)).toEqual([
      "cast-1",
      "cast-2",
      "cast-3",
    ]);
    expect(resolveStagedConversationMode(cast, "visual_entertainment")).toBe(
      "multi_person_conversation"
    );
    expect(
      resolveStagedConversationMode(cast.slice(0, 2), "visual_entertainment")
    ).toBe("two_person_conversation");
    expect(
      requiresStagedCastDialogueCoverage(cast, "visual_entertainment")
    ).toBe(true);
    expect(
      requiresStagedCastDialogueCoverage(cast, "visual_entertainment", true)
    ).toBe(false);
    expect(
      requiresStagedCastDialogueCoverage([cast[0]!], "visual_entertainment")
    ).toBe(false);
  });

  it("checks speaker coverage across the full storyboard without requiring everyone in every shot", () => {
    const speakers = selectStagedDialogueCast(cast, "visual_entertainment");
    const shots = [
      shot(1, "อร: ได้ยินเสียงอะไรไหม\nเบส: มาจากหลังประตู"),
      shot(2, "จูน: ประตูนั่นเปิดเองแล้ว"),
    ];

    expect(getMissingStagedDialogueSpeakerIds(shots, speakers, cast)).toEqual(
      []
    );
    expect(
      getMissingStagedDialogueSpeakerIds(
        [shot(1, "อร: ได้ยินเสียงอะไรไหม\nเบส: มาจากหลังประตู")],
        speakers,
        cast
      )
    ).toEqual(["cast-3"]);
  });

  it("keeps product-review role behavior unchanged", () => {
    expect(
      selectStagedDialogueCast(cast, "product_review").map(
        member => member.castId
      )
    ).toEqual(["cast-1", "cast-2"]);
    expect(resolveStagedConversationMode(cast, "product_review")).toBe(
      "two_person_conversation"
    );
    expect(requiresStagedCastDialogueCoverage(cast, "product_review")).toBe(
      false
    );
  });
});
