import { describe, expect, it } from "vitest";
import sharp from "sharp";

import { resolveMarketplaceAutoReviewVideoOverlayVariant } from "../marketplaceAutoReviewPhotoPostService";
import { prepareMarketplaceAutoReviewVideoOverlayPng } from "../marketplaceAutoReviewVideoOverlayImage";
import { buildMarketplaceAutoReviewReelsCompositionFfmpegArgs } from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Auto Review video ad overlay", () => {
  it("preserves a true alpha background and bounds artwork to the bottom 30%", async () => {
    const sourceData = Buffer.alloc(180 * 320 * 4);
    const paintRect = (left: number, top: number, width: number, height: number) => {
      for (let y = top; y < top + height; y += 1) {
        for (let x = left; x < left + width; x += 1) {
          const offset = (y * 180 + x) * 4;
          sourceData[offset] = 230;
          sourceData[offset + 1] = 20;
          sourceData[offset + 2] = 40;
          sourceData[offset + 3] = 255;
        }
      }
    };
    paintRect(10, 240, 55, 80);
    paintRect(82, 245, 82, 14);
    paintRect(82, 273, 70, 14);
    const source = await sharp(sourceData, {
      raw: { width: 180, height: 320, channels: 4 },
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
    expect(data[(1300 * info.width + 540) * 4 + 3]).toBe(0);
    expect(data[(1800 * info.width + 100) * 4 + 3]).toBe(255);

    const opaqueSource = await sharp({
      create: {
        width: 180,
        height: 320,
        channels: 4,
        background: { r: 230, g: 20, b: 40, alpha: 1 },
      },
    }).png().toBuffer();
    await expect(prepareMarketplaceAutoReviewVideoOverlayPng(opaqueSource))
      .rejects.toThrow("VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT");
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
                transparentTopFraction: 0.7,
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
      transparentTopFraction: 0.7,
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
                transparentTopFraction: 0.7,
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
      transparentTopFraction: 0.7,
    });
  });

  it("keeps legacy overlays available so the user can decide whether to render them", () => {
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
    })).toMatchObject({ storageKey, transparentTopFraction: null });
  });

  it("does not infer verified transparency from the set-level fraction", () => {
    const tenantId = "tenant-1";
    const runId = "mar_overlay-invalid-fraction";
    const imageHash = "d".repeat(64);
    const storageKey = `marketplace-auto-review/${tenantId}/${runId}/media/image/social-post-batch-1-caption_source-${imageHash}.png`;
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            transparentTopFraction: 0.7,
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

    expect(resolveMarketplaceAutoReviewVideoOverlayVariant(metadataJson, {
      tenantId,
      runId,
      variant: "caption_source",
    })).toMatchObject({ storageKey, transparentTopFraction: null });
  });

  it("still rejects PNG overlays without a completed image", () => {
    const metadataJson = {
      stagedPipeline: {
        socialCaption: {
          videoOverlays: {
            variants: {
              caption_source: {
                status: "running",
                transparentTopFraction: 0.7,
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
