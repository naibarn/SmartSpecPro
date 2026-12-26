import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure, router } from "../_core/trpc";
import { getTenantFeatureFlag } from "../services/featureFlags";
import {
  getSocialGrowthOverview,
  getSocialGrowthPage,
  refreshSocialPageDna,
  saveSocialGrowthStrategy,
} from "../services/socialGrowthService";
import {
  createSocialGrowthCompanionHandoff,
  completeSocialGrowthPageKeywordResearch,
  linkMarketplaceKeywordDiscovery,
  listSocialGrowthKeywordEvidence,
  listSocialGrowthPageKeywordHypotheses,
  listSocialGrowthProductOpportunities,
  listSocialGrowthTrackedProductKeywords,
  researchSocialGrowthProductKeywords,
  startSocialGrowthPageKeywordResearch,
  saveSocialGrowthTrackedProductKeywords,
  setSocialGrowthProductControl,
  setSocialGrowthTrackedProductKeywordState,
} from "../services/socialGrowth/productIntelligence";
import {
  generateSocialGrowthDailyPlan,
  getLatestSocialGrowthDailyPlan,
  linkSocialGrowthPreparedAutoReviewRun,
  updateSocialGrowthDailyAction,
} from "../services/socialGrowth/dailyPlanning";
import {
  approveSocialGrowthDailyPlanDay,
  getSocialGrowthAutomationSettings,
  saveSocialGrowthAutomationSettings,
  startSocialGrowthDailyPlanAutoReviews,
} from "../services/socialGrowth/automation";
import { resolveSocialGrowthAutoReviewContext } from "../services/socialGrowth/autoReviewContext";
import { resolveTenantIdVarchar } from "../services/tenantContext";
import {
  socialGrowthCreateCompanionHandoffSchema,
  socialGrowthDailyPlanRequestSchema,
  socialGrowthApproveDailyPlanDaySchema,
  socialGrowthDailyPlanDayApprovalResultSchema,
  socialGrowthAutomationSettingsSchema,
  socialGrowthResearchKeywordsSchema,
  socialGrowthPageKeywordResearchSchema,
  socialGrowthCompletePageKeywordResearchSchema,
  socialGrowthSaveTrackedProductKeywordsSchema,
  socialGrowthSetProductControlSchema,
  socialGrowthSetTrackedProductKeywordStateSchema,
  socialGrowthStrategySchema,
  socialGrowthUpdateDailyActionSchema,
} from "../../shared/socialGrowth";

const socialGrowthProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const tenantId = resolveTenantIdVarchar(
    ctx.tenantId,
    ctx.user.currentTenantId
  );
  if (!tenantId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Tenant context is required",
    });
  }
  if (!(await getTenantFeatureFlag("META_CHANNELS_ENABLED", tenantId))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Meta Channels are disabled for this tenant",
    });
  }
  return next({ ctx: { ...ctx, tenantId } });
});

const pageInput = z.object({ pageId: z.number().int().positive() });

