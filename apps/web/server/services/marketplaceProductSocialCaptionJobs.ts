import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { workerJobs } from "../../drizzle/schema";
import { getDb } from "../db";
import { getAppRuntimeConfig } from "./appRuntimeConfig";
import { createControlPlaneJob } from "./jobControlPlaneGateway";
import { getMarketplaceProductWithAccess } from "./marketplaceProductService";
import { generateMarketplaceSocialCaption } from "./marketplaceAutoReviewSocialCaptionSkillRunner";

export const MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE =
  "marketplace.product_caption_variants";
export const MARKETPLACE_PRODUCT_CAPTION_CONTRACT_VERSION = "feature-186-v1";

export const marketplaceProductCaptionJobInputSchema = z
  .object({
    productId: z.string().trim().min(1).max(64),
    requestIdempotencyKey: z.string().trim().uuid(),
    productSnapshotHash: z.string().trim().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

const captionVariants = [
  {
    key: "product_highlights",
    title: "เน้นข้อมูลสินค้า",
    storyAngle: "desire_driven_story" as const,
    captionAngle:
      "เล่าจุดที่น่าสนใจของสินค้าจากชื่อและรายละเอียดที่ให้มา เปิดด้วยประโยคชวนอ่าน แล้วปิดด้วยคำชวนดูสินค้าอย่างสุภาพ ห้ามเติมคุณสมบัติที่ไม่มีหลักฐานหรือกล่าวว่าผู้เขียนเคยใช้ ทดลอง หรือแนะนำสินค้า",
  },
  {
    key: "daily_lifestyle",
    title: "เชื่อมกับชีวิตประจำวัน",
    storyAngle: "lifestyle_daily_story" as const,
    captionAngle:
      "เชื่อมสินค้ากับสถานการณ์ในชีวิตประจำวันของกลุ่มเป้าหมาย โดยไม่กล่าวว่าผู้เขียนเคยใช้หรือทดลองสินค้า และห้ามแต่งผลลัพธ์การใช้งาน",
  },
  {
    key: "conversational_discovery",
    title: "ชวนคุยแบบเป็นกันเอง",
    storyAngle: "conversational_discovery" as const,
    captionAngle:
      "เริ่มด้วยคำถามหรือข้อสังเกตที่เกี่ยวข้องกับหมวดสินค้า แล้วแนะนำข้อมูลสินค้าอย่างเป็นกันเอง ไม่เร่งขาย ไม่อ้างเกินข้อมูล และไม่กล่าวว่าผู้เขียนเคยใช้ ทดลอง หรือแนะนำสินค้า",
  },
] as const;

type CaptionVariantKey = (typeof captionVariants)[number]["key"];

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

function productFields(bundle: Awaited<ReturnType<typeof getMarketplaceProductWithAccess>>) {
  const product = bundle.product as Record<string, unknown>;
  const image = bundle.images[0] as Record<string, unknown> | undefined;
  return { product, image };
}

function productCaptionSnapshotHash(input: {
  product: Record<string, unknown>;
  image: Record<string, unknown>;
}) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        productId: input.product.id,
        productName: input.product.productName,
        descriptionText: input.product.descriptionText,
        productCategory: input.product.productCategory,
        brand: input.product.brand,
        imageId: input.image.id,
        imageStorageKey: input.image.storageKey,
        imageUrl: input.image.url,
      }),
    )
    .digest("hex");
}

function requireDb() {
  const db = getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Marketplace caption storage is unavailable",
    });
  }
  return db;
}

