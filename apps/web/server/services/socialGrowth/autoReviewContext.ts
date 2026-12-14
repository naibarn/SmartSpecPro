import { TRPCError } from "@trpc/server";
import { and, desc, eq, ne } from "drizzle-orm";

import {
  socialGrowthDailyActions,
  socialPageDnaSnapshots,
  verticalDramaSeries,
} from "../../../drizzle/schema";
import {
  socialGrowthAutoReviewContextSchema,
  type SocialGrowthAutoReviewContext,
} from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { getSocialGrowthPage } from "../socialGrowthService";
import { listSocialGrowthProductOpportunities } from "./productIntelligence";
import { listDramaSeriesCharactersForPicker } from "../verticalDramaExtensionReadService";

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
  allowRecommended?: boolean;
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
  const stateCanLoadOptions = ["accepted", "overridden"].includes(action.state) ||
    (input.allowRecommended === true && action.state === "recommended");
  if (action.actionType !== "create_content" || !stateCanLoadOptions) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This Social Growth item is not available for Auto Review.",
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
  if (!["try_new_product", "rotate_content_angle"].includes(product.recommendation)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This product is not currently recommended for new Auto Review work on the selected Page.",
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
  const boundSeries = await db
    .select({
      id: verticalDramaSeries.id,
      title: verticalDramaSeries.title,
      genre: verticalDramaSeries.genre,
      tone: verticalDramaSeries.tone,
    })
    .from(verticalDramaSeries)
    .where(and(
      eq(verticalDramaSeries.tenantId, input.tenantId),
      eq(verticalDramaSeries.userId, input.userId),
      eq(verticalDramaSeries.autoReviewFacebookPageId, action.pageId),
      ne(verticalDramaSeries.status, "archived"),
    ))
    .orderBy(desc(verticalDramaSeries.updatedAt))
    .limit(30);
  const requestedSeries = Array.isArray(content.seriesPreferences)
    ? content.seriesPreferences.filter((value): value is string => typeof value === "string")
    : [];
  const channelSeriesRow = boundSeries.find(series =>
    requestedSeries.some(preference => preference.trim().toLocaleLowerCase() === series.title.trim().toLocaleLowerCase())
  ) ?? boundSeries[0];
  const channelSeries = channelSeriesRow
    ? await listDramaSeriesCharactersForPicker(
        { userId: input.userId, tenantId: input.tenantId },
        { seriesId: String(channelSeriesRow.id) },
      )
    : null;
  if (content.contentObjective === "coverage_gap") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A coverage gap needs a matching product before Auto Review can start." });
  }
  const autoReviewContentMode = ["product_review", "tips_knowledge_commerce", "visual_entertainment"].includes(String(content.autoReviewContentMode))
    ? content.autoReviewContentMode
    : "product_review";
  const rawAutoReviewTone = ["warm_honest", "funny_light", "irritated_problem", "energetic_excited", "empathetic_soft", "expert_confident", "straight_serious", "product_sales_direct"].includes(String(content.autoReviewTone))
    ? content.autoReviewTone
    : "warm_honest";
  const autoReviewTone = autoReviewContentMode === "visual_entertainment" && rawAutoReviewTone === "product_sales_direct"
    ? "warm_honest"
    : rawAutoReviewTone;
  const direction = {
    angle: optionalText(content.contentAngle, 240),
    contentMode: optionalText(content.contentMode, 64),
    emotionalTone: optionalText(content.emotionalTone, 64),
    autoReviewContentMode,
    autoReviewTone,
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
    channelSeries: channelSeriesRow && channelSeries ? {
      seriesId: String(channelSeriesRow.id),
      title: channelSeriesRow.title,
      genre: channelSeriesRow.genre,
      tone: channelSeriesRow.tone,
      characters: channelSeries.characters.slice(0, 100).map(character => ({
        characterId: character.characterId,
        name: character.name,
        role: character.role,
        narrativeRole: character.narrativeRole,
        occupation: character.occupation,
        description: character.description,
        ageRange: character.ageRange,
        portraitUrl: character.portraitUrl,
        portraitAssetId: character.portraitAssetId,
      })),
    } : null,
    pageStrategy:
      page.growthStrategy?.origin === "user_edited"
        ? page.growthStrategy.strategy
        : undefined,
  });
}
