import crypto from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  max,
  min,
  or,
  sql,
} from "drizzle-orm";

import {
  apiAuditEvents,
  marketplaceAutoReviewArtifacts,
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
  marketplaceProducts,
  socialPageAnalyticsDaily,
  socialPageDnaSnapshots,
  socialPageGrowthStrategies,
  socialPages,
  socialPostMetricObservations,
  socialPostAnalyticsSnapshots,
  socialPosts,
  uploadPostJobs,
  workerJobs,
} from "../../drizzle/schema";
import {
  socialGrowthStrategySchema,
  type SocialGrowthContentMemoryEntry,
  type SocialGrowthCoverageDay,
  type SocialGrowthProductInventoryItem,
  type SocialPageDnaObserved,
  type SocialPageDnaDimensions,
  type SocialPageDnaReadModel,
  type SocialGrowthAvailability,
  type SocialGrowthFreshness,
  type SocialGrowthMetric,
  type SocialGrowthStrategy,
} from "../../shared/socialGrowth";
import { getDb } from "../db";
import { listSocialAnalyticsPages } from "./socialAnalyticsService";
import { resolveSocialPublishingPostStatus } from "./socialPublishingService";
import {
  buildSocialGrowthDiagnostics,
  buildSocialGrowthAgeWindowPerformance,
  buildSocialGrowthCsvPerformanceReport,
  summarizeSocialGrowthCsvPerformance,
  buildSocialGrowthPerformanceCohorts,
  type SocialGrowthCohortPost,
} from "./socialGrowth/performanceWindows";
import { aggregatePageContentKeywords } from "./socialGrowth/pageContentKeywords";
import { readOptionalSocialGrowthSource } from "./socialGrowth/sourceAvailability";

const DNA_WINDOW_DAYS = 30;
const PAGE_POST_LIMIT = 5_000;
const CONTENT_MEMORY_LIMIT = 100;
const INVENTORY_LIMIT = 100;
const DEFAULT_PAGE_TIMEZONE = "Asia/Bangkok";
const ACTIVE_WORKER_STATUSES = new Set([
  "pending",
  "queued",
  "claimed",
  "preparing",
  "running",
  "uploading",
  "publishing",
  "indexing",
  "leased",
  "waiting_external",
  "retry_scheduled",
]);

type JsonRecord = Record<string, unknown>;
type GrowthPageAccess = Awaited<
  ReturnType<typeof listSocialAnalyticsPages>
>[number];
type ReconciliationRun = {
  id: string;
  productId: string;
  status: string;
  currentStage: string;
  outputMode: string;
  resultJson: JsonRecord;
  metadataJson: JsonRecord;
  createdAt: Date;
  updatedAt: Date;
};
type ReconciliationStage = {
  runId: string;
  status: string;
  outputJson: unknown;
};
type ReconciliationSnapshot = {
  providerPostId: string;
  snapshotDate: string;
  publishedAt: Date | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  capturedAt: Date;
};

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeHttpUrl(value: unknown): string | null {
  const candidate = readText(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function readTextArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter(
          (entry): entry is string =>
            typeof entry === "string" && Boolean(entry.trim())
        )
        .map(entry => entry.trim())
    : [];
}

function localPublishHour(
  value: Date | string | null | undefined,
  timezone: string
): number | null {
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(date)
    .find(part => part.type === "hour")?.value;
  const parsed = Number(hour);
  return Number.isInteger(parsed) && parsed >= 0 && parsed < 24 ? parsed : null;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stagedPlanFromMetadata(metadata: JsonRecord): JsonRecord {
  return record(record(metadata.stagedPipeline).plan);
}

function socialGrowthSeriesIds(
  details: JsonRecord,
  plan: JsonRecord
): string[] {
  const ids = [
    ...readTextArray(details.characterSeriesIds),
    ...(Array.isArray(plan.cast)
      ? plan.cast.map(member => readText(record(member).vdSeriesId))
      : []),
  ].filter((value): value is string => Boolean(value));
  return Array.from(new Set(ids)).slice(0, 30);
}

function importedCsvMetric(
  metrics: unknown,
  canonicalName: string
): { value: number; unit: string } | null {
  for (const value of Object.values(record(metrics))) {
    const metric = record(value);
    if (
      metric.canonicalName === canonicalName &&
      metric.status === "available" &&
      typeof metric.value === "number" &&
      Number.isFinite(metric.value)
    ) {
      return {
        value: metric.value,
        unit: readText(metric.unit) ?? "unknown",
      };
    }
  }
  return null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function bangkokDate(value = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function dateInTimezone(
  value: Date | string | null | undefined,
  timezone = DEFAULT_PAGE_TIMEZONE
): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const fields = Object.fromEntries(
      parts.map(part => [part.type, part.value])
    );
    return `${fields.year}-${fields.month}-${fields.day}`;
  } catch {
    return null;
  }
}

function validTimezone(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return value;
  } catch {
    return null;
  }
}

function postAgeDays(
  snapshotDate: string,
  publishedAt: Date | null
): number | null {
  if (!publishedAt || Number.isNaN(publishedAt.getTime())) return null;
  const snapshotDay = new Date(`${snapshotDate}T00:00:00.000Z`).getTime();
  if (Number.isNaN(snapshotDay)) return null;
  const publishedDay = Date.UTC(
    publishedAt.getUTCFullYear(),
    publishedAt.getUTCMonth(),
    publishedAt.getUTCDate()
  );
  if (snapshotDay < publishedDay) return null;
  return Math.max(1, Math.floor((snapshotDay - publishedDay) / 86_400_000) + 1);
}

function addDays(dateValue: string, days: number): string {
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function subtractDays(dateValue: string, days: number): string {
  return addDays(dateValue, -days);
}

export function metric(
  values: Array<number | null | undefined>,
  source: string,
  denominator = values.length
): SocialGrowthMetric {
  const known = values.filter(
    (value): value is number =>
      value !== null && value !== undefined && Number.isFinite(value)
  );
  const value = known.length
    ? known.reduce((sum, item) => sum + item, 0)
    : null;
  return {
    value,
    availability:
      known.length === 0
        ? "unavailable"
        : known.length < denominator
          ? "partial"
          : "available",
    sampleCount: known.length,
    source,
  };
}

function averageMetric(
  values: Array<number | null | undefined>,
  source: string,
  denominator = values.length
): SocialGrowthMetric {
  const known = values.filter(
    (value): value is number =>
      value !== null && value !== undefined && Number.isFinite(value)
  );
  return {
    value: known.length
      ? known.reduce((sum, item) => sum + item, 0) / known.length
      : null,
    availability: known.length
      ? known.length < denominator
        ? "partial"
        : "available"
      : "unavailable",
    sampleCount: known.length,
    source,
  };
}

function metricValue(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isReadyToPublishPost(post: {
  status: string;
  providerPostId: string | null;
  approvedByUserId: number | null;
  contentText: string | null;
  contentLink: string | null;
  mediaRefs: string[] | null;
  metadata: unknown;
}): boolean {
  return (
    resolveSocialPublishingPostStatus({
      status: post.status,
      providerPostId: post.providerPostId,
      metadata: post.metadata,
    }) === "draft" &&
    post.approvedByUserId !== null &&
    Boolean(
      post.contentText?.trim() ||
      post.contentLink?.trim() ||
      post.mediaRefs?.length
    )
  );
}

export function isVideoReadyStage(stage: {
  status: string;
  outputJson: unknown;
}): boolean {
  const output = record(stage.outputJson);
  const detail = record(output.statusDetail);
  return (
    stage.status === "blocked_needs_user" &&
    detail.state === "awaiting_user_render_submit"
  );
}

function stableDigest(value: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

function metricFreshness(
  lastCapturedAt: Date | string | null
): SocialGrowthFreshness {
  if (!lastCapturedAt) return "unknown";
  const capturedAt =
    lastCapturedAt instanceof Date ? lastCapturedAt : new Date(lastCapturedAt);
  if (Number.isNaN(capturedAt.getTime())) return "unknown";
  return Date.now() - capturedAt.getTime() <= 3 * 24 * 60 * 60 * 1000
    ? "fresh"
    : "stale";
}

async function requireAuthorizedPages(tenantId: string, userId: number) {
  const pages = await listSocialAnalyticsPages(tenantId, userId);
  return pages;
}

async function requireAuthorizedPage(
  tenantId: string,
  userId: number,
  pageId: number
): Promise<GrowthPageAccess> {
  const pages = await requireAuthorizedPages(tenantId, userId);
  const page = pages.find(candidate => candidate.id === pageId);
  if (!page) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });
  }
  return page;
}

async function requireDb() {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }
  return db;
}

async function loadAnalyticsReadiness(
  tenantId: string,
  pageIds: number[],
  pageAccessById: Map<number, GrowthPageAccess>
) {
  const db = await requireDb();
  if (!pageIds.length) return new Map();

  const start = subtractDays(bangkokDate(), DNA_WINDOW_DAYS - 1);
  const [dailySource, postSource] = await Promise.all([
    readOptionalSocialGrowthSource("social_page_analytics_daily", () =>
      db
        .select({
          pageId: socialPageAnalyticsDaily.pageId,
          count: sql<number>`count(*)::int`,
          firstDate: min(socialPageAnalyticsDaily.metricDate),
          lastCapturedAt: max(socialPageAnalyticsDaily.capturedAt),
        })
        .from(socialPageAnalyticsDaily)
        .where(
          and(
            eq(socialPageAnalyticsDaily.tenantId, tenantId),
            inArray(socialPageAnalyticsDaily.pageId, pageIds),
            gte(socialPageAnalyticsDaily.metricDate, start)
          )
        )
        .groupBy(socialPageAnalyticsDaily.pageId)
    ),
    readOptionalSocialGrowthSource("social_post_analytics_snapshots", () =>
      db
        .select({
          pageId: socialPostAnalyticsSnapshots.pageId,
          count: sql<number>`count(distinct ${socialPostAnalyticsSnapshots.providerPostId})::int`,
          lastCapturedAt: max(socialPostAnalyticsSnapshots.capturedAt),
        })
        .from(socialPostAnalyticsSnapshots)
        .where(
          and(
            eq(socialPostAnalyticsSnapshots.tenantId, tenantId),
            inArray(socialPostAnalyticsSnapshots.pageId, pageIds),
            gte(socialPostAnalyticsSnapshots.snapshotDate, start)
          )
        )
        .groupBy(socialPostAnalyticsSnapshots.pageId)
    ),
  ]);
  const dailyRows = dailySource.rows;
  const postRows = postSource.rows;
  const missingSources = [dailySource, postSource]
    .filter(source => source.sourceStatus === "missing_optional_source")
    .map(source => source.sourceName);

  const dailyByPage = new Map(dailyRows.map(row => [row.pageId, row]));
  const postsByPage = new Map(postRows.map(row => [row.pageId, row]));
  return new Map(
    pageIds.map(pageId => {
      const pageAccess = pageAccessById.get(pageId)!;
      const daily = dailyByPage.get(pageId);
      const posts = postsByPage.get(pageId);
      const pageAnalyticsDays = daily?.count ?? 0;
      const postAnalyticsPosts = posts?.count ?? 0;
      const hasDaily = pageAnalyticsDays > 0;
      const hasPost = postAnalyticsPosts > 0;
      const lastCapturedAt =
        [daily?.lastCapturedAt, posts?.lastCapturedAt]
          .filter((value): value is Date => value instanceof Date)
          .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;
      const analyticsAvailability: SocialGrowthAvailability =
        hasDaily && hasPost
          ? "available"
          : hasDaily || hasPost
            ? "partial"
            : "unavailable";
      return [
        pageId,
        {
          pageId,
          pageName: pageAccess.label,
          pageCategory: pageAccess.pageCategory,
          pageStatus: pageAccess.status,
          canAnalyze: pageAccess.canAnalyze,
          missingScopes: pageAccess.missingScopes,
          analyticsAvailability,
          analyticsFreshness: metricFreshness(lastCapturedAt),
          lastAnalyticsAt: toIso(lastCapturedAt),
          pageAnalyticsDays,
          postAnalyticsPosts,
          firstAnalyticsDate: daily?.firstDate ?? pageAccess.firstDataDate,
          missingSources,
        },
      ];
    })
  );
}

