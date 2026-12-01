import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";

import {
  socialPageAnalyticsDaily,
  socialPages,
  socialPostAnalyticsSnapshots,
  socialProviderConnections,
  workerJobs,
} from "../../drizzle/schema";
import { fetchWithResilience } from "../_core/fetchWithResilience";
import { getDb } from "../db";
import {
  getAppRuntimeConfig,
  getPreferredInternalToken,
} from "./appRuntimeConfig";

export const SOCIAL_ANALYTICS_SYNC_JOB_TYPE = "social.analytics.sync";
export const SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE =
  "social.analytics.daily_sweep";
export const SOCIAL_ANALYTICS_REQUIRED_SCOPES = [
  "read_insights",
  "pages_read_engagement",
] as const;
const MAX_ANALYTICS_DAYS = 90;
const META_SYNC_TIMEOUT_MS = 120_000;

export type SocialAnalyticsPage = {
  id: number;
  label: string;
  provider: string;
  status: string;
  canAnalyze: boolean;
  missingScopes: string[];
  lastSyncedAt: string | null;
  firstDataDate: string | null;
};

type MetaPageMetric = {
  date: string;
  views: number | null;
  likes: number | null;
  engagements: number | null;
  follows: number | null;
  rawMetrics: Record<string, number>;
};

type MetaPostMetric = {
  providerPostId: string;
  publishedAt: string | null;
  contentText: string;
  permalinkUrl: string | null;
  mediaType: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  rawMetrics: Record<string, number>;
};

type MetaAnalyticsSyncPayload = {
  pageId: number;
  providerPageId: string;
  dateFrom: string;
  dateTo: string;
  capturedAt: string;
  pageMetrics: MetaPageMetric[];
  posts: MetaPostMetric[];
  warnings: string[];
};

type MetricTotals = {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  engagements: number | null;
  follows: number | null;
};

type DailyRow = {
  metric_date: string;
  views: string | number | null;
  likes: string | number | null;
  engagements: string | number | null;
  follows: string | number | null;
};

type PostRow = {
  provider_post_id: string;
  snapshot_date: string;
  published_at: Date | string | null;
  content_text: string | null;
  permalink_url: string | null;
  media_type: string;
  views: string | number | null;
  likes: string | number | null;
  comments: string | number | null;
  shares: string | number | null;
};

function asNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function totalOrNull(
  values: Array<string | number | null | undefined>
): number | null {
  const numeric = values
    .map(asNumber)
    .filter((value): value is number => value !== null);
  return numeric.length ? numeric.reduce((sum, value) => sum + value, 0) : null;
}

function safeDate(value: string, field: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid ${field} value`,
    });
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid ${field} value`,
    });
  }
  return value;
}

