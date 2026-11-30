import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { toast } from "sonner";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";

const productCategories = [
  "GENERAL", "FOOD", "COSMETICS", "MEDICAL_DEVICE", "HERBAL", "DRUG",
  "SPECIAL_REGULATED_PRODUCT", "WEAPONS", "TOBACCO", "ANIMALS_AND_CARCASSES",
  "POWDERED_MILK", "JEWELRY_INVESTMENT_METALS", "JEWELRY_RING", "JEWELRY_EARRINGS",
  "JEWELRY_WRIST_BRACELET", "JEWELRY_ANKLET", "JEWELRY_CHARM_PENDANT",
  "SERVICE_UTILITIES", "SERVICE_DONATION", "SERVICE_LOCAL", "SERVICE_INVESTMENT",
] as const;

function code(value: string | null | undefined) {
  return (value ?? "UNVERIFIED").replaceAll("_", " ");
}

export default function AdminProductComplianceReview() {
  const { i18n } = useScopedTranslation(["common"]);
  const thai = (i18n.resolvedLanguage || i18n.language || "en").startsWith("th");
  const copy = useMemo(() => thai ? {
    title: "ตรวจสอบการปฏิบัติตามข้อกำหนดสินค้า", subtitle: "ตรวจหลักฐานและยืนยันข้อมูลจากเอกสารต้นทาง การยืนยันนี้ไม่เปลี่ยนผลตัดสินนโยบาย",
    queue: "คิวตรวจสอบ", empty: "ไม่มีรายการที่ต้องตรวจ", loading: "กำลังโหลดคิว...", select: "เลือกสินค้า",
    category: "หมวดหมู่ที่ตรวจยืนยัน", reason: "เหตุผลและขอบเขตการตรวจ", reasonHint: "ระบุสิ่งที่ตรวจและแหล่งอ้างอิงจากเอกสารอย่างน้อย 10 ตัวอักษร",
    confirmCategory: "ยืนยันการจัดประเภท", evidence: "หลักฐาน", openEvidence: "เปิดเอกสารชั่วคราว", verifyEvidence: "ยืนยันเอกสาร",
    product: "สินค้า", tenant: "Tenant", classification: "การจัดประเภท", authorization: "การอนุญาตสินค้า", adLicense: "ใบอนุญาตโฆษณา",
    pending: "รอตรวจ", reviewed: "ยืนยันแล้ว", error: "ดำเนินการไม่สำเร็จ", openProduct: "เปิดหน้าสินค้า",
    retry: "ลองอีกครั้ง", queueUnavailable: "โหลดคิวตรวจสอบไม่ได้", detailLoading: "กำลังโหลดข้อมูลและหลักฐาน…", detailUnavailable: "โหลดรายละเอียดสินค้าไม่ได้",
  } : {
    title: "Product compliance review", subtitle: "Review source evidence and verify facts. Verification does not override the policy decision.",
    queue: "Review queue", empty: "No items need review", loading: "Loading queue...", select: "Select a product",
    category: "Verified category", reason: "Review rationale and scope", reasonHint: "Describe what you checked and the document source (at least 10 characters).",
    confirmCategory: "Verify classification", evidence: "Evidence", openEvidence: "Open temporary document link", verifyEvidence: "Verify document",
    product: "Product", tenant: "Tenant", classification: "Classification", authorization: "Product authorization", adLicense: "Advertising license",
    pending: "Needs review", reviewed: "Verified", error: "Action failed", openProduct: "Open product page",
    retry: "Retry", queueUnavailable: "Could not load the review queue", detailLoading: "Loading product and evidence…", detailUnavailable: "Could not load product details",
  }, [thai]);

  const queueQuery = trpc.marketplaceCapture.listProductComplianceReviewQueue.useQuery({ limit: 100 }, { retry: false });
  const [selected, setSelected] = useState<{ tenantId: string; productId: string } | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [reason, setReason] = useState("");
  const detailQuery = trpc.marketplaceCapture.getProductComplianceAdminDetail.useQuery(
    selected ?? { tenantId: "", productId: "" },
    { enabled: Boolean(selected), retry: false },
  );
  const utils = trpc.useUtils();
  const afterReview = async () => {
    await Promise.all([
      utils.marketplaceCapture.listProductComplianceReviewQueue.invalidate(),
      selected ? utils.marketplaceCapture.getProductComplianceAdminDetail.invalidate(selected) : Promise.resolve(),
    ]);
    setReason("");
  };
  const verifyEvidenceMutation = trpc.marketplaceCapture.verifyProductComplianceEvidence.useMutation({
    onSuccess: afterReview,
    onError: () => toast.error(copy.error),
  });
  const verifyClassificationMutation = trpc.marketplaceCapture.verifyProductComplianceClassification.useMutation({
    onSuccess: afterReview,
    onError: () => toast.error(copy.error),
  });
  const evidenceUrlMutation = trpc.marketplaceCapture.getProductComplianceEvidenceReviewUrl.useMutation({
    onError: () => toast.error(copy.error),
  });

  const rows = queueQuery.data ?? [];
  const detail = detailQuery.data;

  async function openEvidence(evidenceId: string) {
    if (!selected) return;
    try {
      const result = await evidenceUrlMutation.mutateAsync({ ...selected, evidenceId });
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch {
      toast.error(copy.error);
    }
  }

  return (
    <VStack as="main" gap={4} padding={4}>
      <Link href="/admin/marketplace-capture">{thai ? "กลับหน้าจัดการ Marketplace Capture" : "Back to Marketplace Capture admin"}</Link>
      <Link href="/admin/compliance-policies">{thai ? "จัดการทะเบียนนโยบาย" : "Manage policy registry"}</Link>
      <VStack gap={1}>
        <Heading level={1}>{copy.title}</Heading>
        <Text type="supporting">{copy.subtitle}</Text>
      </VStack>
      <VStack gap={2}>
        <Heading level={2}>{copy.queue}</Heading>
        {queueQuery.isLoading ? <Text>{copy.loading}</Text> : queueQuery.isError ? <VStack gap={2}>
          <Text role="alert">{copy.queueUnavailable}</Text>
          <Button label={copy.retry} variant="secondary" isLoading={queueQuery.isFetching} onClick={() => void queueQuery.refetch()} />
        </VStack> : rows.length === 0 ? <Text type="supporting">{copy.empty}</Text> : rows.map((row) => {
          const isSelected = selected?.tenantId === row.tenantId && selected.productId === row.productId;
          return (
            <HStack key={`${row.tenantId}:${row.productId}`} gap={3} wrap="wrap" align="center">
              <Button
                label={`${row.productName} · ${row.platform}`}
                variant={isSelected ? "primary" : "secondary"}
                onClick={() => {
                  setSelected({ tenantId: row.tenantId, productId: row.productId });
                  setCategoryId(row.categoryId ?? "");
                  setReason("");
                }}
              />
              <Text type="supporting">{copy.tenant}: {row.tenantId}</Text>
              <Badge label={`${copy.classification}: ${code(row.classificationStatus)}`} variant={row.classificationStatus === "VERIFIED" ? "success" : "warning"} />
            </HStack>
          );
        })}
      </VStack>

      {selected && detailQuery.isLoading ? <Text>{copy.detailLoading}</Text> : null}
      {selected && detailQuery.isError ? <VStack gap={2}>
        <Text role="alert">{copy.detailUnavailable}</Text>
        <Button label={copy.retry} variant="secondary" isLoading={detailQuery.isFetching} onClick={() => void detailQuery.refetch()} />
      </VStack> : null}
      {detail ? (
        <VStack gap={4}>
          <Card>
            <VStack gap={3}>
              <Heading level={2}>{detail.product.productName}</Heading>
              <Text type="supporting">{copy.product}: {detail.product.id} · {copy.tenant}: {selected?.tenantId} · {detail.product.platform}</Text>
              <HStack gap={2} wrap="wrap">
                <Badge label={`${copy.classification}: ${code(detail.profile?.classificationStatus)}`} variant={detail.profile?.classificationStatus === "VERIFIED" ? "success" : "warning"} />
                <Badge label={`${copy.authorization}: ${code(detail.profile?.productAuthorizationStatus)}`} variant={detail.profile?.productAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
                <Badge label={`${copy.adLicense}: ${code(detail.profile?.advertisingAuthorizationStatus)}`} variant={detail.profile?.advertisingAuthorizationStatus === "VERIFIED" ? "success" : "warning"} />
              </HStack>
              <Link href={`/marketplace-capture/products/${detail.product.id}/compliance`}>{copy.openProduct}</Link>
            </VStack>
          </Card>

          <Card>
            <VStack gap={3}>
              <Heading level={2}>{copy.evidence}</Heading>
              {detail.evidence.length === 0 ? <Text type="supporting">{thai ? "ยังไม่มีเอกสาร" : "No evidence uploaded"}</Text> : detail.evidence.map((item) => (
                <HStack key={item.id} gap={2} wrap="wrap" align="center">
                  <Text weight="semibold">{item.evidenceType.replaceAll("_", " ")}</Text>
                  <Badge label={code(item.verificationStatus)} variant={item.verificationStatus === "VERIFIED" ? "success" : "warning"} />
                  <Text type="supporting">SHA-256 {item.digest}</Text>
                  <Button label={copy.openEvidence} variant="secondary" isLoading={evidenceUrlMutation.isPending} onClick={() => void openEvidence(item.id)} />
                  {item.verificationStatus !== "VERIFIED" ? <Button label={copy.verifyEvidence} variant="secondary" isLoading={verifyEvidenceMutation.isPending} isDisabled={reason.trim().length < 10} onClick={() => selected && verifyEvidenceMutation.mutate({ ...selected, evidenceId: item.id, reason })} /> : <Text type="supporting">{copy.reviewed}</Text>}
                </HStack>
              ))}
            </VStack>
          </Card>

          <Card>
            <VStack gap={3}>
              <Heading level={2}>{copy.classification}</Heading>
              <Selector
                label={copy.category}
                placeholder={copy.select}
                value={categoryId}
                options={productCategories.map((value) => ({ value, label: value.replaceAll("_", " ") }))}
                onChange={(value) => setCategoryId(value ?? "")}
              />
              <TextArea label={copy.reason} description={copy.reasonHint} value={reason} onChange={setReason} rows={3} maxLength={1000} />
              <Button
                label={copy.confirmCategory}
                variant="primary"
                isDisabled={!selected || !categoryId || reason.trim().length < 10}
                isLoading={verifyClassificationMutation.isPending}
                onClick={() => selected && verifyClassificationMutation.mutate({ ...selected, categoryId, reason })}
              />
            </VStack>
          </Card>
          {detail.assessments.map((assessment) => (
            <HStack key={assessment.id} gap={2} wrap="wrap" align="center">
              <Text type="supporting">{assessment.createdAt.toLocaleString()}</Text>
              <Badge label={code(assessment.decision)} variant={assessment.decision === "ALLOW" ? "success" : "warning"} />
              <Badge label={code(assessment.verificationStatus)} variant={assessment.verificationStatus === "VERIFIED" ? "success" : "warning"} />
              <Badge label={assessment.commercialPublishAllowed ? (thai ? "เผยแพร่เชิงพาณิชย์ผ่าน" : "Commercial use cleared") : (thai ? "ยังไม่ผ่านการเผยแพร่เชิงพาณิชย์" : "Commercial use not cleared")} variant={assessment.commercialPublishAllowed ? "success" : "warning"} />
            </HStack>
          ))}
        </VStack>
      ) : null}
    </VStack>
  );
}