type PostReadRow = {
  id: number;
  tenantId: string;
  pageId: number;
  providerPostId: string | null;
  status: string;
  contentText: string | null;
  contentLink: string | null;
  mediaRefs: string[] | null;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  approvedByUserId: number | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type PageKeywordSnapshotRow = {
  providerPostId: string;
  publishedAt: Date | string | null;
  contentText: string | null;
  permalinkUrl: string | null;
};

async function loadPageKeywordSnapshotRows(
  tenantId: string,
  pageId: number
): Promise<{
  rows: PageKeywordSnapshotRow[];
  sourceStatus: "available" | "missing_optional_source";
}> {
  const db = await requireDb();
  const source = await readOptionalSocialGrowthSource(
    "social_post_analytics_snapshots",
    () =>
      db.execute(sql<PageKeywordSnapshotRow[]>`
        WITH latest_page_posts AS (
          SELECT DISTINCT ON ("providerPostId")
            "providerPostId" AS "providerPostId",
            "publishedAt" AS "publishedAt",
            "contentText" AS "contentText",
            "permalinkUrl" AS "permalinkUrl"
          FROM "social_post_analytics_snapshots"
          WHERE "tenantId" = ${tenantId}
            AND "pageId" = ${pageId}
            AND "providerPostId" <> ''
            AND "publishedAt" IS NOT NULL
          ORDER BY "providerPostId", "contentText" IS NOT NULL DESC,
            "snapshotDate" DESC, "capturedAt" DESC, "id" DESC
        )
        SELECT "providerPostId", "publishedAt", "contentText", "permalinkUrl"
        FROM latest_page_posts
        ORDER BY "publishedAt" DESC, "providerPostId"
        LIMIT ${PAGE_POST_LIMIT + 1}
      `)
  );
  return { rows: source.rows, sourceStatus: source.sourceStatus };
}

async function loadPublishedPagePostCount(
  tenantId: string,
  pageId: number
): Promise<number> {
  const db = await requireDb();
  const rows = await db
    .select({
      count: sql<number>`COUNT(DISTINCT ${socialPosts.providerPostId})::int`,
    })
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.tenantId, tenantId),
        eq(socialPosts.pageId, pageId),
        eq(socialPosts.status, "published"),
        sql`${socialPosts.providerPostId} IS NOT NULL AND ${socialPosts.providerPostId} <> ''`
      )
    );
  return Number(rows[0]?.count ?? 0);
}

async function loadReconciliationData(
  tenantId: string,
  userId: number,
  pageIds: number[],
  includeContentHistory = false
) {
  const db = await requireDb();
  if (!pageIds.length) {
    return {
      posts: [] as PostReadRow[],
      runsById: new Map<string, ReconciliationRun>(),
      stagesByRun: new Map<string, ReconciliationStage>(),
      activeWorkerRunIds: new Set<string>(),
      artifactsByRun: new Map<string, number>(),
      snapshotsByProviderPost: new Map<string, ReconciliationSnapshot>(),
    };
  }

  const posts = await db
    .select({
      id: socialPosts.id,
      tenantId: socialPosts.tenantId,
      pageId: socialPosts.pageId,
      providerPostId: socialPosts.providerPostId,
      status: socialPosts.status,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      mediaRefs: socialPosts.mediaRefs,
      scheduledAt: socialPosts.scheduledAt,
      publishedAt: socialPosts.publishedAt,
      approvedByUserId: socialPosts.approvedByUserId,
      metadata: socialPosts.metadata,
      createdAt: socialPosts.createdAt,
      updatedAt: socialPosts.updatedAt,
    })
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.tenantId, tenantId),
        inArray(socialPosts.pageId, pageIds)
      )
    )
    .orderBy(desc(socialPosts.updatedAt), desc(socialPosts.id))
    .limit(PAGE_POST_LIMIT);

  const runIds = Array.from(
    new Set(
      posts
        .map(post => readText(record(post.metadata).autoReviewRunId))
        .filter((id): id is string => Boolean(id))
    )
  );
  const runs: ReconciliationRun[] = runIds.length
    ? ((await db
        .select({
          id: marketplaceAutoReviewRuns.id,
          productId: marketplaceAutoReviewRuns.productId,
          status: marketplaceAutoReviewRuns.status,
          currentStage: marketplaceAutoReviewRuns.currentStage,
          outputMode: marketplaceAutoReviewRuns.outputMode,
          resultJson: marketplaceAutoReviewRuns.resultJson,
          metadataJson: marketplaceAutoReviewRuns.metadataJson,
          createdAt: marketplaceAutoReviewRuns.createdAt,
          updatedAt: marketplaceAutoReviewRuns.updatedAt,
        })
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.tenantId, tenantId),
            eq(marketplaceAutoReviewRuns.userId, userId),
            inArray(marketplaceAutoReviewRuns.id, runIds)
          )
        )) as ReconciliationRun[])
    : [];
  const authorizedRunIds = runs.map(run => run.id);

  let stages: ReconciliationStage[] = [];
  let workerRows: Array<{ runId: string | null; status: string }> = [];
  let artifactRows: Array<{ runId: string; id: string }> = [];
  let snapshots: ReconciliationSnapshot[] = [];
  const providerPostIds = posts
    .map(post => post.providerPostId)
    .filter((id): id is string => Boolean(id));
  if (includeContentHistory && providerPostIds.length) {
    const snapshotSource = await readOptionalSocialGrowthSource(
      "social_post_analytics_snapshots",
      () =>
        db
          .select({
            providerPostId: socialPostAnalyticsSnapshots.providerPostId,
            snapshotDate: socialPostAnalyticsSnapshots.snapshotDate,
            publishedAt: socialPostAnalyticsSnapshots.publishedAt,
            views: socialPostAnalyticsSnapshots.views,
            likes: socialPostAnalyticsSnapshots.likes,
            comments: socialPostAnalyticsSnapshots.comments,
            shares: socialPostAnalyticsSnapshots.shares,
            capturedAt: socialPostAnalyticsSnapshots.capturedAt,
          })
          .from(socialPostAnalyticsSnapshots)
          .where(
            and(
              eq(socialPostAnalyticsSnapshots.tenantId, tenantId),
              inArray(socialPostAnalyticsSnapshots.pageId, pageIds),
              inArray(
                socialPostAnalyticsSnapshots.providerPostId,
                providerPostIds
              )
            )
          )
          .orderBy(
            desc(socialPostAnalyticsSnapshots.snapshotDate),
            desc(socialPostAnalyticsSnapshots.capturedAt)
          )
          .limit(2_000)
    );
    snapshots = snapshotSource.rows as ReconciliationSnapshot[];
  }
  if (authorizedRunIds.length) {
    [stages, workerRows, artifactRows] = await Promise.all([
      db
        .select({
          runId: marketplaceAutoReviewStages.runId,
          status: marketplaceAutoReviewStages.status,
          outputJson: marketplaceAutoReviewStages.outputJson,
        })
        .from(marketplaceAutoReviewStages)
        .where(
          and(
            inArray(marketplaceAutoReviewStages.runId, authorizedRunIds),
            eq(marketplaceAutoReviewStages.stageKey, "render")
          )
        ) as Promise<ReconciliationStage[]>,
      db
        .select({
          runId: sql<string>`${workerJobs.inputJson}->>'runId'`,
          status: workerJobs.status,
        })
        .from(workerJobs)
        .where(
          and(
            eq(workerJobs.tenantId, tenantId),
            eq(workerJobs.jobType, "marketplace.auto_review.execute"),
            inArray(
              sql<string>`${workerJobs.inputJson}->>'runId'`,
              authorizedRunIds
            )
          )
        ) as Promise<Array<{ runId: string | null; status: string }>>,
      db
        .select({
          runId: marketplaceAutoReviewArtifacts.runId,
          id: marketplaceAutoReviewArtifacts.id,
        })
        .from(marketplaceAutoReviewArtifacts)
        .where(
          and(
            inArray(marketplaceAutoReviewArtifacts.runId, authorizedRunIds),
            eq(
              marketplaceAutoReviewArtifacts.artifactKind,
              "publishable_asset_package"
            ),
            eq(marketplaceAutoReviewArtifacts.status, "ready")
          )
        ) as Promise<Array<{ runId: string; id: string }>>,
    ]);
  }

  const runsById = new Map<string, ReconciliationRun>(
    runs.map(run => [run.id, run])
  );
  const stagesByRun = new Map<string, ReconciliationStage>(
    stages.map(stage => [stage.runId, stage])
  );
  const activeWorkerRunIds = new Set(
    workerRows
      .filter(row => ACTIVE_WORKER_STATUSES.has(String(row.status)))
      .map(row => row.runId)
      .filter((runId): runId is string => Boolean(runId))
  );
  const artifactsByRun = new Map<string, number>();
  for (const artifact of artifactRows) {
    artifactsByRun.set(
      artifact.runId,
      (artifactsByRun.get(artifact.runId) ?? 0) + 1
    );
  }
  const snapshotsByProviderPost = new Map<string, ReconciliationSnapshot>();
  for (const snapshot of snapshots) {
    if (!snapshotsByProviderPost.has(snapshot.providerPostId)) {
      snapshotsByProviderPost.set(snapshot.providerPostId, snapshot);
    }
  }

  return {
    posts,
    runsById,
    stagesByRun,
    activeWorkerRunIds,
    artifactsByRun,
    snapshotsByProviderPost,
  };
}

