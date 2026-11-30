import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LegacyComplianceCheckResponse, LegacyComplianceSubmission } from "../legacyComplianceClient";

const mocks = vi.hoisted(() => ({ getMediaScan: vi.fn(), getProductCompliance: vi.fn() }));

vi.mock("../legacyComplianceMediaScanService", () => ({
  getLegacyMediaScanCandidatesForPublish: mocks.getMediaScan,
}));
vi.mock("../marketplaceProductComplianceService", () => ({
  getMarketplaceProductComplianceForPublish: mocks.getProductCompliance,
}));

import { validateLegacyCommercialPublish } from "../legacyComplianceService";

const baseResponse = (submission: LegacyComplianceSubmission, decision: "ALLOW" | "RESTRICT" = "ALLOW"): LegacyComplianceCheckResponse => ({
  receipt: {
    receiptId: "d965db11-8169-4efc-b1f6-2da8fe3c5d54",
    contentDigest: submission.contentDigest,
    contentVersion: submission.contentVersion,
    decision,
    verificationStatus: decision === "ALLOW" ? "VERIFIED" : "UNVERIFIED",
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    policyVersions: [],
  },
  evaluation: {
    decision,
    verificationStatus: decision === "ALLOW" ? "VERIFIED" : "UNVERIFIED",
    commercialPublishAllowed: decision === "ALLOW",
    storyContinuationAllowed: true,
    allowedActions: [],
    findings: decision === "ALLOW" ? [] : [{
      reasonCode: "PRODUCT_CLASSIFICATION_REQUIRED",
      decision,
      scope: "INTERNAL_RISK",
      verificationStatus: "UNVERIFIED",
      sourceUrl: null,
      affectedScope: "PRODUCT",
    }],
    policyVersions: [],
    advisoryCandidates: submission.modelCandidates ?? [],
  },
});