export const socialGrowthRouter = router({
  overview: socialGrowthProcedure.query(({ ctx }) =>
    getSocialGrowthOverview(ctx.tenantId, ctx.user.id)
  ),

  page: socialGrowthProcedure.input(pageInput).query(({ ctx, input }) =>
    getSocialGrowthPage({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      pageId: input.pageId,
    })
  ),

  productOpportunities: socialGrowthProcedure
    .input(pageInput)
    .query(({ ctx, input }) =>
      listSocialGrowthProductOpportunities({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
      })
    ),

  dailyPlan: socialGrowthProcedure.input(pageInput).query(({ ctx, input }) =>
    getLatestSocialGrowthDailyPlan({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      pageId: input.pageId,
    })
  ),

  automationSettings: socialGrowthProcedure
    .input(pageInput)
    .query(({ ctx, input }) =>
      getSocialGrowthAutomationSettings({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
      })
    ),

  saveAutomationSettings: socialGrowthProcedure
    .input(socialGrowthAutomationSettingsSchema)
    .mutation(({ ctx, input }) =>
      saveSocialGrowthAutomationSettings({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  generateDailyPlan: socialGrowthProcedure
    .input(socialGrowthDailyPlanRequestSchema)
    .mutation(({ ctx, input }) =>
      generateSocialGrowthDailyPlan({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  approveDailyPlanDay: socialGrowthProcedure
    .input(socialGrowthApproveDailyPlanDaySchema)
    .output(socialGrowthDailyPlanDayApprovalResultSchema)
    .mutation(({ ctx, input }) =>
      approveSocialGrowthDailyPlanDay({ tenantId: ctx.tenantId, userId: ctx.user.id, ...input })
    ),

  startDailyPlanAutoReviews: socialGrowthProcedure
    .input(z.object({
      pageId: z.number().int().positive(),
      planId: z.string().uuid(),
      actionIds: z.array(z.string().uuid()).min(1).max(30).refine(
        actionIds => new Set(actionIds).size === actionIds.length,
        "Selected action IDs must be unique",
      ),
    }))
    .mutation(({ ctx, input }) =>
      startSocialGrowthDailyPlanAutoReviews({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  updateDailyAction: socialGrowthProcedure
    .input(socialGrowthUpdateDailyActionSchema)
    .mutation(({ ctx, input }) =>
      updateSocialGrowthDailyAction({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  autoReviewContext: socialGrowthProcedure
    .input(z.object({
      dailyActionId: z.string().uuid(),
      productId: z.string().trim().min(1).max(64),
    }))
    .query(({ ctx, input }) =>
      resolveSocialGrowthAutoReviewContext({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        allowRecommended: true,
        ...input,
      })
    ),

  linkPreparedAutoReviewRun: socialGrowthProcedure
    .input(z.object({
      dailyActionId: z.string().uuid(),
      requestId: z.string().uuid(),
      autoReviewRunId: z.string().trim().min(1).max(64),
    }))
    .mutation(({ ctx, input }) =>
      linkSocialGrowthPreparedAutoReviewRun({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  setProductControl: socialGrowthProcedure
    .input(socialGrowthSetProductControlSchema)
    .mutation(({ ctx, input }) =>
      setSocialGrowthProductControl({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  keywordEvidence: socialGrowthProcedure
    .input(
      pageInput.extend({
        productId: z.string().trim().min(1).max(64).nullable().optional(),
      })
    )
    .query(({ ctx, input }) =>
      listSocialGrowthKeywordEvidence({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
        productId: input.productId,
      })
    ),

  pageKeywordHypotheses: socialGrowthProcedure
    .input(pageInput)
    .query(({ ctx, input }) =>
      listSocialGrowthPageKeywordHypotheses({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
      })
    ),

  trackedProductKeywords: socialGrowthProcedure
    .input(
      pageInput.extend({ productId: z.string().trim().min(1).max(64) })
    )
    .query(({ ctx, input }) =>
      listSocialGrowthTrackedProductKeywords({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  saveTrackedProductKeywords: socialGrowthProcedure
    .input(socialGrowthSaveTrackedProductKeywordsSchema)
    .mutation(({ ctx, input }) =>
      saveSocialGrowthTrackedProductKeywords({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  setTrackedProductKeywordState: socialGrowthProcedure
    .input(socialGrowthSetTrackedProductKeywordStateSchema)
    .mutation(({ ctx, input }) =>
      setSocialGrowthTrackedProductKeywordState({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  researchProductKeywords: socialGrowthProcedure
    .input(socialGrowthResearchKeywordsSchema)
    .mutation(({ ctx, input }) =>
      researchSocialGrowthProductKeywords({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  generatePageKeywordRecommendations: socialGrowthProcedure
    .input(socialGrowthPageKeywordResearchSchema)
    .mutation(({ ctx, input }) =>
      startSocialGrowthPageKeywordResearch({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  completePageKeywordRecommendations: socialGrowthProcedure
    .input(socialGrowthCompletePageKeywordResearchSchema)
    .mutation(({ ctx, input }) =>
      completeSocialGrowthPageKeywordResearch({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  linkMarketplaceKeywordDiscovery: socialGrowthProcedure
    .input(
      pageInput.extend({
        productId: z.string().trim().min(1).max(64),
        discoveryId: z.string().trim().min(1).max(64),
      })
    )
    .mutation(({ ctx, input }) =>
      linkMarketplaceKeywordDiscovery({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  createCompanionHandoff: socialGrowthProcedure
    .input(socialGrowthCreateCompanionHandoffSchema)
    .mutation(({ ctx, input }) =>
      createSocialGrowthCompanionHandoff({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  refreshDna: socialGrowthProcedure
    .input(pageInput)
    .mutation(({ ctx, input }) =>
      refreshSocialPageDna({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
      })
    ),

  saveStrategy: socialGrowthProcedure
    .input(
      pageInput.extend({
        expectedVersion: z.number().int().nonnegative().nullable(),
        strategy: socialGrowthStrategySchema,
      })
    )
    .mutation(({ ctx, input }) =>
      saveSocialGrowthStrategy({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
        expectedVersion: input.expectedVersion,
        strategy: input.strategy,
      })
    ),
});