export function buildCoverage(
  pageIds: number[],
  posts: PostReadRow[],
  runsById: Map<
    string,
    { id: string; productId: string; status: string; currentStage: string }
  >,
  stagesByRun: Map<string, { status: string; outputJson: unknown }>,
  activeWorkerRunIds: Set<string>,
  days = 3,
  timezoneByPage = new Map<number, string>()
): Map<number, SocialGrowthCoverageDay[]> {
  const coverage = new Map<number, SocialGrowthCoverageDay[]>();
  for (const pageId of pageIds) {
    const today =
      dateInTimezone(new Date(), timezoneByPage.get(pageId)) ?? bangkokDate();
    coverage.set(
      pageId,
      Array.from({ length: days + 1 }, (_, index) => ({
        date: addDays(today, index),
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 0,
        unknown: 0,
      }))
    );
  }

  const byPageAndDate = (pageId: number, date: string | null) =>
    date ? coverage.get(pageId)?.find(day => day.date === date) : undefined;
  for (const post of posts) {
    if (post.status === "published") {
      const day = byPageAndDate(
        post.pageId,
        dateInTimezone(post.publishedAt, timezoneByPage.get(post.pageId))
      );
      if (day) day.published += 1;
    }
    const scheduledDate = dateInTimezone(
      post.scheduledAt,
      timezoneByPage.get(post.pageId)
    );
    const scheduledDay = byPageAndDate(post.pageId, scheduledDate);
    if (scheduledDay && post.status === "scheduled") {
      if (post.providerPostId) scheduledDay.scheduledVerified += 1;
      else scheduledDay.scheduledUnverified += 1;
    } else if (scheduledDay && post.status === "draft") {
      if (isReadyToPublishPost(post)) scheduledDay.readyToPublish += 1;
      else scheduledDay.planned += 1;
    } else if (
      scheduledDay &&
      !["published", "failed", "cancelled", "canceled"].includes(post.status)
    ) {
      scheduledDay.unknown += 1;
    }
  }

  const pageRunIds = new Map<number, Set<string>>();
  for (const post of posts) {
    const runId = readText(record(post.metadata).autoReviewRunId);
    if (!runId || !runsById.has(runId)) continue;
    const ids = pageRunIds.get(post.pageId) ?? new Set<string>();
    ids.add(runId);
    pageRunIds.set(post.pageId, ids);
  }
  for (const [pageId, runIds] of pageRunIds) {
    const todayRow = coverage.get(pageId)?.[0];
    if (!todayRow) continue;
    for (const runId of runIds) {
      const stage = stagesByRun.get(runId);
      if (stage && isVideoReadyStage(stage)) todayRow.videoReady += 1;
      else if (activeWorkerRunIds.has(runId)) todayRow.production += 1;
      else {
        const run = runsById.get(runId);
        if (
          run &&
          ["queued", "running", "waiting_provider", "processing"].includes(
            run.status
          )
        ) {
          todayRow.unknown += 1;
        }
      }
    }
  }

  for (const pageDays of coverage.values()) {
    for (const day of pageDays) {
      const known =
        day.planned +
        day.production +
        day.scheduledVerified +
        day.scheduledUnverified +
        day.readyToPublish +
        day.videoReady +
        day.published;
      if (known === 0 && day.unknown === 0) day.missing = 1;
    }
  }
  return coverage;
}

async function loadCoverageForPages(
  tenantId: string,
  userId: number,
  pageIds: number[]
) {
  const db = await requireDb();
  const pageRows = pageIds.length
    ? await db
        .select({ id: socialPages.id, metadata: socialPages.metadata })
        .from(socialPages)
        .where(
          and(
            eq(socialPages.tenantId, tenantId),
            inArray(socialPages.id, pageIds)
          )
        )
    : [];
  const timezoneByPage = new Map<number, string>();
  for (const row of pageRows) {
    const timezone = validTimezone(record(row.metadata).timezone);
    if (timezone) timezoneByPage.set(row.id, timezone);
  }
  const reconciliation = await loadReconciliationData(
    tenantId,
    userId,
    pageIds
  );
  return buildCoverage(
    pageIds,
    reconciliation.posts,
    reconciliation.runsById,
    reconciliation.stagesByRun,
    reconciliation.activeWorkerRunIds,
    3,
    timezoneByPage
  );
}