function addDays(dateValue: string, days: number): string {
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function compareSocialMetric(
  current: number | null,
  previous: number | null
) {
  return {
    current,
    previous,
    changePercent:
      current !== null && previous !== null && previous > 0
        ? ((current - previous) / previous) * 100
        : null,
  };
}

function pageReadiness(scopesValue: unknown, metadataValue: unknown) {
  const scopes = Array.isArray(scopesValue)
    ? scopesValue.filter((value): value is string => typeof value === "string")
    : [];
  const missingScopes = SOCIAL_ANALYTICS_REQUIRED_SCOPES.filter(
    scope => !scopes.includes(scope)
  );
  const metadata =
    metadataValue &&
    typeof metadataValue === "object" &&
    !Array.isArray(metadataValue)
      ? (metadataValue as Record<string, unknown>)
      : {};
  const providerPage =
    metadata.providerPage &&
    typeof metadata.providerPage === "object" &&
    !Array.isArray(metadata.providerPage)
      ? (metadata.providerPage as Record<string, unknown>)
      : {};
  const pageTasks = Array.isArray(providerPage.tasks) ? providerPage.tasks : [];
  return {
    missingScopes,
    canAnalyze: missingScopes.length === 0 && pageTasks.includes("ANALYZE"),
  };
}

export async function listSocialAnalyticsPages(
  tenantId: string,
  userId: number
): Promise<SocialAnalyticsPage[]> {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });

  const rows = await db
    .select({
      id: socialPages.id,
      pageName: socialPages.pageName,
      status: socialPages.status,
      provider: socialProviderConnections.provider,
      grantedScopes: socialProviderConnections.grantedScopes,
      metadata: socialPages.metadata,
      lastSyncedAt: sql<Date | null>`GREATEST(
        (SELECT MAX("capturedAt") FROM "social_page_analytics_daily" WHERE "pageId" = ${socialPages.id}),
        (SELECT MAX("capturedAt") FROM "social_post_analytics_snapshots" WHERE "pageId" = ${socialPages.id})
      )`,
      firstDataDate: sql<string | null>`(
        SELECT MIN("metricDate")::text FROM "social_page_analytics_daily" WHERE "pageId" = ${socialPages.id}
      )`,
    })
    .from(socialPages)
    .innerJoin(
      socialProviderConnections,
      eq(socialProviderConnections.id, socialPages.connectionId)
    )
    .where(
      and(
        eq(socialPages.tenantId, tenantId),
        eq(socialProviderConnections.tenantId, tenantId),
        eq(socialProviderConnections.userId, userId),
        eq(socialProviderConnections.provider, "meta"),
        eq(socialPages.status, "active"),
        eq(socialProviderConnections.status, "active")
      )
    )
    .orderBy(asc(socialPages.pageName), asc(socialPages.id));

  return rows.map(row => {
    const readiness = pageReadiness(row.grantedScopes, row.metadata);
    return {
      id: row.id,
      label: row.pageName || `Facebook Page ${row.id}`,
      provider: row.provider,
      status: row.status,
      ...readiness,
      lastSyncedAt: row.lastSyncedAt
        ? new Date(row.lastSyncedAt).toISOString()
        : null,
      firstDataDate: row.firstDataDate,
    };
  });
}

async function getOwnedPage(tenantId: string, pageId: number, userId?: number) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  const [row] = await db
    .select({
      id: socialPages.id,
      tenantId: socialPages.tenantId,
      status: socialPages.status,
      provider: socialProviderConnections.provider,
      connectionStatus: socialProviderConnections.status,
      grantedScopes: socialProviderConnections.grantedScopes,
      metadata: socialPages.metadata,
    })
    .from(socialPages)
    .innerJoin(
      socialProviderConnections,
      eq(socialProviderConnections.id, socialPages.connectionId)
    )
    .where(
      and(
        eq(socialPages.id, pageId),
        eq(socialPages.tenantId, tenantId),
        eq(socialProviderConnections.tenantId, tenantId),
        eq(socialProviderConnections.provider, "meta"),
        ...(userId === undefined
          ? []
          : [eq(socialProviderConnections.userId, userId)])
      )
    )
    .limit(1);
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });
  const readiness = pageReadiness(row.grantedScopes, row.metadata);
  if (row.status !== "active" || row.connectionStatus !== "active") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Social Page is not connected",
    });
  }
  if (readiness.missingScopes.length) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Reconnect Meta and grant Insights permissions",
    });
  }
  if (!readiness.canAnalyze) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This Meta account needs the Page ANALYZE task",
    });
  }
  return row;
}

async function requestMetaAnalytics(input: {
  tenantId: string;
  pageId: number;
  dateFrom: string;
  dateTo: string;
}): Promise<MetaAnalyticsSyncPayload> {
  const runtime = await getAppRuntimeConfig();
  const internalToken = await getPreferredInternalToken();
  if (!internalToken) throw new Error("INTERNAL_GATEWAY_TOKEN_UNAVAILABLE");

  const response = await fetchWithResilience(
    `${runtime.pythonBackendUrl}/api/internal/meta/analytics/sync`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-token": internalToken,
      },
      body: JSON.stringify({
        tenant_id: input.tenantId,
        page_id: input.pageId,
        date_from: input.dateFrom,
        date_to: input.dateTo,
      }),
      timeoutMs: META_SYNC_TIMEOUT_MS,
      retryPolicy: "transient",
      label: "socialAnalytics.requestMetaAnalytics",
    }
  );

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>).detail
        : null;
    const errorCode =
      detail && typeof detail === "object" && !Array.isArray(detail)
        ? String(
            (detail as Record<string, unknown>).code ||
              "META_ANALYTICS_SYNC_FAILED"
          )
        : typeof detail === "string"
          ? detail
          : "META_ANALYTICS_SYNC_FAILED";
    const error = new Error(errorCode) as Error & {
      class: "permanent" | "retryable";
      diagnosticCode: string;
    };
    error.diagnosticCode = errorCode;
    error.class =
      response.status >= 500 || response.status === 429
        ? "retryable"
        : "permanent";
    throw error;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("META_ANALYTICS_RESPONSE_INVALID");
  }
  return payload as MetaAnalyticsSyncPayload;
}

function normalizeMetricMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, metric]) => typeof metric === "number" && Number.isFinite(metric)
    )
  ) as Record<string, number>;
}

export async function syncSocialAnalyticsPage(input: {
  tenantId: string;
  userId?: number;
  pageId: number;
  dateFrom: string;
  dateTo: string;
}): Promise<{
  pageId: number;
  pageDays: number;
  posts: number;
  warnings: string[];
  capturedAt: string;
}> {
  const dateFrom = safeDate(input.dateFrom, "dateFrom");
  const dateTo = safeDate(input.dateTo, "dateTo");
  const dayDifference =
    (Date.parse(`${dateTo}T00:00:00Z`) - Date.parse(`${dateFrom}T00:00:00Z`)) /
    86_400_000;
  if (dayDifference < 0 || dayDifference >= MAX_ANALYTICS_DAYS) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Analytics sync range must be 1 to 90 days",
    });
  }
  await getOwnedPage(input.tenantId, input.pageId, input.userId);
  const payload = await requestMetaAnalytics({
    tenantId: input.tenantId,
    pageId: input.pageId,
    dateFrom,
    dateTo,
  });
  if (
    payload.pageId !== input.pageId ||
    !Array.isArray(payload.pageMetrics) ||
    !Array.isArray(payload.posts)
  ) {
    throw new Error("META_ANALYTICS_RESPONSE_INVALID");
  }

  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const capturedAt = new Date(payload.capturedAt);
  if (Number.isNaN(capturedAt.getTime()))
    throw new Error("META_ANALYTICS_CAPTURE_TIME_INVALID");
  const snapshotDate = capturedAt.toISOString().slice(0, 10);

  await db.transaction(async tx => {
    for (const row of payload.pageMetrics) {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        row.date < dateFrom ||
        row.date > dateTo
      )
        continue;
      await tx
        .insert(socialPageAnalyticsDaily)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          metricDate: row.date,
          views: row.views,
          likes: row.likes,
          engagements: row.engagements,
          follows: row.follows,
          rawMetrics: normalizeMetricMap(row.rawMetrics),
          capturedAt,
        })
        .onConflictDoUpdate({
          target: [
            socialPageAnalyticsDaily.pageId,
            socialPageAnalyticsDaily.metricDate,
          ],
          set: {
            views: row.views,
            likes: row.likes,
            engagements: row.engagements,
            follows: row.follows,
            rawMetrics: normalizeMetricMap(row.rawMetrics),
            capturedAt,
          },
        });
    }

    for (const post of payload.posts) {
      if (!post.providerPostId || post.providerPostId.length > 255) continue;
      const publishedAt = post.publishedAt ? new Date(post.publishedAt) : null;
      await tx
        .insert(socialPostAnalyticsSnapshots)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          providerPostId: post.providerPostId,
          snapshotDate,
          publishedAt:
            publishedAt && !Number.isNaN(publishedAt.getTime())
              ? publishedAt
              : null,
          contentText:
            typeof post.contentText === "string"
              ? post.contentText.slice(0, 4000)
              : null,
          permalinkUrl:
            typeof post.permalinkUrl === "string"
              ? post.permalinkUrl.slice(0, 2000)
              : null,
          mediaType:
            typeof post.mediaType === "string"
              ? post.mediaType.slice(0, 40)
              : "unknown",
          views: post.views,
          likes: post.likes,
          comments: post.comments,
          shares: post.shares,
          rawMetrics: normalizeMetricMap(post.rawMetrics),
          capturedAt,
        })
        .onConflictDoUpdate({
          target: [
            socialPostAnalyticsSnapshots.pageId,
            socialPostAnalyticsSnapshots.providerPostId,
            socialPostAnalyticsSnapshots.snapshotDate,
          ],
          set: {
            publishedAt:
              publishedAt && !Number.isNaN(publishedAt.getTime())
                ? publishedAt
                : null,
            contentText:
              typeof post.contentText === "string"
                ? post.contentText.slice(0, 4000)
                : null,
            permalinkUrl:
              typeof post.permalinkUrl === "string"
                ? post.permalinkUrl.slice(0, 2000)
                : null,
            mediaType:
              typeof post.mediaType === "string"
                ? post.mediaType.slice(0, 40)
                : "unknown",
            views: post.views,
            likes: post.likes,
            comments: post.comments,
            shares: post.shares,
            rawMetrics: normalizeMetricMap(post.rawMetrics),
            capturedAt,
          },
        });
    }
  });

  return {
    pageId: input.pageId,
    pageDays: payload.pageMetrics.length,
    posts: payload.posts.length,
    warnings: Array.isArray(payload.warnings)
      ? payload.warnings.filter(value => typeof value === "string").slice(0, 20)
      : [],
    capturedAt: capturedAt.toISOString(),
  };
}

