import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ProductComplianceRiskNotice } from "@/components/marketplaceCapture/ProductComplianceRiskNotice";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";

const PRODUCT_KIND_LABELS: Record<string, [string, string]> = {
  GENERAL_CONSUMER: ["สินค้าอุปโภคทั่วไป", "general consumer product"],
  GENERAL_FOOD: ["อาหารทั่วไป", "general food"],
  FOOD_SUPPLEMENT: ["อาหารเสริม", "food supplement"],
  COSMETIC: ["เครื่องสำอาง", "cosmetic"],
  MEDICAL_DEVICE: ["เครื่องมือแพทย์", "medical device"],
  HERBAL_PRODUCT: ["ผลิตภัณฑ์สมุนไพร", "herbal product"],
  DRUG: ["ยา", "drug or medicine"],
  SPECIAL_REGULATED: ["สินค้าควบคุมพิเศษ", "specially regulated product"],
  WEAPON: ["อาวุธ", "weapon"],
  TOBACCO: ["ผลิตภัณฑ์ยาสูบ", "tobacco product"],
  ALCOHOL: ["เครื่องดื่มแอลกอฮอล์", "alcoholic beverage"],
  UNCERTAIN: ["ยังระบุไม่ได้", "uncertain product group"],
};

const CATEGORY_LABELS: Record<string, [string, string]> = {
  GENERAL: ["สินค้าอุปโภคทั่วไป", "general consumer product"],
  FOOD: ["อาหารหรือเครื่องดื่ม", "food or beverages"],
  SUPPLEMENT_HEALTH: ["อาหารเสริมหรือผลิตภัณฑ์สุขภาพ", "supplements or health products"],
  COSMETICS: ["เครื่องสำอาง", "cosmetics"],
  MEDICAL_DEVICE: ["เครื่องมือแพทย์", "medical devices"],
  HERBAL: ["ผลิตภัณฑ์สมุนไพร", "herbal products"],
  DRUG: ["ยา", "drugs or medicines"],
  SPECIAL_REGULATED_PRODUCT: ["ผลิตภัณฑ์ควบคุมพิเศษ", "specially regulated products"],
  WEAPONS: ["อาวุธหรือสินค้าที่เกี่ยวข้อง", "weapons or related products"],
  TOBACCO: ["ยาสูบหรือบุหรี่ไฟฟ้า", "tobacco or vaping products"],
  ALCOHOL: ["เครื่องดื่มแอลกอฮอล์", "alcoholic beverages"],
};

function categoryLabel(categoryId: string, productKind: string | undefined, thai: boolean): string {
  return (productKind ? PRODUCT_KIND_LABELS[productKind] : null)?.[thai ? 0 : 1]
    ?? CATEGORY_LABELS[categoryId]?.[thai ? 0 : 1]
    ?? categoryId.replaceAll("_", " ").toLowerCase();
}

