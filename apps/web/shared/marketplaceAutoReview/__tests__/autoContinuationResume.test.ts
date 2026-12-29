import { describe, expect, it } from "vitest";
import {
  canManuallyResumeMarketplaceAutoContinuation,
  marketplaceAutoContinuationFailureCopy,
  marketplaceAutoContinuationWaitingCopy,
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

  it("explains how to recover when generated image provenance is incomplete", () => {
    expect(
      marketplaceAutoContinuationFailureCopy({
        stage: "images",
        errorCode: "image_result_integrity_unavailable",
      })
    ).toMatchObject({
      safeMessage: expect.stringContaining("ข้อมูลยืนยันภาพบางช็อต"),
      nextAction: expect.stringContaining("ตรวจผลภาพรายช็อต"),
    });
  });

  it("explains the wardrobe approval wait and automatic wake-up", () => {
    expect(
      marketplaceAutoContinuationWaitingCopy({
        waitingFor: "wardrobe_reference_approval",
        waitingShotIds: [3, 2, 2],
        waitingOnShotIds: [1],
      })
    ).toMatchObject({
      waitingFor: "wardrobe_reference_approval",
      waitingShotIds: [2, 3],
      waitingOnShotIds: [1],
      safeMessage: expect.stringContaining("รออนุมัติภาพช็อต 1"),
      nextAction: expect.stringContaining("เริ่มคิวช็อตถัดไป"),
    });
  });
});
