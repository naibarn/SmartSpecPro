import { createControlPlaneJob } from "../services/jobControlPlaneGateway";
import {
  listSocialAnalyticsAgeCheckpointCandidates,
  listPagesForDailyAnalyticsSweep,
  SOCIAL_ANALYTICS_AGE_SWEEP_JOB_TYPE,
  SOCIAL_ANALYTICS_AGE_SYNC_JOB_TYPE,
  SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE,
  SOCIAL_ANALYTICS_REQUIRED_SCOPES,
  SOCIAL_ANALYTICS_SYNC_JOB_TYPE,
} from "../services/socialAnalyticsService";
import { getTenantFeatureFlag } from "../services/featureFlags";
import {
  startFeature186SystemSchedule,
  stopFeature186SystemSchedule,
  utcMinuteOccurrence,
  utcDailyDue,
} from "./feature186SystemScheduler";

export const SOCIAL_ANALYTICS_DAILY_SWEEP_ID = "social-analytics-daily-sweep";
export const SOCIAL_ANALYTICS_AGE_SWEEP_ID =
  "social-analytics-age-checkpoint-sweep";

function pageCanAnalyze(scopesValue: unknown, metadataValue: unknown): boolean {
  const scopes = Array.isArray(scopesValue) ? scopesValue : [];
  if (!SOCIAL_ANALYTICS_REQUIRED_SCOPES.every(scope => scopes.includes(scope)))
    return false;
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
  return (
    Array.isArray(providerPage.tasks) && providerPage.tasks.includes("ANALYZE")
  );
}

function dateRange(now = new Date()) {
  const dateTo = now.toISOString().slice(0, 10);
  const dateFromDate = new Date(`${dateTo}T00:00:00.000Z`);
  dateFromDate.setUTCDate(dateFromDate.getUTCDate() - 89);
  return { dateFrom: dateFromDate.toISOString().slice(0, 10), dateTo };
}

