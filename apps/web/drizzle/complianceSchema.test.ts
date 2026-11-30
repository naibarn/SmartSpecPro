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
