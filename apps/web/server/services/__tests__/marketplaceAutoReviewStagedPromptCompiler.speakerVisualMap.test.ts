import { describe, expect, it } from "vitest";
import { isCompleteStagedVideoPrompt } from "../marketplaceAutoReviewStagedPromptCompiler";
import type {
  StagedCastMember,
  StagedDialogueTurn,
} from "../marketplaceAutoReviewStoryArcPlanner";

const cast: StagedCastMember[] = [
  {
    castId: "cast-1",
    name: "Ann",
    source: "uploaded",
    role: "host",
    imageIndex: 2,
  },
];

const dialogue = "Ann: The tank holds 1.8 liters.";
const turns: StagedDialogueTurn[] = [
  {
    castId: "cast-1",
    speakerName: "Ann",
    line: "The tank holds 1.8 liters.",
  },
];

const prompt = [
  "Create a 10-second vertical 9:16 video for shot 2.",
  "Use the approved image artifact for shot 2 as the exact visual source.",
  "Camera movement: hold a clear medium frame, then move in slowly.",
  "SPEAKER VISUAL MAP FOR THIS SHOT:",
  "- Ann: adult woman with tied-back dark hair and a cream blouse, viewer-left, detected person-1.",
  "SPEAKER-TO-FACE LOCK: only the named person speaks each line; keep other mouths closed.",
  'Approved dialogue (speak each line once, in order):\nAnn: "The tank holds 1.8 liters."',
  "Do not add narration, other speech, on-screen text, captions, or subtitles.",
].join("\n");

describe("staged video prompt speaker visual map", () => {
  it("allows viewer-relative positions inside the speaker visual map", () => {
    expect(
      isCompleteStagedVideoPrompt(
        prompt,
        dialogue,
        turns,
        cast,
        ["person-1"]
      )
    ).toBe(true);
  });

  it("rejects viewer-relative positions outside the speaker visual map", () => {
    expect(
      isCompleteStagedVideoPrompt(
        `${prompt}\nCamera keeps Ann at viewer-left for the whole shot.`,
        dialogue,
        turns,
        cast,
        ["person-1"]
      )
    ).toBe(false);
  });
});
