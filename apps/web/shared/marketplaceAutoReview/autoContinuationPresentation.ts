export const MARKETPLACE_AUTO_CONTINUATION_STAGES = [
  { key: "story_draft", label: "เนื้อเรื่อง" },
  { key: "image_prompts", label: "Prompt ภาพ" },
  { key: "images", label: "สร้างภาพ" },
  { key: "speaker_matching", label: "จับคู่ผู้พูด" },
  { key: "video_prompts", label: "Prompt วิดีโอ" },
  { key: "video_generation", label: "สร้างวิดีโอ" },
  { key: "complete", label: "วิดีโอพร้อมตรวจ" },
] as const;

export type MarketplaceAutoContinuationStage =
  (typeof MARKETPLACE_AUTO_CONTINUATION_STAGES)[number]["key"];

export type MarketplaceAutoContinuationFailureCopy = {
  safeMessage: string;
  nextAction: string;
};

export type MarketplaceAutoContinuationWaitingCopy =
  MarketplaceAutoContinuationFailureCopy & {
    waitingFor: "wardrobe_reference_approval";
    waitingShotIds: number[];
    waitingOnShotIds: number[];
  };

export const MARKETPLACE_AUTO_CONTINUATION_STALE_AFTER_MS = 5 * 60 * 1000;

export function isMarketplaceAutoContinuationStale(input: {
  status: unknown;
  updatedAt: unknown;
  now?: number;
  staleAfterMs?: number;
}): boolean {
  if (input.status !== "running" || typeof input.updatedAt !== "string") {
    return false;
  }
  const updatedAt = Date.parse(input.updatedAt);
  const now = input.now ?? Date.now();
  const staleAfterMs = input.staleAfterMs ?? MARKETPLACE_AUTO_CONTINUATION_STALE_AFTER_MS;
  return (
    Number.isFinite(updatedAt) &&
    Number.isFinite(now) &&
    Number.isFinite(staleAfterMs) &&
    staleAfterMs > 0 &&
    now - updatedAt >= staleAfterMs
  );
}

export function canManuallyResumeMarketplaceAutoContinuation(input: {
  stage: unknown;
  errorCode: unknown;
}): boolean {
  return MARKETPLACE_AUTO_CONTINUATION_STAGES.some(
    stage => stage.key === input.stage && stage.key !== "complete"
  );
}

const NEXT_ACTION_BY_STAGE: Record<MarketplaceAutoContinuationStage, string> = {
  story_draft: 'กด "ทำต่อจาก Run เดิม" เพื่อใช้แนวคิดที่บันทึกไว้และร่างต่อ',
  image_prompts: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้าง Prompt ที่ยังขาด',
  images: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้างภาพที่ยังขาด',
  speaker_matching:
    'กด "ทำต่อจาก Run เดิม" เพื่อจับคู่ผู้พูดจากภาพที่มีและเดินขั้นตอนต่อ',
  video_prompts: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้าง Prompt วิดีโอที่ยังขาด',
  video_generation: "ระบบกำลังสร้างและประกอบวิดีโอฉบับตรวจ",
  complete: "ตรวจวิดีโอฉบับเต็มและ Prompt รายช็อตด้านล่าง",
};

