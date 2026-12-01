import { describe, expect, it } from "vitest";
import { inferMarketplaceProductRisk } from "./marketplaceProductRiskSignals";

describe("inferMarketplaceProductRisk", () => {
  it("does not classify a cosmetic as a supplement from an ingredient word in its title", () => {
    expect(inferMarketplaceProductRisk({
      productName: "ครีมอาบน้ำ บำรุงผิวด้วยวิตามิน",
      marketplaceCategoryHint: "Vitamins and supplements",
      classificationStatus: "CLASSIFICATION_REQUIRED",
    })).toEqual({ status: "UNCLASSIFIED" });
  });

  it("does not infer legal product groups from free-text Marketplace categories", () => {
    expect(inferMarketplaceProductRisk({
      marketplaceCategoryHint: "Vitamins and supplements",
      classificationStatus: "CLASSIFICATION_REQUIRED",
    })).toEqual({ status: "UNCLASSIFIED" });
  });

  it("uses an explicitly proposed compliance category as a review signal", () => {
    expect(inferMarketplaceProductRisk({
      productName: "Daily wash",
      categoryId: "COSMETICS",
      classificationStatus: "UNVERIFIED",
    })).toEqual({
      status: "POTENTIAL_RISK",
      category: "COSMETICS",
      matchedBy: "COMPLIANCE_CATEGORY",
    });
  });

  it("carries a category risk surfaced by the shared policy assessment into the preflight", () => {
    expect(inferMarketplaceProductRisk({
      productName: "Herbal balm",
      assessmentReasonCodes: ["TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED"],
    })).toEqual({
      status: "POTENTIAL_RISK",
      category: "HERBAL",
      matchedBy: "POLICY_ASSESSMENT",
    });
  });

  it("keeps an unclassified product in the unknown state instead of calling it safe", () => {
    expect(inferMarketplaceProductRisk({
      productName: "Everyday item",
      classificationStatus: "CLASSIFICATION_REQUIRED",
    })).toEqual({ status: "UNCLASSIFIED" });
  });

  it("reports no matching signal without treating that result as publishing clearance", () => {
    expect(inferMarketplaceProductRisk({
      productName: "Everyday item",
      categoryId: "GENERAL",
      classificationStatus: "VERIFIED",
    })).toEqual({ status: "NO_KNOWN_SIGNAL" });
  });
});
