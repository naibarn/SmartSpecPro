const PRODUCT_KIND_LABELS: Record<string, string> = {
  GENERAL_CONSUMER: "สินค้าอุปโภคทั่วไป",
  GENERAL_FOOD: "อาหารทั่วไป",
  FOOD_SUPPLEMENT: "อาหารเสริม",
  COSMETIC: "เครื่องสำอาง",
  MEDICAL_DEVICE: "เครื่องมือแพทย์",
  HERBAL_PRODUCT: "ผลิตภัณฑ์สมุนไพร",
  DRUG: "ยา",
  SPECIAL_REGULATED: "สินค้าควบคุมพิเศษ",
  WEAPON: "อาวุธ",
  TOBACCO: "ผลิตภัณฑ์ยาสูบ",
  ALCOHOL: "เครื่องดื่มแอลกอฮอล์",
  ANIMAL_OR_CARCASS: "ผลิตภัณฑ์จากสัตว์หรือซากสัตว์",
};

export function savedMarketplaceAiCategoryLabel(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const result = data as Record<string, any>;
  const profile = result.profile;
  const product = result.product;
  const proposal = result.savedClassificationProposal;
  if (!profile || !product || !proposal) return "";
  const digest = String(product.classificationInputDigest ?? "");
  const categoryId = String(profile.categoryId ?? "");
  if (
    !digest ||
    proposal.inputDigest !== digest ||
    !categoryId ||
    proposal.categoryId !== categoryId ||
    proposal.suggestion?.categoryId !== categoryId ||
    profile.classificationStatus === "VERIFIED"
  ) {
    return "";
  }
  const kind = String(proposal.suggestion?.productKind ?? "");
  if (!kind || kind === "UNCERTAIN") return "";
  return `${PRODUCT_KIND_LABELS[kind] ?? kind} (${categoryId})`;
}
