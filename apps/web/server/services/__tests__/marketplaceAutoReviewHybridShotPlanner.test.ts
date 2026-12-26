import {
  approvedInsertSource,
  insertPromptReceipt,
  selectHybridInsert,
} from "../marketplaceAutoReviewHybridInsert";
import { checkHybridOutput } from "../../../../../packages/remotion-render/src/hybridInsertQa";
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
      stageImage: async () => ({ sha256: "c".repeat(64) }),
      stageAudio: async () => ({ sha256: "b".repeat(64) }),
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
      version: 3,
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
    expect(layers[7].type === "text" && layers[7].content).toBe(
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
  it("adds a mouthless animated guide on at most two spaced explanatory shots", async () => {
    const { result, worker, layers } = await render({
      hybridShotPlanning: true,
      shots: [
        { shotId: 1, dialogue: oil, visualIntent: "ชี้ไปทางซ้าย" },
        { shotId: 2, dialogue: "ความจุ 4 ลิตร" },
        { shotId: 3, dialogue: oil, visualIntent: "สาธิตจริงและถือสินค้า" },
        { shotId: 4, dialogue: "ขั้นตอนดูแลอย่างใส่ใจ" },
      ],
    });
    const mascots = layers.filter(layer => layer.id.startsWith("mascot-shot-"));
    expect(result.hybridPlan).toMatchObject({
      version: 3,
      plannerSignals: {
        mascotEligibleShotIds: [1, 2, 4],
        mascotSelectedShotIds: [1, 4],
        mascotSkipped: [{ shotId: 2, reason: "adjacent_mascot" }],
      },
    });
    expect(mascots).toHaveLength(2);
    expect(mascots[0]).toMatchObject({
      type: "svg",
      animation: "pulse",
      x: 82,
      y: 36,
      width: 14,
      height: 13,
    });
    expect(mascots[0].type === "svg" && mascots[0].markup).not.toMatch(
      /mouth|lip[-_ ]?sync|voice/i
    );
    expect(result.hybridPlan?.shots[0]).toMatchObject({
      mascotPlan: {
        pose: "point_left",
        anchor: "middle_right",
        motion: "gentle_pulse",
        sourceRef: "visual-language:precision_guide/v1",
        assetHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
    expect(result.hybridPlan?.shots[3]).toMatchObject({
      mascotPlan: {
        visualLanguage: "warm_guide/v1",
        pose: "wave",
      },
    });
    expect(worker.remotionTemplate.id).toBe("staged-hybrid-inserts-v2");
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

describe("SPEC-332 product comparison overlays", () => {
  it("adds an animated palette overlay during two-speaker dialogue", async () => {
    const { result, layers } = await render({
      hybridShotPlanning: true,
      shots: [
        {
          shotId: 1,
          dialogue: "Nida: รุ่นนี้มีดำ เขียวเข้ม แล้วก็เบจ\nSunita: หยิบมาเรียงให้ดูทีละตัว",
          dialogueTurns: [
            { speakerName: "Nida", line: "รุ่นนี้มีดำ เขียวเข้ม แล้วก็เบจ" },
            { speakerName: "Sunita", line: "หยิบมาเรียงให้ดูทีละตัว" },
          ],
          visualIntent: "Compare the coat colors",
        },
        {
          shotId: 2,
          dialogue: "สีเบจเข้ากับเสื้อสีงาช้างและกางเกงดำ",
          dialogueTurns: [
            { speakerName: "Sunita", line: "สีเบจเข้ากับเสื้อสีงาช้างและกางเกงดำ" },
            { speakerName: "Nida", line: "ลองเดินดูไหม" },
          ],
          visualIntent: "Show the beige coat with the outfit",
        },
      ],
    });

    expect(result.hybridPlan?.shots.map(shot => shot.renderMode)).toEqual([
      "animation_overlay",
      "animation_overlay",
    ]);
    // Labels are embedded in staggered SVG swatches, one per color.
    const swatches = layers.flatMap(layer => layer.type === "svg" && layer.id.includes("-swatch-")
      ? [layer.markup.match(/<text[^>]*>([^<]+)<\/text>/)?.[1]] : []);
    expect(swatches).toEqual(["ดำ", "เขียวเข้ม", "เบจ", "เบจ", "งาช้าง", "ดำ"]);
    expect(layers.filter(layer => layer.type === "svg").every(layer => layer.animation === "fadeIn")).toBe(true);
  });

  it("keeps a close-up reaction shot clear", async () => {
    const { result, layers } = await render({
      hybridShotPlanning: true,
      shots: [{
        shotId: 1,
        dialogue: "สีดำและสีเบจ",
        dialogueTurns: [
          { speakerName: "Nida", line: "สีดำและสีเบจ" },
          { speakerName: "Sunita", line: "เข้าใจแล้ว" },
        ],
        visualIntent: "Close-up facial reaction while speaking",
      }],
    });

    expect(result.hybridPlan?.shots[0]).toMatchObject({
      renderMode: "realistic",
      reason: "preserve_performance",
    });
    expect(layers).toHaveLength(1);
  });
});

describe("SPEC-332 mixed Explainer inserts", () => {
  const shots = [
    { shotId: 5, dialogue: "ดูขวดนี้" },
    { shotId: 2, dialogue: oil, visualSummary: "ภาพตัดขวางภายในเครื่องยนต์" },
    { shotId: 4, dialogue: "ความจุ 4 ลิตร" },
  ];
  function prepared() {
    const metadata = {
      hybridShotPlanning: true,
      stagedPipeline: {
        plan: { planRevision: 2, shots },
        promptGeneration: {} as Record<string, unknown>,
        tasks: {
          "video:2": {
            status: "completed",
            resultUrl: "clip",
            taskId: "task-2",
            model: "model-1",
          },
        },
      },
      stagedSequentialStoryboard: {
        shots: [
          {
            shotId: 2,
            imagePrompt: "image",
            videoPrompt: "video",
            videoArtifactUrl: "clip",
          },
        ],
      },
    };
    for (const stage of ["image", "video"])
      metadata.stagedPipeline.promptGeneration[stage + ":2"] =
        insertPromptReceipt(metadata, 2, stage);
    return metadata;
  }
  const insert = approvedInsertSource(prepared(), 2);
  const mixed = shots.map(shot =>
    shot.shotId === 2 ? { ...shot, insert } : shot
  );
  it("requires both generated prompts and the completed task artifact", () => {
    const m = prepared();
    expect(insert?.taskId).toBe("task-2");
    m.stagedSequentialStoryboard.shots[0].imagePrompt = "edited";
    expect(approvedInsertSource(m, 2)).toBeUndefined();
    expect(
      approvedInsertSource({ ...prepared(), hybridShotPlanning: false }, 2)
    ).toBeUndefined();
    const changed = prepared();
    changed.stagedPipeline.tasks["video:2"].resultUrl = "different";
    expect(approvedInsertSource(changed, 2)).toBeUndefined();
  });
  it("does not turn a standalone documentary or adjacent scene into an insert", () => {
    const m = prepared();
    const detail = shots[1];
    m.stagedPipeline.plan.shots = [
      shots[0],
      detail,
      { ...detail, shotId: 3 },
      shots[2],
    ];
    expect(selectHybridInsert(m, 3)).toBeUndefined();
    Object.assign(m.stagedPipeline.plan, {
      contentMode: "documentary_visual_explainer",
    });
    expect(selectHybridInsert(m, 2)).toBeUndefined();
  });
  it("uses the approved full-frame clip once with off-camera native dialogue", async () => {
    const { result, layers, worker } = await render({
      hybridShotPlanning: true,
      shots: mixed,
    });
    expect(result.hybridPlan).toMatchObject({
      version: 3,
      shots: [
        { renderMode: "realistic" },
        { renderMode: "explainer_insert" },
        { renderMode: "animation_overlay" },
      ],
    });
    expect(layers[1]).toMatchObject({
      id: "explainer-insert-2",
      muted: false,
      startFrame: 150,
      durationFrames: 150,
    });
    expect(worker.durationInFrames).toBe(450);
    expect(layers.filter(l => l.type === "audio")).toHaveLength(0);
  });
  it("keeps exactly one separate narration track", async () => {
    const { layers } = await render({
      hybridShotPlanning: true,
      shots: mixed,
      includeAudio: true,
      audioUrl: "https://cdn.example.com/tts.mp3",
    });
    expect(layers.filter(l => l.type === "audio")).toHaveLength(1);
    expect(layers.filter(l => l.type === "video" && !l.muted)).toHaveLength(0);
  });
  it("rejects an assembly with no return shot", async () => {
    await expect(
      render({ hybridShotPlanning: true, shots: mixed.slice(0, 2) })
    ).rejects.toThrow("return to live footage");
  });
  it("blocks a frozen, black, silent or truncated render before publication", async () => {
    const { worker } = await render({ hybridShotPlanning: true, shots: mixed });
    const options = {
      template: worker.remotionTemplate,
      path: "fixture.mp4",
      durationSec: 15,
      ffmpeg: async () => ({ code: 0, stderr: "" }),
      hasAudio: async () => true,
    };
    expect(await checkHybridOutput(options)).toMatchObject({
      status: "passed",
    });
    expect(await checkHybridOutput({ ...options, durationSec: 11, keptDurationSec: 11 })).toMatchObject({status: "passed"});
    await expect(checkHybridOutput({ ...options, durationSec: 8, keptDurationSec: 11 })).rejects.toThrow("hybrid_duration_mismatch");
    for (const stderr of [
      "black_start:0",
      "lavfi.freezedetect.freeze_start: 2",
    ]) {
      await expect(
        checkHybridOutput({
          ...options,
          ffmpeg: async () => ({ code: 0, stderr }),
        })
      ).rejects.toThrow(/hybrid_(black|frozen)_frames/);
    }
    await expect(
      checkHybridOutput({ ...options, hasAudio: async () => false })
    ).rejects.toThrow("hybrid_audio_missing");
    await expect(
      checkHybridOutput({ ...options, durationSec: 10 })
    ).rejects.toThrow("hybrid_duration_mismatch");
  });
  it("records mascot visibility and rejects a mascot outside its shot", async () => {
    const { worker } = await render({
      hybridShotPlanning: true,
      shots: [{ shotId: 7, dialogue: oil }],
    });
    const options = {
      template: worker.remotionTemplate,
      path: "fixture.mp4",
      durationSec: 5,
      ffmpeg: async () => ({ code: 0, stderr: "" }),
      hasAudio: async () => true,
    };
    expect(await checkHybridOutput(options)).toMatchObject({
      mascotQa: {
        status: "passed",
        layerCount: 1,
        frameCount: 134,
        durationSec: 134 / 30,
        voiceLayersAdded: 0,
        lipSyncEnabled: false,
      },
    });
    const invalidTemplate = structuredClone(worker.remotionTemplate);
    const mascot = invalidTemplate.layers.find(layer =>
      layer.id.startsWith("mascot-shot-")
    );
    if (mascot) mascot.startFrame = invalidTemplate.durationInFrames;
    await expect(
      checkHybridOutput({ ...options, template: invalidTemplate })
    ).rejects.toThrow("hybrid_mascot_timing_invalid");
  });
});

it("renders a single explicitly enabled hook on a job created with animation off", async () => {
  const {layers} = await render({
    hybridShotPlanning:false,
    storyAnimations:[{ shotId:1, enabled:true, text:"เปิด", templateId:"story_overlay",
      templateParams:{preset:"doodle", lines:["เปิด"], placement:"lower", timing:"hook"},
      motion:{camera:"static", intensity:"medium"} }],
  });
  expect(layers.slice(0,3)).toEqual((await render()).layers);
  expect(layers.slice(3).length).toBeGreaterThan(0);
  for (const layer of layers.slice(3)) {
    expect(layer.startFrame).toBeGreaterThanOrEqual(150);
    expect(layer.startFrame+layer.durationFrames).toBeLessThanOrEqual(240);
  }
});

it("uses per-shot B-Roll assets, original audio and overlaid captions on an opt-in job", async () => {
  const box = {xPercent:4,yPercent:4,widthPercent:36,heightPercent:36};
  const {worker, layers} = await render({
    productVideoOverlays:[
      {...box,shotId:1,url:"https://cdn.example.com/insert.png",image:true,effect:"auto"},
      {...box,shotId:2,url:"https://cdn.example.com/insert.mp4",effect:"wipe"},
    ],
    storyAnimations:[{shotId:1,enabled:true,text:"เปิด", templateId:"story_overlay",
      templateParams:{preset:"doodle",lines:["เปิด"],placement:"lower"}}],
  });
  expect(layers.slice(0,3)).toEqual((await render()).layers);
  expect(layers[3]).toMatchObject({startFrame:150,durationFrames:150,type:"image",fit:"contain",bRollEffect:"pop"});
  expect(layers[4]).toMatchObject({startFrame:300,durationFrames:150,type:"video",muted:true,volume:0,bRollEffect:"wipe"});
  expect(layers[5].zIndex).toBeGreaterThan(layers[3].zIndex);
  expect(worker.assetManifest.sources.slice(3).map(s => s.role)).toEqual(["image","video"]);
});

it("keeps a completed master continuous and applies legacy shot windows to graphics and B-Roll", async () => {
  const {worker,layers} = await render({
    completedMaster:true, subtitlePresetId:"no_subtitle_style",
    shots:[{shotId:1,durationSeconds:2,dialogue:"a"},{shotId:2,durationSeconds:3,dialogue:"b"}],
    videoClipUrls:["https://cdn.example.com/master.mp4"],
    productVideoOverlays:[{shotId:1,xPercent:4,yPercent:4,widthPercent:40,heightPercent:40,
      image:true,effect:"auto",url:"https://cdn.example.com/insert.png"}],
    storyAnimations:[{shotId:2,enabled:true,text:"b",templateId:"story_overlay",
      templateParams:{preset:"doodle",lines:["b"],placement:"upper"}}],
  });
  expect(worker.assetManifest.sources).toHaveLength(2);
  expect(layers).toHaveLength(3);
  expect(layers[0]).toMatchObject({type:"video",muted:false,volume:1,durationFrames:150});
  expect(layers[1]).toMatchObject({type:"image",startFrame:0,durationFrames:60});
  expect(layers[2]).toMatchObject({type:"svg",startFrame:60,durationFrames:90});
  await expect(render({completedMaster:true,subtitlePresetId:"no_subtitle_style",
    shots:[{shotId:1,durationSeconds:3,dialogue:"a"}]})).rejects.toMatchObject({code:"master_timeline_mismatch"});
});