export async function getSocialGrowthOverview(
  tenantId: string,
  userId: number
) {
  const pages = await requireAuthorizedPages(tenantId, userId);
  const pageIds = pages.map(page => page.id);
  const accessByPage = new Map(pages.map(page => [page.id, page]));
  const [readinessByPage, coverageByPage, unattributedPublishing] =
    await Promise.all([
      loadAnalyticsReadiness(tenantId, pageIds, accessByPage),
      loadCoverageForPages(tenantId, userId, pageIds),
      getUnattributedPublishingSummary(tenantId, userId),
    ]);

  const items = pages.map(page => {
    const readiness = readinessByPage.get(page.id)!;
    const coverage = coverageByPage.get(page.id) ?? [];
    return {
      ...readiness,
      coverage,
      needsAttention:
        coverage.some(day => day.missing > 0 || day.unknown > 0) ||
        readiness.analyticsFreshness === "stale" ||
        readiness.analyticsAvailability === "unavailable",
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    timezone: "Asia/Bangkok",
    horizonDays: 3,
    pageCount: items.length,
    pages: items,
    totals: {
      pagesNeedingAttention: items.filter(page => page.needsAttention).length,
      pagesNeedingCoverage: items.filter(page =>
        page.coverage.some(day => day.missing > 0 || day.unknown > 0)
      ).length,
      pagesWithStaleAnalytics: items.filter(
        page => page.analyticsFreshness === "stale"
      ).length,
      pagesWithoutAnalytics: items.filter(
        page => page.analyticsAvailability === "unavailable"
      ).length,
      productionJobs: items.reduce(
        (sum, page) =>
          sum + page.coverage.reduce((count, day) => count + day.production, 0),
        0
      ),
      videoReadyJobs: items.reduce(
        (sum, page) =>
          sum + page.coverage.reduce((count, day) => count + day.videoReady, 0),
        0
      ),
      readyToPublishPosts: items.reduce(
        (sum, page) =>
          sum +
          page.coverage.reduce((count, day) => count + day.readyToPublish, 0),
        0
      ),
    },
    unattributedPublishing,
  };
}

async function getUnattributedPublishingSummary(
  tenantId: string,
  userId: number
) {
  const db = await requireDb();
  const [uploadPostStatusRows, uploadWorkerRows] = await Promise.all([
    db
      .select({
        status: uploadPostJobs.status,
        count: sql<number>`count(*)::int`,
      })
      .from(uploadPostJobs)
      .where(
        and(
          eq(uploadPostJobs.tenantId, tenantId),
          eq(uploadPostJobs.userId, userId)
        )
      )
      .groupBy(uploadPostJobs.status),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(workerJobs)
      .where(
        and(
          eq(workerJobs.tenantId, tenantId),
          eq(workerJobs.requestedByUserId, userId),
          eq(workerJobs.jobType, "social.upload_post.publish"),
          inArray(workerJobs.status, Array.from(ACTIVE_WORKER_STATUSES))
        )
      ),
  ]);
  return {
    uploadPostJobs: uploadPostStatusRows.reduce(
      (sum, row) => sum + row.count,
      0
    ),
    uploadPostJobsByStatus: Object.fromEntries(
      uploadPostStatusRows.map(row => [row.status, row.count])
    ),
    activeUploadWorkerJobs: uploadWorkerRows[0]?.count ?? 0,
    attribution:
      "Upload Post jobs do not have a confirmed Social Page foreign key and are kept outside per-Page coverage.",
  };
}

async function loadPageSourceRows(
  tenantId: string,
  userId: number,
  pageId: number
) {
  const db = await requireDb();
  const page = await db
    .select({
      id: socialPages.id,
      pageName: socialPages.pageName,
      pageCategory: socialPages.pageCategory,
      metadata: socialPages.metadata,
    })
    .from(socialPages)
    .where(and(eq(socialPages.id, pageId), eq(socialPages.tenantId, tenantId)))
    .limit(1);
  if (!page[0])
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });

  const today = bangkokDate();
  const windowStart = subtractDays(today, DNA_WINDOW_DAYS - 1);
  const [dailySource, publishedRows] = await Promise.all([
    readOptionalSocialGrowthSource("social_page_analytics_daily", () =>
      db
        .select({
          metricDate: socialPageAnalyticsDaily.metricDate,
          views: socialPageAnalyticsDaily.views,
          likes: socialPageAnalyticsDaily.likes,
          engagements: socialPageAnalyticsDaily.engagements,
          follows: socialPageAnalyticsDaily.follows,
          capturedAt: socialPageAnalyticsDaily.capturedAt,
        })
        .from(socialPageAnalyticsDaily)
        .where(
          and(
            eq(socialPageAnalyticsDaily.tenantId, tenantId),
            eq(socialPageAnalyticsDaily.pageId, pageId),
            gte(socialPageAnalyticsDaily.metricDate, windowStart)
          )
        )
        .orderBy(asc(socialPageAnalyticsDaily.metricDate))
    ),
    db
      .select({
        id: socialPosts.id,
        providerPostId: socialPosts.providerPostId,
        publishedAt: socialPosts.publishedAt,
        contentText: socialPosts.contentText,
        mediaRefs: socialPosts.mediaRefs,
        metadata: socialPosts.metadata,
      })
      .from(socialPosts)
      .where(
        and(
          eq(socialPosts.tenantId, tenantId),
          eq(socialPosts.pageId, pageId),
          eq(socialPosts.status, "published"),
          gte(socialPosts.publishedAt, new Date(`${windowStart}T00:00:00.000Z`))
        )
      )
      .orderBy(desc(socialPosts.publishedAt), desc(socialPosts.id))
      .limit(PAGE_POST_LIMIT),
  ]);
  const dailyRows = dailySource.rows;

  const providerPostIds = Array.from(
    new Set(
      publishedRows
        .map(post => post.providerPostId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const snapshotSource = providerPostIds.length
    ? await readOptionalSocialGrowthSource(
        "social_post_analytics_snapshots",
        () =>
          db
            .select({
              providerPostId: socialPostAnalyticsSnapshots.providerPostId,
              snapshotDate: socialPostAnalyticsSnapshots.snapshotDate,
              publishedAt: socialPostAnalyticsSnapshots.publishedAt,
              views: socialPostAnalyticsSnapshots.views,
              likes: socialPostAnalyticsSnapshots.likes,
              comments: socialPostAnalyticsSnapshots.comments,
              shares: socialPostAnalyticsSnapshots.shares,
              mediaType: socialPostAnalyticsSnapshots.mediaType,
              capturedAt: socialPostAnalyticsSnapshots.capturedAt,
            })
            .from(socialPostAnalyticsSnapshots)
            .where(
              and(
                eq(socialPostAnalyticsSnapshots.tenantId, tenantId),
                eq(socialPostAnalyticsSnapshots.pageId, pageId),
                inArray(
                  socialPostAnalyticsSnapshots.providerPostId,
                  providerPostIds
                ),
                gte(socialPostAnalyticsSnapshots.snapshotDate, windowStart)
              )
            )
            .orderBy(
              desc(socialPostAnalyticsSnapshots.snapshotDate),
              desc(socialPostAnalyticsSnapshots.capturedAt)
            )
      )
    : {
        rows: [],
        sourceName: "social_post_analytics_snapshots",
        sourceStatus: "available" as const,
      };
  const snapshots = snapshotSource.rows;

  const observationSource = providerPostIds.length
    ? await readOptionalSocialGrowthSource(
        "social_post_metric_observations",
        () =>
          db
            .select({
              providerPostId: socialPostMetricObservations.providerPostId,
              sourceType: socialPostMetricObservations.sourceType,
              captureKind: socialPostMetricObservations.captureKind,
              ageCheckpoint: socialPostMetricObservations.ageCheckpoint,
              capturedAt: socialPostMetricObservations.capturedAt,
              importedAt: socialPostMetricObservations.importedAt,
              createdAt: socialPostMetricObservations.createdAt,
              metrics: socialPostMetricObservations.metrics,
            })
            .from(socialPostMetricObservations)
            .where(
              and(
                eq(socialPostMetricObservations.tenantId, tenantId),
                eq(socialPostMetricObservations.pageId, pageId),
                inArray(
                  socialPostMetricObservations.providerPostId,
                  providerPostIds
                ),
                inArray(socialPostMetricObservations.sourceType, [
                  "meta_api",
                  "meta_csv",
                ])
              )
            )
            .orderBy(desc(socialPostMetricObservations.createdAt))
            .limit(PAGE_POST_LIMIT * 4)
      )
    : {
        rows: [],
        sourceName: "social_post_metric_observations",
        sourceStatus: "available" as const,
      };
  const csvObservationSource = await readOptionalSocialGrowthSource(
    "social_post_metric_observations",
    () =>
      db
        .select({
          providerPostId: socialPostMetricObservations.providerPostId,
          sourceFileDigest: socialPostMetricObservations.sourceFileDigest,
          sourceFileName: socialPostMetricObservations.sourceFileName,
          importedAt: socialPostMetricObservations.importedAt,
          sourceDefinition: socialPostMetricObservations.sourceDefinition,
          metrics: socialPostMetricObservations.metrics,
        })
        .from(socialPostMetricObservations)
        .where(
          and(
            eq(socialPostMetricObservations.tenantId, tenantId),
            eq(socialPostMetricObservations.pageId, pageId),
            eq(socialPostMetricObservations.sourceType, "meta_csv"),
            eq(socialPostMetricObservations.captureKind, "import")
          )
        )
        .orderBy(
          desc(socialPostMetricObservations.importedAt),
          desc(socialPostMetricObservations.createdAt)
        )
        .limit(PAGE_POST_LIMIT * 4)
  );
  const csvObservationRows = csvObservationSource.rows;
  const publishedAtByPost = new Map(
    publishedRows
      .filter(post => post.providerPostId)
      .map(post => [post.providerPostId!, post.publishedAt])
  );
  const ageCheckpointObservations = observationSource.rows
    .filter(
      row =>
        row.sourceType === "meta_api" &&
        row.captureKind === "age_checkpoint" &&
        row.providerPostId &&
        row.capturedAt
    )
    .map(row => ({
      providerPostId: row.providerPostId!,
      publishedAt: publishedAtByPost.get(row.providerPostId!) ?? null,
      capturedAt: row.capturedAt!,
      ageCheckpoint: row.ageCheckpoint,
      metrics: record(row.metrics),
    }));
  const latestCsvObservationByPost = new Map<
    string,
    (typeof csvObservationRows)[number]
  >();
  for (const row of csvObservationRows) {
    if (!row.providerPostId) continue;
    const existing = latestCsvObservationByPost.get(row.providerPostId);
    const importedAt = row.importedAt?.getTime() ?? 0;
    const existingImportedAt = existing?.importedAt?.getTime() ?? 0;
    const nextMetrics = JSON.stringify(record(row.metrics));
    const existingMetrics = JSON.stringify(record(existing?.metrics));
    if (
      !existing ||
      importedAt > existingImportedAt ||
      (importedAt === existingImportedAt &&
        nextMetrics.localeCompare(existingMetrics) > 0)
    ) {
      latestCsvObservationByPost.set(row.providerPostId, row);
    }
  }
  const durationSecondsByPost = new Map<string, number>();
  for (const [providerPostId, row] of latestCsvObservationByPost) {
    const metric = importedCsvMetric(row.metrics, "duration");
    if (!metric) continue;
    const seconds =
      metric.unit === "minutes"
        ? metric.value * 60
        : metric.unit === "milliseconds"
          ? metric.value / 1_000
          : metric.value;
    if (seconds >= 0 && Number.isFinite(seconds)) {
      durationSecondsByPost.set(providerPostId, seconds);
    }
  }

  const snapshotsByPost = new Map<string, (typeof snapshots)[number]>();
  for (const snapshot of snapshots) {
    if (!snapshotsByPost.has(snapshot.providerPostId))
      snapshotsByPost.set(snapshot.providerPostId, snapshot);
  }
  const audiencePerformanceWindows = buildSocialGrowthAgeWindowPerformance(
    publishedRows.map(post => ({
      providerPostId: post.providerPostId,
      publishedAt: post.publishedAt,
    })),
    ageCheckpointObservations,
    new Date()
  );
  const supplementalPerformance = summarizeSocialGrowthCsvPerformance(
    csvObservationRows
      .filter(row => row.providerPostId)
      .map(row => ({
        providerPostId: row.providerPostId,
        importedAt: row.importedAt,
        metrics: record(row.metrics),
      })),
    latestCsvObservationByPost.size
  );
  const csvPerformance = buildSocialGrowthCsvPerformanceReport(
    csvObservationRows.map(row => ({
      providerPostId: row.providerPostId,
      importedAt: row.importedAt,
      sourceFileName: row.sourceFileName,
      sourceFileDigest: row.sourceFileDigest,
      sourceDefinition: record(row.sourceDefinition),
      metrics: record(row.metrics),
    })),
    validTimezone(record(page[0].metadata).timezone) ?? DEFAULT_PAGE_TIMEZONE
  );
  const runIds = Array.from(
    new Set(
      publishedRows
        .map(post => readText(record(post.metadata).autoReviewRunId))
        .filter((id): id is string => Boolean(id))
    )
  );
  const linkedRuns = runIds.length
    ? await db
        .select({
          id: marketplaceAutoReviewRuns.id,
          productId: marketplaceAutoReviewRuns.productId,
          metadataJson: marketplaceAutoReviewRuns.metadataJson,
        })
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.tenantId, tenantId),
            eq(marketplaceAutoReviewRuns.userId, userId),
            inArray(marketplaceAutoReviewRuns.id, runIds)
          )
        )
    : [];
  const linkedProductIds = Array.from(
    new Set(
      linkedRuns
        .map(run => run.productId)
        .filter((productId): productId is string => Boolean(productId))
    )
  );
  const categories = linkedProductIds.length
    ? await db
        .select({
          category: marketplaceProducts.productCategory,
          productId: marketplaceProducts.id,
        })
        .from(marketplaceProducts)
        .where(
          and(
            inArray(marketplaceProducts.id, linkedProductIds),
            or(
              eq(marketplaceProducts.tenantId, tenantId),
              and(
                eq(marketplaceProducts.userId, userId),
                isNull(marketplaceProducts.tenantId)
              )
            )
          )
        )
    : [];

  const linkedRunById = new Map(linkedRuns.map(run => [run.id, run]));
  const categoryByProductId = new Map(
    categories
      .filter(row => row.category)
      .map(row => [row.productId, row.category!])
  );

  const pageTimezone =
    validTimezone(record(page[0].metadata).timezone) ?? DEFAULT_PAGE_TIMEZONE;
  const formatMix: Record<string, number> = {};
  const cohortPosts: SocialGrowthCohortPost[] = [];
  const addCohortDimension = (
    dimensions: SocialGrowthCohortPost["dimensions"],
    dimension: string,
    value: unknown,
    provenance: SocialGrowthCohortPost["dimensions"][number]["provenance"]
  ) => {
    const normalized = readText(value);
    if (!normalized || normalized.toLowerCase() === "unknown") return;
    dimensions.push({ dimension, value: normalized, provenance });
  };
  for (const post of publishedRows) {
    const metadata = record(post.metadata);
    const analyticsSnapshot = post.providerPostId
      ? snapshotsByPost.get(post.providerPostId)
      : null;
    const runId = readText(metadata.autoReviewRunId);
    const run = runId ? linkedRunById.get(runId) : null;
    const runMetadata = record(run?.metadataJson);
    const details = { ...runMetadata, ...metadata };
    const plan = stagedPlanFromMetadata(runMetadata);
    const creativeMetadata = record(
      plan.creativeMetadata ?? details.creativeMetadata
    );
    const dimensions: SocialGrowthCohortPost["dimensions"] = [];
    const contentProvenance = record(details.contentProvenance);
    const contentKeywordProvenance = readText(
      contentProvenance.contentKeywords
    );
    if (
      contentKeywordProvenance === "source_fact" ||
      contentKeywordProvenance === "user_override"
    ) {
      for (const keyword of readTextArray(details.contentKeywords)) {
        addCohortDimension(
          dimensions,
          "contentKeyword",
          keyword,
          contentKeywordProvenance
        );
      }
    }
    const contentTopicProvenance = readText(contentProvenance.contentTopic);
    if (
      (contentTopicProvenance === "source_fact" ||
        contentTopicProvenance === "user_override") &&
      readText(details.contentTopic)
    ) {
      addCohortDimension(
        dimensions,
        "contentKeyword",
        details.contentTopic,
        contentTopicProvenance
      );
    }
    const format =
      readText(metadata.publicationFormat) ??
      readText(record(metadata.snapshot).publicationFormat) ??
      readText(analyticsSnapshot?.mediaType) ??
      (post.mediaRefs?.length ? "media_post" : "unknown");
    formatMix[format] = (formatMix[format] ?? 0) + 1;
    const seenHashtags = new Set<string>();
    for (const match of (post.contentText ?? "")
      .normalize("NFKC")
      .matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)) {
      const hashtag = readText(match[1]);
      if (!hashtag) continue;
      const key = hashtag.toLocaleLowerCase();
      if (seenHashtags.has(key)) continue;
      seenHashtags.add(key);
      addCohortDimension(
        dimensions,
        "publishingHashtag",
        hashtag,
        "source_fact"
      );
      addCohortDimension(
        dimensions,
        "publishingHashtagFormat",
        JSON.stringify([hashtag.toLocaleLowerCase(), format]),
        "source_fact"
      );
    }

    addCohortDimension(dimensions, "format", format, "source_fact");
    addCohortDimension(
      dimensions,
      "contentMode",
      details.contentMode ?? plan.contentMode,
      run ? "source_fact" : "hypothesis"
    );
    addCohortDimension(
      dimensions,
      "reviewFormat",
      details.reviewFormat,
      run ? "source_fact" : "hypothesis"
    );
    if (run) {
      addCohortDimension(
        dimensions,
        "productId",
        run.productId ?? "N/A",
        "source_fact"
      );
      if (run.productId) {
        addCohortDimension(
          dimensions,
          "productCategory",
          categoryByProductId.get(run.productId),
          "source_fact"
        );
      }
    }
    addCohortDimension(
      dimensions,
      "emotionalTone",
      details.emotionalTone,
      run ? "source_fact" : "hypothesis"
    );
    addCohortDimension(
      dimensions,
      "storyStructure",
      details.storyStructure ?? details.storytellingStructure,
      run ? "source_fact" : "hypothesis"
    );
    for (const seriesId of socialGrowthSeriesIds(details, plan)) {
      addCohortDimension(dimensions, "seriesId", seriesId, "source_fact");
    }
    const cast = Array.isArray(plan.cast) ? plan.cast.map(record) : [];
    for (const member of cast) {
      addCohortDimension(
        dimensions,
        "characterId",
        member.vdCharacterId ?? member.characterId,
        run ? "source_fact" : "hypothesis"
      );
    }
    for (const characterId of readTextArray(details.characterReferences)) {
      addCohortDimension(
        dimensions,
        "characterId",
        characterId,
        run ? "source_fact" : "hypothesis"
      );
    }
    for (const [key, dimension] of [
      ["presentationStyle", "presentationStyle"],
      ["narrativeApproach", "narrativeApproach"],
      ["knowledgeTopic", "knowledgeTopic"],
      ["productIntegrationStrategy", "productIntegrationStrategy"],
      ["productExposureLevel", "productExposureLevel"],
      ["visualEntertainmentFormat", "visualEntertainmentFormat"],
    ] as const) {
      addCohortDimension(
        dimensions,
        dimension,
        creativeMetadata[key],
        "hypothesis"
      );
    }
    const importedDurationSeconds =
      durationSecondsByPost.get(post.providerPostId ?? "") ?? null;
    const actualDurationSeconds = readFiniteNumber(
      details.actualDurationSeconds
    );
    const durationSeconds =
      importedDurationSeconds ??
      actualDurationSeconds ??
      readFiniteNumber(details.durationSeconds) ??
      readFiniteNumber(details.videoDurationSeconds);
    if (durationSeconds !== null) {
      const durationBucket =
        durationSeconds < 15
          ? "under_15s"
          : durationSeconds <= 30
            ? "15_30s"
            : durationSeconds <= 60
              ? "31_60s"
              : "over_60s";
      addCohortDimension(
        dimensions,
        "durationBucket",
        durationBucket,
        importedDurationSeconds !== null ||
          (run && actualDurationSeconds !== null)
          ? "source_fact"
          : "hypothesis"
      );
    }
    const publishHour = localPublishHour(post.publishedAt, pageTimezone);
    if (publishHour !== null) {
      addCohortDimension(
        dimensions,
        "publishHourLocal",
        `${String(publishHour).padStart(2, "0")}:00`,
        "source_fact"
      );
    }
    addCohortDimension(
      dimensions,
      "videoModel",
      details.videoModel,
      run ? "source_fact" : "hypothesis"
    );
    cohortPosts.push({
      providerPostId: post.providerPostId,
      publishedAt: post.publishedAt,
      dimensions,
    });
  }
  const contentMetadataKeys = [
    "format",
    "contentMode",
    "reviewFormat",
    "contentKeyword",
    "productId",
    "productCategory",
    "emotionalTone",
    "storyStructure",
    "seriesId",
    "characterId",
    "presentationStyle",
    "narrativeApproach",
    "knowledgeTopic",
    "productIntegrationStrategy",
    "productExposureLevel",
    "visualEntertainmentFormat",
    "durationBucket",
    "publishHourLocal",
    "videoModel",
  ];
  const metadataCoverage = Object.fromEntries(
    contentMetadataKeys.map(dimension => {
      const verifiedPosts = new Set<string>();
      const hypothesisPosts = new Set<string>();
      for (const [index, post] of cohortPosts.entries()) {
        const entries = post.dimensions.filter(
          item => item.dimension === dimension
        );
        if (entries.some(item => item.provenance !== "hypothesis")) {
          verifiedPosts.add(post.providerPostId ?? `post:${index}`);
        } else if (entries.length) {
          hypothesisPosts.add(post.providerPostId ?? `post:${index}`);
        }
      }
      return [
        dimension,
        {
          verified: verifiedPosts.size,
          hypothesis: hypothesisPosts.size,
          unknown: Math.max(
            0,
            publishedRows.length - verifiedPosts.size - hypothesisPosts.size
          ),
          eligible: publishedRows.length,
        },
      ];
    })
  );
  const performanceCohorts = buildSocialGrowthPerformanceCohorts(
    cohortPosts,
    ageCheckpointObservations,
    new Date()
  );
  const categoryPostCounts = new Map<string, number>();
  let attributedCategoryPostCount = 0;
  for (const post of cohortPosts) {
    const postCategories = new Set(
      post.dimensions
        .filter(dimension => dimension.dimension === "productCategory")
        .map(dimension => dimension.value)
    );
    if (postCategories.size) attributedCategoryPostCount += 1;
    for (const category of postCategories) {
      categoryPostCounts.set(
        category,
        (categoryPostCounts.get(category) ?? 0) + 1
      );
    }
  }
  const productCategoryProduction = Array.from(categoryPostCounts.entries())
    .map(([category, postCount]) => ({
      category,
      postCount,
      attributedPostCount: attributedCategoryPostCount,
      productionShare: attributedCategoryPostCount
        ? postCount / attributedCategoryPostCount
        : 0,
    }))
    .sort(
      (left, right) =>
        right.postCount - left.postCount ||
        left.category.localeCompare(right.category)
    );
  const topProductCategories = productCategoryProduction
    .slice(0, 8)
    .map(item => item.category);
  const evidence = [
    {
      source: "social_page_analytics_daily",
      sampleCount: dailyRows.length,
      from: dailyRows[0]?.metricDate ?? null,
      to: dailyRows.at(-1)?.metricDate ?? null,
      fields: ["views", "likes", "engagements", "follows"],
      sourceStatus: dailySource.sourceStatus,
    },
    {
      source: "social_post_analytics_snapshots",
      sampleCount: snapshotsByPost.size,
      from: snapshots.length
        ? snapshots.reduce(
            (first, row) =>
              row.snapshotDate < first ? row.snapshotDate : first,
            snapshots[0].snapshotDate
          )
        : null,
      to: snapshots.length
        ? snapshots.reduce(
            (last, row) => (row.snapshotDate > last ? row.snapshotDate : last),
            snapshots[0].snapshotDate
          )
        : null,
      fields: ["views", "likes", "comments", "shares", "publishedAt"],
      sourceStatus: snapshotSource.sourceStatus,
    },
    {
      source: "social_posts",
      sampleCount: publishedRows.length,
      from: publishedRows.length
        ? dateInTimezone(publishedRows.at(-1)?.publishedAt)
        : null,
      to: publishedRows.length
        ? dateInTimezone(publishedRows[0]?.publishedAt)
        : null,
      fields: ["status", "publishedAt", "providerPostId", "mediaRefs"],
      sourceStatus: "available",
    },
    {
      source: "social_post_metric_observations",
      sampleCount: observationSource.rows.length,
      from:
        observationSource.rows
          .map(row => toIso(row.capturedAt ?? row.importedAt))
          .filter((value): value is string => Boolean(value))
          .sort()[0] ?? null,
      to:
        observationSource.rows
          .map(row => toIso(row.capturedAt ?? row.importedAt))
          .filter((value): value is string => Boolean(value))
          .sort()
          .at(-1) ?? null,
      fields: ["sourceType", "captureKind", "ageCheckpoint", "metrics"],
      sourceStatus: observationSource.sourceStatus,
    },
    {
      source: "social_post_metric_observations.meta_csv_import",
      sampleCount: csvPerformance.importedPosts,
      from: csvPerformance.publishedAt.from,
      to: csvPerformance.publishedAt.to,
      fields: [
        "providerPostId",
        "contentType",
        "views",
        "reactions",
        "comments",
        "shares",
        "watch_time",
        "follows",
        "sourceFileName",
      ],
      sourceStatus: csvObservationSource.sourceStatus,
    },
  ];
  const rawMetrics = {
    dailyRows: dailyRows.map(row => ({
      date: row.metricDate,
      views: row.views,
      likes: row.likes,
      engagements: row.engagements,
      follows: row.follows,
      capturedAt: row.capturedAt.toISOString(),
    })),
    posts: publishedRows.map(post => ({
      id: post.id,
      providerPostId: post.providerPostId,
      publishedAt: toIso(post.publishedAt),
      format: readText(record(post.metadata).publicationFormat),
      metrics: post.providerPostId
        ? (snapshotsByPost.get(post.providerPostId) ?? null)
        : null,
      linkedRunId: readText(record(post.metadata).autoReviewRunId),
    })),
    categories,
    audiencePerformanceWindows,
    performanceCohorts,
    supplementalPerformance,
    csvPerformance,
    metadataCoverage,
  };
  const latestViews = Array.from(snapshotsByPost.values()).map(row =>
    metricValue(row.views)
  );
  const latestLikes = Array.from(snapshotsByPost.values()).map(row =>
    metricValue(row.likes)
  );
  const normalizedViewsPerDay = Array.from(snapshotsByPost.values()).map(
    row => {
      const publishedAt =
        row.publishedAt instanceof Date
          ? row.publishedAt
          : row.publishedAt
            ? new Date(row.publishedAt)
            : null;
      const ageDays = postAgeDays(row.snapshotDate, publishedAt);
      if (ageDays === null || row.views === null) return null;
      return Number(row.views) / ageDays;
    }
  );
  const sourceDigest = stableDigest({
    page: page[0],
    windowStart,
    windowEnd: today,
    daily: rawMetrics.dailyRows,
    posts: rawMetrics.posts.map(post => ({
      ...post,
      metrics: post.metrics
        ? {
            date: post.metrics.snapshotDate,
            views: post.metrics.views,
            likes: post.metrics.likes,
            comments: post.metrics.comments,
            shares: post.metrics.shares,
          }
        : null,
    })),
    categories,
    audiencePerformanceWindows,
    performanceCohorts,
    supplementalPerformance,
    csvPerformance,
    metadataCoverage,
  });
  const observed: SocialPageDnaObserved = {
    pageIdentity: { name: page[0].pageName, category: page[0].pageCategory },
    window: { from: windowStart, to: today, days: DNA_WINDOW_DAYS },
    metrics: {
      views: metric(
        dailyRows.map(row => metricValue(row.views)),
        "social_page_analytics_daily",
        dailyRows.length
      ),
      likes: metric(
        dailyRows.map(row => metricValue(row.likes)),
        "social_page_analytics_daily",
        dailyRows.length
      ),
      engagements: metric(
        dailyRows.map(row => metricValue(row.engagements)),
        "social_page_analytics_daily",
        dailyRows.length
      ),
      follows: metric(
        dailyRows.map(row => metricValue(row.follows)),
        "social_page_analytics_daily",
        dailyRows.length
      ),
      averageViewsPerPost: averageMetric(
        latestViews,
        "latest social_post_analytics_snapshots current lifetime views per eligible published post",
        publishedRows.length
      ),
      averageLikesPerPost: averageMetric(
        latestLikes,
        "latest social_post_analytics_snapshots current lifetime likes per eligible published post",
        publishedRows.length
      ),
      ageNormalizedViewsPerPostDay: averageMetric(
        normalizedViewsPerDay,
        "current lifetime post views divided by published age in days",
        publishedRows.length
      ),
    },
    content: {
      publishedPosts: publishedRows.length,
      snapshotPosts: snapshotsByPost.size,
      formatMix,
      topProductCategories,
      productCategoryProduction,
      unknownAttributionPosts: publishedRows.filter(
        post =>
          !readText(record(post.metadata).autoReviewRunId) ||
          !linkedRuns.some(
            run => run.id === readText(record(post.metadata).autoReviewRunId)
          )
      ).length,
      metadataCoverage,
    },
    audiencePerformanceWindows,
    performanceCohorts,
    supplementalPerformance,
    csvPerformance,
    evidence,
  };
  const knownEvidence =
    dailyRows.length + snapshotsByPost.size + publishedRows.length;
  const postsWithViews = latestViews.filter(
    (value): value is number => value !== null
  ).length;
  const postSnapshotCoverage = publishedRows.length
    ? postsWithViews / publishedRows.length
    : 0;
  const confidence =
    knownEvidence === 0
      ? "unavailable"
      : dailyRows.length >= 14 &&
          publishedRows.length >= 10 &&
          postSnapshotCoverage >= 0.8
        ? "high"
        : dailyRows.length > 0 || snapshotsByPost.size >= 3
          ? "medium"
          : "low";
  return {
    observed,
    sourceDigest,
    windowStart,
    windowEnd: today,
    confidence,
    latestPosts: publishedRows,
    snapshotsByPost,
    linkedRuns,
    durationSecondsByPost,
  };
}

