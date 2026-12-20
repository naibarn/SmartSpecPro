import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { marketplaceCaptureSessions } from "../../drizzle/schema";
import { imageCandidateSchema, type ImageCandidate } from "@shared/marketplaceCapture";
import { getDb } from "../db";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import { mirrorMarketplaceImageCandidates } from "./marketplaceAssetService";
import { marketplaceOwnerTenantScope } from "./marketplaceTenantScope";
import {
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_CONTRACT_VERSION,
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_TYPE,
} from "./marketplaceCaptureImageMirrorJobContract";

export {
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_CONTRACT_VERSION,
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_TYPE,
};

export const marketplaceCaptureImageMirrorInputSchema = z.object({
  captureId: z.string().trim().min(4).max(80),
  generation: z.string().trim().min(4).max(80),
}).strict();

export type MarketplaceCaptureImageMirrorState = {
  status: "queued" | "processing" | "complete" | "partial" | "failed" | "queue_failed";
  generation: string;
  requested: number;
  attempted?: number;
  mirrored?: number;
  failed?: number;
  totalBytes?: number;
  maxCaptureBytes?: number;
  durationMs?: number;
  jobId?: string;
  errors?: Array<{ candidateIndex: number; host: string | null; code: string; message: string }>;
  queuedAt?: string;
  startedAt?: string;
  finishedAt?: string;
};

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, any>
    : {};
}