export async function enqueueMarketplaceProductCaptionVariants(input: {
  productId: string;
  requestIdempotencyKey: string;
  userId: number;
  tenantId: string;
}) {
  const bundle = await getMarketplaceProductWithAccess(input.productId, input);
  const { product, image } = productFields(bundle);
  if (!image || typeof image.url !== "string" || !image.url.trim()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "เพิ่มรูปสินค้าอย่างน้อยหนึ่งรูปก่อนสร้าง Caption",
    });
  }

  const productSnapshotHash = productCaptionSnapshotHash({ product, image });
  const parsed = marketplaceProductCaptionJobInputSchema.parse({
    productId: input.productId,
    requestIdempotencyKey: input.requestIdempotencyKey,
    productSnapshotHash,
  });
  const idempotencyKey = `marketplace-product-caption:${createHash("sha256")
    .update(`${input.tenantId}:${input.userId}:${parsed.productId}:${parsed.requestIdempotencyKey}`)
    .digest("hex")}`;
  const activeDedupeKey = `marketplace-product-caption:${input.userId}:${parsed.productId}`;
  const db = requireDb();
  const [activeJob] = await db
    .select({ id: workerJobs.id, inputJson: workerJobs.inputJson })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId),
        eq(workerJobs.jobType, MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE),
        eq(workerJobs.activeDedupeKey, activeDedupeKey),
        sql`${workerJobs.status} IN ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled', 'uploading', 'publishing', 'indexing')`,
      ),
    )
    .limit(1);
  if (activeJob) {
    const activeInput = marketplaceProductCaptionJobInputSchema.safeParse(
      activeJob.inputJson,
    );
    if (
      !activeInput.success ||
      activeInput.data.productId !== parsed.productId ||
      activeInput.data.productSnapshotHash !== parsed.productSnapshotHash
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "งาน Caption ของสินค้านี้กำลังทำงานอยู่ กรุณารอสักครู่",
      });
    }
    return { jobId: activeJob.id, created: false };
  }

  const job = await createControlPlaneJob({
    context: {
      tenantId: input.tenantId,
      actorType: "user",
      actorId: input.userId,
      authorizationScope: "marketplace-product:caption-variants",
      correlationId: `marketplace-product:${parsed.productId}`,
      idempotencyKey,
    },
    definition: {
      contractVersion: MARKETPLACE_PRODUCT_CAPTION_CONTRACT_VERSION,
      jobType: MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE,
      executionClass: "long",
      priority: 35,
      input: parsed,
      idempotencyKey,
      activeDedupeKey,
      retryPolicy: {
        maxAttempts: 1,
        baseDelayMs: 0,
        maxDelayMs: 0,
        jitter: "bounded",
        deadlineMs: 15 * 60_000,
        allowedErrorClasses: [],
      },
      timeoutPolicy: {
        softTimeoutMs: 10 * 60_000,
        hardTimeoutMs: 15 * 60_000,
      },
      requiredCapabilities: {
        runtime: "node_job_worker",
        operation: "marketplace_product_caption_variants",
        supportsVision: true,
      },
    },
    createOptions: {
      runtimeType: "node_job_worker",
      admissionMode: "durable_queue",
    },
  });

  return { jobId: job.jobId, created: job.created };
}

export async function getMarketplaceProductCaptionJob(input: {
  productId: string;
  jobId?: string;
  userId: number;
  tenantId: string;
}) {
  await getMarketplaceProductWithAccess(input.productId, input);
  const db = requireDb();
  const conditions = [
    eq(workerJobs.tenantId, input.tenantId),
    eq(workerJobs.requestedByUserId, input.userId),
    eq(workerJobs.jobType, MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE),
    sql`${workerJobs.inputJson}->>'productId' = ${input.productId}`,
  ];
  if (input.jobId) conditions.push(eq(workerJobs.id, input.jobId));
  const [job] = await db
    .select({
      id: workerJobs.id,
      status: workerJobs.status,
      progressJson: workerJobs.progressJson,
      outputJson: workerJobs.outputJson,
      errorCode: workerJobs.errorCode,
    })
    .from(workerJobs)
    .where(and(...conditions))
    .orderBy(desc(workerJobs.createdAt))
    .limit(1);
  if (!job) {
    if (!input.jobId) return null;
    throw new TRPCError({ code: "NOT_FOUND", message: "Caption job not found" });
  }

  const progress = record(job.progressJson);
  const output = record(job.outputJson);
  const payload = record(output.output ?? output);
  return {
    jobId: job.id,
    status: job.status,
    progress: Number.isFinite(Number(progress.progress))
      ? Number(progress.progress)
      : null,
    stage: typeof progress.stage === "string" ? progress.stage : null,
    message: typeof progress.message === "string" ? progress.message : null,
    captions: Array.isArray(payload.captions) ? payload.captions : [],
    completedCount: Number(payload.completedCount) || 0,
    totalCount: Number(payload.totalCount) || captionVariants.length,
    errorCode: job.errorCode,
  };
}

