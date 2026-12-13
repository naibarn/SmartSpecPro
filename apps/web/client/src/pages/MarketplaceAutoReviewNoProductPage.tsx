import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  AppButton,
  AppPage,
  Heading,
  Section,
  Text,
  TextArea,
  VStack,
} from "@/components/AppPage";
import { StagedCheckpointReviewSurface } from "@/components/marketplaceCapture/StagedCheckpointReviewSurface";
import { trpc } from "@/lib/trpc";
import { MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID } from "@shared/marketplaceAutoReview/productContext";

const JOB_WORKBENCH_OVERRIDES = {};

export default function MarketplaceAutoReviewNoProductPage() {
  const [, setLocation] = useLocation();
  const [ideaGuidance, setIdeaGuidance] = useState("");
  const [runId, setRunId] = useState("");
  const utils = trpc.useUtils();
  const planQuery = trpc.marketplaceCapture.getAutoStoryboardReviewPlan.useQuery(
    {
      productId: MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID,
      overrides: JOB_WORKBENCH_OVERRIDES,
      workflowMode: "job_workbench",
    },
    { refetchOnMount: "always", staleTime: 30_000 }
  );
  const startMutation =
    trpc.marketplaceCapture.startAutoStoryboardReview.useMutation({
      onSuccess: async result => {
        const createdRunId = String(result.run?.id ?? "");
        if (!createdRunId) {
          toast.error("ยังเริ่มงานไม่ได้ กรุณาตรวจสิทธิ์การใช้งาน Auto Review");
          return;
        }
        setRunId(createdRunId);
        toast.success("สร้างงานแล้ว ระบบกำลังร่างแนวคิดและเรื่องย่อ 3 แบบ");
        await utils.marketplaceCapture.listAutoReviewRuns.invalidate();
        await utils.marketplaceCapture.getAutoReviewRun.invalidate({
          runId: createdRunId,
        });
      },
      onError: error => toast.error(`เริ่มงานไม่สำเร็จ: ${error.message}`),
    });

  const plan = planQuery.data?.plan;
  const start = () => {
    if (!plan?.canStart || !plan.planHash) return;
    const attempt = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    startMutation.mutate({
      productId: MARKETPLACE_AUTO_REVIEW_NO_PRODUCT_ID,
      expectedPlanHash: plan.planHash,
      idempotencyKey: `auto-review-no-product:${plan.planHash}:${attempt}`,
      overrides: JOB_WORKBENCH_OVERRIDES,
      workflowMode: "job_workbench",
      additionalIdeaGuidance: ideaGuidance.trim() || undefined,
      summaryLanguage: "th",
      dialogueLanguage: "th",
      promptLanguage: "en",
    });
  };

  return (
    <AppPage
      title="สร้าง Visual Entertainment โดยไม่ผูกสินค้า"
      description="ใช้ Product ID: N/A เพื่อสร้างเรื่องสั้นจากตัวละคร แนวคิด และบรรยากาศ โดยไม่สร้างสินค้าเทียมใน Marketplace"
      breadcrumbs={[
        { label: "Marketplace Auto Review", href: "/marketplace/auto-review" },
        { label: "Visual Entertainment · N/A" },
      ]}
    >
      {runId ? (
        <Section maxWidth={1120}>
          <VStack gap={4}>
            <Heading level={2}>ตรวจร่างเรื่องก่อนยืนยัน</Heading>
            <Text type="supporting">
              รหัสสินค้า N/A · ระบบจะแสดงแนวคิดและบทสนทนาให้ตรวจ แล้วทำงานต่อผ่าน pipeline เดิมจนได้วิดีโอร่างส่วนตัว
            </Text>
            <StagedCheckpointReviewSurface
              runId={runId}
              productName="Visual Entertainment · N/A"
              productDescription="เนื้อหานี้ไม่ได้เชื่อมกับสินค้าใน Marketplace"
              onStoryConceptConfirmed={() =>
                setLocation(`/marketplace/auto-review/${encodeURIComponent(runId)}`)
              }
            />
          </VStack>
        </Section>
      ) : (
        <Section maxWidth={880}>
          <VStack gap={4}>
            <Heading level={2}>กำหนดแนวคิดได้ตามต้องการ</Heading>
            <Text>
              ระบบเลือก Visual Entertainment เป็นโหมดเริ่มต้นและสร้างร่างเรื่องพร้อมบทพูด 3 แบบให้ตรวจสอบก่อนยืนยันทำ Storyboard
            </Text>
            <TextArea
              label="แนวทางหรือองค์ประกอบที่อยากให้ระบบนำไปคิด (ไม่บังคับ)"
              description="เว้นว่างได้ ระบบจะคิดเรื่องจากข้อมูลและบริบทที่มีโดยอัตโนมัติ"
              placeholder="เช่น ตัวละครนักสืบขี้กลัวเจอแมวพูดได้ในร้านกาแฟ ให้จบด้วยมุกหักมุม"
              value={ideaGuidance}
              onChange={setIdeaGuidance}
              maxLength={4000}
              showCharacterCount
              rows={5}
            />
            {planQuery.error ? (
              <Text type="supporting" color="secondary">
                โหลดแผนการสร้างไม่สำเร็จ: {planQuery.error.message}
              </Text>
            ) : null}
            {plan && !plan.canStart ? (
              <VStack gap={1}>
                <Text>Auto Review ยังไม่พร้อมเริ่มงานใน workspace นี้</Text>
                {plan.blockers.map(blocker => (
                  <Text key={blocker.code} type="supporting">
                    {blocker.message}
                  </Text>
                ))}
              </VStack>
            ) : null}
            <AppButton
              label="สร้างแนวคิด 3 แบบ"
              variant="primary"
              isLoading={startMutation.isPending}
              isDisabled={
                planQuery.isLoading ||
                planQuery.isError ||
                !plan?.canStart ||
                startMutation.isPending
              }
              onClick={start}
            />
            {startMutation.error ? (
              <Text type="supporting" color="secondary">
                {startMutation.error.message}
              </Text>
            ) : null}
          </VStack>
        </Section>
      )}
    </AppPage>
  );
}
