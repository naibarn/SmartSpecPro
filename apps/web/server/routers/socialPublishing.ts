/**
 * Social Publishing tRPC router.
 *
 * Draft creation, immediate publishing, scheduling, cancellation, and history.
 */

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { getTenantFeatureFlag } from "../services/featureFlags";
import { recommendFacebookPageScheduledAt } from "../services/facebookPageSchedule";
import {
  cancelScheduledPublishingPost,
  createPublishingDraft,
  getPublishingHistorySummary,
  listPublishingCalendarPosts,
  listPublishingCalendarPages,
  listPublishingHistoryPages,
  listPublishingPages,
  listPublishingPosts,
  publishPublishingPostNow,
  schedulePublishingPost,
} from "../services/socialPublishingService";
import { resolveTenantIdVarchar } from "../services/tenantContext";

const socialPublishingProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const tenantId = resolveTenantIdVarchar(ctx.tenantId, ctx.user.currentTenantId);
  if (!tenantId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Tenant context is required",
    });
  }

  const enabled = await getTenantFeatureFlag("META_CHANNELS_ENABLED", tenantId);
  if (!enabled) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Meta Channels are disabled for this tenant",
    });
  }

  return next({
    ctx: {
      ...ctx,
      tenantId,
    },
  });
});

const publishingStatusSchema = z.enum(["draft", "scheduled", "publishing", "reconciling", "needs_action", "manual_handoff", "published", "failed"]);

export const socialPublishingRouter = router({
  listPages: socialPublishingProcedure.query(async ({ ctx }) => {
    return listPublishingPages(ctx.tenantId, ctx.user.id);
  }),

  listCalendarPages: socialPublishingProcedure.query(async ({ ctx }) => {
    return listPublishingCalendarPages(ctx.tenantId, ctx.user.id);
  }),

  recommendFacebookSchedule: socialPublishingProcedure
    .input(z.object({
      pageId: z.number().int().positive(),
      requestedAt: z.string().datetime(),
    }))
    .query(async ({ ctx, input }) => {
      const page = (await listPublishingPages(ctx.tenantId, ctx.user.id))
        .find(candidate => candidate.id === input.pageId && candidate.provider === "meta");
      if (!page) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Facebook Page not found" });
      }
      const recommendation = await recommendFacebookPageScheduledAt(
        getDb(),
        { tenantId: ctx.tenantId, pageId: input.pageId, requestedAt: new Date(input.requestedAt) },
      );
      return {
        pageId: input.pageId,
        requestedAt: input.requestedAt,
        suggestedAt: recommendation.suggestedAt.toISOString(),
        minimumAt: recommendation.minimumAt.toISOString(),
        latestScheduledAt: recommendation.latestScheduledAt?.toISOString() ?? null,
        minGapMinutes: Math.floor(recommendation.gapMs / 60_000),
      };
    }),

  listHistoryPages: socialPublishingProcedure.query(async ({ ctx }) => {
    return listPublishingHistoryPages(ctx.tenantId, ctx.user.id);
  }),

  historySummary: socialPublishingProcedure
    .input(z.object({
      pageId: z.number().int().positive().optional(),
      dateFrom: z.string(),
      dateTo: z.string(),
      timezone: z.string().min(1).max(100).default("Asia/Bangkok"),
    }))
    .query(async ({ ctx, input }) => getPublishingHistorySummary({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      pageId: input.pageId,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      timezone: input.timezone,
    })),

  createDraft: socialPublishingProcedure
    .input(z.object({
      pageId: z.number().int().positive(),
      targetPlatform: z.enum(["facebook", "instagram", "threads"]).default("facebook"),
      contentText: z.string().trim().max(2000).optional().nullable(),
      contentLink: z.string().url().optional().nullable(),
      mediaRefs: z.array(z.string().trim().url()).max(10).optional(),
      complianceProductRef: z.string().trim().min(1).max(64).optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      return createPublishingDraft({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
        targetPlatform: input.targetPlatform,
        contentText: input.contentText ?? null,
        contentLink: input.contentLink ?? null,
        mediaRefs: input.mediaRefs ?? null,
        complianceProductRef: input.complianceProductRef ?? null,
      });
    }),

  publishNow: socialPublishingProcedure
    .input(z.object({ postId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      return publishPublishingPostNow({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        postId: input.postId,
      });
    }),

  schedulePost: socialPublishingProcedure
    .input(z.object({
      postId: z.number().int().positive(),
      scheduledAt: z.string().datetime(),
    }))
    .mutation(async ({ ctx, input }) => {
      return schedulePublishingPost({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        postId: input.postId,
        scheduledAt: input.scheduledAt,
      });
    }),

  listPosts: socialPublishingProcedure
    .input(z.object({
      pageId: z.number().int().positive().optional(),
      status: publishingStatusSchema.optional(),
      cursor: z.string().optional().nullable(),
      limit: z.number().int().min(1).max(50).default(20),
    }))
    .query(async ({ ctx, input }) => {
      return listPublishingPosts({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
        status: input.status,
        cursor: input.cursor,
        limit: input.limit,
      });
    }),

  listCalendarPosts: socialPublishingProcedure
    .input(z.object({
      pageId: z.number().int().positive().optional(),
      autoReviewOnly: z.boolean().optional(),
      from: z.string().datetime(),
      to: z.string().datetime(),
    }))
    .query(async ({ ctx, input }) => listPublishingCalendarPosts({
      tenantId: ctx.tenantId,
      userId: ctx.user.id,
      pageId: input.pageId,
      autoReviewOnly: input.autoReviewOnly,
      from: new Date(input.from),
      to: new Date(input.to),
    })),

  cancelScheduledPost: socialPublishingProcedure
    .input(z.object({ postId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      return cancelScheduledPublishingPost({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        postId: input.postId,
      });
    }),
});