async function readDailyRows(input: {
  tenantId: string;
  pageId: number;
  dateFrom: string;
  dateTo: string;
}): Promise<DailyRow[]> {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  return db.execute(sql<DailyRow[]>`
    SELECT "metricDate"::text AS metric_date, SUM("views")::text AS views,
      SUM("likes")::text AS likes, SUM("engagements")::text AS engagements,
      SUM("follows")::text AS follows
    FROM "social_page_analytics_daily"
    WHERE "tenantId" = ${input.tenantId} AND "pageId" = ${input.pageId}
      AND "metricDate" BETWEEN ${input.dateFrom}::date AND ${input.dateTo}::date
    GROUP BY "metricDate"
    ORDER BY "metricDate" ASC
  `);
}

async function readPostRows(input: {
  tenantId: string;
  pageId: number;
  publishedFrom: string;
  publishedTo: string;
  snapshotAsOf: string;
}): Promise<PostRow[]> {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  return db.execute(sql<PostRow[]>`
    SELECT DISTINCT ON ("providerPostId") "providerPostId" AS provider_post_id,
      "snapshotDate"::text AS snapshot_date, "publishedAt" AS published_at,
      "contentText" AS content_text, "permalinkUrl" AS permalink_url, "mediaType" AS media_type,
      "views"::text AS views, "likes"::text AS likes, "comments"::text AS comments, "shares"::text AS shares
    FROM "social_post_analytics_snapshots"
    WHERE "tenantId" = ${input.tenantId} AND "pageId" = ${input.pageId}
      AND "snapshotDate" <= ${input.snapshotAsOf}::date
      AND "publishedAt" >= ${input.publishedFrom}::date
      AND "publishedAt" < (${input.publishedTo}::date + 1)
    ORDER BY "providerPostId", "snapshotDate" DESC
  `);
}

function totalsFromRows(
  dailyRows: DailyRow[],
  postRows: PostRow[]
): MetricTotals {
  return {
    views: totalOrNull(dailyRows.map(row => row.views)),
    likes: totalOrNull(dailyRows.map(row => row.likes)),
    comments: totalOrNull(postRows.map(row => row.comments)),
    shares: totalOrNull(postRows.map(row => row.shares)),
    engagements: totalOrNull(dailyRows.map(row => row.engagements)),
    follows: totalOrNull(dailyRows.map(row => row.follows)),
  };
}

