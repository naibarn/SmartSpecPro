import { describe, expect, it, vi } from "vitest";
import type { LegacyComplianceCheckResponse, LegacyComplianceSubmission } from "../legacyComplianceClient";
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
  },
});

describe("Legacy compliance publishing enforcement", () => {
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

  it("keeps media bytes and claim text out of the Core request", async () => {
    let captured: LegacyComplianceSubmission | null = null;
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      captured = submission;
      return baseResponse(submission);
    });
    await validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:14",
      platform: "facebook",
      contentText: "Specific claim text",
      mediaRefs: ["https://cdn.example/final.mp4"],
      metadata: { source: "marketplace_auto_review_photo_post" },
    }, { client: { publishValidation } as any });
    expect(captured).not.toHaveProperty("contentText");
    expect(captured).not.toHaveProperty("mediaRefs");
    expect(captured?.contentDigest).toMatch(/^[a-f0-9]{64}$/);
  });

  it("runs an advisory generated-media scan before the required final publish check", async () => {
    const mediaSubmissions: LegacyComplianceSubmission[] = [];
    const publishValidation = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => baseResponse(submission));
    const mediaScan = vi.fn(async (_tenantId: string, submission: LegacyComplianceSubmission) => {
      mediaSubmissions.push(submission);
      return baseResponse(submission);
    });
    const result = await validateLegacyCommercialPublish({
      tenantId: "tenant-1",
      entityRef: "social-post:15",
      platform: "facebook",
      contentText: "Commercial post",
      mediaRefs: ["https://cdn.example/final.mp4"],
      metadata: { source: "marketplace_auto_review_reels" },
    }, { client: { publishValidation, mediaScan } as any });
    expect(mediaScan).toHaveBeenCalledOnce();
    expect(mediaSubmissions[0]).toMatchObject({ action: "CONTINUE_STORY", checkpoint: "GENERATED_MEDIA", mediaType: "video" });
    expect(result.mediaChecks).toHaveLength(1);
    expect(result.checks).toHaveLength(1);
  });
});
