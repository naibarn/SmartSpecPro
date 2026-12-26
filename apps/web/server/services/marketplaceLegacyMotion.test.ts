import { expect, it, vi, beforeEach } from "vitest";
import {
  legacyMotionChange,
  legacyMotionState,
  saveLegacyMotion,
} from "./marketplaceLegacyMotion";
import { legacyLayerShots } from "../../shared/marketplaceAutoReview/legacyLayerShots";
import { submitStagedRemotionFinalRender } from "./marketplaceAutoReviewStagedRemotionRender";

const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("../db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mocks.read,
          orderBy: () => ({ limit: mocks.read }),
        }),
      }),
    }),
    update: () => ({ set: () => ({ where: mocks.write }) }),
  }),
}));
vi.mock("./marketplaceBRoll", () => ({ resolveBRoll: vi.fn() }));
vi.mock("./mediaAssetService", () => ({
  generateSignedUrl: async (key: string) => "https://owned.example/" + key,
}));
vi.mock("./marketplaceAutoReviewStagedRemotionRender", () => ({
  submitStagedRemotionFinalRender: vi.fn(async () => ({
    created: true,
    jobId: "job",
  })),
}));

const animation = {
  shotId: 1,
  enabled: true,
  text: "hello",
  templateId: "story_overlay",
  templateParams: { preset: "doodle", lines: ["hello"], placement: "upper" },
};
const metadataJson = {
  concept: { shots: [{ voiceover: "old", durationSeconds: 5 }] },
  sequentialStoryboard: {
    shots: [{ shot_id: 1, dialogue: "line" }],
    shotOverrides: { "1": { dialogue: "hello" } },
  },
  legacyMotion: { 1: { animation } },
};
const run = {
  metadataJson,
  status: "completed",
  outputMode: "full_video",
  resultLibraryItemId: 10,
  resultJson: { renderUrl: "/api/storage/files/renders/master.mp4" },
};
const auth = { tenantId: "tenant", userId: 1 };
const read = () => legacyMotionState("run", auth);
beforeEach(() => {
  vi.clearAllMocks();
});
it("uses edited dialogue and never projects staged shots into the legacy editor", () => {
  expect(legacyLayerShots(metadataJson)[0]).toMatchObject({
    dialogue: "hello",
    durationSeconds: 5,
  });
  expect(
    legacyLayerShots({
      ...metadataJson,
      planningArchitecture: "staged_two_skill_v2",
    })
  ).toEqual([]);
});
it("requires an owned legacy shot and matching IDs before persisting a setting", async () => {
  const input = { runId: "run", shotId: 1, layers: { animation } };
  expect(legacyMotionChange.safeParse({ ...input, shotId: 2 }).success).toBe(
    false
  );
  const change = legacyMotionChange.parse(input);
  await expect(saveLegacyMotion(change, { userId: 1 })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  mocks.read.mockResolvedValueOnce([]);
  await expect(saveLegacyMotion(change, auth)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  expect(mocks.write).not.toHaveBeenCalled();
  mocks.read.mockResolvedValueOnce([run]);
  await saveLegacyMotion(change, auth);
  expect(mocks.write).toHaveBeenCalledTimes(1);
});
it("requires explicit submission against the saved revision and never replaces the original", async () => {
  mocks.read.mockResolvedValueOnce([run]).mockResolvedValueOnce([]);
  const state = await read();
  expect(state.ready).toBe(true);
  expect(state.shots[0].storyAnimation).toEqual(animation);
  expect(submitStagedRemotionFinalRender).not.toHaveBeenCalled();
  const submit = (digest: string) =>
    legacyMotionState("run", auth, {
      publicUrl: "https://owned.example",
      digest,
    });
  mocks.read.mockResolvedValueOnce([run]).mockResolvedValueOnce([]);
  await expect(submit("old")).rejects.toMatchObject({ code: "CONFLICT" });
  mocks.read.mockResolvedValueOnce([run]).mockResolvedValueOnce([]);
  await submit(state.digest);
  expect(submitStagedRemotionFinalRender).toHaveBeenCalledWith(
    expect.objectContaining({
      videoClipUrls: ["https://owned.example/renders/master.mp4"],
      completedMaster: true,
      storyAnimations: [animation],
    })
  );
  mocks.read
    .mockResolvedValueOnce([run])
    .mockResolvedValueOnce([{ status: "running" }]);
  await submit(state.digest);
  expect(submitStagedRemotionFinalRender).toHaveBeenCalledTimes(1);
  expect(mocks.write).not.toHaveBeenCalled();
});