function defaultGrowthStrategy(
  _observed: SocialPageDnaObserved
): SocialGrowthStrategy {
  // Observed frequency, formats and product categories live in Page DNA.
  // A generated profile must not silently turn them into owner intent.
  return socialGrowthStrategySchema.parse({ userOverrides: {} });
}

function strategyReadModel(
  strategy: {
    version: number;
    basedOnDnaVersion: number | null;
    strategyJson: unknown;
    origin: string;
    createdAt: Date;
  } | null,
  observed: SocialPageDnaObserved
) {
  return strategy
    ? {
        version: strategy.version,
        basedOnDnaVersion: strategy.basedOnDnaVersion,
        origin: strategy.origin,
        generatedAt: strategy.createdAt.toISOString(),
        strategy: socialGrowthStrategySchema.parse(strategy.strategyJson),
      }
    : {
        version: null,
        basedOnDnaVersion: null,
        origin: "suggested" as const,
        generatedAt: null,
        strategy: defaultGrowthStrategy(observed),
      };
}

function buildSocialPageDnaDimensions(input: {
  observed: SocialPageDnaObserved;
  strategy: SocialGrowthStrategy;
  strategyOrigin: string;
  strategyGeneratedAt: string | null;
  asOf?: Date;
}): SocialPageDnaDimensions {
  const asOf = input.asOf ?? new Date();
  const freshness = (lastObservedAt: string | null) => {
    if (!lastObservedAt) return "unknown" as const;
    const parsed = new Date(lastObservedAt);
    if (Number.isNaN(parsed.getTime())) return "unknown" as const;
    return asOf.getTime() - parsed.getTime() <= 7 * 86_400_000
      ? ("fresh" as const)
      : ("stale" as const);
  };
  const makeDimension = (args: {
    sampleCount: number;
    eligibleCount: number;
    source: string;
    fields: string[];
    from: string | null;
    to: string | null;
    days: number | null;
    forceUnknown?: boolean;
  }): SocialPageDnaDimensions["identity"] => {
    const ratio = args.eligibleCount
      ? Math.min(1, args.sampleCount / args.eligibleCount)
      : null;
    const forceUnknown = args.forceUnknown ?? false;
    const status = forceUnknown
      ? "unknown"
      : args.sampleCount === 0
        ? "unavailable"
        : ratio !== null && ratio < 1
          ? "partial"
          : "available";
    const confidence =
      forceUnknown || args.sampleCount === 0
        ? "unavailable"
        : args.sampleCount >= 20 && ratio !== null && ratio >= 0.8
          ? "high"
          : args.sampleCount >= 5 && ratio !== null && ratio >= 0.4
            ? "medium"
            : "low";
    return {
      status,
      confidence,
      evidence: [
        {
          source: args.source,
          sampleCount: args.sampleCount,
          fields: args.fields,
        },
      ],
      window: { from: args.from, to: args.to, days: args.days },
      coverage: {
        sampleCount: args.sampleCount,
        eligibleCount: args.eligibleCount,
        ratio,
      },
      freshness: freshness(args.to),
      lastObservedAt: args.to,
    };
  };
  const declaredIdentityFieldValues: Array<[string, unknown]> = [
    ["pageIdentity", input.strategy.pageIdentity],
    ["channelConcept", input.strategy.channelConcept],
    ["primaryAudience", input.strategy.primaryAudience],
    ["contentObjectives", input.strategy.contentObjectives],
    ["growthObjectives", input.strategy.growthObjectives],
    ["commerceObjectives", input.strategy.commerceObjectives],
    ["brandVoice", input.strategy.brandVoice],
    ["dramaUniverse", input.strategy.dramaUniverse],
    ["preferredPresentationStyles", input.strategy.preferredPresentationStyles],
    ["preferredContentTypes", input.strategy.preferredContentTypes],
    ["naturalProductIntegration", input.strategy.naturalProductIntegration],
    ["ownerInstructions", input.strategy.ownerInstructions],
  ];
  const identityFields =
    input.strategyOrigin === "user_edited"
      ? declaredIdentityFieldValues
          .filter(([, value]) =>
            Array.isArray(value) ? value.length > 0 : Boolean(value)
          )
          .map(([key]) => key)
      : [];
  const knownFormatPosts = Object.entries(input.observed.content.formatMix)
    .filter(([format]) => format !== "unknown")
    .reduce((sum, [, count]) => sum + count, 0);
  const performanceEligible = input.observed.audiencePerformanceWindows.reduce(
    (sum, window) => sum + window.eligiblePosts,
    0
  );
  const ageCheckpointSamples = input.observed.audiencePerformanceWindows.reduce(
    (sum, window) => sum + window.snapshotPosts,
    0
  );
  const csvPerformance = input.observed.csvPerformance;
  const csvViewSamples =
    csvPerformance?.posts.filter(
      post =>
        post.metrics.views?.value !== null &&
        post.metrics.views?.value !== undefined
    ).length ?? 0;
  const performanceSamples = csvViewSamples || ageCheckpointSamples;
  const performanceEligiblePosts = csvViewSamples
    ? (csvPerformance?.importedPosts ?? 0)
    : performanceEligible;
  const revenueGroups = [
    ...(input.observed.supplementalPerformance.metrics.revenue ?? []),
    ...(input.observed.supplementalPerformance.metrics
      .content_monetization_revenue ?? []),
  ];
  const revenuePosts = csvPerformance?.posts.filter(
    post =>
      [
        post.metrics.revenue,
        post.metrics.content_monetization_revenue,
      ].some(metric => metric?.value !== null && metric?.value !== undefined)
  ).length;
  const revenueSamples = Math.min(
    input.observed.content.publishedPosts,
    revenuePosts ??
      revenueGroups.reduce((sum, group) => sum + group.sampleCount, 0)
  );
  const latestEvidence = (source: string) =>
    input.observed.evidence.find(item => item.source === source)?.to ?? null;

  let identity = makeDimension({
    sampleCount: identityFields.length,
    eligibleCount: 12,
    source: "owner_declared_social_page_growth_strategy",
    fields: identityFields,
    from: input.strategyGeneratedAt,
    to: input.strategyGeneratedAt,
    days: null,
    forceUnknown: identityFields.length === 0,
  });
  if (
    identityFields.length >= 4 &&
    input.strategy.pageIdentity &&
    input.strategy.channelConcept
  ) {
    identity = { ...identity, confidence: "high" };
  }

  const content = makeDimension({
    sampleCount: knownFormatPosts,
    eligibleCount: input.observed.content.publishedPosts,
    source: "social_posts.metadata_and_post_analytics_media_type",
    fields: [
      "publishedAt",
      "publicationFormat",
      "snapshotMediaType",
      "linkedProductCategory",
    ],
    from: input.observed.window.from,
    to: latestEvidence("social_posts"),
    days: input.observed.window.days,
  });
  const audience = makeDimension({
    sampleCount: 0,
    eligibleCount: 0,
    source: "social_page_audience_insights",
    fields: ["age", "gender", "location", "audienceSegments"],
    from: null,
    to: null,
    days: null,
    forceUnknown: true,
  });
  const performance = makeDimension({
    sampleCount: performanceSamples,
    eligibleCount: performanceEligiblePosts,
    source: csvViewSamples
      ? "social_post_metric_observations.meta_csv_import"
      : "social_post_metric_observations.meta_api_age_checkpoint",
    fields: csvViewSamples
      ? [
          "views",
          "reach",
          "impressions",
          "engagements",
          "reactions",
          "comments",
          "shares",
          "saves",
          "watch_time",
          "average_watch_time",
          "follows",
        ]
      : ["views", "likes", "comments", "shares"],
    from: csvViewSamples
      ? (csvPerformance?.publishedAt.from ?? null)
      : (input.observed.audiencePerformanceWindows
          .map(window => window.capturedAt.from)
          .filter((value): value is string => Boolean(value))
          .sort()[0] ?? null),
    to: csvViewSamples
      ? (csvPerformance?.publishedAt.to ?? null)
      : (input.observed.audiencePerformanceWindows
          .map(window => window.capturedAt.to)
          .filter((value): value is string => Boolean(value))
          .sort()
          .at(-1) ?? null),
    days: csvViewSamples ? null : input.observed.window.days,
  });
  const commerce = makeDimension({
    sampleCount: revenueSamples,
    eligibleCount: input.observed.content.publishedPosts,
    source: "social_post_metric_observations.meta_csv_import",
    fields: [
      ...(input.observed.supplementalPerformance.metrics.revenue?.length
        ? ["revenue"]
        : []),
      ...(input.observed.supplementalPerformance.metrics
        .content_monetization_revenue?.length
        ? ["content_monetization_revenue"]
        : []),
    ],
    from: latestEvidence("social_post_metric_observations"),
    to: latestEvidence("social_post_metric_observations"),
    days: input.observed.window.days,
    forceUnknown: revenueSamples === 0,
  });

  return { identity, content, audience, performance, commerce };
}

