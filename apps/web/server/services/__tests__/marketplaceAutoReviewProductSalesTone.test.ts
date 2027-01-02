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

describe("field demonstration product review direction", () => {
  it("leads with real footage and grounds test narration in visible evidence", () => {
    const directive = creativeDirectionDirectiveForTest({
      reviewTone: "product_field_demo_review",
      contentMode: "product_review",
    });

    expect(directive).toContain("Review tone: สาธิตหน้างาน / รีวิวทดสอบจริง");
    expect(directive).toContain(
      "ผลที่เห็น → สถานการณ์ → สินค้าและชิ้นส่วน → วิธีใช้ → ทดสอบหน้างาน → ความเหมาะสม → CTA",
    );
    expect(directive).toContain("supplied footage");
    expect(directive).toContain("Never invent");
  });
});