const FAILURE_MESSAGES: Record<string, string> = {
  staged_metadata_unavailable: "โหลดข้อมูลเนื้อเรื่องล่าสุดไม่สำเร็จ",
  automatic_plan_changed:
    "เนื้อเรื่องถูกแก้ระหว่างทำงาน ระบบหยุดเพื่อไม่ใช้ผลจากแผนเดิม",
  automatic_state_changed:
    "ข้อมูลของงานเปลี่ยนระหว่างทำงาน ระบบหยุดเพื่อป้องกันการใช้ผลลัพธ์เก่า",
  automatic_model_unavailable: "โมเดลที่เลือกไม่พร้อมใช้งาน",
  story_draft_job_missing: "ไม่พบงานร่างเนื้อเรื่องในคิว",
  story_draft_failed: "งานร่างเนื้อเรื่องไม่สำเร็จ",
  story_draft_incomplete: "ระบบได้เนื้อเรื่องไม่ครบทุกช็อต",
  story_checkpoint_missing: "ไม่พบจุดยืนยันเนื้อเรื่องที่จำเป็น",
  story_approval_data_missing: "ข้อมูลที่จำเป็นสำหรับยืนยันเนื้อเรื่องไม่ครบ",
  story_checkpoint_not_approvable:
    "เนื้อเรื่องอยู่ในสถานะที่ระบบยืนยันอัตโนมัติไม่ได้",
  image_prompt_generation_failed: "งานสร้าง Prompt ภาพไม่สำเร็จ",
  image_prompts_incomplete: "Prompt ภาพยังไม่ครบทุกช็อต",
  image_generation_failed: "งานสร้างภาพไม่สำเร็จ",
  image_results_incomplete:
    "ภาพยังสร้างไม่ครบ หรือยังรอให้คุณเลือกใช้ภาพที่สร้างแล้ว",
  image_result_integrity_unavailable:
    "ระบบสร้างภาพแล้ว แต่ข้อมูลยืนยันภาพบางช็อตตรวจสอบไม่ครบ",
  speaker_match_image_unavailable:
    "มีช็อตที่ยังไม่มีไฟล์ภาพ จึงจับคู่ผู้พูดจากภาพนั้นไม่ได้",
  staged_story_concept_selection_required:
    "เลือกแนวคิดที่บันทึกไว้ก่อนร่างเนื้อเรื่องต่อ",
  speaker_matching_failed: "จับคู่ผู้พูดกับคนในภาพไม่สำเร็จ",
  video_prompt_generation_failed:
    "สร้าง Prompt วิดีโอไม่สำเร็จครบทุกช็อต แม้ระบบลองซ้ำแล้ว",
  video_generation_failed: "สร้างวิดีโอไม่สำเร็จครบทุกช็อต ระบบเก็บ Prompt ไว้ให้ทำต่อได้",
  automatic_step_failed: "ขั้นตอนนี้เกิดข้อผิดพลาดและระบบทำต่อไม่ได้",
  automatic_step_stalled:
    "ไม่มีงาน Worker ที่กำลังทำงาน และสถานะขั้นตอนนี้ไม่อัปเดตเกิน 5 นาที",
};

export function marketplaceAutoContinuationStageLabel(stage: unknown): string {
  return (
    MARKETPLACE_AUTO_CONTINUATION_STAGES.find(item => item.key === stage)
      ?.label ?? "ขั้นตอนอัตโนมัติ"
  );
}

