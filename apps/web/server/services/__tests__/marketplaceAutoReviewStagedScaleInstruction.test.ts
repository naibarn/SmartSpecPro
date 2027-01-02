import { describe, expect, it } from "vitest";
import { buildStagedProductScaleInstruction } from "../marketplaceAutoReviewStagedScaleInstruction";

describe("staged product scale instruction", () => {
  it("preserves realistic product proportions consistently across shots", () => {
    const instruction = buildStagedProductScaleInstruction({
      productName: "Handheld bottle",
      description: "500 ml bottle",
      language: "en",
    });

    expect(instruction).toContain("PRODUCT SCALE LOCK");
    expect(instruction).toContain("500 ml");
    expect(instruction).toContain("CROSS-SHOT SCALE CONTINUITY");
    expect(instruction).toContain(
      "keep the product's apparent size similar in every shot"
    );
  });

  it("includes the same scale continuity requirement in Thai", () => {
    const instruction = buildStagedProductScaleInstruction({
      productName: "ขวดดูแลผิว",
      description: "100 มล.",
      language: "th",
    });

    expect(instruction).toContain("ล็อกสเกลสินค้า");
    expect(instruction).toContain("ความต่อเนื่องข้ามช็อต");
    expect(instruction).toContain("100 ml");
  });
});
