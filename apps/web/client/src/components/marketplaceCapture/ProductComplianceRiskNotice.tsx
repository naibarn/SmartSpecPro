import { useEffect, useRef } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Link } from "wouter";
import type { MarketplaceProductClassificationSuggestion } from "@shared/marketplaceProductClassification";
import { inferMarketplaceProductRisk } from "@shared/marketplaceProductRiskSignals";
import { trpc } from "@/lib/trpc";

type ProductComplianceRiskNoticeProps = {
  productId?: string | null;
  lang: "th" | "en";
  productName?: string | null;
  marketplaceCategoryHint?: string | null;
  categoryId?: string | null;
  classificationStatus?: string | null;
  productIdentity?: Record<string, unknown> | null;
  classificationSuggestion?: MarketplaceProductClassificationSuggestion | null;
  savedClassificationProposal?: {
    categoryId: string;
    inputDigest: string;
    suggestion: MarketplaceProductClassificationSuggestion;
    savedAt: string;
  } | null;
  classificationInputDigest?: string | null;
  assessmentReasonCodes?: readonly string[];
  assessmentDecision?: string | null;
  verificationStatus?: string | null;
  showComplianceLink?: boolean;
  compactSavedClassification?: boolean;
};

const CATEGORY_LABELS: Record<string, [string, string]> = {
  SUPPLEMENT_HEALTH: ["อาหารเสริมหรือผลิตภัณฑ์สุขภาพ", "supplements or health products"],
  FOOD: ["อาหารหรือเครื่องดื่ม", "food or beverages"],
  HERBAL: ["ผลิตภัณฑ์สมุนไพร", "herbal products"],
  COSMETICS: ["เครื่องสำอาง", "cosmetics"],
  MEDICAL_DEVICE: ["เครื่องมือแพทย์", "medical devices"],
  DRUG: ["ยา", "drugs or medicines"],
  SPECIAL_REGULATED_PRODUCT: ["ผลิตภัณฑ์ควบคุมพิเศษ", "specially regulated products"],
  WEAPONS: ["อาวุธหรือสินค้าที่เกี่ยวข้อง", "weapons or related products"],
  TOBACCO: ["ยาสูบหรือบุหรี่ไฟฟ้า", "tobacco or vaping products"],
  ALCOHOL: ["เครื่องดื่มแอลกอฮอล์", "alcoholic beverages"],
};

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
  ANIMAL_OR_CARCASS: ["ผลิตภัณฑ์จากสัตว์หรือซากสัตว์", "animal product or carcass"],
  POWDERED_MILK: ["นมผง", "powdered milk"],
  JEWELRY_INVESTMENT_METAL: ["โลหะมีค่าเพื่อการลงทุน", "investment precious metal"],
  JEWELRY: ["เครื่องประดับ", "jewelry"],
  SERVICE_UTILITY: ["บริการสาธารณูปโภค", "utility service"],
  SERVICE_DONATION: ["บริการรับบริจาค", "donation service"],
  SERVICE_LOCAL: ["บริการในพื้นที่", "local service"],
  SERVICE_INVESTMENT: ["บริการด้านการลงทุน", "investment service"],
  UNCERTAIN: ["ยังระบุไม่ได้", "uncertain product group"],
};

const CATEGORY_RISK_MAP: Record<string, string> = {
  FOOD: "FOOD",
  COSMETICS: "COSMETICS",
  MEDICAL_DEVICE: "MEDICAL_DEVICE",
  HERBAL: "HERBAL",
  DRUG: "DRUG",
  SPECIAL_REGULATED_PRODUCT: "SPECIAL_REGULATED_PRODUCT",
  WEAPONS: "WEAPONS",
  TOBACCO: "TOBACCO",
};

