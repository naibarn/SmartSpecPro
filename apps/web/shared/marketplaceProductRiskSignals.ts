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
      matchedBy: "POLICY_ASSESSMENT" | "COMPLIANCE_CATEGORY" | "MARKETPLACE_CATEGORY" | "PRODUCT_NAME";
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

const CATEGORY_TERMS: Array<{ category: MarketplaceProductRiskCategory; terms: string[] }> = [
  { category: "SUPPLEMENT_HEALTH", terms: [
    "ผลิตภัณฑ์เสริมอาหาร", "อาหารเสริม", "วิตามิน", "คอลลาเจน", "โปรตีนเสริม",
    "dietary supplement", "supplement", "vitamin", "collagen", "protein powder",
  ] },
  { category: "MEDICAL_DEVICE", terms: ["เครื่องมือแพทย์", "อุปกรณ์การแพทย์", "medical device"] },
  { category: "DRUG", terms: ["ยาแผน", "ยาใช้ภายนอก", "ยารักษา", "drug", "medicine", "medication"] },
  { category: "HERBAL", terms: ["ผลิตภัณฑ์สมุนไพร", "สมุนไพร", "herbal product", "herbal supplement"] },
  { category: "COSMETICS", terms: [
    "เครื่องสำอาง", "ครีม", "แชมพู", "สบู่", "เซรั่ม", "โลชั่น", "cosmetic", "skincare", "shampoo", "soap", "serum", "lotion",
  ] },
  { category: "FOOD", terms: ["อาหาร", "เครื่องดื่ม", "ขนม", "food", "beverage", "snack"] },
  { category: "TOBACCO", terms: ["บุหรี่", "ยาสูบ", "tobacco", "cigarette", "vape", "vaping"] },
  { category: "ALCOHOL", terms: ["เครื่องดื่มแอลกอฮอล์", "สุรา", "เบียร์", "ไวน์", "alcohol", "beer", "wine", "spirits"] },
  { category: "WEAPONS", terms: ["อาวุธ", "ปืน", "กระสุน", "weapon", "firearm", "ammunition"] },
  { category: "SPECIAL_REGULATED_PRODUCT", terms: ["ผลิตภัณฑ์ควบคุม", "special regulated product"] },
];

function normalize(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").trim().toLocaleLowerCase();
}

function findCategorySignal(value: string): MarketplaceProductRiskCategory | null {
  const normalized = normalize(value);
  if (!normalized) return null;
  for (const group of CATEGORY_TERMS) {
    if (group.terms.some((term) => normalized.includes(normalize(term)))) return group.category;
  }
  return null;
}

export function inferMarketplaceProductRisk(input: MarketplaceProductRiskInput): MarketplaceProductRiskScreen {
  const assessmentCategory = input.assessmentReasonCodes
    ?.map((reasonCode) => ASSESSMENT_REASON_MAP[reasonCode])
    .find((category): category is MarketplaceProductRiskCategory => Boolean(category));
  if (assessmentCategory) {
    return { status: "POTENTIAL_RISK", category: assessmentCategory, matchedBy: "POLICY_ASSESSMENT" };
  }

  const categoryId = normalize(input.categoryId).toUpperCase();
  const complianceCategory = COMPLIANCE_CATEGORY_MAP[categoryId];
  if (complianceCategory) {
    return { status: "POTENTIAL_RISK", category: complianceCategory, matchedBy: "COMPLIANCE_CATEGORY" };
  }

  const marketplaceCategory = findCategorySignal(input.marketplaceCategoryHint ?? "");
  if (marketplaceCategory) {
    return { status: "POTENTIAL_RISK", category: marketplaceCategory, matchedBy: "MARKETPLACE_CATEGORY" };
  }

  const productName = findCategorySignal(input.productName ?? "");
  if (productName) {
    return { status: "POTENTIAL_RISK", category: productName, matchedBy: "PRODUCT_NAME" };
  }

  if (input.classificationStatus !== "VERIFIED") return { status: "UNCLASSIFIED" };
  return { status: "NO_KNOWN_SIGNAL" };
}
