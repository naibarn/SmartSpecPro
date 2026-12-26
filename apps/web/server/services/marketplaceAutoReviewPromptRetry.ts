import { and, eq, inArray, sql } from "drizzle-orm";
import {
  marketplaceAutoReviewRuns as runs,
  workerJobs as jobs,
  type WorkerJob,
} from "../../drizzle/schema";
import { getDb } from "../db";

type PromptRow = Pick<
  WorkerJob,
  | "id"
  | "jobType"
  | "status"
  | "inputJson"
  | "errorCode"
  | "errorMessage"
  | "failureReason"
  | "operatorReviewRequired"
  | "operatorReviewReason"
>;

function transientPromptReason(row: PromptRow) {
  const text = [row.errorCode, row.errorMessage].join(" ");
  if (/timeout|timed out|ETIMEDOUT/i.test(text))
    return "บริการสร้าง Prompt ตอบกลับไม่ทันเวลาแม้ระบบลองซ้ำแล้ว";
  if (/429|rate.?limit/i.test(text))
    return "บริการจำกัดจำนวนคำขอสร้าง Prompt กรุณารอสักครู่แล้วลองอีกครั้ง";
  if (/ECONN|ENETUNREACH|EAI_AGAIN|network|fetch failed/i.test(text))
    return "เชื่อมต่อบริการสร้าง Prompt ไม่สำเร็จแม้ระบบลองซ้ำแล้ว";
  if (/OUTPUT_INVALID|INCOMPLETE|INVALID_JSON|EMPTY_OUTPUT/i.test(text))
    return "บริการส่ง Prompt ไม่ครบหรือผิดรูปแบบแม้ระบบลองซ้ำแล้ว";
  return "บริการสร้าง Prompt ขัดข้องชั่วคราวและยังไม่สำเร็จหลังลองซ้ำ";
}

const conflicts = new Map([
  [
    "STAGED_PROMPT_IMAGE_INVALIDATED",
    "ภาพต้นฉบับของช็อตนี้ใช้ต่อไม่ได้ จึงหยุดสร้าง Prompt วิดีโอ",
  ],
  [
    "STAGED_PROMPT_SHOT_CHANGED",
    "ช็อตนี้เปลี่ยนเวอร์ชัน ระบบจึงไม่เขียน Prompt ทับข้อมูลใหม่",
  ],
  [
    "STAGED_PROMPT_CONTEXT_CHANGED",
    "ข้อมูลที่ใช้สร้าง Prompt เปลี่ยนไป ระบบจึงไม่บันทึกผลจากข้อมูลเดิม",
  ],
  [
    "STAGED_PROMPT_SAVE_CONFLICT",
    "บันทึก Prompt ไม่สำเร็จทั้ง 3 ครั้ง เพราะมีการบันทึกข้อมูลพร้อมกัน",
  ],
]);

export function promptJobFailure(row: PromptRow, retryableFailure: boolean) {
  if (
    row.status !== "failed" ||
    row.jobType !== "marketplace.auto_review.execute" ||
    row.inputJson?.operation !== "staged_prompt_generation"
  )
    return null;
  const legacyDrift =
    row.errorMessage === "staged_state_drift" ||
    row.failureReason === "staged_state_drift";
  const conflict = conflicts.get(row.errorCode ?? "");
  const legacyReview =
    legacyDrift &&
    row.errorCode === "TRPCError" &&
    row.operatorReviewReason === "staged_state_drift";
  const canRecover =
    (!row.operatorReviewRequired || legacyReview) &&
    (Boolean(conflict) || legacyDrift || retryableFailure);
  const reason =
    conflict ??
    (legacyDrift
      ? "ข้อมูลช็อตไม่ตรงกับตอนส่งงาน ระบบจึงหยุดเพื่อป้องกันการเขียนทับ"
      : retryableFailure
        ? transientPromptReason(row)
        : null);
  return { reason, canRecover };
}

type PromptState = {
  status: string;
  planStatus: string;
  continuation: string | null;
  shot: Record<string, unknown> | null;
  superseded: boolean;
};

