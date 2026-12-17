import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";

import {
  apiAuditEvents,
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
  socialGrowthDailyActionEvents,
  socialGrowthDailyActions,
  socialGrowthDailyPlans,
  socialGrowthAutomationSettings,
  socialGrowthKeywordEvidence,
  socialGrowthTrackedProductKeywords,
  socialPosts,
  workerJobs,
} from "../../../drizzle/schema";
import type {
  SocialGrowthDailyAction,
  SocialGrowthDailyActionDecision,
  SocialGrowthDailyPlan,
} from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { listSocialGrowthProductOpportunities } from "./productIntelligence";
import {
  buildSocialGrowthDailyActionDrafts,
  canTransitionSocialGrowthAction,
  isSocialGrowthActionOpen,
  limitProductTargetActionRows,
  nextSocialGrowthActionUpdatedAt,
} from "./dailyPlanningPolicy";
import { getSocialGrowthPage, isVideoReadyStage } from "../socialGrowthService";

const DEFAULT_TIMEZONE = "Asia/Bangkok";
const ACTIVE_ACTION_STATES = [
  "recommended",
  "accepted",
  "overridden",
  "snoozed",
  "continue_existing_work",
] as const;
const DAILY_PLAN_CAPACITY_STATES = [...ACTIVE_ACTION_STATES, "completed"] as const;
const SUPERSEDED_DAILY_ACTION_REASON =
  "Superseded by daily target and product-only plan";
const ACTIVE_WORKER_STATES = [
  "pending",
  "queued",
  "leased",
  "claimed",
  "preparing",
  "running",
  "uploading",
  "publishing",
  "indexing",
  "retry_scheduled",
  "waiting_external",
] as const;

type Db = NonNullable<ReturnType<typeof getDb>>;
type PlanRow = typeof socialGrowthDailyPlans.$inferSelect;
type ActionRow = typeof socialGrowthDailyActions.$inferSelect;

function requireDb(): Db {
  const db = getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Social Growth planning storage is unavailable",
    });
  }
  return db;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stableDigest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function localDate(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function freshnessFromTimestamp(value: Date | string | null | undefined, now: Date) {
  if (!value) return "unknown" as const;
  const timestamp = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(timestamp.getTime()) || timestamp.getTime() > now.getTime())
    return "unknown" as const;
  return now.getTime() - timestamp.getTime() <= 7 * 86_400_000
    ? ("fresh" as const)
    : ("stale" as const);
}

function actionView(
  row: ActionRow,
  autoReviewSetupPrepared = false,
): SocialGrowthDailyAction {
  const content = object(row.recommendedContentJson);
  const expiredSnooze = row.state === "snoozed" && !isSocialGrowthActionOpen(
    row.state,
    row.snoozedUntil,
  );
  return {
    id: row.id,
    planId: row.planId,
    pageId: row.pageId,
    localDate: row.localDate,
    timezone: String(content.timezone ?? DEFAULT_TIMEZONE),
    actionKey: row.actionKey,
    actionType: row.actionType as SocialGrowthDailyAction["actionType"],
    status: "recommended",
    state: expiredSnooze ? "recommended" : row.state as SocialGrowthDailyAction["state"],
    productId: row.productId,
    productName: typeof content.productName === "string" ? content.productName : null,
    contentObjective: String(content.contentObjective ?? "coverage_gap") as SocialGrowthDailyAction["contentObjective"],
    contentKeywords: Array.isArray(content.contentKeywords)
      ? content.contentKeywords.filter((value): value is string => typeof value === "string")
      : [],
    contentAngle: typeof content.contentAngle === "string" ? content.contentAngle : null,
    contentMode: typeof content.contentMode === "string" ? content.contentMode : null,
    emotionalTone: typeof content.emotionalTone === "string" ? content.emotionalTone : null,
    autoReviewContentMode: ["product_review", "tips_knowledge_commerce", "visual_entertainment"].includes(String(content.autoReviewContentMode))
      ? content.autoReviewContentMode as SocialGrowthDailyAction["autoReviewContentMode"]
      : "product_review",
    autoReviewTone: ["warm_honest", "funny_light", "irritated_problem", "energetic_excited", "empathetic_soft", "expert_confident", "straight_serious", "product_sales_direct"].includes(String(content.autoReviewTone))
      ? content.autoReviewTone as SocialGrowthDailyAction["autoReviewTone"]
      : "warm_honest",
    reviewFormat: typeof content.reviewFormat === "string" ? content.reviewFormat : null,
    storyStructure: typeof content.storyStructure === "string" ? content.storyStructure : null,
    characterReferences: Array.isArray(content.characterReferences)
      ? content.characterReferences.filter((value): value is string => typeof value === "string")
      : [],
    seriesPreferences: Array.isArray(content.seriesPreferences)
      ? content.seriesPreferences.filter((value): value is string => typeof value === "string")
      : [],
    characterPreferences: Array.isArray(content.characterPreferences)
      ? content.characterPreferences.filter((value): value is string => typeof value === "string")
      : [],
    creativePlan: content.creativePlan && typeof content.creativePlan === "object"
      ? content.creativePlan as SocialGrowthDailyAction["creativePlan"]
      : {
          contentType: null,
          topic: null,
          presentationStyle: null,
          narrativeApproach: null,
          hook: null,
          dramaUniverse: null,
          durationSeconds: null,
          publishHourLocal: null,
          experiment: null,
        },
    sourceRefs: Array.isArray(row.sourceRefsJson) ? row.sourceRefsJson as SocialGrowthDailyAction["sourceRefs"] : [],
    evidence: Array.isArray(row.evidenceJson) ? row.evidenceJson as Array<Record<string, unknown>> : [],
    confidence: row.confidence as "high" | "medium" | "low",
    estimatedCost: {
      amount: row.estimatedCost === null ? null : Number(row.estimatedCost),
      currency: row.estimatedCostCurrency,
      availability: row.estimatedCostAvailability as "known" | "unknown",
    },
    nextSteps: Array.isArray(content.nextSteps)
      ? content.nextSteps.filter((value): value is string => typeof value === "string")
      : [],
    reason: row.reason,
    snoozedUntil: row.snoozedUntil?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    autoReviewSetupPrepared,
  };
}

