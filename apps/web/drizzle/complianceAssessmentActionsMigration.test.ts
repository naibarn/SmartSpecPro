import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0464_compliance_assessment_actions.sql", import.meta.url), "utf8");

describe("SPEC-327 compliance assessment recovery migration", () => {
  it("adds persisted publish authority and allowed recovery actions without changing existing records", () => {
    expect(migration).toContain("ALTER TABLE public.legacy_compliance_assessments");
    expect(migration).toContain("ADD COLUMN commercial_publish_allowed boolean NOT NULL DEFAULT false");
    expect(migration).toContain("ADD COLUMN allowed_actions jsonb NOT NULL DEFAULT '[]'::jsonb");
    expect(migration).not.toMatch(/UPDATE\s+public\.legacy_compliance_assessments/i);
    expect(migration).not.toMatch(/DROP\s+(?:COLUMN|TABLE)/i);
  });
});