export function marketplaceAutoContinuationFailureCopy(input: {
  errorCode?: unknown;
  stage?: unknown;
  blockedImageResults?: Array<{ shotId: number; reason?: string }>;
}): MarketplaceAutoContinuationFailureCopy {
  const errorCode = String(input.errorCode ?? "");
  const stage = MARKETPLACE_AUTO_CONTINUATION_STAGES.find(
    item => item.key === input.stage
  )?.key;
  const stageLabel = marketplaceAutoContinuationStageLabel(input.stage);
  const reasonLabels: Record<string, string> = {
    shape: "ทรงหรือสัดส่วนสินค้าไม่ตรง",
    color: "สีบรรจุภัณฑ์ไม่ตรง",
    components: "ชิ้นส่วนสินค้าไม่ตรง",
    count: "จำนวนสินค้าในภาพไม่ตรง",
    missing: "ไม่พบสินค้าในภาพ",
  };
  const imageWarnings = input.blockedImageResults?.map(item =>
    `ช็อต ${item.shotId}${item.reason && reasonLabels[item.reason] ? ` (${reasonLabels[item.reason]})` : ""}`
  ) ?? [];
  if (errorCode === "image_results_incomplete" && imageWarnings.length > 0) {
    return {
      safeMessage: `ภาพสร้างครบแล้ว แต่ ${imageWarnings.join(", ")} มีคำเตือนจากการตรวจสินค้า คำเตือนนี้ไม่ขวางการใช้ภาพ`,
      nextAction:
        "ตรวจและเลือกใช้หรือสร้างใหม่จากปุ่มของแต่ละช็อต เมื่อเลือกครบระบบจะทำงานต่อโดยเก็บคำเตือนไว้ให้ตรวจภายหลัง",
    };
  }

  return {
    safeMessage:
      FAILURE_MESSAGES[errorCode] ??
      `${stageLabel} ยังทำไม่สำเร็จ ระบบหยุดเพื่อป้องกันการทำงานต่อด้วยข้อมูลไม่ครบ`,
    nextAction:
      errorCode === "staged_story_concept_selection_required"
        ? "เลือกแนวคิดในส่วนเนื้อเรื่อง แล้วกดทำต่อจาก Run เดิมอีกครั้ง"
        : errorCode === "automatic_plan_changed"
          ? "ตรวจและยืนยันเนื้อเรื่องเวอร์ชันล่าสุดก่อนเริ่มทำงานต่อ"
          : errorCode === "automatic_state_changed"
            ? stage === "images"
              ? 'ตรวจ Prompt ภาพล่าสุด แล้วกด "ทำต่อจาก Run เดิม" เพื่อสร้างเฉพาะภาพที่ยังขาด'
              : "รีเฟรช Run แล้วตรวจข้อมูลหรือ checkpoint ที่เปลี่ยนก่อนทำงานต่อ"
            : errorCode === "automatic_model_unavailable"
              ? "เลือกโมเดลที่พร้อมใช้งานก่อนเริ่มทำงานต่อ"
              : errorCode === "image_results_incomplete"
                ? "ตรวจภาพที่สร้างแล้วเลือกใช้หรือสร้างใหม่จากปุ่มของแต่ละช็อต เมื่อเลือกครบระบบจะทำงานต่อให้อัตโนมัติ"
                : errorCode === "image_result_integrity_unavailable"
                  ? "เปิดตรวจผลภาพรายช็อต แล้วเลือกใช้หรือสร้างใหม่เฉพาะช็อตที่ตรวจไม่ผ่าน จากนั้นกดทำต่อจาก Run เดิม"
              : stage
                ? NEXT_ACTION_BY_STAGE[stage]
                : "ตรวจช็อตที่ยังขาดด้านล่าง แล้วทำขั้นตอนที่ระบุซ้ำ",
  };
}

export function marketplaceAutoContinuationWaitingCopy(input: {
  waitingFor?: unknown;
  waitingShotIds?: unknown;
  waitingOnShotIds?: unknown;
}): MarketplaceAutoContinuationWaitingCopy | null {
  if (input.waitingFor !== "wardrobe_reference_approval") return null;
  const shotIds = (value: unknown) =>
    Array.isArray(value)
      ? [...new Set(value.map(Number).filter(id => Number.isInteger(id) && id > 0))]
          .sort((left, right) => left - right)
      : [];
  const waitingShotIds = shotIds(input.waitingShotIds);
  const waitingOnShotIds = shotIds(input.waitingOnShotIds);
  const list = (ids: number[]) => ids.join(", ") || "ภาพก่อนหน้า";
  const nextShotId = waitingShotIds[0];
  return {
    waitingFor: "wardrobe_reference_approval",
    waitingShotIds,
    waitingOnShotIds,
    safeMessage: `รออนุมัติภาพช็อต ${list(waitingOnShotIds)} เพื่อเริ่มสร้างภาพช็อต ${nextShotId ?? "ถัดไป"} จากนั้นระบบจะทำช็อตต่อไปตามลำดับ`,
    nextAction: `ตรวจและอนุมัติภาพช็อต ${list(waitingOnShotIds)} แล้วระบบจะเริ่มคิวช็อตถัดไปและอัปเดตสถานะต่อให้อัตโนมัติ`,
  };
}