async function readPlan(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  plan: PlanRow;
  pageName: string;
}) {
  const db = requireDb();
  const rows = await db
    .select()
    .from(socialGrowthDailyActions)
    .where(
      and(
        eq(socialGrowthDailyActions.tenantId, input.tenantId),
        eq(socialGrowthDailyActions.pageId, input.pageId),
        eq(socialGrowthDailyActions.planId, input.plan.id),
      ),
    )
    .orderBy(socialGrowthDailyActions.localDate, socialGrowthDailyActions.createdAt);
  // Superseded, product-free and over-target recommendations remain in the
  // audit history, but are not part of the current user-facing product plan.
  const freshness = object(input.plan.sourceFreshnessJson);
  const targetPostsPerDay = typeof freshness.targetPostsPerDay === "number"
    ? Math.max(1, Math.min(10, Math.floor(freshness.targetPostsPerDay)))
    : null;
  const planRows = rows
    .filter(row => row.reason !== SUPERSEDED_DAILY_ACTION_REASON &&
      row.reason !== "Superseded by product-only daily plan")
    .map(row => ({
      ...row,
      contentObjective: String(object(row.recommendedContentJson).contentObjective ?? "coverage_gap"),
    }));
  const visibleRows = limitProductTargetActionRows(planRows, targetPostsPerDay);
  const setupEvents = visibleRows.length
    ? await db
        .select({
          actionId: socialGrowthDailyActionEvents.actionId,
          payloadJson: socialGrowthDailyActionEvents.payloadJson,
        })
        .from(socialGrowthDailyActionEvents)
        .where(
          and(
            eq(socialGrowthDailyActionEvents.tenantId, input.tenantId),
            inArray(
              socialGrowthDailyActionEvents.actionId,
              visibleRows.map(row => row.id),
            ),
            eq(
              socialGrowthDailyActionEvents.eventType,
              "auto_review_setup_prepared",
            ),
          ),
        )
    : [];
  const preparedSetupActionIds = new Set(
    setupEvents.flatMap(event => {
      const payload = object(event.payloadJson);
      const action = visibleRows.find(row => row.id === event.actionId);
      return action && payload.productId === action.productId
        ? [event.actionId]
        : [];
    }),
  );
  const snapshotCoverage = Array.isArray(freshness.coverage)
    ? freshness.coverage as SocialGrowthDailyPlan["coverage"]
    : [];
  const activeAccepted = new Map<string, number>();
  for (const action of visibleRows) {
    if (["accepted", "overridden"].includes(action.state)) {
      activeAccepted.set(action.localDate, (activeAccepted.get(action.localDate) ?? 0) + 1);
    }
  }
  const coverage = snapshotCoverage.map(day => ({
    ...day,
    acceptedPlanActions: activeAccepted.get(day.date) ?? 0,
  }));
  return {
    id: input.plan.id,
    pageId: input.plan.pageId,
    pageName: input.pageName,
    startDate: input.plan.startDate,
    horizonDays: input.plan.horizonDays,
    timezone: input.plan.timezone,
    timezoneSource: input.plan.timezoneSource as SocialGrowthDailyPlan["timezoneSource"],
    generatedAt: input.plan.generatedAt.toISOString(),
    sourceFreshness: {
      analytics: String(freshness.analytics ?? "unknown") as SocialGrowthDailyPlan["sourceFreshness"]["analytics"],
      catalog: String(freshness.catalog ?? "unknown") as SocialGrowthDailyPlan["sourceFreshness"]["catalog"],
      capturedAt: String(freshness.capturedAt ?? input.plan.generatedAt.toISOString()),
      ...(typeof freshness.targetPostsPerDay === "number"
        ? { targetPostsPerDay: freshness.targetPostsPerDay }
        : {}),
    },
    coverage,
    actions: visibleRows.map(action =>
      actionView(action, preparedSetupActionIds.has(action.id)),
    ),
  } satisfies SocialGrowthDailyPlan;
}

