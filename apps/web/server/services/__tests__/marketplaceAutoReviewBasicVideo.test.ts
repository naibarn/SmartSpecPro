import { expect, it } from "vitest";
import { chooseMarketplaceBasicVideoSources } from "../marketplaceAutoReviewBasicVideo";

const primaryProductUrl = "/api/storage/files/exact-product.png";
const clips = [{
  shotId: 1,
  videoArtifactHash: "video-1",
  videoArtifactUrl: "/api/storage/files/shot-1.mp4",
}, {
  shotId: 2,
  imageArtifactHash: "image-2",
  imageArtifactUrl: "/api/storage/files/generated-wrong-variant.png",
  productFidelity: { verdict: "mismatch", reason: "color", imageArtifactHash: "image-2" },
}];
const checkpoints = [{
  shotId: 1, kind: "video_result", state: "approved", revision: 1, contentHash: "video-1",
}, {
  shotId: 2, kind: "image_result", state: "approved", revision: 1, contentHash: "image-2",
}];

it("keeps the approved video and replaces only the affected shot with the recognized original product", () => {
  expect(chooseMarketplaceBasicVideoSources({
    orderedShotIds: [1, 2], clips, checkpoints, primaryProductUrl,
  })).toEqual({
    videoClipUrls: ["/api/storage/files/shot-1.mp4", ""],
    fallbackImageUrls: { 2: primaryProductUrl },
  });
});

it("does not use a mismatched source, rejected video, or stale approved hash", () => {
  expect(chooseMarketplaceBasicVideoSources({
    orderedShotIds: [1, 2], clips, checkpoints, primaryProductUrl: null,
  })).toBeNull();
  expect(chooseMarketplaceBasicVideoSources({
    orderedShotIds: [1, 2],
    clips,
    checkpoints: [...checkpoints, { ...checkpoints[0], revision: 2, state: "rejected" }],
    primaryProductUrl,
  })?.videoClipUrls).toEqual(["", ""]);
  expect(chooseMarketplaceBasicVideoSources({
    orderedShotIds: [1], clips, checkpoints: [{ ...checkpoints[0], contentHash: "old" }],
    primaryProductUrl: null,
  })).toBeNull();
});
