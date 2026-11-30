import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

import { marketplaceAutoReviewRuns } from "../../drizzle/schema";
import { getDb } from "../db";

export type MarketplaceAutoReviewDraftFormat = "facebook_reel" | "facebook_photo_post";

export type MarketplaceAutoReviewUnpublishedDraft = {
  schemaVersion: 1;
  format: MarketplaceAutoReviewDraftFormat;
  savedAt: string;
  snapshot: Record<string, unknown>;
  contentDigest: string;
};

export function readMarketplaceAutoReviewUnpublishedDraft(
  metadataValue: unknown,
  format: MarketplaceAutoReviewDraftFormat,
): MarketplaceAutoReviewUnpublishedDraft | null {
  if (!isRecord(metadataValue) || !isRecord(metadataValue.complianceDrafts)) return null;
  const draft = metadataValue.complianceDrafts[format];
  if (!isRecord(draft) || draft.schemaVersion !== 1 || draft.format !== format ||
      typeof draft.savedAt !== "string" || !Number.isFinite(Date.parse(draft.savedAt)) ||
      typeof draft.contentDigest !== "string" || !/^[a-f0-9]{64}$/.test(draft.contentDigest) ||
      !isRecord(draft.snapshot)) return null;
  return {
    schemaVersion: 1,
    format,
    savedAt: draft.savedAt,
    snapshot: draft.snapshot,
    contentDigest: draft.contentDigest,
  };
}

export async function getMarketplaceAutoReviewUnpublishedDraft(input: {
  tenantId: string;
  userId: number;
  runId: string;
  format: MarketplaceAutoReviewDraftFormat;
}) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const [run] = await db.select({ metadataJson: marketplaceAutoReviewRuns.metadataJson })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.id, input.runId),
      eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
      eq(marketplaceAutoReviewRuns.userId, input.userId),
    )).limit(1);
  return run ? readMarketplaceAutoReviewUnpublishedDraft(run.metadataJson, input.format) : null;
}

export async function saveMarketplaceAutoReviewUnpublishedDraft(input: {
  tenantId: string;
  userId: number;
  runId: string;
  format: MarketplaceAutoReviewDraftFormat;
  snapshot: Record<string, unknown>;
  savedAt?: string;
}) {
  const savedAt = input.savedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(savedAt))) throw new Error("AUTO_REVIEW_DRAFT_TIMESTAMP_INVALID");
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");

  const contentDigest = createHash("sha256").update(JSON.stringify(input.snapshot)).digest("hex");
  const draft: MarketplaceAutoReviewUnpublishedDraft = {
    schemaVersion: 1,
    format: input.format,
    savedAt,
    snapshot: input.snapshot,
    contentDigest,
  };
  const [updated] = await db.update(marketplaceAutoReviewRuns).set({
    metadataJson: sql`jsonb_set(
      COALESCE(${marketplaceAutoReviewRuns.metadataJson}, '{}'::jsonb),
      '{complianceDrafts}',
      (CASE
        WHEN jsonb_typeof(${marketplaceAutoReviewRuns.metadataJson}->'complianceDrafts') = 'object'
          THEN ${marketplaceAutoReviewRuns.metadataJson}->'complianceDrafts'
        ELSE '{}'::jsonb
      END) || jsonb_build_object(${input.format}, ${JSON.stringify(draft)}::jsonb),
      true
    )`,
    updatedAt: new Date(savedAt),
  }).where(and(
    eq(marketplaceAutoReviewRuns.id, input.runId),
    eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
    eq(marketplaceAutoReviewRuns.userId, input.userId),
  )).returning({ id: marketplaceAutoReviewRuns.id });
  if (!updated) throw new Error("AUTO_REVIEW_RUN_NOT_FOUND");
  return { runId: updated.id, format: input.format, savedAt };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
