import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ db: {} }));

import { submitStagedRemotionFinalRender } from "../marketplaceAutoReviewStagedRemotionRender";

describe("submitStagedRemotionFinalRender fallback still images", () => {
  it("renders a missing provider clip as a timed image layer with a verified worker asset", async () => {
    const stageClip = vi.fn(async () => ({ durationSec: 5, sha256: "a".repeat(64) }));
    const stageImage = vi.fn(async () => ({ sha256: "b".repeat(64) }));
    const queueJob = vi.fn(async () => ({ created: true, job: { id: "job-1" } as any }));
    const resolveWorkerAssetUrls = vi.fn(async (urls: string[]) => urls.map(url => `https://worker.example/${url.split("/").pop()}`));

    await submitStagedRemotionFinalRender({
      runId: "run-1",
      tenantId: "tenant-1",
      planRevision: 1,
      videoClipUrls: ["https://cdn.example.com/clip-1.mp4", null],
      fallbackImageUrls: { 2: "https://cdn.example.com/shot-2.png" },
      shots: [
        { shotId: 1, dialogue: "Approved video dialogue.", durationSeconds: 5 },
        { shotId: 2, dialogue: "Do not synthesize a caption for this still.", durationSeconds: 4 },
      ],
      includeAudio: false,
    }, { stageClip, stageImage, queueJob, resolveWorkerAssetUrls });

    expect(stageClip).toHaveBeenCalledTimes(1);
    expect(stageImage).toHaveBeenCalledWith("https://cdn.example.com/shot-2.png", undefined);
    const workerInput = queueJob.mock.calls[0][0];
    const layers = workerInput.remotionTemplate.layers;
    expect(layers.filter((layer: any) => layer.type === "video")).toHaveLength(1);
    expect(layers.filter((layer: any) => layer.type === "image")).toEqual([
      expect.objectContaining({ id: "fallback-image-2", startFrame: 150, durationFrames: 120, fit: "cover" }),
    ]);
    expect(workerInput.assetManifest.sources).toContainEqual({
      role: "image",
      url: "https://worker.example/shot-2.png",
      sha256: "b".repeat(64),
    });
    expect(workerInput.captionLines?.some((line: any) => line.text.includes("Do not synthesize"))).toBe(false);
  });
});
