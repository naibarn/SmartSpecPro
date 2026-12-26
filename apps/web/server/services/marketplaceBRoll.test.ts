import { it, expect, vi } from "vitest";
import sharp from "sharp";
import {
  bRollUploadSchema,
  bRollMotion,
  resolveBRollEffect,
} from "../../shared/marketplaceAutoReview/bRoll";
import { storageHeadFile, storagePut, storageReadBuffer } from "../storage";
import { completeBRoll, resolveBRoll, validateBRoll } from "./marketplaceBRoll";
import { readStagedFinalRenderSettings } from "./marketplaceAutoReviewStagedRemotionRender";

vi.mock("../storage", () => ({
  storageHeadFile: vi.fn(),
  storagePut: vi.fn(),
  storageReadBuffer: vi.fn(),
  storageDelete: vi.fn(async () => true),
}));
vi.mock("./mediaAssetService", () => ({
  generateSignedUrl: async (key: string) => key,
}));
it("bounds declared upload size and rejects mislabeled bytes", async () => {
  const input = { runId: "run", mime: "video/mp4", bytes: 25_000_000 };
  expect(bRollUploadSchema.safeParse(input).success).toBe(true);
  expect(
    bRollUploadSchema.safeParse({ ...input, bytes: 25_000_001 }).success
  ).toBe(false);
  expect(
    bRollUploadSchema.safeParse({ ...input, mime: "image/jpeg" }).success
  ).toBe(false);
  expect(
    bRollUploadSchema.safeParse({ ...input, mime: "image/svg+xml", bytes: 34 })
      .success
  ).toBe(false);
  await expect(
    validateBRoll(Buffer.from("<svg>not a png</svg>"), "image/png")
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    validateBRoll(Buffer.alloc(25_000_001), "video/mp4")
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});
it("validates stored size before downloading and scopes published media to its run, tenant and owner", async () => {
  const owner = { runId: "run", tenantId: "tenant", userId: 7 };
  vi.mocked(storageHeadFile).mockResolvedValueOnce({
    contentLength: 25_000_001,
    contentType: "video/mp4",
  } as never);
  await expect(completeBRoll(owner, "test")).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  expect(storageReadBuffer).not.toHaveBeenCalled();
  const png = await sharp({
    create: { width: 4, height: 3, channels: 4, background: "transparent" },
  })
    .png()
    .toBuffer();
  vi.mocked(storageHeadFile).mockResolvedValueOnce({
    contentLength: png.length,
    contentType: "image/png",
  } as never);
  vi.mocked(storageReadBuffer).mockResolvedValueOnce(png);
  const { id } = await completeBRoll(owner, "test");
  const key = vi.mocked(storagePut).mock.calls[0][0];
  vi.mocked(storageHeadFile).mockImplementation(async path =>
    path === key ? ({ contentLength: png.length } as never) : null
  );
  expect(await resolveBRoll(owner, id)).toEqual({ image: true, url: key });
  for (const other of [
    { tenantId: "other" },
    { userId: 8 },
    { runId: "wrong" },
  ]) {
    await expect(
      resolveBRoll({ ...owner, ...other }, id)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  }
  await expect(resolveBRoll(owner, "../file")).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
});
it("keeps old product previews static, round-trips the new effect and animates both ends", () => {
  const overlay = {
    shotId: 1,
    videoId: "mpv_123",
    xPercent: 4,
    yPercent: 4,
    widthPercent: 36,
    heightPercent: 36,
  };
  expect(resolveBRollEffect(overlay, false)).toBe("none");
  const productVideoOverlays = [{ ...overlay, effect: "auto" }];
  const settings = readStagedFinalRenderSettings({
    stagedPipeline: { finalRenderSettings: { productVideoOverlays } },
  });
  expect(settings.productVideoOverlays).toEqual(productVideoOverlays);
  expect(resolveBRollEffect(settings.productVideoOverlays![0], false)).toBe(
    "wipe"
  );
  for (const effect of ["pop", "fade", "zoom", "rise", "wipe"] as const) {
    expect(bRollMotion(effect, 0, 90, 30)).not.toEqual(
      bRollMotion(effect, 45, 90, 30)
    );
    expect(bRollMotion(effect, 45, 90, 30).opacity).toBe(1);
    expect(bRollMotion(effect, 89, 90, 30).opacity).toBe(0);
  }
});
