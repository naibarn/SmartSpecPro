import { describe, expect, it } from "vitest";

import {
  buildMarketplaceProductVideoReferenceUrls,
} from "../marketplaceAutoReviewVideoReferences";
import {
  buildMarketplaceVerticalDramaVideoPromptInput,
  composeMarketplaceAutoReviewVideoPrompt,
} from "../marketplaceAutoReviewVideoPromptSkillRunner";
import type {
  StagedCastMember,
  StagedStoryArcShot,
} from "../marketplaceAutoReviewStoryArcPlanner";

describe("Marketplace Auto Review product video references", () => {
  it("keeps the approved start frame first and attaches the product image when visible", () => {
    expect(
      buildMarketplaceProductVideoReferenceUrls({
        startFrameUrl: " https://assets.example.test/start.png ",
        productReferenceUrls: ["https://assets.example.test/product.png"],
        productVisible: true,
        maxReferenceImages: 2,
      })
    ).toEqual([
      "https://assets.example.test/start.png",
      "https://assets.example.test/product.png",
    ]);
  });

  it("omits product references for shots that do not show the product", () => {
    expect(
      buildMarketplaceProductVideoReferenceUrls({
        startFrameUrl: "https://assets.example.test/start.png",
        productReferenceUrls: ["https://assets.example.test/product.png"],
        productVisible: false,
        maxReferenceImages: 1,
      })
    ).toEqual(["https://assets.example.test/start.png"]);
  });

  it("blocks a product-visible video when its model cannot receive both images", () => {
    expect(() =>
      buildMarketplaceProductVideoReferenceUrls({
        startFrameUrl: "https://assets.example.test/start.png",
        productReferenceUrls: ["https://assets.example.test/product.png"],
        productVisible: true,
        maxReferenceImages: 1,
      })
    ).toThrow("STAGED_VIDEO_PRODUCT_REFERENCE_CAPACITY_INSUFFICIENT:1");
  });

  it("gives the video prompt skill an explicit product identity and natural-scale lock", () => {
    const shot = {
      shotId: 2,
      title: "Product close-up",
      storySummary: "Show the product clearly.",
      visualSummary: "The product remains on the workbench.",
      approvedShotAction: "The camera slowly pushes toward the product.",
      productInShot: true,
      dialogue: "",
      durationSeconds: 8,
    } as StagedStoryArcShot;
    const promptInput = buildMarketplaceVerticalDramaVideoPromptInput({
      shotId: 2,
      shot,
      cast: [] as StagedCastMember[],
      productName: "Aston Hybrid Pro",
      productFacts: [],
      productReferences: [{ imageNumber: 2 }],
      detectedPeople: [],
      characterPortraits: [],
    });

    expect(promptInput).toContain("Image 2 = primary exact product reference");
    expect(promptInput).toContain("same product");
    expect(promptInput).toContain("sudden scale changes or abnormal morphing");
  });

  it("puts exact product design and physically plausible scale requirements in the final prompt", () => {
    const prompt = composeMarketplaceAutoReviewVideoPrompt({
      durationSeconds: 8,
      promptLanguage: "en",
      productReferenceImageNumbers: [2],
      speakerSections: "",
      approvedShotAction: "The camera slowly pushes toward the product.",
    });

    expect(prompt).toContain("Image 2 are the exact product references");
    expect(prompt).toContain("Preserve its silhouette, geometry, proportions");
    expect(prompt).toContain("Keep its physical scale plausible");
    expect(prompt).toContain("sudden scale shifts or abnormal morphing");
  });

  it("writes the same product and natural-size rules in Thai prompts", () => {
    const prompt = composeMarketplaceAutoReviewVideoPrompt({
      durationSeconds: 8,
      promptLanguage: "th",
      productReferenceImageNumbers: [2],
      speakerSections: "",
      approvedShotAction: "กล้องค่อย ๆ เคลื่อนเข้าใกล้สินค้า",
    });

    expect(prompt).toContain("Image 2 คือภาพอ้างอิงสินค้าจริง");
    expect(prompt).toContain("รักษารูปทรง โครงสร้าง สัดส่วน สี วัสดุ");
    expect(prompt).toContain("ขนาดต้องสมจริง");
    expect(prompt).toContain("ห้ามเปลี่ยนสเกลฉับพลันหรือ morph ผิดปกติ");
  });
});