export function MarketplaceAutoReviewCompliancePanel({ productId }: { productId: string }) {
  const { i18n } = useScopedTranslation(["common"]);
  const thai = (i18n.resolvedLanguage || i18n.language || "en").startsWith("th");
  const copy = thai ? {
    title: "ตรวจข้อกำหนดสินค้าก่อนสร้าง",
    loading: "กำลังโหลดหมวดหมู่สินค้า…",
    unavailable: "โหลดข้อมูลหมวดหมู่ไม่ได้ งานเดิมยังอยู่ กรุณาลองอีกครั้ง",
    retry: "ลองโหลดอีกครั้ง",
    saved: "บันทึกหมวดหมู่จาก AI แล้ว · ผลนี้ยังไม่ใช่การยืนยันสิทธิ์โฆษณา",
    unverified: "ต้องตรวจหมวดหมู่ · ผลตรวจยังไม่ใช่การยืนยันสิทธิ์โฆษณา",
    verified: "ยืนยันหมวดหมู่แล้ว · ผลนี้ยังไม่ใช่การยืนยันสิทธิ์โฆษณา",
    noCategory: "ยังไม่มีหมวดหมู่สินค้า · ผลตรวจยังไม่ใช่การยืนยันสิทธิ์โฆษณา",
  } : {
    title: "Product category before generation",
    loading: "Loading product category…",
    unavailable: "Product category could not be loaded. Saved work remains available; try again.",
    retry: "Retry loading",
    saved: "AI category saved · this result is not advertising clearance",
    unverified: "Category needs review · this result is not advertising clearance",
    verified: "Category verified · this result is not advertising clearance",
    noCategory: "No product category yet · this result is not advertising clearance",
  };

  const profileQuery = trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
    { productId },
    { enabled: Boolean(productId), retry: false },
  );

  if (profileQuery.isLoading) {
    return (
      <VStack as="section" gap={1} padding={3}>
        <Text role="status">{copy.loading}</Text>
      </VStack>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <VStack as="section" gap={1} padding={3}>
        <Heading level={3}>{copy.title}</Heading>
        <Text role="alert">{copy.unavailable}</Text>
        <Button label={copy.retry} variant="secondary" onClick={() => void profileQuery.refetch()} />
      </VStack>
    );
  }

  const { product, profile, classificationSuggestion, savedClassificationProposal } = profileQuery.data;
  const savedProposalMatchesCurrentInput = Boolean(
    savedClassificationProposal &&
    product.classificationInputDigest &&
    savedClassificationProposal.inputDigest === product.classificationInputDigest &&
    savedClassificationProposal.categoryId === profile.categoryId &&
    savedClassificationProposal.suggestion.categoryId === savedClassificationProposal.categoryId &&
    profile.classificationStatus !== "VERIFIED",
  );
  const savedSuggestion = savedProposalMatchesCurrentInput
    ? savedClassificationProposal?.suggestion
    : null;
  const categoryId = savedProposalMatchesCurrentInput
    ? savedClassificationProposal?.categoryId ?? null
    : profile.classificationStatus === "VERIFIED"
      ? profile.categoryId
      : null;
  const categoryKind = savedSuggestion?.productKind ?? classificationSuggestion?.productKind;
  const hasVerifiedCategory = profile.classificationStatus === "VERIFIED" && Boolean(profile.categoryId);
  const findings = profileQuery.data.latestAssessment?.findingsSummary ?? [];

  return (
    <section
      aria-label={copy.title}
      className="border-t border-slate-200 bg-white px-4 py-3 sm:px-5"
    >
      <VStack gap={1}>
        <Heading level={3}>{copy.title}</Heading>
        {product.productName ? <Text type="supporting" maxLines={2}>{product.productName}</Text> : null}
        <Text type="supporting" role={hasVerifiedCategory ? "status" : "alert"} weight="semibold">
          {categoryId
            ? hasVerifiedCategory
              ? copy.verified
              : savedProposalMatchesCurrentInput
                ? copy.saved
                : copy.unverified
            : copy.noCategory}
        </Text>
        {categoryId ? (
          <Banner
            status={hasVerifiedCategory ? "info" : "warning"}
            title={thai
              ? `หมวด: ${categoryLabel(categoryId, categoryKind, true)} (${categoryId})`
              : `Category: ${categoryLabel(categoryId, categoryKind, false)} (${categoryId})`}
            collapsible={false}
          />
        ) : (
          <ProductComplianceRiskNotice
            productId={productId}
            lang={thai ? "th" : "en"}
            productName={product.productName}
            marketplaceCategoryHint={product.marketplaceCategoryHint}
            categoryId={profile.categoryId}
            classificationStatus={profile.classificationStatus}
            productIdentity={profile.productIdentity as Record<string, unknown>}
            classificationSuggestion={classificationSuggestion}
            savedClassificationProposal={savedClassificationProposal}
            classificationInputDigest={product.classificationInputDigest}
            assessmentReasonCodes={findings.flatMap(finding =>
              typeof finding.reasonCode === "string" ? [finding.reasonCode] : [],
            ) ?? []}
            assessmentDecision={profileQuery.data.latestAssessment?.decision}
            verificationStatus={profileQuery.data.latestAssessment?.verificationStatus}
            showComplianceLink={false}
          />
        )}
      </VStack>
    </section>
  );
}