export async function enqueueDailySocialAnalyticsSyncs(input: {
  systemTenantId: string;
  requestedByUserId?: number | null;
  now?: Date;
}) {
  const configuredSystemTenant = String(
    process.env.FEATURE_186_SYSTEM_TENANT_ID ?? ""
  ).trim();
  if (
    !configuredSystemTenant ||
    input.systemTenantId !== configuredSystemTenant ||
    input.requestedByUserId != null
  ) {
    throw Object.assign(
      new Error("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID"),
      { class: "permanent" as const }
    );
  }

  const pages = await listPagesForDailyAnalyticsSweep();
  const { dateFrom, dateTo } = dateRange(input.now);
  const occurrence = dateTo;
  let enqueued = 0;
  let skipped = 0;
  const tenantEnabled = new Map<string, boolean>();
  for (const page of pages) {
    let enabled = tenantEnabled.get(page.tenantId);
    if (enabled === undefined) {
      enabled = await getTenantFeatureFlag(
        "META_CHANNELS_ENABLED",
        page.tenantId
      );
      tenantEnabled.set(page.tenantId, enabled);
    }
    if (!enabled || !pageCanAnalyze(page.grantedScopes, page.metadata)) {
      skipped += 1;
      continue;
    }
    await createControlPlaneJob({
      context: {
        tenantId: page.tenantId,
        actorType: "system",
        authorizationScope: "system:schedule:social-analytics-daily-sync",
        correlationId: `social-analytics:${page.pageId}:${occurrence}`,
        idempotencyKey: `social-analytics-daily:${page.pageId}:${occurrence}`,
      },
      definition: {
        contractVersion: "feature-186-v1",
        jobType: SOCIAL_ANALYTICS_SYNC_JOB_TYPE,
        executionClass: "long",
        priority: 30,
        activeDedupeKey: `social-analytics:${page.pageId}:system`,
        input: {
          tenantId: page.tenantId,
          pageId: page.pageId,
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
    enqueued += 1;
  }
  return { scanned: pages.length, enqueued, skipped, dateFrom, dateTo };
}

export async function enqueueSocialAnalyticsAgeCheckpointSyncs(input: {
  systemTenantId: string;
  requestedByUserId?: number | null;
  now?: Date;
}) {
  const configuredSystemTenant = String(
    process.env.FEATURE_186_SYSTEM_TENANT_ID ?? ""
  ).trim();
  if (
    !configuredSystemTenant ||
    input.systemTenantId !== configuredSystemTenant ||
    input.requestedByUserId != null
  ) {
    throw Object.assign(
      new Error("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID"),
      { class: "permanent" as const }
    );
  }

  const pages = await listPagesForDailyAnalyticsSweep();
  const now = input.now ?? new Date();
  const occurrence = utcMinuteOccurrence(now, 15);
  const day = now.toISOString().slice(0, 10);
  let candidatesCount = 0;
  let enqueued = 0;
  let skipped = 0;
  const tenantEnabled = new Map<string, boolean>();
  for (const page of pages) {
    let enabled = tenantEnabled.get(page.tenantId);
    if (enabled === undefined) {
      enabled = await getTenantFeatureFlag(
        "META_CHANNELS_ENABLED",
        page.tenantId
      );
      tenantEnabled.set(page.tenantId, enabled);
    }
    if (!enabled || !pageCanAnalyze(page.grantedScopes, page.metadata)) {
      skipped += 1;
      continue;
    }

    const candidates = await listSocialAnalyticsAgeCheckpointCandidates(
      page.tenantId,
      page.pageId,
      now
    );
    for (const [checkpoint, posts] of Object.entries(candidates)) {
      candidatesCount += posts.length;
      for (let offset = 0; offset < posts.length; offset += 100) {
        const chunk = posts.slice(offset, offset + 100);
        const chunkNumber = Math.floor(offset / 100);
        await createControlPlaneJob({
          context: {
            tenantId: page.tenantId,
            actorType: "system",
            authorizationScope:
              "system:schedule:social-analytics-age-checkpoint-sync",
            correlationId: `social-analytics-age:${page.pageId}:${checkpoint}:${occurrence}:${chunkNumber}`,
            idempotencyKey: `social-analytics-age:${page.pageId}:${checkpoint}:${occurrence}:${chunkNumber}`,
          },
          definition: {
            contractVersion: "feature-186-v1",
            jobType: SOCIAL_ANALYTICS_AGE_SYNC_JOB_TYPE,
            executionClass: "long",
            priority: 35,
            activeDedupeKey: `social-analytics-age:${page.pageId}:${checkpoint}:${chunkNumber}`,
            input: {
              tenantId: page.tenantId,
              pageId: page.pageId,
              dateFrom: day,
              dateTo: day,
              ageCheckpoint: checkpoint,
              capturePosts: chunk,
            },
            retryPolicy: {
              maxAttempts: 3,
              baseDelayMs: 5_000,
              maxDelayMs: 15 * 60_000,
              jitter: "bounded",
              deadlineMs: 3 * 60 * 60 * 1000,
              allowedErrorClasses: ["retryable", "timeout", "unavailable"],
            },
            timeoutPolicy: {
              softTimeoutMs: 10 * 60_000,
              hardTimeoutMs: 30 * 60_000,
            },
          },
          createOptions: { admissionMode: "durable_queue" },
        });
        enqueued += 1;
      }
    }
  }
  return {
    scanned: pages.length,
    candidates: candidatesCount,
    enqueued,
    skipped,
  };
}

export function initializeSocialAnalyticsDailySweep(): void {
  startFeature186SystemSchedule({
    scheduleId: SOCIAL_ANALYTICS_DAILY_SWEEP_ID,
    jobType: SOCIAL_ANALYTICS_DAILY_SWEEP_JOB_TYPE,
    executionClass: "short",
    priority: 30,
    scheduleVersion: "1",
    timezone: "UTC",
    missedOccurrencePolicy: "coalesce",
    isDue: utcDailyDue(2, 0),
    occurrenceKey: now => now.toISOString().slice(0, 10),
    intervalMs: 60_000,
  });
}

export function shutdownSocialAnalyticsDailySweep(): void {
  stopFeature186SystemSchedule(SOCIAL_ANALYTICS_DAILY_SWEEP_ID);
  stopFeature186SystemSchedule(SOCIAL_ANALYTICS_AGE_SWEEP_ID);
}

export function initializeSocialAnalyticsAgeCheckpointSweep(): void {
  startFeature186SystemSchedule({
    scheduleId: SOCIAL_ANALYTICS_AGE_SWEEP_ID,
    jobType: SOCIAL_ANALYTICS_AGE_SWEEP_JOB_TYPE,
    executionClass: "short",
    priority: 35,
    scheduleVersion: "1",
    timezone: "UTC",
    missedOccurrencePolicy: "coalesce",
    isDue: () => true,
    occurrenceKey: now => utcMinuteOccurrence(now, 15),
    intervalMs: 60_000,
  });
}