export async function executeMarketplaceProductCaptionVariants(input: {
  productId: string;
  requestIdempotencyKey: string;
  productSnapshotHash: string;
  jobId: string;
  userId: number;
  tenantId: string;
  reportProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
}) {
  const bundle = await getMarketplaceProductWithAccess(input.productId, input);
  const { product, image } = productFields(bundle);
  if (!image || typeof image.url !== "string" || !image.url.trim()) {
    throw new Error("MARKETPLACE_PRODUCT_IMAGE_REQUIRED");
  }
  if (
    productCaptionSnapshotHash({ product, image }) !== input.productSnapshotHash
  ) {
    throw new Error("MARKETPLACE_PRODUCT_CHANGED_BEFORE_CAPTION_GENERATION");
  }

  const runtime = await getAppRuntimeConfig();
  const productName = String(product.productName ?? "").trim();
  if (!productName) throw new Error("MARKETPLACE_PRODUCT_NAME_REQUIRED");
  const description = String(product.descriptionText ?? "").trim();
  const specs = {
    ...(typeof product.brand === "string" && product.brand.trim()
      ? { brand: product.brand.trim() }
      : {}),
    ...(typeof product.productCategory === "string" && product.productCategory.trim()
      ? { category: product.productCategory.trim() }
      : {}),
  };

  const captions: Array<{
    key: CaptionVariantKey;
    title: string;
    status: "completed" | "failed";
    caption: string;
    hashtags: string[];
    errorCode?: string;
  }> = [];

  for (const [index, variant] of captionVariants.entries()) {
    await input.reportProgress?.({
      progress: Math.round((index / captionVariants.length) * 100),
      stage: `caption_${variant.key}`,
      message: `กำลังสร้าง Caption ชุดที่ ${index + 1}/${captionVariants.length}`,
    });
    try {
      const generated = await generateMarketplaceSocialCaption({
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: runtime.publicUrl,
        runId: input.jobId,
        requestIdempotencyKey: `${input.requestIdempotencyKey}:${variant.key}`,
        language: "th",
        platform: "Facebook",
        writingMode: "short_social",
        includeReelOverlayCopy: false,
        storyAngle: variant.storyAngle,
        captionAngle: variant.captionAngle,
        hashtagCount: 5,
        captionsToAvoid: captions
          .filter(caption => caption.status === "completed")
          .map(caption => caption.caption)
          .slice(0, 3),
        contentContext: {
          contentMode: "product_review",
          targetAudience: "ผู้ใช้ Facebook ที่สนใจสินค้าประเภทนี้",
        },
        product: {
          productName,
          description,
          specs,
        },
        source: {
          type: "product",
          label: "ภาพสินค้าหลัก",
          imageUrl: image.url,
        },
        onProgress: async progress => {
          await input.reportProgress?.({
            progress: Math.round(
              ((index + progress.progress / 100) / captionVariants.length) *
                95,
            ),
            stage: `caption_${variant.key}`,
            message: `กำลังสร้าง Caption ชุดที่ ${index + 1}/${captionVariants.length}`,
          });
        },
      });
      captions.push({
        key: variant.key,
        title: variant.title,
        status: "completed",
        caption: generated.caption,
        hashtags: generated.hashtags,
      });
    } catch (error) {
      const rawCode = error instanceof Error ? error.message : "";
      const errorCode = /^[A-Z0-9_:-]{1,160}$/.test(rawCode)
        ? rawCode
        : "SOCIAL_CAPTION_GENERATION_FAILED";
      captions.push({
        key: variant.key,
        title: variant.title,
        status: "failed",
        caption: "",
        hashtags: [],
        errorCode,
      });
    }
  }

  const completedCount = captions.filter(
    caption => caption.status === "completed",
  ).length;
  if (completedCount === 0) {
    throw new Error("MARKETPLACE_PRODUCT_CAPTION_GENERATION_FAILED");
  }
  await input.reportProgress?.({
    progress: 100,
    stage: "captions_completed",
    message: `สร้าง Caption เสร็จ ${completedCount}/${captionVariants.length} ชุด`,
  });
  return {
    output: {
      status: completedCount === captionVariants.length ? "completed" : "partial",
      captions,
      completedCount,
      totalCount: captionVariants.length,
    },
  };
}