describe("Legacy compliance publishing enforcement", () => {
  beforeEach(() => {
    mocks.getProductCompliance.mockResolvedValue(null);
    mocks.getMediaScan.mockImplementation(async ({ mediaRefs }: { mediaRefs: string[] }) => {
      if (mediaRefs.length > 0) {
        throw Object.assign(new Error("Commercial media scan is missing."), { code: "PRECONDITION_FAILED" });
      }
      return { candidates: [], claimRefs: [], mediaTypes: [] };
    });
  });

  it("does not call Core for ordinary noncommercial posts", async () => {
    const publishValidation = vi.fn();
    const result = await validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:12",
      platform: "meta",
      contentText: "Community update",
      metadata: { source: "manual" },
    }, { client: { publishValidation } as any });
    expect(result).toEqual({ commercial: false, checks: [] });
    expect(publishValidation).not.toHaveBeenCalled();
  });

  it("keeps story-only text usable when it matches an advisory commercial phrase pattern", async () => {
    const publishValidation = vi.fn();
    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "story:without-tie-in:17",
      platform: "internal",
      contentText: "ตัวละครพูดคำว่า 100% ในฉากที่ไม่มีสินค้า",
      metadata: { source: "manual", commercialTieIn: false },
    }, { client: { publishValidation } as any })).resolves.toEqual({ commercial: false, checks: [] });
    expect(publishValidation).not.toHaveBeenCalled();
  });

  it("checks destination and affiliate policies and refuses dispatch when either result is restricted", async () => {
    const submissions: LegacyComplianceSubmission[] = [];
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      submissions.push(submission);
      return baseResponse(submission, submission.platform === "SHOPEE_AFFILIATE" ? "RESTRICT" : "ALLOW");
    });
    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:13",
      platform: "meta",
      contentText: "Product demo",
      contentLink: "https://shopee.co.th/product/1/2",
      metadata: { source: "marketplace_auto_review_reels" },
    }, { client: { publishValidation } as any })).rejects.toThrow("โฆษณาสินค้านี้ยังเผยแพร่เชิงพาณิชย์ไม่ได้");
    expect(submissions.map((item) => item.platform)).toEqual(["META", "SHOPEE_AFFILIATE"]);
    expect(submissions.every((item) => item.checkpoint === "FINAL_PUBLISH" && item.action === "PUBLISH_COMMERCIAL")).toBe(true);
  });

  it("loads the selected workspace product and evidence for final publishing validation", async () => {
    mocks.getProductCompliance.mockResolvedValue({
      product: { ref: "product-1", categoryId: "FOOD", classificationStatus: "VERIFIED" },
      evidence: [{
        ref: "evidence-1",
        type: "ADVERTISING_LICENSE",
        verificationStatus: "VERIFIED",
        productRef: "product-1",
        jurisdiction: "TH",
        digest: "a".repeat(64),
      }],
    });
    const submissions: LegacyComplianceSubmission[] = [];
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      submissions.push(submission);
      return baseResponse(submission);
    });

    await validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      userId: 42,
      entityRef: "social-post:21",
      platform: "meta",
      contentText: "Product introduction",
      metadata: {
        source: "manual_social_publishing",
        complianceProductRef: "product-1",
        isCommercial: true,
      },
    }, { client: { publishValidation } as any });

    expect(mocks.getProductCompliance).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: 42,
      productId: "product-1",
    });
    expect(submissions[0]?.product).toEqual({ ref: "product-1", categoryId: "FOOD", classificationStatus: "VERIFIED" });
    expect(submissions[0]?.evidence).toEqual([expect.objectContaining({
      ref: "evidence-1",
      productRef: "product-1",
      type: "ADVERTISING_LICENSE",
    })]);
  });

  it("fails closed for commercial media until stored bytes have a real multimodal scan", async () => {
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      return baseResponse(submission);
    });
    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:14",
      platform: "facebook",
      contentText: "Specific claim text",
      mediaRefs: ["https://cdn.example/final.mp4"],
      metadata: { source: "marketplace_auto_review_photo_post" },
    }, { client: { publishValidation } as any })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("Commercial media scan is missing"),
    });
    expect(publishValidation).not.toHaveBeenCalled();
  });

  it("sends pattern matches as advisory candidates and fails closed at commercial publish", async () => {
    const submissions: LegacyComplianceSubmission[] = [];
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      submissions.push(submission);
      return baseResponse(submission);
    });

    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:16",
      platform: "facebook",
      contentText: "ผลิตภัณฑ์นี้รับประกันผล",
      metadata: { paidPromotion: true, caption: "เห็นผลทันที", hashtags: ["#100%"] },
    }, { client: { publishValidation } as any })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      cause: expect.objectContaining({
        advisoryCandidates: expect.arrayContaining([
          expect.objectContaining({ reasonCode: "CLAIM_REVIEW_GUARANTEE_OR_SAFETY" }),
          expect.objectContaining({ reasonCode: "CLAIM_REVIEW_ABSOLUTE_RESULT" }),
        ]),
      }),
    });
    expect(submissions[0].modelCandidates?.length).toBeGreaterThan(0);
    expect(JSON.stringify(submissions[0])).not.toContain("รับประกันผล");
  });

  it("does not treat metadata-only media scan receipts as multimodal evidence", async () => {
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => baseResponse(submission));
    const mediaScan = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      return baseResponse(submission);
    });
    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:15",
      platform: "facebook",
      contentText: "Commercial post",
      mediaRefs: ["https://cdn.example/final.mp4"],
      metadata: { source: "marketplace_auto_review_reels" },
    }, { client: { publishValidation, mediaScan } as any })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(mediaScan).not.toHaveBeenCalled();
    expect(publishValidation).not.toHaveBeenCalled();
  });

  it("forwards current scan candidates and asset references into the shared final policy check", async () => {
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => baseResponse(submission));
    const mediaScan = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => baseResponse(submission));
    mocks.getMediaScan.mockResolvedValue({
      candidates: [{ reasonCode: "CLAIM_REVIEW_ABSOLUTE_RESULT", confidence: 0.8 }],
      claimRefs: ["a".repeat(32)],
      mediaTypes: ["video/mp4"],
    });

    await expect(validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      userId: 7,
      entityRef: "social-post:17",
      platform: "facebook",
      contentText: "Sponsored video",
      mediaRefs: ["media-asset-reference"],
      metadata: { paidPromotion: true },
    }, { client: { publishValidation, mediaScan } as any })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(mediaScan).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
      checkpoint: "GENERATED_MEDIA",
      mediaType: "video",
      claimRefs: [expect.any(String), "a".repeat(32)],
      modelCandidates: expect.arrayContaining([
        expect.objectContaining({ reasonCode: "CLAIM_REVIEW_ABSOLUTE_RESULT", confidence: 0.8 }),
      ]),
    }));
    expect(publishValidation).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
      checkpoint: "FINAL_PUBLISH",
      modelCandidates: expect.arrayContaining([
        expect.objectContaining({ reasonCode: "CLAIM_REVIEW_ABSOLUTE_RESULT", confidence: 0.8 }),
      ]),
    }));
  });
});
