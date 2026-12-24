import { describe, expect, it } from "vitest";
import {
  buildStagedImagePrompt,
  buildStagedVideoPrompt,
  isProductShowcasePersonShot,
  isStagedProductVisibleInShot,
  resolveProductShowcaseCastIdsForShot,
  resolveMarketplaceAutoReviewProductShowcaseProfile,
  type StagedStoryArcPlan,
} from "../marketplaceAutoReviewStoryArcPlanner";
import { buildValidatedStagedImagePromptFallback } from "../marketplaceAutoReviewStagedPromptCompiler";
import { stripStagedDialogueSpeakerLabels } from "../../../shared/marketplaceAutoReview/stagedDialogue";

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

  it("keeps every shot product-first and includes one small adult character in one shot", () => {
    const shot = {
      shotId: 1,
      title: "Crystal chandelier",
      storySummary: "A woman stands beside the chandelier and introduces it.",
      visualSummary: "A woman presents the chandelier in a grand stairwell.",
      movementDirection: "The woman walks beneath the chandelier.",
      dialogue: "Narrator: The crystal chandelier catches the light.",
      durationSeconds: 8,
      productInShot: false,
      castInShot: ["cast-1"],
    };
    const personShot = {
      ...shot,
      shotId: 2,
      title: "Chandelier scale",
      visualSummary: "The installed chandelier fills the grand stairwell.",
      movementDirection: "The camera slowly reveals the chandelier's full scale.",
    };
    const plan: StagedStoryArcPlan = {
      planRevision: 1,
      contentMode: "product_showcase",
      title: "Crystal chandelier",
      storySummary: "A premium visual showcase of the installed chandelier.",
      product: {
        productId: "chandelier",
        productName: "Crystal chandelier",
        description: "A large installed crystal ceiling light.",
        specs: {},
        imageUrls: ["https://example.test/chandelier.png"],
      },
      shots: [shot, personShot],
      referenceManifestHash: "manifest-hash",
      storyPlanHash: "plan-hash",
      source: "llm_story_arc",
      authoring: { model: "test", provider: "test", creditsUsed: 0 },
      cast: [{
        castId: "cast-1",
        name: "Presenter",
        ageBand: "adult",
        role: "lead",
        description: "A presenter in a cream outfit.",
      }],
    };
    const imagePrompt = buildStagedImagePrompt({
      plan,
      shot,
      customManifest: [
        { url: "https://example.test/chandelier.png", role: "product" },
        { url: "https://example.test/presenter.png", role: "character" },
      ],
    });
    const personImagePrompt = buildStagedImagePrompt({
      plan,
      shot: personShot,
      customManifest: [
        { url: "https://example.test/chandelier.png", role: "product" },
        { url: "https://example.test/presenter.png", role: "character" },
      ],
    });
    const videoPrompt = buildStagedVideoPrompt({ plan, shot });
    const personVideoPrompt = buildStagedVideoPrompt({ plan, shot: personShot });
    const fallbackPersonPrompt = buildValidatedStagedImagePromptFallback({
      plan,
      shot: personShot,
      maxChars: 1800,
      customManifest: [
        { url: "https://example.test/chandelier.png", role: "product" },
        { url: "https://example.test/presenter.png", role: "character" },
      ],
    });

    expect(isStagedProductVisibleInShot(shot, plan.product.productName, plan.contentMode)).toBe(true);
    expect(isProductShowcasePersonShot(plan, shot.shotId)).toBe(false);
    expect(isProductShowcasePersonShot(plan, personShot.shotId)).toBe(true);
    expect(resolveProductShowcaseCastIdsForShot(plan, shot)).toEqual([]);
    expect(resolveProductShowcaseCastIdsForShot(plan, personShot)).toEqual(["cast-1"]);
    expect(imagePrompt).toContain("Use @Image1 as the primary product reference");
    expect(imagePrompt).not.toContain("@Image2");
    expect(imagePrompt).toContain("do not depict any person, presenter, character, face, body, hand, or human silhouette");
    expect(personImagePrompt).toContain("Use @Image1 as the primary product reference");
    expect(personImagePrompt).toContain("Use @Image2 as the primary person/character reference");
    expect(personImagePrompt).toContain("exactly one small adult person or selected character");
    expect(videoPrompt).toContain("no presenter, character action, visible speaker, lip-sync, person, face, body, hand, or human silhouette");
    expect(videoPrompt).toContain("The crystal chandelier catches the light.");
    expect(videoPrompt).not.toContain("Narrator:");
    expect(videoPrompt).toContain("ล็อกเสียงบรรยายให้คงที่ทุกช็อต: ใช้ผู้บรรยายหญิงวัยผู้ใหญ่คนเดิม");
    expect(personVideoPrompt).toContain("exactly one small adult person or selected character only as a secondary scale cue");
    expect(personVideoPrompt).not.toContain("Product-only visuals");
    expect(personVideoPrompt).toContain("The crystal chandelier catches the light.");
    expect(personVideoPrompt).not.toContain("Narrator:");
    expect(personVideoPrompt.match(/ล็อกเสียงบรรยายให้คงที่ทุกช็อต:[^\n]+/)?.[0]).toEqual(
      videoPrompt.match(/ล็อกเสียงบรรยายให้คงที่ทุกช็อต:[^\n]+/)?.[0],
    );
    expect(fallbackPersonPrompt).toContain("single designated person shot");
  });

  it("strips speaker labels from multi-line product-showcase voiceover only", () => {
    expect(stripStagedDialogueSpeakerLabels("มินตรา: ฐานทรงสี่เหลี่ยมเป็นเส้นสายหลัก\nNarrator: แสงสะท้อนบนพื้นผิว")).toBe(
      "ฐานทรงสี่เหลี่ยมเป็นเส้นสายหลัก\nแสงสะท้อนบนพื้นผิว",
    );
  });
});