function riskCategoryForSuggestion(suggestion: MarketplaceProductClassificationSuggestion): string | null {
  const specificKind: Record<string, string> = {
    FOOD_SUPPLEMENT: "SUPPLEMENT_HEALTH",
    GENERAL_FOOD: "FOOD",
    COSMETIC: "COSMETICS",
    MEDICAL_DEVICE: "MEDICAL_DEVICE",
    HERBAL_PRODUCT: "HERBAL",
    DRUG: "DRUG",
    SPECIAL_REGULATED: "SPECIAL_REGULATED_PRODUCT",
    WEAPON: "WEAPONS",
    TOBACCO: "TOBACCO",
    ALCOHOL: "ALCOHOL",
  };
  return specificKind[suggestion.productKind] ?? CATEGORY_RISK_MAP[suggestion.categoryId] ?? null;
}

export function ProductComplianceRiskNotice({
  productId,
  lang,
  productName,
  categoryId,
  classificationStatus,
  productIdentity,
  classificationSuggestion,
  savedClassificationProposal,
  classificationInputDigest,
  assessmentReasonCodes,
  assessmentDecision,
  verificationStatus,
  showComplianceLink = true,
  compactSavedClassification = false,
}: ProductComplianceRiskNoticeProps) {
  const thai = lang === "th";
  const risk = inferMarketplaceProductRisk({
    productName,
    categoryId,
    classificationStatus,
    assessmentReasonCodes,
  });
  const intakePassed = assessmentDecision === "ALLOW" && verificationStatus === "VERIFIED";
  const matchedBy = risk.status === "POTENTIAL_RISK"
    ? ({
        POLICY_ASSESSMENT: thai ? "ผลประเมินนโยบาย" : "a policy assessment",
        COMPLIANCE_CATEGORY: thai ? "หมวดที่บันทึกไว้" : "the saved category",
        MARKETPLACE_CATEGORY: thai ? "หมวด Marketplace" : "the Marketplace category",
      } as const)[risk.matchedBy]
    : null;

  const copy = risk.status === "POTENTIAL_RISK"
    ? {
        status: "warning" as const,
        title: thai
          ? `สัญญาณที่ควรตรวจสอบ: ${CATEGORY_LABELS[risk.category]?.[0] ?? "สินค้ากลุ่มควบคุม"}`
          : `Product group to review: ${CATEGORY_LABELS[risk.category]?.[1] ?? "a controlled product group"}`,
        description: thai
          ? `พบสัญญาณจาก${matchedBy} ระบบยังต้องตรวจหมวดสินค้า ข้อกล่าวอ้าง และข้อกำหนดที่เกี่ยวข้อง ข้อเสนอนี้ไม่ตัดสินว่าต้องมีหรือไม่ต้องมีใบอนุญาตโฆษณา และไม่ใช่การยืนยันสิทธิ์เผยแพร่${intakePassed ? " ผลตรวจสินค้าขั้นต้นผ่าน แต่บท สื่อ และแพลตฟอร์มยังต้องตรวจต่อก่อนเผยแพร่" : ""}`
          : `A signal was found in ${matchedBy}. Applicable checks still depend on the product group and claims. This hint does not decide whether an advertising license is required and is not publishing clearance.${intakePassed ? " Product intake passed, but the script, media, and platform still need review before publishing." : ""}`,
        continuation: thai
          ? "สร้างเรื่องต่อหรือบันทึกเป็นฉบับร่างได้ แต่ต้องผ่านข้อกำหนดที่เกี่ยวข้องก่อนเผยแพร่เชิงพาณิชย์"
          : "You can continue story creation or save an unpublished draft. Applicable checks must pass before commercial publishing.",
      }
    : risk.status === "UNCLASSIFIED"
      ? {
          status: "warning" as const,
          title: thai ? "ยังไม่ได้จัดประเภทสินค้า" : "Product category has not been classified yet",
          description: thai
            ? "ระบบจะใช้ Skill วิเคราะห์ภาพสินค้า ชื่อ และรายละเอียดประกอบกัน เพื่อแนะนำกลุ่มความเสี่ยงก่อนเริ่มงาน คำเดี่ยวอย่างชื่อส่วนผสมจะไม่ใช้ตัดสินประเภทสินค้า"
            : "Use the product classification skill to analyze the product image, name, and description together before generation. A single ingredient word will not decide the product group.",
          continuation: thai
            ? "ข้อเสนอจาก AI เป็นเพียงจุดเริ่มตรวจสอบ ไม่ใช่ผลยืนยันหมวดหรือใบอนุญาต"
            : "The AI result is a review starting point, not a verified category or license check.",
        }
      : {
          status: "info" as const,
          title: thai ? "ยังไม่พบสัญญาณเสี่ยงจากข้อมูลที่ตรวจแล้ว" : "No risk signal found in the checked product data",
          description: thai
            ? "ผลนี้ไม่ใช่การยืนยันความปลอดภัยหรือใบอนุญาต ระบบยังตรวจบท สื่อ และข้อกำหนดแพลตฟอร์มก่อนเผยแพร่"
            : "This is not safety or license clearance. The script, media, and platform requirements are still checked before publishing.",
          continuation: thai
            ? "หากรายละเอียดหรือภาพสินค้าเปลี่ยน ให้ตรวจประเภทใหม่ก่อนผูกสินค้าเพื่อโฆษณา"
            : "If the product image or details change, recheck the category before using it in an ad tie-in.",
        };

  const utils = trpc.useUtils();
  const suggestMutation = trpc.marketplaceCapture.suggestProductClassification.useMutation({
    onSuccess: async () => {
      if (productId) await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
  });
  const saveMutation = trpc.marketplaceCapture.saveProductComplianceClassification.useMutation({
    onSuccess: async () => {
      if (productId) await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
  });
  const suggestedByCurrentInput = suggestMutation.data?.inputDigest === classificationInputDigest;
  const savedProposalMatchesCurrentInput = Boolean(
    savedClassificationProposal &&
    classificationInputDigest &&
    savedClassificationProposal.inputDigest === classificationInputDigest &&
    savedClassificationProposal.categoryId === categoryId &&
    savedClassificationProposal.suggestion.categoryId === savedClassificationProposal.categoryId &&
    classificationStatus !== "VERIFIED",
  );
  const suggestion = classificationStatus === "VERIFIED"
    ? null
    : (savedProposalMatchesCurrentInput ? savedClassificationProposal?.suggestion : null) ??
      classificationSuggestion ?? (suggestedByCurrentInput ? suggestMutation.data?.suggestion : null) ?? null;
  const compactSaved = Boolean(compactSavedClassification && savedProposalMatchesCurrentInput && suggestion);
  const canSuggest = Boolean(productId) && classificationStatus !== "VERIFIED";
  const scanKey = productId
    ? `${productId}:${classificationInputDigest ?? productName ?? "unknown-product-version"}`
    : null;
  const attemptedScanKey = useRef<string | null>(null);
  const runSuggestion = suggestMutation.mutate;
  const suggestionPending = suggestMutation.isPending;
  const suggestionFailed = suggestMutation.isError;

  useEffect(() => {
    if (!canSuggest || !productId || !scanKey || suggestion || suggestionPending || suggestionFailed || attemptedScanKey.current === scanKey) {
      return;
    }
    attemptedScanKey.current = scanKey;
    runSuggestion({ productId });
  }, [canSuggest, productId, scanKey, suggestion, suggestionPending, suggestionFailed, runSuggestion]);
  const categoryLabel = suggestion
    ? PRODUCT_KIND_LABELS[suggestion.productKind]?.[thai ? 0 : 1] ?? suggestion.productKind
    : null;
  const confidenceLabel = suggestion
    ? ({
        high: thai ? "ความมั่นใจสูง" : "high confidence",
        medium: thai ? "ความมั่นใจปานกลาง" : "medium confidence",
        low: thai ? "ความมั่นใจต่ำ" : "low confidence",
      } as const)[suggestion.confidence]
    : null;
  const showSaveSuggestion = Boolean(
    productId && suggestion && suggestion.productKind !== "UNCERTAIN" && !savedProposalMatchesCurrentInput,
  );
  const suggestionRiskCategory = suggestion ? riskCategoryForSuggestion(suggestion) : null;
  const classificationConflict = Boolean(
    risk.status === "POTENTIAL_RISK" && suggestionRiskCategory && risk.category !== suggestionRiskCategory &&
      !(risk.category === "FOOD" && suggestion?.categoryId === "FOOD"),
  );
  const displayTitle = compactSaved && suggestion
    ? thai
      ? `หมวด: ${categoryLabel} (${suggestion.categoryId})`
      : `Category: ${categoryLabel} (${suggestion.categoryId})`
    : suggestion
    ? suggestion.productKind === "UNCERTAIN"
      ? thai ? "AI ยังระบุหมวดสินค้าไม่ได้ · ต้องตรวจสอบก่อนเริ่ม" : "AI could not identify the product group · review before generation"
      : thai
        ? `AI แนะนำหมวด ${categoryLabel} · โปรดตรวจสอบก่อนใช้เชิงพาณิชย์`
        : `AI suggests ${categoryLabel} · review before commercial use`
    : copy.title;
  const displayDescription = compactSaved
    ? thai
      ? "บันทึกข้อเสนอหมวดหมู่แล้ว · สถานะยังไม่ยืนยัน"
      : "Saved category proposal · not verified"
    : suggestion
    ? thai
      ? "ระบบวิเคราะห์ภาพ ชื่อ และรายละเอียดสินค้าแล้ว กรุณาตรวจหลักฐานสินค้าก่อนใช้ข้อเสนอนี้"
      : "The system analyzed the product image, name, and description. Review the product evidence before using this category suggestion."
    : copy.description;

  return (
    <Banner status={copy.status} title={displayTitle} description={displayDescription} collapsible={false}>
      <VStack gap={2}>
        <Text type="supporting">{copy.continuation}</Text>
        {suggestion && risk.status === "POTENTIAL_RISK" && !classificationConflict ? (
          <Text type="supporting">{copy.description}</Text>
        ) : null}
        {classificationConflict ? (
          <Text role="alert" weight="semibold">
            {thai
              ? `ผลตรวจเดิมมีสัญญาณกลุ่ม ${CATEGORY_LABELS[risk.category]?.[0] ?? risk.category} แต่ Skill แนะนำ ${categoryLabel} กรุณาตรวจภาพและข้อมูลสินค้าด้วยตนเอง สัญญาณเดิมยังไม่ถูกล้าง และข้อเสนอนี้ไม่ใช่ผลยืนยันทางกฎหมาย`
              : `The existing check has a ${CATEGORY_LABELS[risk.category]?.[1] ?? risk.category} signal, while the skill suggests ${categoryLabel}. Review the product image and details manually. The existing signal remains, and this suggestion is not legal confirmation.`}
          </Text>
        ) : null}
        {suggestion && compactSaved ? (
          <VStack gap={1}>
            <Text weight="semibold">
              {thai ? "ยังไม่ยืนยัน: " : "Not verified: "}
              {suggestion.uncertainties.length > 0
                ? suggestion.uncertainties.join(" · ")
                : thai
                  ? "ไม่มีข้อมูลยืนยันการอนุญาตหรือการรับรองผลิตภัณฑ์จากรายละเอียดที่ให้มา"
                  : "No product authorization or certification details were provided."}
            </Text>
            <Text type="supporting">
              {thai
                ? "ข้อเสนอนี้ไม่ตรวจทะเบียน อย. ใบอนุญาต หรือสิทธิ์ของแพลตฟอร์ม และไม่เปลี่ยนสถานะเป็นยืนยันแล้ว"
                : "This AI suggestion did not check FDA registration, licenses, or platform eligibility and does not mark the category as verified."}
            </Text>
          </VStack>
        ) : suggestion ? (
          <VStack gap={1}>
            <Text weight="semibold">
              {thai ? "AI แนะนำหมวด:" : "AI suggestion:"} {categoryLabel} ({suggestion.categoryId}) · {confidenceLabel}
            </Text>
            <Text>{suggestion.summary}</Text>
            <VStack as="ul" gap={0.5}>
              {suggestion.evidence.map((item, index) => (
                <VStack as="li" key={`${index}:${item}`}>
                  <Text type="supporting">{item}</Text>
                </VStack>
              ))}
            </VStack>
            {suggestion.uncertainties.length > 0 ? (
              <Text type="supporting">
                {thai ? "ยังไม่ยืนยัน: " : "Not verified: "}{suggestion.uncertainties.join(" · ")}
              </Text>
            ) : null}
            <Text type="supporting">
              {thai
                ? "ข้อเสนอนี้ไม่ตรวจทะเบียน อย. ใบอนุญาต หรือสิทธิ์ของแพลตฟอร์ม และไม่เปลี่ยนสถานะเป็นยืนยันแล้ว"
                : "This AI suggestion did not check FDA registration, licenses, or platform eligibility and does not mark the category as verified."}
            </Text>
            {showSaveSuggestion ? (
              <Button
                label={thai ? "บันทึกหมวดและผลวิเคราะห์จาก AI" : "Save AI category and analysis"}
                variant="secondary"
                isLoading={saveMutation.isPending}
                onClick={() => saveMutation.mutate({
                  productId: productId!,
                  categoryId: suggestion.categoryId,
                  productIdentity: productIdentity ?? {},
                })}
              />
            ) : null}
          </VStack>
        ) : null}
        {canSuggest && !suggestion ? (
          <VStack gap={0.5}>
            {suggestionPending ? (
              <Text role="status" weight="semibold">
                {thai ? "กำลังให้ Skill ตรวจภาพ ชื่อ และรายละเอียดสินค้า…" : "The product skill is checking the image, name, and description…"}
              </Text>
            ) : (
              <Button
                label={thai ? (suggestionFailed ? "ลองวิเคราะห์หมวดสินค้าด้วย AI อีกครั้ง" : "ให้ AI วิเคราะห์หมวดสินค้าก่อนเริ่ม") : (suggestionFailed ? "Retry AI product category check" : "Analyze product category with AI")}
                variant="secondary"
                onClick={() => {
                  attemptedScanKey.current = scanKey;
                  runSuggestion({ productId: productId! });
                }}
              />
            )}
            <Text type="supporting">
              {thai ? "Skill จะใช้ภาพ ชื่อ และรายละเอียดสินค้า · คิดเครดิตตามการใช้ AI ของ Skill" : "The skill uses the product image, name, and description · AI skill credits apply."}
            </Text>
          </VStack>
        ) : null}
        {suggestionFailed ? (
          <Text role="alert">
            {thai ? "วิเคราะห์หมวดสินค้าไม่สำเร็จ งานเดิมยังอยู่ คุณสร้างฉบับร่างหรือเปิดตรวจหมวดด้วยตนเองได้" : "Product analysis failed. Saved work remains available; you can keep a draft or review the category manually."}
          </Text>
        ) : null}
        {saveMutation.isError ? (
          <Text role="alert">{thai ? "บันทึกข้อเสนอไม่สำเร็จ กรุณาลองอีกครั้ง" : "Could not save the category proposal. Try again."}</Text>
        ) : null}
        {saveMutation.isSuccess ? (
          <Text role="status">{thai ? "บันทึกเป็นหมวดเสนอแล้ว สถานะยังไม่ยืนยัน" : "Category proposal saved and remains unverified."}</Text>
        ) : null}
        {showComplianceLink && productId ? (
          <HStack gap={2} wrap="wrap">
            <Link href={`/marketplace-capture/products/${encodeURIComponent(productId)}/compliance`}>
              {thai ? "ตรวจหมวดหมู่และหลักฐานสินค้า" : "Review product category and evidence"}
            </Link>
          </HStack>
        ) : (
          <Text type="supporting">
            {thai ? "เลือกสินค้า Marketplace ด้านบนเพื่อเชื่อมผลตรวจและเปิดดูหลักฐาน" : "Select a Marketplace product above to link its assessment and review evidence."}
          </Text>
        )}
      </VStack>
    </Banner>
  );
}
