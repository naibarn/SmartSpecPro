import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assessStagedProductReferenceImages,
  currentStagedProductReferenceAssessment,
  stagedProductReferenceSet,
  verifyStagedProductImage,
} from "../marketplaceAutoReviewStagedProductFidelity";

const { visionCall } = vi.hoisted(() => ({ visionCall: vi.fn() }));
vi.mock("../verticalDramaStoryBible", () => ({
  executeVisionAwareJsonCallWithRetry: visionCall,
}));
vi.mock("../enabledLlmModels", async importOriginal => ({
  ...await importOriginal<typeof import("../enabledLlmModels")>(),
  loadEnabledLlmModelRows: vi.fn(async () => [
    {
      modelId: "vision",
      providerModelId: "vision",
      supportsVision: true,
      isRecommended: true,
      priority: 1,
    },
  ]),
}));

const context = { userId: 12, tenantId: "tenant", preferredModel: "vision" };
const cover = {
  url: "/api/storage/files/product/cover.webp",
  role: "product",
  active: true,
};
const single = {
  url: "/api/storage/files/product/green.webp",
  role: "product_angle",
  active: true,
};

describe("staged product reference and output vision", () => {
  beforeEach(() => visionCall.mockReset());

  it("keeps the assessment only for the same ordered reference set and intent", () => {
    const refs = stagedProductReferenceSet([cover, single]);
    const pipeline = {
      productReferenceAssessment: {
        hash: refs.hash,
        status: "multiple_products",
      },
    };
    const result = (customReferenceManifest: object[]) =>
      currentStagedProductReferenceAssessment({
        customReferenceManifest,
        stagedPipeline: pipeline,
      });
    expect(result([cover, single]).status).toBe("multiple_products");
    expect(result([single, cover]).status).toBeUndefined();
    expect(
      result([{ ...cover, productBundle: true }, single]).status
    ).toBeUndefined();
    expect(
      result([cover, { ...single, active: false }]).status
    ).toBeUndefined();
  });

  it("passes only active product URLs in the exact order and retains crop choices for ambiguous covers", async () => {
    const crops = [
      { label: "ขวดสีเขียว", x: 0.2, y: 0.3, width: 0.2, height: 0.5 },
    ];
    visionCall.mockResolvedValue({
      data: { status: "multiple_products", crops },
      usedVision: true,
    });
    const refs = stagedProductReferenceSet([
      cover,
      { ...single, active: false },
      { ...single, role: "character" },
    ]);
    await expect(
      assessStagedProductReferenceImages({ ...context, ...refs })
    ).resolves.toEqual({ status: "multiple_products", crops });
    expect(visionCall).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 12,
        tenantId: "tenant",
        disableTextFallback: true,
        images: [{ label: "Primary product reference", url: cover.url }],
      })
    );
  });

  it("checks the generated frame against the original selected product, and requires review if vision could not run", async () => {
    const image = {
      ...context,
      imageArtifactHash: "frame",
      imageUrl: "/api/storage/files/frame.png",
      urls: [single.url],
      bundle: false,
    };
    visionCall.mockResolvedValueOnce({
      data: { verdict: "mismatch", reason: "color" },
      usedVision: true,
    });
    await expect(verifyStagedProductImage(image)).resolves.toEqual({
      verdict: "mismatch",
      reason: "color",
      imageArtifactHash: "frame",
    });
    expect(
      visionCall.mock.calls[0][0].images.map(
        (value: { url: string }) => value.url
      )
    ).toEqual([image.imageUrl, single.url]);
    visionCall.mockResolvedValueOnce({
      data: { verdict: "matched", reason: null },
      usedVision: false,
    });
    await expect(verifyStagedProductImage(image)).resolves.toEqual({
      verdict: "review",
      reason: "unavailable",
      imageArtifactHash: "frame",
    });
  });
});
