export const MARKETPLACE_AUTO_CONTINUATION_STAGES = [
  { key: "story_draft", label: "เนื้อเรื่อง" },
  { key: "image_prompts", label: "Prompt ภาพ" },
  { key: "images", label: "สร้างภาพ" },
  { key: "speaker_matching", label: "จับคู่ผู้พูด" },
  { key: "video_prompts", label: "Prompt วิดีโอ" },
  { key: "complete", label: "ครบทุกขั้น" },
] as const;

export type MarketplaceAutoContinuationStage =
  (typeof MARKETPLACE_AUTO_CONTINUATION_STAGES)[number]["key"];

export type MarketplaceAutoContinuationFailureCopy = {
  safeMessage: string;
  nextAction: string;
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

const MANUALLY_RESUMABLE_FAILURES: Partial<
  Record<MarketplaceAutoContinuationStage, readonly string[]>
> = {
  image_prompts: [
    "image_prompt_generation_failed",
    "image_prompts_incomplete",
    "automatic_step_failed",
    "automatic_step_stalled",
  ],
  images: [
    "image_generation_failed",
    "image_results_incomplete",
    "automatic_step_failed",
    "automatic_step_stalled",
  ],
  speaker_matching: [
    "speaker_match_image_unavailable",
    "speaker_matching_failed",
    "automatic_step_failed",
    "automatic_step_stalled",
  ],
  video_prompts: [
    "video_prompt_generation_failed",
    "automatic_step_failed",
    "automatic_step_stalled",
  ],
};

export function canManuallyResumeMarketplaceAutoContinuation(input: {
  stage: unknown;
  errorCode: unknown;
}): boolean {
  const stage = MANUALLY_RESUMABLE_FAILURES[
    String(input.stage) as MarketplaceAutoContinuationStage
  ];
  return Boolean(stage?.includes(String(input.errorCode ?? "")));
}

const NEXT_ACTION_BY_STAGE: Record<MarketplaceAutoContinuationStage, string> = {
  story_draft: 'ตรวจแนวคิดและกด "ยืนยันแนวคิดนี้และร่าง" เพื่อทำขั้นตอนนี้ต่อ',
  image_prompts: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้าง Prompt ที่ยังขาด',
  images: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้างภาพที่ยังขาด',
  speaker_matching:
    'แก้หรือสร้างภาพช็อตที่ยังไม่ผ่านให้ได้รับอนุมัติก่อน ปุ่ม "ทำต่อจาก Run เดิม" จึงจะกดได้',
  video_prompts: 'กด "ทำต่อจาก Run เดิม" เพื่อสร้าง Prompt วิดีโอที่ยังขาด',
  complete: "ตรวจ Prompt วิดีโอของแต่ละช็อตด้านล่าง",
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
  image_results_incomplete: "ผลภาพยังไม่ครบทุกช็อต",
  speaker_match_image_unavailable:
    "มีช็อตที่ยังไม่มีภาพซึ่งผ่านการตรวจ จึงจับคู่ผู้พูดต่อไม่ได้",
  speaker_matching_failed: "จับคู่ผู้พูดกับคนในภาพไม่สำเร็จ",
  video_prompt_generation_failed:
    "สร้าง Prompt วิดีโอไม่สำเร็จครบทุกช็อต แม้ระบบลองซ้ำแล้ว",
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
      safeMessage: `ภาพสร้างครบแล้ว แต่ ${imageWarnings.join(", ")} มีคำเตือนจากการตรวจสินค้า ระบบยังทำ Prompt ต่อได้`,
      nextAction: 'กด "ทำต่อจาก Run เดิม" เพื่อจับคู่ผู้พูดและสร้าง Prompt วิดีโอต่อ โดยใช้ภาพเดิมและเก็บคำเตือนไว้ให้ซ่อมภายหลัง',
    };
  }

  return {
    safeMessage:
      FAILURE_MESSAGES[errorCode] ??
      `${stageLabel} ยังทำไม่สำเร็จ ระบบหยุดเพื่อป้องกันการทำงานต่อด้วยข้อมูลไม่ครบ`,
    nextAction:
      errorCode === "automatic_plan_changed"
        ? "ตรวจและยืนยันเนื้อเรื่องเวอร์ชันล่าสุดก่อนเริ่มทำงานต่อ"
        : errorCode === "automatic_state_changed"
          ? "รีเฟรช Run แล้วตรวจข้อมูลหรือ checkpoint ที่เปลี่ยนก่อนทำงานต่อ"
          : errorCode === "automatic_model_unavailable"
            ? "เลือกโมเดลที่พร้อมใช้งานก่อนเริ่มทำงานต่อ"
            : stage
              ? NEXT_ACTION_BY_STAGE[stage]
              : "ตรวจช็อตที่ยังขาดด้านล่าง แล้วทำขั้นตอนที่ระบุซ้ำ",
  };
}
