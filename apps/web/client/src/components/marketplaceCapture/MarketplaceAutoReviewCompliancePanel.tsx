import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Link } from "wouter";
import { ProductComplianceRiskNotice } from "@/components/marketplaceCapture/ProductComplianceRiskNotice";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";

type ComplianceFinding = {
  reasonCode?: unknown;
  decision?: unknown;
  scope?: unknown;
  affectedScope?: unknown;
  sourceUrl?: unknown;
};

function humanize(value: unknown): string {
  return typeof value === "string"
    ? value.replaceAll("_", " ").toLowerCase().replace(/^\w/, letter => letter.toUpperCase())
    : "Unverified";
}

function decisionText(value: unknown, thai: boolean): string {
  const labels: Record<string, [string, string]> = {
    ALLOW: ["Allowed at product intake", "ผ่านการตรวจสินค้าเบื้องต้น"],
    WARN: ["Needs review", "ต้องตรวจสอบเพิ่มเติม"],
    RESTRICT: ["Commercial use is restricted", "จำกัดการใช้เชิงพาณิชย์"],
    LICENSE_REQUIRED: ["License evidence is required", "ต้องมีหลักฐานใบอนุญาต"],
    BLOCK: ["Commercial promotion is blocked", "ห้ามโปรโมตเชิงพาณิชย์"],
  };
  return typeof value === "string" ? labels[value]?.[thai ? 1 : 0] ?? humanize(value) : thai ? "ยังไม่มีผลตรวจ" : "No assessment yet";
}

function reasonText(value: unknown, thai: boolean): string {
  if (typeof value !== "string") return thai ? "มีเงื่อนไขที่ต้องตรวจสอบ" : "A policy condition needs review";
  const labels: Record<string, [string, string]> = {
    PRODUCT_CLASSIFICATION_REQUIRED: ["Product category needs review", "ต้องตรวจสอบหมวดหมู่สินค้า"],
    TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED: ["Herbal product authorization needs review", "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์สมุนไพร"],
    TH_FDA_FOOD_AUTHORIZATION_REVIEW_REQUIRED: ["Food product authorization needs review", "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์อาหาร"],
    TH_FDA_COSMETICS_AUTHORIZATION_REVIEW_REQUIRED: ["Cosmetic authorization needs review", "ต้องตรวจสอบการอนุญาตเครื่องสำอาง"],
    SHOPEE_AFFILIATE_PROHIBITED_PRODUCT: ["This product category is not allowed for Shopee Affiliate", "หมวดหมู่นี้ไม่อนุญาตให้โปรโมตผ่าน Shopee Affiliate"],
    COMPLIANCE_POLICY_COVERAGE_UNVERIFIED: ["Policy coverage is not verified yet", "ยังตรวจสอบความครอบคลุมของนโยบายไม่ครบ"],
  };
  return labels[value]?.[thai ? 1 : 0] ?? humanize(value);
}

