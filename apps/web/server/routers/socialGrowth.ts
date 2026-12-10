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
import { resolveTenantIdVarchar } from "../services/tenantContext";
import { socialGrowthStrategySchema } from "../../shared/socialGrowth";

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
