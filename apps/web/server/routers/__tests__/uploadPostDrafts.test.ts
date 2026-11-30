import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveDraft: vi.fn(),
  listDrafts: vi.fn(),
  deleteDraft: vi.fn(),
  resolveTenantId: vi.fn(() => "tenant-1"),
}));

vi.mock("../../services/uploadPostService", () => ({
  saveUploadPostComposerDraft: mocks.saveDraft,
  listUploadPostComposerDrafts: mocks.listDrafts,
  deleteUploadPostComposerDraft: mocks.deleteDraft,
}));

vi.mock("../../services/tenantContext", () => ({
  resolveTenantIdVarchar: mocks.resolveTenantId,
}));

vi.mock("../../_core/rateLimitedProcedure", () => ({
  createRateLimitMiddleware: () => async ({ next }: { next: () => Promise<unknown> }) => next(),
}));

import { uploadPostRouter } from "../uploadPost";

function createCaller(userId = 42, tenantId: string | null = "tenant-1") {
  return uploadPostRouter.createCaller({
    user: {
      id: userId,
      openId: `user-${userId}`,
      email: "user@example.com",
      name: "Publisher",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
      currentTenantId: tenantId,
    },
    tenantId,
    userToken: null,
    privateVaultToken: null,
    publicUrl: "https://example.com",
    req: { ip: "127.0.0.1", headers: {}, protocol: "https" } as never,
    res: {} as never,
  });
}

describe("uploadPostRouter unpublished drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveTenantId.mockReturnValue("tenant-1");
    mocks.listDrafts.mockResolvedValue([]);
    mocks.saveDraft.mockResolvedValue({ id: 8, platform: "facebook" });
    mocks.deleteDraft.mockResolvedValue({ id: 8, deleted: true });
  });

  it("lists drafts only for the authenticated tenant and user", async () => {
    await createCaller(42, "tenant-1").listDrafts();

    expect(mocks.listDrafts).toHaveBeenCalledWith({ tenantId: "tenant-1", userId: 42 });
  });

  it("saves an unpublished composer draft using trusted identity instead of client identity", async () => {
    await createCaller(42, "tenant-1").saveDraft({
      profileId: 55,
      platform: "tiktok",
      contentText: "Held for review",
      contentLink: "https://example.com/product",
      mediaRefs: ["https://cdn.example.com/clip.mp4"],
      complianceProductRef: "product-1",
      tenantId: "tenant-victim",
      userId: 999,
    } as never);

    expect(mocks.saveDraft).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      profileId: 55,
      platform: "tiktok",
      contentText: "Held for review",
      contentLink: "https://example.com/product",
      mediaRefs: ["https://cdn.example.com/clip.mp4"],
      complianceProductRef: "product-1",
      draftId: undefined,
    });
  });

  it("keeps an explicitly selected product reference with the Upload-Post draft", async () => {
    await createCaller(42, "tenant-1").saveDraft({
      profileId: 55,
      platform: "tiktok",
      contentText: "Sponsored product draft",
      complianceProductRef: "product-1",
    });

    expect(mocks.saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-1",
      userId: 42,
      complianceProductRef: "product-1",
    }));
  });

  it("deletes a draft using authenticated tenant and user scope", async () => {
    await createCaller(42, "tenant-1").deleteDraft({ draftId: 8 });

    expect(mocks.deleteDraft).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      draftId: 8,
    });
  });
});
