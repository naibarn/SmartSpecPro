import { describe, expect, it, vi } from "vitest";
import { decodeJwt } from "jose";

import {
  LegacyComplianceApiError,
  LegacyComplianceClient,
  assertCommercialPublishAllowed,
} from "../legacyComplianceClient";
import { buildContentVersion, deriveCommercialSignals, digestArtifact } from "../legacyComplianceService";

const now = Date.parse("2026-11-30T05:00:00.000Z");
const key = "0123456789abcdef0123456789abcdef";
const submission = {
  action: "PUBLISH_COMMERCIAL" as const,
  checkpoint: "FINAL_PUBLISH" as const,
  jurisdiction: "TH",
  platform: "META",
  commerciality: "COMMERCIAL" as const,
  product: { ref: "product:123", categoryId: null, classificationStatus: "CLASSIFICATION_REQUIRED" as const },
  evidence: [],
  contentDigest: "a".repeat(64),
  contentVersion: "v3",
  idempotencyKey: "publish:post:5:v3",
};

function apiResponse(overrides: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    receipt: {
      receiptId: "d965db11-8169-4efc-b1f6-2da8fe3c5d54",
      contentDigest: "a".repeat(64),
      contentVersion: "v3",
      decision: "ALLOW",
      verificationStatus: "VERIFIED",
      expiresAt: new Date(now + 30_000).toISOString(),
      policyVersions: [],
    },
    evaluation: {
      decision: "ALLOW",
      verificationStatus: "VERIFIED",
      commercialPublishAllowed: true,
      storyContinuationAllowed: true,
      allowedActions: [],
      findings: [],
      policyVersions: [],
    },
    ...overrides,
  }), { status: 200, headers: { "content-type": "application/json" } });
}

