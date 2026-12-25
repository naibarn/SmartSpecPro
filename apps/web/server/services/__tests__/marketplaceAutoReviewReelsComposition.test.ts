import { describe, expect, it } from "vitest";

import { RemotionTemplateConfigSchema } from "../../../shared/remotion/layerTemplateSchemas";
import {
  buildMarketplaceReelsSplitScreenVisualLayers,
  marketplaceAutoReviewReelsCompositionInputSchema,
  marketplaceReelsSplitHeaderHeightPercent,
  marketplaceReelsSplitImageLayerGeometry,
  marketplaceReelsSplitPanelLayout,
} from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Reels split-screen commerce panel", () => {
  it.each(["carousel_1", "carousel_2", "carousel_3", "carousel_4", "carousel_5", "carousel_6"] as const)(
    "accepts %s for split-screen composition",
    imageVariant => {
      expect(marketplaceAutoReviewReelsCompositionInputSchema.shape.imageVariant.parse(imageVariant)).toBe(imageVariant);
    },
  );

  it.each(["1:1", "4:5", "9:16"] as const)("keeps the image flush to the bottom for %s", aspectRatio => {
    const layout = marketplaceReelsSplitPanelLayout(aspectRatio);

    expect(layout.imageHeightPercent).toBe(86);
    expect(layout.imageYPercent).toBe(layout.headerHeightPercent);
    expect(layout.headerHeightPercent).toBe(14);
    expect(layout.footerYPercent).toBe(100);
    expect(layout.footerHeightPercent).toBe(0);
  });

  it.each(["1:1", "4:5", "9:16"] as const)("uses aspect-aware image framing for %s", aspectRatio => {
    const geometry = marketplaceReelsSplitImageLayerGeometry(aspectRatio);

    expect(geometry).not.toHaveProperty("objectPosition");
    expect(geometry).toMatchObject({
      x: 50,
      y: 14,
      width: 50,
      height: 86,
      fit: aspectRatio === "9:16" ? "cover" : "contain",
    });
  });

  it("keeps the AI product hook and feature in a compact top banner without a CTA button", () => {
    const reelOverlayCopy = {
      headline: "เลือกหม้อให้เหมาะกับทุกมื้อ",
      detail: "มีหลายขนาดให้เลือกใช้ตามเมนู",
    };
    const headerHeightPercent = marketplaceReelsSplitHeaderHeightPercent({
      caption: "รีวิวชุดหม้อสแตนเลส",
      language: "th",
      productName: "ชุดหม้อสแตนเลส",
      productCategory: "เครื่องครัว",
      reelOverlayCopy,
    });
    const layers = buildMarketplaceReelsSplitScreenVisualLayers({
      durationInFrames: 900,
      imageAspectRatio: "9:16",
      imageVariant: "character_reference",
      language: "th",
      caption: "รีวิวชุดหม้อสแตนเลส",
      productName: "ชุดหม้อสแตนเลส",
      brand: "MASTER CAFÉ DIARY",
      productCategory: "เครื่องครัว",
      reelOverlayCopy,
      headerHeightPercent,
    });
    const template = RemotionTemplateConfigSchema.parse({
      id: "split-commerce-bands",
      name: "Marketplace Split-screen Reel",
      width: 1080,
      height: 1080,
      fps: 30,
      durationInFrames: 900,
      layers,
    });
    const [colorPanel] = template.layers;

    expect(colorPanel.type).toBe("svg");
    if (colorPanel.type !== "svg") throw new Error("Expected the commerce color panel to be an SVG layer");
    expect(colorPanel).toMatchObject({ type: "svg", x: 50, width: 50, height: 16, zIndex: 1 });
    expect(colorPanel).toMatchObject({ startFrame: 0, opacity: 1 });
    expect(colorPanel.markup).toContain("MASTER CAFÉ DIARY");
    expect(colorPanel.markup).toContain(reelOverlayCopy.headline);
    expect(colorPanel.markup).toContain(reelOverlayCopy.detail);
    expect(colorPanel.markup).not.toContain("ชุดหม้อสแตนเลส");
    expect(colorPanel.markup).not.toContain("ดูรายละเอียดสินค้า");
    expect(colorPanel.markup).not.toContain("VIEW PRODUCT");
  });
});
