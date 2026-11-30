import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0462_product_compliance_data_plane.sql", import.meta.url), "utf8");

describe("SPEC-327 Legacy app data-plane migration", () => {
  it("adds tenant-scoped product profiles, append-only evidence, assessments, and audit events", () => {
    for (const table of [
      "marketplace_product_compliance_profiles",
      "marketplace_product_compliance_evidence",
      "legacy_compliance_assessments",
      "legacy_compliance_audit_events",
    ]) expect(migration).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
    expect(migration).toContain("UNIQUE (tenant_id, product_id)");
    expect(migration).toContain("verified_by_user_id IS NOT NULL AND verified_at IS NOT NULL");
    expect(migration).toContain("content_digest varchar(64) NOT NULL CHECK");
  });

  it("stores only evidence references and decision summaries, never uploaded document bodies or raw claims", () => {
    expect(migration).toContain("evidence_ref varchar(512)");
    expect(migration).toContain("findings_summary jsonb");
    expect(migration).not.toMatch(/document_content|raw_media|claim_text|document_bytes/i);
    expect(migration).toContain("BEFORE UPDATE OR DELETE");
  });
});
