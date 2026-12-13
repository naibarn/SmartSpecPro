import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";

import {
  socialGrowthDailyActions,
  socialPageDnaSnapshots,
} from "../../../drizzle/schema";
import {
  socialGrowthAutoReviewContextSchema,
  type SocialGrowthAutoReviewContext,
} from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { getSocialGrowthPage } from "../socialGrowthService";
import { listSocialGrowthProductOpportunities } from "./productIntelligence";

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function optionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim().slice(0, maxLength);
  return result || null;
}

export async function resolveSocialGrowthAutoReviewContext(input: {
  tenantId: string;
  userId: number;
  dailyActionId: string;
  productId: string;
}): Promise<SocialGrowthAutoReviewContext> {
  const db = getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Social Growth planning storage is unavailable",
    });
  }
  const [action] = await db
    .select()
    .from(socialGrowthDailyActions)
    .where(
      and(
        eq(socialGrowthDailyActions.id, input.dailyActionId),
        eq(socialGrowthDailyActions.tenantId, input.tenantId),
      ),
    )
    .limit(1);
  if (!action) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Social Growth action was not found" });
  }
  if (action.actionType !== "create_content" || !["accepted", "overridden"].includes(action.state)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Accept this Social Growth recommendation before preparing Auto Review content.",
    });
  }
  if (!action.productId || action.productId !== input.productId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "The selected Auto Review product no longer matches this Social Growth action.",
    });
  }

  const [page, opportunities] = await Promise.all([
    getSocialGrowthPage({
      tenantId: input.tenantId,
      userId: input.userId,
      pageId: action.pageId,
    }),
    listSocialGrowthProductOpportunities({
      tenantId: input.tenantId,
      userId: input.userId,
      pageId: action.pageId,
    }),
  ]);
  const product = opportunities.find(item => item.productId === input.productId);
  if (!product) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Marketplace product is unavailable for this Page." });
  }
  if (
    product.control.state === "excluded" ||
    product.control.state === "paused" ||
    product.recommendation === "excluded" ||
    product.recommendation === "paused" ||
    product.recommendation === "continue_existing_work" ||
    product.recommendation === "continue_prepared_content"
  ) {
    throw new TRPCError({
      code: product.control.state === "excluded" || product.control.state === "paused"
        ? "FORBIDDEN"
        : "PRECONDITION_FAILED",
      message: product.control.state === "excluded" || product.control.state === "paused"
        ? "This product is paused or excluded for the Page. Review its Product controls before preparing Auto Review."
        : "Existing production or prepared content already uses this product. Continue that work from the linked action instead of creating another job.",
    });
  }
  if (product.suitability !== "strong_match" || !product.matchingPageTerms?.length) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This product has no verified match to the Page's active hashtags or keywords.",
    });
  }

  const [dnaSnapshot] = await db
    .select({ id: socialPageDnaSnapshots.id, version: socialPageDnaSnapshots.version })
    .from(socialPageDnaSnapshots)
    .where(
      and(
        eq(socialPageDnaSnapshots.tenantId, input.tenantId),
        eq(socialPageDnaSnapshots.pageId, action.pageId),
      ),
    )
    .orderBy(desc(socialPageDnaSnapshots.version))
    .limit(1);
  const content = object(action.recommendedContentJson);
  if (content.contentObjective === "coverage_gap") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A coverage gap needs a matching product before Auto Review can start." });
  }
  const direction = {
    angle: optionalText(content.contentAngle, 240),
    contentMode: optionalText(content.contentMode, 64),
    emotionalTone: optionalText(content.emotionalTone, 64),
    reviewFormat: optionalText(content.reviewFormat, 64),
    storyStructure: optionalText(content.storyStructure, 80),
    characterReferences: Array.isArray(content.characterReferences)
      ? content.characterReferences
          .filter((value): value is string => typeof value === "string")
          .map(value => value.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 30)
      : [],
    seriesPreferences: Array.isArray(content.seriesPreferences)
      ? content.seriesPreferences
          .filter((value): value is string => typeof value === "string")
          .map(value => value.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 30)
      : [],
    characterPreferences: Array.isArray(content.characterPreferences)
      ? content.characterPreferences
          .filter((value): value is string => typeof value === "string")
          .map(value => value.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 30)
      : [],
  };
  const rawObjective = content.contentObjective;
  const contentObjective = [
    "new_product_test",
    "product_angle_rotation",
    "product_free_growth_content",
    "coverage_gap",
    "continue_existing_work",
    "reconcile_existing_work",
  ].includes(String(rawObjective))
    ? rawObjective
    : "coverage_gap";
  const rawKeywords = Array.isArray(content.contentKeywords)
    ? content.contentKeywords
        .filter((value): value is string => typeof value === "string")
        .map(value => value.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const pageDnaSnapshotId = page.dna.version === dnaSnapshot?.version
    ? dnaSnapshot.id
    : null;

  return socialGrowthAutoReviewContextSchema.parse({
    schemaVersion: 1,
    dailyActionId: action.id,
    pageId: action.pageId,
    productId: input.productId,
    pageDnaSnapshotId,
    contentObjective,
    contentKeywords: rawKeywords,
    creativeDirection: direction,
    pageStrategy:
      page.growthStrategy?.origin === "user_edited"
        ? page.growthStrategy.strategy
        : undefined,
  });
}
