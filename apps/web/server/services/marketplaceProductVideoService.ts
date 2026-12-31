import { and, asc, count, eq, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { marketplaceProductVideos } from "../../drizzle/schema";
import { getDb } from "../db";
import { storageDelete } from "../storage";
import { generateSignedUrl } from "./mediaAssetService";
import { getMarketplaceProductWithAccess } from "./marketplaceProductService";

export const MARKETPLACE_PRODUCT_VIDEO_LIMIT = 12;
export const MARKETPLACE_PRODUCT_VIDEO_MAX_DURATION_MS = 30_000;

export async function assertMarketplaceProductVideoAccess(
  productId: string,
  auth: { userId: number; tenantId?: string },
) {
  await getMarketplaceProductWithAccess(productId, auth);
}

export async function listMarketplaceProductVideos(
  productId: string,
  auth: { userId: number; tenantId?: string },
) {
  await assertMarketplaceProductVideoAccess(productId, auth);
  const rows = await getDb().select().from(marketplaceProductVideos).where(and(
    eq(marketplaceProductVideos.productId, productId),
    eq(marketplaceProductVideos.userId, auth.userId),
  )).orderBy(asc(marketplaceProductVideos.createdAt));
  return Promise.all(rows.map(async row => ({
    id: row.id,
    fileName: row.fileName,
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
    url: await generateSignedUrl(row.storageKey, 900),
  })));
}

export async function resolveMarketplaceProductVideoForUse(
  videoId: string,
  productId: string,
  auth: { userId: number; tenantId?: string },
) {
  await assertMarketplaceProductVideoAccess(productId, auth);
  const [row] = await getDb().select().from(marketplaceProductVideos).where(and(
    eq(marketplaceProductVideos.id, videoId),
    eq(marketplaceProductVideos.productId, productId),
    eq(marketplaceProductVideos.userId, auth.userId),
  )).limit(1);
  if (!row || (row.tenantId && auth.tenantId && row.tenantId !== auth.tenantId)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Product preview video not found" });
  }
  return {
    id: row.id,
    fileName: row.fileName,
    durationMs: row.durationMs,
    url: await generateSignedUrl(row.storageKey, 900),
  };
}

export async function createMarketplaceProductVideo(input: {
  id: string;
  productId: string;
  userId: number;
  tenantId?: string;
  storageKey: string;
  fileName: string;
  durationMs: number;
  sizeBytes: number;
}) {
  if (input.durationMs <= 0 || input.durationMs > MARKETPLACE_PRODUCT_VIDEO_MAX_DURATION_MS) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Product video must be 30 seconds or shorter" });
  }
  const db = getDb();
  const [row] = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`marketplace-product-video:${input.productId}:${input.userId}`}))`);
    const [{ value: existingCount }] = await tx.select({ value: count() }).from(marketplaceProductVideos).where(and(
      eq(marketplaceProductVideos.productId, input.productId),
      eq(marketplaceProductVideos.userId, input.userId),
    ));
    if (Number(existingCount) >= MARKETPLACE_PRODUCT_VIDEO_LIMIT) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `You can upload up to ${MARKETPLACE_PRODUCT_VIDEO_LIMIT} product videos` });
    }
    return tx.insert(marketplaceProductVideos).values({
      id: input.id,
      productId: input.productId,
      userId: input.userId,
      tenantId: input.tenantId ?? null,
      storageKey: input.storageKey,
      fileName: input.fileName.slice(0, 255),
      durationMs: input.durationMs,
      sizeBytes: input.sizeBytes,
    }).returning();
  });
  return { id: row.id, fileName: row.fileName, durationMs: row.durationMs, sizeBytes: row.sizeBytes };
}

export async function deleteMarketplaceProductVideo(
  videoId: string,
  auth: { userId: number },
) {
  const db = getDb();
  const [row] = await db.delete(marketplaceProductVideos).where(and(
    eq(marketplaceProductVideos.id, videoId),
    eq(marketplaceProductVideos.userId, auth.userId),
  )).returning({ storageKey: marketplaceProductVideos.storageKey });
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Product video not found" });
  await storageDelete(row.storageKey).catch(() => false);
  return { deleted: true };
}
