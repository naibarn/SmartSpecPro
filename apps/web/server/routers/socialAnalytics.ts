import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";

import { protectedProcedure, router } from "../_core/trpc";
import { createControlPlaneJob } from "../services/jobControlPlaneGateway";
import { getTenantFeatureFlag } from "../services/featureFlags";
import {
  defaultSocialAnalyticsDateRange,
  getSocialCreativePerformance,
  getSocialAnalyticsDashboard,
  getSocialAnalyticsSyncStatus,
  importSocialAnalyticsCsv,
  listSocialAnalyticsPages,
  previewSocialAnalyticsCsv,
  recordSocialViolationFeedback,
  SOCIAL_ANALYTICS_SYNC_JOB_TYPE,
} from "../services/socialAnalyticsService";
import { resolveTenantIdVarchar } from "../services/tenantContext";

const socialAnalyticsProcedure = protectedProcedure.use(
  async ({ ctx, next }) => {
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
  }
);

const dateSchema = z.string().refine(value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}, "Use a valid YYYY-MM-DD date");

const csvImportInput = z.object({
  pageId: z.number().int().positive(),
  csvText: z.string().min(1).max(5_000_000),
  sourceFileName: z.string().trim().min(1).max(255).optional(),
  originalTimezone: z.string().trim().min(1).max(80).optional(),
});

function assertSyncRange(dateFrom: string, dateTo: string): void {
  const start = Date.parse(`${dateFrom}T00:00:00.000Z`);
  const end = Date.parse(`${dateTo}T00:00:00.000Z`);
  const dayDifference = (end - start) / 86_400_000;
  if (dayDifference < 0 || dayDifference >= 90) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Choose a date range of up to 90 days ending today or earlier",
    });
  }
}

export const socialAnalyticsRouter = router({
  listPages: socialAnalyticsProcedure.query(({ ctx }) =>
    listSocialAnalyticsPages(ctx.tenantId, ctx.user.id)
  ),

  dashboard: socialAnalyticsProcedure
    .input(
      z.object({
        pageId: z.number().int().positive(),
        dateFrom: dateSchema,
        dateTo: dateSchema,
      })
    )
    .query(({ ctx, input }) =>
      getSocialAnalyticsDashboard({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        pageId: input.pageId,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
      })
    ),

  creativePerformance: socialAnalyticsProcedure
    .input(
      z.object({
        pageId: z.number().int().positive(),
        dateFrom: dateSchema,
        dateTo: dateSchema,
      })
    )
    .query(({ ctx, input }) =>
      getSocialCreativePerformance({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  previewCsvImport: socialAnalyticsProcedure
    .input(csvImportInput)
    .mutation(({ ctx, input }) =>
      previewSocialAnalyticsCsv({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  importCsv: socialAnalyticsProcedure
    .input(csvImportInput)
    .mutation(({ ctx, input }) =>
      importSocialAnalyticsCsv({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  recordViolationFeedback: socialAnalyticsProcedure
    .input(
      z.object({
        pageId: z.number().int().positive(),
        socialPostId: z.number().int().positive(),
        source: z.literal("user_evidence"),
        category: z.string().trim().min(1).max(64),
        ruleId: z.string().trim().min(1).max(128).optional(),
        summary: z.string().trim().min(1).max(1000).optional(),
        evidenceRef: z.string().trim().min(1).max(512).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      recordSocialViolationFeedback({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        ...input,
      })
    ),

  requestSync: socialAnalyticsProcedure
    .input(
      z.object({
        pageId: z.number().int().positive(),
        dateFrom: dateSchema.optional(),
        dateTo: dateSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const defaultRange = defaultSocialAnalyticsDateRange();
      const dateFrom = input.dateFrom ?? defaultRange.dateFrom;
      const dateTo = input.dateTo ?? defaultRange.dateTo;
      assertSyncRange(dateFrom, dateTo);
      const pages = await listSocialAnalyticsPages(ctx.tenantId, ctx.user.id);
      const page = pages.find(candidate => candidate.id === input.pageId);
      if (!page)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Social Page not found",
        });
      if (!page.canAnalyze) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: page.missingScopes.length
            ? "Reconnect Meta and grant Insights permissions"
            : "This Meta account needs the Page ANALYZE task",
        });
      }

      const requestId = randomUUID();
      const job = await createControlPlaneJob({
        context: {
          tenantId: ctx.tenantId,
          actorType: "user",
          actorId: ctx.user.id,
          authorizationScope: "social.analytics.sync",
          correlationId: requestId,
          idempotencyKey: `social-analytics:${input.pageId}:${dateFrom}:${dateTo}:${requestId}`,
        },
        definition: {
          contractVersion: "feature-186-v1",
          jobType: SOCIAL_ANALYTICS_SYNC_JOB_TYPE,
          executionClass: "long",
          priority: 50,
          activeDedupeKey: `social-analytics:${input.pageId}:user:${ctx.user.id}`,
          input: {
            tenantId: ctx.tenantId,
            pageId: input.pageId,
            dateFrom,
            dateTo,
          },
          retryPolicy: {
            maxAttempts: 3,
            baseDelayMs: 5_000,
            maxDelayMs: 15 * 60_000,
            jitter: "bounded",
            deadlineMs: 6 * 60 * 60 * 1000,
            allowedErrorClasses: ["retryable", "timeout", "unavailable"],
          },
          timeoutPolicy: {
            softTimeoutMs: 10 * 60_000,
            hardTimeoutMs: 30 * 60_000,
          },
        },
        createOptions: { admissionMode: "durable_queue" },
      });
      return { jobId: job.jobId, status: job.status };
    }),

  syncStatus: socialAnalyticsProcedure
    .input(z.object({ jobId: z.string().uuid() }))
    .query(({ ctx, input }) =>
      getSocialAnalyticsSyncStatus({
        tenantId: ctx.tenantId,
        userId: ctx.user.id,
        jobId: input.jobId,
      })
    ),
});
