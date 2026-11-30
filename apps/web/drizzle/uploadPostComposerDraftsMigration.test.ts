import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0465_upload_post_composer_drafts.sql", import.meta.url), "utf8");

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
