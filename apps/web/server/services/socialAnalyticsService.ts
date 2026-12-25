import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";

import {
  socialPageAnalyticsDaily,
  socialPages,
  socialPosts,
  socialPostAnalyticsSnapshots,
  socialPostMetricObservations,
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
import {
  reconcileSocialAnalyticsCsvPageIdentity,
  buildSocialCsvImportIdentityIndex,
  parseSocialAnalyticsCsv,
  reconcileSocialAnalyticsCsvRowWithIndex,
  type SocialCsvIdentityCandidate,
} from "./socialAnalyticsCsvImport";

export const SOCIAL_ANALYTICS_SYNC_JOB_TYPE = "social.analytics.sync";
export const SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE =
  "social.analytics.daily_sweep";
export const SOCIAL_ANALYTICS_AGE_SWEEP_JOB_TYPE =
  "social.analytics.age_checkpoint_sweep";
export const SOCIAL_ANALYTICS_AGE_SYNC_JOB_TYPE =
  "social.analytics.age_checkpoint_sync";
export const SOCIAL_ANALYTICS_REQUIRED_SCOPES = [
  "read_insights",
  "pages_read_engagement",
] as const;
const MAX_ANALYTICS_DAYS = 90;
const META_SYNC_TIMEOUT_MS = 120_000;

const SOCIAL_ANALYTICS_AGE_CHECKPOINTS = [
  { label: "1h", seconds: 60 * 60, tolerance: 30 * 60 },
  { label: "6h", seconds: 6 * 60 * 60, tolerance: 30 * 60 },
  { label: "24h", seconds: 24 * 60 * 60, tolerance: 60 * 60 },
  { label: "72h", seconds: 72 * 60 * 60, tolerance: 60 * 60 },
  { label: "7d", seconds: 7 * 24 * 60 * 60, tolerance: 60 * 60 },
  { label: "14d", seconds: 14 * 24 * 60 * 60, tolerance: 2 * 60 * 60 },
  { label: "30d", seconds: 30 * 24 * 60 * 60, tolerance: 2 * 60 * 60 },
] as const;
const SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS = 3;
const SOCIAL_ANALYTICS_AGE_CHECKPOINT_RETRY_DELAY_MS = 10 * 60 * 1000;

export type SocialAnalyticsAgeCheckpointAttemptState =
  "retryable" | "complete" | "terminal" | "exhausted";

export type SocialAnalyticsCapturePost = {
  postId: string;
  videoId: string | null;
  publishedAt: string | null;
  permalinkUrl: string | null;
  contentText: string | null;
  mediaType: string;
};

export function resolveSocialAnalyticsAgeCheckpoint(ageSeconds: number) {
  if (!Number.isSafeInteger(ageSeconds) || ageSeconds < 0) return null;
  return (
    SOCIAL_ANALYTICS_AGE_CHECKPOINTS.find(
      checkpoint =>
        Math.abs(ageSeconds - checkpoint.seconds) <= checkpoint.tolerance
    )?.label ?? null
  );
}

export function classifySocialAnalyticsAgeCheckpointAttempt(
  metricsValue: unknown,
  attemptNumber = 1
): SocialAnalyticsAgeCheckpointAttemptState {
  const metrics = record(metricsValue);
  const statuses = Object.values(metrics).map(metric =>
    text(record(metric).status)?.toLowerCase()
  );
  if (!statuses.length) {
    return attemptNumber >= SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS
      ? "exhausted"
      : "retryable";
  }
  const retryable = statuses.some(
    status =>
      !status ||
      !["available", "unsupported", "permission_denied"].includes(status)
  );
  if (retryable) {
    return attemptNumber >= SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS
      ? "exhausted"
      : "retryable";
  }
  return statuses.includes("available") ? "complete" : "terminal";
}

export function mergeSocialAnalyticsAgeCheckpointMetrics(
  previousValue: unknown,
  currentValue: unknown
) {
  const previous = record(previousValue);
  const current = record(currentValue);
  const merged: Record<string, Record<string, unknown>> = Object.fromEntries(
    Object.entries(previous).map(([name, metric]) => [name, record(metric)])
  );
  for (const [name, metricValue] of Object.entries(current)) {
    const metric = record(metricValue);
    const previousMetric = record(previous[name]);
    if (
      text(previousMetric.status)?.toLowerCase() === "available" &&
      text(metric.status)?.toLowerCase() !== "available"
    ) {
      merged[name] = {
        ...previousMetric,
        latestAttemptStatus: text(metric.status) ?? "missing",
        latestAttemptedAt: text(metric.lastAttemptedAt),
        latestAttemptErrorCode: text(metric.errorCode),
      };
      continue;
    }
    merged[name] = metric;
  }
  return merged;
}

export function shouldRetrySocialAnalyticsAgeCheckpointObservation(input: {
  capturedAt: Date | string | null;
  metrics: unknown;
  sourceDefinition: unknown;
  now?: Date;
}) {
  const sourceDefinition = record(input.sourceDefinition);
  const storedAttemptNumber = Number(sourceDefinition.attemptNumber);
  const attemptNumber =
    Number.isSafeInteger(storedAttemptNumber) && storedAttemptNumber > 0
      ? storedAttemptNumber
      : 1;
  if (attemptNumber >= SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS) {
    return false;
  }

  const storedState = text(sourceDefinition.attemptState);
  const attemptState =
    storedState === "retryable" ||
    storedState === "complete" ||
    storedState === "terminal" ||
    storedState === "exhausted"
      ? storedState
      : classifySocialAnalyticsAgeCheckpointAttempt(
          input.metrics,
          attemptNumber
        );
  if (attemptState !== "retryable") return false;

  if (input.capturedAt) {
    const capturedAt = new Date(input.capturedAt);
    if (!Number.isNaN(capturedAt.getTime())) {
      const now = input.now ?? new Date();
      if (
        now.getTime() - capturedAt.getTime() <
        SOCIAL_ANALYTICS_AGE_CHECKPOINT_RETRY_DELAY_MS
      ) {
        return false;
      }
    }
  }
  return true;
}

export function isSocialAnalyticsAgeCheckpointWithinWindow(input: {
  publishedAt: Date | string | null;
  capturedAt: Date | string;
  ageCheckpoint: string;
}) {
  if (!input.publishedAt) return false;
  const publishedAt = new Date(input.publishedAt);
  const capturedAt = new Date(input.capturedAt);
  if (
    Number.isNaN(publishedAt.getTime()) ||
    Number.isNaN(capturedAt.getTime())
  ) {
    return false;
  }
  const ageSeconds = Math.floor(
    (capturedAt.getTime() - publishedAt.getTime()) / 1000
  );
  return (
    ageSeconds >= 0 &&
    resolveSocialAnalyticsAgeCheckpoint(ageSeconds) === input.ageCheckpoint
  );
}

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

function asNumber(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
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
    conceptId: text(creativeAttribution.conceptId),
    planRevision: typeof creativeAttribution.planRevision === "number" ? creativeAttribution.planRevision : null,
    openingHookMechanism: text(creativeAttribution.openingHookMechanism),
    openingHookIntensity: text(creativeAttribution.openingHookIntensity),
    ...(text(creativeAttribution.creativeFormat)
      ? { creativeFormat: text(creativeAttribution.creativeFormat) }
      : {}),
    ...(text(creativeAttribution.narrativePattern)
      ? { narrativePattern: text(creativeAttribution.narrativePattern) }
      : {}),
    ...(text(creativeAttribution.hookType)
      ? { hookType: text(creativeAttribution.hookType) }
      : {}),
    ...(text(creativeAttribution.comedyStyle)
      ? { comedyStyle: text(creativeAttribution.comedyStyle) }
      : {}),
    ...(text(creativeAttribution.narrationMode)
      ? { narrationMode: text(creativeAttribution.narrationMode) }
      : {}),
    ...(text(creativeAttribution.plotStructure)
      ? { plotStructure: text(creativeAttribution.plotStructure) }
      : {}),
    ...(Array.isArray(creativeAttribution.visualEvents)
      ? {
          visualEvents: creativeAttribution.visualEvents
            .filter(
              (value: unknown): value is string => typeof value === "string"
            )
            .map(value => value.trim())
            .filter(Boolean),
        }
      : {}),
    ...(Array.isArray(creativeAttribution.characterIds)
      ? {
          characterIds: creativeAttribution.characterIds
            .filter(
              (value: unknown): value is string => typeof value === "string"
            )
            .map(value => value.trim())
            .filter(Boolean),
        }
      : {}),
    ...(asNumber(creativeAttribution.durationSeconds) !== null
      ? { durationSeconds: asNumber(creativeAttribution.durationSeconds) }
      : {}),
    ...(asNumber(creativeAttribution.productionCost) !== null
      ? { productionCost: asNumber(creativeAttribution.productionCost) }
      : {}),
    ...(text(creativeAttribution.experimentId)
      ? { experimentId: text(creativeAttribution.experimentId) }
      : {}),
    ...(text(creativeAttribution.pageDnaSnapshotId)
      ? { pageDnaSnapshotId: text(creativeAttribution.pageDnaSnapshotId) }
      : {}),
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
  capturePosts?: SocialAnalyticsCapturePost[];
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
        ...(input.capturePosts
          ? {
              capture_posts: input.capturePosts.map(post => ({
                post_id: post.postId,
                video_id: post.videoId,
                published_at: post.publishedAt,
                permalink_url: post.permalinkUrl,
                content_text: post.contentText,
                media_type: post.mediaType,
              })),
            }
          : {}),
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

export async function listSocialAnalyticsAgeCheckpointCandidates(
  tenantId: string,
  pageId: number,
  now = new Date()
) {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_UNAVAILABLE");
  const lookback = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
  const [snapshots, socialPostRows, capturedRows] = await Promise.all([
    db
      .select({
        providerPostId: socialPostAnalyticsSnapshots.providerPostId,
        providerVideoId: socialPostAnalyticsSnapshots.providerVideoId,
        publishedAt: socialPostAnalyticsSnapshots.publishedAt,
        permalinkUrl: socialPostAnalyticsSnapshots.permalinkUrl,
        contentText: socialPostAnalyticsSnapshots.contentText,
        mediaType: socialPostAnalyticsSnapshots.mediaType,
      })
      .from(socialPostAnalyticsSnapshots)
      .where(
        and(
          eq(socialPostAnalyticsSnapshots.tenantId, tenantId),
          eq(socialPostAnalyticsSnapshots.pageId, pageId),
          gte(socialPostAnalyticsSnapshots.publishedAt, lookback),
          lte(socialPostAnalyticsSnapshots.publishedAt, now)
        )
      )
      .orderBy(desc(socialPostAnalyticsSnapshots.capturedAt))
      .limit(20_000),
    db
      .select({
        providerPostId: socialPosts.providerPostId,
        publishedAt: socialPosts.publishedAt,
        contentText: socialPosts.contentText,
        permalinkUrl: socialPosts.contentLink,
        metadata: socialPosts.metadata,
      })
      .from(socialPosts)
      .where(
        and(
          eq(socialPosts.tenantId, tenantId),
          eq(socialPosts.pageId, pageId),
          eq(socialPosts.status, "published"),
          gte(socialPosts.publishedAt, lookback),
          lte(socialPosts.publishedAt, now)
        )
      )
      .limit(20_000),
    db
      .select({
        providerPostId: socialPostMetricObservations.providerPostId,
        ageCheckpoint: socialPostMetricObservations.ageCheckpoint,
        capturedAt: socialPostMetricObservations.capturedAt,
        sourceDefinition: socialPostMetricObservations.sourceDefinition,
        metrics: socialPostMetricObservations.metrics,
      })
      .from(socialPostMetricObservations)
      .where(
        and(
          eq(socialPostMetricObservations.tenantId, tenantId),
          eq(socialPostMetricObservations.pageId, pageId),
          eq(socialPostMetricObservations.sourceType, "meta_api"),
          eq(socialPostMetricObservations.captureKind, "age_checkpoint"),
          or(
            and(
              gte(socialPostMetricObservations.capturedAt, lookback),
              lte(socialPostMetricObservations.capturedAt, now)
            ),
            isNull(socialPostMetricObservations.capturedAt)
          )
        )
      )
      .orderBy(desc(socialPostMetricObservations.capturedAt))
      .limit(50_000),
  ]);

  const posts = new Map<string, SocialAnalyticsCapturePost>();
  const addPost = (candidate: {
    providerPostId: string | null;
    videoId?: string | null;
    publishedAt: Date | string | null;
    permalinkUrl?: string | null;
    contentText?: string | null;
    mediaType?: string | null;
  }) => {
    const postId = text(candidate.providerPostId);
    if (!postId || !/^[0-9_]{1,255}$/.test(postId)) return;
    const previous = posts.get(postId);
    const publishedAt = candidate.publishedAt
      ? new Date(candidate.publishedAt)
      : null;
    const normalizedPublishedAt =
      publishedAt && !Number.isNaN(publishedAt.getTime())
        ? publishedAt.toISOString()
        : null;
    posts.set(postId, {
      postId,
      videoId: previous?.videoId ?? text(candidate.videoId),
      publishedAt: previous?.publishedAt ?? normalizedPublishedAt,
      permalinkUrl: previous?.permalinkUrl ?? text(candidate.permalinkUrl),
      contentText: previous?.contentText ?? text(candidate.contentText),
      mediaType: previous?.mediaType ?? text(candidate.mediaType) ?? "unknown",
    });
  };

  for (const row of snapshots) {
    addPost({
      providerPostId: row.providerPostId,
      videoId: row.providerVideoId,
      publishedAt: row.publishedAt,
      permalinkUrl: row.permalinkUrl,
      contentText: row.contentText,
      mediaType: row.mediaType,
    });
  }
  for (const row of socialPostRows) {
    const metadata = record(row.metadata);
    addPost({
      providerPostId: row.providerPostId,
      videoId: text(metadata.providerVideoId ?? metadata.videoId),
      publishedAt: row.publishedAt,
      permalinkUrl: row.permalinkUrl ?? text(metadata.permalinkUrl),
      contentText: row.contentText,
      mediaType: text(metadata.mediaType ?? metadata.contentType),
    });
  }

  const captured = new Map(
    capturedRows
      .filter(
        row =>
          typeof row.providerPostId === "string" &&
          typeof row.ageCheckpoint === "string"
      )
      .map(row => [`${row.providerPostId}:${row.ageCheckpoint}`, row] as const)
  );
  const candidates = new Map<string, SocialAnalyticsCapturePost[]>();
  for (const post of posts.values()) {
    if (!post.publishedAt) continue;
    const ageSeconds = Math.floor(
      (now.getTime() - Date.parse(post.publishedAt)) / 1000
    );
    const checkpoint = resolveSocialAnalyticsAgeCheckpoint(ageSeconds);
    if (!checkpoint) continue;
    const previous = captured.get(`${post.postId}:${checkpoint}`);
    if (
      previous &&
      !shouldRetrySocialAnalyticsAgeCheckpointObservation({
        capturedAt: previous.capturedAt,
        metrics: previous.metrics,
        sourceDefinition: previous.sourceDefinition,
        now,
      })
    ) {
      continue;
    }
    const group = candidates.get(checkpoint) ?? [];
    group.push(post);
    candidates.set(checkpoint, group);
  }
  return Object.fromEntries(
    [...candidates.entries()].map(([checkpoint, group]) => [
      checkpoint,
      group.sort((left, right) => left.postId.localeCompare(right.postId)),
    ])
  ) as Record<string, SocialAnalyticsCapturePost[]>;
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

function observedPostMetricMap(
  post: MetaPostMetric,
  apiVersion: string | undefined
): Record<string, Record<string, unknown>> {
  const rawMetrics = normalizePostMetricMap(post.rawMetrics);
  const values: Record<string, unknown> = {
    ...rawMetrics,
    post_media_view: post.views,
    post_reactions_like_total: post.likes,
    comments_count: post.comments,
    shares_count: post.shares,
  };
  const statuses = record(post.metricStatuses);
  const names = new Set([...Object.keys(values), ...Object.keys(statuses)]);
  return Object.fromEntries(
    [...names].map(metricName => {
      const status = record(statuses[metricName]);
      const value = Object.hasOwn(values, metricName)
        ? values[metricName]
        : null;
      return [
        metricName,
        {
          value,
          status:
            text(status.status) ??
            (value === null || value === undefined ? "missing" : "available"),
          endpoint: text(status.endpoint),
          apiVersion: text(status.apiVersion) ?? apiVersion ?? null,
          lastAttemptedAt: text(status.lastAttemptedAt),
          lastSuccessfulAt: text(status.lastSuccessfulAt),
          errorCode: text(status.errorCode),
        },
      ];
    })
  );
}

type SocialCsvResolvedRow = {
  row: ReturnType<typeof parseSocialAnalyticsCsv>["rows"][number];
  status: "matched" | "unmatched" | "ambiguous";
  candidate: SocialCsvIdentityCandidate | null;
  candidates: SocialCsvIdentityCandidate[];
};

async function reconcileSocialAnalyticsCsvInput(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  csvText: string;
  originalTimezone?: string | null;
  sourceFileName?: string | null;
}) {
  const timezone = input.originalTimezone?.trim() || null;
  if (timezone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date(0));
    } catch {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "CSV timezone must be a valid IANA timezone",
      });
    }
  }

  let parsed: ReturnType<typeof parseSocialAnalyticsCsv>;
  try {
    parsed = parseSocialAnalyticsCsv({
      csvText: input.csvText,
      originalTimezone: timezone,
    });
  } catch (error) {
    const code =
      error instanceof Error ? error.message : "SOCIAL_ANALYTICS_CSV_INVALID";
    if (code.startsWith("SOCIAL_ANALYTICS_CSV_")) {
      throw new TRPCError({ code: "BAD_REQUEST", message: code });
    }
    throw error;
  }

  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database not available",
    });
  }
  const [ownedPage] = await db
    .select({
      id: socialPages.id,
      providerPageId: socialPages.providerPageId,
      pageName: socialPages.pageName,
    })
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
  if (!ownedPage) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });
  }
  const [snapshotRows, socialPostRows] = await Promise.all([
    db
      .select({
        providerPostId: socialPostAnalyticsSnapshots.providerPostId,
        providerVideoId: socialPostAnalyticsSnapshots.providerVideoId,
        permalinkUrl: socialPostAnalyticsSnapshots.permalinkUrl,
        publishedAt: socialPostAnalyticsSnapshots.publishedAt,
      })
      .from(socialPostAnalyticsSnapshots)
      .where(
        and(
          eq(socialPostAnalyticsSnapshots.tenantId, input.tenantId),
          eq(socialPostAnalyticsSnapshots.pageId, input.pageId)
        )
      )
      .limit(20_000),
    db
      .select({
        providerPostId: socialPosts.providerPostId,
        contentLink: socialPosts.contentLink,
        metadata: socialPosts.metadata,
        publishedAt: socialPosts.publishedAt,
      })
      .from(socialPosts)
      .where(
        and(
          eq(socialPosts.tenantId, input.tenantId),
          eq(socialPosts.pageId, input.pageId)
        )
      )
      .limit(20_000),
  ]);

  const candidates = new Map<string, SocialCsvIdentityCandidate>();
  const addCandidate = (inputCandidate: {
    providerPostId: unknown;
    providerVideoId?: unknown;
    permalink?: unknown;
    publishedAt?: Date | string | null;
    identityOrigin?: SocialCsvIdentityCandidate["identityOrigin"];
  }) => {
    const providerPostId = text(inputCandidate.providerPostId);
    if (!providerPostId || providerPostId.length > 255) return;
    const candidate = candidates.get(providerPostId) ?? {
      providerPostId,
      providerVideoIds: [],
      permalinks: [],
      publishedAt: null,
      identityOrigin: inputCandidate.identityOrigin,
    };
    const videoId = text(inputCandidate.providerVideoId);
    const permalink = text(inputCandidate.permalink);
    if (videoId && videoId.length <= 255)
      candidate.providerVideoIds.push(videoId);
    if (permalink && permalink.length <= 2048)
      candidate.permalinks.push(permalink);
    if (!candidate.publishedAt && inputCandidate.publishedAt) {
      const publishedAt = new Date(inputCandidate.publishedAt);
      if (!Number.isNaN(publishedAt.getTime())) {
        candidate.publishedAt = publishedAt.toISOString();
      }
    }
    candidates.set(providerPostId, candidate);
  };

  for (const row of snapshotRows) {
    addCandidate({
      providerPostId: row.providerPostId,
      providerVideoId: row.providerVideoId,
      permalink: row.permalinkUrl,
      publishedAt: row.publishedAt,
      identityOrigin: "page_record",
    });
  }
  for (const row of socialPostRows) {
    const metadata = record(row.metadata);
    addCandidate({
      providerPostId: row.providerPostId,
      providerVideoId:
        metadata.providerVideoId ?? metadata.videoId ?? metadata.video_id,
      permalink:
        row.contentLink ??
        metadata.permalinkUrl ??
        metadata.permalink_url ??
        metadata.postPermalink,
      publishedAt: row.publishedAt,
      identityOrigin: "page_record",
    });
  }

  // Page-scoped CSV Post IDs remain importable before the first Meta sync.
  const identityIndex = buildSocialCsvImportIdentityIndex(
    [...candidates.values()],
    parsed.rows
  );
  const resolvedRows: SocialCsvResolvedRow[] = parsed.rows.map(row => {
    const resolution = reconcileSocialAnalyticsCsvRowWithIndex(
      row,
      identityIndex
    );
    return {
      row,
      status: resolution.status,
      candidate:
        resolution.status === "matched"
          ? (resolution.candidates[0] ?? null)
          : null,
      candidates: resolution.candidates,
    };
  });
  const pageIdentity = (() => {
    try {
      return reconcileSocialAnalyticsCsvPageIdentity({
        rows: parsed.rows,
        expectedProviderPageId: ownedPage.providerPageId,
        expectedPageName: ownedPage.pageName,
        resolvedRows,
      });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== "SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH"
      ) {
        throw error;
      }
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH",
      });
    }
  })();

  const sourceFileName =
    input.sourceFileName
      ?.replace(/\\/gu, "/")
      .split("/")
      .pop()
      ?.replace(/[\u0000-\u001f]/gu, "")
      .slice(0, 255) || null;

  return {
    db,
    parsed,
    selectedProviderPageId: ownedPage.providerPageId,
    resolvedRows: pageIdentity.resolvedRows,
    pageIdentityMismatch: pageIdentity.mismatch,
    sourceFileName,
    timezone,
  };
}