async function ensureSuggestedStrategy(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  dnaVersion: number;
  observed: SocialPageDnaObserved;
}) {
  const db = await requireDb();
  return db.transaction(async tx => {
    await tx.execute(
      sql`SELECT "id" FROM "social_pages" WHERE "id" = ${input.pageId} AND "tenantId" = ${input.tenantId} FOR UPDATE`
    );
    const [current] = await tx
      .select()
      .from(socialPageGrowthStrategies)
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId),
          eq(socialPageGrowthStrategies.isCurrent, true)
        )
      )
      .orderBy(desc(socialPageGrowthStrategies.version))
      .limit(1);
    if (current?.origin === "user_edited") return current;
    if (current?.basedOnDnaVersion === input.dnaVersion) return current;

    await tx
      .update(socialPageGrowthStrategies)
      .set({ isCurrent: false })
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId),
          eq(socialPageGrowthStrategies.isCurrent, true)
        )
      );
    const [latest] = await tx
      .select({ version: max(socialPageGrowthStrategies.version) })
      .from(socialPageGrowthStrategies)
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId)
        )
      );
    const version = (latest?.version ?? 0) + 1;
    const strategy = defaultGrowthStrategy(input.observed);
    const [created] = await tx
      .insert(socialPageGrowthStrategies)
      .values({
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        basedOnDnaVersion: input.dnaVersion,
        strategyJson: strategy,
        origin: "generated",
        isCurrent: true,
        createdByUserId: input.userId,
      })
      .returning();
    const traceId = stableDigest([
      input.tenantId,
      input.userId,
      input.pageId,
      "social_growth_strategy_generated",
      version,
    ]).slice(0, 32);
    await tx.insert(apiAuditEvents).values({
      traceId,
      eventType: "social_growth_strategy_generated",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.refreshDna",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        dnaVersion: input.dnaVersion,
        origin: "deterministic_observed_data",
      },
    });
    return created;
  });
}

