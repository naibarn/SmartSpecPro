import { it, expect } from "vitest";
import {
  groundedOverlay,
  effectiveStoryAnimations,
} from "./marketplaceStoryOverlayPlanning";

const hook = {
  version: 1,
  resolvedIntensity: "natural",
  mechanism: "macro_reveal",
  firstFrame: "closeup",
  tension: "question",
  firstClue: "detail",
  payoff: "เฉลย",
  reason: "intro",
  subjectLink: "detail",
} as const;
const overlay = { preset: "doodle", lines: ["ทำไม"], placement: "lower" };
const shot = {
  shotId: 1,
  dialogue: "Nida: ทำไมไม่ลด 150 บาท เฉลย",
  storyOverlay: overlay,
};

it("keeps hooks short, grounded and spoiler free", () => {
  expect(groundedOverlay(overlay, shot, hook)).toMatchObject({
    timing: "hook",
  });
  expect(groundedOverlay({ ...overlay, preset: "comic" }, shot, hook)).toBe(
    "none"
  );
  expect(groundedOverlay(overlay, shot, { ...hook, payoff: "ทำไม" })).toBe(
    "none"
  );
  for (const line of ["ลด", "50", "15", "Nida", "โปรใหม่"]) {
    expect(groundedOverlay({ ...overlay, lines: [line] }, shot)).toBe("none");
  }
});
it("projects suggestions without enabling other shots and revalidates after edits", () => {
  const meta = {
    stagedPipeline: { plan: { openingHook: hook, shots: [shot] } },
    stagedSequentialStoryboard: { shots: [shot] },
  };
  expect(effectiveStoryAnimations(meta, [])[0]).toMatchObject({
    enabled: false,
    templateParams: { timing: "hook" },
  });
  const auto = { ...meta, hybridShotPlanning: true };
  expect(effectiveStoryAnimations(auto, [])[0]).toMatchObject({
    enabled: true,
    templateParams: { timing: "hook" },
  });
  const manual = [{ shotId: 1, enabled: false, text: "" }];
  expect(effectiveStoryAnimations(auto, manual)).toEqual(manual);
  expect(
    effectiveStoryAnimations(
      {
        ...auto,
        stagedSequentialStoryboard: {
          shots: [{ shotId: 1, dialogue: "ใหม่" }],
        },
      },
      []
    )[0].enabled
  ).toBe(false);
});