function socialAnalyticsCsvPreview(
  reconciled: Awaited<ReturnType<typeof reconcileSocialAnalyticsCsvInput>>
) {
  const matched = reconciled.resolvedRows.filter(
    row => row.status === "matched"
  ).length;
  const ambiguous = reconciled.resolvedRows.filter(
    row => row.status === "ambiguous"
  ).length;
  const unmatched = reconciled.resolvedRows.filter(
    row => row.status === "unmatched"
  ).length;
  const duplicateRows = reconciled.resolvedRows.filter(
    row => row.row.duplicateOfRowNumber !== null
  ).length;
  const invalidMetricFields = reconciled.resolvedRows.reduce(
    (count, row) =>
      count +
      row.row.invalidFields.filter(
        field => field !== "publishedAt" && field !== "observedAt"
      ).length,
    0
  );
  return {
    fileDigest: reconciled.parsed.fileDigest,
    sourceFileName: reconciled.sourceFileName,
    sourceTimezone: reconciled.timezone,
    rowCount:
      reconciled.resolvedRows.length + reconciled.parsed.rejectedRows.length,
    matchedRows: matched,
    unmatchedRows: unmatched,
    ambiguousRows: ambiguous,
    duplicateRows,
    invalidMetricFields,
    pageIdentityMismatch: reconciled.pageIdentityMismatch,
    rejectedRows: reconciled.parsed.rejectedRows,
    previewRows: reconciled.resolvedRows.slice(0, 100).map(resolved => ({
      rowNumber: resolved.row.rowNumber,
      duplicateOfRowNumber: resolved.row.duplicateOfRowNumber,
      status: resolved.status,
      providerPostId: resolved.candidate?.providerPostId ?? resolved.row.postId,
      candidates: resolved.candidates.slice(0, 5).map(candidate => ({
        providerPostId: candidate.providerPostId,
        publishedAt: candidate.publishedAt ?? null,
        identityOrigin: candidate.identityOrigin ?? "page_record",
      })),
      contentType: resolved.row.contentType,
      contentText: resolved.row.contentText,
      invalidFields: resolved.row.invalidFields,
      metrics: Object.entries(resolved.row.metrics)
        .slice(0, 20)
        .map(([key, metric]) => ({
          key,
          canonicalName: metric.canonicalName,
          rawHeader: metric.rawHeader,
          value: metric.value,
          rawValue: metric.rawValue.slice(0, 300),
          unit: metric.unit,
          period: metric.period,
          status: metric.status,
        })),
    })),
  };
}

