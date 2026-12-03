import { describe, expect, it } from "vitest";
import { resolveMarketplaceCreativeDirection } from "../marketplaceAutoReviewCreativeFormat";

const product = {
  productName: "Travel bottle",
  description: "A leak-resistant bottle for commuting.",
  specs: { volume: "500 ml", material: "stainless steel" },
  imageUrls: ["https://example.test/bottle.png"],
};

describe("Marketplace Auto Review creative format direction", () => {
  it("is absent unless explicitly enabled, preserving the legacy planner path", () => {
    expect(resolveMarketplaceCreativeDirection({ product })).toBeUndefined();
    expect(resolveMarketplaceCreativeDirection({
      product,
      request: { enabled: false, format: "product_cinematic" },
    })).toBeUndefined();
  });

  it("selects a requested starter format and records only product-grounded evidence", () => {
    expect(resolveMarketplaceCreativeDirection({
      product,
      request: {
        enabled: true,
        mode: "creative",
        format: "product_faq",
        hook: "decision_guide",
        audience: "  commuters  ",
      },
    })).toMatchObject({
      mode: "creative",
      format: "product_faq",
      hook: "decision_guide",
      audience: "commuters",
      evidence: ["product_name", "description", "specifications", "reference_images"],
      score: 100,
    });
  });

  it("falls back to a visible-product format when a requested format lacks capability", () => {
    const direction = resolveMarketplaceCreativeDirection({
      product,
      request: {
        enabled: true,
        format: "motion_graphics_product_breakdown",
      },
    });
    expect(direction).toMatchObject({
      format: "product_detail_reveal",
      hook: "product_question",
    });
    expect(direction?.warnings).toContain(
      "requested_creative_format_not_supported_by_evidence_or_capability",
    );
  });

  it("does not manufacture a creative direction when there is no usable product evidence", () => {
    expect(resolveMarketplaceCreativeDirection({
      product: { productName: "", imageUrls: [] },
      request: { enabled: true, format: "product_cinematic" },
    })).toBeUndefined();
  });
});