function toDailyTrend(rows: DailyRow[], dateFrom: string, dateTo: string) {
  const byDate = new Map(rows.map(row => [row.metric_date.slice(0, 10), row]));
  const days: Array<Record<string, string | number | null>> = [];
  for (let date = dateFrom; date <= dateTo; date = addDays(date, 1)) {
    const row = byDate.get(date);
    days.push({
      date,
      views: asNumber(row?.views),
      likes: asNumber(row?.likes),
      engagements: asNumber(row?.engagements),
      follows: asNumber(row?.follows),
    });
  }
  return days;
}

function postDto(row: PostRow) {
  const views = asNumber(row.views);
  const likes = asNumber(row.likes);
  const comments = asNumber(row.comments);
  const shares = asNumber(row.shares);
  const interactionMetrics = [likes, comments, shares];
  const engagement = interactionMetrics.every(value => value !== null)
    ? interactionMetrics.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  return {
    providerPostId: row.provider_post_id,
    publishedAt: row.published_at
      ? new Date(row.published_at).toISOString()
      : null,
    contentText: row.content_text,
    permalinkUrl: row.permalink_url,
    mediaType: row.media_type,
    views,
    likes,
    comments,
    shares,
    engagement,
    engagementRate:
      views && views > 0 && engagement !== null
        ? (engagement / views) * 100
        : null,
  };
}

export async function getSocialAnalyticsDashboard(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  dateFrom: string;
  dateTo: string;
}) {
  const dateFrom = safeDate(input.dateFrom, "dateFrom");
  const dateTo = safeDate(input.dateTo, "dateTo");
  if (dateFrom > dateTo)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "dateFrom must not be after dateTo",
    });
  const dayCount =
    (Date.parse(`${dateTo}T00:00:00Z`) - Date.parse(`${dateFrom}T00:00:00Z`)) /
      86_400_000 +
    1;
  if (dayCount > MAX_ANALYTICS_DAYS)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Analytics range cannot exceed 90 days",
    });

  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  const [ownedPage] = await db
    .select({ id: socialPages.id })
    .from(socialPages)
    .innerJoin(
      socialProviderConnections,
      eq(socialProviderConnections.id, socialPages.connectionId)
    )
    .where(
      and(
        eq(socialPages.id, input.pageId),
        eq(socialPages.tenantId, input.tenantId),
        eq(socialProviderConnections.tenantId, input.tenantId),
        eq(socialProviderConnections.userId, input.userId),
        eq(socialProviderConnections.provider, "meta")
      )
    )
    .limit(1);
  if (!ownedPage)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });

  const previousTo = addDays(dateFrom, -1);
  const previousFrom = addDays(previousTo, -(dayCount - 1));
  const [
    daily,
    previousDaily,
    posts,
    previousPosts,
    lastSyncRows,
    firstDataRows,
  ] = await Promise.all([
    readDailyRows({
      tenantId: input.tenantId,
      pageId: input.pageId,
      dateFrom,
      dateTo,
    }),
    readDailyRows({
      tenantId: input.tenantId,
      pageId: input.pageId,
      dateFrom: previousFrom,
      dateTo: previousTo,
    }),
    readPostRows({
      tenantId: input.tenantId,
      pageId: input.pageId,
      publishedFrom: dateFrom,
      publishedTo: dateTo,
      snapshotAsOf: dateTo,
    }),
    readPostRows({
      tenantId: input.tenantId,
      pageId: input.pageId,
      publishedFrom: previousFrom,
      publishedTo: previousTo,
      snapshotAsOf: dateTo,
    }),
    db.execute(sql<Array<{ captured_at: Date | string | null }>>`
      SELECT GREATEST(
        (SELECT MAX("capturedAt") FROM "social_page_analytics_daily" WHERE "tenantId" = ${input.tenantId} AND "pageId" = ${input.pageId}),
        (SELECT MAX("capturedAt") FROM "social_post_analytics_snapshots" WHERE "tenantId" = ${input.tenantId} AND "pageId" = ${input.pageId})
      ) AS captured_at
    `),
    db.execute(sql<Array<{ first_date: string | null }>>`
      SELECT MIN("metricDate")::text AS first_date FROM "social_page_analytics_daily"
      WHERE "tenantId" = ${input.tenantId} AND "pageId" = ${input.pageId}
    `),
  ]);
  const currentTotals = totalsFromRows(daily, posts);
  const previousTotals = totalsFromRows(previousDaily, previousPosts);
  const topPosts = posts
    .map(postDto)
    .sort(
      (a, b) =>
        (b.views ?? -1) - (a.views ?? -1) ||
        (b.engagement ?? -1) - (a.engagement ?? -1)
    )
    .slice(0, 20);
  const rawLastSync = lastSyncRows[0]?.captured_at;
  const lastSyncedAt = rawLastSync ? new Date(rawLastSync).toISOString() : null;

  return {
    pageId: input.pageId,
    dateFrom,
    dateTo,
    previousDateFrom: previousFrom,
    previousDateTo: previousTo,
    current: currentTotals,
    previous: previousTotals,
    growth: {
      views: compareSocialMetric(currentTotals.views, previousTotals.views),
      likes: compareSocialMetric(currentTotals.likes, previousTotals.likes),
      comments: compareSocialMetric(
        currentTotals.comments,
        previousTotals.comments
      ),
      shares: compareSocialMetric(currentTotals.shares, previousTotals.shares),
      engagements: compareSocialMetric(
        currentTotals.engagements,
        previousTotals.engagements
      ),
      follows: compareSocialMetric(
        currentTotals.follows,
        previousTotals.follows
      ),
    },
    daily: toDailyTrend(daily, dateFrom, dateTo),
    metricCoverage: {
      viewsDays: daily.filter(row => asNumber(row.views) !== null).length,
      likesDays: daily.filter(row => asNumber(row.likes) !== null).length,
      engagementDays: daily.filter(row => asNumber(row.engagements) !== null)
        .length,
      followDays: daily.filter(row => asNumber(row.follows) !== null).length,
      commentPosts: posts.filter(row => asNumber(row.comments) !== null).length,
      sharePosts: posts.filter(row => asNumber(row.shares) !== null).length,
      posts: posts.length,
      expectedDays: dayCount,
    },
    topPosts,
    analyzedPostCount: posts.length,
    lastSyncedAt,
    firstDataDate: firstDataRows[0]?.first_date ?? null,
    hasData: daily.length > 0 || posts.length > 0,
    postMetricsNote:
      "Post likes, comments, and shares are lifetime totals for posts published in the selected period.",
  };
}

