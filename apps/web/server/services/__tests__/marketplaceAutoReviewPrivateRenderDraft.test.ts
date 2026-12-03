import { describe, expect, it, vi } from "vitest";
import { workerJobs } from "../../../drizzle/schema";
import { reconcileStagedRemotionFinalRenderForTest } from "../marketplaceAutoReviewService";
import {
  probeMarketplacePrivateRenderArtifact,
  readMarketplacePrivateRenderDraft,
} from "../marketplaceAutoReviewPrivateRenderDraft";

const storageRef = "worker-artifacts/tenant-a/job-a/result.mp4";
const checksum = "a".repeat(64);
const receipt = {
  id: "artifact-a",
  workerJobId: "job-a",
  storageRef,
  metadataJson: { checksumSha256: checksum, contentType: "video/mp4", sizeBytes: 4096 },
};
const draft = {
  jobId: "job-a",
  artifactId: "artifact-a",
  checksumSha256: checksum,
  outputUrl: "/api/storage/files/" + storageRef,
  reasonCode: "finalization_evidence_pending",
};

describe("Auto Review private render artifact", () => {
  it("binds the draft to the stored MP4 receipt and the exact completed worker output", async () => {
    const head = vi.fn().mockResolvedValue({ contentType: "video/mp4", contentLength: 4096 });
    await expect(probeMarketplacePrivateRenderArtifact({
      receipt,
      jobId: "job-a",
      storageRef,
      head,
    })).resolves.toEqual({
      artifactId: "artifact-a",
      checksumSha256: checksum,
      sizeBytes: 4096,
      outputUrl: "/api/storage/files/" + storageRef,
    });
    expect(head).toHaveBeenCalledWith(storageRef);
  });

  it("refuses a different storage object, mismatched size, and non-video data", async () => {
    const head = vi.fn().mockResolvedValue({ contentType: "video/mp4", contentLength: 4095 });
    await expect(probeMarketplacePrivateRenderArtifact({ receipt, jobId: "job-a", storageRef: "another.mp4", head })).resolves.toBeNull();
    await expect(probeMarketplacePrivateRenderArtifact({ receipt, jobId: "job-a", storageRef, head })).resolves.toBeNull();
    head.mockResolvedValue({ contentType: "text/html", contentLength: 4096 });
    await expect(probeMarketplacePrivateRenderArtifact({ receipt, jobId: "job-a", storageRef, head })).resolves.toBeNull();
  });

  it("projects only a managed preview bound to the current render job", () => {
    expect(readMarketplacePrivateRenderDraft(draft, "job-a")).toEqual(draft);
    expect(readMarketplacePrivateRenderDraft(draft, "job-b")).toBeNull();
    expect(readMarketplacePrivateRenderDraft({ ...draft, outputUrl: "https://example.test/result.mp4" }, "job-a")).toBeNull();
  });
});

vi.mock("../../storage", async importOriginal => ({
  ...await importOriginal<typeof import("../../storage")>(),
  storageHeadFile: vi.fn().mockResolvedValue({ contentType: "video/mp4", contentLength: 4096 }),
}));
vi.mock("../appRuntimeConfig", async importOriginal => ({
  ...await importOriginal<typeof import("../appRuntimeConfig")>(),
  getAppRuntimeConfig: vi.fn().mockResolvedValue({ publicUrl: "https://smartaihub.test" }),
}));

it("completes production with an owner-only draft when promotion proof is incomplete", async () => {
  const select = vi.fn().mockImplementation(() => ({
    from: (table: unknown) => ({
      where: () => ({
        limit: async () => table === workerJobs
          ? [{
              id: "job-a",
              status: "completed",
              outputJson: {
                outputUrl: draft.outputUrl,
                outputArtifactRef: { artifactId: receipt.id, storageRef },
              },
            }]
          : [receipt],
      }),
    }),
  }));
  const updateRun = vi.fn().mockImplementation(() => ({
    where: () => ({ returning: async () => [] }),
  }));
  const updateStage = vi.fn().mockResolvedValue(undefined);
  const db = {
    select,
    update: () => ({ set: updateRun }),
    insert: () => ({ values: () => ({ onConflictDoUpdate: updateStage }) }),
  };
  const reconcile = {
    db,
    tenantId: "tenant-a",
    auth: { userId: 1 },
    run: { id: "run-a", renderJobId: "job-a", resultJson: {} },
    plan: { title: "Test", shots: [{ id: "1", durationSeconds: 3 }] },
    metadata: {
      renderJobId: "job-a",
      renderEngine: "remotion_queue",
      resolvedAudioStrategy: "silent",
    },
  } as unknown as Parameters<typeof reconcileStagedRemotionFinalRenderForTest>[0];
  await reconcileStagedRemotionFinalRenderForTest(reconcile);
  expect(updateStage).toHaveBeenCalledWith(expect.objectContaining({
    set: expect.objectContaining({ status: "completed_with_warnings" }),
  }));
  expect(updateRun).toHaveBeenCalledWith(expect.objectContaining({
    status: "completed",
    resultLibraryItemId: null,
    resultJson: { privateRenderDraft: draft },
  }));
  expect(updateRun.mock.calls[0][0].metadataJson).not.toHaveProperty("publishableAssetPackage");

  select.mockClear();
  await reconcileStagedRemotionFinalRenderForTest({
    ...reconcile,
    metadata: { ...reconcile.metadata, privateRenderDraft: draft },
  });
  expect(select).not.toHaveBeenCalled();
});