describe("Legacy compliance Core adapter", () => {
  it("signs the server-derived tenant and app identity and sends only the digest contract", async () => {
    const fetcher = vi.fn(async () => apiResponse());
    const client = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://127.0.0.1:3200", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
      fetch: fetcher as typeof fetch,
      now: () => now,
    });

    await client.publishValidation("tenant-42", submission);
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    const payload = JSON.parse(String(init.body));
    const token = decodeJwt(String((init.headers as Record<string, string>).authorization).slice("Bearer ".length));
    expect(String(url)).toBe("http://127.0.0.1:3200/v1/compliance/publish-validation");
    expect(token).toMatchObject({ appId: "smartaihub-legacy", tenantId: "tenant-42", sub: "tenant-42", tokenUse: "compliance-module" });
    expect(payload).toMatchObject({ checkpoint: "FINAL_PUBLISH", contentDigest: "a".repeat(64), contentVersion: "v3" });
    expect(payload).not.toHaveProperty("tenantId");
    expect(payload).not.toHaveProperty("claimText");
  });

  it("fails closed if service configuration is missing and rejects unsafe Core URLs", async () => {
    const missing = new LegacyComplianceClient({ env: {} });
    await expect(missing.publishValidation("tenant-42", submission)).rejects.toMatchObject({ status: 503, code: "compliance_unavailable" });
    const unsafeUrl = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://example.test", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
    });
    await expect(unsafeUrl.publishValidation("tenant-42", submission)).rejects.toMatchObject({ status: 503 });
  });

  it("uses final publish validation only for commercial final submissions", async () => {
    const client = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://localhost:3200", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
      fetch: vi.fn(async () => apiResponse()) as typeof fetch,
      now: () => now,
    });
    await expect(client.check("tenant-42", submission)).rejects.toThrow("USE_PUBLISH_VALIDATION_FOR_FINAL_COMMERCIAL_CONTENT");
    await expect(client.publishValidation("tenant-42", { ...submission, platform: null })).rejects.toThrow("FINAL_COMMERCIAL_PUBLISH_CONTEXT_REQUIRED");
  });

  it("requires a fresh ALLOW or WARN decision with VERIFIED evidence before dispatch", () => {
    const allowed = JSON.parse('{"receipt":{"receiptId":"d965db11-8169-4efc-b1f6-2da8fe3c5d54","contentDigest":"' + "a".repeat(64) + '","contentVersion":"v3","decision":"ALLOW","verificationStatus":"VERIFIED","expiresAt":"' + new Date(now + 30_000).toISOString() + '","policyVersions":[]},"evaluation":{"decision":"ALLOW","verificationStatus":"VERIFIED","commercialPublishAllowed":true,"storyContinuationAllowed":true,"allowedActions":[],"findings":[],"policyVersions":[]}}');
    expect(() => assertCommercialPublishAllowed(allowed, now)).not.toThrow();
    const denied = { ...allowed, evaluation: { ...allowed.evaluation, commercialPublishAllowed: false, decision: "RESTRICT", verificationStatus: "UNVERIFIED" } };
    expect(() => assertCommercialPublishAllowed(denied, now)).toThrow("โฆษณาสินค้านี้ยังเผยแพร่เชิงพาณิชย์ไม่ได้");
    expect(() => assertCommercialPublishAllowed({ ...allowed, receipt: { ...allowed.receipt, expiresAt: new Date(now - 1_000).toISOString() } }, now)).toThrow();
  });

  it("holds a commercial publish when advisory claim candidates still need review", () => {
    const allowed = JSON.parse('{"receipt":{"receiptId":"d965db11-8169-4efc-b1f6-2da8fe3c5d54","contentDigest":"' + "a".repeat(64) + '","contentVersion":"v3","decision":"ALLOW","verificationStatus":"VERIFIED","expiresAt":"' + new Date(now + 30_000).toISOString() + '","policyVersions":[]},"evaluation":{"decision":"ALLOW","verificationStatus":"VERIFIED","commercialPublishAllowed":true,"storyContinuationAllowed":true,"allowedActions":[],"findings":[],"policyVersions":[],"advisoryCandidates":[{"reasonCode":"CLAIM_REVIEW_GUARANTEE_OR_SAFETY","confidence":0.85}]}}');
    expect(() => assertCommercialPublishAllowed(allowed, now)).toThrow("โฆษณาสินค้านี้ยังเผยแพร่เชิงพาณิชย์ไม่ได้");
  });

  it("converts malformed Core payloads and API outages to explicit unavailable errors", async () => {
    const invalidClient = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://localhost:3200", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
      fetch: vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch,
      now: () => now,
    });
    await expect(invalidClient.publishValidation("tenant-42", submission)).rejects.toMatchObject({ status: 502 });
    const outageClient = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://localhost:3200", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
      fetch: vi.fn(async () => { throw new Error("network"); }) as typeof fetch,
      now: () => now,
    });
    await expect(outageClient.publishValidation("tenant-42", submission)).rejects.toBeInstanceOf(LegacyComplianceApiError);
  });

  it("rejects malformed recovery actions before persisting or displaying them", async () => {
    const client = new LegacyComplianceClient({
      env: { SMARTAIHUB_COMPLIANCE_CORE_URL: "http://localhost:3200", SMARTAIHUB_COMPLIANCE_SERVICE_KEY: key },
      fetch: vi.fn(async () => apiResponse({
        evaluation: {
          decision: "RESTRICT",
          verificationStatus: "UNVERIFIED",
          commercialPublishAllowed: false,
          storyContinuationAllowed: true,
          allowedActions: ["SAVE_UNPUBLISHED_DRAFT", { unexpected: true }],
          findings: [],
          policyVersions: [],
        },
      })) as typeof fetch,
      now: () => now,
    });
    await expect(client.check("tenant-42", { ...submission, action: "CHECK_COMPLIANCE", checkpoint: "PRODUCT_INTAKE" }))
      .rejects.toMatchObject({ status: 502, code: "compliance_response_invalid" });
  });

  it("derives commerciality from persisted product, affiliate, and Auto Review provenance", () => {
    expect(deriveCommercialSignals({
      tenantId: "tenant-42",
      entityRef: "post:10",
      platform: "facebook",
      metadata: { source: "marketplace_auto_review_reels", snapshot: { affiliateMode: "description" } },
    })).toMatchObject({ commercial: true, aiGenerated: true });
    expect(deriveCommercialSignals({
      tenantId: "tenant-42",
      entityRef: "post:11",
      platform: "facebook",
      contentLink: "https://shopee.co.th/product/4/20?utm_content=affiliate",
      metadata: {},
    })).toMatchObject({ commercial: true, affiliatePlatform: "SHOPEE_AFFILIATE" });
    expect(deriveCommercialSignals({
      tenantId: "tenant-42",
      entityRef: "post:12",
      platform: "facebook",
      contentText: "ประกาศกิจกรรมชุมชน",
      metadata: { source: "manual", isCommercial: false },
    }).commercial).toBe(false);
  });

  it("binds the final digest and version to text, links, media, and stored provenance", () => {
    const first = {
      tenantId: "tenant-42",
      entityRef: "post:10",
      platform: "facebook",
      contentText: "Claim A",
      mediaRefs: ["https://cdn.example/a.png"],
      metadata: { source: "marketplace_auto_review_reels", productRef: "product:3" },
      updatedAt: "2026-11-30T05:00:00.000Z",
    };
    expect(digestArtifact(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(digestArtifact({ ...first, contentText: "Claim B" })).not.toBe(digestArtifact(first));
    expect(buildContentVersion(first)).toContain("post:10:2026-11-30T05:00:00.000Z:");
  });
});
