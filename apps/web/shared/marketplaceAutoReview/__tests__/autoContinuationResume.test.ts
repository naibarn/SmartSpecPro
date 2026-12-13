import { describe, expect, it } from "vitest";
import {
  canManuallyResumeMarketplaceAutoContinuation,
  marketplaceAutoContinuationFailureCopy,
} from "../autoContinuationPresentation";

describe("manual auto-continuation resume availability", () => {
  it.each([
    ["story_draft", "story_draft_failed"],
    ["story_draft", "story_draft_incomplete"],
    ["image_prompts", "automatic_model_unavailable"],
    ["images", "image_results_incomplete"],
    ["speaker_matching", "speaker_matching_failed"],
    ["video_prompts", "automatic_step_failed"],
    ["video_generation", "video_generation_failed"],
  ] as const)("allows a resume attempt for %s / %s", (stage, errorCode) => {
    expect(
      canManuallyResumeMarketplaceAutoContinuation({ stage, errorCode })
    ).toBe(true);
  });

  it("does not reopen the completed stage", () => {
    expect(
      canManuallyResumeMarketplaceAutoContinuation({
        stage: "complete",
        errorCode: "automatic_step_stalled",
      })
    ).toBe(false);
  });

  it("preserves the existing image-fidelity review details for incomplete result metadata", () => {
    expect(
      marketplaceAutoContinuationFailureCopy({
        stage: "images",
        errorCode: "image_results_incomplete",
      }).nextAction
    ).toMatch(/เลือกใช้หรือสร้างใหม่จากปุ่มของแต่ละช็อต/);
  });
});