async function loadExistingWork(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  timezone: string;
  startDate: string;
  endDate: string;
}) {
  const db = requireDb();
  const posts = await db
    .select({
      id: socialPosts.id,
      status: socialPosts.status,
      providerPostId: socialPosts.providerPostId,
      scheduledAt: socialPosts.scheduledAt,
      updatedAt: socialPosts.updatedAt,
      metadata: socialPosts.metadata,
    })
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.tenantId, input.tenantId),
        eq(socialPosts.pageId, input.pageId),
        inArray(socialPosts.status, ["draft", "scheduled"]),
      ),
    )
    .orderBy(desc(socialPosts.updatedAt), desc(socialPosts.id))
    .limit(1_000);
  const candidatePosts = posts.flatMap(post => {
    const date = post.scheduledAt
      ? localDate(post.scheduledAt, input.timezone)
      : input.startDate;
    return date >= input.startDate && date <= input.endDate
      ? [{ ...post, localDate: date }]
      : [];
  });
  const runIds = Array.from(
    new Set(
      candidatePosts
        .map(post => object(post.metadata).autoReviewRunId)
        .filter((value): value is string => typeof value === "string" && Boolean(value)),
    ),
  );
  const runs = runIds.length
    ? await db
        .select({ id: marketplaceAutoReviewRuns.id, productId: marketplaceAutoReviewRuns.productId, status: marketplaceAutoReviewRuns.status })
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
            eq(marketplaceAutoReviewRuns.userId, input.userId),
            inArray(marketplaceAutoReviewRuns.id, runIds),
          ),
        )
    : [];
  const authorizedRunIds = runs.map(run => run.id);
  const [workers, stages] = authorizedRunIds.length
    ? await Promise.all([
        db
          .select({
            id: workerJobs.id,
            runId: sql<string>`${workerJobs.inputJson}->>'runId'`,
            status: workerJobs.status,
          })
          .from(workerJobs)
          .where(
            and(
              eq(workerJobs.tenantId, input.tenantId),
              eq(workerJobs.jobType, "marketplace.auto_review.execute"),
              inArray(sql<string>`${workerJobs.inputJson}->>'runId'`, authorizedRunIds),
            ),
          ),
        db
          .select({ runId: marketplaceAutoReviewStages.runId, status: marketplaceAutoReviewStages.status, outputJson: marketplaceAutoReviewStages.outputJson })
          .from(marketplaceAutoReviewStages)
          .where(
            and(
              inArray(marketplaceAutoReviewStages.runId, authorizedRunIds),
              eq(marketplaceAutoReviewStages.stageKey, "render"),
            ),
          ),
      ])
    : [[], []];
  const runById = new Map(runs.map(run => [run.id, run]));
  const workerByRun = new Map<string, typeof workers[number]>();
  for (const worker of workers) {
    if (worker.runId && !workerByRun.has(worker.runId)) workerByRun.set(worker.runId, worker);
  }
  const stageByRun = new Map(stages.map(stage => [stage.runId, stage]));
  const result: Array<{
    localDate: string | null;
    sourceType: string;
    sourceId: string;
    workerJobId?: string | null;
    productId?: string | null;
    status: string;
  }> = [];
  for (const post of candidatePosts) {
    result.push({
      localDate: post.localDate,
      sourceType: "social_post",
      sourceId: String(post.id),
      status: post.status,
    });
    const runId = object(post.metadata).autoReviewRunId;
    if (typeof runId !== "string") continue;
    const run = runById.get(runId);
    if (!run) continue;
    const worker = workerByRun.get(runId);
    const stage = stageByRun.get(runId);
    const videoReady = stage ? isVideoReadyStage(stage) : false;
    const workerIsActive = Boolean(worker && ACTIVE_WORKER_STATES.includes(worker.status as typeof ACTIVE_WORKER_STATES[number]));
    const runIsActive = ["queued", "running", "waiting_provider", "processing"].includes(run.status);
    if (videoReady || workerIsActive || runIsActive || ["failed", "paused_error"].includes(run.status)) {
      result.push({
        localDate: post.localDate,
        sourceType: "auto_review_run",
        sourceId: runId,
        workerJobId: worker?.id ?? null,
        productId: run.productId,
        status: videoReady ? "video_ready" : worker?.status ?? run.status,
      });
    }
    if (workerIsActive && worker) {
      result.push({
        localDate: post.localDate,
        sourceType: "worker_job",
        sourceId: worker.id,
        workerJobId: worker.id,
        productId: run.productId,
        status: worker.status,
      });
    }
  }

  const growthRuns = await db
    .select({
      id: marketplaceAutoReviewRuns.id,
      status: marketplaceAutoReviewRuns.status,
      metadataJson: marketplaceAutoReviewRuns.metadataJson,
      createdAt: marketplaceAutoReviewRuns.createdAt,
      productId: marketplaceAutoReviewRuns.productId,
    })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
      eq(marketplaceAutoReviewRuns.userId, input.userId),
      inArray(marketplaceAutoReviewRuns.status, ["queued", "running", "waiting_provider", "processing"]),
      eq(
        sql<string>`${marketplaceAutoReviewRuns.metadataJson}->'referenceAnchors'->'sourceMetadata'->'auditMetadata'->'socialGrowth'->>'pageId'`,
        String(input.pageId),
      ),
    ))
    .orderBy(desc(marketplaceAutoReviewRuns.updatedAt))
    .limit(100);
  const growthActionIds = Array.from(new Set(growthRuns.flatMap(run => {
    const metadata = object(run.metadataJson);
    const anchors = object(metadata.referenceAnchors);
    const source = object(anchors.sourceMetadata);
    const audit = object(source.auditMetadata);
    const growth = object(audit.socialGrowth);
    return typeof growth.dailyActionId === "string" ? [growth.dailyActionId] : [];
  })));
  const growthActions = growthActionIds.length
    ? await db
        .select({ id: socialGrowthDailyActions.id, localDate: socialGrowthDailyActions.localDate })
        .from(socialGrowthDailyActions)
        .where(and(
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
          eq(socialGrowthDailyActions.pageId, input.pageId),
          inArray(socialGrowthDailyActions.id, growthActionIds),
        ))
    : [];
  const actionDateById = new Map(growthActions.map(action => [action.id, action.localDate]));
  const growthRunIds = growthRuns.map(run => run.id);
  const growthWorkers = growthRunIds.length
    ? await db
        .select({
          runId: sql<string>`${workerJobs.inputJson}->>'runId'`,
          id: workerJobs.id,
          status: workerJobs.status,
        })
        .from(workerJobs)
        .where(and(
          eq(workerJobs.tenantId, input.tenantId),
          eq(workerJobs.jobType, "marketplace.auto_review.execute"),
          inArray(sql<string>`${workerJobs.inputJson}->>'runId'`, growthRunIds),
        ))
        .orderBy(desc(workerJobs.createdAt))
    : [];
  const latestGrowthWorker = new Map<string, typeof growthWorkers[number]>();
  for (const worker of growthWorkers) {
    if (worker.runId && !latestGrowthWorker.has(worker.runId)) {
      latestGrowthWorker.set(worker.runId, worker);
    }
  }
  const alreadyLinkedRuns = new Set(
    result.filter(item => item.sourceType === "auto_review_run").map(item => item.sourceId),
  );
  for (const run of growthRuns) {
    if (alreadyLinkedRuns.has(run.id)) continue;
    const metadata = object(run.metadataJson);
    const anchors = object(metadata.referenceAnchors);
    const source = object(anchors.sourceMetadata);
    const audit = object(source.auditMetadata);
    const growth = object(audit.socialGrowth);
    const actionId = typeof growth.dailyActionId === "string" ? growth.dailyActionId : null;
    const worker = latestGrowthWorker.get(run.id);
    const runDate = actionId
      ? actionDateById.get(actionId) ?? input.startDate
      : input.startDate;
    if (runDate < input.startDate || runDate > input.endDate) continue;
    result.push({
      localDate: runDate,
      sourceType: "auto_review_run",
      sourceId: run.id,
      workerJobId: worker?.id ?? null,
      productId: run.productId,
      status: worker?.status ?? run.status,
    });
    if (worker && ACTIVE_WORKER_STATES.includes(worker.status as typeof ACTIVE_WORKER_STATES[number])) {
      result.push({
        localDate: runDate,
        sourceType: "worker_job",
        sourceId: worker.id,
        workerJobId: worker.id,
        productId: run.productId,
        status: worker.status,
      });
    }
  }
  return result;
}

