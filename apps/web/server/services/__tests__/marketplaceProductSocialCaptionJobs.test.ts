import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAppRuntimeConfig: vi.fn(),
  getMarketplaceProductWithAccess: vi.fn(),
  generateMarketplaceSocialCaption: vi.fn(),
}));

vi.mock("../appRuntimeConfig", async importOriginal => ({
  ...(await importOriginal<typeof import("../appRuntimeConfig")>()),
  getAppRuntimeConfig: mocks.getAppRuntimeConfig,
}));
vi.mock("../marketplaceProductService", async importOriginal => ({
  ...(await importOriginal<typeof import("../marketplaceProductService")>()),
  getMarketplaceProductWithAccess: mocks.getMarketplaceProductWithAccess,
}));
vi.mock("../marketplaceAutoReviewSocialCaptionSkillRunner", () => ({
  generateMarketplaceSocialCaption: mocks.generateMarketplaceSocialCaption,
}));

import { executeMarketplaceProductCaptionVariants } from "../marketplaceProductSocialCaptionJobs";

const product = {
  id: "mp-test-product",
  productName: "น้ำหอมอาบน้ำ",
  descriptionText: "เจลอาบน้ำกลิ่นดอกไม้",
  productCategory: "Bath & Shower",
  brand: "RuiFeiShi",
};
const image = {
  id: "image-test-product",
  storageKey: "products/test/main.jpg",
  url: "https://example.test/product.jpg",
};

const productSnapshotHash = createHash("sha256")
  .update(
    JSON.stringify({
      productId: product.id,
      productName: product.productName,
      descriptionText: product.descriptionText,
      productCategory: product.productCategory,
      brand: product.brand,
      imageId: image.id,
      imageStorageKey: image.storageKey,
      imageUrl: image.url,
    }),
  )
  .digest("hex");

describe("executeMarketplaceProductCaptionVariants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppRuntimeConfig.mockResolvedValue({
      publicUrl: "https://smartaihub.app",
    });
    mocks.getMarketplaceProductWithAccess.mockResolvedValue({
      product,
      images: [image],
    });
    mocks.generateMarketplaceSocialCaption.mockResolvedValue({
      caption: "แคปชันสินค้า",
      hashtags: ["เจลอาบน้ำ", "น้ำหอม", "ดูแลผิว", "ของใช้", "รีวิวสินค้า"],
    });
  });

  it("does not request Reel overlay copy for Facebook product captions", async () => {
    const result = await executeMarketplaceProductCaptionVariants({
      productId: product.id,
      requestIdempotencyKey: "request-key",
      productSnapshotHash,
      jobId: "job-id",
      userId: 17,
      tenantId: "tenant-17",
    });

    expect(result.output.completedCount).toBe(3);
    expect(mocks.generateMarketplaceSocialCaption).toHaveBeenCalledTimes(3);
    for (const [input] of mocks.generateMarketplaceSocialCaption.mock.calls) {
      expect(input).toMatchObject({
        platform: "Facebook",
        includeReelOverlayCopy: false,
        hashtagCount: 5,
      });
    }
  });
});
