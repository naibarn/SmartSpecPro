import { describe, expect, it } from "vitest";
import sharp from "sharp";

import { resolveMarketplaceAutoReviewVideoOverlayVariant } from "../marketplaceAutoReviewPhotoPostService";
import { prepareMarketplaceAutoReviewVideoOverlayPng } from "../marketplaceAutoReviewVideoOverlayImage";
import { buildMarketplaceAutoReviewReelsCompositionFfmpegArgs } from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Auto Review video ad overlay", () => {
  it("keeps a real transparent upper region and bounds artwork to the lower half", async () => {
    const source = await sharp({
      create: {
        width: 180,
        height: 320,
        channels: 4,
        background: { r: 230, g: 20, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const output = await prepareMarketplaceAutoReviewVideoOverlayPng(source);
    const { data, info } = await sharp(output).ensureAlpha().raw().toBuffer({
      resolveWithObject: true,
    });

    expect(info).toMatchObject({ width: 1080, height: 1920, channels: 4 });
    expect(data[(0 * info.width + 0) * 4 + 3]).toBe(0);
    expect(data[(1079 * info.width + 1079) * 4 + 3]).toBe(0);
    expect(data[(1800 * info.width + 540) * 4 + 3]).toBe(255);
  });

  it("renders an ad overlay on top of a vertical Reel without changing its frame", () => {
    const args = buildMarketplaceAutoReviewReelsCompositionFfmpegArgs({
      videoPath: "/tmp/source.mp4",
      imagePath: "/tmp/ad-overlay.png",
      outputPath: "/tmp/video-with-ad.mp4",
      durationSeconds: 12,
      compositionMode: "video_ad_overlay",
    });
    const filter = args[args.indexOf("-filter_complex") + 1];

    expect(filter).toContain("scale=1080:1920");
    expect(filter).toContain("overlay=0:0");
    expect(filter).not.toContain("hstack");
    expect(args).toContain("/tmp/video-with-ad.mp4");
  });

  it("accepts only completed, tenant-scoped PNG overlays with the expected transparent region", () => {
    const tenantId = "tenant-1";
    const runId = "mar_overlay-1";
    const imageHash = "a".repeat(64);
    const storageKey = `marketplace-auto-review/${tenantId}/${runId}/media/image/social-post-batch-1-caption_source-${imageHash}.png`;
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            variants: {
              caption_source: {
                status: "completed",
                imageStorageKey: storageKey,
                sourceLabel: "ภาพจาก Caption",
                transparentTopFraction: 0.5625,
              },
            },
          },
        },
      },
    };

    expect(resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId,
      runId,
      variant: "caption_source",
    })).toMatchObject({
      storageKey,
      transparentTopFraction: 0.5625,
    });
    expect(() => resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId: "tenant-2",
      runId,
      variant: "caption_source",
    })).toThrow("VIDEO_OVERLAY_VARIANT_SCOPE_MISMATCH");
  });

  it("allows the user to render an existing PNG while its brand review is pending", () => {
    const tenantId = "tenant-1";
    const runId = "mar_overlay-1";
    const imageHash = "b".repeat(64);
    const storageKey = `marketplace-auto-review/${tenantId}/${runId}/media/image/social-post-batch-1-caption_source-${imageHash}.png`;
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            variants: {
              caption_source: {
                status: "review_required",
                brandReviewPassed: false,
                errorCode: "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN",
                imageStorageKey: storageKey,
                sourceLabel: "ภาพจาก Caption",
                transparentTopFraction: 0.5625,
              },
            },
          },
        },
      },
    };

    expect(resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId,
      runId,
      variant: "caption_source",
    })).toMatchObject({
      storageKey,
      transparentTopFraction: 0.5625,
    });
  });

  it("accepts legacy overlays whose transparent fraction is recorded on the image set", () => {
    const tenantId = "tenant-1";
    const runId = "mar_overlay-legacy";
    const imageHash = "c".repeat(64);
    const storageKey = `marketplace-auto-review/${tenantId}/${runId}/media/image/social-post-batch-1-caption_source-${imageHash}.png`;
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            transparentTopFraction: 0.5625,
            variants: {
              caption_source: {
                status: "review_required",
                imageStorageKey: storageKey,
                sourceLabel: "ภาพจาก Caption",
              },
            },
          },
        },
      },
    };

    expect(resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId,
      runId,
      variant: "caption_source",
    })).toMatchObject({
      storageKey,
      transparentTopFraction: 0.5625,
    });
  });

  it("does not use the set-level fraction when a variant has a different fraction", () => {
    const tenantId = "tenant-1";
    const runId = "mar_overlay-invalid-fraction";
    const imageHash = "d".repeat(64);
    const storageKey = `marketplace-auto-review/${tenantId}/${runId}/media/image/social-post-batch-1-caption_source-${imageHash}.png`;
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            transparentTopFraction: 0.5625,
            variants: {
              caption_source: {
                status: "review_required",
                transparentTopFraction: 0.5,
                imageStorageKey: storageKey,
              },
            },
          },
        },
      },
    };

    expect(() => resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId,
      runId,
      variant: "caption_source",
    })).toThrow("VIDEO_OVERLAY_VARIANT_NOT_COMPLETED");
  });

  it("still rejects PNG overlays without a completed image", () => {
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            variants: {
              caption_source: {
                status: "running",
                transparentTopFraction: 0.5625,
              },
            },
          },
        },
      },
    };

    expect(() => resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId: "tenant-1",
      runId: "mar_overlay-1",
      variant: "caption_source",
    })).toThrow("VIDEO_OVERLAY_VARIANT_NOT_COMPLETED");
  });
});
