import { describe, expect, it } from "vitest";
import {
  canAutoApproveStagedProductFrame,
  getStagedProductFidelity,
  isStagedProductFrameBlocked,
  selectStagedPrimaryProductReference,
  stagedProductReferenceNeedsSelection,
} from "../stagedProductFidelity";

describe("staged product fidelity", () => {
  const cover = { url: "cover", role: "product", active: true };
  const green = { url: "green", role: "product_angle", active: true };
  const character = { url: "cast", role: "character", active: true };

  it("anchors one selected formula first and leaves other candidates available but inactive", () => {
    expect(
      selectStagedPrimaryProductReference([cover, character, green], "green")
    ).toEqual([
      { ...green, role: "product", productBundle: false },
      { ...cover, role: "product_angle", active: false, productBundle: false },
      character,
    ]);
  });

  it("asks once for an ambiguous cover and recognizes a confirmed bundle, but still checks other angles", () => {
    expect(stagedProductReferenceNeedsSelection("ready", false)).toBe(false);
    expect(
      stagedProductReferenceNeedsSelection("multiple_products", false)
    ).toBe(true);
    expect(
      stagedProductReferenceNeedsSelection("multiple_products", true)
    ).toBe(false);
    expect(
      stagedProductReferenceNeedsSelection("conflicting_angles", true)
    ).toBe(true);
    expect(stagedProductReferenceNeedsSelection("unavailable", false)).toBe(
      false
    );
  });

  it("holds mismatches and uncertain artifacts for review and never applies the old result to a replacement frame", () => {
    const review = {
      verdict: "review",
      reason: "occluded",
      imageArtifactHash: "first",
    } as const;
    const mismatch = {
      ...review,
      verdict: "mismatch",
      reason: "shape",
    } as const;
    const shot = { imageArtifactHash: "first", productFidelity: review };
    expect(canAutoApproveStagedProductFrame(shot)).toBe(false);
    expect(
      canAutoApproveStagedProductFrame({ ...shot, productFidelity: mismatch })
    ).toBe(false);
    expect(
      canAutoApproveStagedProductFrame({
        ...shot,
        productFidelity: { ...review, verdict: "matched", reason: null },
      })
    ).toBe(true);
    expect(
      getStagedProductFidelity({ ...shot, imageArtifactHash: "new" })
    ).toBeNull();
    expect(isStagedProductFrameBlocked(shot, false)).toBe(true);
    expect(isStagedProductFrameBlocked(shot, true)).toBe(false);
    expect(
      isStagedProductFrameBlocked({ ...shot, productFidelity: mismatch }, true)
    ).toBe(true);
  });
});
