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

const NEXT_ACTION_BY_STAGE: Record<MarketplaceAutoContinuationStage, string> = {
  story_draft: 'ตรวจแนวคิดและกด "ยืนยันแนวคิดนี้และร่าง" เพื่อทำขั้นตอนนี้ต่อ',
  image_prompts: 'กด "สร้าง Prompt ภาพทุกช็อต" เพื่อสร้าง Prompt ที่ยังขาด',
  images: 'กด "สร้างภาพทุกช็อต" เพื่อสร้างภาพที่ยังขาด',
  speaker_matching:
    'กด "ตรวจจับและจับคู่ผู้พูดด้วย AI" แล้วตรวจช็อตที่ยังจับคู่ไม่ครบ',
  video_prompts: 'กด "สร้าง Prompt วิดีโอทุกช็อต" เพื่อสร้าง Prompt ที่ยังขาด',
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
}): MarketplaceAutoContinuationFailureCopy {
  const stage = MARKETPLACE_AUTO_CONTINUATION_STAGES.find(
    item => item.key === input.stage
  )?.key;
  const stageLabel = marketplaceAutoContinuationStageLabel(input.stage);

  return {
    safeMessage:
      FAILURE_MESSAGES[String(input.errorCode ?? "")] ??
      `${stageLabel} ยังทำไม่สำเร็จ ระบบหยุดเพื่อป้องกันการทำงานต่อด้วยข้อมูลไม่ครบ`,
    nextAction: stage
      ? NEXT_ACTION_BY_STAGE[stage]
      : "ตรวจช็อตที่ยังขาดด้านล่าง แล้วทำขั้นตอนที่ระบุซ้ำ",
  };
}