export function sanitizeMarketplaceImageMirrorErrorMessage(value: unknown): string {
  return String(value ?? "Image mirroring failed")
    .replace(/https?:\/\/[^\s"'<>]+/gi, (rawUrl) => {
      try {
        const url = new URL(rawUrl);
        return `${url.protocol}//${url.host}${url.pathname}`;
      } catch {
        return "[remote image URL]";
      }
    })
    .replace(/\bauthorization\s*[:=]\s*bearer\s+[^\s,;]+/gi, "Authorization: [redacted]")
    .replace(/\bbearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .slice(0, 240);
}

function mirrorGenerationWhere(captureId: string, userId: number, tenantId: string, generation: string) {
  return and(
    eq(marketplaceCaptureSessions.id, captureId),
    eq(marketplaceCaptureSessions.userId, userId),
    marketplaceOwnerTenantScope(marketplaceCaptureSessions.tenantId, tenantId),
    sql`${marketplaceCaptureSessions.rawPayloadJson}->'marketplaceImageMirror'->>'generation' = ${generation}`,
    sql`${marketplaceCaptureSessions.status} NOT IN ('confirmed', 'discarded')`,
  );
}

export async function mergeMarketplaceCaptureImageMirrorState(input: {
  captureId: string;
  userId: number;
  tenantId: string;
  generation: string;
  state: Partial<MarketplaceCaptureImageMirrorState>;
}) {
  const db = getDb();
  const [updated] = await db.update(marketplaceCaptureSessions)
    .set({
      rawPayloadJson: sql`coalesce(${marketplaceCaptureSessions.rawPayloadJson}, '{}'::jsonb) || jsonb_build_object(
        'marketplaceImageMirror',
        coalesce(${marketplaceCaptureSessions.rawPayloadJson}->'marketplaceImageMirror', '{}'::jsonb) || ${JSON.stringify(input.state)}::jsonb
      )`,
      updatedAt: new Date(),
    })
    .where(mirrorGenerationWhere(input.captureId, input.userId, input.tenantId, input.generation))
    .returning({ id: marketplaceCaptureSessions.id });
  return Boolean(updated);
}

export async function enqueueMarketplaceCaptureImageMirrorJob(input: {
  captureId: string;
  generation: string;
  userId: number;
  tenantId: string;
}) {
  const parsed = marketplaceCaptureImageMirrorInputSchema.parse({
    captureId: input.captureId,
    generation: input.generation,
  });
  const idempotencyKey = `marketplace-capture-image-mirror:${parsed.captureId}:${parsed.generation}`;
  return createControlPlaneJob({
    context: {
      tenantId: input.tenantId,
      actorType: "user",
      actorId: input.userId,
      authorizationScope: "marketplace:capture.image_mirror",
      correlationId: `marketplace-capture:${parsed.captureId}`,
      idempotencyKey,
    },
    definition: {
      contractVersion: MARKETPLACE_CAPTURE_IMAGE_MIRROR_CONTRACT_VERSION,
      jobType: MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_TYPE,
      executionClass: "long",
      input: parsed,
      idempotencyKey,
      activeDedupeKey: idempotencyKey,
      retryPolicy: {
        maxAttempts: 1,
        baseDelayMs: 0,
        maxDelayMs: 0,
        jitter: "bounded",
        deadlineMs: 15 * 60_000,
        allowedErrorClasses: [],
      },
      timeoutPolicy: {
        softTimeoutMs: 5 * 60_000,
        hardTimeoutMs: 10 * 60_000,
      },
      requiredCapabilities: {
        runtime: "node_job_worker",
        operation: "marketplace_capture_image_mirror",
      },
    },
    createOptions: {
      runtimeType: "node_job_worker",
      admissionMode: "durable_queue",
    },
  });
}

export async function executeMarketplaceCaptureImageMirrorJob(input: {
  captureId: string;
  generation: string;
  userId: number;
  tenantId: string;
  jobId: string;
  reportProgress?: (progress: {
    progress: number;
    stage: string;
    attempted: number;
    requested: number;
    mirrored: number;
    failed: number;
    totalBytes: number;
  }) => Promise<void>;
}) {
  const db = getDb();
  const [capture] = await db.select().from(marketplaceCaptureSessions)
    .where(and(
      eq(marketplaceCaptureSessions.id, input.captureId),
      eq(marketplaceCaptureSessions.userId, input.userId),
      marketplaceOwnerTenantScope(marketplaceCaptureSessions.tenantId, input.tenantId),
    ))
    .limit(1);
  if (!capture) throw new Error("MARKETPLACE_CAPTURE_IMAGE_MIRROR_CAPTURE_NOT_FOUND");

  const rawPayload = asRecord(capture.rawPayloadJson);
  const currentState = asRecord(rawPayload.marketplaceImageMirror);
  if (currentState.generation !== input.generation) {
    return { output: { captureId: input.captureId, status: "superseded" } };
  }
  if (["complete", "partial", "failed"].includes(String(currentState.status))) {
    return { output: { captureId: input.captureId, status: currentState.status } };
  }

  const isCurrent = async () => {
    const [row] = await db.select({ id: marketplaceCaptureSessions.id })
      .from(marketplaceCaptureSessions)
      .where(mirrorGenerationWhere(input.captureId, input.userId, input.tenantId, input.generation))
      .limit(1);
    return Boolean(row);
  };

  const started = await mergeMarketplaceCaptureImageMirrorState({
    ...input,
    state: { status: "processing", startedAt: new Date().toISOString() },
  });
  if (!started) return { output: { captureId: input.captureId, status: "superseded" } };
  console.info("[marketplace-capture] image mirror worker started", {
    captureId: input.captureId,
    jobId: input.jobId,
    candidateCount: Array.isArray(capture.imageCandidatesJson) ? capture.imageCandidatesJson.length : 0,
  });

  try {
    const parsedCandidates = z.array(imageCandidateSchema).safeParse(capture.imageCandidatesJson);
    if (!parsedCandidates.success) throw new Error("MARKETPLACE_CAPTURE_IMAGE_CANDIDATES_INVALID");
    const payload = asRecord(capture.rawPayloadJson);
    const marketplace = asRecord(payload.marketplace);
    const shopName = typeof payload.shopName === "string"
      ? payload.shopName
      : typeof payload.shopNameText === "string"
        ? payload.shopNameText
        : typeof asRecord(payload.shop).name === "string"
          ? asRecord(payload.shop).name
          : null;
    const mirrored = await mirrorMarketplaceImageCandidates({
      captureId: input.captureId,
      userId: input.userId,
      tenantId: input.tenantId,
      candidates: parsedCandidates.data,
      productName: String(payload.productName ?? capture.pageTitle ?? ""),
      productDescription: String(payload.descriptionText ?? ""),
      platform: capture.platform,
      sourceUrl: capture.sourceUrl,
      externalShopId: capture.externalShopId,
      externalProductId: capture.externalProductId,
      shopName: shopName ?? (typeof marketplace.shopName === "string" ? marketplace.shopName : null),
      isCurrent,
      onProgress: async (progress) => {
        if (!(await isCurrent())) return;
        await mergeMarketplaceCaptureImageMirrorState({
          ...input,
          state: {
            status: "processing",
            attempted: progress.attempted,
            mirrored: progress.mirrored,
            failed: progress.failed,
            totalBytes: progress.totalBytes,
          },
        });
        await input.reportProgress?.({
          progress: parsedCandidates.data.length > 0
            ? Math.min(95, Math.round(5 + (progress.attempted / parsedCandidates.data.length) * 90))
            : 95,
          stage: "marketplace_capture_image_mirror",
          attempted: progress.attempted,
          requested: progress.requested,
          mirrored: progress.mirrored,
          failed: progress.failed,
          totalBytes: progress.totalBytes,
        });
      },
    });
    if (mirrored.summary.superseded || !(await isCurrent())) {
      console.info("[marketplace-capture] image mirror worker superseded", {
        captureId: input.captureId,
        jobId: input.jobId,
        ...mirrored.summary,
      });
      return { output: { captureId: input.captureId, status: "superseded" } };
    }

    const mirroredBySourceUrl = new Map(mirrored.imageCandidates.map((candidate) => [
      String(candidate.metadata?.originalSourceUrl ?? ""),
      candidate,
    ] as const));
    const imageCandidates: ImageCandidate[] = parsedCandidates.data.map((candidate) => {
      const mirroredCandidate = mirroredBySourceUrl.get(candidate.url);
      return mirroredCandidate
        ? {
          ...candidate,
          url: mirroredCandidate.url,
          source: mirroredCandidate.source,
          metadata: { ...candidate.metadata, ...mirroredCandidate.metadata },
        }
        : candidate;
    });
    const state: MarketplaceCaptureImageMirrorState = {
      status: mirrored.errors.length > 0 ? "partial" : "complete",
      generation: input.generation,
      requested: parsedCandidates.data.length,
      attempted: mirrored.summary.attempted,
      mirrored: mirrored.imageCandidates.length,
      failed: mirrored.errors.length,
      totalBytes: mirrored.summary.totalBytes,
      maxCaptureBytes: mirrored.summary.maxCaptureBytes,
      durationMs: mirrored.summary.durationMs,
      jobId: input.jobId,
      errors: mirrored.errors.slice(0, 20),
      finishedAt: new Date().toISOString(),
    };
    const [updated] = await db.update(marketplaceCaptureSessions)
      .set({
        imageCandidatesJson: imageCandidates,
        rawPayloadJson: sql`coalesce(${marketplaceCaptureSessions.rawPayloadJson}, '{}'::jsonb) || jsonb_build_object(
          'marketplaceImageMirror',
          coalesce(${marketplaceCaptureSessions.rawPayloadJson}->'marketplaceImageMirror', '{}'::jsonb) || ${JSON.stringify(state)}::jsonb
        )`,
        updatedAt: new Date(),
      })
      .where(mirrorGenerationWhere(input.captureId, input.userId, input.tenantId, input.generation))
      .returning({ id: marketplaceCaptureSessions.id });
    if (!updated) return { output: { captureId: input.captureId, status: "superseded" } };
    console.info("[marketplace-capture] image mirror worker completed", {
      captureId: input.captureId,
      jobId: input.jobId,
      ...mirrored.summary,
      status: state.status,
    });
    return {
      output: {
        captureId: input.captureId,
        status: state.status,
        requested: state.requested,
        mirrored: state.mirrored,
        failed: state.failed,
      },
    };
  } catch (error: any) {
    const code = String(error?.code ?? "image_mirror_failed").slice(0, 80);
    const message = sanitizeMarketplaceImageMirrorErrorMessage(error?.message ?? error);
    await mergeMarketplaceCaptureImageMirrorState({
      ...input,
      state: {
        status: "failed",
        jobId: input.jobId,
        failed: Number(currentState.requested ?? 0),
        errors: [{ candidateIndex: -1, host: null, code, message }],
        finishedAt: new Date().toISOString(),
      },
    }).catch((persistError: any) => {
      console.error("[marketplace-capture] image mirror failure state persistence failed", {
        captureId: input.captureId,
        jobId: input.jobId,
        code: String(persistError?.code ?? "database_error").slice(0, 80),
        message: sanitizeMarketplaceImageMirrorErrorMessage(persistError?.message ?? persistError),
      });
    });
    console.error("[marketplace-capture] image mirror worker failed", {
      captureId: input.captureId,
      jobId: input.jobId,
      code,
      message,
    });
    throw error;
  }
}
