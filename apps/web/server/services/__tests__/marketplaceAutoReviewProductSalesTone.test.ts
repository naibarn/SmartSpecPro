import { describe, expect, it } from "vitest";
import { creativeDirectionDirectiveForTest } from "../marketplaceAutoReviewService";

describe("direct product sales review direction", () => {
  it("uses a need-first direct sales structure with a clear CTA", () => {
    const directive = creativeDirectionDirectiveForTest({
      reviewTone: "product_sales_direct",
      contentMode: "product_review",
    });

    expect(directive).toContain("Review tone: รีวิวสินค้าแบบนำเสนอขาย");
    expect(directive).toContain(
      "Viewer need → Product connection → Feature → Demonstration → Fit → CTA"
    );
    expect(directive).toContain("verified features");
    expect(directive).toContain("product facts");
    expect(directive).not.toContain("unsupported claims");
  });

  it("does not turn product-inspired content into a sales pitch", () => {
    const directive = creativeDirectionDirectiveForTest({
      reviewTone: "product_sales_direct",
      contentMode: "product_inspired",
    });

    expect(directive).not.toContain("นำเสนอขายสินค้าโดยตรง");
    expect(directive).not.toContain("Product feature → Demonstration → Proof → Fit → CTA");
  });
});