export async function getSocialAnalyticsSyncStatus(input: {
  tenantId: string;
  userId: number;
  jobId: string;
}) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  const [job] = await db
    .select({
      id: workerJobs.id,
      status: workerJobs.status,
      progress: workerJobs.progressJson,
      output: workerJobs.outputJson,
      errorCode: workerJobs.errorCode,
      createdAt: workerJobs.createdAt,
      finishedAt: workerJobs.finishedAt,
    })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.id, input.jobId),
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId),
        eq(workerJobs.jobType, SOCIAL_ANALYTICS_SYNC_JOB_TYPE)
      )
    )
    .limit(1);
  if (!job)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Analytics sync job not found",
    });
  return {
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    output: job.output,
    errorCode: job.errorCode,
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

export async function listPagesForDailyAnalyticsSweep() {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  return db
    .select({
      tenantId: socialPages.tenantId,
      pageId: socialPages.id,
      grantedScopes: socialProviderConnections.grantedScopes,
      metadata: socialPages.metadata,
    })
    .from(socialPages)
    .innerJoin(
      socialProviderConnections,
      eq(socialProviderConnections.id, socialPages.connectionId)
    )
    .where(
      and(
        eq(socialProviderConnections.tenantId, socialPages.tenantId),
        eq(socialProviderConnections.provider, "meta"),
        eq(socialProviderConnections.status, "active"),
        eq(socialPages.status, "active")
      )
    )
    .orderBy(asc(socialPages.tenantId), asc(socialPages.id));
}

export function defaultSocialAnalyticsDateRange(now = new Date()) {
  const dateTo = now.toISOString().slice(0, 10);
  return { dateFrom: addDays(dateTo, -(MAX_ANALYTICS_DAYS - 1)), dateTo };
}
