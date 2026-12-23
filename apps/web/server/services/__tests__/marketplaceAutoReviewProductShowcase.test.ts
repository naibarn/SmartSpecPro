import { describe, expect, it } from "vitest";
import {
  buildStagedImagePrompt,
  buildStagedVideoPrompt,
  resolveMarketplaceAutoReviewProductShowcaseProfile,
  type StagedStoryArcPlan,
} from "../marketplaceAutoReviewStoryArcPlanner";

describe("Auto Review product showcase visual profiles", () => {
  it.each([
    ["บ้านน็อกดาวน์พร้อมชุดโครงสร้าง", "PRODUCT ASSEMBLY & COMPONENT PROFILE"],
    ["Engine assembly kit", "PRODUCT ASSEMBLY & COMPONENT PROFILE"],
    ["รถยนต์ไฟฟ้ารุ่นใหม่", "VEHICLE PROFILE"],
    ["แหวนเพชร", "JEWELRY PROFILE"],
    ["โคมไฟระย้าคริสตัล", "LIGHTING & DECOR PROFILE"],
    ["ศาลาไม้สำเร็จรูป", "LARGE FURNITURE & GARDEN STRUCTURE PROFILE"],
    ["บ้านพักตากอากาศ", "ARCHITECTURE PROFILE"],
    ["ลิปสติกเนื้อกำมะหยี่", "BEAUTY PRODUCT PROFILE"],
    ["งานประติมากรรมตกแต่ง", "LUXURY & DESIGN OBJECT PROFILE"],
  ])("selects a fitting visual profile for %s", (productName, expectedProfile) => {
    expect(resolveMarketplaceAutoReviewProductShowcaseProfile({
      productName,
      description: "",
      specs: {},
    })).toContain(expectedProfile);
  });

  it("uses product references and specs when identifying an assembly showcase", () => {
    const profile = resolveMarketplaceAutoReviewProductShowcaseProfile({
      productName: "Modular home kit",
      description: "Knockdown structure with supplied frame panels",
      specs: { majorComponents: ["frame", "wall panels"] },
    });

    expect(profile).toContain("PRODUCT ASSEMBLY & COMPONENT PROFILE");
    expect(profile).toContain("part count, shape, color, scale");
    expect(profile).toContain("do not fabricate a teardown or build sequence");
  });

  it("carries the assembly profile into image and video prompts as off-camera narration", () => {
    const shot = {
      shotId: 1,
      title: "Engine components",
      storySummary: "Show the real engine parts and how they fit together.",
      visualSummary: "A careful exploded view of the supplied engine components.",
      dialogue: "Narrator: These are the main engine components.",
      durationSeconds: 8,
      castInShot: [],
    };
    const plan: StagedStoryArcPlan = {
      planRevision: 1,
      contentMode: "product_showcase",
      title: "Engine assembly",
      storySummary: "Show the supplied engine components and assembled result.",
      product: {
        productId: "engine-kit",
        productName: "Engine assembly kit",
        description: "A kit of supplied engine parts.",
        specs: { parts: ["block", "pistons"] },
        imageUrls: ["https://example.test/engine.png"],
      },
      shots: [shot],
      referenceManifestHash: "manifest-hash",
      storyPlanHash: "plan-hash",
      source: "llm_story_arc",
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
    };

    const imagePrompt = buildStagedImagePrompt({
      plan,
      shot,
      customManifest: [{ url: "https://example.test/engine.png", role: "product" }],
    });
    const videoPrompt = buildStagedVideoPrompt({ plan, shot });

    expect(imagePrompt).toContain("PRODUCT ASSEMBLY & COMPONENT PROFILE");
    expect(videoPrompt).toContain("PRODUCT ASSEMBLY & COMPONENT PROFILE");
    expect(videoPrompt).toContain("off-camera voice-over");
    expect(videoPrompt).toContain("voice-over narration");
  });
});
