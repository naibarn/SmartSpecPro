import { describe, expect, it } from "vitest";
import { isRetryableError } from "../jobControlPlane";
import {
  buildStagedImagePrompt,
  buildStagedVideoPrompt,
  type StagedStoryArcPlan,
  type StagedStoryArcShot,
} from "../marketplaceAutoReviewStoryArcPlanner";
import {
  buildValidatedStagedImagePromptFallback,
  getStagedImagePromptValidationIssues,
} from "../marketplaceAutoReviewStagedPromptCompiler";
import { resolveImageModelMaxPromptLength } from "../modelPromptBudget";

const plan = {
  planRevision: 1,
  storyPlanHash: "story-hash",
  storySummary: "An approved story summary with substantial background context. ".repeat(30),
  product: { productName: "Reference product", description: "Product facts. ".repeat(40) },
  languagePlan: { summaryLanguage: "en", dialogueLanguage: "en", promptLanguage: "en" },
  cast: [
    { castId: "cast-1", name: "Adult lead", role: "host", descriptor: "distinct visual identity and wardrobe. ".repeat(10) },
    { castId: "cast-2", name: "Adult guest", role: "guest", descriptor: "distinct visual identity and wardrobe. ".repeat(10) },
    { castId: "cast-3", name: "Child", role: "support", ageRange: "7 years old", depictsMinor: true, descriptor: "quiet supporting character. ".repeat(10) },
  ],
} as unknown as StagedStoryArcPlan;

const shot = {
  shotId: 2,
  productInShot: true,
  storySummary: "The approved story beat for this shot. ".repeat(30),
  visualSummary: "The product is visible during the main action. ".repeat(30),
  movementDirection: "The adult performs the action. ".repeat(20),
  cameraDirection: "Medium shot with a clear angle. ".repeat(10),
  dialogue: "Adult lead: This is the approved dialogue. ".repeat(30),
  castInShot: ["cast-1", "cast-2", "cast-3"],
} as unknown as StagedStoryArcShot;

const customManifest = [
  { url: "https://reference.invalid/product.png", role: "product", label: "product", active: true },
  { url: "https://reference.invalid/lead.png", role: "character", label: "adult lead", active: true },
  { url: "https://reference.invalid/guest.png", role: "character", label: "adult guest", active: true },
  { url: "https://reference.invalid/child.png", role: "character", label: "child", active: true },
];

describe("staged image prompt fallback recovery", () => {
  it("validates image prompts against the selected media model limit", () => {
    const base =
      "Create a vertical 9:16 image using @Image1 as the reference. Camera framing and lighting are clear. Do not add text or captions. ";
    const prompt15k = `${base}${"scene detail ".repeat(1_100)}`;
    const prompt25k = `${base}${"scene detail ".repeat(1_850)}`;
    const nanoBanana3Limit = resolveImageModelMaxPromptLength("google-banana-3");
    const gptImage2Limit = resolveImageModelMaxPromptLength("gpt-image-2-text-to-image");

    expect(nanoBanana3Limit).toBe(20_000);
    expect(gptImage2Limit).toBe(32_000);
    expect(prompt15k.length).toBeGreaterThan(4_000);
    expect(getStagedImagePromptValidationIssues(prompt15k)).toContain("prompt_too_long");
    expect(getStagedImagePromptValidationIssues(prompt15k, nanoBanana3Limit)).toEqual([]);
    expect(prompt25k.length).toBeGreaterThan(nanoBanana3Limit);
    expect(getStagedImagePromptValidationIssues(prompt25k, nanoBanana3Limit)).toContain("prompt_too_long");
    expect(getStagedImagePromptValidationIssues(prompt25k, gptImage2Limit)).toEqual([]);
  });

  it("compacts an over-budget fallback while retaining references and minor safety", () => {
    const fullPrompt = buildStagedImagePrompt({ plan, shot, customManifest });
    expect(getStagedImagePromptValidationIssues(fullPrompt)).toContain("prompt_too_long");

    const fallback = buildValidatedStagedImagePromptFallback({ plan, shot, customManifest });

    expect(fallback.length).toBeLessThanOrEqual(4000);
    expect(getStagedImagePromptValidationIssues(fallback)).toEqual([]);
    expect(fallback).toContain("@Image1");
    expect(fallback).toContain("@Image2");
    expect(fallback).toMatch(/adult supervision/i);
    expect(fallback).toMatch(/Do not add text, captions, subtitles/i);
  });

  it("keeps the selected mascot visually separate from the speaking cast in documentary prompts", () => {
    const documentaryPlan = {
      ...plan,
      contentMode: "documentary_visual_explainer",
      creativeMetadata: {
        documentaryMascotName: "Pinky",
        documentaryMascotDescription: "small cream-colored rabbit guide",
      },
    } as unknown as StagedStoryArcPlan;
    const documentaryShot = {
      ...shot,
      durationSeconds: 10,
      dialogue: "Adult lead: This is the approved dialogue.",
      castInShot: ["cast-1", "cast-2"],
    } as StagedStoryArcShot;
    const imagePrompt = buildStagedImagePrompt({
      plan: documentaryPlan,
      shot: documentaryShot,
      customManifest,
    });
    const videoPrompt = buildStagedVideoPrompt({
      plan: documentaryPlan,
      shot: documentaryShot,
      productReferenceCount: 1,
    });

    expect(imagePrompt).toContain("Pinky");
    expect(imagePrompt).toContain("small, silent visual helper");
    expect(imagePrompt).toContain("Adult lead");
    expect(imagePrompt).toContain("Adult guest");
    expect(imagePrompt).toContain("at least 75%");
    expect(videoPrompt).toContain("Pinky");
    expect(videoPrompt).toContain("no dialogue");
    expect(videoPrompt).toContain("This is the approved dialogue.");
    expect(videoPrompt).toContain("Do not change any speaker's identity or role.");
  });

  it("classifies known image prompt output failures as retryable worker errors", () => {
    expect(
      isRetryableError(new Error("MARKETPLACE_IMAGE_PROMPT_GENERATION_FAILED:prompt_too_long"))
    ).toBe(true);
    expect(
      isRetryableError(new Error("MARKETPLACE_SINGLE_SHOT_SKILL_OUTPUT_INVALID"))
    ).toBe(true);
  });
});
