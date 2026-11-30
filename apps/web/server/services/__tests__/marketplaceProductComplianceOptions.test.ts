import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import { listMarketplaceProductComplianceOptions } from "../marketplaceProductComplianceService";

describe("listMarketplaceProductComplianceOptions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns a compact, owner-scoped search page with a continuation cursor", async () => {
    const rows = [
      {
        id: "product-1",
        productName: "Smart Bottle",
        brand: "Hydrate",
        platform: "shopee",
        cursorUpdatedAt: "2026-11-30T12:00:00.123456Z",
        classificationStatus: "CLASSIFICATION_REQUIRED",
        productAuthorizationStatus: "UNVERIFIED",
        advertisingAuthorizationStatus: "UNVERIFIED",
      },
      {
        id: "product-2",
        productName: "Smart Bottle XL",
        brand: "Hydrate",
        platform: "shopee",
        cursorUpdatedAt: "2026-11-29T12:00:00.654321Z",
        classificationStatus: "VERIFIED",
        productAuthorizationStatus: "VERIFIED",
        advertisingAuthorizationStatus: "VERIFIED",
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

    const result = await listMarketplaceProductComplianceOptions({
        tenantId: "tenant-1",
        userId: 42,
        query: "Bottle",
        limit: 1,
        cursor: null,
      });

    expect(result.items).toEqual([{
      id: "product-1",
      productName: "Smart Bottle",
      brand: "Hydrate",
      platform: "shopee",
      classificationStatus: "CLASSIFICATION_REQUIRED",
      productAuthorizationStatus: "UNVERIFIED",
      advertisingAuthorizationStatus: "UNVERIFIED",
    }]);
    expect(result.nextCursor).toEqual(expect.any(String));
    expect(select).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.anything(),
        productName: expect.anything(),
        platform: expect.anything(),
        classificationStatus: expect.anything(),
      })
    );
    expect(query.where).toHaveBeenCalledOnce();
    expect(query.limit).toHaveBeenCalledWith(2);

    await listMarketplaceProductComplianceOptions({
      tenantId: "tenant-1",
      userId: 42,
      query: "Bottle",
      limit: 1,
      cursor: result.nextCursor,
    });
    expect(query.where).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed pagination cursors", async () => {
    const query: any = {};
    query.from = vi.fn(() => query);
    query.leftJoin = vi.fn(() => query);
    query.where = vi.fn(() => query);
    query.orderBy = vi.fn(() => query);
    query.limit = vi.fn(async () => []);
    mocks.getDb.mockResolvedValue({ select: vi.fn(() => query) });

    await expect(listMarketplaceProductComplianceOptions({
      tenantId: "tenant-1",
      userId: 42,
      cursor: "not-a-cursor",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(query.where).not.toHaveBeenCalled();
  });
});