function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function MarketplaceAutoReviewCompliancePanel({ productId }: { productId: string }) {
  const { i18n } = useScopedTranslation(["common"]);
  const thai = (i18n.resolvedLanguage || i18n.language || "en").startsWith("th");
  const copy = thai ? {
    title: "ตรวจข้อกำหนดสินค้าก่อนสร้าง",
    loading: "กำลังโหลดสถานะ compliance ของสินค้า…",
    unavailable: "โหลดสถานะตรวจสอบไม่ได้ งานที่บันทึกไว้ยังอยู่ และยังสร้างฉบับร่างต่อได้",
    retry: "ลองโหลดอีกครั้ง",
    recheck: "ตรวจสินค้าอีกครั้ง",
    review: "จัดการหมวดหมู่และหลักฐาน",
    classification: "หมวดหมู่",
    authorization: "การอนุญาตสินค้า",
    adLicense: "ใบอนุญาตโฆษณา",
    verification: "สถานะหลักฐาน",
    noAssessment: "ยังไม่มีผลตรวจสินค้า",
    categoryUnknown: "ยังไม่ได้จัดประเภท",
    recheckFailed: "ตรวจสินค้าอีกครั้งไม่สำเร็จ งานที่บันทึกไว้ยังอยู่ กรุณาลองใหม่",
    recheckSaved: "บันทึกผลตรวจสินค้าแล้ว",
    finalGate: "การตรวจนี้ครอบคลุมเฉพาะข้อมูลสินค้า การสร้างเรื่องยังทำต่อได้ในฐานะฉบับร่าง แต่ก่อนเผยแพร่ระบบจะตรวจบท สื่อ ใบอนุญาต และแพลตฟอร์มซ้ำ",
    findings: "สิ่งที่ต้องตรวจสอบ",
    policies: "เวอร์ชันนโยบาย",
    source: "เปิดแหล่งนโยบาย",
  } : {
    title: "Product compliance before generation",
    loading: "Loading product compliance…",
    unavailable: "Compliance status could not be loaded. Saved work remains available, and draft generation can continue.",
    retry: "Retry loading",
    recheck: "Recheck product",
    review: "Review category and evidence",
    classification: "Category",
    authorization: "Product authorization",
    adLicense: "Advertising license",
    verification: "Evidence status",
    noAssessment: "No product assessment yet",
    categoryUnknown: "Not classified yet",
    recheckFailed: "Product recheck failed. Saved work remains available; try again.",
    recheckSaved: "Product assessment saved",
    finalGate: "This check covers product intake only. Story generation can continue as a draft; publishing rechecks the script, media, licenses, and platform rules.",
    findings: "Items to review",
    policies: "Policy versions",
    source: "Open policy source",
  };

  const profileQuery = trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
    { productId },
    { enabled: Boolean(productId), retry: false },
  );
  const utils = trpc.useUtils();
  const recheckMutation = trpc.marketplaceCapture.recheckProductCompliance.useMutation({
    onSuccess: async () => {
      await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
  });

  if (profileQuery.isLoading) {
    return <Text role="status">{copy.loading}</Text>;
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <Card>
        <VStack gap={3} padding={3}>
          <Heading level={2}>{copy.title}</Heading>
          <Text role="alert">{copy.unavailable}</Text>
          <Button label={copy.retry} variant="secondary" onClick={() => void profileQuery.refetch()} />
        </VStack>
      </Card>
    );
  }

  const profile = profileQuery.data.profile;
  const assessment = profileQuery.data.latestAssessment;
  const findings = (assessment?.findingsSummary ?? []) as ComplianceFinding[];
  const policyVersions = assessment?.policyVersions ?? [];
  const passedIntake = assessment?.checkpoint === "PRODUCT_INTAKE" &&
    assessment.verificationStatus === "VERIFIED" && ["ALLOW", "WARN"].includes(assessment.decision);
  const assessmentIsUnverified = Boolean(assessment && assessment.verificationStatus !== "VERIFIED");

  return (
    <Card>
      <VStack gap={3} padding={3}>
        <VStack gap={1}>
          <Heading level={2}>{copy.title}</Heading>
          {profileQuery.data.product.productName ? (
            <Text type="supporting">{profileQuery.data.product.productName}</Text>
          ) : null}
          {assessment ? (
            <>
              <Text role={passedIntake ? "status" : "alert"} weight="semibold">
                {assessmentIsUnverified && assessment.decision === "ALLOW"
                  ? thai ? "ผลประเมิน ALLOW ยังไม่ยืนยัน" : "Provisional ALLOW · unverified"
                  : decisionText(assessment.decision, thai)}
              </Text>
              {assessmentIsUnverified ? (
                <Text role="alert" weight="semibold">
                  {humanize(assessment.verificationStatus)} · {thai
                    ? "ผลตรวจยังไม่ใช่การยืนยันสิทธิ์โฆษณา"
                    : "Assessment is not verified advertising clearance"}
                </Text>
              ) : null}
            </>
          ) : <Text role="alert" weight="semibold">{copy.noAssessment}</Text>}
        </VStack>
        <ProductComplianceRiskNotice
          productId={productId}
          lang={thai ? "th" : "en"}
          productName={profileQuery.data.product.productName}
          marketplaceCategoryHint={profileQuery.data.product.marketplaceCategoryHint}
          categoryId={profile.categoryId}
          classificationStatus={profile.classificationStatus}
          productIdentity={profile.productIdentity as Record<string, unknown>}
          classificationSuggestion={profileQuery.data.classificationSuggestion}
          savedClassificationProposal={profileQuery.data.savedClassificationProposal}
          classificationInputDigest={profileQuery.data.product.classificationInputDigest}
          assessmentReasonCodes={findings.flatMap(finding => typeof finding.reasonCode === "string" ? [finding.reasonCode] : [])}
          assessmentDecision={assessment?.decision}
          verificationStatus={assessment?.verificationStatus}
          compactSavedClassification
        />
        <HStack gap={2} wrap="wrap">
          <Badge label={`${copy.classification}: ${profile.categoryId ?? copy.categoryUnknown} · ${humanize(profile.classificationStatus)}`} variant={profile.classificationStatus === "VERIFIED" ? "success" : "warning"} />
          <Badge label={`${copy.authorization}: ${humanize(profile.productAuthorizationStatus)}`} variant={profile.productAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
          <Badge label={`${copy.adLicense}: ${humanize(profile.advertisingAuthorizationStatus)}`} variant={profile.advertisingAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
          {assessment ? <Badge label={`${copy.verification}: ${humanize(assessment.verificationStatus)}`} variant={assessment.verificationStatus === "VERIFIED" ? "success" : "warning"} /> : null}
        </HStack>
        <Text type="supporting">{copy.finalGate}</Text>
        {findings.length > 0 ? (
          <VStack as="ul" gap={1} aria-label={copy.findings}>
            {findings.map((finding, index) => (
              <VStack as="li" key={`${String(finding.reasonCode)}:${index}`} gap={0.5}>
                <Text weight="semibold">{reasonText(finding.reasonCode, thai)}</Text>
                {typeof finding.scope === "string" ? <Text type="supporting">{humanize(finding.scope)} · {humanize(finding.affectedScope)}</Text> : null}
                {safeSourceUrl(finding.sourceUrl) ? <a href={safeSourceUrl(finding.sourceUrl) ?? undefined} target="_blank" rel="noreferrer">{copy.source}</a> : null}
              </VStack>
            ))}
          </VStack>
        ) : null}
        {policyVersions.length > 0 ? (
          <VStack gap={1}>
            <Text weight="semibold">{copy.policies}</Text>
            {policyVersions.map(item => <Text key={`${item.packId}:${item.version}`} type="supporting">{item.packId} · {item.version}</Text>)}
          </VStack>
        ) : null}
        <HStack gap={2} wrap="wrap">
          <Button
            label={copy.recheck}
            variant="secondary"
            isLoading={recheckMutation.isPending}
            onClick={() => recheckMutation.mutate({ productId })}
          />
          <Link href={`/marketplace-capture/products/${encodeURIComponent(productId)}/compliance`}>
            {copy.review}
          </Link>
        </HStack>
        {recheckMutation.isError ? <Text role="alert">{copy.recheckFailed}</Text> : null}
        {recheckMutation.isSuccess ? <Text role="status">{copy.recheckSaved}</Text> : null}
      </VStack>
    </Card>
  );
}
