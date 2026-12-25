import { expect, it, vi } from "vitest";
import { z } from "zod";
import { callLLMStructured, LLMStructuredOutputError } from "./callLLMStructured";
import { generateMarketplaceStoryAnimationOptions } from "./marketplaceAutoReviewStoryAnimationDirector";

vi.mock("./marketplaceAutoReviewService", () => ({
  getMarketplaceAutoReviewRun: async () => ({
    metadataJson: { stagedSequentialStoryboard: { shots: [{ shotId: 2 }] } },
  }),
}));
vi.mock("./callLLMStructured", async importOriginal => ({
  ...await importOriginal<typeof import("./callLLMStructured")>(),
  callLLMStructured: vi.fn(),
}));

const request = {
  runId: "test",
  shotId: 2,
  auth: { userId: 1, tenantId: "tenant" },
  instruction: 'แสดง "สีดำ" และ "งาช้าง"',
};

it("builds validated previews from quoted copy when scenes are missing", async () => {
  const invalid = z.object({ scenes: z.array(z.string()) }).safeParse({});
  vi.mocked(callLLMStructured).mockRejectedValueOnce(
    new LLMStructuredOutputError("missing scenes", "{}", invalid.error)
  );
  const { options } = await generateMarketplaceStoryAnimationOptions(request);
  expect(options.map(option => option.templateId)).toEqual(["kinetic_typography", "chat_conversation"]);
  expect(options[0].templateParams.words).toEqual(["สีดำ", "งาช้าง"]);
  expect(options.every(option => option.previewConfig.layers.length > 0)).toBe(true);
});

it("propagates service failures", async () => {
  vi.mocked(callLLMStructured).mockRejectedValueOnce(new Error("service unavailable"));
  await expect(generateMarketplaceStoryAnimationOptions(request)).rejects.toThrow("service unavailable");
});