export function promptRetryBlock(
  state: PromptState,
  input: Record<string, unknown>
): string | null {
  if (!["image", "video"].includes(String(input.stage)))
    return "กรุณาตรวจประเภทงานใน Auto Review";
  if (state.superseded) return "มีงานใหม่หรือยังมีงานในคิว กรุณาตรวจงานล่าสุด";
  if (["completed", "failed", "cancelled", "canceled"].includes(state.status)) {
    return "งานหลักสิ้นสุดแล้ว กรุณาตรวจผลใน Auto Review";
  }
  if (state.planStatus !== "approved")
    return "กรุณาตรวจและยืนยันเนื้อเรื่องล่าสุดใน Auto Review ก่อน";
  if (state.continuation === "running")
    return "ระบบอัตโนมัติยังทำงานอยู่ กรุณารอผลล่าสุด";
  const shot = state.shot;
  if (!shot) return "ไม่พบช็อตนี้ในเนื้อเรื่องล่าสุด";
  if (
    shot.videoArtifactHash ||
    shot.videoArtifactUrl ||
    (input.stage === "image"
      ? shot.imagePromptHash || shot.imageArtifactHash
      : shot.videoPromptHash)
  ) {
    return "ช็อตนี้มีผลลัพธ์แล้ว กรุณาตรวจใน Auto Review";
  }
  if (
    input.stage === "video" &&
    (!shot.imageArtifactHash || !shot.imageArtifactUrl)
  ) {
    return "กรุณาสร้างและยืนยันภาพของช็อตนี้ก่อนสร้าง Prompt วิดีโอ";
  }
  if (input.instruction && input.expectedShotRevision !== shot.revision) {
    return "ช็อตเปลี่ยนแล้ว กรุณาตรวจคำสั่งเดิมใน Auto Review ก่อนส่งใหม่";
  }
  return null;
}

// Load only retry candidates in one query. Both sides of the join must belong
// to the same requester and tenant. Never project run metadata into the DTO.
export async function loadPromptRetryStates(jobIds: string[]) {
  const result = new Map<string, PromptState>();
  if (!jobIds.length) return result;
  const rows = await getDb()
    .select({
      id: jobs.id,
      status: runs.status,
      planStatus: sql<string>`${runs.metadataJson} #>> '{planReview,status}'`,
      continuation: sql<
        string | null
      >`${runs.metadataJson} #>> '{stagedPipeline,autoContinuation,status}'`,
      shot: sql<Record<string, unknown> | null>`(
      select shot from jsonb_array_elements(case
        when jsonb_typeof(${runs.metadataJson} #> '{stagedSequentialStoryboard,shots}') = 'array'
        then ${runs.metadataJson} #> '{stagedSequentialStoryboard,shots}' else '[]'::jsonb end) shot
      where shot->>'shotId' = ${jobs.inputJson}->>'shotId' limit 1
    )`,
      superseded: sql<boolean>`exists (
      select 1 from worker_jobs other
      where other."tenantId" = ${jobs.tenantId} and other."requestedByUserId" = ${jobs.requestedByUserId}
        and other."jobType" = ${jobs.jobType} and other."inputJson"->>'runId' = ${runs.id}
        and other.id <> ${jobs.id} and (
          (other."inputJson"->>'operation' = 'staged_prompt_generation'
           and other."inputJson"->>'shotId' = ${jobs.inputJson}->>'shotId'
           and other."inputJson"->>'stage' = ${jobs.inputJson}->>'stage'
           and other."createdAt" >= ${jobs.createdAt})
          or other.status in ('pending','queued','leased','claimed','preparing','running','waiting_external','retry_scheduled')
        )
    )`,
    })
    .from(jobs)
    .innerJoin(
      runs,
      and(
        eq(runs.id, sql`${jobs.inputJson}->>'runId'`),
        eq(runs.tenantId, jobs.tenantId),
        eq(runs.userId, jobs.requestedByUserId)
      )
    )
    .where(
      and(
        inArray(jobs.id, jobIds),
        eq(jobs.status, "failed"),
        eq(jobs.jobType, "marketplace.auto_review.execute"),
        sql`${jobs.inputJson}->>'operation' = 'staged_prompt_generation'`
      )
    );
  for (const row of rows) result.set(row.id, row);
  return result;
}
