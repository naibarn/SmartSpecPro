import { describe, expect, it } from "vitest";

import { RemotionTemplateConfigSchema } from "../../../shared/remotion/layerTemplateSchemas";
import {
  buildMarketplaceReelsSplitScreenVisualLayers,
  marketplaceReelsSplitImageLayerGeometry,
  marketplaceReelsSplitPanelLayout,
} from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Reels split-screen commerce panel", () => {
  it.each(["1:1", "4:5", "9:16"] as const)("fills the image viewport for %s without gaps", aspectRatio => {
    const layout = marketplaceReelsSplitPanelLayout(aspectRatio);

    expect(layout.imageHeightPercent).toBe(64);
    expect(layout.imageYPercent).toBe(layout.headerHeightPercent);
    expect(layout.headerHeightPercent).toBe(16);
    expect(layout.footerYPercent).toBe(80);
    expect(layout.footerHeightPercent).toBe(20);
  });

  it.each(["1:1", "4:5", "9:16"] as const)("covers the full image viewport for %s", aspectRatio => {
    const geometry = marketplaceReelsSplitImageLayerGeometry(aspectRatio);

    expect(geometry).not.toHaveProperty("objectPosition");
    expect(geometry).toMatchObject({ x: 50, y: 16, width: 50, height: 64, fit: "cover" });
  });

  it("builds frame-zero commerce copy and a conversion CTA into the color panel", () => {
    const layers = buildMarketplaceReelsSplitScreenVisualLayers({
      durationInFrames: 900,
      imageAspectRatio: "9:16",
      imageVariant: "character_reference",
      language: "th",
      caption: "เลือกหม้อให้คุ้ม?",
      productName: "ชุดหม้อสแตนเลส",
      brand: "MASTER CAFÉ DIARY",
      productCategory: "เครื่องครัว",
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
    expect(colorPanel).toMatchObject({ type: "svg", x: 50, width: 50, zIndex: 1 });
    expect(colorPanel).toMatchObject({ startFrame: 0, opacity: 1 });
    expect(colorPanel.markup).toContain("MASTER CAFÉ DIARY · เครื่องครัว");
    expect(colorPanel.markup).toContain("เลือกหม้อให้คุ้ม?");
    expect(colorPanel.markup).toContain("ชุดหม้อสแตนเลส");
    expect(colorPanel.markup).toContain("ดูรายละเอียดสินค้าในตะกร้า");
  });
});
