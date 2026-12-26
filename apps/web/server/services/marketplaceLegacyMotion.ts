import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  marketplaceAutoReviewRuns as runs,
  marketplaceProductVideos as videos,
  workerJobs,
} from "../../drizzle/schema";
import { getDb } from "../db";
import {
  bRollEffectSchema,
  bRollIdSchema,
} from "../../shared/marketplaceAutoReview/bRoll";
import { marketplaceStoryAnimationSettingSchema } from "../../shared/marketplaceAutoReview/storyAnimation";
import { legacyLayerShots } from "../../shared/marketplaceAutoReview/legacyLayerShots";
import { resolveBRoll } from "./marketplaceBRoll";
import { generateSignedUrl } from "./mediaAssetService";
import { buildMarketplaceStoryAnimationLayers } from "./marketplaceAutoReviewStoryAnimationTemplates";
import { submitStagedRemotionFinalRender } from "./marketplaceAutoReviewStagedRemotionRender";

const layout = z
  .object({
    shotId: z.number().int().positive(),
    videoId: z.string().min(1).max(64),
    effect: bRollEffectSchema.optional(),
    xPercent: z.number().min(0),
    yPercent: z.number().min(0),
    widthPercent: z.number().min(1),
    heightPercent: z.number().min(1),
  })
  .strict()
  .refine(
    v =>
      v.xPercent + v.widthPercent <= 100 && v.yPercent + v.heightPercent <= 100
  );
const layers = z
  .object({
    animation: marketplaceStoryAnimationSettingSchema.optional(),
    bRoll: layout.nullable().optional(),
  })
  .strict();
export const legacyMotionChange = z
  .object({
    runId: z.string().min(1).max(64),
    shotId: z.number().int().positive(),
    layers,
  })
  .strict()
  .refine(
    ({ shotId, layers }) =>
      (!layers.animation || layers.animation.shotId === shotId) &&
      (!layers.bRoll || layers.bRoll.shotId === shotId) &&
      (!!layers.animation || layers.bRoll !== undefined)
  );
type Auth = { userId: number; tenantId?: string };
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

async function ownedRun(runId: string, auth: Auth) {
  if (!auth.tenantId) throw new TRPCError({ code: "FORBIDDEN" });
  const where = and(
    eq(runs.id, runId),
    eq(runs.userId, auth.userId),
    eq(runs.tenantId, auth.tenantId)
  );
  const [run] = await getDb().select().from(runs).where(where).limit(1);
  if (!run) throw new TRPCError({ code: "NOT_FOUND" });
  const metadata = run.metadataJson as Record<string, unknown>;
  const shots = legacyLayerShots(metadata);
  if (!shots.length)
    throw new TRPCError({ code: "BAD_REQUEST", message: "ไม่พบช็อตในงานเดิม" });
  return {
    run,
    where,
    metadata,
    shots,
    owner: { userId: auth.userId, tenantId: auth.tenantId, runId },
  };
}

export async function saveLegacyMotion(
  change: z.infer<typeof legacyMotionChange>,
  auth: Auth
) {
  const { where, shots } = await ownedRun(change.runId, auth);
  const shot = shots[change.shotId - 1];
  if (!shot) throw new TRPCError({ code: "BAD_REQUEST" });
  const animation = change.layers.animation;
  if (animation?.enabled) {
    if (!animation.templateId || !animation.templateParams)
      throw new TRPCError({ code: "BAD_REQUEST" });
    try {
      buildMarketplaceStoryAnimationLayers({
        templateId: animation.templateId,
        templateParams: animation.templateParams,
        durationSeconds: shot.durationSeconds,
        fps: 30,
      });
    } catch {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "รูปแบบ Animation ไม่ถูกต้อง",
      });
    }
  }
  // Merge one field on one shot without replacing concurrent edits or changing the original render.
  const key = String(change.shotId);
  const existing = sql`coalesce(${runs.metadataJson}->'legacyMotion','{}'::jsonb)`;
  await getDb()
    .update(runs)
    .set({
      metadataJson: sql`jsonb_set(${runs.metadataJson},'{legacyMotion}',${existing} ||
      jsonb_build_object(${key}::text,coalesce((${existing})->${key}::text,'{}'::jsonb) || ${JSON.stringify(change.layers)}::jsonb))`,
    })
    .where(where);
  return { saved: true };
}

async function playableUrl(value: unknown) {
  if (typeof value !== "string" || !value || value.includes("..")) return null;
  if (/^https:\/\//i.test(value)) return value;
  if (value.startsWith("/api/storage/files/"))
    return generateSignedUrl(value.slice("/api/storage/files/".length));
  if (value.startsWith("/uploads/")) return value;
  return /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.\/-]+$/.test(value)
    ? generateSignedUrl(value)
    : null;
}

