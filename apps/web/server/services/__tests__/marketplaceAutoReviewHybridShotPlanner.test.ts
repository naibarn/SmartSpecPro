import { remotionRenderVideoWorkerInputSchema } from "../../../../../packages/remotion-render/src/remotionRenderVideoSchema";
import { describe, expect, it, vi } from "vitest";
import { StartAutoStoryboardReviewInputSchema } from "../../../shared/hyperframes/runtimeApiSchemas";
import {
  submitStagedRemotionFinalRender,
  type SubmitStagedRemotionFinalRenderInput,
} from "../marketplaceAutoReviewStagedRemotionRender";
vi.mock("../../db", () => ({ db: {} }));

const oil = "น้ำมันเครื่องไหลผ่านไส้กรอง";
async function render(
  overrides: Partial<SubmitStagedRemotionFinalRenderInput> = {}
) {
  const queueJob = vi.fn(async (_input: any) => ({
    created: true,
    job: { id: "job-1" } as any,
  }));
  const shots = overrides.shots ?? [
    { shotId: 3, dialogue: "วันนี้มาดูเครื่องยนต์กัน" },
    { shotId: 1, dialogue: oil, visualIntent: "แสดงเครื่องยนต์ด้านข้าง" },
    { shotId: 2, dialogue: "ความจุ 4 ลิตร" },
  ];
  const result = await submitStagedRemotionFinalRender(
    {
      runId: "run-1",
      tenantId: "tenant-1",
      planRevision: 2,
      videoClipUrls: shots.map(
        s => "https://cdn.example.com/" + s.shotId + ".mp4"
      ),
      shots,
      includeAudio: false,
      ...overrides,
    },
    {
      stageClip: async () => ({ durationSec: 5, sha256: "a".repeat(64) }),
      queueJob,
    }
  );
  expect(queueJob).toHaveBeenCalledTimes(1);
  const {
    idempotencyKey,
    tenantId,
    requestedByUserId,
    isAdminRequester,
    ...payload
  } = queueJob.mock.calls[0][0];
  const worker = remotionRenderVideoWorkerInputSchema.parse(payload);
  return { result, worker, layers: worker.remotionTemplate.layers };
}

describe("SPEC-332 staged hybrid overlays", () => {
  it("only accepts a boolean opt-in", () => {
    const parse = (hybridShotPlanning: unknown) =>
      StartAutoStoryboardReviewInputSchema.safeParse({
        productId: "product-1",
        hybridShotPlanning,
      });
    expect(parse(true).data?.hybridShotPlanning).toBe(true);
    expect(parse("true").success).toBe(false);
  });
  it("leaves the legacy worker payload unchanged when disabled", async () => {
    const legacy = await render();
    const off = await render({ hybridShotPlanning: false });
    expect(off.worker.remotionTemplate).toEqual(legacy.worker.remotionTemplate);
    expect(off.result.hybridPlan).toBeUndefined();
    expect(off.layers).toHaveLength(3);
  });
  it("keeps source order and audio, times an oil flow diagram and exact capacity label to the probed frames", async () => {
    const { result, worker, layers } = await render({
      hybridShotPlanning: true,
    });
    expect(layers.slice(0, 3)).toEqual((await render()).layers);
    expect(worker.durationInFrames).toBe(450);
    expect(result.hybridPlan).toMatchObject({
      version: 1,
      revision: 2,
      jobId: "job-1",
      templateHash: worker.remotionTemplateHash,
      shots: [
        { shotId: 3, renderMode: "realistic" },
        { shotId: 1, overlayPlan: { kind: "diagram" } },
        { shotId: 2, overlayPlan: { kind: "callout" } },
      ],
    });
    expect(layers[3]).toMatchObject({
      type: "svg",
      animation: "drawPath",
      startFrame: 158,
      durationFrames: 134,
    });
    expect(layers[3].type === "svg" && layers[3].markup).not.toContain(oil);
    expect(layers[4]).toMatchObject({ type: "text", content: oil });
    expect(layers[6].type === "text" && layers[6].content).toBe(
      "ความจุ 4 ลิตร"
    );
  });
  it("preserves faces, multi-speaker scenes and unsafe or unreadable labels", async () => {
    const { layers } = await render({
      hybridShotPlanning: true,
      shots: [
        { shotId: 1, dialogue: oil, visualIntent: "เน้นสีหน้า" },
        { shotId: 2, dialogue: oil.repeat(3) },
        { shotId: 3, dialogue: oil + "<svg>" },
        {
          shotId: 4,
          dialogue: oil,
          dialogueTurns: ["a", "b"].map(speakerName => ({
            speakerName,
            line: oil,
          })),
        },
      ],
    });
    expect(layers).toHaveLength(4);
  });
  it("gives priority to manual overlays and mandatory disclosure", async () => {
    const { layers } = await render({
      hybridShotPlanning: true,
      overlayText: { content: "logo" },
      aiDisclosureText: "AI",
    });
    expect(layers).toHaveLength(5);
  });
  it("never exceeds the renderer layer limit", async () => {
    const { layers, result } = await render({
      hybridShotPlanning: true,
      shots: Array.from({ length: 14 }, (_, i) => ({
        shotId: i + 1,
        dialogue: oil,
      })),
    });
    expect(layers).toHaveLength(40);
    expect(result.hybridPlan?.shots.at(-1)?.reason).toBe("layer_budget");
  });
});
