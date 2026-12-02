import { useEffect, useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { toast } from "sonner";
import { ProductComplianceRiskNotice } from "@/components/marketplaceCapture/ProductComplianceRiskNotice";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";

const productCategories = [
  "GENERAL", "FOOD", "COSMETICS", "MEDICAL_DEVICE", "HERBAL", "DRUG",
  "SPECIAL_REGULATED_PRODUCT", "WEAPONS", "TOBACCO", "ANIMALS_AND_CARCASSES",
  "POWDERED_MILK", "JEWELRY_INVESTMENT_METALS", "JEWELRY_RING", "JEWELRY_EARRINGS",
  "JEWELRY_WRIST_BRACELET", "JEWELRY_ANKLET", "JEWELRY_CHARM_PENDANT",
  "SERVICE_UTILITIES", "SERVICE_DONATION", "SERVICE_LOCAL", "SERVICE_INVESTMENT",
] as const;

const evidenceTypes = [
  "PRODUCT_LABEL", "PRODUCT_REGISTRATION", "PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE",
  "DISTRIBUTOR_AUTHORIZATION", "CLAIM_SUBSTANTIATION", "OTHER_OFFICIAL_DOCUMENT",
] as const;

type EvidenceType = (typeof evidenceTypes)[number];

function digestHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function displayCode(value: string | null | undefined): string {
  return (value ?? "UNVERIFIED").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function decisionLabel(value: string, thai: boolean): string {
  const labels: Record<string, [string, string]> = {
    ALLOW: ["Allowed", "อนุญาต"],
    WARN: ["Needs attention", "ควรตรวจสอบ"],
    RESTRICT: ["Restricted", "จำกัดการใช้"],
    LICENSE_REQUIRED: ["License required", "ต้องมีใบอนุญาต"],
    BLOCK: ["Blocked", "ห้ามใช้เชิงพาณิชย์"],
  };
  return labels[value]?.[thai ? 1 : 0] ?? displayCode(value);
}

function scopeLabel(value: unknown, thai: boolean): string {
  const labels: Record<string, [string, string]> = {
    LEGAL: ["Legal requirement", "ข้อกำหนดทางกฎหมาย"],
    PLATFORM: ["Platform requirement", "ข้อกำหนดของแพลตฟอร์ม"],
    INTERNAL_RISK: ["Internal risk policy", "นโยบายความเสี่ยงภายใน"],
  };
  return typeof value === "string" ? labels[value]?.[thai ? 1 : 0] ?? displayCode(value) : (thai ? "ขอบเขตที่ต้องตรวจสอบ" : "Review scope");
}

function reasonLabel(value: unknown, thai: boolean): string {
  const code = typeof value === "string" ? value : "";
  const labels: Record<string, [string, string]> = {
    TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED: ["Product authorization review required", "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์"],
    TH_FDA_FOOD_AUTHORIZATION_REVIEW_REQUIRED: ["Food product authorization review required", "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์อาหาร"],
    TH_FDA_COSMETICS_AUTHORIZATION_REVIEW_REQUIRED: ["Cosmetic product authorization review required", "ต้องตรวจสอบการอนุญาตผลิตภัณฑ์เครื่องสำอาง"],
    TH_FDA_MEDICAL_DEVICE_AUTHORIZATION_REVIEW_REQUIRED: ["Medical device authorization review required", "ต้องตรวจสอบการอนุญาตเครื่องมือแพทย์"],
    TH_FDA_DRUG_AUTHORIZATION_REVIEW_REQUIRED: ["Drug authorization review required", "ต้องตรวจสอบการอนุญาตยา"],
    TH_FDA_SPECIAL_REGULATED_PRODUCT_REVIEW_REQUIRED: ["Regulated product review required", "ต้องตรวจสอบผลิตภัณฑ์ควบคุม"],
    SHOPEE_AFFILIATE_PROHIBITED_PRODUCT: ["This product category is not allowed for Shopee affiliate promotion", "หมวดหมู่สินค้านี้ไม่อนุญาตให้โปรโมตผ่าน Shopee Affiliate"],
    SHOPEE_POLICY_REVIEW_REQUIRED: ["Shopee policy coverage requires review", "ต้องตรวจสอบข้อกำหนดของ Shopee เพิ่มเติม"],
    TIKTOK_SHOP_POLICY_REVIEW_REQUIRED: ["TikTok Shop policy coverage requires review", "ต้องตรวจสอบข้อกำหนดของ TikTok Shop เพิ่มเติม"],
    TIKTOK_POLICY_REVIEW_REQUIRED: ["TikTok policy coverage requires review", "ต้องตรวจสอบข้อกำหนดของ TikTok เพิ่มเติม"],
    META_COMMUNITY_POLICY_REVIEW_REQUIRED: ["Meta community policy coverage requires review", "ต้องตรวจสอบข้อกำหนดชุมชนของ Meta เพิ่มเติม"],
    META_BRANDED_CONTENT_POLICY_REVIEW_REQUIRED: ["Meta branded content policy coverage requires review", "ต้องตรวจสอบข้อกำหนดเนื้อหาที่มีแบรนด์ของ Meta เพิ่มเติม"],
    META_AD_POLICY_REVIEW_REQUIRED: ["Meta advertising policy coverage requires review", "ต้องตรวจสอบข้อกำหนดโฆษณาของ Meta เพิ่มเติม"],
    AI_COMMERCIAL_CONTENT_POLICY_REVIEW_REQUIRED: ["AI commercial content policy coverage requires review", "ต้องตรวจสอบข้อกำหนดเนื้อหาเชิงพาณิชย์ที่สร้างด้วย AI เพิ่มเติม"],
  };
  if (labels[code]) return labels[code][thai ? 1 : 0];
  const humanized = code.replace(/^(TH_FDA_[A-Z]+|TH_SPECIAL_REGULATED_PRODUCTS|SHOPEE_AFFILIATE|SHOPEE|TIKTOK_SHOP|TIKTOK|META|AI_COMMERCIAL_CONTENT)_?/, "").replaceAll("_", " ").toLowerCase();
  return humanized ? humanized.replace(/^\w/, (letter) => letter.toUpperCase()) : (thai ? "พบเงื่อนไขที่ต้องตรวจสอบ" : "A policy condition requires review");
}

function actionLabel(value: string, thai: boolean): string {
  const labels: Record<string, [string, string]> = {
    SAFE_REWRITE: ["Use a safe rewrite", "ปรับข้อความให้ปลอดภัย"],
    REMOVE_CLAIM: ["Remove the affected claim", "นำคำกล่าวอ้างที่มีปัญหาออก"],
    REPLACE_PRODUCT: ["Replace the product", "เปลี่ยนสินค้า"],
    REMOVE_COMMERCIAL_TIE_IN: ["Remove the commercial tie-in", "นำการเชื่อมโยงเชิงพาณิชย์ออก"],
    CONTINUE_STORY_GENERATION: ["Continue story generation", "สร้างเรื่องราวต่อได้"],
    SAVE_UNPUBLISHED_DRAFT: ["Save an unpublished draft", "บันทึกเป็นฉบับร่างที่ยังไม่เผยแพร่"],
    LIMITED_REVIEW: ["Use limited review mode", "ใช้โหมดตรวจสอบแบบจำกัด"],
  };
  return labels[value]?.[thai ? 1 : 0] ?? displayCode(value);
}

export default function MarketplaceProductCompliancePage() {
  const [matched, params] = useRoute("/marketplace-capture/products/:productId/compliance");
  const productId = matched ? params.productId : "";
  const { i18n } = useScopedTranslation(["common"]);
  const thai = (i18n.resolvedLanguage || i18n.language || "en").startsWith("th");
  const copy = useMemo(() => thai ? {
    back: "กลับไปยังสินค้า", title: "การจัดประเภทและหลักฐานสินค้า", subtitle: "ระบุหมวดหมู่สินค้าและส่งเอกสารให้ผู้ดูแลตรวจสอบก่อนใช้ในเนื้อหาเชิงพาณิชย์",
    category: "หมวดหมู่สินค้า", chooseCategory: "เลือกหมวดหมู่", brand: "แบรนด์", sku: "SKU", model: "รุ่น",
    intendedUse: "วัตถุประสงค์การใช้", registrationNumber: "เลขทะเบียน/เลขอนุญาต", save: "บันทึกข้อมูลสินค้า",
    evidence: "เพิ่มหลักฐาน", evidenceType: "ประเภทเอกสาร", file: "ไฟล์หลักฐาน", fileHint: "PDF, JPG หรือ PNG ไม่เกิน 15 MB",
    jurisdiction: "เขตอำนาจ", platform: "แพลตฟอร์ม", mediaType: "ประเภทสื่อโฆษณา", licensee: "ผู้รับใบอนุญาต",
    validFrom: "วันที่เริ่มใช้", validUntil: "วันหมดอายุ", upload: "ส่งหลักฐาน", recheck: "ตรวจตามนโยบายอีกครั้ง",
    currentStatus: "สถานะปัจจุบัน", authorization: "การอนุญาตสินค้า", adLicense: "ใบอนุญาตโฆษณา",
    assessment: "ผลตรวจล่าสุด", noAssessment: "ยังไม่มีผลตรวจ", noEvidence: "ยังไม่มีหลักฐาน", pending: "รอผู้ดูแลตรวจสอบ",
    saved: "บันทึกแล้ว", uploadDone: "ส่งหลักฐานแล้ว", checked: "ตรวจนโยบายแล้ว", failed: "ดำเนินการไม่สำเร็จ",
    unavailable: "ยังเชื่อมต่อบริการตรวจนโยบายไม่ได้ ข้อมูลที่บันทึกไว้ยังคงอยู่ ลองใหม่ภายหลัง",
    loading: "กำลังโหลดข้อมูลสินค้า...", notFound: "ไม่พบสินค้าหรือคุณไม่มีสิทธิ์เข้าถึง", profileUnavailable: "โหลดสถานะการตรวจสอบไม่ได้ ข้อมูลที่บันทึกไว้ยังคงอยู่ ลองอีกครั้งได้",
    retry: "ลองอีกครั้ง", commercialHold: "ยังไม่อนุญาตให้เผยแพร่เชิงพาณิชย์", commercialClear: "ผ่านการตรวจสินค้าสำหรับการใช้เชิงพาณิชย์แล้ว แต่ต้องตรวจเนื้อหาและแพลตฟอร์มอีกครั้งก่อนเผยแพร่",
    commercialUnchecked: "ยังไม่มีผลตรวจสินค้า การเผยแพร่เชิงพาณิชย์ยังไม่ผ่านการตรวจสอบ", decision: "ผลการตรวจ", scopes: "ขอบเขตและเหตุผล", policies: "เวอร์ชันนโยบาย", source: "เปิดแหล่งนโยบายทางการ", actions: "ทางเลือกที่ผลตรวจอนุญาต",
    legal: "ข้อกำหนดทางกฎหมาย", platformRequirement: "ข้อกำหนดของแพลตฟอร์ม", internalRisk: "นโยบายความเสี่ยงภายใน",
    productIntakePassed: "ผลตรวจสินค้าเบื้องต้นผ่าน แต่ยังไม่อนุญาตเผยแพร่ ต้องตรวจเนื้อหาและแพลตฟอร์มก่อนเผยแพร่",
    replaceProduct: "เลือกสินค้าอื่นแทน",
  } : {
    back: "Back to product", title: "Product classification and evidence", subtitle: "Classify the product and submit supporting documents for review before using it in commercial content.",
    category: "Product category", chooseCategory: "Choose a category", brand: "Brand", sku: "SKU", model: "Model",
    intendedUse: "Intended use", registrationNumber: "Registration or authorization number", save: "Save product details",
    evidence: "Add evidence", evidenceType: "Evidence type", file: "Evidence file", fileHint: "PDF, JPG, or PNG up to 15 MB",
    jurisdiction: "Jurisdiction", platform: "Platform", mediaType: "Advertising media type", licensee: "Licensee",
    validFrom: "Valid from", validUntil: "Valid until", upload: "Submit evidence", recheck: "Recheck policies",
    currentStatus: "Current status", authorization: "Product authorization", adLicense: "Advertising license",
    assessment: "Latest assessment", noAssessment: "No assessment yet", noEvidence: "No evidence yet", pending: "Pending administrator review",
    saved: "Saved", uploadDone: "Evidence submitted", checked: "Policy check completed", failed: "Action failed",
    unavailable: "The policy service is unavailable. Saved product details and evidence remain available; retry later.",
    loading: "Loading product details...", notFound: "Product not found or access denied", profileUnavailable: "Could not load compliance status. Your saved product details and evidence remain available. Try again.",
    retry: "Retry", commercialHold: "Commercial publishing is not cleared", commercialClear: "This product check passed for commercial use. Recheck the content and platform before publishing.",
    commercialUnchecked: "No product assessment is available. Commercial publishing has not been cleared.", decision: "Assessment", scopes: "Scope and reason", policies: "Policy versions", source: "Open official policy source", actions: "Recovery actions allowed by this assessment",
    legal: "Legal requirement", platformRequirement: "Platform requirement", internalRisk: "Internal risk policy",
    productIntakePassed: "Product intake check passed. Commercial publishing is not cleared until the final content and platform checks pass.",
    replaceProduct: "Choose a replacement product",
  }, [thai]);

  const profileQuery = trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
    { productId },
    { enabled: Boolean(productId), retry: false },
  );
  const utils = trpc.useUtils();
  const [categoryId, setCategoryId] = useState("");
  const [brand, setBrand] = useState("");
  const [sku, setSku] = useState("");
  const [model, setModel] = useState("");
  const [intendedUse, setIntendedUse] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [evidenceType, setEvidenceType] = useState<EvidenceType>("PRODUCT_LABEL");
  const [file, setFile] = useState<File | null>(null);
  const [jurisdiction, setJurisdiction] = useState("TH");
  const [platform, setPlatform] = useState("");
  const [mediaType, setMediaType] = useState("");
  const [licenseeRef, setLicenseeRef] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");

  const saveMutation = trpc.marketplaceCapture.saveProductComplianceClassification.useMutation({
    onSuccess: async () => {
      toast.success(copy.saved);
      await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
    onError: () => toast.error(copy.failed),
  });
  const uploadMutation = trpc.marketplaceCapture.createProductComplianceEvidenceUpload.useMutation();
  const addEvidenceMutation = trpc.marketplaceCapture.addProductComplianceEvidence.useMutation({
    onSuccess: async () => {
      toast.success(copy.uploadDone);
      setFile(null);
      await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
    onError: () => toast.error(copy.failed),
  });
  const recheckMutation = trpc.marketplaceCapture.recheckProductCompliance.useMutation({
    onSuccess: async () => {
      toast.success(copy.checked);
      await utils.marketplaceCapture.getProductComplianceProfile.invalidate({ productId });
    },
    onError: (error) => toast.error(error.message.includes("ยังตรวจสอบ") ? copy.unavailable : copy.failed),
  });

  const profile = profileQuery.data?.profile;
  const product = profileQuery.data?.product;
  const evidence = profileQuery.data?.evidence ?? [];
  const assessment = profileQuery.data?.latestAssessment;

  useEffect(() => {
    if (!profile) return;
    setCategoryId(profile.categoryId ?? "");
    const identity = profile.productIdentity as Record<string, unknown> | null;
    setBrand(typeof identity?.brand === "string" ? identity.brand : "");
    setSku(typeof identity?.sku === "string" ? identity.sku : "");
    setModel(typeof identity?.model === "string" ? identity.model : "");
    setIntendedUse(typeof identity?.intendedUse === "string" ? identity.intendedUse : "");
    setRegistrationNumber(typeof identity?.registrationNumber === "string" ? identity.registrationNumber : "");
  }, [profile]);

  async function submitEvidence() {
    if (!file || !productId) return;
    try {
      const upload = await uploadMutation.mutateAsync({
        productId,
        fileName: file.name,
        contentType: file.type as "application/pdf" | "image/jpeg" | "image/png",
        fileSizeBytes: file.size,
      });
      const putResponse = await fetch(upload.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putResponse.ok) throw new Error("evidence_upload_failed");
      const digest = digestHex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
      await addEvidenceMutation.mutateAsync({
        productId,
        evidenceType,
        storageKey: upload.storageKey,
        digest,
        jurisdiction: jurisdiction.trim() || "TH",
        platform: platform.trim() || null,
        mediaType: mediaType.trim() || null,
        licenseeRef: licenseeRef.trim() || null,
        validFrom: validFrom ? new Date(`${validFrom}T00:00:00.000Z`).toISOString() : null,
        validUntil: validUntil ? new Date(`${validUntil}T23:59:59.999Z`).toISOString() : null,
      });
    } catch (error) {
      toast.error(error instanceof Error && error.message.includes("policy service") ? copy.unavailable : copy.failed);
    }
  }

  if (profileQuery.isLoading) return <VStack as="main" gap={4} padding={4}><Text>{copy.loading}</Text></VStack>;
  if (profileQuery.isError) {
    const errorCode = (profileQuery.error as { data?: { code?: string } } | null)?.data?.code;
    if (errorCode === "NOT_FOUND") return <VStack as="main" gap={4} padding={4}><Text>{copy.notFound}</Text><Link href="/marketplace-capture">{copy.back}</Link></VStack>;
    return <VStack as="main" gap={4} padding={4}><Text role="alert">{copy.profileUnavailable}</Text><HStack gap={2} wrap="wrap"><Button label={copy.retry} variant="primary" onClick={() => void profileQuery.refetch()} /><Link href="/marketplace-capture">{copy.back}</Link></HStack></VStack>;
  }
  if (!product || !profile) return <VStack as="main" gap={4} padding={4}><Text>{copy.notFound}</Text><Link href="/marketplace-capture">{copy.back}</Link></VStack>;

  const productIntakePassed = assessment?.checkpoint === "PRODUCT_INTAKE" &&
    assessment.verificationStatus === "VERIFIED" && ["ALLOW", "WARN"].includes(assessment.decision);
  const commercialAllowed = assessment?.commercialPublishAllowed === true && assessment.decision === "ALLOW" && assessment.verificationStatus === "VERIFIED";
  const assessmentStatus = !assessment
    ? copy.commercialUnchecked
    : assessment.checkpoint === "PRODUCT_INTAKE"
      ? productIntakePassed ? copy.productIntakePassed : copy.commercialHold
      : commercialAllowed ? copy.commercialClear : copy.commercialHold;
  const findings = assessment?.findingsSummary ?? [];
  const allowedActions = assessment?.allowedActions ?? [];
  const policyVersions = assessment?.policyVersions ?? [];

  function scopeHeading(scope: unknown) {
    if (scope === "LEGAL") return copy.legal;
    if (scope === "PLATFORM") return copy.platformRequirement;
    if (scope === "INTERNAL_RISK") return copy.internalRisk;
    return scopeLabel(scope, thai);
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

  return (
    <VStack as="main" gap={4} padding={4}>
      <Link href={`/marketplace-capture/products/${productId}`}>{copy.back}</Link>
      <VStack gap={1}>
        <Heading level={1}>{copy.title}</Heading>
        <Text type="supporting">{product.productName} · {product.sourceMarketplace}</Text>
        <Text type="supporting">{copy.subtitle}</Text>
      </VStack>

      <ProductComplianceRiskNotice
        productId={productId}
        lang={thai ? "th" : "en"}
        productName={product.productName}
        marketplaceCategoryHint={product.marketplaceCategoryHint}
        categoryId={profile.categoryId}
        classificationStatus={profile.classificationStatus}
        productIdentity={profile.productIdentity as Record<string, unknown>}
        classificationSuggestion={profileQuery.data.classificationSuggestion}
        savedClassificationProposal={profileQuery.data.savedClassificationProposal}
        classificationInputDigest={product.classificationInputDigest}
        assessmentReasonCodes={findings.flatMap((finding) =>
          typeof finding.reasonCode === "string" ? [finding.reasonCode] : [],
        )}
        assessmentDecision={assessment?.decision}
        verificationStatus={assessment?.verificationStatus}
        showComplianceLink={false}
      />

      <Card>
        <VStack gap={3}>
          <Heading level={2}>{copy.currentStatus}</Heading>
          <Text role={productIntakePassed || commercialAllowed ? "status" : "alert"} weight="semibold">{assessmentStatus}</Text>
          <HStack gap={2} wrap="wrap">
            <Badge label={`${copy.category}: ${displayCode(profile.classificationStatus)}`} variant={profile.classificationStatus === "VERIFIED" ? "success" : "warning"} />
            <Badge label={`${copy.authorization}: ${displayCode(profile.productAuthorizationStatus)}`} variant={profile.productAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
            <Badge label={`${copy.adLicense}: ${displayCode(profile.advertisingAuthorizationStatus)}`} variant={profile.advertisingAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
          </HStack>
          <HStack gap={2} wrap="wrap">
            <Button label={copy.recheck} variant="primary" isLoading={recheckMutation.isPending} onClick={() => recheckMutation.mutate({ productId })} />
            {assessment ? <Text type="supporting">{copy.assessment}: {decisionLabel(assessment.decision, thai)} · {displayCode(assessment.verificationStatus)} · {assessment.createdAt ? new Date(assessment.createdAt).toLocaleString(thai ? "th-TH" : "en-US") : ""}</Text> : <Text type="supporting">{copy.noAssessment}</Text>}
          </HStack>
          {findings.length > 0 ? <VStack gap={2}>
            <Heading level={3}>{copy.scopes}</Heading>
            {findings.map((finding, index) => (
              <VStack key={`${index}`} gap={1}>
                <Text weight="semibold">{scopeHeading(finding.scope)} · {decisionLabel(String(finding.decision ?? assessment?.decision ?? "WARN"), thai)}</Text>
                <Text>{reasonLabel(finding.reasonCode, thai)}</Text>
                {typeof finding.affectedScope === "string" ? <Text type="supporting">{thai ? "ขอบเขตผลกระทบ" : "Affected scope"}: {displayCode(finding.affectedScope)}</Text> : null}
                {safeSourceUrl(finding.sourceUrl) ? <a href={safeSourceUrl(finding.sourceUrl) ?? undefined} target="_blank" rel="noreferrer">{copy.source}</a> : null}
              </VStack>
            ))}
          </VStack> : null}
          {policyVersions.length > 0 ? <VStack gap={1}><Heading level={3}>{copy.policies}</Heading>{policyVersions.map((item, index) => <Text key={`${item.packId}:${item.version}:${index}`}>{item.packId} · {item.version}</Text>)}</VStack> : null}
          {allowedActions.length > 0 ? <VStack gap={1}>
            <Heading level={3}>{copy.actions}</Heading>
            {allowedActions.map((action) => <HStack key={action} gap={2} wrap="wrap" align="center">
              <Badge label={actionLabel(action, thai)} variant="info" />
              {action === "REPLACE_PRODUCT" ? <Link href="/marketplace-capture">{copy.replaceProduct}</Link> : null}
            </HStack>)}
          </VStack> : null}
        </VStack>
      </Card>

      <Card>
        <VStack gap={3}>
          <Heading level={2}>{copy.category}</Heading>
          <Text type="supporting">{thai ? "การบันทึกนี้เป็นข้อมูลเสนอจัดประเภท ผู้ดูแลต้องตรวจหลักฐานก่อนยืนยัน" : "Your category is a proposal; an administrator must review evidence before verification."}</Text>
          <Selector
            label={copy.category}
            placeholder={copy.chooseCategory}
            value={categoryId}
            options={productCategories.map((value) => ({ value, label: value.replaceAll("_", " ") }))}
            onChange={(value) => setCategoryId(value ?? "")}
          />
          <TextInput label={copy.brand} value={brand} onChange={setBrand} />
          <TextInput label={copy.sku} value={sku} onChange={setSku} />
          <TextInput label={copy.model} value={model} onChange={setModel} />
          <TextArea label={copy.intendedUse} value={intendedUse} onChange={setIntendedUse} rows={3} maxLength={1000} />
          <TextInput label={copy.registrationNumber} value={registrationNumber} onChange={setRegistrationNumber} />
          <Button
            label={copy.save}
            variant="secondary"
            isLoading={saveMutation.isPending}
            onClick={() => saveMutation.mutate({
              productId,
              categoryId: categoryId || null,
              productIdentity: { brand, sku, model, intendedUse, registrationNumber },
            })}
          />
        </VStack>
      </Card>

      <Card>
        <VStack gap={3}>
          <Heading level={2}>{copy.evidence}</Heading>
          <Selector
            label={copy.evidenceType}
            value={evidenceType}
            options={evidenceTypes.map((value) => ({ value, label: value.replaceAll("_", " ") }))}
            onChange={(value) => setEvidenceType((value ?? "PRODUCT_LABEL") as EvidenceType)}
          />
          <FileInput label={copy.file} description={copy.fileHint} accept="application/pdf,image/jpeg,image/png" maxSize={15 * 1024 * 1024} value={file} onChange={(value) => setFile(value instanceof File ? value : null)} mode="dropzone" />
          <HStack gap={2} wrap="wrap">
            <TextInput label={copy.jurisdiction} value={jurisdiction} onChange={setJurisdiction} />
            <TextInput label={copy.platform} value={platform} onChange={setPlatform} />
            <TextInput label={copy.mediaType} value={mediaType} onChange={setMediaType} />
            <TextInput label={copy.licensee} value={licenseeRef} onChange={setLicenseeRef} />
            <TextInput label={copy.validFrom} value={validFrom} onChange={setValidFrom} placeholder="YYYY-MM-DD" />
            <TextInput label={copy.validUntil} value={validUntil} onChange={setValidUntil} placeholder="YYYY-MM-DD" />
          </HStack>
          <Button label={copy.upload} variant="primary" isDisabled={!file} isLoading={uploadMutation.isPending || addEvidenceMutation.isPending} onClick={() => void submitEvidence()} />
          <Heading level={3}>{copy.evidence}</Heading>
          {evidence.length === 0 ? <Text type="supporting">{copy.noEvidence}</Text> : evidence.map((item) => (
            <HStack key={item.id} gap={3} wrap="wrap" align="center">
                <HStack gap={2} wrap="wrap">
                  <Text weight="semibold">{item.evidenceType.replaceAll("_", " ")}</Text>
                  <Badge label={displayCode(item.verificationStatus)} variant={item.verificationStatus === "VERIFIED" ? "success" : "warning"} />
                </HStack>
                <Text type="supporting">{item.jurisdiction}{item.platform ? ` · ${item.platform}` : ""}{item.validUntil ? ` · ${thai ? "หมดอายุ" : "Expires"} ${new Date(item.validUntil).toLocaleDateString()}` : ""}</Text>
                {item.verificationStatus !== "VERIFIED" ? <Text type="supporting">{copy.pending}</Text> : null}
            </HStack>
          ))}
        </VStack>
      </Card>
    </VStack>
  );
}
