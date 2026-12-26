import { savedAnimationStyle } from "../../shared/marketplaceAutoReview/animationStyles";
import { examples } from "../../scripts/storyOverlayExamples";
import { storyOverlays, type StoryOverlay } from "../../shared/marketplaceAutoReview/storyOverlays";
import { RemotionTemplateConfigSchema } from "../../shared/remotion/layerTemplateSchemas";
import { planHybridShots } from "./marketplaceAutoReviewHybridShotPlanner";

import { editorialFinishIds } from "../../shared/marketplaceAutoReview/editorialTitles";
import { marketplaceStoryAnimationCandidateSchema, marketplaceStoryAnimationSettingSchema } from "../../shared/marketplaceAutoReview/storyAnimation";
import { buildMarketplaceStoryAnimationLayers, buildMarketplaceStoryAnimationPreviewConfig } from "./marketplaceAutoReviewStoryAnimationTemplates";
import sharp from "sharp";
import { storageReadBuffer } from "../storage";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { callLLMStructured, LLMStructuredOutputError } from "./callLLMStructured";
import { generateMarketplaceStoryAnimationOptions, suggestMarketplaceAnimationInstruction } from "./marketplaceAutoReviewStoryAnimationDirector";

vi.mock("../storage", () => ({ storageReadBuffer: vi.fn() }));
vi.mock("./marketplaceAutoReviewService", () => ({
  getMarketplaceAutoReviewRun: async () => ({
    metadataJson: { stagedSequentialStoryboard: { shots: [{
      shotId: 2,
      imageArtifactUrl: "/uploads/frame.jpg",
      approvedShotAction: "หมุนตัว",
      storySummary: "ลองเสื้อ",
      dialogue: "Nida: สีดำ",
    }, { shotId: 3 }, {
      shotId: 4,
      imageArtifactUrl: "/api/storage/files/marketplace-auto-review/tenant/test/media/image/staged-shot-4-abc",
      storySummary: "เดินผ่านกระจก",
    }, {
      shotId: 5,
      imageArtifactUrl: "/api/storage/files/marketplace-auto-review/other/test/media/image/staged-shot-5-abc",
    }] } },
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
  expect(options.slice(0, 2).map(option => option.templateParams.finish)).toEqual(["champagne", "opal"]);
  expect(options.slice(2).map(option => option.templateId)).toEqual(["kinetic_typography", "chat_conversation"]);
  expect(options[0].templateParams.words).toEqual(["สีดำ", "งาช้าง"]);
  for (const { previewConfig, ...option } of options) {
    expect(previewConfig.layers.length).toBeGreaterThan(0);
    expect(marketplaceStoryAnimationCandidateSchema.parse(option)).toEqual(option);
  }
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

it("passes private frame bytes and a distinct direction for the next shot", async () => {
  const frame = await sharp({ create: {
    width: 32, height: 48, channels: 3, background: "green",
  } }).png().toBuffer();
  vi.mocked(storageReadBuffer).mockResolvedValueOnce(frame);
  const input = { ...request, publicUrl: "https://smartaihub.app" };
  vi.mocked(callLLMStructured).mockClear();
  const contexts = [];
  for (const shotId of [2, 4]) {
    vi.mocked(callLLMStructured).mockResolvedValueOnce({ data: { instruction: "test" } } as any);
    await suggestMarketplaceAnimationInstruction({ ...input, shotId });
    const message = vi.mocked(callLLMStructured).mock.calls.at(-1)![0].userMessage as any;
    contexts.push(JSON.parse(message[0].text));
    if (shotId === 4) {
      expect(message[1].image_url.url).toMatch(/^data:image\/jpeg;base64,\/9j/);
      expect(message[1].image_url.url).not.toContain("/api/storage/files/");
    }
  }
  expect(contexts[1].otherShots).toContainEqual(expect.objectContaining({ shotId: 2, story: "ลองเสื้อ" }));
  expect(contexts[1].suggestedApproach).not.toEqual(contexts[0].suggestedApproach);
  expect(storageReadBuffer).toHaveBeenCalledWith("marketplace-auto-review/tenant/test/media/image/staged-shot-4-abc");
  await expect(suggestMarketplaceAnimationInstruction({ ...input, shotId: 5 }))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(storageReadBuffer).toHaveBeenCalledTimes(1);
  vi.mocked(storageReadBuffer).mockResolvedValueOnce(null);
  await expect(suggestMarketplaceAnimationInstruction({ ...input, shotId: 4 }))
    .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  expect(callLLMStructured).toHaveBeenCalledTimes(2);
});

it.each(editorialFinishIds)("renders the %s preview with identical final shot timing and safe Thai copy", finish => {
  const input = {
    templateId: "kinetic_typography",
    templateParams: { finish, words: ["แต่ยังเห็นเดรสข้างในชัดอยู่", "<b>ดำ & งาช้าง</b>"] },
    durationSeconds: 12,
    fps: 30,
  };
  const preview = buildMarketplaceStoryAnimationPreviewConfig(input);
  const rendered = buildMarketplaceStoryAnimationLayers({ ...input, startFrame: 120 });
  expect(rendered).toEqual(preview.layers.map(layer => ({ ...layer, startFrame: layer.startFrame + 120 })));
  expect(rendered).toHaveLength(4);
  expect(rendered.every(layer => layer.startFrame + layer.durationFrames <= 480)).toBe(true);
  const markup = rendered.map(layer => layer.type === "svg" ? layer.markup : "").join("");
  expect(markup).toContain("&lt;b&gt;ดำ &amp; งาช้าง&lt;/b&gt;");
  expect(markup).not.toContain("<b>");
  expect(markup.replace(/<[^>]+>/g, "").replace(/\s/g, "")).toContain("แต่ยังเห็นเดรสข้างในชัดอยู่");
});

it.each(Object.keys(storyOverlays) as StoryOverlay[])("previews and compiles %s without AI or rewrites", async preset => {
  const instruction = examples[preset].join("\n");
  const calls = vi.mocked(callLLMStructured).mock.calls.length;
  const { options } = await generateMarketplaceStoryAnimationOptions({ ...request, instruction, preset });
  expect(callLLMStructured).toHaveBeenCalledTimes(calls);
  expect(options.map(option => option.templateParams.placement)).toEqual(
    preset === "pointer" ? ["lower", "lower", "upper", "upper"] : ["lower", "upper"]
  );
  expect(new Set(options.map(option => JSON.stringify(option.previewConfig.layers))).size).toBe(options.length);
  for (const { previewConfig, ...option } of options) {
    expect(option.templateParams.lines).toEqual(examples[preset]);
    expect(previewConfig.layers).toHaveLength(1);
    const layer = previewConfig.layers[0];
    if (layer.type !== "svg") throw new Error("missing overlay");
    expect(layer.markup).toContain("--remotion-progress");
    for (const line of examples[preset]) expect(layer.markup).toContain(`>${line}</text>`);
    const saved = marketplaceStoryAnimationSettingSchema.parse({
      enabled: true, shotId: 2, instruction, text: option.label,
      templateId: option.templateId, templateParams: option.templateParams,
    });
    const template = RemotionTemplateConfigSchema.parse({
      ...previewConfig, durationInFrames: 600,
      layers: [0, 300].map(startFrame => ({
        id: `clip-${startFrame}`, type: "video", startFrame, durationFrames: 300,
        x: 0, y: 0, width: 100, height: 100, src: "https://example.com/shot.mp4",
      })),
    });
    const result = planHybridShots({
      shots: [2, 3].map(shotId => ({ shotId, dialogue: "", durationSeconds: 10 })),
      template, revision: 1, hashes: ["a", "b"], occupied: new Set(), layerLimit: 4,
      storyAnimations: [saved, { ...saved, shotId: 3 }],
    });
    expect(result.layers).toEqual([2, 3].map((shotId, index) => ({
      ...layer, startFrame: index * 300, id: `${layer.id}-${shotId}`,
    })));
  }
});

it("escapes display copy and rejects invalid structured facts without fallback", async () => {
  const { options } = await generateMarketplaceStoryAnimationOptions({
    ...request, preset: "speaker", instruction: "<b> & ชื่อ",
  });
  expect(JSON.stringify(options[0].previewConfig)).toContain("&lt;b&gt; &amp; ชื่อ");
  for (const instruction of ["101%\nยอด", "NaN%\nยอด", "50%", "50%\nยอด\nเกิน"]) {
    await expect(generateMarketplaceStoryAnimationOptions({ ...request, preset: "gauge", instruction }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  await expect(generateMarketplaceStoryAnimationOptions({ ...request, preset: "orbit", auth: { userId: 1 } }))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("shuffles only new choices grounded in the saved shot without requiring an image", async () => {
  const choice = { preset: "doodle", lines: ["สีดำ"], placement: "upper" };
  vi.mocked(callLLMStructured).mockResolvedValueOnce({ data: { choices: [
    { ...choice, lines: ["ลด 50%"] }, { ...choice, preset: "comic" }, choice,
  ] } } as never);
  const input = { ...request, instruction: "", shuffle: true, preset: "comic" as const };
  const result = await generateMarketplaceStoryAnimationOptions(input);
  expect(result.options[0].templateParams).toEqual(choice);
  expect(result.skillSlug).toBe("story-overlay-shuffle");
  const payload = JSON.parse(String(vi.mocked(callLLMStructured).mock.calls.at(-1)![0].userMessage));
  expect(payload.copySource).toEqual(["สีดำ"]);
  expect(payload.catalog.join(" ")).not.toContain("comic:");
  vi.mocked(callLLMStructured).mockResolvedValueOnce({ data: { choices: [{ ...choice, lines: ["ลด 50%"] }] } } as never);
  await expect(generateMarketplaceStoryAnimationOptions(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

it("locks the chosen preset and validates its verbatim display copy before preview", async () => {
  const input = {...request, publicUrl:"https://smartaihub.app", styleId:"doodle" as const};
  vi.mocked(callLLMStructured).mockResolvedValueOnce({ data: {instruction:"สีดำ"} } as never);
  const suggestion = await suggestMarketplaceAnimationInstruction(input);
  const call = vi.mocked(callLLMStructured).mock.calls.at(-1)![0];
  expect(JSON.parse((call.userMessage as any)[0].text)).toMatchObject({
    styleId:"doodle", max:1, length:18, copySource:["สีดำ"], templates:["story_overlay"],
  });
  expect(call.zodSchema.safeParse({instruction:"แสดงสีดำแล้วจางออก"}).success).toBe(false);
  expect(call.zodSchema.safeParse({instruction:"สีดำ\nสีดำ"}).success).toBe(false);
  const result = await generateMarketplaceStoryAnimationOptions({...request, ...suggestion, preset:"doodle"});
  expect(result.options.map(option=>option.templateParams.preset)).toEqual(["doodle","doodle"]);
  vi.mocked(callLLMStructured).mockResolvedValueOnce({data:{instruction:"ลดครึ่งราคา"}} as never);
  await expect(suggestMarketplaceAnimationInstruction(input)).rejects.toMatchObject({code:"BAD_REQUEST"});
});

it("limits the director and output to the selected template and prevents unrelated title comparisons", async () => {
  vi.mocked(callLLMStructured).mockResolvedValueOnce({data:{instruction:'แสดง "สีดำ"'}} as never);
  const suggested = await suggestMarketplaceAnimationInstruction({...request,publicUrl:"https://smartaihub.app",styleId:"steps"});
  expect(suggested.instruction).toContain("เผยขั้นตอน");
  const base={motion:{intensity:"low",camera:"static"},label:"ขั้นตอน",rationale:"ลำดับ"};
  vi.mocked(callLLMStructured).mockResolvedValueOnce({data:{scenes:[{sceneId:"2",candidates:[
    {...base,templateId:"kinetic_typography",templateParams:{words:["ผิดแบบ"]}},
    {...base,templateId:"how_to_steps",templateParams:{steps:["สีดำ"]}},
  ]}]}} as never);
  const result = await generateMarketplaceStoryAnimationOptions({...request, ...suggested,styleId:"steps"});
  const call = vi.mocked(callLLMStructured).mock.calls.at(-1)![0];
  expect(JSON.parse(String(call.userMessage)).availableTemplates.map((item:any)=>item.id)).toEqual(["how_to_steps"]);
  expect(result.options.map(o=>o.templateId)).toEqual(["how_to_steps"]);
  vi.mocked(callLLMStructured).mockResolvedValueOnce({data:{scenes:[]}} as never);
  await expect(generateMarketplaceStoryAnimationOptions({...request,styleId:"chart"})).rejects.toMatchObject({code:"BAD_GATEWAY"});
});

it("keeps the selected platform and title variant when falling back to quoted text", async () => {
  for(const styleId of ["whatsapp","imessage","keywords","champagne"] as const){
    vi.mocked(callLLMStructured).mockResolvedValueOnce({data:{scenes:[]}} as never);
    const {options}=await generateMarketplaceStoryAnimationOptions({...request,styleId});
    expect(options.length).toBeGreaterThan(0);
    for(const option of options) expect(savedAnimationStyle(option)).toBe(styleId);
  }
});
