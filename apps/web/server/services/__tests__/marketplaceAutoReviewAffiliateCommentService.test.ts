import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  decrypt: vi.fn(),
  validateLegacyCommercialPublish: vi.fn(),
  publishAffiliateCommentOnce: vi.fn(),
}));

vi.mock("../../db", () => ({ getDb: mocks.getDb }));
vi.mock("../crypto", () => ({ decrypt: mocks.decrypt }));
vi.mock("../legacyComplianceService", () => ({ validateLegacyCommercialPublish: mocks.validateLegacyCommercialPublish }));
vi.mock("../marketplaceAutoReviewAffiliateComment", () => ({ publishAffiliateCommentOnce: mocks.publishAffiliateCommentOnce }));

import { postAffiliateCommentOnPublishedAutoReview } from "../marketplaceAutoReviewAffiliateCommentService";

describe("Auto Review affiliate comment publishing", () => {
  beforeEach(() => {
    mocks.getDb.mockReset();
    mocks.decrypt.mockReset().mockReturnValue("page-token");
    mocks.validateLegacyCommercialPublish.mockReset().mockRejectedValue(new Error("COMPLIANCE_BLOCKED"));
    mocks.publishAffiliateCommentOnce.mockReset().mockResolvedValue("published");
  });

  it("posts the first comment without the added legacy compliance gate", async () => {
    const metadata = {
      source: "marketplace_auto_review_reels",
      externalVideoId: "video-91",
      snapshot: {
        affiliateMode: "first_comment",
        affiliateUrl: "https://shop.example/item?aff=tracking",
      },
      affiliateCommentStatus: "pending_confirmation",
      affiliateLinkStatus: "comment_pending_confirmation",
    };
    const row = {
      post: { id: 91, status: "published", providerPostId: "story-91", updatedAt: new Date(), metadata },
      page: {
        providerPageId: "123",
        status: "active",
        selectedForPublishing: true,
        encryptedPageAccessToken: "encrypted-token",
        tokenExpiresAt: null,
      },
      connection: {
        provider: "meta",
        status: "active",
        grantedScopes: ["pages_manage_engagement"],
        metadata: { permissionVerificationStatus: "verified" },
      },
    };
    const select = vi.fn(() => ({
      from: () => ({
        innerJoin: () => ({
          innerJoin: () => ({
            where: () => ({ limit: async () => [row] }),
          }),
        }),
      }),
    }));
    mocks.getDb.mockResolvedValue({ select, update: vi.fn() });

    await expect(postAffiliateCommentOnPublishedAutoReview({
      tenantId: "tenant-1",
      userId: 42,
      postId: 91,
      format: "reels",
      confirmPendingConfirmation: true,
    })).resolves.toEqual({ status: "published", postId: 91 });

    expect(mocks.validateLegacyCommercialPublish).not.toHaveBeenCalled();
    expect(mocks.publishAffiliateCommentOnce).toHaveBeenCalledWith(expect.objectContaining({
      pageId: "123",
      objectId: "video-91",
      accessToken: "page-token",
      affiliateUrl: "https://shop.example/item?aff=tracking",
    }));
  });

  it("allows the automatic follow-up only after the worker confirms Facebook processing is stable", async () => {
    const metadata = {
      source: "marketplace_auto_review_reels",
      externalVideoId: "video-91",
      snapshot: {
        affiliateMode: "first_comment",
        affiliateUrl: "https://shop.example/item?aff=tracking",
      },
      affiliateCommentStatus: "waiting_for_facebook",
      affiliateLinkStatus: "comment_waiting_for_facebook",
    };
    const row = {
      post: { id: 91, status: "published", providerPostId: "story-91", updatedAt: new Date(), metadata },
      page: { providerPageId: "123", status: "active", selectedForPublishing: true, encryptedPageAccessToken: "encrypted-token", tokenExpiresAt: null },
      connection: { provider: "meta", status: "active", grantedScopes: ["pages_manage_engagement"], metadata: { permissionVerificationStatus: "verified" } },
    };
    const select = vi.fn(() => ({
      from: () => ({
        innerJoin: () => ({
          innerJoin: () => ({ where: () => ({ limit: async () => [row] }) }),
        }),
      }),
    }));
    mocks.getDb.mockResolvedValue({ select, update: vi.fn(() => ({ set: () => ({ where: async () => undefined }) })) });

    await expect(postAffiliateCommentOnPublishedAutoReview({
      tenantId: "tenant-1",
      userId: 42,
      postId: 91,
      format: "reels",
      confirmFacebookProcessingReady: true,
    })).resolves.toEqual({ status: "published", postId: 91 });

    expect(mocks.publishAffiliateCommentOnce).toHaveBeenCalledWith(expect.objectContaining({ objectId: "video-91" }));
  });
});
