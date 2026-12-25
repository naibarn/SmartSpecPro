import { expect, it, vi } from "vitest";
import { z } from "zod";
import { callLLMStructured, LLMStructuredOutputError } from "./callLLMStructured";
import { generateMarketplaceStoryAnimationOptions, suggestMarketplaceAnimationInstruction } from "./marketplaceAutoReviewStoryAnimationDirector";

vi.mock("./marketplaceAutoReviewService", () => ({
  getMarketplaceAutoReviewRun: async () => ({
    metadataJson: { stagedSequentialStoryboard: { shots: [{
      shotId: 2,
      imageArtifactUrl: "/uploads/frame.jpg",
      approvedShotAction: "หมุนตัว",
      storySummary: "ลองเสื้อ",
      dialogue: "Nida: สีดำ",
    }, { shotId: 3 }] } },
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

vi.mock("./enabledLlmModels", async importOriginal => ({
  ...await importOriginal<typeof import("./enabledLlmModels")>(),
  loadEnabledLlmModelRows: async () => [],
}));
vi.mock("./intelligentModelSelector", async importOriginal => ({
  ...await importOriginal<typeof import("./intelligentModelSelector")>(),
  selectLlmModelCandidates: () => ["vision"],
}));

it("directs the selected shot with its image and saved storyboard fields", async () => {
  const data = { instruction: "เผยสีดำเมื่อหมุนตัว" };
  vi.mocked(callLLMStructured).mockResolvedValueOnce({ data } as any);
  const input = { ...request, publicUrl: "https://smartaihub.app" };
  expect(await suggestMarketplaceAnimationInstruction(input)).toEqual(data);
  const call = vi.mocked(callLLMStructured).mock.calls.at(-1)![0];
  expect(call.systemPrompt).toContain("Video Project Motion Director");
  expect(call.userMessage).toEqual([
    { type: "text", text: expect.stringContaining("หมุนตัว") },
    { type: "image_url", image_url: { url: "https://smartaihub.app/uploads/frame.jpg", detail: "high" } },
  ]);
  expect(JSON.parse((call.userMessage as any)[0].text)).toMatchObject({
    storySummary: "ลองเสื้อ", dialogue: "Nida: สีดำ", shotId: 2,
  });
  await expect(suggestMarketplaceAnimationInstruction({ ...input, shotId: 3 }))
    .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
});