export async function getSocialGrowthPage(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  const access = await requireAuthorizedPage(
    input.tenantId,
    input.userId,
    input.pageId
  );
  const db = await requireDb();
  const [
    {
      observed,
      sourceDigest,
      windowStart,
      windowEnd,
      confidence,
      durationSecondsByPost,
    },
    snapshots,
    strategies,
    reconciliation,
    readinessByPage,
    unattributedPublishing,
    timezoneRows,
    pageKeywordSnapshotSource,
    publishedPagePostCount,
  ] = await Promise.all([
    loadPageSourceRows(input.tenantId, input.userId, input.pageId),
    db
      .select()
      .from(socialPageDnaSnapshots)
      .where(
        and(
          eq(socialPageDnaSnapshots.tenantId, input.tenantId),
          eq(socialPageDnaSnapshots.pageId, input.pageId)
        )
      )
      .orderBy(desc(socialPageDnaSnapshots.version))
      .limit(1),
    db
      .select()
      .from(socialPageGrowthStrategies)
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId),
          eq(socialPageGrowthStrategies.isCurrent, true)
        )
      )
      .orderBy(desc(socialPageGrowthStrategies.version))
      .limit(1),
    loadReconciliationData(input.tenantId, input.userId, [input.pageId], true),
    loadAnalyticsReadiness(
      input.tenantId,
      [input.pageId],
      new Map([[input.pageId, access]])
    ),
    getUnattributedPublishingSummary(input.tenantId, input.userId),
    db
      .select({ id: socialPages.id, metadata: socialPages.metadata })
      .from(socialPages)
      .where(
        and(
          eq(socialPages.id, input.pageId),
          eq(socialPages.tenantId, input.tenantId)
        )
      )
      .limit(1),
    loadPageKeywordSnapshotRows(input.tenantId, input.pageId),
    loadPublishedPagePostCount(input.tenantId, input.pageId),
  ]);
  const pageTimezone = validTimezone(
    record(timezoneRows[0]?.metadata).timezone
  );
  const timezone = pageTimezone ?? DEFAULT_PAGE_TIMEZONE;
  const timezoneSource = pageTimezone ? "page_metadata" : "default";
  const storedDna = snapshots[0];
  const sourceIsCurrent = storedDna?.sourceDigest === sourceDigest;
  const currentStrategy = strategies[0] ?? null;
  const growthStrategy = strategyReadModel(currentStrategy, observed);
  const dimensions = buildSocialPageDnaDimensions({
    observed,
    strategy: growthStrategy.strategy,
    strategyOrigin: growthStrategy.origin,
    strategyGeneratedAt: growthStrategy.generatedAt,
  });
  const diagnostics = buildSocialGrowthDiagnostics(observed);
  const dna: SocialPageDnaReadModel = {
    version: sourceIsCurrent ? storedDna.version : null,
    generatedAt: sourceIsCurrent ? storedDna.createdAt.toISOString() : null,
    sourceDigest,
    confidence,
    dimensions,
    observed,
    diagnostics,
    hypotheses: null,
    hypothesisStatus: "not_requested",
    userOverrides: sourceIsCurrent ? record(storedDna.userOverridesJson) : {},
  };
  const coverageByPage = buildCoverage(
    [input.pageId],
    reconciliation.posts,
    reconciliation.runsById,
    reconciliation.stagesByRun,
    reconciliation.activeWorkerRunIds,
    3,
    new Map([[input.pageId, timezone]])
  );

  const catalogRows = await db
    .select({
      id: marketplaceProducts.id,
      productName: marketplaceProducts.productName,
      productCategory: marketplaceProducts.productCategory,
      brand: marketplaceProducts.brand,
      status: marketplaceProducts.status,
      updatedAt: marketplaceProducts.updatedAt,
    })
    .from(marketplaceProducts)
    .where(
      and(
        or(
          eq(marketplaceProducts.tenantId, input.tenantId),
          and(
            eq(marketplaceProducts.userId, input.userId),
            isNull(marketplaceProducts.tenantId)
          )
        )
      )
    )
    .orderBy(desc(marketplaceProducts.updatedAt))
    .limit(1_000);
  const runIdsByProduct = new Map<string, string[]>();
  const pagePostsByRun = new Map<string, PostReadRow[]>();
  for (const post of reconciliation.posts) {
    const runId = readText(record(post.metadata).autoReviewRunId);
    const run = runId ? reconciliation.runsById.get(runId) : null;
    if (!run) continue;
    if (run.productId) {
      const ids = runIdsByProduct.get(run.productId) ?? [];
      if (!ids.includes(run.id)) ids.push(run.id);
      runIdsByProduct.set(run.productId, ids);
    }
    const runPosts = pagePostsByRun.get(run.id) ?? [];
    runPosts.push(post);
    pagePostsByRun.set(run.id, runPosts);
  }

  const inventory: SocialGrowthProductInventoryItem[] = catalogRows.map(
    product => {
      const runIds = runIdsByProduct.get(product.id) ?? [];
      const runRows = runIds
        .map(runId => reconciliation.runsById.get(runId))
        .filter((run): run is NonNullable<typeof run> => Boolean(run));
      const linkedPosts = runIds.flatMap(
        runId => pagePostsByRun.get(runId) ?? []
      );
      const isPublished = linkedPosts.some(
        post => post.status === "published" && Boolean(post.providerPostId)
      );
      const isReadyToPublish = linkedPosts.some(post =>
        isReadyToPublishPost(post)
      );
      const isVideoReady = runIds.some(runId => {
        const stage = reconciliation.stagesByRun.get(runId);
        return stage ? isVideoReadyStage(stage) : false;
      });
      const isActive = runIds.some(runId =>
        reconciliation.activeWorkerRunIds.has(runId)
      );
      const pageState: SocialGrowthProductInventoryItem["pageState"] = isActive
        ? "active_production"
        : isVideoReady
          ? "video_ready"
          : isReadyToPublish
            ? "ready_to_publish"
            : isPublished
              ? "published"
              : runRows.length
                ? "previously_produced"
                : "new_to_page";
      const lastActivity =
        runRows
          .map(run => run.updatedAt)
          .sort((left, right) => right.getTime() - left.getTime())[0] ??
        product.updatedAt;
      return {
        productId: product.id,
        productName: product.productName,
        category: product.productCategory,
        brand: product.brand,
        catalogStatus: product.status,
        pageState,
        linkedRunCount: runRows.length,
        failedRunCount: runRows.filter(
          run => run.status === "failed" || run.status === "paused_error"
        ).length,
        lastActivityAt: toIso(lastActivity),
        attribution: runRows.length ? "page_linked" : "catalog_only",
      };
    }
  );

  const productNameById = new Map(
    catalogRows.map(product => [product.id, product.productName])
  );
  const keywordPostsByProviderId = new Map<
    string,
    {
      socialPostId: number;
      providerPostId: string;
      publishedAt: string | null;
      contentText: string | null;
      permalinkUrl: string | null;
      keywords: Array<{ value: string; provenance: string }>;
      product: { productId: string; productName: string } | null;
    }
  >();
  for (const snapshot of pageKeywordSnapshotSource.rows) {
    keywordPostsByProviderId.set(snapshot.providerPostId, {
      socialPostId: 0,
      providerPostId: snapshot.providerPostId,
      publishedAt: toIso(snapshot.publishedAt),
      contentText: snapshot.contentText,
      permalinkUrl: safeHttpUrl(snapshot.permalinkUrl),
      keywords: [],
      product: null,
    });
  }
  for (const csvPost of observed.csvPerformance?.posts ?? []) {
    if (!csvPost.providerPostId) continue;
    const previous = keywordPostsByProviderId.get(csvPost.providerPostId);
    if (previous?.contentText?.trim()) continue;
    keywordPostsByProviderId.set(csvPost.providerPostId, {
      socialPostId: previous?.socialPostId ?? 0,
      providerPostId: csvPost.providerPostId,
      publishedAt: csvPost.publishedAt ?? previous?.publishedAt ?? null,
      contentText: csvPost.title,
      permalinkUrl: previous?.permalinkUrl ?? csvPost.permalink,
      keywords: previous?.keywords ?? [],
      product: previous?.product ?? null,
    });
  }
  for (const post of reconciliation.posts) {
    if (post.status !== "published" || !post.providerPostId) continue;
    const previous = keywordPostsByProviderId.get(post.providerPostId);
    if (previous && previous.socialPostId > 0) continue;
    const postMetadata = record(post.metadata);
    const runId = readText(postMetadata.autoReviewRunId);
    const run = runId ? reconciliation.runsById.get(runId) : null;
    const details = { ...record(run?.metadataJson), ...postMetadata };
    const contentProvenance = record(details.contentProvenance);
    const keywordsProvenance = readText(contentProvenance.contentKeywords);
    const topicProvenance = readText(contentProvenance.contentTopic);
    const creativeMetadata = record(
      stagedPlanFromMetadata(record(run?.metadataJson)).creativeMetadata ??
        details.creativeMetadata
    );
    keywordPostsByProviderId.set(post.providerPostId, {
      socialPostId: post.id,
      providerPostId: post.providerPostId,
      publishedAt: toIso(post.publishedAt) ?? previous?.publishedAt ?? null,
      contentText: previous?.contentText?.trim()
        ? previous.contentText
        : post.contentText?.trim()
          ? post.contentText
          : null,
      permalinkUrl: previous?.permalinkUrl ?? null,
      keywords: [
        ...readTextArray(details.contentKeywords).map(value => ({
          value,
          provenance: keywordsProvenance ?? "unknown",
          termType: "content_topic" as const,
        })),
        ...(readText(details.contentTopic)
          ? [
              {
                value: readText(details.contentTopic)!,
                provenance: topicProvenance ?? "unknown",
                termType: "content_topic" as const,
              },
            ]
          : []),
        ...(readText(creativeMetadata.knowledgeTopic)
          ? [
              {
                value: readText(creativeMetadata.knowledgeTopic)!,
                provenance: "hypothesis",
                termType: "knowledge_topic" as const,
              },
            ]
          : []),
      ],
      product: run?.productId
        ? {
            productId: run.productId,
            productName: productNameById.get(run.productId) ?? run.productId,
          }
        : null,
    });
  }
  const orderedKeywordPosts = Array.from(
    keywordPostsByProviderId.values()
  ).sort((left, right) =>
    (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")
  );
  const pageKeywords = {
    ...aggregatePageContentKeywords(
      orderedKeywordPosts.slice(0, PAGE_POST_LIMIT),
      {
        historyCapped:
          pageKeywordSnapshotSource.rows.length > PAGE_POST_LIMIT ||
          publishedPagePostCount > PAGE_POST_LIMIT ||
          orderedKeywordPosts.length > PAGE_POST_LIMIT,
        performanceCohorts: observed.performanceCohorts,
        csvHashtagCohorts: observed.csvPerformance?.hashtagCohorts ?? [],
      }
    ),
    sourceStatus: pageKeywordSnapshotSource.sourceStatus,
  };
  const contentPosts = reconciliation.posts.slice(0, CONTENT_MEMORY_LIMIT);
  const memory: SocialGrowthContentMemoryEntry[] = contentPosts.map(post => {
    const postMetadata = record(post.metadata);
    const runId = readText(postMetadata.autoReviewRunId);
    const run = runId ? reconciliation.runsById.get(runId) : null;
    const runMetadata = record(run?.metadataJson);
    const details = { ...runMetadata, ...postMetadata };
    const plan = stagedPlanFromMetadata(runMetadata);
    const creativeMetadata = record(
      plan.creativeMetadata ?? details.creativeMetadata
    );
    const seriesIds = socialGrowthSeriesIds(details, plan);
    const importedDurationSeconds = post.providerPostId
      ? (durationSecondsByPost.get(post.providerPostId) ?? null)
      : null;
    const actualDurationSeconds = readFiniteNumber(
      details.actualDurationSeconds
    );
    const durationSeconds =
      importedDurationSeconds ??
      actualDurationSeconds ??
      readFiniteNumber(details.durationSeconds) ??
      readFiniteNumber(details.videoDurationSeconds);
    const publishHour = localPublishHour(post.publishedAt, timezone);
    const contentProvenance = record(details.contentProvenance);
    const isVerifiedContentField = (key: string) =>
      contentProvenance[key] === "source_fact" ||
      contentProvenance[key] === "user_override";
    const snapshot = post.providerPostId
      ? reconciliation.snapshotsByProviderPost.get(post.providerPostId)
      : null;
    const ageDays = snapshot
      ? postAgeDays(snapshot.snapshotDate, post.publishedAt)
      : null;
    const hasRun = Boolean(run);
    return {
      socialPostId: post.id,
      runId: run?.id ?? null,
      productId: run?.productId ?? null,
      productName: run?.productId
        ? (productNameById.get(run.productId) ?? null)
        : run
          ? "ไม่มีสินค้า"
          : null,
      status: post.status,
      publishedAt: toIso(post.publishedAt),
      scheduledAt: toIso(post.scheduledAt),
      providerPostId: post.providerPostId,
      contentMode: readText(details.contentMode),
      reviewFormat: readText(details.reviewFormat),
      contentTopic: isVerifiedContentField("contentTopic")
        ? readText(details.contentTopic)
        : null,
      contentKeywords: isVerifiedContentField("contentKeywords")
        ? readTextArray(details.contentKeywords)
        : [],
      contentAngle: isVerifiedContentField("contentAngle")
        ? readText(details.contentAngle)
        : null,
      emotionalTone: readText(details.emotionalTone),
      storyStructure: readText(details.storyStructure),
      characterReferences: readTextArray(
        details.characterSeriesIds ?? details.characterReferences
      ),
      creativeMetadata: {
        presentationStyle: readText(creativeMetadata.presentationStyle),
        narrativeApproach: readText(creativeMetadata.narrativeApproach),
        knowledgeTopic: readText(creativeMetadata.knowledgeTopic),
        productIntegrationStrategy: readText(
          creativeMetadata.productIntegrationStrategy
        ),
        productExposureLevel: readText(creativeMetadata.productExposureLevel),
        visualEntertainmentFormat: readText(
          creativeMetadata.visualEntertainmentFormat
        ),
        visualEventTypes: readTextArray(creativeMetadata.visualEventTypes),
        durationSeconds,
        publishHourLocal: publishHour,
        videoModel: readText(details.videoModel),
        seriesIds,
      },
      artifactCount: run ? (reconciliation.artifactsByRun.get(run.id) ?? 0) : 0,
      performance: {
        views: snapshot?.views ?? null,
        likes: snapshot?.likes ?? null,
        comments: snapshot?.comments ?? null,
        shares: snapshot?.shares ?? null,
        snapshotDate: snapshot?.snapshotDate ?? null,
        ageDays,
      },
      provenance: {
        contentMode:
          readText(details.contentMode) && hasRun ? "source_fact" : "unknown",
        reviewFormat:
          readText(details.reviewFormat) && hasRun ? "source_fact" : "unknown",
        contentTopic: isVerifiedContentField("contentTopic")
          ? contentProvenance.contentTopic === "user_override"
            ? "user_override"
            : "source_fact"
          : "unknown",
        contentKeywords: isVerifiedContentField("contentKeywords")
          ? contentProvenance.contentKeywords === "user_override"
            ? "user_override"
            : "source_fact"
          : "unknown",
        contentAngle: isVerifiedContentField("contentAngle")
          ? contentProvenance.contentAngle === "user_override"
            ? "user_override"
            : "source_fact"
          : "unknown",
        emotionalTone:
          readText(details.emotionalTone) && hasRun ? "source_fact" : "unknown",
        storyStructure:
          readText(details.storyStructure) && hasRun
            ? "source_fact"
            : "unknown",
        characterReferences:
          readTextArray(
            details.characterSeriesIds ?? details.characterReferences
          ).length && hasRun
            ? "source_fact"
            : "unknown",
        presentationStyle: readText(creativeMetadata.presentationStyle)
          ? "hypothesis"
          : "unknown",
        narrativeApproach: readText(creativeMetadata.narrativeApproach)
          ? "hypothesis"
          : "unknown",
        knowledgeTopic: readText(creativeMetadata.knowledgeTopic)
          ? "hypothesis"
          : "unknown",
        productIntegrationStrategy: readText(
          creativeMetadata.productIntegrationStrategy
        )
          ? "hypothesis"
          : "unknown",
        productExposureLevel: readText(creativeMetadata.productExposureLevel)
          ? "hypothesis"
          : "unknown",
        visualEntertainmentFormat: readText(
          creativeMetadata.visualEntertainmentFormat
        )
          ? "hypothesis"
          : "unknown",
        visualEventTypes: readTextArray(creativeMetadata.visualEventTypes)
          .length
          ? "hypothesis"
          : "unknown",
        durationSeconds:
          durationSeconds !== null
            ? importedDurationSeconds !== null ||
              (hasRun && actualDurationSeconds !== null)
              ? "source_fact"
              : "hypothesis"
            : "unknown",
        publishHourLocal: publishHour !== null ? "source_fact" : "unknown",
        videoModel:
          readText(details.videoModel) && hasRun ? "source_fact" : "unknown",
        seriesIds: seriesIds.length && hasRun ? "source_fact" : "unknown",
      },
    };
  });
  const pageInventory = inventory.filter(
    item => item.attribution === "page_linked"
  );
  const inventorySummary = {
    catalogProducts: inventory.length,
    pageLinkedProducts: pageInventory.length,
    newToPage: inventory.filter(item => item.pageState === "new_to_page")
      .length,
    activeProduction: inventory.filter(
      item => item.pageState === "active_production"
    ).length,
    videoReady: inventory.filter(item => item.pageState === "video_ready")
      .length,
    readyToPublish: inventory.filter(
      item => item.pageState === "ready_to_publish"
    ).length,
    previouslyProduced: inventory.filter(item =>
      ["published", "previously_produced"].includes(item.pageState)
    ).length,
    returnedProducts: Math.min(inventory.length, INVENTORY_LIMIT),
    attributionNote:
      "Page links are confirmed only through social_posts.metadata.autoReviewRunId; catalog-only products are not inferred as Page history.",
  };

  return {
    page: {
      pageId: input.pageId,
      pageName: access.label,
      timezone,
      timezoneSource,
      canAnalyze: access.canAnalyze,
      missingScopes: access.missingScopes,
      readiness: readinessByPage.get(input.pageId),
    },
    dna,
    growthStrategy,
    coverage: coverageByPage.get(input.pageId) ?? [],
    unattributedPublishing,
    productInventory: {
      summary: inventorySummary,
      items: inventory.slice(0, INVENTORY_LIMIT),
    },
    pageKeywords,
    contentMemory: {
      items: memory,
      returnedCount: memory.length,
      unknownAttributionCount: contentPosts.filter(
        post => !runsByIdForPost(post, reconciliation.runsById)
      ).length,
      note: "Content topics, keywords, and angles remain unverified unless their source explicitly records provenance.",
    },
    evidenceWindow: { from: windowStart, to: windowEnd },
  };
}

