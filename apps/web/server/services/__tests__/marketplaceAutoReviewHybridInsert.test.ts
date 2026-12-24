import { describe, expect, it, vi } from "vitest";
import { buildStagedSingleShotRefreshInputForTest } from "../marketplaceAutoReviewStagedCheckpointRouterService";
import {
  composeMarketplaceAutoReviewVideoPrompt,
  isMarketplaceAutoReviewVideoPromptComplete,
} from "../marketplaceAutoReviewVideoPromptSkillRunner";
vi.mock("../../db", () => ({ getDb: vi.fn() }));

describe("SPEC-332 per-shot Documentary direction", () => {
  it("routes a supported interior process through Documentary and returns to the product", () => {
    const run = { id: "test", userId: 1, tenantId: "tenant-1" } as any;
    const shots = [1, 2, 3].map(shotId => ({
      shotId,
      title: "สินค้า",
      storySummary: "สินค้า",
      visualSummary: "สินค้า",
      dialogue: "สินค้า",
      durationSeconds: 5,
      productInShot: true,
      imageArtifactUrl: "https://example.test/image.png",
    }));
    const languagePlan = {
      summaryLanguage: "th",
      dialogueLanguage: "th",
      promptLanguage: "en",
    };
    const metadata = {
      hybridShotPlanning: true,
      customReferenceManifest: [
        {
          index: 1,
          role: "product",
          active: true,
          url: "https://example.test/product.png",
        },
      ],
      sequentialStoryboard: { languagePlan },
      stagedSequentialStoryboard: { shots },
      stagedPipeline: {
        plan: {
          shots,
          languagePlan,
          planRevision: 1,
          product: { productName: "น้ำมันเครื่อง" },
        },
      },
    } as any;
    Object.assign(shots[1], {
      dialogue: "น้ำมันเครื่องไหลผ่านไส้กรองภายในเครื่องยนต์",
      visualSummary: "ภาพตัดขวางภายในเครื่องยนต์",
      dialogueTurns: undefined,
      supportingBeats: [],
    });
    shots[0].visualSummary = "ขวดน้ำมัน";
    shots[2].visualSummary = "กลับมาที่ขวด";
    const direction = (shotId: number, stage: "image" | "video" = "image") =>
      buildStagedSingleShotRefreshInputForTest({
        run,
        metadata,
        shotId,
        stage,
        tenantId: "tenant-1",
      }).userInstruction;
    expect(direction(2, "video")).toContain("off-camera narration");
    expect(direction(shots[1].shotId)).toContain(
      "content_mode: documentary_visual_explainer"
    );
    expect(direction(shots[1].shotId)).toContain("กลับมาที่ขวด");
    expect(direction(shots[0].shotId) ?? "").not.toContain(
      "Full-frame animated cutaway"
    );
    metadata.hybridShotPlanning = false;
    expect(direction(shots[1].shotId) ?? "").not.toContain(
      "Full-frame animated cutaway"
    );
  });
});

it("validates a complete insert prompt with one approved voiceover and no face map", () => {
  const line = "น้ำมันไหลผ่านไส้กรอง";
  const value = composeMarketplaceAutoReviewVideoPrompt({
    documentaryInsert: true,
    durationSeconds: 5,
    approvedShotAction: "Animate a cutaway of the filter",
    speakerSections: "OFF-CAMERA VOICEOVER:\nApproved voiceover:\n" + line,
  });
  expect(
    isMarketplaceAutoReviewVideoPromptComplete({
      value,
      approvedDialogue: line,
    })
  ).toBe(true);
  expect(value.match(/น้ำมันไหลผ่านไส้กรอง/g)).toHaveLength(1);
});
