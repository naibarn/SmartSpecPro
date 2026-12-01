import { Banner } from "@astryxdesign/core/Banner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Link } from "wouter";
import { inferMarketplaceProductRisk } from "@shared/marketplaceProductRiskSignals";

type ProductComplianceRiskNoticeProps = {
  productId?: string | null;
  lang: "th" | "en";
  productName?: string | null;
  marketplaceCategoryHint?: string | null;
  categoryId?: string | null;
  classificationStatus?: string | null;
  assessmentReasonCodes?: readonly string[];
  assessmentDecision?: string | null;
  verificationStatus?: string | null;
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

export function ProductComplianceRiskNotice({
  productId,
  lang,
  productName,
  marketplaceCategoryHint,
  categoryId,
  classificationStatus,
  assessmentReasonCodes,
  assessmentDecision,
  verificationStatus,
}: ProductComplianceRiskNoticeProps) {
  const thai = lang === "th";
  const risk = inferMarketplaceProductRisk({
    productName,
    marketplaceCategoryHint,
    categoryId,
    classificationStatus,
    assessmentReasonCodes,
  });
  const intakePassed = assessmentDecision === "ALLOW" && verificationStatus === "VERIFIED";
  const matchedBy = risk.status === "POTENTIAL_RISK"
    ? ({
        POLICY_ASSESSMENT: thai ? "ผลตรวจนโยบายเดิม" : "an existing policy assessment",
        COMPLIANCE_CATEGORY: thai ? "หมวดหมู่ที่บันทึกไว้" : "the saved compliance category",
        MARKETPLACE_CATEGORY: thai ? "หมวดหมู่จาก Marketplace" : "the Marketplace category",
        PRODUCT_NAME: thai ? "ชื่อสินค้า" : "the product name",
      } as const)[risk.matchedBy]
    : null;

  const copy = risk.status === "POTENTIAL_RISK"
    ? {
        status: "warning" as const,
        title: thai
          ? `สัญญาณความเสี่ยงเบื้องต้น: ${CATEGORY_LABELS[risk.category]?.[0] ?? "สินค้ากลุ่มที่ควรตรวจสอบ"}`
          : `Preliminary risk signal: ${CATEGORY_LABELS[risk.category]?.[1] ?? "a product group that needs review"}`,
        description: thai
          ? `ระบบพบสัญญาณจาก${matchedBy} สินค้ากลุ่มนี้อาจต้องตรวจประเภท สถานะ อย. และใบอนุญาตโฆษณา (ขึ้นกับประเภทสินค้าและข้อกล่าวอ้าง) นี่เป็นเพียงสัญญาณคัดกรอง ไม่ใช่การจัดประเภทตามกฎหมายหรือการยืนยันใบอนุญาต${intakePassed ? " ผลตรวจสินค้าขั้นต้นผ่านแล้ว แต่ยังต้องตรวจบท สื่อ และแพลตฟอร์มก่อนเผยแพร่" : ""}`
          : `A signal was found in ${matchedBy}. This product group may need category, product authorization, and advertising-license review depending on the product type and claims. This is a screening hint, not a legal classification or advertising clearance.${intakePassed ? " Product intake passed, but the script, media, and platform still need review before publishing." : ""}`,
      continuation: thai
        ? "สร้างบทหรือบันทึกเป็นฉบับร่างต่อได้ แต่การเผยแพร่เชิงพาณิชย์ต้องผ่านการตรวจที่เกี่ยวข้องก่อน"
        : "You can continue story creation or save an unpublished draft. Commercial publishing must pass the applicable checks first.",
    }
    : risk.status === "UNCLASSIFIED"
      ? {
          status: "warning" as const,
          title: thai ? "ระบบยังจัดประเภทความเสี่ยงสินค้าไม่ได้" : "Product risk could not be classified",
          description: thai
            ? "ข้อมูลชื่อหรือหมวดสินค้ายังไม่พอให้ประเมินกลุ่มสินค้า การไม่พบสัญญาณไม่แปลว่าสินค้าปลอดข้อกำหนด กรุณาตรวจหมวดหมู่และหลักฐานก่อนใช้ทำเนื้อหาเชิงพาณิชย์"
            : "The available product name and category are not enough to assess the product group. No matching signal does not mean the product is cleared. Review its category and evidence before commercial use.",
          continuation: thai
            ? "สร้างงานต่อเป็นฉบับร่างที่ยังไม่เผยแพร่ได้ การเผยแพร่เชิงพาณิชย์ยังต้องรอผลตรวจ"
            : "You can continue as an unpublished draft. Commercial publishing remains subject to the required review.",
        }
      : {
          status: "info" as const,
          title: thai ? "ยังไม่พบสัญญาณเสี่ยงจากข้อมูลสินค้า" : "No preliminary risk signal found",
          description: thai
            ? "ผลนี้อ้างอิงเฉพาะข้อมูลที่มี ไม่ใช่การยืนยันความปลอดภัยหรือใบอนุญาต ระบบยังตรวจเนื้อหา สื่อ และข้อกำหนดแพลตฟอร์มก่อนเผยแพร่"
            : "This result uses only the available product data. It is not a safety or license clearance; content, media, and platform requirements are still checked before publishing.",
          continuation: thai
            ? "หากข้อมูลสินค้าไม่ครบ ให้ตรวจและบันทึกหมวดหมู่ก่อนผูกสินค้าเพื่อโฆษณา"
            : "If product details are incomplete, review and save its category before using it in an ad tie-in.",
        };

  return (
    <Banner status={copy.status} title={copy.title} description={copy.description} collapsible={false}>
      <VStack gap={1}>
        <Text type="supporting">{copy.continuation}</Text>
        {productId ? (
          <Link href={`/marketplace-capture/products/${encodeURIComponent(productId)}/compliance`}>
            {thai ? "ตรวจหมวดหมู่และหลักฐานสินค้า" : "Review product category and evidence"}
          </Link>
        ) : (
          <Text type="supporting">
            {thai ? "เลือกสินค้า Marketplace ด้านบนเพื่อเชื่อมผลตรวจและเปิดดูหลักฐาน" : "Select a Marketplace product above to link its assessment and review evidence."}
          </Text>
        )}
      </VStack>
    </Banner>
  );
}