async function loadKeywordEvidence(input: {
  tenantId: string;
  pageId: number;
  productIds: string[];
}) {
  const db = requireDb();
  if (!input.productIds.length) return { keywordsByProduct: {}, evidenceByProduct: {} };
  const rows = await db
    .select()
    .from(socialGrowthKeywordEvidence)
    .where(
      and(
        eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
        eq(socialGrowthKeywordEvidence.pageId, input.pageId),
        inArray(socialGrowthKeywordEvidence.productId, input.productIds),
      ),
    )
    .orderBy(desc(socialGrowthKeywordEvidence.createdAt))
    .limit(500);
  const trackedRows = await db
    .select()
    .from(socialGrowthTrackedProductKeywords)
    .where(
      and(
        eq(socialGrowthTrackedProductKeywords.tenantId, input.tenantId),
        eq(socialGrowthTrackedProductKeywords.pageId, input.pageId),
        inArray(socialGrowthTrackedProductKeywords.productId, input.productIds),
        eq(socialGrowthTrackedProductKeywords.status, "active"),
      ),
    )
    .orderBy(desc(socialGrowthTrackedProductKeywords.updatedAt))
    .limit(500);
  const keywordsByProduct: Record<string, string[]> = {};
  const evidenceByProduct: Record<string, Array<Record<string, unknown>>> = {};
  for (const row of trackedRows) {
    if (row.status !== "active") continue;
    const keywords = keywordsByProduct[row.productId] ?? [];
    if (
      !keywords.some(
        value =>
          value.normalize("NFKC").trim().toLocaleLowerCase() ===
          row.keyword.normalize("NFKC").trim().toLocaleLowerCase(),
      )
    ) {
      keywords.push(row.keyword);
    }
    keywordsByProduct[row.productId] = keywords;
    const items = evidenceByProduct[row.productId] ?? [];
    items.push({
      id: row.id,
      keyword: row.keyword,
      sourceKind: "tracked_user_keyword",
      kind: row.kind,
      status: row.status,
      sourceEvidenceId: row.sourceEvidenceId,
      createdAt: row.createdAt.toISOString(),
    });
    evidenceByProduct[row.productId] = items;
  }
  for (const row of rows) {
    if (!row.productId) continue;
    const keywords = keywordsByProduct[row.productId] ?? [];
    if (
      !keywords.some(
        value =>
          value.normalize("NFKC").trim().toLocaleLowerCase() ===
          row.keyword.normalize("NFKC").trim().toLocaleLowerCase(),
      )
    ) {
      keywords.push(row.keyword);
    }
    keywordsByProduct[row.productId] = keywords;
    const items = evidenceByProduct[row.productId] ?? [];
    items.push({
      id: row.id,
      keyword: row.keyword,
      sourceKind: row.sourceKind,
      provider: row.provider,
      locale: row.locale,
      observedMetrics: row.observedMetricsJson,
      createdAt: row.createdAt.toISOString(),
    });
    evidenceByProduct[row.productId] = items;
  }
  return { keywordsByProduct, evidenceByProduct };
}

function actionContent(draft: ReturnType<typeof buildSocialGrowthDailyActionDrafts>[number]) {
  return {
    timezone: draft.timezone,
    productName: draft.productName,
    contentObjective: draft.contentObjective,
    contentKeywords: draft.contentKeywords,
    contentAngle: draft.contentAngle,
    contentMode: draft.contentMode,
    emotionalTone: draft.emotionalTone,
    autoReviewContentMode: draft.autoReviewContentMode,
    autoReviewTone: draft.autoReviewTone,
    reviewFormat: draft.reviewFormat,
    storyStructure: draft.storyStructure,
    characterReferences: draft.characterReferences,
    seriesPreferences: draft.seriesPreferences,
    characterPreferences: draft.characterPreferences,
    creativePlan: draft.creativePlan,
    nextSteps: draft.nextSteps,
  };
}

export async function getLatestSocialGrowthDailyPlan(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  const page = await getSocialGrowthPage(input);
  const db = requireDb();
  const [plan] = await db
    .select()
    .from(socialGrowthDailyPlans)
    .where(
      and(
        eq(socialGrowthDailyPlans.tenantId, input.tenantId),
        eq(socialGrowthDailyPlans.pageId, input.pageId),
        eq(socialGrowthDailyPlans.requestedByUserId, input.userId),
      ),
    )
    .orderBy(desc(socialGrowthDailyPlans.generatedAt))
    .limit(1);
  if (!plan) return null;
  const result = await readPlan({
    ...input,
    plan,
    pageName: page.page.pageName,
  });
  return result;
}

