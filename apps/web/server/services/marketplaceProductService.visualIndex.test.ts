import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({
  getDb: vi.fn(),
}));

vi.mock("./vectorize-search", () => ({
  searchImages: vi.fn(),
  searchImagesByBuffer: vi.fn(),
}));

vi.mock("./vectorize-indexing", () => ({
  indexImage: vi.fn(),
  indexImageBuffer: vi.fn(),
  indexImageEmbedding: vi.fn(),
  indexImageEmbeddingBuffer: vi.fn(),
}));

vi.mock("./marketplaceImageEmbeddingSettings", () => ({
  isMarketplaceImageEmbeddingEnabled: vi.fn().mockResolvedValue(false),
}));

vi.mock("../storage", () => ({
  storageReadBuffer: vi.fn(),
}));

vi.mock("./appRuntimeConfig", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./appRuntimeConfig")>();
  return {
    ...actual,
    getAppRuntimeConfig: vi.fn().mockResolvedValue({ publicUrl: "https://smartaihub.app" }),
  };
});

const {
  indexMarketplaceProductImagesForVisualSearch,
  isSafeMarketplaceImageIndexUrlForTest,
} = await import("./marketplaceProductService");
const { getDb } = await import("../db");
const { indexImage, indexImageBuffer } = await import("./vectorize-indexing");
const { indexImageEmbeddingBuffer } = await import("./vectorize-indexing");
const { isMarketplaceImageEmbeddingEnabled } = await import("./marketplaceImageEmbeddingSettings");
const { storageReadBuffer } = await import("../storage");

describe("marketplace product visual index URL policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isMarketplaceImageEmbeddingEnabled).mockResolvedValue(false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires https image URLs", () => {
    expect(isSafeMarketplaceImageIndexUrlForTest("http://cdn.example.com/product.jpg")).toBe(false);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://cdn.example.com/product.jpg")).toBe(true);
  });

  it("blocks localhost and private IP literals", () => {
    expect(isSafeMarketplaceImageIndexUrlForTest("https://localhost/product.jpg")).toBe(false);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://127.0.0.1/product.jpg")).toBe(false);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://10.0.0.12/product.jpg")).toBe(false);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://192.168.1.10/product.jpg")).toBe(false);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://172.16.1.10/product.jpg")).toBe(false);
  });

  it("honors configured allowed hosts", () => {
    const allowedHosts = ["cdn.example.com", "images.example.org"];

    expect(isSafeMarketplaceImageIndexUrlForTest("https://cdn.example.com/product.jpg", allowedHosts)).toBe(true);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://thumbs.cdn.example.com/product.jpg", allowedHosts)).toBe(true);
    expect(isSafeMarketplaceImageIndexUrlForTest("https://other.example.com/product.jpg", allowedHosts)).toBe(false);
  });

  it("fails closed in production when no UI-managed allowed hosts are configured", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(isSafeMarketplaceImageIndexUrlForTest("https://cdn.example.com/product.jpg")).toBe(false);
  });

  it("reads captured product images through managed storage instead of the session-protected file URL", async () => {
    const imageBuffer = Buffer.from("captured-image");
    const assetStorageKey = "marketplace-captures/capture-1/images/product-main.webp";
    const assetQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "asset-1", storageKey: assetStorageKey }]),
    };
    const hostQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue([{ value: "smartaihub.app", valueJson: null }]),
      }),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn()
        .mockReturnValueOnce(assetQuery)
        .mockReturnValueOnce(hostQuery),
    } as never);
    vi.mocked(storageReadBuffer).mockResolvedValue(imageBuffer);
    vi.mocked(indexImageBuffer).mockResolvedValue({ mutationIds: [], vectorCount: 1 });

    const result = await indexMarketplaceProductImagesForVisualSearch(
      [{
        id: "mpi-1",
        productId: "mp-1",
        captureAssetId: "asset-1",
        type: "main",
        url: "/api/storage/files/marketplace-captures/capture-1/images/product-main.webp",
      }],
      { userId: 1, tenantId: "tenant-1" },
      { productId: "mp-1", productName: "Pink body wash", platform: "tiktok_shop" },
    );

    expect(result).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(storageReadBuffer).toHaveBeenCalledWith(assetStorageKey);
    expect(indexImageBuffer).toHaveBeenCalledWith(expect.objectContaining({
      id: "marketplace-asset-1",
      imageBuffer,
      tenantId: "tenant-1",
      type: "marketplace_image",
      metadata: {
        productId: "mp-1",
        imageId: "mpi-1",
        captureAssetId: "asset-1",
        imageKind: "main",
        platform: "tiktok_shop",
        productName: "Pink body wash",
      },
    }));
    expect(indexImage).not.toHaveBeenCalled();
  });

  it("uses native image embeddings for captured marketplace images when enabled", async () => {
    const imageBuffer = Buffer.from("captured-image");
    const assetQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "asset-2", storageKey: "marketplace/capture-2/main.webp" }]),
    };
    const hostQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue([{ value: "smartaihub.app", valueJson: null }]),
      }),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValueOnce(assetQuery).mockReturnValueOnce(hostQuery),
    } as never);
    vi.mocked(storageReadBuffer).mockResolvedValue(imageBuffer);
    vi.mocked(indexImageEmbeddingBuffer).mockResolvedValue({ mutationIds: [], vectorCount: 1 });
    vi.mocked(isMarketplaceImageEmbeddingEnabled).mockResolvedValue(true);

    const result = await indexMarketplaceProductImagesForVisualSearch(
      [{
        id: "mpi-2",
        productId: "mp-2",
        captureAssetId: "asset-2",
        type: "main",
        url: "/api/storage/files/marketplace/capture-2/main.webp",
      }],
      { userId: 1, tenantId: "tenant-1" },
      {
        productId: "mp-2",
        productName: "Kids water bottle",
        descriptionText: "Long product details. ".repeat(500),
        platform: "tiktok_shop",
      },
    );

    expect(result).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(indexImageEmbeddingBuffer).toHaveBeenCalledWith(expect.objectContaining({
      id: "marketplace-asset-2",
      imageBuffer,
      tenantId: "tenant-1",
      type: "marketplace_image",
    }));
    expect(
      vi.mocked(indexImageEmbeddingBuffer).mock.calls[0]?.[0].metadata?.productDescription,
    ).toHaveLength(1_000);
    expect(indexImageBuffer).not.toHaveBeenCalled();
  });
});
