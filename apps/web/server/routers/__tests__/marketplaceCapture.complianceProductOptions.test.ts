import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listOptions: vi.fn(), suggestClassification: vi.fn() }));

vi.mock("../../services/marketplaceProductComplianceService", async importOriginal => {
  const actual = await importOriginal<typeof import("../../services/marketplaceProductComplianceService")>();
  return {
    ...actual,
    listMarketplaceProductComplianceOptions: mocks.listOptions,
    suggestMarketplaceProductClassification: mocks.suggestClassification,
  };
});

import { marketplaceCaptureRouter } from "../marketplaceCapture";
import type { TrpcContext } from "../../_core/context";

function createContext(): TrpcContext {
  return {
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
    user: {
      id: 42,
      email: "compliance-options@example.test",
      role: "admin",
      currentTenantId: "tenant_options",
    } as TrpcContext["user"],
    userToken: null,
    privateVaultToken: null,
    tenantId: "tenant_options",
    publicUrl: "https://example.test",
  };
}

describe("marketplaceCapture compliance product option routes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("preserves the original array response for existing list clients", async () => {
    const items = [{
      id: "product-1",
      productName: "Smart Bottle",
      brand: null,
      platform: "shopee",
      classificationStatus: "CLASSIFICATION_REQUIRED",
      productAuthorizationStatus: "UNVERIFIED",
      advertisingAuthorizationStatus: "UNVERIFIED",
    }];
    mocks.listOptions.mockResolvedValue({ items, nextCursor: "cursor" });
    const caller = marketplaceCaptureRouter.createCaller(createContext());

    await expect(caller.listComplianceProductOptions()).resolves.toEqual(items);
    expect(mocks.listOptions).toHaveBeenCalledWith({
      userId: 42,
      tenantId: "tenant_options",
      limit: 100,
    });
  });

  it("exposes a separate tenant-scoped cursor and search contract", async () => {
    const result = { items: [], nextCursor: "next-page" };
    mocks.listOptions.mockResolvedValue(result);
    const caller = marketplaceCaptureRouter.createCaller(createContext());

    await expect(caller.searchComplianceProductOptions({
      limit: 10,
      cursor: "cursor-page-1",
      query: "Bottle",
    })).resolves.toEqual(result);
    expect(mocks.listOptions).toHaveBeenCalledWith({
      userId: 42,
      tenantId: "tenant_options",
      limit: 10,
      cursor: "cursor-page-1",
      query: "Bottle",
    });
  });

  it("routes product classification through the authenticated tenant scope", async () => {
    const result = {
      inputDigest: "a".repeat(64),
      cached: false,
      creditsUsed: 1,
      suggestion: { categoryId: "COSMETICS", productKind: "COSMETIC", confidence: "high" },
    };
    mocks.suggestClassification.mockResolvedValue(result);
    const caller = marketplaceCaptureRouter.createCaller(createContext());

    await expect(caller.suggestProductClassification({ productId: "product-1" })).resolves.toEqual(result);
    expect(mocks.suggestClassification).toHaveBeenCalledWith({
      userId: 42,
      tenantId: "tenant_options",
      productId: "product-1",
    });
  });
});
