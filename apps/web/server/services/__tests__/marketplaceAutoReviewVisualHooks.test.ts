import { describe, expect, it, vi } from "vitest";
import { editOpeningFrame, hookMechanisms, openingHookSchema, openingWindow, type OpeningHook } from "../../../shared/marketplaceAutoReview/visualHooks";
import { hookPolicy, openingStill, planOpeningHooks, readOpeningHook } from "../marketplaceAutoReviewVisualHooks";
import { marketplaceAutoReviewWorkerInputSchema } from "../marketplaceAutoReviewWorkerJob";
import { buildStagedPlanView, generateStagedStoryArcPlanWithLLM } from "../marketplaceAutoReviewStoryArcPlanner";
import { compileStagedImagePrompt, compileStagedVideoPrompt } from "../marketplaceAutoReviewStagedPromptCompiler";
import { callLLMStructured } from "../callLLMStructured";

vi.mock("../callLLMStructured", () => ({ callLLMStructured: vi.fn() }));
vi.mock("../skillRegistry", () => ({
  syncSingleSkillIfChanged: vi.fn().mockResolvedValue({}),
  getSkillByIdAsync: vi.fn().mockResolvedValue({ systemPrompt: "Write review concepts." }),
}));

const hook: OpeningHook = {
  version: 1, resolvedIntensity: "attention", mechanism: "macro_reveal",
  firstFrame: "Glass skyline", tension: "Follow the reflection",
  firstClue: "Silver nozzle appears", payoff: "Reveal the perfume bottle",
  subjectLink: "Distinctive nozzle", reason: "Focus on design",
};
const option = {
  conceptId: "id-1", title: "Perfume", angle: "Macro", storySummary: "Explore the bottle",
  dialoguePreview: "A glass skyline becomes a bottle as the camera pulls back.",
  openingHook: hook,
};
const request = {
  runId: "run-hooks", userId: 7, tenantId: "tenant-1", model: "test-model",
  product: { productId: "perfume", productName: "Perfume", imageUrls: [] },
  referenceManifestHash: "refs", hookIntensity: "attention" as const,
};

describe("Auto Review opening hooks", () => {
  it("supports all techniques, requires a custom name, ignores malformed optional data", () => {
    expect(hookMechanisms).toHaveLength(16);
    for (const mechanism of hookMechanisms) {
      expect(openingHookSchema.safeParse({ ...hook, mechanism, customName: "Original" }).success).toBe(true);
    }
    expect(readOpeningHook({ ...hook, mechanism: "custom" }, "product_review")).toEqual({});
    expect(readOpeningHook({ ...hook, firstFrame: "x".repeat(301) }, "product_review")).toEqual({});
    expect(readOpeningHook({ ...hook, version: 2 }, "product_review")).toEqual({});
  });

  it.each(["product_showcase", "tips_knowledge_commerce", "documentary_visual_explainer", "product_inspired"])("respects %s evidence constraints", mode => {
    expect(hookPolicy(mode, "extreme_fantasy").levels).toEqual(["attention"]);
    expect(readOpeningHook({ ...hook, mechanism: "extreme_action" }, mode)).toEqual({});
  });

  it.each(["giant_product", "miniature_world"] as const)("excludes %s even in fantasy and saved openings", mechanism => {
    const openingHook = { ...hook, mechanism, resolvedIntensity: "extreme_fantasy" as const };
    expect(hookPolicy("product_review", "auto").mechanisms).not.toContain(mechanism);
    expect(readOpeningHook(openingHook, "product_review", "extreme_fantasy")).toEqual({});
    const shot = { shotId: 1, visualSummary: "Bottle on a shelf" };
    expect(openingStill({ openingHook }, shot)).toBe(shot);
  });

  it("keeps short shots short and moves recent techniques behind alternatives", () => {
    expect(openingWindow(1.5)).toEqual([0, 0.5, 1, 1.5]);
    expect(openingWindow(6)).toEqual(openingWindow(3));
    const prompt = planOpeningHooks({ mode: "product_review", requested: "attention", count: 3, previous: [option], seed: "1" });
    expect(prompt.split("Suggested order: ")[1].split(".")[0]).not.toContain("macro_reveal");
  });

  it.each([3, 5] as const)("preserves %i options through the actual planner schema", async count => {
    vi.mocked(callLLMStructured).mockImplementationOnce(async input => {
      const conceptOptions = Array.from({ length: count }, (_, i) => ({
        ...option, conceptId: "id-" + i, openingHook: i ? hook : { version: 2 },
      }));
      return { data: input.zodSchema.parse({ conceptOptions }), creditsUsed: 1, modelId: "model", providerName: "test" } as never;
    });
    const plan = await generateStagedStoryArcPlanWithLLM({ ...request, hookConceptCount: count, conceptsOnly: true });
    expect(plan.conceptOptions).toHaveLength(count);
    expect(plan.conceptOptions?.[0].openingHook).toBeUndefined();
    expect(plan.conceptOptions?.[1].openingHook).toEqual(hook);
  });

  it("binds only the frame edit to the selected concept through worker, plan, image and motion", async () => {
    const selectedConcept = editOpeningFrame(option, { ...hook, firstFrame: "Prism at dawn", payoff: "Untrusted" })!;
    expect(selectedConcept.openingHook.payoff).toBe(hook.payoff);
    const job = marketplaceAutoReviewWorkerInputSchema.parse({
      operation: "staged_story_redraft", runId: request.runId, expectedStateDigest: "digest",
      requestIdempotencyKey: "hook-retry-1", selectedConcept,
    });
    expect(job).toMatchObject({ selectedConcept });
    vi.mocked(callLLMStructured).mockImplementation(async input => {
      const review = JSON.parse(input.userMessage).shotsToReview;
      const data = review ? { reviews: review.map(({ shotId }: { shotId: number }) => ({ shotId, verdict: "natural", issue: "none" })) } : {
        storySummary: "Explore the perfume bottle and its shape.",
        selectedConceptId: option.conceptId,
        shots: Array.from({ length: 9 }, (_, i) => ({ shotId: i + 1, title: "Scene", storySummary: "Story action", visualSummary: "Original action", dialogue: "One line." })),
      };
      return { data, creditsUsed: 1, modelId: "model", providerName: "test" } as never;
    });
    const plan = await generateStagedStoryArcPlanWithLLM({ ...request, revision: 2, selectedConcept });
    expect(buildStagedPlanView(plan)).toMatchObject({ planRevision: 2, openingHook: selectedConcept.openingHook });
    const shot = plan.shots[0];
    const image = compileStagedImagePrompt({ plan, shot }).prompt;
    expect(image).toContain("Prism at dawn");
    expect(image).not.toContain(hook.firstClue);
    const video = compileStagedVideoPrompt({ plan, shot, imageArtifactHash: "image" }).prompt;
    expect(video).toContain(hook.tension);
    expect(video).toContain(hook.firstClue);
    expect(shot.dialogue).not.toContain(hook.firstClue);
    expect(openingStill(plan, plan.shots[1])).toBe(plan.shots[1]);
  });
});
