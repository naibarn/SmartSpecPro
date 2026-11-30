import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0461_product_advertising_compliance_engine.sql", import.meta.url), "utf8");

describe("SPEC-327 compliance registry migration", () => {
  it("creates an additive, tenant/app-scoped receipt and versioned policy registry", () => {
    for (const table of [
      "compliance_policy_sources",
      "compliance_policy_versions",
      "compliance_policy_rules",
      "compliance_regression_cases",
      "compliance_policy_activation_events",
      "compliance_decision_receipts",
      "compliance_audit_events",
    ]) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
    }
    expect(migration).toContain("UNIQUE (tenant_id, app_id, idempotency_key)");
    expect(migration).toContain("content_digest");
    expect(migration).toContain("evidence_refs_json");
    expect(migration).toContain("worker_job_id");
    expect(migration).not.toMatch(/claim_text|media_bytes|document_content/i);
  });

  it("seeds only source-backed Shopee Affiliate rules as verified; other packs remain unverified", () => {
    expect(migration).toContain("SHOPEE_AFFILIATE_TH");
    expect(migration).toContain("SHOPEE_AFFILIATE_PROHIBITED_PRODUCT");
    expect(migration).toContain("c14028c7b0d7a5d7b8c6be8fd644022977949815afa1a278100c615f1f40340d");
    expect(migration).toContain("TIKTOK_SHOP_TH");
    expect(migration).toContain("UNVERIFIED");
    expect(migration).toContain("CLASSIFICATION_REQUIRED");
  });

  it("makes registry evidence append-only and grants Core only read/insert access", () => {
    expect(migration).toContain("reject_compliance_immutable_mutation");
    expect(migration).toContain("BEFORE UPDATE OR DELETE");
    expect(migration).toContain("GRANT SELECT, INSERT ON TABLE");
    expect(migration).not.toMatch(/GRANT\s+.*(?:UPDATE|DELETE).*compliance_/i);
  });
});
