import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import {
  complianceAuditEvents,
  complianceDecisionReceipts,
  compliancePolicyActivationEvents,
  compliancePolicyRules,
  compliancePolicySources,
  compliancePolicyVersions,
  complianceRegressionCases,
  complianceDecisionReceipts,
  marketplaceProductComplianceEvidence,
  marketplaceProductComplianceProfiles,
  legacyComplianceAssessments,
  legacyComplianceAuditEvents,
} from "./schema";

describe("SPEC-327 compliance control-plane schema", () => {
  it("stores policy source provenance and immutable version/rule references", () => {
    expect(getTableColumns(compliancePolicySources).sourceUrl).toBeDefined();
    expect(getTableColumns(compliancePolicySources).sourceDigest).toBeDefined();
    expect(getTableColumns(compliancePolicyVersions).effectiveFrom).toBeDefined();
    expect(getTableColumns(compliancePolicyVersions).lastVerifiedAt).toBeDefined();
    expect(getTableColumns(compliancePolicyRules).requiredEvidenceJson).toBeDefined();
    expect(getTableColumns(compliancePolicyRules).exceptionsJson).toBeDefined();
    expect(getTableColumns(compliancePolicyRules).allowedRecoveryActionsJson).toBeDefined();
    expect(getTableColumns(complianceRegressionCases).expectedDecision).toBeDefined();
    expect(getTableColumns(compliancePolicyActivationEvents).operation).toBeDefined();
  });

  it("binds short-lived receipts to tenant, app, artifact, policy set, and canonical worker job", () => {
    const columns = getTableColumns(complianceDecisionReceipts);
    for (const name of ["tenantId", "appId", "contentDigest", "contentVersion", "platform", "policyVersionsJson", "evidenceRefsJson", "workerJobId", "idempotencyKey", "expiresAt"]) {
      expect(columns[name as keyof typeof columns]).toBeDefined();
    }
    expect(getTableColumns(complianceAuditEvents).evidenceDigest).toBeDefined();
  });
});

describe("SPEC-327 Legacy app data-plane schema", () => {
  it("keeps product classification, authorization, evidence, and assessment tenant-scoped", () => {
    const profiles = getTableColumns(marketplaceProductComplianceProfiles);
    for (const name of ["tenantId", "productId", "categoryId", "classificationStatus", "productAuthorizationStatus", "advertisingAuthorizationStatus", "productIdentity", "verifiedByUserId", "verifiedAt"]) {
      expect(profiles[name as keyof typeof profiles]).toBeDefined();
    }
    const evidence = getTableColumns(marketplaceProductComplianceEvidence);
    for (const name of ["tenantId", "profileId", "evidenceType", "evidenceRef", "digest", "verificationStatus", "validFrom", "validUntil", "verifiedByUserId", "verifiedAt"]) {
      expect(evidence[name as keyof typeof evidence]).toBeDefined();
    }
    expect(getTableColumns(legacyComplianceAssessments).coreReceiptId).toBeDefined();
    expect(getTableColumns(legacyComplianceAssessments).findingsSummary).toBeDefined();
    expect(getTableColumns(legacyComplianceAssessments).commercialPublishAllowed).toBeDefined();
    expect(getTableColumns(legacyComplianceAssessments).allowedActions).toBeDefined();
    expect(getTableColumns(legacyComplianceAuditEvents).eventType).toBeDefined();
  });

  it("allows channel-neutral compliance receipts for story and intake checks", () => {
    expect(getTableColumns(complianceDecisionReceipts).platform.notNull).toBe(false);
  });
});
