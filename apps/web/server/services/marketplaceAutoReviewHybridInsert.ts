import { buildProductionStableHash } from "../../shared/mediaProduction";
import type { StagedStoryArcPlan } from "./marketplaceAutoReviewStoryArcPlanner";

const processNarration =
  /ไหล|หล่อลื่น|หมุนเวียน|ส่งผ่าน|กรอง|ดูดซึม|กลไก|ทำงาน|เปลี่ยนเป็น|กระบวนการ|\b(flow\w*|lubricat\w*|circulat\w*|filter\w*|absor\w*|mechanism|process|works)\b/i;
const detail =
  /ภายใน(?!\s*\d)|ภาพตัด|ผ่าซีก|ชั้นใน|ระดับโมเลกุล|หลายขั้น|ทางเดิน|แผนผัง|cutaway|cross[- ]section|internal|inside|microscopic|multi[- ]stage|exploded view/i;
const preserve =
  /สีหน้า|สบตา|ถือสินค้า|ทดลองใช้|สาธิตจริง|lip[- ]sync|reaction|talking head|hands[- ]on|presenter holds/i;

export function selectHybridInsert(
  metadata: Record<string, any>,
  shotId: number
) {
  if (metadata.hybridShotPlanning !== true) return;
  const plan = metadata.stagedPipeline?.plan as StagedStoryArcPlan | undefined;
  if (
    !plan?.shots?.length ||
    plan.contentMode === "documentary_visual_explainer" ||
    plan.contentMode === "product_showcase" ||
    plan.contentMode === "visual_entertainment"
  )
    return;
  // Keep the opening and return shot live, and never join two cutaways.
  let previous = -2;
  for (let i = 1; i < plan.shots.length - 1; i++) {
    const shot = plan.shots[i];
    const override = metadata.stagedSequentialStoryboard?.shots?.find(
      (item: { shotId: number }) => item.shotId === shot.shotId
    )?.approvedShotAction;
    const action =
      override || shot.approvedShotAction || shot.visualSummary || "";
    const speech = shot.dialogue?.trim();
    if (
      previous === i - 1 ||
      !speech ||
      speech.split(/\r?\n/).filter(Boolean).length > 1 ||
      (shot.dialogueTurns && shot.dialogueTurns.length > 1) ||
      shot.supportingBeats?.length ||
      preserve.test(action) ||
      !processNarration.test(speech) ||
      !detail.test([action, speech, shot.learningPoint].join(" "))
    )
      continue;
    previous = i;
    if (shot.shotId !== shotId) continue;
    return {
      kind: "explainer_insert" as const,
      sourceRef: `plan:${plan.planRevision}/shot:${shotId}`,
      sourceHash: buildProductionStableHash({
        shotId,
        speech,
        action,
        duration: shot.durationSeconds,
      }),
      previousShotId: plan.shots[i - 1].shotId,
      nextShotId: plan.shots[i + 1].shotId,
      style: "illustrated_cutaway_v1",
    };
  }
}

export function insertPromptReceipt(
  metadata: Record<string, any>,
  shotId: number,
  prompt: string
) {
  const insert = selectHybridInsert(metadata, shotId);
  return insert
    ? {
        hybridInsert: {
          ...insert,
          promptHash: buildProductionStableHash(prompt.trim()),
        },
      }
    : {};
}

// A later edit or manual replacement must never be described as a generated insert.
export function approvedInsertSource(
  metadata: Record<string, any>,
  shotId: number
) {
  const insert = selectHybridInsert(metadata, shotId);
  if (!insert) return;
  const pipeline = metadata.stagedPipeline;
  const shot = metadata.stagedSequentialStoryboard?.shots?.find(
    (s: { shotId: number }) => s.shotId === shotId
  );
  const task = pipeline.tasks?.[`video:${shotId}`];
  if (
    !shot?.videoArtifactUrl ||
    task?.status !== "completed" ||
    task.resultUrl !== shot.videoArtifactUrl
  )
    return;
  const refs = [];
  for (const stage of ["image", "video"] as const) {
    const generation = pipeline.promptGeneration?.[`${stage}:${shotId}`];
    const receipt = generation?.hybridInsert;
    const prompt = shot[`${stage}Prompt`];
    if (
      !prompt ||
      receipt?.sourceHash !== insert.sourceHash ||
      receipt.promptHash !== buildProductionStableHash(prompt.trim())
    )
      return;
    refs.push({
      stage,
      promptHash: receipt.promptHash,
      model: pipeline.tasks?.[`${stage}:${shotId}`]?.model,
      skills:
        generation.skillRuns?.map((run: { skill: string; model: string }) => ({
          skill: run.skill,
          model: run.model,
        })) ?? [],
    });
  }
  return { ...insert, refs, taskId: task.taskId };
}
