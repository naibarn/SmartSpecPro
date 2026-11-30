import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0465_upload_post_composer_drafts.sql", import.meta.url), "utf8");
const complianceMigration = readFileSync(new URL("./0467_upload_post_draft_compliance_product.sql", import.meta.url), "utf8");

describe("Upload-Post composer drafts migration", () => {
  it("creates an additive unpublished draft store scoped to a tenant and user", () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.upload_post_composer_drafts');
    expect(migration).toMatch(/tenant_id varchar\(36\) NOT NULL REFERENCES public\.tenants\(id\) ON DELETE CASCADE/i);
    expect(migration).toMatch(/user_id integer NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/i);
    expect(migration).toMatch(/media_refs jsonb/i);
    expect(migration).toMatch(/profile_id integer REFERENCES public\.upload_post_profiles\(id\) ON DELETE SET NULL/i);
    expect(migration).toMatch(/upload_post_composer_drafts_tenant_user_updated_idx/i);
    expect(migration).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM/i);
  });
});

describe("Upload-Post compliance product reference migration", () => {
  it("adds a nullable product reference without rewriting existing drafts", () => {
    expect(complianceMigration).toMatch(/ALTER TABLE public\.upload_post_composer_drafts/i);
    expect(complianceMigration).toMatch(/ADD COLUMN IF NOT EXISTS compliance_product_ref varchar\(64\)/i);
    expect(complianceMigration).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE public\.upload_post_composer_drafts/i);
  });
});
