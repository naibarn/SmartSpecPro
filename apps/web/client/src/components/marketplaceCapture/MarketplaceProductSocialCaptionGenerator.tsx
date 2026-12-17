import { useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { Copy, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";

type CaptionVariant = {
  key: string;
  title: string;
  status: "completed" | "failed";
  caption: string;
  hashtags: string[];
};

const ACTIVE_JOB_STATUSES = new Set([
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "waiting_external",
  "retry_scheduled",
  "uploading",
  "publishing",
  "indexing",
]);

const TERMINAL_JOB_STATUSES = new Set([
  "completed",
  "succeeded",
  "failed",
  "canceled",
  "cancelled",
  "expired",
]);

export function MarketplaceProductSocialCaptionGenerator({
  productId,
  hasImage,
}: {
  productId: string;
  hasImage: boolean;
}) {
  const [jobId, setJobId] = useState("");
  const generateMutation =
    trpc.marketplaceCapture.generateProductSocialCaptions.useMutation({
      onSuccess: result => setJobId(result.jobId),
      onError: error => toast.error(error.message),
    });
  const jobQuery = trpc.marketplaceCapture.getProductSocialCaptionJob.useQuery(
    { productId, jobId },
    {
      enabled: Boolean(jobId),
      refetchInterval: query => {
        const status = String(query.state.data?.status ?? "");
        return TERMINAL_JOB_STATUSES.has(status) ? false : 1_500;
      },
    },
  );

  const captions = useMemo(
    () => (jobQuery.data?.captions ?? []) as CaptionVariant[],
    [jobQuery.data?.captions],
  );
  const activeJob = Boolean(
    jobId &&
      (jobQuery.isLoading ||
        ACTIVE_JOB_STATUSES.has(String(jobQuery.data?.status ?? ""))),
  );
  const completedCount = Number(jobQuery.data?.completedCount ?? 0);

  const generate = () => {
    setJobId("");
    generateMutation.mutate({
      productId,
      requestIdempotencyKey: crypto.randomUUID(),
    });
  };

  const copyCaption = async (caption: CaptionVariant, index: number) => {
    const hashtags = caption.hashtags.map(tag => `#${tag}`).join(" ");
    try {
      await navigator.clipboard.writeText(`${caption.caption}\n\n${hashtags}`);
      toast.success(`คัดลอก Caption ชุดที่ ${index + 1} แล้ว`);
    } catch {
      toast.error("คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกอีกครั้ง");
    }
  };

  return (
    <section aria-label="สร้าง Caption สำหรับ Facebook">
      <Card>
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <Text type="large" weight="semibold">
              สร้าง Caption สำหรับ Facebook
            </Text>
          }
        >
          <VStack gap={3}>
            <Text type="supporting" color="secondary">
              สร้าง 3 สำนวนจากข้อมูลและภาพสินค้า ชุดละ 5 hashtag ที่ใช้กันทั่วไปและเกี่ยวข้อง
            </Text>
            {!hasImage ? (
              <Text type="supporting" color="secondary">
                เพิ่มภาพสินค้าอย่างน้อยหนึ่งภาพก่อนสร้าง Caption
              </Text>
            ) : null}
            <Button
              label={activeJob ? "กำลังสร้าง Caption 3 ชุด" : "สร้าง Caption 3 ชุด"}
              variant="primary"
              icon={<Sparkles size={16} aria-hidden="true" />}
              isLoading={generateMutation.isPending || activeJob}
              isDisabled={!hasImage || generateMutation.isPending || activeJob}
              onClick={generate}
            />

            {jobQuery.isError ? (
              <Text type="supporting" color="secondary" as="p" aria-live="polite">
                อ่านสถานะงานไม่สำเร็จ กรุณากดสร้าง Caption อีกครั้ง
              </Text>
            ) : null}
            {activeJob ? (
              <Text type="supporting" color="secondary" as="p" aria-live="polite">
                {jobQuery.data?.message || "กำลังสร้าง Caption จากข้อมูลสินค้าและภาพหลัก…"}
                {jobQuery.data?.progress != null
                  ? ` (${Math.min(100, Math.max(0, jobQuery.data.progress))}%)`
                  : ""}
              </Text>
            ) : null}
            {jobQuery.data && TERMINAL_JOB_STATUSES.has(String(jobQuery.data.status)) ? (
              <Text type="supporting" color="secondary" as="p" aria-live="polite">
                {completedCount > 0
                  ? `สร้างเสร็จแล้ว ${completedCount}/3 ชุด`
                  : "สร้าง Caption ไม่สำเร็จ กรุณาลองใหม่"}
              </Text>
            ) : null}

            {captions.length ? (
              <Grid columns={{ minWidth: 320, max: 3 }} gap={3}>
                {captions.map((caption, index) => (
                  <Card key={caption.key}>
                    <VStack gap={2}>
                      <Text type="label" weight="semibold">
                        ชุดที่ {index + 1} · {caption.title}
                      </Text>
                      {caption.status === "completed" ? (
                        <>
                          <TextArea
                            label={`Caption ชุดที่ ${index + 1}`}
                            value={caption.caption}
                            isReadOnly
                            rows={5}
                          />
                          <Text type="supporting" color="secondary" as="p" textWrap="pretty">
                            {caption.hashtags.map(tag => `#${tag}`).join(" ")}
                          </Text>
                          <Button
                            label={`คัดลอก Caption ชุดที่ ${index + 1}`}
                            variant="secondary"
                            icon={<Copy size={16} aria-hidden="true" />}
                            onClick={() => void copyCaption(caption, index)}
                          />
                        </>
                      ) : (
                        <Text type="supporting" color="secondary" as="p">
                          สร้างชุดนี้ไม่สำเร็จ กดสร้างใหม่เพื่อลองอีกครั้ง
                        </Text>
                      )}
                    </VStack>
                  </Card>
                ))}
              </Grid>
            ) : null}
          </VStack>
        </Collapsible>
      </Card>
    </section>
  );
}