function runsByIdForPost(
  post: PostReadRow,
  runsById: Map<string, unknown>
): boolean {
  const runId = readText(record(post.metadata).autoReviewRunId);
  return Boolean(runId && runsById.has(runId));
}

export async function refreshSocialPageDna(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  await requireAuthorizedPage(input.tenantId, input.userId, input.pageId);
  const db = await requireDb();
  const source = await loadPageSourceRows(
    input.tenantId,
    input.userId,
    input.pageId
  );
  const result = await db.transaction(async tx => {
    await tx.execute(
      sql`SELECT "id" FROM "social_pages" WHERE "id" = ${input.pageId} AND "tenantId" = ${input.tenantId} FOR UPDATE`
    );
    const [existing] = await tx
      .select()
      .from(socialPageDnaSnapshots)
      .where(
        and(
          eq(socialPageDnaSnapshots.tenantId, input.tenantId),
          eq(socialPageDnaSnapshots.pageId, input.pageId),
          eq(socialPageDnaSnapshots.sourceDigest, source.sourceDigest)
        )
      )
      .limit(1);
    if (existing) return { snapshot: existing, idempotent: true };
    const [latest] = await tx
      .select({ version: max(socialPageDnaSnapshots.version) })
      .from(socialPageDnaSnapshots)
      .where(
        and(
          eq(socialPageDnaSnapshots.tenantId, input.tenantId),
          eq(socialPageDnaSnapshots.pageId, input.pageId)
        )
      );
    const version = (latest?.version ?? 0) + 1;
    const [snapshot] = await tx
      .insert(socialPageDnaSnapshots)
      .values({
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        sourceDigest: source.sourceDigest,
        sourceWindowStart: source.windowStart,
        sourceWindowEnd: source.windowEnd,
        observedJson: source.observed,
        hypothesesJson: null,
        hypothesisStatus: "not_requested",
        userOverridesJson: {},
        confidence: source.confidence,
        evidenceJson: source.observed.evidence,
        algorithmVersion: "page-dna-v1",
        createdByUserId: input.userId,
      })
      .returning();
    const traceId = stableDigest([
      input.tenantId,
      input.userId,
      input.pageId,
      "social_growth_dna_refreshed",
      version,
    ]).slice(0, 32);
    await tx.insert(apiAuditEvents).values({
      traceId,
      eventType: "social_growth_dna_refreshed",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.refreshDna",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        sourceDigest: source.sourceDigest,
        confidence: source.confidence,
      },
    });
    return { snapshot, idempotent: false };
  });
  const snapshot = result.snapshot;
  const currentStrategy = await ensureSuggestedStrategy({
    tenantId: input.tenantId,
    userId: input.userId,
    pageId: input.pageId,
    dnaVersion: snapshot.version,
    observed: source.observed,
  });
  return {
    version: snapshot.version,
    sourceDigest: snapshot.sourceDigest,
    confidence: snapshot.confidence,
    generatedAt: snapshot.createdAt.toISOString(),
    strategyVersion: currentStrategy?.version ?? null,
    idempotent: result.idempotent,
  };
}

export async function saveSocialGrowthStrategy(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  expectedVersion: number | null;
  strategy: SocialGrowthStrategy;
}) {
  await requireAuthorizedPage(input.tenantId, input.userId, input.pageId);
  const strategy = socialGrowthStrategySchema.parse(input.strategy);
  const db = await requireDb();
  return db.transaction(async tx => {
    await tx.execute(
      sql`SELECT "id" FROM "social_pages" WHERE "id" = ${input.pageId} AND "tenantId" = ${input.tenantId} FOR UPDATE`
    );
    const [current] = await tx
      .select()
      .from(socialPageGrowthStrategies)
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId),
          eq(socialPageGrowthStrategies.isCurrent, true)
        )
      )
      .orderBy(desc(socialPageGrowthStrategies.version))
      .limit(1);
    const currentVersion = current?.version ?? null;
    if (currentVersion !== input.expectedVersion) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Growth Strategy changed. Reload the page and try again.",
      });
    }
    const [latest] = await tx
      .select({ version: max(socialPageGrowthStrategies.version) })
      .from(socialPageGrowthStrategies)
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId)
        )
      );
    const version = (latest?.version ?? 0) + 1;
    const [latestDna] = await tx
      .select({ version: max(socialPageDnaSnapshots.version) })
      .from(socialPageDnaSnapshots)
      .where(
        and(
          eq(socialPageDnaSnapshots.tenantId, input.tenantId),
          eq(socialPageDnaSnapshots.pageId, input.pageId)
        )
      );
    await tx
      .update(socialPageGrowthStrategies)
      .set({ isCurrent: false })
      .where(
        and(
          eq(socialPageGrowthStrategies.tenantId, input.tenantId),
          eq(socialPageGrowthStrategies.pageId, input.pageId),
          eq(socialPageGrowthStrategies.isCurrent, true)
        )
      );
    const [saved] = await tx
      .insert(socialPageGrowthStrategies)
      .values({
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        basedOnDnaVersion: latestDna?.version ?? null,
        strategyJson: strategy,
        origin: "user_edited",
        isCurrent: true,
        createdByUserId: input.userId,
      })
      .returning();
    const traceId = stableDigest([
      input.tenantId,
      input.userId,
      input.pageId,
      "social_growth_strategy_saved",
      version,
    ]).slice(0, 32);
    await tx.insert(apiAuditEvents).values({
      traceId,
      eventType: "social_growth_strategy_saved",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.saveStrategy",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        version,
        expectedVersion: input.expectedVersion,
        changedFields: Object.keys(strategy),
      },
    });
    return {
      version: saved.version,
      basedOnDnaVersion: saved.basedOnDnaVersion,
      origin: saved.origin,
      generatedAt: saved.createdAt.toISOString(),
      strategy: socialGrowthStrategySchema.parse(saved.strategyJson),
    };
  });
}
