import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import { listMarketplaceProductComplianceOptions } from "../marketplaceProductComplianceService";

describe("listMarketplaceProductComplianceOptions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns only compact product and compliance status fields for the owner scope", async () => {
    const rows = [
      {
        id: "product-1",
        productName: "Smart Bottle",
        brand: "Hydrate",
        platform: "shopee",
        classificationStatus: "CLASSIFICATION_REQUIRED",
        productAuthorizationStatus: "UNVERIFIED",
        advertisingAuthorizationStatus: "UNVERIFIED",
      },
    ];
    const query: any = {};
    query.from = vi.fn(() => query);
    query.leftJoin = vi.fn(() => query);
    query.where = vi.fn(() => query);
    query.orderBy = vi.fn(() => query);
    query.limit = vi.fn(async () => rows);
    const select = vi.fn(() => query);
    mocks.getDb.mockResolvedValue({ select });

    await expect(
      listMarketplaceProductComplianceOptions({
        tenantId: "tenant-1",
        userId: 42,
      })
    ).resolves.toEqual(rows);
    expect(select).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.anything(),
        productName: expect.anything(),
        platform: expect.anything(),
        classificationStatus: expect.anything(),
      })
    );
    expect(query.limit).toHaveBeenCalledWith(100);
  });
});