export async function previewSocialAnalyticsCsv(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  csvText: string;
  originalTimezone?: string | null;
  sourceFileName?: string | null;
}) {
  return socialAnalyticsCsvPreview(
    await reconcileSocialAnalyticsCsvInput(input)
  );
}

export async function importSocialAnalyticsCsv(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  csvText: string;
  originalTimezone?: string | null;
  sourceFileName?: string | null;
}) {
  const reconciled = await reconcileSocialAnalyticsCsvInput(input);
  const importedAt = new Date();
  let insertedRows = 0;
  const matchedRows = reconciled.resolvedRows.filter(
    row =>
      row.status === "matched" &&
      row.candidate &&
      row.row.duplicateOfRowNumber === null
  );

  await reconciled.db.transaction(async tx => {
    for (const resolved of matchedRows) {
      const { row, candidate } = resolved;
      if (!candidate) continue;
      const metrics = Object.fromEntries(
        Object.entries(row.metrics).map(([key, metric]) => [
          key,
          {
            canonicalName: metric.canonicalName,
            rawHeader: metric.rawHeader,
            rawValue: metric.rawValue,
            value: metric.value,
            unit: metric.unit,
            period: metric.period,
            status: metric.status,
          },
        ])
      );
      const result = await tx
        .insert(socialPostMetricObservations)
        .values({
          tenantId: input.tenantId,
          pageId: input.pageId,
          providerPostId: candidate.providerPostId,
          providerVideoId: row.videoId ?? candidate.providerVideoIds[0] ?? null,
          sourceType: "meta_csv",
          captureKind: "import",
          postAgeSeconds:
            row.observedAt && row.publishedAt
              ? Math.floor(
                  (Date.parse(row.observedAt) - Date.parse(row.publishedAt)) /
                    1000
                )
              : null,
          capturedAt: row.observedAt ? new Date(row.observedAt) : null,
          importedAt,
          sourceTimezone: reconciled.timezone,
          sourceFileDigest: reconciled.parsed.fileDigest,
          sourceFileName: reconciled.sourceFileName,
          sourceRowNumber: row.rowNumber,
          sourceDefinition: {
            format: "meta_business_suite_csv",
            headers: reconciled.parsed.headers,
            fileDigest: reconciled.parsed.fileDigest,
            fileName: reconciled.sourceFileName,
            timezone: reconciled.timezone,
            csvPageId: row.pageId,
            selectedProviderPageId: reconciled.selectedProviderPageId,
            publishedAtRaw: row.publishedAtRaw,
            publishedAt: row.publishedAt,
            contentText: row.contentText,
            observedAtRaw: row.observedAtRaw,
            contentType: row.contentType,
            permalink: row.permalink,
            identityOrigin: candidate.identityOrigin ?? "page_record",
          },
          metrics,
          rawSourceValues: row.rawValues,
        })
        .onConflictDoNothing()
        .returning({ id: socialPostMetricObservations.id });
      insertedRows += result.length;
    }
  });

  return {
    ...socialAnalyticsCsvPreview(reconciled),
    importedRows: insertedRows,
    alreadyImportedRows: matchedRows.length - insertedRows,
    deduplicatedRows: reconciled.resolvedRows.filter(
      row => row.row.duplicateOfRowNumber !== null
    ).length,
  };
}