export async function legacyMotionState(
  runId: string,
  auth: Auth,
  submit?: { publicUrl: string; digest: string }
) {
  const { run, shots, metadata, owner } = await ownedRun(runId, auth);
  const saved = z.record(layers).parse(metadata.legacyMotion ?? {});
  const storyAnimations = shots.flatMap(s => saved[s.shotId]?.animation ?? []);
  const bRolls = shots.flatMap(s => saved[s.shotId]?.bRoll ?? []);
  const renderUrl = (run.resultJson as Record<string, unknown> | null)
    ?.renderUrl;
  const ready = !!(
    run.status === "completed" &&
    run.outputMode === "full_video" &&
    run.resultLibraryItemId &&
    typeof renderUrl === "string" &&
    renderUrl &&
    shots.every(shot => shot.durationSeconds > 0)
  );
  const digest = hash([
    runId,
    run.renderJobId,
    run.resultLibraryItemId,
    saved,
    shots.map(s => [s.shotId, s.dialogue, s.durationSeconds]),
  ]);
  const project = "copy-" + digest;
  const [job] = await getDb()
    .select({
      status: workerJobs.status,
      output: workerJobs.outputJson,
      attempt: workerJobs.idempotencyKey,
    })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, owner.tenantId),
        eq(workerJobs.requestedByUserId, owner.userId),
        eq(workerJobs.jobType, "remotion_render_video"),
        sql`${workerJobs.inputJson}->>'videoProjectId' = ${"mar-final:" + project}`
      )
    )
    .orderBy(desc(workerJobs.createdAt))
    .limit(1);
  const failed =
    job && ["failed", "expired", "cancelled", "canceled"].includes(job.status);
  const completed = job?.status === "completed";
  const output = (job?.output ?? {}) as Record<string, any>;
  const asset =
    output.publishedArtifacts?.find?.((a: any) => a?.sourceUrl)?.sourceUrl ??
    output.outputUrl ??
    output.lastEventPayload?.outputUrl ??
    output.outputArtifactRef?.url ??
    output.lastArtifactStorageRef;
  const active = !!job && !failed && !completed;
  const hasLayers = storyAnimations.some(a => a.enabled) || bRolls.length > 0;
  if (submit && (!ready || !hasLayers || digest !== submit.digest)) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "ตรวจวิดีโอต้นฉบับและบันทึกเลเยอร์ก่อนส่งออก",
    });
  }
  if (submit && (!job || failed)) {
    const url = await playableUrl(renderUrl);
    if (!url)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "ไม่พบวิดีโอต้นฉบับ",
      });
    const productVideoOverlays = await Promise.all(
      bRolls.map(async overlay => {
        if (bRollIdSchema.safeParse(overlay.videoId).success)
          return {
            ...overlay,
            ...(await resolveBRoll(owner, overlay.videoId)),
          };
        if (!run.productId) throw new TRPCError({ code: "FORBIDDEN" });
        const [video] = await getDb()
          .select()
          .from(videos)
          .where(
            and(
              eq(videos.id, overlay.videoId),
              eq(videos.userId, owner.userId),
              eq(videos.tenantId, owner.tenantId),
              eq(videos.productId, run.productId)
            )
          )
          .limit(1);
        const url = video && (await generateSignedUrl(video.storageKey));
        if (!url) throw new TRPCError({ code: "NOT_FOUND" });
        return { ...overlay, url };
      })
    );
    await submitStagedRemotionFinalRender({
      ...owner,
      runId: project,
      requestedByUserId: auth.userId,
      planRevision: 1,
      renderAttempt: Number(job?.attempt?.match(/:a(\d+)$/)?.[1] ?? 0) + 1,
      publicUrl: submit.publicUrl,
      completedMaster: true,
      videoClipUrls: [url],
      shots,
      includeAudio: false,
      subtitlePresetId: "no_subtitle_style",
      silenceTrimEnabled: false,
      productVideoOverlays,
      storyAnimations,
    }).catch(() => {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "ส่งออกไม่ได้ ตรวจช่วงเวลาช็อต ไฟล์ และเครดิต",
      });
    });
  }
  return {
    digest,
    ready,
    active,
    failed: !!failed,
    completed,
    hasLayers,
    download: completed ? await playableUrl(asset) : null,
    shots: shots.map(s => ({
      ...s,
      storyAnimation: saved[s.shotId]?.animation,
    })),
    productVideoOverlays: bRolls,
  };
}
