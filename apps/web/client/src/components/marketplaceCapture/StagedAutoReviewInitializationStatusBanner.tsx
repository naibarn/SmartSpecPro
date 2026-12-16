import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";

export type StagedAutoReviewInitializationStatus = {
  status:
    | "dispatch_pending"
    | "queued"
    | "running"
    | "waiting_external"
    | "retrying"
    | "delayed"
    | "failed"
    | "cancelled"
    | "needs_attention";
  attempt: number | null;
  maxAttempts: number | null;
  nextRetryAt: string | null;
  lastProgressAt: string | null;
  manualRetryAttempts?: number;
  retryAvailable?: boolean;
};

function formatLocalTime(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function StagedAutoReviewInitializationStatusBanner(props: {
  status: StagedAutoReviewInitializationStatus | null | undefined;
  refreshing?: boolean;
  retrying?: boolean;
  onRefresh: () => void;
  onRetry?: () => void;
}) {
  const status = props.status?.status;
  if (!status) return null;

  const attemptLabel =
    props.status?.attempt && props.status?.maxAttempts
      ? `กำลังลองครั้งที่ ${props.status.attempt}/${props.status.maxAttempts}`
      : null;
  const retryAt = formatLocalTime(props.status?.nextRetryAt ?? null);

  const copy: Record<
    StagedAutoReviewInitializationStatus["status"],
    { tone: "info" | "warning" | "error"; title: string; description: string }
  > = {
    dispatch_pending: {
      tone: "info",
      title: "กำลังส่งงานเข้าคิว Worker",
      description:
        "ระบบกำลังจัดคิวเตรียมแผนเนื้อเรื่องให้อัตโนมัติ ไม่ต้องกดสร้างงานซ้ำ",
    },
    queued: {
      tone: "info",
      title: "งานอยู่ในคิว Worker",
      description:
        "ระบบจะเริ่มเตรียมแผนเนื้อเรื่องให้อัตโนมัติ หน้านี้จะตรวจสถานะต่อให้",
    },
    running: {
      tone: "info",
      title: "Worker กำลังเตรียมแผนเนื้อเรื่อง",
      description: "งานยังทำอยู่ กรุณารอให้ระบบบันทึกแผนก่อนใช้งานขั้นตอนถัดไป",
    },
    waiting_external: {
      tone: "info",
      title: "กำลังรอผู้ให้บริการตอบกลับ",
      description: "ระบบจะตรวจผลต่อให้อัตโนมัติ ไม่ต้องเริ่มงานใหม่ระหว่างรอ",
    },
    retrying: {
      tone: "warning",
      title: "ระบบกำลังลองเตรียมแผนอีกครั้ง",
      description: retryAt
        ? `ระบบจะลองต่อหลัง ${retryAt} ไม่ต้องกดสร้างงานซ้ำ`
        : "ระบบจะลองใหม่อัตโนมัติ ไม่ต้องกดสร้างงานซ้ำ",
    },
    delayed: {
      tone: "warning",
      title: "งานใช้เวลานานกว่าปกติ แต่ยังไม่ยืนยันว่าล้มเหลว",
      description:
        "กดตรวจสถานะอีกครั้ง หากยังไม่เปลี่ยน ให้เปิดงาน Review นี้จากรายการ Jobs แล้วตรวจสถานะใน Job Workbench อย่าเพิ่งสร้างงานซ้ำ",
    },
    failed: {
      tone: "error",
      title: "เตรียมแผนเนื้อเรื่องไม่สำเร็จ",
      description:
        "งานหยุดแล้ว คุณลองเตรียมแผนอีกครั้งจาก Run เดิมได้ ระบบจะตรวจไม่ให้เริ่มซ้ำขณะมี Worker ทำงานอยู่ และการลองใหม่อาจใช้เครดิต AI",
    },
    cancelled: {
      tone: "warning",
      title: "งานเตรียมแผนถูกยกเลิก",
      description:
        "หากคุณไม่ได้ยกเลิกงาน ให้เปิดงาน Review นี้จากรายการ Jobs ด้านซ้ายและตรวจ Job Workbench ก่อนลองใหม่ หาก Retry ไม่มีให้เลือก ให้ส่ง Run ID ให้ผู้ดูแลตรวจคิว",
    },
    needs_attention: {
      tone: "error",
      title: "ระบบยังยืนยันผลการเตรียมแผนไม่ได้",
      description:
        "กดตรวจสถานะอีกครั้ง หากยังเหมือนเดิม ให้เปิดงาน Review นี้จากรายการ Jobs แล้วส่ง Run ID ให้ผู้ดูแลตรวจ Worker ก่อนสร้างงานใหม่",
    },
  };
  const message = copy[status];
  const description = [
    message.description,
    status === "failed" && props.status?.retryAvailable === false
      ? "Run นี้ลองใหม่ครบจำนวนครั้งที่กำหนดแล้ว กรุณาตรวจสาเหตุใน Job Workbench ก่อนเริ่ม Run ใหม่"
      : null,
    attemptLabel,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Banner
      status={message.tone}
      title={message.title}
      description={description}
      endContent={
        <>
          {status === "failed" &&
          props.status?.retryAvailable !== false &&
          props.onRetry ? (
            <Button
              label="ลองเตรียมแผนอีกครั้ง"
              variant="primary"
              size="sm"
              isLoading={props.retrying === true}
              isDisabled={props.retrying === true}
              onClick={props.onRetry}
            />
          ) : null}
          <Button
            label="ตรวจสถานะอีกครั้ง"
            variant="secondary"
            size="sm"
            isLoading={props.refreshing === true}
            onClick={props.onRefresh}
          />
        </>
      }
      collapsible={false}
    />
  );
}