export async function syncSocialAnalyticsPage(input: {
  tenantId: string;
  userId?: number;
  pageId: number;
  dateFrom: string;
  dateTo: string;
  ageCheckpoint?: string;
  capturePosts?: SocialAnalyticsCapturePost[];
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
  if (
    input.ageCheckpoint &&
    !SOCIAL_ANALYTICS_AGE_CHECKPOINTS.some(
      checkpoint => checkpoint.label === input.ageCheckpoint
    )
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Unsupported social analytics age checkpoint",
    });
  }
  if (
    input.ageCheckpoint &&
    (!input.capturePosts ||
      input.capturePosts.length < 1 ||
      input.capturePosts.length > 100 ||
      input.capturePosts.some(
        post =>
          !/^[0-9_]{1,255}$/.test(post.postId) ||
          (post.videoId != null && !/^[0-9_]{1,255}$/.test(post.videoId))
      ))
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Age checkpoint requires between 1 and 100 valid post identities",
    });
  }
  await getOwnedPage(input.tenantId, input.pageId, input.userId);
  const payload = await requestMetaAnalytics({
    tenantId: input.tenantId,
    pageId: input.pageId,
    dateFrom,
    dateTo,
    capturePosts: input.capturePosts,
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
  const capturePostsById = new Map(
    (input.capturePosts ?? []).map(post => [post.postId, post])
  );
  const postMetrics = payload.posts
    .filter(
      post => !input.capturePosts || capturePostsById.has(post.providerPostId)
    )
    .map(post => {
      const source = capturePostsById.get(post.providerPostId);
      if (!source) return post;
      return {
        ...post,
        providerVideoId: post.providerVideoId ?? source.videoId,
        publishedAt: source.publishedAt ?? post.publishedAt,
        contentText: post.contentText || source.contentText || "",
        permalinkUrl: post.permalinkUrl ?? source.permalinkUrl,
        mediaType:
          post.mediaType && post.mediaType !== "unknown"
            ? post.mediaType
            : source.mediaType,
      };
    });
  const returnedPostIds = new Set(postMetrics.map(post => post.providerPostId));
  const missingAgeCheckpointPosts: MetaPostMetric[] = (
    input.ageCheckpoint
      ? (input.capturePosts ?? []).filter(
          post => !returnedPostIds.has(post.postId)
        )
      : []
  ).map(post => {
    const missingStatus = {
      status: "missing",
      endpoint: "Targeted post and video insights",
      lastAttemptedAt: capturedAt.toISOString(),
      errorCode: "targeted_post_not_returned",
    };
    return {
      providerPostId: post.postId,
      providerVideoId: post.videoId,
      publishedAt: post.publishedAt,
      contentText: post.contentText ?? "",
      permalinkUrl: post.permalinkUrl,
      mediaType: post.mediaType,
      views: null,
      likes: null,
      comments: null,
      shares: null,
      rawMetrics: {},
      metricStatuses: {
        post_media_view: missingStatus,
        post_reactions_like_total: missingStatus,
        comments_count: missingStatus,
        shares_count: missingStatus,
      },
    };
  });
  const observationPosts = [...postMetrics, ...missingAgeCheckpointPosts];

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

    for (const post of postMetrics) {
      if (!post.providerPostId || post.providerPostId.length > 255) continue;
      const publishedAt = post.publishedAt ? new Date(post.publishedAt) : null;
      const safePublishedAt =
        publishedAt && !Number.isNaN(publishedAt.getTime())
          ? publishedAt
          : null;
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
          publishedAt: safePublishedAt,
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
            publishedAt: safePublishedAt,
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

    for (const post of observationPosts) {
      if (!post.providerPostId || post.providerPostId.length > 255) continue;
      const publishedAt = post.publishedAt ? new Date(post.publishedAt) : null;
      const safePublishedAt =
        publishedAt && !Number.isNaN(publishedAt.getTime())
          ? publishedAt
          : null;
      const observationMetrics = observedPostMetricMap(
        post,
        payload.apiVersion
      );
      const baseSourceDefinition = {
        apiVersion: payload.apiVersion ?? null,
        dateFrom,
        dateTo,
        endpoint: input.capturePosts
          ? "Targeted post and video insights"
          : "Page feed plus post and video insights",
      };

      if (input.ageCheckpoint) {
        if (
          !isSocialAnalyticsAgeCheckpointWithinWindow({
            publishedAt: safePublishedAt,
            capturedAt,
            ageCheckpoint: input.ageCheckpoint,
          })
        ) {
          continue;
        }

        // Serialize retries for a single post/checkpoint, including the first
        // insert where SELECT ... FOR UPDATE has no row to lock yet.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${input.pageId}, hashtext(${`${post.providerPostId}:${input.ageCheckpoint}`}))`
        );
        const [previous] = await tx
          .select({
            capturedAt: socialPostMetricObservations.capturedAt,
            postAgeSeconds: socialPostMetricObservations.postAgeSeconds,
            sourceDefinition: socialPostMetricObservations.sourceDefinition,
            metrics: socialPostMetricObservations.metrics,
          })
          .from(socialPostMetricObservations)
          .where(
            and(
              eq(socialPostMetricObservations.tenantId, input.tenantId),
              eq(socialPostMetricObservations.pageId, input.pageId),
              eq(
                socialPostMetricObservations.providerPostId,
                post.providerPostId
              ),
              eq(socialPostMetricObservations.sourceType, "meta_api"),
              eq(socialPostMetricObservations.captureKind, "age_checkpoint"),
              eq(
                socialPostMetricObservations.ageCheckpoint,
                input.ageCheckpoint
              )
            )
          )
          .for("update")
          .limit(1);

        let attemptNumber = 1;
        let attemptHistory: Record<string, unknown>[] = [];
        if (previous) {
          if (
            !shouldRetrySocialAnalyticsAgeCheckpointObservation({
              capturedAt: previous.capturedAt,
              metrics: previous.metrics,
              sourceDefinition: previous.sourceDefinition,
              now: capturedAt,
            })
          ) {
            continue;
          }
          const previousSource = record(previous.sourceDefinition);
          const previousAttemptNumber = Number(previousSource.attemptNumber);
          attemptNumber =
            Number.isSafeInteger(previousAttemptNumber) &&
            previousAttemptNumber > 0
              ? previousAttemptNumber + 1
              : 2;
          attemptHistory = Array.isArray(previousSource.attemptHistory)
            ? previousSource.attemptHistory.map(record)
            : [];
          const previousAttemptMetrics = record(
            previousSource.latestAttemptMetrics
          );
          attemptHistory = [
            ...attemptHistory,
            {
              attemptNumber: attemptNumber - 1,
              attemptState: classifySocialAnalyticsAgeCheckpointAttempt(
                previous.metrics,
                attemptNumber - 1
              ),
              capturedAt: previous.capturedAt?.toISOString() ?? null,
              postAgeSeconds: previous.postAgeSeconds,
              metrics:
                Object.keys(previousAttemptMetrics).length > 0
                  ? previousAttemptMetrics
                  : previous.metrics,
            },
          ].slice(-(SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS - 1));
        }
        const checkpointMetrics = previous
          ? mergeSocialAnalyticsAgeCheckpointMetrics(
              previous.metrics,
              observationMetrics
            )
          : observationMetrics;
        const attemptState = classifySocialAnalyticsAgeCheckpointAttempt(
          checkpointMetrics,
          attemptNumber
        );
        const sourceDefinition = {
          ...(previous ? record(previous.sourceDefinition) : {}),
          ...baseSourceDefinition,
          attemptNumber,
          maxAttempts: SOCIAL_ANALYTICS_AGE_CHECKPOINT_MAX_ATTEMPTS,
          attemptState,
          attemptHistory,
          latestAttemptMetrics: observationMetrics,
        };
        await tx
          .insert(socialPostMetricObservations)
          .values({
            tenantId: input.tenantId,
            pageId: input.pageId,
            providerPostId: post.providerPostId,
            providerVideoId:
              typeof post.providerVideoId === "string" &&
              post.providerVideoId.length <= 255
                ? post.providerVideoId
                : null,
            sourceType: "meta_api",
            captureKind: "age_checkpoint",
            ageCheckpoint: input.ageCheckpoint,
            postAgeSeconds: Math.floor(
              (capturedAt.getTime() - (safePublishedAt as Date).getTime()) /
                1000
            ),
            capturedAt,
            importedAt: null,
            sourceTimezone: "UTC",
            sourceDefinition,
            metrics: checkpointMetrics,
            rawSourceValues: {},
          })
          .onConflictDoUpdate({
            target: [
              socialPostMetricObservations.tenantId,
              socialPostMetricObservations.pageId,
              socialPostMetricObservations.providerPostId,
              socialPostMetricObservations.ageCheckpoint,
            ],
            targetWhere: sql`"sourceType" = 'meta_api' AND "captureKind" = 'age_checkpoint' AND "ageCheckpoint" IS NOT NULL`,
            set: {
              providerVideoId:
                typeof post.providerVideoId === "string" &&
                post.providerVideoId.length <= 255
                  ? post.providerVideoId
                  : null,
              postAgeSeconds: Math.floor(
                (capturedAt.getTime() - (safePublishedAt as Date).getTime()) /
                  1000
              ),
              capturedAt,
              sourceTimezone: "UTC",
              sourceDefinition,
              metrics: checkpointMetrics,
              rawSourceValues: {},
            },
          });
      } else {
        await tx
          .insert(socialPostMetricObservations)
          .values({
            tenantId: input.tenantId,
            pageId: input.pageId,
            providerPostId: post.providerPostId,
            providerVideoId:
              typeof post.providerVideoId === "string" &&
              post.providerVideoId.length <= 255
                ? post.providerVideoId
                : null,
            sourceType: "meta_api",
            captureKind: "current_lifetime",
            ageCheckpoint: null,
            postAgeSeconds: safePublishedAt
              ? Math.floor(
                  (capturedAt.getTime() - safePublishedAt.getTime()) / 1000
                )
              : null,
            capturedAt,
            importedAt: null,
            sourceTimezone: "UTC",
            sourceDefinition: baseSourceDefinition,
            metrics: observationMetrics,
            rawSourceValues: {},
          })
          .onConflictDoNothing();
      }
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

/** CSV counts must describe the same observation and period; views are never a denominator. */
export function threeSecondRate(metricsValue: unknown): number | null {
  const metrics = Object.values(record(metricsValue)).map(record);
  const starts = metrics.filter(metric => metric.canonicalName === "eligible_starts" && metric.status === "available");
  const reached = metrics.filter(metric => metric.canonicalName === "starts_reached_3_seconds" && metric.status === "available");
  if (starts.length !== 1 || reached.length !== 1 || starts[0].period !== "lifetime" || starts[0].period !== reached[0].period) return null;
  const denominator = asNumber(starts[0].value as number | string | null);
  const numerator = asNumber(reached[0].value as number | string | null);
  if (denominator === null || numerator === null || !Number.isInteger(denominator) || !Number.isInteger(numerator) || denominator <= 0 || numerator < 0 || numerator > denominator) return null;
  return numerator / denominator * 100;
}

type HookObservation = {
  provider_post_id: string;
  metadata: unknown;
  metrics: unknown;
  raw_source_values: unknown;
  captured_at: string | Date;
  post_age_seconds: number;
};

/** Deduplicate each post/window before summing cumulative counts. */
export function aggregateHookObservations(observations: HookObservation[]) {
  const latest = new Map<string, HookObservation>();
  const metadataValue = (raw: unknown, name: string): string | null => {
    const matches = Object.entries(record(raw)).filter(([key]) => new RegExp(`^${name}_\\d+$`).test(key));
    return matches.length === 1 ? text(matches[0][1]) : null;
  };
  for (const observation of observations) {
    const traffic = metadataValue(observation.raw_source_values, "traffic_type");
    const window = metadataValue(observation.raw_source_values, "observation_window");
    const version = metadataValue(observation.raw_source_values, "metric_version");
    const expected = window === "24h" ? 86400 : window === "7d" ? 604800 : 0;
    const tolerance = window === "24h" ? 3600 : 43200;
    if ((traffic !== "paid" && traffic !== "organic") || version !== "1" || !expected ||
        !Number.isFinite(observation.post_age_seconds) || Math.abs(observation.post_age_seconds - expected) > tolerance ||
        threeSecondRate(observation.metrics) === null || !Number.isFinite(new Date(observation.captured_at).getTime())) continue;
    const key = `${observation.provider_post_id}\0${window}\0${traffic}`;
    const previous = latest.get(key);
    if (!previous || new Date(observation.captured_at).getTime() > new Date(previous.captured_at).getTime()) latest.set(key, observation);
  }
  const groups = new Map<string, { window: string; traffic: string; mechanism: string; intensity: string; format: string; category: string; durationBand: string; starts: number; reached: number; posts: number; rate: number }>();
  for (const observation of latest.values()) {
    const traffic = metadataValue(observation.raw_source_values, "traffic_type")!;
    const window = metadataValue(observation.raw_source_values, "observation_window")!;
    const attribution = record(record(observation.metadata).creativeAttribution);
    const mechanism = text(attribution.openingHookMechanism);
    const intensity = text(attribution.openingHookIntensity);
    const format = text(attribution.format) ?? text(record(observation.metadata).publicationFormat);
    const category = text(attribution.category) ?? metadataValue(observation.raw_source_values, "content_category");
    const duration = asNumber(attribution.durationSeconds as number | string | null);
    if (!mechanism || !intensity || !format || !category || category.length > 120 || duration === null || duration < 3) continue;
    const durationBand = duration < 15 ? "<15s" : duration < 30 ? "15–29s" : duration < 60 ? "30–59s" : "60s+";
    const metrics = Object.values(record(observation.metrics)).map(record);
    const starts = Number(metrics.find(metric => metric.canonicalName === "eligible_starts" && metric.status === "available")!.value);
    const reached = Number(metrics.find(metric => metric.canonicalName === "starts_reached_3_seconds" && metric.status === "available")!.value);
    const key = JSON.stringify([window, traffic, mechanism, intensity, format, category, durationBand]);
    const group = groups.get(key) ?? { window, traffic, mechanism, intensity, format, category, durationBand, starts: 0, reached: 0, posts: 0, rate: 0 };
    group.starts += starts; group.reached += reached; group.posts += 1;
    group.rate = group.reached / group.starts * 100;
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

type CreativeAttributionRow = {
  social_post_id: number;
  provider_post_id: string;
  metadata: unknown;
  run_metadata: unknown;
  observed_metrics: unknown;
  observed_at: string | null;
  post_age_seconds: number | null;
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
      o.metrics AS observed_metrics,
      o."capturedAt" AS observed_at,
      EXTRACT(EPOCH FROM (o."capturedAt" - p."publishedAt"))::integer AS post_age_seconds,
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
    LEFT JOIN LATERAL (
      SELECT obs.metrics, obs."capturedAt"
      FROM "social_post_metric_observations" obs
      WHERE obs."tenantId" = p."tenantId" AND obs."pageId" = p."pageId"
        AND obs."providerPostId" = p."providerPostId" AND obs."sourceType" = 'meta_csv'
        AND obs."capturedAt" IS NOT NULL AND obs."capturedAt" < (${dateTo}::date + 1)
      ORDER BY obs."capturedAt" DESC, obs.id DESC LIMIT 1
    ) o ON true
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
  const attribution = rows.flatMap(row => {
    const receipt = buildSocialCreativeAttribution({
      socialPostId: row.social_post_id,
      providerPostId: row.provider_post_id,
      metadata: row.metadata,
      metrics: row,
    });
    if (!receipt) return [];
    const eligible = receipt.durationSeconds != null && receipt.durationSeconds >= 3 &&
      row.post_age_seconds !== null && row.post_age_seconds >= 0;
    return [{
      ...receipt,
      threeSecondRate: eligible ? threeSecondRate(row.observed_metrics) : null,
      observationTime: row.observed_at,
      postAgeSeconds: row.post_age_seconds,
    }];
  });

  const observations = await db.execute(sql<HookObservation[]>`
    SELECT p."providerPostId" AS provider_post_id, p.metadata, o.metrics,
      o."rawSourceValues" AS raw_source_values, o."capturedAt" AS captured_at,
      EXTRACT(EPOCH FROM (o."capturedAt" - p."publishedAt"))::integer AS post_age_seconds
    FROM "social_posts" p
    JOIN "social_post_metric_observations" o ON o."tenantId" = p."tenantId"
      AND o."pageId" = p."pageId" AND o."providerPostId" = p."providerPostId"
      AND o."sourceType" = 'meta_csv' AND o."capturedAt" IS NOT NULL
      AND o."capturedAt" < (${dateTo}::date + 1)
    WHERE p."tenantId" = ${input.tenantId} AND p."pageId" = ${input.pageId}
      AND p."createdByUserId" = ${input.userId} AND p.status = 'published'
      AND p."providerPostId" IS NOT NULL AND p."publishedAt" >= ${dateFrom}::date
      AND p."publishedAt" < (${dateTo}::date + 1)
      AND p.metadata->>'source' = 'marketplace_auto_review_reels'
    ORDER BY o."capturedAt" DESC, o.id DESC
  `);
  return {
    pageId: input.pageId,
    dateFrom,
    dateTo,
    attribution,
    hookPerformance: aggregateHookObservations(observations),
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
