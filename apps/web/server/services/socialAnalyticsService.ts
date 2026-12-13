import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";

import {
  socialPageAnalyticsDaily,
  socialPages,
  socialPosts,
  socialPostAnalyticsSnapshots,
  socialMetricCapabilityStatuses,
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
  pageCategory: string | null;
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
  rawMetrics: Record<string, unknown>;
};

type MetaPostMetric = {
  providerPostId: string;
  providerVideoId?: string | null;
  publishedAt: string | null;
  contentText: string;
  permalinkUrl: string | null;
  mediaType: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  rawMetrics: Record<string, unknown>;
  metricStatuses?: Record<string, Record<string, unknown>>;
};

type MetaAnalyticsSyncPayload = {
  pageId: number;
  providerPageId: string;
  dateFrom: string;
  dateTo: string;
  capturedAt: string;
  apiVersion?: string;
  pageMetrics: MetaPageMetric[];
  posts: MetaPostMetric[];
  metricStatuses?: Array<Record<string, unknown>>;
  metricRegistry?: Array<Record<string, unknown>>;
  collectionCoverage?: {
    eligiblePosts: number | null;
    collectedPosts: number;
    videoIdsMapped: number;
    videoIdsMissing: number;
  };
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

type SocialCreativeMetricInput = {
  views: string | number | null;
  likes: string | number | null;
  comments: string | number | null;
  shares: string | number | null;
};

type SocialCreativeAttributionInput = {
  socialPostId: number;
  providerPostId: string;
  metadata: unknown;
  runMetadata?: unknown;
  metrics: SocialCreativeMetricInput;
};

const CREATIVE_POST_SOURCES = new Set([
  "marketplace_auto_review_reels",
  "marketplace_auto_review_photo_post",
]);
const UNAVAILABLE_CREATIVE_METRICS = [
  "reach",
  "impressions",
  "watchTime",
  "retention",
  "ctr",
  "conversions",
  "revenue",
] as const;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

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

/**
 * Projects only receipt-bound creative facts. It deliberately does not infer a
 * variant, hook, conversion, or policy outcome when the source did not retain
 * one.
 */
export function buildSocialCreativeAttribution(
  input: SocialCreativeAttributionInput
) {
  const metadata = record(input.metadata);
  if (!CREATIVE_POST_SOURCES.has(String(metadata.source))) return null;

  const snapshot = record(metadata.snapshot);
  const creativeAttribution = record(metadata.creativeAttribution);
  const violationFeedback = Array.isArray(metadata.violationFeedback)
    ? metadata.violationFeedback.map(record)
    : [];
  const metrics = {
    views: asNumber(input.metrics.views),
    likes: asNumber(input.metrics.likes),
    comments: asNumber(input.metrics.comments),
    shares: asNumber(input.metrics.shares),
  };
  const available = Object.entries(metrics)
    .filter(([, value]) => value !== null)
    .map(([name]) => name);

  return {
    socialPostId: input.socialPostId,
    providerPostId: input.providerPostId,
    runId: text(metadata.autoReviewRunId),
    variant:
      text(metadata.selectedPhotoVariant) ?? text(snapshot.selectedVariant),
    format:
      text(creativeAttribution.format) ??
      text(metadata.publicationFormat) ??
      text(snapshot.publicationFormat),
    hook: text(creativeAttribution.hook),
    metrics,
    metricCoverage: {
      available,
      unavailable: [
        ...Object.keys(metrics).filter(name => !available.includes(name)),
        ...UNAVAILABLE_CREATIVE_METRICS,
      ],
    },
    violationFeedback: {
      count: violationFeedback.length,
      platformCount: violationFeedback.filter(
        entry => entry.source === "platform"
      ).length,
      userEvidenceCount: violationFeedback.filter(
        entry => entry.source === "user_evidence"
      ).length,
    },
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
      pageCategory: socialPages.pageCategory,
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
      pageCategory: row.pageCategory,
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

function normalizePostMetricMap(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, unknown> = {};
  const copyMetricValue = (candidate: unknown, depth = 0): unknown => {
    if (depth > 4) return undefined;
    if (typeof candidate === "number")
      return Number.isFinite(candidate) ? candidate : undefined;
    if (typeof candidate === "boolean") return candidate;
    if (typeof candidate === "string") return candidate.slice(0, 500);
    if (Array.isArray(candidate)) {
      return candidate
        .slice(0, 100)
        .map(item => copyMetricValue(item, depth + 1));
    }
    if (candidate && typeof candidate === "object") {
      return Object.fromEntries(
        Object.entries(candidate as Record<string, unknown>)
          .filter(([key]) => !/access.?token|secret|password/i.test(key))
          .slice(0, 100)
          .map(([key, item]) => [
            key.slice(0, 120),
            copyMetricValue(item, depth + 1),
          ])
          .filter(([, item]) => item !== undefined)
      );
    }
    return undefined;
  };
  for (const [metricName, candidate] of Object.entries(
    value as Record<string, unknown>
  ).slice(0, 40)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,100}$/u.test(metricName)) continue;
    const normalized = copyMetricValue(candidate);
    if (normalized !== undefined) output[metricName] = normalized;
  }
  try {
    return JSON.stringify(output).length <= 32_768 ? output : {};
  } catch {
    return {};
  }
}

function normalizeMetricStatus(
  row: Record<string, unknown>,
  fallbackApiVersion: string,
  fallbackStatus?: string
) {
  const allowedStatuses = new Set([
    "available",
    "partial",
    "missing",
    "unsupported",
    "permission_denied",
    "pending",
    "failed",
  ]);
  const status = text(row.status) ?? fallbackStatus;
  const metricName = text(row.metricName);
  const endpoint = text(row.endpoint);
  const attemptedAt = text(row.lastAttemptedAt);
  if (!status || !allowedStatuses.has(status) || !metricName || !endpoint) {
    return null;
  }
  const parsedAttemptedAt = attemptedAt ? new Date(attemptedAt) : null;
  if (parsedAttemptedAt && Number.isNaN(parsedAttemptedAt.getTime()))
    return null;
  const successfulAt = text(row.lastSuccessfulAt);
  const parsedSuccessfulAt = successfulAt ? new Date(successfulAt) : null;
  const contentTypes = Array.isArray(row.supportedContentTypes)
    ? row.supportedContentTypes
        .filter((value): value is string => typeof value === "string")
        .slice(0, 20)
    : [];
  const permissions = Array.isArray(row.requiredPermissions)
    ? row.requiredPermissions
        .filter((value): value is string => typeof value === "string")
        .slice(0, 20)
    : [];
  const breakdowns = Array.isArray(row.supportedBreakdowns)
    ? row.supportedBreakdowns
        .filter((value): value is string => typeof value === "string")
        .slice(0, 20)
    : [];
  const pageTasks = Array.isArray(row.requiredPageTasks)
    ? row.requiredPageTasks
        .filter((value): value is string => typeof value === "string")
        .slice(0, 20)
    : [];
  const errorCode = text(row.errorCode);
  return {
    apiVersion: text(row.apiVersion) ?? fallbackApiVersion,
    endpoint: endpoint.slice(0, 80),
    metricName: metricName.slice(0, 120),
    status,
    documentationStatus: (text(row.documentationStatus) ?? "unknown").slice(
      0,
      32
    ),
    documentationSource: text(row.documentationSource)?.slice(0, 400) ?? null,
    documentationCheckedAt:
      text(row.documentationCheckedAt) &&
      /^\d{4}-\d{2}-\d{2}$/.test(text(row.documentationCheckedAt)!)
        ? text(row.documentationCheckedAt)!
        : null,
    definition: text(row.definition)?.slice(0, 1000) ?? null,
    unit: text(row.unit)?.slice(0, 64) ?? null,
    period: text(row.period)?.slice(0, 32) ?? null,
    supportedContentTypes: contentTypes,
    supportedBreakdowns: breakdowns,
    requiredPermissions: permissions,
    requiredPageTasks: pageTasks,
    lastAttemptedAt: parsedAttemptedAt,
    lastSuccessfulAt:
      parsedSuccessfulAt && !Number.isNaN(parsedSuccessfulAt.getTime())
        ? parsedSuccessfulAt
        : null,
    errorCode: errorCode?.slice(0, 80) ?? null,
    sampleCount:
      typeof row.sampleCount === "number" &&
      Number.isSafeInteger(row.sampleCount) &&
      row.sampleCount >= 0
        ? row.sampleCount
        : null,
    attemptCount:
      typeof row.attemptCount === "number" &&
      Number.isSafeInteger(row.attemptCount) &&
      row.attemptCount >= 0
        ? row.attemptCount
        : null,
    eligibleCount:
      typeof row.eligibleCount === "number" &&
      Number.isSafeInteger(row.eligibleCount) &&
      row.eligibleCount >= 0
        ? row.eligibleCount
        : null,
  };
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
  metricStatuses: number;
  coverage: MetaAnalyticsSyncPayload["collectionCoverage"];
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
          providerVideoId:
            typeof post.providerVideoId === "string" &&
            post.providerVideoId.length <= 255
              ? post.providerVideoId
              : null,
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
          rawMetrics: normalizePostMetricMap(post.rawMetrics),
          metricStatuses: record(post.metricStatuses) as Record<
            string,
            Record<string, unknown>
          >,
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
            providerVideoId:
              typeof post.providerVideoId === "string" &&
              post.providerVideoId.length <= 255
                ? post.providerVideoId
                : null,
            mediaType:
              typeof post.mediaType === "string"
                ? post.mediaType.slice(0, 40)
                : "unknown",
            views: post.views,
            likes: post.likes,
            comments: post.comments,
            shares: post.shares,
            rawMetrics: normalizePostMetricMap(post.rawMetrics),
            metricStatuses: record(post.metricStatuses) as Record<
              string,
              Record<string, unknown>
            >,
            capturedAt,
          },
        });
    }

    const statusConflictTarget = [
      socialMetricCapabilityStatuses.tenantId,
      socialMetricCapabilityStatuses.pageId,
      socialMetricCapabilityStatuses.apiVersion,
      socialMetricCapabilityStatuses.endpoint,
      socialMetricCapabilityStatuses.metricName,
    ];
    for (const candidate of payload.metricRegistry ?? []) {
      const status = normalizeMetricStatus(
        record(candidate),
        payload.apiVersion ?? "unknown",
        "pending"
      );
      if (!status) continue;
      await tx
        .insert(socialMetricCapabilityStatuses)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          ...status,
          updatedAt: capturedAt,
        })
        .onConflictDoUpdate({
          target: statusConflictTarget,
          set: {
            documentationStatus: status.documentationStatus,
            documentationSource: status.documentationSource,
            documentationCheckedAt: status.documentationCheckedAt,
            definition: status.definition,
            unit: status.unit,
            period: status.period,
            supportedContentTypes: status.supportedContentTypes,
            supportedBreakdowns: status.supportedBreakdowns,
            requiredPermissions: status.requiredPermissions,
            requiredPageTasks: status.requiredPageTasks,
            updatedAt: capturedAt,
          },
        });
    }

    for (const candidate of payload.metricStatuses ?? []) {
      const status = normalizeMetricStatus(
        record(candidate),
        payload.apiVersion ?? "unknown"
      );
      if (!status) continue;
      await tx
        .insert(socialMetricCapabilityStatuses)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          ...status,
          updatedAt: capturedAt,
        })
        .onConflictDoUpdate({
          target: statusConflictTarget,
          set: {
            status: status.status,
            documentationStatus: status.documentationStatus,
            documentationSource: status.documentationSource,
            documentationCheckedAt: status.documentationCheckedAt,
            definition: status.definition,
            unit: status.unit,
            period: status.period,
            supportedContentTypes: status.supportedContentTypes,
            supportedBreakdowns: status.supportedBreakdowns,
            requiredPermissions: status.requiredPermissions,
            requiredPageTasks: status.requiredPageTasks,
            lastAttemptedAt: status.lastAttemptedAt,
            lastSuccessfulAt: status.lastSuccessfulAt,
            errorCode: status.errorCode,
            sampleCount: status.sampleCount,
            attemptCount: status.attemptCount,
            eligibleCount: status.eligibleCount,
            updatedAt: capturedAt,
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
    metricStatuses: Array.isArray(payload.metricStatuses)
      ? payload.metricStatuses.length
      : 0,
    coverage: payload.collectionCoverage,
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

async function readAllPagesDailyRows(input: {
  tenantId: string;
  userId: number;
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
    SELECT analytics."metricDate"::text AS metric_date,
      SUM(analytics."views")::text AS views,
      SUM(analytics."likes")::text AS likes,
      SUM(analytics."engagements")::text AS engagements,
      SUM(analytics."follows")::text AS follows
    FROM "social_page_analytics_daily" AS analytics
    INNER JOIN "social_pages" AS page
      ON page."id" = analytics."pageId"
      AND page."tenantId" = analytics."tenantId"
    INNER JOIN "social_provider_connections" AS connection
      ON connection."id" = page."connectionId"
      AND connection."tenantId" = page."tenantId"
    WHERE analytics."tenantId" = ${input.tenantId}
      AND connection."userId" = ${input.userId}
      AND connection."provider" = 'meta'
      AND connection."status" = 'active'
      AND page."status" = 'active'
      AND analytics."metricDate" BETWEEN ${input.dateFrom}::date AND ${input.dateTo}::date
    GROUP BY analytics."metricDate"
    ORDER BY analytics."metricDate" ASC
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
    allPagesDaily,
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
    readAllPagesDailyRows({
      tenantId: input.tenantId,
      userId: input.userId,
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
    allPagesDaily: toDailyTrend(allPagesDaily, dateFrom, dateTo),
    allPagesHasData: allPagesDaily.length > 0,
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

type CreativeAttributionRow = {
  social_post_id: number;
  provider_post_id: string;
  metadata: unknown;
  run_metadata: unknown;
  views: string | number | null;
  likes: string | number | null;
  comments: string | number | null;
  shares: string | number | null;
};

/** Returns only published Auto Review receipts whose post IDs Meta can match. */
export async function getSocialCreativePerformance(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  dateFrom: string;
  dateTo: string;
}) {
  const dateFrom = safeDate(input.dateFrom, "dateFrom");
  const dateTo = safeDate(input.dateTo, "dateTo");
  if (dateFrom > dateTo) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "dateFrom must not be after dateTo",
    });
  }
  await getOwnedPage(input.tenantId, input.pageId, input.userId);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const rows = await db.execute(sql<CreativeAttributionRow[]>`
    SELECT DISTINCT ON (p.id)
      p.id AS social_post_id,
      p."providerPostId" AS provider_post_id,
      p.metadata AS metadata,
      s.views::text AS views,
      s.likes::text AS likes,
      s.comments::text AS comments,
      s.shares::text AS shares
    FROM "social_posts" p
    LEFT JOIN "social_post_analytics_snapshots" s
      ON s."tenantId" = p."tenantId"
      AND s."pageId" = p."pageId"
      AND s."providerPostId" = p."providerPostId"
      AND s."snapshotDate" <= ${dateTo}::date
    WHERE p."tenantId" = ${input.tenantId}
      AND p."pageId" = ${input.pageId}
      AND p."createdByUserId" = ${input.userId}
      AND p.status = 'published'
      AND p."providerPostId" IS NOT NULL
      AND p."publishedAt" >= ${dateFrom}::date
      AND p."publishedAt" < (${dateTo}::date + 1)
      AND p.metadata->>'source' IN ('marketplace_auto_review_reels', 'marketplace_auto_review_photo_post')
    ORDER BY p.id, s."snapshotDate" DESC NULLS LAST
  `);
  const attribution = rows
    .map(row =>
      buildSocialCreativeAttribution({
        socialPostId: row.social_post_id,
        providerPostId: row.provider_post_id,
        metadata: row.metadata,
        metrics: row,
      })
    )
    .filter((row): row is NonNullable<typeof row> => row !== null);

  return {
    pageId: input.pageId,
    dateFrom,
    dateTo,
    attribution,
    dataSource: {
      provider: "meta",
      scope: "published Auto Review receipts matched to Meta post IDs",
      unavailableMetrics: UNAVAILABLE_CREATIVE_METRICS,
      note: "Feedback is evidence intake only; it is not a verified policy decision.",
    },
  };
}

export async function recordSocialViolationFeedback(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  socialPostId: number;
  source: "user_evidence";
  category: string;
  ruleId?: string;
  summary?: string;
  evidenceRef?: string;
}) {
  await getOwnedPage(input.tenantId, input.pageId, input.userId);
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const [post] = await db
    .select({
      id: socialPosts.id,
      metadata: socialPosts.metadata,
      status: socialPosts.status,
      updatedAt: socialPosts.updatedAt,
    })
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, input.socialPostId),
        eq(socialPosts.tenantId, input.tenantId),
        eq(socialPosts.pageId, input.pageId)
      )
    )
    .limit(1);
  if (!post) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Published post not found",
    });
  }
  if (post.status !== "published") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Violation feedback can be attached only to published posts",
    });
  }
  const metadata = record(post.metadata);
  if (!CREATIVE_POST_SOURCES.has(String(metadata.source))) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Post is not an Auto Review publishing receipt",
    });
  }
  const existing = Array.isArray(metadata.violationFeedback)
    ? metadata.violationFeedback.map(record)
    : [];
  const feedback = {
    source: input.source,
    category: input.category,
    ...(input.ruleId ? { ruleId: input.ruleId } : {}),
    ...(input.summary ? { summary: input.summary } : {}),
    ...(input.evidenceRef ? { evidenceRef: input.evidenceRef } : {}),
    reportedByUserId: input.userId,
    reportedAt: new Date().toISOString(),
    verificationStatus: "unverified",
  };
  const [updated] = await db
    .update(socialPosts)
    .set({
      metadata: {
        ...metadata,
        violationFeedback: [...existing.slice(-19), feedback],
      },
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(socialPosts.id, post.id),
        eq(socialPosts.updatedAt, post.updatedAt)
      )
    )
    .returning({ id: socialPosts.id });
  if (!updated) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Post feedback changed; reload and submit again",
    });
  }
  return {
    socialPostId: post.id,
    runId: text(metadata.autoReviewRunId),
    verificationStatus: "unverified" as const,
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
