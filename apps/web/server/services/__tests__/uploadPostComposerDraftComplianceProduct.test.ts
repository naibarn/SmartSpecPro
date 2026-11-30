import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));

import { saveUploadPostComposerDraft } from "../uploadPostService";

function makeDb(products: Array<{ id: string }>) {
  const selectQuery: any = {};
  selectQuery.from = vi.fn(() => selectQuery);
  selectQuery.where = vi.fn(() => selectQuery);
  selectQuery.limit = vi.fn(async () => products);

  const draft = {
    id: 31,
    tenantId: "tenant-1",
    userId: 42,
    profileId: null,
    platform: "tiktok",
    contentText: "Sponsored draft",
    contentLink: null,
    mediaRefs: null,
    complianceProductRef: "product-1",
    createdAt: new Date("2026-11-30T10:00:00.000Z"),
    updatedAt: new Date("2026-11-30T10:00:00.000Z"),
  };
  const returning = vi.fn().mockResolvedValue([draft]);
  const values = vi.fn(() => ({ returning }));
  const insert = vi.fn(() => ({ values }));
  const db = {
    select: vi.fn(() => selectQuery),
    insert,
  };
  return { db, draft, insert, values, returning, selectQuery };
}

describe("Upload-Post draft compliance product reference", () => {
  beforeEach(() => vi.clearAllMocks());

  it("stores an owner-scoped product reference with the unpublished draft", async () => {
    const state = makeDb([{ id: "product-1" }]);
    const saved = await saveUploadPostComposerDraft({
      tenantId: "tenant-1",
      userId: 42,
      platform: "tiktok",
      contentText: "Sponsored draft",
      complianceProductRef: " product-1 ",
      db: state.db as never,
    });

    expect(state.selectQuery.where).toHaveBeenCalledOnce();
    expect(state.values).toHaveBeenCalledWith(expect.objectContaining({ complianceProductRef: "product-1" }));
    expect(saved.complianceProductRef).toBe("product-1");
  });

  it("rejects a product that is not owned in the authenticated tenant and user scope", async () => {
    const state = makeDb([]);

    await expect(saveUploadPostComposerDraft({
      tenantId: "tenant-1",
      userId: 42,
      platform: "tiktok",
      contentText: "Sponsored draft",
      complianceProductRef: "product-from-another-tenant",
      db: state.db as never,
    })).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(state.insert).not.toHaveBeenCalled();
  });
});
