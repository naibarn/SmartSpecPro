import { describe, expect, it } from "vitest";
import { projectStagedProductTruthEvidence } from "../marketplaceAutoReviewStagedProductFidelity";

describe("staged Product Truth evidence projection", () => {
  it("preserves a genuine output mismatch as repair-required with source evidence", () => {
    const projection = projectStagedProductTruthEvidence({
      imageArtifactHash: "frame-a",
      referenceManifestHash: "reference-a",
      product: { sku: "SKU-1", variant: "green" },
      productFidelity: {
        imageArtifactHash: "frame-a",
        verdict: "mismatch",
        reason: "color",
      },
    });

    expect(projection).toMatchObject({
      status: "REPAIR_REQUIRED",
      advisory: true,
      coverage: {
        sku: "unknown",
        variant: "unknown",
        reference: "mismatch",
        appearance: "mismatch",
        scale: "unknown",
        label: "unknown",
      },
    });
    expect(projection.reasonCodes).toContain("product_appearance_mismatch:color");
    expect(projection.sources).toContainEqual(expect.objectContaining({
      field: "appearance",
      source: "staged_product_fidelity",
      artifactHash: "frame-a",
    }));
  });

  it("keeps unavailable or stale evidence advisory and unknown instead of inventing verification", () => {
    const projection = projectStagedProductTruthEvidence({
      imageArtifactHash: "frame-new",
      referenceManifestHash: "reference-a",
      product: { sku: "SKU-1" },
      productFidelity: {
        imageArtifactHash: "frame-old",
        verdict: "matched",
        reason: null,
      },
    });

    expect(projection.status).toBe("NEEDS_REVIEW");
    expect(projection.coverage).toMatchObject({
      sku: "unknown",
      reference: "unknown",
      appearance: "unknown",
      scale: "unknown",
      label: "unknown",
    });
    expect(projection.sources.some(source => source.field === "appearance")).toBe(false);
    expect(projection.reasonCodes).toContain("product_fidelity_unavailable");
  });

  it("does not make a matched physical appearance claim cover SKU, variant, label, or scale", () => {
    const projection = projectStagedProductTruthEvidence({
      imageArtifactHash: "frame-a",
      referenceManifestHash: "reference-a",
      product: { sku: "SKU-1", variant: "green" },
      productFidelity: {
        imageArtifactHash: "frame-a",
        verdict: "matched",
        reason: null,
      },
    });

    expect(projection.status).toBe("WARNING");
    expect(projection.coverage).toMatchObject({
      reference: "verified",
      appearance: "verified",
      sku: "unknown",
      variant: "unknown",
      scale: "unknown",
      label: "unknown",
    });
  });
});