export async function generateSocialGrowthDailyPlan(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  requestId: string;
  horizonDays: number;
}) {
  const page = await getSocialGrowthPage(input);
  const db = requireDb();
  const timezone = page.page.timezone || DEFAULT_TIMEZONE;
  const now = new Date();
  const startDate = localDate(now, timezone);
  const coverage = page.coverage.slice(0, input.horizonDays + 1);
  const existingPlan = await db
    .select()
    .from(socialGrowthDailyPlans)
    .where(
      and(
        eq(socialGrowthDailyPlans.tenantId, input.tenantId),
        eq(socialGrowthDailyPlans.pageId, input.pageId),
        eq(socialGrowthDailyPlans.requestedByUserId, input.userId),
        eq(socialGrowthDailyPlans.requestId, input.requestId),
      ),
    )
    .limit(1);
  if (existingPlan[0]) {
    return readPlan({ ...input, plan: existingPlan[0], pageName: page.page.pageName });
  }

  const productResult = await listSocialGrowthProductOpportunities(input);
  const [automationSettings] = await db
    .select({ maxPreparationsPerDay: socialGrowthAutomationSettings.maxPreparationsPerDay })
    .from(socialGrowthAutomationSettings)
    .where(and(
      eq(socialGrowthAutomationSettings.tenantId, input.tenantId),
      eq(socialGrowthAutomationSettings.pageId, input.pageId),
    ))
    .limit(1);
  const targetPostsPerDay = Math.max(1, Math.min(10, automationSettings?.maxPreparationsPerDay || 1));
  const pageHashtags = page.pageKeywords.topHashtags
    .slice(0, 10)
    .map(term => term.keyword.replace(/^#+/u, "").trim())
    .filter(Boolean);
  const productIds = productResult.map(product => product.productId);
  const keywordData = await loadKeywordEvidence({
    tenantId: input.tenantId,
    pageId: input.pageId,
    productIds,
  });
  const endDate = coverage.at(-1)?.date ?? startDate;
  const existingWork = await loadExistingWork({
    ...input,
    timezone,
    startDate,
    endDate,
  });
  const capacityActions = await db
    .select()
    .from(socialGrowthDailyActions)
    .where(
      and(
        eq(socialGrowthDailyActions.tenantId, input.tenantId),
        eq(socialGrowthDailyActions.pageId, input.pageId),
        gte(socialGrowthDailyActions.localDate, startDate),
        lte(socialGrowthDailyActions.localDate, endDate),
        inArray(socialGrowthDailyActions.state, [...DAILY_PLAN_CAPACITY_STATES]),
      ),
    );
  const supersededActionIds = new Set<string>();
  const activeActionsByDate = new Map<string, typeof capacityActions>();
  for (const action of capacityActions) {
    const rowsForDate = activeActionsByDate.get(action.localDate) ?? [];
    rowsForDate.push(action);
    activeActionsByDate.set(action.localDate, rowsForDate);
  }
  for (const rowsForDate of activeActionsByDate.values()) {
    const eligibleProductIds = new Set(productResult.map(product => product.productId));
    const occupiedByCommittedWork = rowsForDate.filter(action =>
      action.actionType === "continue_existing_work" &&
      Boolean(action.productId) &&
      ["continue_existing_work", "reconcile_existing_work"].includes(
        String(object(action.recommendedContentJson).contentObjective ?? "")
      ) &&
      Array.isArray(action.sourceRefsJson) &&
      action.sourceRefsJson.some(ref =>
        Boolean(ref && typeof ref === "object" && "productId" in ref && ref.productId)
      )
    ).length;
    const committedProductPosts = rowsForDate.filter(action =>
      action.state !== "recommended" &&
      action.actionType === "create_content" &&
      Boolean(action.productId) &&
      ["new_product_test", "product_angle_rotation"].includes(
        String(object(action.recommendedContentJson).contentObjective ?? "")
      )
    ).length;
    const recommendationSlots = Math.max(
      0,
      targetPostsPerDay - occupiedByCommittedWork - committedProductPosts
    );
    const recommendations = rowsForDate
      .filter(action => action.state === "recommended")
      .sort((left, right) => {
        const priority = (action: (typeof rowsForDate)[number]) => {
          const content = object(action.recommendedContentJson);
          const hasLinkedWork = Array.isArray(action.sourceRefsJson) &&
            action.sourceRefsJson.some(ref =>
              Boolean(ref && typeof ref === "object" && "productId" in ref && ref.productId)
            );
          if (
            action.actionType === "continue_existing_work" &&
            Boolean(action.productId) &&
            ["continue_existing_work", "reconcile_existing_work"].includes(
              String(content.contentObjective ?? "")
            ) &&
            hasLinkedWork
          ) return 0;
          if (
            action.actionType === "create_content" &&
            action.productId &&
            ["new_product_test", "product_angle_rotation"].includes(
              String(object(action.recommendedContentJson).contentObjective ?? "")
            ) &&
            eligibleProductIds.has(action.productId)
          ) {
            return content.contentObjective === "product_angle_rotation" ? 1 : 2;
          }
          return 3;
        };
        return priority(left) - priority(right) ||
          left.createdAt.getTime() - right.createdAt.getTime();
      });
    let keptProductRecommendations = 0;
    for (const action of recommendations) {
      const productBoundContent =
        action.actionType === "create_content" &&
        Boolean(action.productId) &&
        ["new_product_test", "product_angle_rotation"].includes(
          String(object(action.recommendedContentJson).contentObjective ?? "")
        ) &&
        eligibleProductIds.has(action.productId!);
      const linkedWork =
        action.actionType === "continue_existing_work" &&
        Boolean(action.productId) &&
        ["continue_existing_work", "reconcile_existing_work"].includes(
          String(object(action.recommendedContentJson).contentObjective ?? "")
        ) &&
        Array.isArray(action.sourceRefsJson) &&
        action.sourceRefsJson.some(ref =>
          Boolean(ref && typeof ref === "object" && "productId" in ref && ref.productId)
        );
      if (!productBoundContent && !linkedWork) {
        supersededActionIds.add(action.id);
        continue;
      }
      if (linkedWork) continue;
      if (keptProductRecommendations >= recommendationSlots) {
        supersededActionIds.add(action.id);
        continue;
      }
      keptProductRecommendations += 1;
    }
  }
  const keywordDigest = Object.entries(keywordData.evidenceByProduct).map(([productId, rows]) => [productId, rows.map(row => row.id)]);
  const catalogTimestamp = productResult
    .map(product => product.catalogUpdatedAt)
    .filter((value): value is string => typeof value === "string")
    .sort()
    .at(-1) ?? null;
  const sourceFreshness = {
    analytics: page.page.readiness?.analyticsFreshness ?? "unknown",
    catalog: productResult.length ? freshnessFromTimestamp(catalogTimestamp, now) : "unknown",
    capturedAt: now.toISOString(),
    targetPostsPerDay,
    coverage: coverage.map(day => ({ ...day })),
  };
  const verifiedContentTopicEvidence = page.contentMemory.items.flatMap(item => {
    const provenance = item.provenance?.contentTopic;
    return item.contentTopic && (provenance === "source_fact" || provenance === "user_override")
      ? [{ topic: item.contentTopic, provenance, sourceId: item.socialPostId }]
      : [];
  });
  const verifiedContentTopics = Array.from(new Set(verifiedContentTopicEvidence.map(item => item.topic)));
  const sourceDigest = stableDigest({
    pageId: input.pageId,
    startDate,
    horizonDays: input.horizonDays,
    targetPostsPerDay,
    pageHashtags,
    seriesPreferences: page.growthStrategy.strategy.seriesPreferences,
    characterPreferences: page.growthStrategy.strategy.characterPreferences,
    strategy: page.growthStrategy,
    performanceCohorts: page.dna?.observed?.performanceCohorts ?? [],
    verifiedContentTopicEvidence,
    timezone,
    freshness: sourceFreshness,
    coverage,
    products: productResult.map(({ productId, pageState, recommendation, suitability, control, catalogUpdatedAt }) => ({ productId, pageState, recommendation, suitability, control, catalogUpdatedAt })),
    keywords: keywordDigest,
    actions: capacityActions.map(action => [action.id, action.state, action.updatedAt.toISOString()]),
    recentContent: page.contentMemory.items.slice(0, 40).map(item => [item.socialPostId, item.productId, item.contentAngle, item.contentMode, item.emotionalTone, item.reviewFormat, item.storyStructure, item.characterReferences]),
  });
  const drafts = buildSocialGrowthDailyActionDrafts({
    pageId: input.pageId,
    pageName: page.page.pageName,
    timezone,
    coverage,
    products: productResult,
    // Active actions are carried into the new snapshot and count toward the
    // daily item limit. Obsolete product-free suggestions are superseded
    // below and excluded from this quota.
    existingPlanActions: capacityActions
      .filter(action => {
        if (supersededActionIds.has(action.id)) return false;
        const objective = object(action.recommendedContentJson).contentObjective;
        if (action.actionType === "create_content") {
          return Boolean(action.productId) &&
            ["new_product_test", "product_angle_rotation"].includes(String(objective ?? ""));
        }
        return action.actionType === "continue_existing_work" && Boolean(action.productId) &&
          ["continue_existing_work", "reconcile_existing_work"].includes(String(objective ?? ""));
      })
      .map(action => ({
        localDate: action.localDate,
        productId: action.productId,
        actionType: action.actionType as "create_content" | "continue_existing_work",
        contentAngle: typeof object(action.recommendedContentJson).contentAngle === "string"
          ? String(object(action.recommendedContentJson).contentAngle)
          : null,
        contentObjective: typeof object(action.recommendedContentJson).contentObjective === "string"
          ? String(object(action.recommendedContentJson).contentObjective)
          : null,
      })),
    existingWork,
    modeDistribution: page.growthStrategy.strategy.contentModeDistribution,
    recentContent: page.contentMemory.items.map(item => ({
      ...item,
      presentationStyle: item.creativeMetadata?.presentationStyle ?? null,
      narrativeApproach: item.creativeMetadata?.narrativeApproach ?? null,
      durationSeconds: item.provenance?.durationSeconds === "source_fact"
        ? item.creativeMetadata?.durationSeconds ?? null
        : null,
      publishHourLocal: item.provenance?.publishHourLocal === "source_fact"
        ? item.creativeMetadata?.publishHourLocal ?? null
        : null,
    })),
    strategy: {
      origin: page.growthStrategy.origin,
      ...page.growthStrategy.strategy,
    },
    verifiedContentTopics,
    verifiedContentTopicEvidence,
    performanceCohorts: page.dna?.observed?.performanceCohorts ?? [],
    seriesPreferences: page.growthStrategy.strategy.seriesPreferences,
    characterPreferences: page.growthStrategy.strategy.characterPreferences,
    pageHashtags,
    keywordsByProduct: keywordData.keywordsByProduct,
    targetPostsPerDay,
    keywordEvidenceByProduct: keywordData.evidenceByProduct,
    analyticsFreshness: page.page.readiness?.analyticsFreshness ?? "unknown",
  });

  const plan = await db.transaction(async tx => {
    const [createdPlan] = await tx
      .insert(socialGrowthDailyPlans)
      .values({
        tenantId: input.tenantId,
        pageId: input.pageId,
        requestedByUserId: input.userId,
        startDate,
        horizonDays: input.horizonDays,
        timezone,
        timezoneSource: page.page.timezoneSource,
        sourceFreshnessJson: sourceFreshness,
        sourceDigest,
        requestId: input.requestId,
      })
      .onConflictDoNothing()
      .returning();
    const [savedPlan] = createdPlan
      ? [createdPlan]
      : await tx
          .select()
          .from(socialGrowthDailyPlans)
          .where(
            and(
              eq(socialGrowthDailyPlans.tenantId, input.tenantId),
              eq(socialGrowthDailyPlans.pageId, input.pageId),
              eq(socialGrowthDailyPlans.requestedByUserId, input.userId),
              eq(socialGrowthDailyPlans.requestId, input.requestId),
            ),
          )
          .limit(1);
    if (!savedPlan) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Daily plan could not be saved",
      });
    }
    if (!createdPlan) return savedPlan;

    const supersededActions = capacityActions.filter(action =>
      supersededActionIds.has(action.id)
    );
    for (const action of supersededActions) {
      const [updated] = await tx
        .update(socialGrowthDailyActions)
        .set({
          state: "skipped",
          reason: SUPERSEDED_DAILY_ACTION_REASON,
          changedByUserId: null,
          updatedAt: nextSocialGrowthActionUpdatedAt(action.updatedAt, now),
        })
        .where(and(
          eq(socialGrowthDailyActions.id, action.id),
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
          eq(socialGrowthDailyActions.state, "recommended"),
        ))
        .returning();
      if (!updated) continue;
      await tx.insert(socialGrowthDailyActionEvents).values({
        tenantId: input.tenantId,
        actionId: action.id,
        actorType: "system",
        eventType: "superseded",
        fromState: "recommended",
        toState: "skipped",
        reason: SUPERSEDED_DAILY_ACTION_REASON,
        idempotencyKey: `superseded:${savedPlan.id}:${action.id}`,
        payloadJson: { replacementPlanId: savedPlan.id },
      }).onConflictDoNothing();
    }

    if (capacityActions.length) {
      await tx
        .update(socialGrowthDailyActions)
        .set({ planId: savedPlan.id })
        .where(
          and(
            eq(socialGrowthDailyActions.tenantId, input.tenantId),
            inArray(socialGrowthDailyActions.id, capacityActions.map(action => action.id)),
            inArray(socialGrowthDailyActions.state, [...DAILY_PLAN_CAPACITY_STATES]),
          ),
        );
    }

    for (const draft of drafts) {
      const [createdAction] = await tx
        .insert(socialGrowthDailyActions)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          planId: savedPlan.id,
          localDate: draft.localDate,
          actionKey: draft.actionKey,
          actionType: draft.actionType,
          state: "recommended",
          productId: draft.productId,
          recommendedContentJson: actionContent(draft),
          evidenceJson: draft.evidence,
          sourceRefsJson: draft.sourceRefs,
          confidence: draft.confidence,
          estimatedCost: null,
          estimatedCostCurrency: null,
          estimatedCostAvailability: "unknown",
        })
        .onConflictDoNothing()
        .returning();
      const action = createdAction ?? (await tx
        .select()
        .from(socialGrowthDailyActions)
        .where(
          and(
            eq(socialGrowthDailyActions.tenantId, input.tenantId),
            eq(socialGrowthDailyActions.pageId, input.pageId),
            eq(socialGrowthDailyActions.localDate, draft.localDate),
            eq(socialGrowthDailyActions.actionKey, draft.actionKey),
            inArray(socialGrowthDailyActions.state, [...ACTIVE_ACTION_STATES]),
          ),
        )
        .limit(1))[0];
      if (action && action.planId !== savedPlan.id) {
        await tx
          .update(socialGrowthDailyActions)
          .set({ planId: savedPlan.id })
          .where(
            and(
              eq(socialGrowthDailyActions.id, action.id),
              eq(socialGrowthDailyActions.tenantId, input.tenantId),
              inArray(socialGrowthDailyActions.state, [...ACTIVE_ACTION_STATES]),
            ),
          );
      }
      if (createdAction) {
        await tx.insert(socialGrowthDailyActionEvents).values({
          tenantId: input.tenantId,
          actionId: createdAction.id,
          actorType: "system",
          eventType: "recommended",
          fromState: null,
          toState: "recommended",
          idempotencyKey: `plan:${savedPlan.id}`,
          payloadJson: { sourceDigest, actionKey: draft.actionKey },
        }).onConflictDoNothing();
      }
    }

    await tx.insert(apiAuditEvents).values({
      traceId: stableDigest([input.tenantId, input.userId, savedPlan.id, "daily_plan_generated"]).slice(0, 32),
      eventType: "social_growth_daily_plan_generated",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.generateDailyPlan",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        planId: savedPlan.id,
        sourceDigest,
        horizonDays: input.horizonDays,
        timezone,
        proposedActions: drafts.length,
      },
    }).onConflictDoNothing();
    return savedPlan;
  });

  return readPlan({ ...input, plan, pageName: page.page.pageName });
}

