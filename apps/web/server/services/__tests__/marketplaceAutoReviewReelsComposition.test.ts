import { describe, expect, it } from "vitest";

import { RemotionTemplateConfigSchema } from "../../../shared/remotion/layerTemplateSchemas";
import {
  buildMarketplaceReelsSplitScreenVisualLayers,
  marketplaceReelsSplitImageLayerGeometry,
  marketplaceReelsSplitPanelLayout,
} from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Reels adaptive split-screen product panel", () => {
  it.each([
    ["1:1", 50],
    ["4:5", 37.5],
    ["9:16", 11.111111111111114],
  ] as const)("anchors %s images to the bottom and gives the remaining space to product copy", (aspectRatio, headerHeightPercent) => {
    const layout = marketplaceReelsSplitPanelLayout(aspectRatio);

    expect(layout.imageHeightPercent + layout.imageYPercent).toBeCloseTo(100);
    expect(layout.headerHeightPercent).toBeCloseTo(headerHeightPercent);
    expect(layout.imageYPercent).toBe(layout.headerHeightPercent);
    expect(layout.footerHeightPercent).toBe(0);
  });

  it.each([
    ["1:1", 1],
    ["4:5", 4 / 5],
    ["9:16", 9 / 16],
  ] as const)("fits %s posters exactly without a Remotion object-position override", (aspectRatio, expectedAspectRatio) => {
    const geometry = marketplaceReelsSplitImageLayerGeometry(aspectRatio);

    expect(geometry).not.toHaveProperty("objectPosition");
    expect(geometry.width / geometry.height).toBeCloseTo(expectedAspectRatio);
  });

  it("builds a schema-valid Remotion commerce panel with the product name in the top band", () => {
    const layers = buildMarketplaceReelsSplitScreenVisualLayers({
      durationInFrames: 900,
      imageAspectRatio: "9:16",
      imageVariant: "character_reference",
      language: "th",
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
    const [colorPanel, eyebrow, title] = template.layers;

    expect(colorPanel).toMatchObject({ type: "svg", x: 50, width: 50, zIndex: 1 });
    expect(eyebrow).toMatchObject({
      type: "text",
      x: 50,
      content: "MASTER CAFÉ DIARY · เครื่องครัว",
      fontFamily: "Sarabun",
    });
    expect(title).toMatchObject({
      type: "text",
      x: 50,
      content: "ชุดหม้อสแตนเลส",
    });
    expect(title.y).toBeCloseTo(2.555555555555556);
    for (const layer of template.layers.filter(layer => layer.type === "text")) {
      expect(layer).not.toHaveProperty("animation");
    }
  });
});
