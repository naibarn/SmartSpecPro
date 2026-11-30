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
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { toast } from "sonner";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";

type PolicyRuleDraft = Record<string, unknown>;
const POLICY_SOURCE_REVIEW_INTERVAL_MS = 90 * 24 * 60 * 60 * 1000;

function isPolicySourceReviewDue(item: { status: string; lastVerifiedAt: string | null }): boolean {
  if (item.status !== "ACTIVE") return false;
  const lastVerifiedAt = item.lastVerifiedAt ? Date.parse(item.lastVerifiedAt) : Number.NaN;
  const now = Date.now();
  return !Number.isFinite(lastVerifiedAt) || lastVerifiedAt > now + 5 * 60 * 1000 || now - lastVerifiedAt >= POLICY_SOURCE_REVIEW_INTERVAL_MS;
}

function safeSourceUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export default function AdminCompliancePolicyRegistry() {
  const { i18n } = useScopedTranslation(["common"]);
  const thai = (i18n.resolvedLanguage || i18n.language || "en").startsWith("th");
  const copy = useMemo(() => thai ? {
    title: "ทะเบียนนโยบายกำกับสินค้า", subtitle: "เวอร์ชันนโยบายและหลักฐานแหล่งที่มาเป็นแบบเพิ่มรายการใหม่ การเปิดใช้งานต้องผ่าน regression cases",
    create: "เพิ่ม Policy Candidate", pack: "Pack ID", version: "เวอร์ชัน", scope: "ขอบเขต", jurisdiction: "เขตอำนาจ",
    categories: "หมวดหมู่ที่ใช้", platforms: "แพลตฟอร์มที่ใช้", sourceId: "Source ID", sourceUrl: "Source URL",
    authority: "หน่วยงาน/แพลตฟอร์มเจ้าของนโยบาย", legalReference: "เอกสาร/มาตรากฎหมายอ้างอิง", digest: "SHA-256 ของ snapshot",
    verification: "สถานะทวนสอบ", rules: "Rules JSON", tests: "Regression cases JSON", reason: "เหตุผลการเพิ่มเวอร์ชัน",
    effectiveFrom: "วันที่เริ่มมีผล", effectiveUntil: "วันที่สิ้นสุดผล",
    save: "บันทึก Candidate", refresh: "โหลดทะเบียนใหม่", loading: "กำลังโหลดนโยบาย...", noPolicies: "ไม่พบข้อมูลนโยบาย",
    activate: "เปิดใช้งาน", rollback: "ย้อนกลับ", active: "ใช้งานอยู่", candidate: "Candidate", verified: "ทวนสอบแล้ว",
    unverified: "ยังไม่ทวนสอบ", failed: "ดำเนินการไม่สำเร็จ", created: "บันทึก Candidate แล้ว", activated: "เปิดใช้งานแล้ว",
    rolledBack: "ย้อนเวอร์ชันแล้ว", legal: "กฎหมาย", platform: "แพลตฟอร์ม", risk: "ความเสี่ยงภายใน",
    verifiedWarning: "เลือก VERIFIED ได้เมื่อทบทวน URL ต้นทาง ขอบเขต และ regression cases แล้วเท่านั้น",
    sourceReviewDue: "ควรทบทวนแหล่งข้อมูลแล้ว (รอบภายใน 90 วัน)", sourceLastVerified: "ทวนสอบล่าสุด",
    requiredEvidence: "หลักฐานที่ต้องใช้", exceptions: "ข้อยกเว้น", reasonCode: "รหัสเหตุผล", allowedRecovery: "ทางเลือกที่อนุญาต", openSource: "เปิดแหล่งข้อมูล",
    required: "กรอก Pack ID, version, source URL และ JSON ที่ถูกต้องก่อนบันทึก",
  } : {
    title: "Product compliance policy registry", subtitle: "Policy versions and source evidence are append-only. Activation requires passing regression cases.",
    create: "Add policy candidate", pack: "Pack ID", version: "Version", scope: "Scope", jurisdiction: "Jurisdiction",
    categories: "Applicable categories", platforms: "Applicable platforms", sourceId: "Source ID", sourceUrl: "Source URL",
    authority: "Policy authority", legalReference: "Legal or policy reference", digest: "Snapshot SHA-256",
    verification: "Verification status", rules: "Rules JSON", tests: "Regression cases JSON", reason: "Version review rationale",
    effectiveFrom: "Effective date", effectiveUntil: "End date",
    save: "Save candidate", refresh: "Refresh registry", loading: "Loading policies...", noPolicies: "No policies found",
    activate: "Activate", rollback: "Rollback", active: "Active", candidate: "Candidate", verified: "Verified",
    unverified: "Unverified", failed: "Action failed", created: "Candidate saved", activated: "Policy activated",
    rolledBack: "Policy rolled back", legal: "Legal", platform: "Platform", risk: "Internal risk",
    verifiedWarning: "Mark VERIFIED only after reviewing the source URL, scope, and regression cases.",
    sourceReviewDue: "Source review is due (internal 90-day cadence)", sourceLastVerified: "Last verified",
    requiredEvidence: "Required evidence", exceptions: "Exceptions", reasonCode: "Reason code", allowedRecovery: "Allowed recovery actions", openSource: "Open source",
    required: "Enter a pack ID, version, source URL, and valid JSON before saving.",
  }, [thai]);

  const registry = trpc.marketplaceCapture.listCompliancePolicyAdminRegistry.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const createMutation = trpc.marketplaceCapture.createCompliancePolicyCandidate.useMutation({
    onSuccess: async () => {
      toast.success(copy.created);
      await utils.marketplaceCapture.listCompliancePolicyAdminRegistry.invalidate();
    },
    onError: () => toast.error(copy.failed),
  });
  const activateMutation = trpc.marketplaceCapture.activateCompliancePolicy.useMutation({
    onSuccess: async () => {
      toast.success(copy.activated);
      await utils.marketplaceCapture.listCompliancePolicyAdminRegistry.invalidate();
    },
    onError: (error) => toast.error(error.message.includes("regression") ? error.message : copy.failed),
  });
  const rollbackMutation = trpc.marketplaceCapture.rollbackCompliancePolicy.useMutation({
    onSuccess: async () => {
      toast.success(copy.rolledBack);
      await utils.marketplaceCapture.listCompliancePolicyAdminRegistry.invalidate();
    },
    onError: () => toast.error(copy.failed),
  });

  const [packId, setPackId] = useState("");
  const [version, setVersion] = useState("");
  const [scope, setScope] = useState<"LEGAL" | "PLATFORM" | "INTERNAL_RISK">("LEGAL");
  const [jurisdiction, setJurisdiction] = useState("TH");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [effectiveUntil, setEffectiveUntil] = useState("");
  const [categories, setCategories] = useState("");
  const [platforms, setPlatforms] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [authority, setAuthority] = useState("");
  const [legalReference, setLegalReference] = useState("");
  const [sourceDigest, setSourceDigest] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<"UNVERIFIED" | "VERIFIED">("UNVERIFIED");
  const [rulesJson, setRulesJson] = useState("[]");
  const [regressionCasesJson, setRegressionCasesJson] = useState("[]");
  const [reason, setReason] = useState("");
  const [actionReason, setActionReason] = useState("");

  function parseArray(value: string): unknown[] {
    const result: unknown = JSON.parse(value);
    if (!Array.isArray(result)) throw new Error("expected_array");
    return result;
  }

  function splitList(value: string) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }

  function createCandidate() {
    try {
      const rules = parseArray(rulesJson) as PolicyRuleDraft[];
      const regressionCases = parseArray(regressionCasesJson);
      if (!packId.trim() || !version.trim() || !sourceUrl.trim() || !reason.trim()) throw new Error("missing_fields");
      const now = new Date().toISOString();
      const verified = verificationStatus === "VERIFIED";
      createMutation.mutate({
        source: {
          sourceId: sourceId.trim(),
          sourceUrl: sourceUrl.trim(),
          authority: authority.trim(),
          legalReference: legalReference.trim() || null,
          sourceDigest: sourceDigest.trim() || null,
          jurisdiction: jurisdiction.trim().toUpperCase(),
          fetchedAt: now,
          lastVerifiedAt: verified ? now : null,
          metadata: { verificationMethod: "manual-source-review", reviewNote: reason.trim().slice(0, 500) },
        },
        policy: {
          packId: packId.trim().toUpperCase(),
          version: version.trim(),
          verificationStatus,
          scope,
          jurisdiction: jurisdiction.trim().toUpperCase(),
          applicableCategories: splitList(categories),
          applicablePlatforms: splitList(platforms),
          effectiveFrom: effectiveFrom ? new Date(`${effectiveFrom}T00:00:00.000Z`).toISOString() : null,
          effectiveUntil: effectiveUntil ? new Date(`${effectiveUntil}T23:59:59.999Z`).toISOString() : null,
          lastVerifiedAt: verified ? now : null,
          legalReference: legalReference.trim() || null,
        },
        rules: rules as never,
        regressionCases: regressionCases as never,
        reason: reason.trim(),
      });
    } catch {
      toast.error(copy.required);
    }
  }

  const versions = registry.data?.policyVersions ?? [];
  const rules = registry.data?.policyRules ?? [];

  return (
    <VStack as="main" gap={4} padding={4}>
      <Link href="/admin/product-compliance">{thai ? "กลับหน้าตรวจหลักฐานสินค้า" : "Back to product review"}</Link>
      <VStack gap={1}>
        <Heading level={1}>{copy.title}</Heading>
        <Text type="supporting">{copy.subtitle}</Text>
      </VStack>

      <Card>
        <VStack gap={3}>
          <Heading level={2}>{copy.create}</Heading>
          <Text type="supporting">{copy.verifiedWarning}</Text>
          <HStack gap={2} wrap="wrap">
            <TextInput label={copy.pack} value={packId} onChange={setPackId} />
            <TextInput label={copy.version} value={version} onChange={setVersion} />
            <Selector label={copy.scope} value={scope} options={[
              { value: "LEGAL", label: copy.legal },
              { value: "PLATFORM", label: copy.platform },
              { value: "INTERNAL_RISK", label: copy.risk },
            ]} onChange={(value) => setScope((value ?? "LEGAL") as typeof scope)} />
            <TextInput label={copy.jurisdiction} value={jurisdiction} onChange={setJurisdiction} />
            <TextInput label={copy.categories} value={categories} onChange={setCategories} placeholder="FOOD, COSMETICS" />
            <TextInput label={copy.platforms} value={platforms} onChange={setPlatforms} placeholder="TIKTOK_SHOP, META" />
          </HStack>
          <HStack gap={2} wrap="wrap">
            <TextInput label={copy.sourceId} value={sourceId} onChange={setSourceId} />
            <TextInput label={copy.sourceUrl} value={sourceUrl} onChange={setSourceUrl} type="url" />
            <TextInput label={copy.authority} value={authority} onChange={setAuthority} />
            <TextInput label={copy.legalReference} value={legalReference} onChange={setLegalReference} />
            <TextInput label={copy.digest} value={sourceDigest} onChange={setSourceDigest} />
            <Selector label={copy.verification} value={verificationStatus} options={[
              { value: "UNVERIFIED", label: copy.unverified },
              { value: "VERIFIED", label: copy.verified },
            ]} onChange={(value) => setVerificationStatus((value ?? "UNVERIFIED") as typeof verificationStatus)} />
          </HStack>
          <HStack gap={2} wrap="wrap">
            <TextInput label={copy.effectiveFrom} type="date" value={effectiveFrom} onChange={setEffectiveFrom} />
            <TextInput label={copy.effectiveUntil} type="date" value={effectiveUntil} onChange={setEffectiveUntil} />
          </HStack>
          <TextArea label={copy.rules} value={rulesJson} onChange={setRulesJson} rows={8} maxLength={24000} />
          <TextArea label={copy.tests} value={regressionCasesJson} onChange={setRegressionCasesJson} rows={6} maxLength={24000} />
          <TextArea label={copy.reason} value={reason} onChange={setReason} rows={3} maxLength={1000} />
          <Button label={copy.save} variant="primary" isLoading={createMutation.isPending} onClick={createCandidate} />
        </VStack>
      </Card>

      <VStack gap={2}>
        <HStack gap={3} wrap="wrap" align="center">
          <Heading level={2}>{thai ? "Policy Versions" : "Policy versions"}</Heading>
          <Button label={copy.refresh} variant="secondary" isLoading={registry.isFetching} onClick={() => void registry.refetch()} />
        </HStack>
        {registry.isLoading ? <Text>{copy.loading}</Text> : registry.isError ? <VStack gap={2}>
          <Text role="alert">{thai ? "โหลดทะเบียนนโยบายไม่สำเร็จ" : "Could not load policy registry"}</Text>
          <Button label={copy.refresh} variant="secondary" isLoading={registry.isFetching} onClick={() => void registry.refetch()} />
        </VStack> : versions.length === 0 ? <Text type="supporting">{copy.noPolicies}</Text> : versions.map((item) => {
          const packRules = rules.filter((rule) => rule.packId === item.packId && rule.version === item.version);
          return (
            <VStack key={`${item.packId}:${item.version}`} gap={2}>
              <HStack gap={3} wrap="wrap" align="center">
              <Text weight="semibold">{item.packId} · {item.version}</Text>
              <Badge label={item.status} variant={item.status === "ACTIVE" ? "success" : item.status === "CANDIDATE" ? "warning" : "neutral"} />
              <Badge label={item.verificationStatus} variant={item.verificationStatus === "VERIFIED" ? "info" : "warning"} />
              <Text type="supporting">{item.scope} · {item.jurisdiction} · {packRules.length} rules · {item.regressionCaseCount} tests</Text>
              <Text type="supporting">{copy.sourceLastVerified}: {item.lastVerifiedAt ? new Date(item.lastVerifiedAt).toLocaleString() : "—"}</Text>
              {isPolicySourceReviewDue(item) ? <Badge label={copy.sourceReviewDue} variant="warning" /> : null}
              {item.effectiveFrom ? <Text type="supporting">{copy.effectiveFrom}: {new Date(item.effectiveFrom).toLocaleDateString()}</Text> : null}
              {item.effectiveUntil ? <Text type="supporting">{copy.effectiveUntil}: {new Date(item.effectiveUntil).toLocaleDateString()}</Text> : null}
              {safeSourceUrl(item.sourceUrl) ? <a href={safeSourceUrl(item.sourceUrl) ?? undefined} target="_blank" rel="noreferrer">{copy.openSource}</a> : null}
              {item.status === "CANDIDATE" && item.verificationStatus === "VERIFIED" ? <Button label={copy.activate} variant="secondary" isLoading={activateMutation.isPending} isDisabled={actionReason.trim().length < 10} onClick={() => activateMutation.mutate({ packId: item.packId, version: item.version, reason: actionReason })} /> : null}
              {item.status === "SUPERSEDED" && item.verificationStatus === "VERIFIED" ? <Button label={copy.rollback} variant="secondary" isLoading={rollbackMutation.isPending} isDisabled={actionReason.trim().length < 10} onClick={() => rollbackMutation.mutate({ packId: item.packId, version: item.version, reason: actionReason })} /> : null}
              </HStack>
              {packRules.map((rule) => (
                <HStack key={rule.ruleId} gap={2} wrap="wrap" align="center">
                  <Badge label={rule.scope} variant="info" />
                  <Badge label={rule.decision} variant={rule.decision === "BLOCK" || rule.decision === "LICENSE_REQUIRED" ? "error" : "warning"} />
                  <Text weight="semibold">{copy.reasonCode}: {rule.reasonCode}</Text>
                  {rule.requiredEvidence.length > 0 ? <Text type="supporting">{copy.requiredEvidence}: {rule.requiredEvidence.join(", ")}</Text> : null}
                  {rule.exceptions.length > 0 ? <Text type="supporting">{copy.exceptions}: {rule.exceptions.length}</Text> : null}
                  {rule.allowedRecoveryActions?.length ? <Text type="supporting">{copy.allowedRecovery}: {rule.allowedRecoveryActions.join(", ")}</Text> : null}
                </HStack>
              ))}
            </VStack>
          );
        })}
        {versions.length > 0 ? <TextArea label={thai ? "เหตุผลเปิดใช้/ย้อนกลับ" : "Activation or rollback rationale"} value={actionReason} onChange={setActionReason} rows={2} maxLength={1000} /> : null}
      </VStack>
    </VStack>
  );
}
