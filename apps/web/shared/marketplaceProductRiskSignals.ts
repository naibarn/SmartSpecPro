/**
 * Conservative preflight hints derived from product metadata. These signals
 * help users notice products that may need review; they are not legal
 * classifications, authorization checks, or publishing decisions.
 */

export type MarketplaceProductRiskCategory =
  | "SUPPLEMENT_HEALTH"
  | "FOOD"
  | "HERBAL"
  | "COSMETICS"
  | "MEDICAL_DEVICE"
  | "DRUG"
  | "SPECIAL_REGULATED_PRODUCT"
  | "WEAPONS"
  | "TOBACCO"
  | "ALCOHOL";

export type MarketplaceProductRiskScreen =
  | {
      status: "POTENTIAL_RISK";
      category: MarketplaceProductRiskCategory;
      matchedBy: "POLICY_ASSESSMENT" | "COMPLIANCE_CATEGORY";
    }
  | { status: "UNCLASSIFIED" }
  | { status: "NO_KNOWN_SIGNAL" };

type MarketplaceProductRiskInput = {
  productName?: string | null;
  marketplaceCategoryHint?: string | null;
  categoryId?: string | null;
  classificationStatus?: string | null;
  assessmentReasonCodes?: readonly string[];
};

const COMPLIANCE_CATEGORY_MAP: Record<string, MarketplaceProductRiskCategory> = {
  FOOD: "FOOD",
  FOOD_BEVERAGE: "FOOD",
  SUPPLEMENT: "SUPPLEMENT_HEALTH",
  HERBAL: "HERBAL",
  COSMETICS: "COSMETICS",
  MEDICAL_DEVICE: "MEDICAL_DEVICE",
  DRUG: "DRUG",
  SPECIAL_REGULATED_PRODUCT: "SPECIAL_REGULATED_PRODUCT",
  WEAPONS: "WEAPONS",
  TOBACCO: "TOBACCO",
};

const ASSESSMENT_REASON_MAP: Record<string, MarketplaceProductRiskCategory> = {
  TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED: "HERBAL",
  TH_FDA_FOOD_AUTHORIZATION_REVIEW_REQUIRED: "FOOD",
  TH_FDA_COSMETICS_AUTHORIZATION_REVIEW_REQUIRED: "COSMETICS",
  TH_FDA_MEDICAL_DEVICE_AUTHORIZATION_REVIEW_REQUIRED: "MEDICAL_DEVICE",
  TH_FDA_DRUG_AUTHORIZATION_REVIEW_REQUIRED: "DRUG",
  TH_FDA_SPECIAL_REGULATED_PRODUCT_REVIEW_REQUIRED: "SPECIAL_REGULATED_PRODUCT",
};

export function inferMarketplaceProductRisk(input: MarketplaceProductRiskInput): MarketplaceProductRiskScreen {
  const assessmentCategory = input.assessmentReasonCodes
    ?.map((reasonCode) => ASSESSMENT_REASON_MAP[reasonCode])
    .find((category): category is MarketplaceProductRiskCategory => Boolean(category));
  if (assessmentCategory) {
    return { status: "POTENTIAL_RISK", category: assessmentCategory, matchedBy: "POLICY_ASSESSMENT" };
  }

  const categoryId = (input.categoryId ?? "").trim().toUpperCase();
  const complianceCategory = COMPLIANCE_CATEGORY_MAP[categoryId];
  if (complianceCategory) {
    return { status: "POTENTIAL_RISK", category: complianceCategory, matchedBy: "COMPLIANCE_CATEGORY" };
  }

  if (input.classificationStatus !== "VERIFIED") return { status: "UNCLASSIFIED" };
  return { status: "NO_KNOWN_SIGNAL" };
}
