import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("./0463_nullable_compliance_receipt_platform.sql", import.meta.url), "utf8");

describe("SPEC-327 compliance receipt platform migration", () => {
  it("allows channel-neutral checks while preserving the existing receipt contract", () => {
    expect(migration).toMatch(/ALTER\s+COLUMN\s+platform\s+DROP\s+NOT\s+NULL/i);
    expect(migration).not.toMatch(/DROP\s+(?:TABLE|COLUMN)|DELETE\s+FROM/i);
  });
});
