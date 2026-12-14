import { describe, expect, it } from "vitest";

import { RemotionTemplateConfigSchema } from "../../../shared/remotion/layerTemplateSchemas";
import {
  buildMarketplaceReelsSplitScreenVisualLayers,
  marketplaceReelsSplitPanelLayout,
} from "../marketplaceAutoReviewReelsComposition";

describe("Marketplace Reels adaptive split-screen panel", () => {
  it.each([
    ["1:1", 25],
    ["4:5", 18.75],
    ["9:16", 5.555555555555555],
  ] as const)("fits %s images without stretching or covering their pixels", (aspectRatio, bandHeightPercent) => {
    const layout = marketplaceReelsSplitPanelLayout(aspectRatio);

    expect(layout.imageHeightPercent + layout.headerHeightPercent + layout.footerHeightPercent).toBeCloseTo(100);
    expect(layout.headerHeightPercent).toBeCloseTo(bandHeightPercent);
    expect(layout.footerYPercent).toBeCloseTo(100 - bandHeightPercent);
    expect(layout.footerHeightPercent).toBe(layout.headerHeightPercent);
  });

  it("builds a schema-valid Remotion color panel and confines copy to the empty bands", () => {
    const layers = buildMarketplaceReelsSplitScreenVisualLayers({
      durationInFrames: 900,
      imageAspectRatio: "9:16",
      imageVariant: "character_reference",
      language: "th",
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
    const [colorPanel, header, footer] = template.layers;

    expect(colorPanel).toMatchObject({ type: "svg", x: 50, width: 50, zIndex: 1 });
    expect(header).toMatchObject({
      type: "text",
      x: 50,
      y: 0,
      height: 5.555555555555557,
      content: "เห็นภาพในทุกช่วงเวลา",
      fontFamily: "Sarabun",
    });
    expect(footer).toMatchObject({
      type: "text",
      x: 50,
      y: 94.44444444444444,
      height: 5.555555555555557,
      content: "ดูรายละเอียดเพิ่มเติมในแคปชัน",
    });
    for (const layer of template.layers.filter(layer => layer.type === "text")) {
      expect(layer).not.toHaveProperty("animation");
    }
  });
});
