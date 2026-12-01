import { z } from "zod";

export const MARKETPLACE_PRODUCT_COMPLIANCE_CATEGORIES = [
  "GENERAL",
  "FOOD",
  "COSMETICS",
  "MEDICAL_DEVICE",
  "HERBAL",
  "DRUG",
  "SPECIAL_REGULATED_PRODUCT",
  "WEAPONS",
  "TOBACCO",
  "ANIMALS_AND_CARCASSES",
  "POWDERED_MILK",
  "JEWELRY_INVESTMENT_METALS",
  "JEWELRY_RING",
  "JEWELRY_EARRINGS",
  "JEWELRY_WRIST_BRACELET",
  "JEWELRY_ANKLET",
  "JEWELRY_CHARM_PENDANT",
  "SERVICE_UTILITIES",
  "SERVICE_DONATION",
  "SERVICE_LOCAL",
  "SERVICE_INVESTMENT",
] as const;

export const MARKETPLACE_PRODUCT_KINDS = [
  "GENERAL_CONSUMER",
  "GENERAL_FOOD",
  "FOOD_SUPPLEMENT",
  "COSMETIC",
  "MEDICAL_DEVICE",
  "HERBAL_PRODUCT",
  "DRUG",
  "SPECIAL_REGULATED",
  "WEAPON",
  "TOBACCO",
  "ALCOHOL",
  "ANIMAL_OR_CARCASS",
  "POWDERED_MILK",
  "JEWELRY_INVESTMENT_METAL",
  "JEWELRY",
  "SERVICE_UTILITY",
  "SERVICE_DONATION",
  "SERVICE_LOCAL",
  "SERVICE_INVESTMENT",
  "UNCERTAIN",
] as const;

export const marketplaceProductClassificationSuggestionSchema = z
  .object({
    categoryId: z.enum(MARKETPLACE_PRODUCT_COMPLIANCE_CATEGORIES),
    productKind: z.enum(MARKETPLACE_PRODUCT_KINDS),
    confidence: z.enum(["high", "medium", "low"]),
    summary: z.string().trim().min(1).max(500),
    evidence: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
    uncertainties: z.array(z.string().trim().min(1).max(300)).max(4),
  })
  .strict();

export type ProductClassificationCandidate = z.infer<
  typeof marketplaceProductClassificationSuggestionSchema
>;

export type MarketplaceProductClassificationSuggestion =
  ProductClassificationCandidate & {
    skillId: "marketplace-product-classifier";
    skillVersion: string;
    suggestedAt: string;
  };
