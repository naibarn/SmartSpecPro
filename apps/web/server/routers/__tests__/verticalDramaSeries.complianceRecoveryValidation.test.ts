import { describe, expect, it } from "vitest";
import * as verticalDramaSeries from "../verticalDramaSeries";

describe("Vertical Drama product tie-in compliance recovery input", () => {
  it("accepts a bounded user-reviewed recovery history while preserving other tie-in fields", () => {
    const schema = verticalDramaSeries.verticalDramaProductTieInInputSchema;
    expect(schema).toBeDefined();
    const result = schema!.safeParse({
      enabled: true,
      productName: "Herbal balm",
      complianceRecoveryHistory: [{
        action: "SAFE_REWRITE",
        sourceCaption: "Original promotional wording",
        candidateCaption: "Neutral product placement wording",
        savedAt: "2026-12-01T00:00:00.000Z",
      }],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.productName).toBe("Herbal balm");
  });

  it("rejects oversized recovery text and oversized history arrays", () => {
    const schema = verticalDramaSeries.verticalDramaProductTieInInputSchema;
    expect(schema).toBeDefined();
    const oversizedText = schema!.safeParse({
      complianceRecoveryHistory: [{
        action: "REMOVE_CLAIM",
        sourceCaption: "x".repeat(2_001),
        candidateCaption: "",
        savedAt: "2026-12-01T00:00:00.000Z",
      }],
    });
    expect(oversizedText.success).toBe(false);

    const entries = Array.from({ length: 11 }, () => ({
      action: "REMOVE_CLAIM",
      sourceCaption: "",
      candidateCaption: "",
      savedAt: "2026-12-01T00:00:00.000Z",
    }));
    expect(schema!.safeParse({ complianceRecoveryHistory: entries }).success).toBe(false);
  });
});
