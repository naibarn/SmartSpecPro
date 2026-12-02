import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../MarketplaceCaptureProductDetail.tsx"),
  "utf-8",
);

describe("MarketplaceCaptureProductDetail compliance navigation", () => {
  it("links the current product detail to its compliance page", () => {
    expect(source).toContain(
      'href={`/marketplace-capture/products/${encodeURIComponent(productId)}/compliance`}',
    );
    expect(source).toContain('{isThaiLocale ? "ดูผลวิเคราะห์และหมวดสินค้า" : "View product analysis & category"}');
    expect(source).toContain('variant="default"');
  });
});