export async function updateSocialGrowthDailyAction(input: {
  tenantId: string;
  userId: number;
  actionId: string;
  requestId: string;
  decision: SocialGrowthDailyActionDecision;
  reason?: string | null;
  snoozedUntil?: string | null;
  expectedUpdatedAt: string;
  override?: {
    productId?: string | null;
    contentObjective?: string;
    contentKeywords?: string[];
    creativeDirection?: Record<string, unknown>;
  };
}) {
  const db = requireDb();
  const [initial] = await db
    .select({ pageId: socialGrowthDailyActions.pageId })
    .from(socialGrowthDailyActions)
    .where(
      and(
        eq(socialGrowthDailyActions.id, input.actionId),
        eq(socialGrowthDailyActions.tenantId, input.tenantId),
      ),
    )
    .limit(1);
  if (!initial) throw new TRPCError({ code: "NOT_FOUND", message: "Daily action not found" });
  const page = await getSocialGrowthPage({ tenantId: input.tenantId, userId: input.userId, pageId: initial.pageId });
  const now = new Date();
  const requestPayload = {
    decision: input.decision,
    reason: input.reason ?? null,
    snoozedUntil: input.snoozedUntil ?? null,
    override: input.override ?? null,
  };
  const payloadDigest = stableDigest(requestPayload);
  return db.transaction(async tx => {
    const [row] = await tx
      .select()
      .from(socialGrowthDailyActions)
      .where(
        and(
          eq(socialGrowthDailyActions.id, input.actionId),
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
          eq(socialGrowthDailyActions.pageId, initial.pageId),
        ),
      )
      .for("update")
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Daily action not found" });
    const [priorEvent] = await tx
      .select()
      .from(socialGrowthDailyActionEvents)
      .where(
        and(
          eq(socialGrowthDailyActionEvents.tenantId, input.tenantId),
          eq(socialGrowthDailyActionEvents.actionId, input.actionId),
          eq(socialGrowthDailyActionEvents.idempotencyKey, input.requestId),
        ),
      )
      .limit(1);
    if (priorEvent) {
      if (priorEvent.payloadJson.payloadDigest !== payloadDigest) {
        throw new TRPCError({ code: "CONFLICT", message: "This action request ID was already used" });
      }
      return actionView(row);
    }
    if (row.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) {
      throw new TRPCError({ code: "CONFLICT", message: "This daily action changed. Reload the plan before updating it." });
    }
    if (!canTransitionSocialGrowthAction(row.state, input.decision)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "This daily action cannot move to that state" });
    }
    if (input.decision === "continue_existing_work" && !row.sourceRefsJson.length) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "No linked work is available to continue" });
    }
    const content = object(row.recommendedContentJson);
    const effectiveObjective = input.decision === "overridden"
      ? input.override?.contentObjective ?? String(content.contentObjective ?? "coverage_gap")
      : String(content.contentObjective ?? "coverage_gap");
    let productId = row.productId;
    if (input.decision === "overridden" && input.override?.productId !== undefined) {
      productId = input.override.productId;
      if (productId) {
        const opportunities = await listSocialGrowthProductOpportunities({
          tenantId: input.tenantId,
          userId: input.userId,
          pageId: page.page.pageId,
        });
        const candidate = opportunities.find(item => item.productId === productId);
        if (!candidate) throw new TRPCError({ code: "NOT_FOUND", message: "Marketplace product not found for this Page" });
        if (candidate.control.state !== "active" || candidate.recommendation === "excluded" || candidate.suitability !== "strong_match" || !candidate.matchingPageTerms?.length) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Choose a product with a verified match to this Page's hashtags or keywords." });
        }
      }
    }
    if (["accepted", "overridden"].includes(input.decision) && row.actionType === "create_content") {
      if (!productId) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Choose a verified product before accepting this content recommendation." });
      }
      if (!["new_product_test", "product_angle_rotation"].includes(effectiveObjective)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Choose a product-focused content objective before accepting this recommendation." });
      }
      const opportunities = await listSocialGrowthProductOpportunities({ tenantId: input.tenantId, userId: input.userId, pageId: page.page.pageId });
      const candidate = opportunities.find(item => item.productId === productId);
      if (!candidate || candidate.control.state !== "active" || candidate.suitability !== "strong_match" || !candidate.matchingPageTerms?.length || ["active_production", "video_ready", "ready_to_publish"].includes(candidate.pageState)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This product does not have a verified Page keyword match or already has active work." });
      }
    }
    if (input.decision === "snoozed") {
      const until = input.snoozedUntil ? new Date(input.snoozedUntil) : null;
      if (!until || until.getTime() <= now.getTime()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a snooze time in the future" });
      }
    }
    // Accepting a recommendation may save the user's creative choices while
    // leaving the recommended product and objective untouched.
    const override = input.override;
    const creativeDirection = {
      angle: content.contentAngle ?? null,
      contentMode: content.contentMode ?? null,
      emotionalTone: content.emotionalTone ?? null,
      autoReviewContentMode: content.autoReviewContentMode ?? "product_review",
      autoReviewTone: content.autoReviewTone ?? "warm_honest",
      reviewFormat: content.reviewFormat ?? null,
      storyStructure: content.storyStructure ?? null,
      characterReferences: Array.isArray(content.characterReferences) ? content.characterReferences : [],
      seriesPreferences: Array.isArray(content.seriesPreferences) ? content.seriesPreferences : [],
      characterPreferences: Array.isArray(content.characterPreferences) ? content.characterPreferences : [],
      ...(override?.creativeDirection ?? {}),
    };
    const nextContent = {
      ...content,
      ...(input.decision === "overridden" && override?.contentObjective
        ? { contentObjective: override.contentObjective }
        : {}),
      ...(input.decision === "overridden" && override?.contentKeywords
        ? { contentKeywords: override.contentKeywords }
        : {}),
      ...(override?.creativeDirection ? {
        contentAngle: creativeDirection.angle,
        contentMode: creativeDirection.contentMode,
        emotionalTone: creativeDirection.emotionalTone,
        autoReviewContentMode: creativeDirection.autoReviewContentMode,
        autoReviewTone: creativeDirection.autoReviewTone,
        reviewFormat: creativeDirection.reviewFormat,
        storyStructure: creativeDirection.storyStructure,
        characterReferences: creativeDirection.characterReferences,
        seriesPreferences: creativeDirection.seriesPreferences,
        characterPreferences: creativeDirection.characterPreferences,
      } : {}),
    };
    const accepted = ["accepted", "overridden", "continue_existing_work"].includes(input.decision);
    const [updated] = await tx
      .update(socialGrowthDailyActions)
      .set({
        state: input.decision,
        productId,
        recommendedContentJson: nextContent,
        reason: input.reason ?? null,
        snoozedUntil: input.decision === "snoozed" && input.snoozedUntil ? new Date(input.snoozedUntil) : null,
        changedByUserId: input.userId,
        acceptedAt: accepted ? row.acceptedAt ?? now : row.acceptedAt,
        completedAt: input.decision === "completed" ? now : null,
        updatedAt: nextSocialGrowthActionUpdatedAt(row.updatedAt, now),
      })
      .where(
        and(
          eq(socialGrowthDailyActions.id, row.id),
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
        ),
      )
      .returning();
    if (!updated) throw new TRPCError({ code: "CONFLICT", message: "This daily action changed. Reload the plan before updating it." });
    await tx.insert(socialGrowthDailyActionEvents).values({
      tenantId: input.tenantId,
      actionId: row.id,
      actorUserId: input.userId,
      actorType: "user",
      eventType: input.decision,
      fromState: row.state,
      toState: input.decision,
      reason: input.reason ?? null,
      idempotencyKey: input.requestId,
      payloadJson: { ...requestPayload, payloadDigest },
    });
    await tx.insert(apiAuditEvents).values({
      traceId: stableDigest([input.tenantId, input.userId, row.id, input.requestId]).slice(0, 32),
      eventType: "social_growth_daily_action_updated",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.updateDailyAction",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: row.pageId,
        actionId: row.id,
        fromState: row.state,
        toState: input.decision,
        productId,
      },
    }).onConflictDoNothing();
    return actionView(updated);
  });
}

export async function linkSocialGrowthPreparedAutoReviewRun(input: {
  tenantId: string;
  userId: number;
  dailyActionId: string;
  requestId: string;
  autoReviewRunId: string;
  actorType?: "user" | "automation";
}) {
  const db = requireDb();
  const [initial] = await db
    .select({ pageId: socialGrowthDailyActions.pageId })
    .from(socialGrowthDailyActions)
    .where(
      and(
        eq(socialGrowthDailyActions.id, input.dailyActionId),
        eq(socialGrowthDailyActions.tenantId, input.tenantId),
      ),
    )
    .limit(1);
  if (!initial) throw new TRPCError({ code: "NOT_FOUND", message: "Daily action not found" });
  await getSocialGrowthPage({
    tenantId: input.tenantId,
    userId: input.userId,
    pageId: initial.pageId,
  });

  const [run] = await db
    .select({
      id: marketplaceAutoReviewRuns.id,
      productId: marketplaceAutoReviewRuns.productId,
      status: marketplaceAutoReviewRuns.status,
      metadataJson: marketplaceAutoReviewRuns.metadataJson,
    })
    .from(marketplaceAutoReviewRuns)
    .where(
      and(
        eq(marketplaceAutoReviewRuns.id, input.autoReviewRunId),
        eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
        eq(marketplaceAutoReviewRuns.userId, input.userId),
      ),
    )
    .limit(1);
  if (!run) throw new TRPCError({ code: "NOT_FOUND", message: "Auto Review run not found" });

  const runMetadata = object(run.metadataJson);
  const referenceAnchors = object(runMetadata.referenceAnchors);
  const sourceMetadata = object(referenceAnchors.sourceMetadata);
  const auditMetadata = object(sourceMetadata.auditMetadata);
  const growthContext = object(auditMetadata.socialGrowth);
  if (
    growthContext.dailyActionId !== input.dailyActionId ||
    Number(growthContext.pageId) !== initial.pageId
  ) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This Auto Review run is not linked to the selected Social Growth action." });
  }

  const [worker] = await db
    .select({ id: workerJobs.id, status: workerJobs.status })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        eq(sql<string>`${workerJobs.inputJson}->>'runId'`, input.autoReviewRunId),
      ),
    )
    .orderBy(desc(workerJobs.createdAt))
    .limit(1);

  return db.transaction(async tx => {
    const [row] = await tx
      .select()
      .from(socialGrowthDailyActions)
      .where(
        and(
          eq(socialGrowthDailyActions.id, input.dailyActionId),
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
          eq(socialGrowthDailyActions.pageId, initial.pageId),
        ),
      )
      .for("update")
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Daily action not found" });
    if (!(["accepted", "overridden"].includes(row.state))) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Accept this recommendation before linking Auto Review preparation." });
    }
    if (row.productId !== run.productId || row.actionType !== "create_content") {
      throw new TRPCError({ code: "CONFLICT", message: "The Auto Review run no longer matches this content action." });
    }

    const idempotencyKey = `auto-review-prepared:${input.autoReviewRunId}`;
    const [priorEvent] = await tx
      .select({ id: socialGrowthDailyActionEvents.id })
      .from(socialGrowthDailyActionEvents)
      .where(
        and(
          eq(socialGrowthDailyActionEvents.tenantId, input.tenantId),
          eq(socialGrowthDailyActionEvents.actionId, row.id),
          eq(socialGrowthDailyActionEvents.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (priorEvent) return actionView(row);

    const existingRefs = Array.isArray(row.sourceRefsJson)
      ? row.sourceRefsJson
      : [];
    const alreadyLinked = existingRefs.some(ref =>
      ref.sourceType === "auto_review_run" && ref.sourceId === run.id
    );
    const nextRefs = alreadyLinked
      ? existingRefs
      : [
          ...existingRefs,
          {
            sourceType: "auto_review_run",
            sourceId: run.id,
            workerJobId: worker?.id ?? null,
            productId: run.productId,
            status: worker?.status ?? run.status,
          },
        ];
    const [updated] = await tx
      .update(socialGrowthDailyActions)
      .set({
        sourceRefsJson: nextRefs,
        updatedAt: nextSocialGrowthActionUpdatedAt(row.updatedAt, new Date()),
      })
      .where(
        and(
          eq(socialGrowthDailyActions.id, row.id),
          eq(socialGrowthDailyActions.tenantId, input.tenantId),
        ),
      )
      .returning();
    if (!updated) throw new TRPCError({ code: "CONFLICT", message: "Daily action changed. Reload the plan and retry." });

    await tx.insert(socialGrowthDailyActionEvents).values({
      tenantId: input.tenantId,
      actionId: row.id,
      actorUserId: input.userId,
      actorType: input.actorType ?? "user",
      eventType: input.actorType === "automation" ? "auto_review_linked" : "auto_review_prepared",
      fromState: row.state,
      toState: row.state,
      idempotencyKey,
      payloadJson: {
        requestId: input.requestId,
        autoReviewRunId: run.id,
        workerJobId: worker?.id ?? null,
      },
    });
    await tx.insert(apiAuditEvents).values({
      traceId: stableDigest([input.tenantId, input.userId, input.dailyActionId, run.id]).slice(0, 32),
      eventType: "social_growth_auto_review_prepared",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.linkPreparedAutoReviewRun",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: row.pageId,
        actionId: row.id,
        autoReviewRunId: run.id,
        workerJobId: worker?.id ?? null,
      },
    }).onConflictDoNothing();
    return actionView(updated);
  });
}
