import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, sql } from "drizzle-orm";

import {
  apiAuditEvents,
  marketplaceAutoReviewRuns,
  marketplaceAutoReviewStages,
  socialGrowthAutomationSettings,
  socialGrowthDailyActionEvents,
  socialGrowthDailyActions,
  socialGrowthDailyPlans,
  workerJobs,
} from "../../../drizzle/schema";
import type { SocialGrowthAutomationSettings } from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { getTenantFeatureFlag } from "../featureFlags";
import { getHyperframesAutoStoryboardReviewPlan } from "../hyperframesAutoPlanService";
import { startAutoStoryboardReviewForApi } from "../hyperframesRuntimeApiService";
import { getSocialGrowthPage, refreshSocialPageDna } from "../socialGrowthService";
import { isVideoReadyStage } from "../socialGrowthService";
import { listSocialGrowthProductOpportunities } from "./productIntelligence";
import { resolveSocialGrowthAutoReviewContext } from "./autoReviewContext";
import {
  socialGrowthAutomationBlockReason,
  socialGrowthAutomationRunOutcome,
} from "./automationPolicy";
import {
  generateSocialGrowthDailyPlan,
  linkSocialGrowthPreparedAutoReviewRun,
} from "./dailyPlanning";
import { formatSocialGrowthAutoReviewGuidance } from "../../../shared/socialGrowth";

const SYSTEM_TENANT_ENV = "FEATURE_186_SYSTEM_TENANT_ID";
const SOCIAL_GROWTH_AUTOMATION_SWEEP_SCOPE =
  "system:schedule:social-growth-daily-automation";

type Db = NonNullable<ReturnType<typeof getDb>>;
type SettingRow = typeof socialGrowthAutomationSettings.$inferSelect;

function requireDb(): Db {
  const db = getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Social Growth automation storage is unavailable",
    });
  }
  return db;
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function deterministicUuid(value: string): string {
  const hex = createHash("sha256").update(value).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function socialGrowthLocalDate(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function settingView(row: SettingRow | null, pageId: number): SocialGrowthAutomationSettings & {
  configured: boolean;
  lastOutcome: "idle" | "queued" | "prepared" | "skipped" | "attention";
  lastOutcomeCode: string | null;
  lastOutcomeAt: string | null;
  lastAutoReviewRunId: string | null;
} {
  return {
    pageId,
    configured: row !== null,
    enabled: row?.enabled ?? false,
    prepareContent: row?.prepareContent ?? false,
    maxPreparationsPerDay: row?.maxPreparationsPerDay ?? 0,
    maxEstimatedCreditsPerDay: row?.maxEstimatedCreditsPerDay ?? 0,
    lastOutcome: (row?.lastOutcome ?? "idle") as "idle" | "queued" | "prepared" | "skipped" | "attention",
    lastOutcomeCode: row?.lastOutcomeCode ?? null,
    lastOutcomeAt: row?.lastOutcomeAt?.toISOString() ?? null,
    lastAutoReviewRunId: null,
  };
}

export async function getSocialGrowthAutomationSettings(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  await getSocialGrowthPage(input);
  const [row] = await requireDb()
    .select()
    .from(socialGrowthAutomationSettings)
    .where(
      and(
        eq(socialGrowthAutomationSettings.tenantId, input.tenantId),
        eq(socialGrowthAutomationSettings.pageId, input.pageId),
      ),
    )
    .limit(1);
  if (row) {
    const reconciled = await reconcileAutomationOutcome(row);
    if (reconciled) {
      return {
        ...settingView(row, input.pageId),
        lastOutcome: reconciled.outcome,
        lastOutcomeCode: reconciled.code,
        lastOutcomeAt: reconciled.at,
        lastAutoReviewRunId: reconciled.runId,
      };
    }
  }
  return settingView(row ?? null, input.pageId);
}

export async function saveSocialGrowthAutomationSettings(
  input: SocialGrowthAutomationSettings & { tenantId: string; userId: number },
) {
  const page = await getSocialGrowthPage({
    tenantId: input.tenantId,
    userId: input.userId,
    pageId: input.pageId,
  });
  const db = requireDb();
  const timezone = page.page.timezone || "Asia/Bangkok";
  const [row] = await db
    .insert(socialGrowthAutomationSettings)
    .values({
      tenantId: input.tenantId,
      pageId: input.pageId,
      configuredByUserId: input.userId,
      enabled: input.enabled,
      prepareContent: input.prepareContent,
      maxPreparationsPerDay: input.maxPreparationsPerDay,
      maxEstimatedCreditsPerDay: input.maxEstimatedCreditsPerDay,
      timezone,
      lastOutcome: "idle",
      lastOutcomeCode: null,
      lastOutcomeAt: null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [socialGrowthAutomationSettings.tenantId, socialGrowthAutomationSettings.pageId],
      set: {
        configuredByUserId: input.userId,
        enabled: input.enabled,
        prepareContent: input.prepareContent,
        maxPreparationsPerDay: input.maxPreparationsPerDay,
        maxEstimatedCreditsPerDay: input.maxEstimatedCreditsPerDay,
        timezone,
        ...(input.enabled ? {
          lastOutcome: "queued",
          lastOutcomeCode: "awaiting_next_schedule",
          lastOutcomeAt: new Date(),
        } : {}),
        updatedAt: new Date(),
      },
    })
    .returning();
  await db.insert(apiAuditEvents).values({
    traceId: digest([input.tenantId, input.userId, input.pageId, input.enabled, Date.now()]).slice(0, 32),
    eventType: "social_growth_automation_settings_updated",
    userId: input.userId,
    endpoint: "/api/trpc/socialGrowth.saveAutomationSettings",
    statusCode: 200,
    metadata: {
      tenantId: input.tenantId,
      pageId: input.pageId,
      enabled: input.enabled,
      prepareContent: input.prepareContent,
      maxPreparationsPerDay: input.maxPreparationsPerDay,
      maxEstimatedCreditsPerDay: input.maxEstimatedCreditsPerDay,
      timezone,
    },
  }).onConflictDoNothing();
  return settingView(row ?? null, input.pageId);
}

export async function enqueueSocialGrowthAutomationPages(input: {
  systemTenantId: string;
  requestedByUserId?: number | null;
  now?: Date;
}) {
  const systemTenantId = String(process.env[SYSTEM_TENANT_ENV] ?? "").trim();
  if (!systemTenantId || systemTenantId !== input.systemTenantId || input.requestedByUserId != null) {
    throw Object.assign(new Error("SOCIAL_GROWTH_AUTOMATION_SYSTEM_CONTEXT_INVALID"), { class: "permanent" as const });
  }

  const db = requireDb();
  const rows = await db
    .select()
    .from(socialGrowthAutomationSettings)
    .where(eq(socialGrowthAutomationSettings.enabled, true))
    .orderBy(socialGrowthAutomationSettings.updatedAt)
    .limit(2_000);
  const { createControlPlaneJob } = await import("../jobControlPlaneGateway");
  const now = input.now ?? new Date();
  let enqueued = 0;
  let skipped = 0;
  for (const row of rows) {
    if (!row.prepareContent) {
      skipped += 1;
      continue;
    }
    let enabled = false;
    try {
      enabled = await getTenantFeatureFlag("META_CHANNELS_ENABLED", row.tenantId);
    } catch {
      enabled = false;
    }
    if (!enabled) {
      skipped += 1;
      continue;
    }
    let localDate: string;
    try {
      localDate = socialGrowthLocalDate(now, row.timezone);
    } catch {
      await setAutomationOutcome(row.tenantId, row.id, "attention", "invalid_timezone");
      skipped += 1;
      continue;
    }
    const key = `social-growth-automation:${row.id}:${localDate}`;
    try {
      await createControlPlaneJob({
        context: {
          tenantId: row.tenantId,
          actorType: "system",
          authorizationScope: SOCIAL_GROWTH_AUTOMATION_SWEEP_SCOPE,
          correlationId: key,
          idempotencyKey: key,
        },
        definition: {
          contractVersion: "feature-186-v1",
          jobType: "social.growth.page_automation",
          executionClass: "long",
          priority: 45,
          activeDedupeKey: `social-growth-page:${row.pageId}:${localDate}`,
          input: { automationSettingId: row.id, pageId: row.pageId, localDate },
          retryPolicy: {
            maxAttempts: 3,
            baseDelayMs: 10_000,
            maxDelayMs: 15 * 60_000,
            jitter: "bounded",
            deadlineMs: 6 * 60 * 60 * 1000,
            allowedErrorClasses: ["retryable", "timeout", "unavailable"],
          },
          timeoutPolicy: { softTimeoutMs: 10 * 60_000, hardTimeoutMs: 30 * 60_000 },
        },
        createOptions: { admissionMode: "durable_queue" },
      });
      await setAutomationOutcome(row.tenantId, row.id, "queued", "awaiting_worker");
      enqueued += 1;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (code === "IDEMPOTENCY_CONFLICT") {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }
  return { scanned: rows.length, enqueued, skipped };
}

async function setAutomationOutcome(
  tenantId: string,
  id: string,
  outcome: "idle" | "queued" | "prepared" | "skipped" | "attention",
  code: string | null,
) {
  await requireDb()
    .update(socialGrowthAutomationSettings)
    .set({ lastOutcome: outcome, lastOutcomeCode: code, lastOutcomeAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(socialGrowthAutomationSettings.id, id),
      eq(socialGrowthAutomationSettings.tenantId, tenantId),
    ));
}

async function getAutoReviewRunOutcome(input: {
  tenantId: string;
  runId: string;
  runStatus: string;
}) {
  const db = requireDb();
  const [stages, workers] = await Promise.all([
    db
      .select({
        stageKey: marketplaceAutoReviewStages.stageKey,
        status: marketplaceAutoReviewStages.status,
        outputJson: marketplaceAutoReviewStages.outputJson,
      })
      .from(marketplaceAutoReviewStages)
      .where(eq(marketplaceAutoReviewStages.runId, input.runId)),
    db
      .select({ status: workerJobs.status })
      .from(workerJobs)
      .where(and(
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.jobType, "marketplace.auto_review.execute"),
        eq(sql<string>`${workerJobs.inputJson}->>'runId'`, input.runId),
      ))
      .orderBy(desc(workerJobs.createdAt))
      .limit(1),
  ]);
  const renderStage = stages.find(stage => stage.stageKey === "render");
  return socialGrowthAutomationRunOutcome({
    runStatus: input.runStatus,
    stageStatuses: stages.map(stage => stage.status),
    workerStatus: workers[0]?.status ?? null,
    videoReadyForUser: renderStage ? isVideoReadyStage(renderStage) : false,
  });
}

async function reconcileAutomationOutcome(setting: SettingRow) {
  const db = requireDb();
  const [latest] = await db
    .select({
      actionId: socialGrowthDailyActions.id,
      sourceRefs: socialGrowthDailyActions.sourceRefsJson,
      createdAt: socialGrowthDailyActionEvents.createdAt,
    })
    .from(socialGrowthDailyActionEvents)
    .innerJoin(socialGrowthDailyActions, eq(socialGrowthDailyActionEvents.actionId, socialGrowthDailyActions.id))
    .where(and(
      eq(socialGrowthDailyActionEvents.tenantId, setting.tenantId),
      eq(socialGrowthDailyActionEvents.actorType, "automation"),
      eq(socialGrowthDailyActions.pageId, setting.pageId),
      eq(socialGrowthDailyActionEvents.eventType, "auto_review_linked"),
    ))
    .orderBy(desc(socialGrowthDailyActionEvents.createdAt))
    .limit(1);
  if (!latest) return null;
  const refs = Array.isArray(latest.sourceRefs) ? latest.sourceRefs : [];
  const runId = refs
    .map(ref => ref && typeof ref === "object" ? ref as Record<string, unknown> : {})
    .find(ref => ref.sourceType === "auto_review_run")?.sourceId;
  if (typeof runId !== "string") return null;
  const [run] = await db
    .select({ id: marketplaceAutoReviewRuns.id, status: marketplaceAutoReviewRuns.status })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.id, runId),
      eq(marketplaceAutoReviewRuns.tenantId, setting.tenantId),
      eq(marketplaceAutoReviewRuns.userId, setting.configuredByUserId),
    ))
    .limit(1);
  if (!run) return null;
  const { outcome, code } = await getAutoReviewRunOutcome({
    tenantId: setting.tenantId,
    runId: run.id,
    runStatus: run.status,
  });
  const changed = setting.lastOutcome !== outcome || setting.lastOutcomeCode !== code;
  if (changed) {
    await setAutomationOutcome(setting.tenantId, setting.id, outcome, code);
  }
  return {
    outcome,
    code,
    runId: run.id,
    at: changed
      ? new Date().toISOString()
      : (setting.lastOutcomeAt ?? latest.createdAt).toISOString(),
  };
}

function socialGrowthActionMetadata(run: unknown): string | null {
  const record = run && typeof run === "object" && !Array.isArray(run) ? run as Record<string, unknown> : {};
  const anchors = record.referenceAnchors && typeof record.referenceAnchors === "object" ? record.referenceAnchors as Record<string, unknown> : {};
  const source = anchors.sourceMetadata && typeof anchors.sourceMetadata === "object" ? anchors.sourceMetadata as Record<string, unknown> : {};
  const audit = source.auditMetadata && typeof source.auditMetadata === "object" ? source.auditMetadata as Record<string, unknown> : {};
  const growth = audit.socialGrowth && typeof audit.socialGrowth === "object" ? audit.socialGrowth as Record<string, unknown> : {};
  return typeof growth.dailyActionId === "string" ? growth.dailyActionId : null;
}

async function findRunForAction(input: {
  tenantId: string;
  userId: number;
  productId: string;
  dailyActionId: string;
}) {
  const rows = await requireDb()
    .select({ id: marketplaceAutoReviewRuns.id, status: marketplaceAutoReviewRuns.status, metadataJson: marketplaceAutoReviewRuns.metadataJson })
    .from(marketplaceAutoReviewRuns)
    .where(and(
      eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
      eq(marketplaceAutoReviewRuns.userId, input.userId),
      eq(marketplaceAutoReviewRuns.productId, input.productId),
    ))
    .orderBy(desc(marketplaceAutoReviewRuns.createdAt))
    .limit(100);
  return rows.find(row => socialGrowthActionMetadata(row.metadataJson) === input.dailyActionId) ?? null;
}

async function reserveBudgetAndAcceptAction(input: {
  setting: SettingRow;
  actionId: string;
  localDate: string;
  estimatedCredits: number;
  requireAutomationEnabled?: boolean;
  actorType?: "automation" | "user";
  actorUserId?: number;
}) {
  const db = requireDb();
  const reservationKey = `auto-prepare:${input.setting.id}:${input.localDate}:${input.actionId}`;
  return db.transaction(async tx => {
    const settingConditions = [
      eq(socialGrowthAutomationSettings.id, input.setting.id),
      eq(socialGrowthAutomationSettings.tenantId, input.setting.tenantId),
    ];
    if (input.requireAutomationEnabled !== false) {
      settingConditions.push(eq(socialGrowthAutomationSettings.enabled, true));
    }
    const [setting] = await tx
      .select()
      .from(socialGrowthAutomationSettings)
      .where(and(...settingConditions))
      .for("update")
      .limit(1);
    if (!setting || (input.requireAutomationEnabled !== false && !setting.prepareContent)) return { allowed: false, reason: "disabled" as const };
    const [action] = await tx
      .select()
      .from(socialGrowthDailyActions)
      .where(and(
        eq(socialGrowthDailyActions.id, input.actionId),
        eq(socialGrowthDailyActions.tenantId, setting.tenantId),
        eq(socialGrowthDailyActions.pageId, setting.pageId),
      ))
      .for("update")
      .limit(1);
    if (!action) return { allowed: false, reason: "action_not_open" as const };
    const [priorReservation] = await tx
      .select({ id: socialGrowthDailyActionEvents.id })
      .from(socialGrowthDailyActionEvents)
      .where(and(
        eq(socialGrowthDailyActionEvents.tenantId, setting.tenantId),
        eq(socialGrowthDailyActionEvents.actionId, action.id),
        eq(socialGrowthDailyActionEvents.idempotencyKey, reservationKey),
      ))
      .limit(1);
    if (priorReservation) return { allowed: true, alreadyReserved: true };
    if (!["recommended", "accepted", "overridden"].includes(action.state)) {
      return { allowed: false, reason: "action_not_open" as const };
    }

    const budgetDate = setting.dailyBudgetLocalDate === input.localDate;
    const dailyPreparations = budgetDate ? setting.dailyPreparationCount : 0;
    const dailyCredits = budgetDate ? setting.dailyEstimatedCreditsUsed : 0;
    if (dailyPreparations >= setting.maxPreparationsPerDay) return { allowed: false, reason: "daily_limit_reached" as const };
    if (dailyCredits + input.estimatedCredits > setting.maxEstimatedCreditsPerDay) return { allowed: false, reason: "daily_budget_exceeded" as const };

    const now = new Date();
    await tx.update(socialGrowthAutomationSettings)
      .set({
        dailyBudgetLocalDate: input.localDate,
        dailyPreparationCount: dailyPreparations + 1,
        dailyEstimatedCreditsUsed: dailyCredits + input.estimatedCredits,
        lastOutcome: "queued",
        lastOutcomeCode: "preparation_submitted",
        lastOutcomeAt: now,
        updatedAt: now,
      })
      .where(eq(socialGrowthAutomationSettings.id, setting.id));
    if (action.state === "recommended") {
      await tx.update(socialGrowthDailyActions)
        .set({ state: "accepted", acceptedAt: now, updatedAt: new Date(Math.max(now.getTime(), action.updatedAt.getTime() + 1)) })
        .where(and(eq(socialGrowthDailyActions.id, action.id), eq(socialGrowthDailyActions.tenantId, setting.tenantId)));
    }
    await tx.insert(socialGrowthDailyActionEvents).values({
      tenantId: setting.tenantId,
      actionId: action.id,
      actorUserId: input.actorUserId ?? setting.configuredByUserId,
      actorType: input.actorType ?? "automation",
      eventType: input.actorType === "user" ? "day_approval_preparation_reserved" : "auto_prepare_queued",
      fromState: action.state,
      toState: action.state === "recommended" ? "accepted" : action.state,
      reason: input.actorType === "user"
        ? "The user approved this day's Social Growth plan within its daily preparation and credit budget."
        : "Explicitly enabled Page automation prepared this recommendation within its daily limit and credit budget.",
      idempotencyKey: reservationKey,
      payloadJson: { estimatedCredits: input.estimatedCredits, localDate: input.localDate, automationSettingId: setting.id },
    }).onConflictDoNothing();
    await tx.insert(apiAuditEvents).values({
      traceId: digest([setting.tenantId, setting.id, action.id, reservationKey]).slice(0, 32),
      eventType: "social_growth_automation_preparation_reserved",
      userId: input.actorUserId ?? setting.configuredByUserId,
      endpoint: input.actorType === "user"
        ? "/api/trpc/socialGrowth.approveDailyPlanDay"
        : "worker:social.growth.page_automation",
      statusCode: 202,
      metadata: { tenantId: setting.tenantId, pageId: setting.pageId, actionId: action.id, estimatedCredits: input.estimatedCredits, localDate: input.localDate },
    }).onConflictDoNothing();
    return { allowed: true, alreadyReserved: false };
  });
}

export async function approveSocialGrowthDailyPlanDay(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  planId: string;
  localDate: string;
  actionIds?: string[];
  requestId: string;
}) {
  const db = requireDb();
  await getSocialGrowthPage({ tenantId: input.tenantId, userId: input.userId, pageId: input.pageId });
  const [plan] = await db.select().from(socialGrowthDailyPlans).where(and(
    eq(socialGrowthDailyPlans.id, input.planId),
    eq(socialGrowthDailyPlans.tenantId, input.tenantId),
    eq(socialGrowthDailyPlans.pageId, input.pageId),
  )).limit(1);
  if (!plan || input.localDate < plan.startDate || input.localDate > addLocalDays(plan.startDate, plan.horizonDays)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "The selected Social Growth plan day was not found." });
  }
  const actions = await db.select().from(socialGrowthDailyActions).where(and(
    eq(socialGrowthDailyActions.tenantId, input.tenantId),
    eq(socialGrowthDailyActions.pageId, input.pageId),
    eq(socialGrowthDailyActions.planId, input.planId),
    eq(socialGrowthDailyActions.localDate, input.localDate),
    eq(socialGrowthDailyActions.actionType, "create_content"),
  )).orderBy(socialGrowthDailyActions.createdAt);
  const requestedActionIds = input.actionIds
    ? [...new Set(input.actionIds)]
    : null;
  if (requestedActionIds && requestedActionIds.length !== input.actionIds?.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selected plan actions must be unique." });
  }
  const selectedActions = requestedActionIds
    ? actions.filter(action => requestedActionIds.includes(action.id))
    : actions;
  if (requestedActionIds && selectedActions.length !== requestedActionIds.length) {
    throw new TRPCError({ code: "NOT_FOUND", message: "One or more selected actions do not belong to this Page plan day." });
  }
  const opportunities = await listSocialGrowthProductOpportunities({ tenantId: input.tenantId, userId: input.userId, pageId: input.pageId });
  let prepared = 0;
  const drafts: Array<{
    actionId: string;
    productId: string;
    productName: string | null;
    setupUrl: string;
    setupStatus: "waiting_for_ideas";
  }> = [];
  const blocked: Array<{ productName: string | null; reason: string }> = [];

  for (const action of selectedActions) {
    const content = action.recommendedContentJson && typeof action.recommendedContentJson === "object"
      ? action.recommendedContentJson as Record<string, unknown>
      : {};
    const productName = typeof content.productName === "string" ? content.productName : null;
    if (!action.productId || content.contentObjective === "coverage_gap") {
      blocked.push({
        productName,
        reason: content.contentObjective === "product_free_growth_content"
          ? "manual_workflow_required"
          : "matching_product_needed",
      });
      continue;
    }
    if (!["recommended", "accepted", "overridden"].includes(action.state)) {
      blocked.push({ productName, reason: "action_not_approvable" });
      continue;
    }
    const product = opportunities.find(item => item.productId === action.productId);
    if (!product || product.suitability !== "strong_match" || !product.matchingPageTerms?.length) {
      blocked.push({ productName, reason: "product_does_not_match_page_keywords" });
      continue;
    }
    if (product.control.state !== "active" || !["try_new_product", "rotate_content_angle"].includes(product.recommendation) || ["active_production", "video_ready", "ready_to_publish"].includes(product.pageState)) {
      blocked.push({ productName, reason: "product_has_existing_work_or_is_paused" });
      continue;
    }

    await db.insert(socialGrowthDailyActionEvents).values({
      tenantId: input.tenantId,
      actionId: action.id,
      actorUserId: input.userId,
      actorType: "user",
      eventType: "auto_review_setup_prepared",
      fromState: action.state,
      toState: action.state,
      reason: "Editable Auto Review setup prepared; idea generation waits for user confirmation.",
      idempotencyKey: `auto-review-setup:${action.id}:${action.productId}`,
      payloadJson: { productId: action.productId },
    }).onConflictDoNothing();
    const setupUrl = `/marketplace/auto-review/new/${encodeURIComponent(action.productId)}?socialGrowthActionId=${encodeURIComponent(action.id)}`;
    drafts.push({
      actionId: action.id,
      productId: action.productId,
      productName,
      setupUrl,
      setupStatus: "waiting_for_ideas",
    });
    prepared += 1;
  }

  return { localDate: input.localDate, prepared, drafts, blocked };
}

export async function startSocialGrowthDailyPlanAutoReviews(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  planId: string;
  actionIds: string[];
}) {
  const db = requireDb();
  await getSocialGrowthPage({
    tenantId: input.tenantId,
    userId: input.userId,
    pageId: input.pageId,
  });
  const actions = await db
    .select()
    .from(socialGrowthDailyActions)
    .where(and(
      eq(socialGrowthDailyActions.tenantId, input.tenantId),
      eq(socialGrowthDailyActions.pageId, input.pageId),
      eq(socialGrowthDailyActions.planId, input.planId),
    ));
  const selected = input.actionIds.map(actionId => {
    const action = actions.find(item => item.id === actionId);
    if (!action) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "One or more selected plan actions were not found.",
      });
    }
    return action;
  });
  const opportunities = await listSocialGrowthProductOpportunities({
    tenantId: input.tenantId,
    userId: input.userId,
    pageId: input.pageId,
  });

  const results: Array<{
    actionId: string;
    productId: string | null;
    runId: string | null;
    state: "started" | "blocked";
    reason: string | null;
  }> = [];
  for (const action of selected) {
    if (
      action.actionType !== "create_content" ||
      !action.productId ||
      !["recommended", "accepted", "overridden"].includes(action.state)
    ) {
      results.push({
        actionId: action.id,
        productId: action.productId,
        runId: null,
        state: "blocked",
        reason: "action_not_eligible",
      });
      continue;
    }
    const product = opportunities.find(item => item.productId === action.productId);
    if (
      !product ||
      product.suitability !== "strong_match" ||
      !product.matchingPageTerms?.length ||
      product.control.state !== "active" ||
      !["try_new_product", "rotate_content_angle"].includes(product.recommendation) ||
      ["active_production", "video_ready", "ready_to_publish"].includes(product.pageState)
    ) {
      results.push({
        actionId: action.id,
        productId: action.productId,
        runId: null,
        state: "blocked",
        reason: "product_not_eligible",
      });
      continue;
    }
    try {
      const context = await resolveSocialGrowthAutoReviewContext({
        tenantId: input.tenantId,
        userId: input.userId,
        dailyActionId: action.id,
        productId: action.productId,
        allowRecommended: true,
      });
      const auth = { userId: input.userId, tenantId: input.tenantId };
      const autoPlan = await getHyperframesAutoStoryboardReviewPlan({
        productId: action.productId,
        auth,
      });
      if (!autoPlan.canStart) {
        results.push({
          actionId: action.id,
          productId: action.productId,
          runId: null,
          state: "blocked",
          reason: "auto_review_unavailable",
        });
        continue;
      }
      const startResult = await startAutoStoryboardReviewForApi({
        productId: action.productId,
        auth,
        expectedPlanHash: autoPlan.planHash,
        idempotencyKey: `social-growth:${action.id}`,
        socialGrowthContext: context,
        additionalIdeaGuidance: formatSocialGrowthAutoReviewGuidance(context),
        generateVideo: false,
      });
      const runId = typeof startResult.run?.id === "string"
        ? startResult.run.id
        : null;
      if (runId) {
        await linkSocialGrowthPreparedAutoReviewRun({
          tenantId: input.tenantId,
          userId: input.userId,
          dailyActionId: action.id,
          requestId: deterministicUuid(`social-growth-link:${action.id}:${runId}`),
          autoReviewRunId: runId,
          actorType: "user",
        });
      }
      results.push({
        actionId: action.id,
        productId: action.productId,
        runId,
        state: runId ? "started" : "blocked",
        reason: runId ? null : "preparation_not_started",
      });
    } catch (error) {
      if (error instanceof TRPCError && ["FORBIDDEN", "NOT_FOUND"].includes(error.code)) {
        throw error;
      }
      results.push({
        actionId: action.id,
        productId: action.productId,
        runId: null,
        state: "blocked",
        reason: "preparation_failed",
      });
    }
  }
  return { results };
}

function addLocalDays(date: string, days: number) {
  const result = new Date(`${date}T12:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

async function recordAutomationActionEvent(input: {
  setting: SettingRow;
  actionId: string;
  eventType: string;
  localDate: string;
  payload?: Record<string, unknown>;
}) {
  const key = `${input.eventType}:${input.setting.id}:${input.localDate}:${input.actionId}`;
  await requireDb().insert(socialGrowthDailyActionEvents).values({
    tenantId: input.setting.tenantId,
    actionId: input.actionId,
    actorUserId: input.setting.configuredByUserId,
    actorType: "automation",
    eventType: input.eventType,
    fromState: "accepted",
    toState: "accepted",
    reason: null,
    idempotencyKey: key,
    payloadJson: input.payload ?? {},
  }).onConflictDoNothing();
}

function failureCode(error: unknown): string {
  void error;
  return "preparation_failed";
}

export async function executeSocialGrowthPageAutomation(input: {
  tenantId: string;
  automationSettingId: string;
  pageId: number;
  localDate: string;
}) {
  const db = requireDb();
  const [setting] = await db
    .select()
    .from(socialGrowthAutomationSettings)
    .where(and(
      eq(socialGrowthAutomationSettings.id, input.automationSettingId),
      eq(socialGrowthAutomationSettings.tenantId, input.tenantId),
      eq(socialGrowthAutomationSettings.pageId, input.pageId),
    ))
    .limit(1);
  if (!setting?.enabled || !setting.prepareContent) return { state: "skipped", reason: "disabled" };
  let page: Awaited<ReturnType<typeof getSocialGrowthPage>>;
  try {
    page = await getSocialGrowthPage({ tenantId: input.tenantId, userId: setting.configuredByUserId, pageId: input.pageId });
  } catch {
    await setAutomationOutcome(input.tenantId, setting.id, "attention", "page_access_unavailable");
    return { state: "attention", reason: "page_access_unavailable" };
  }
  if (!(await getTenantFeatureFlag("META_CHANNELS_ENABLED", input.tenantId))) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", "tenant_feature_disabled");
    return { state: "skipped", reason: "tenant_feature_disabled" };
  }
  const localDate = socialGrowthLocalDate(new Date(), setting.timezone);
  if (localDate !== input.localDate) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", "scheduled_day_expired");
    return { state: "skipped", reason: "scheduled_day_expired" };
  }
  try {
    await refreshSocialPageDna({ tenantId: input.tenantId, userId: setting.configuredByUserId, pageId: input.pageId });
  } catch {
    // Deterministic planning remains available from current source rows; DNA refresh is best effort.
  }
  const plan = await generateSocialGrowthDailyPlan({
    tenantId: input.tenantId,
    userId: setting.configuredByUserId,
    pageId: input.pageId,
    requestId: deterministicUuid(`social-growth-plan:${setting.id}:${localDate}`),
    horizonDays: 3,
  });
  const action = plan.actions.find(item => item.localDate === localDate && item.actionType === "create_content" && item.productId);
  if (!action?.productId) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", "no_eligible_action");
    return { state: "skipped", reason: "no_eligible_action" };
  }
  const existingRun = await findRunForAction({ tenantId: input.tenantId, userId: setting.configuredByUserId, productId: action.productId, dailyActionId: action.id });
  if (existingRun) {
    await linkSocialGrowthPreparedAutoReviewRun({
      tenantId: input.tenantId,
      userId: setting.configuredByUserId,
      dailyActionId: action.id,
      requestId: deterministicUuid(`social-growth-link:${action.id}:${existingRun.id}`),
      autoReviewRunId: existingRun.id,
      actorType: "automation",
    });
    const runOutcome = await getAutoReviewRunOutcome({
      tenantId: input.tenantId,
      runId: existingRun.id,
      runStatus: existingRun.status,
    });
    const outcome = runOutcome.outcome === "prepared" ? "prepared" : runOutcome.outcome;
    const code = runOutcome.outcome === "queued" ? "existing_run_reconciled" : runOutcome.code;
    await setAutomationOutcome(input.tenantId, setting.id, outcome, code);
    return { state: outcome, actionId: action.id, runId: existingRun.id, reconciled: true };
  }

  const opportunities = await listSocialGrowthProductOpportunities({
    tenantId: input.tenantId,
    userId: setting.configuredByUserId,
    pageId: input.pageId,
  });
  const product = opportunities.find(item => item.productId === action.productId);
  const auth = { userId: setting.configuredByUserId, tenantId: input.tenantId };
  const autoPlan = await getHyperframesAutoStoryboardReviewPlan({ productId: action.productId, auth });
  const rawEstimate = autoPlan.creditEstimate?.estimatedCredits;
  const estimate = typeof rawEstimate === "number" && Number.isFinite(rawEstimate)
    ? Math.ceil(rawEstimate)
    : null;
  const reservationKey = `auto-prepare:${setting.id}:${localDate}:${action.id}`;
  const [priorReservation] = await db
    .select({ id: socialGrowthDailyActionEvents.id })
    .from(socialGrowthDailyActionEvents)
    .where(and(
      eq(socialGrowthDailyActionEvents.tenantId, setting.tenantId),
      eq(socialGrowthDailyActionEvents.actionId, action.id),
      eq(socialGrowthDailyActionEvents.idempotencyKey, reservationKey),
    ))
    .limit(1);
  const alreadyReserved = Boolean(priorReservation);
  const blockReason = socialGrowthAutomationBlockReason({
    enabled: setting.enabled,
    prepareContent: setting.prepareContent,
    actionType: action.actionType,
    actionState: action.state,
    productFound: Boolean(product),
    productControlState: product?.control.state ?? "unavailable",
    productRecommendation: product?.recommendation ?? "unavailable",
    existingWork: ["active_production", "video_ready", "ready_to_publish"].includes(product?.pageState ?? ""),
    dailyPreparations: setting.dailyBudgetLocalDate === localDate
      ? Math.max(0, setting.dailyPreparationCount - (alreadyReserved ? 1 : 0))
      : 0,
    dailyCreditsUsed: setting.dailyBudgetLocalDate === localDate
      ? Math.max(0, setting.dailyEstimatedCreditsUsed - (alreadyReserved && typeof estimate === "number" ? estimate : 0))
      : 0,
    estimatedCredits: typeof estimate === "number" ? estimate : null,
    maxPreparationsPerDay: setting.maxPreparationsPerDay,
    maxEstimatedCreditsPerDay: setting.maxEstimatedCreditsPerDay,
    planCanStart: autoPlan.canStart,
  });
  if (blockReason) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", blockReason);
    return { state: "skipped", reason: blockReason, actionId: action.id };
  }

  const reservation = await reserveBudgetAndAcceptAction({
    setting,
    actionId: action.id,
    localDate,
    estimatedCredits: estimate!,
  });
  if (!reservation.allowed) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", reservation.reason);
    return { state: "skipped", reason: reservation.reason, actionId: action.id };
  }

  const [liveSetting] = await db
    .select({ enabled: socialGrowthAutomationSettings.enabled, prepareContent: socialGrowthAutomationSettings.prepareContent })
    .from(socialGrowthAutomationSettings)
    .where(and(
      eq(socialGrowthAutomationSettings.id, setting.id),
      eq(socialGrowthAutomationSettings.tenantId, input.tenantId),
      eq(socialGrowthAutomationSettings.enabled, true),
    ))
    .limit(1);
  if (!liveSetting?.enabled || !liveSetting.prepareContent) {
    await setAutomationOutcome(input.tenantId, setting.id, "skipped", "automation_paused");
    return { state: "skipped", reason: "automation_paused", actionId: action.id };
  }

  try {
    const context = await resolveSocialGrowthAutoReviewContext({
      tenantId: input.tenantId,
      userId: setting.configuredByUserId,
      dailyActionId: action.id,
      productId: action.productId,
    });
    const result = await startAutoStoryboardReviewForApi({
      productId: action.productId,
      auth,
      expectedPlanHash: autoPlan.planHash,
      idempotencyKey: `social-growth:${action.id}`,
      socialGrowthContext: context,
      additionalIdeaGuidance: formatSocialGrowthAutoReviewGuidance(context),
    });
    const runId = typeof result.run?.id === "string" ? result.run.id : null;
    if (!runId) {
      await setAutomationOutcome(input.tenantId, setting.id, "attention", "preparation_not_started");
      return { state: "attention", reason: "preparation_not_started", actionId: action.id };
    }
    await linkSocialGrowthPreparedAutoReviewRun({
      tenantId: input.tenantId,
      userId: setting.configuredByUserId,
      dailyActionId: action.id,
      requestId: deterministicUuid(`social-growth-link:${action.id}:${runId}`),
      autoReviewRunId: runId,
      actorType: "automation",
    });
    await recordAutomationActionEvent({
      setting,
      actionId: action.id,
      eventType: "auto_prepare_submitted",
      localDate,
      payload: { runId, estimatedCredits: estimate, planHash: autoPlan.planHash },
    });
    await setAutomationOutcome(input.tenantId, setting.id, "queued", "preparation_submitted");
    return { state: "queued", actionId: action.id, runId, estimatedCredits: estimate };
  } catch (error) {
    const code = failureCode(error);
    await recordAutomationActionEvent({
      setting,
      actionId: action.id,
      eventType: "auto_prepare_failed",
      localDate,
      payload: { code },
    });
    await setAutomationOutcome(input.tenantId, setting.id, "attention", code);
    if (error instanceof TRPCError && ["FORBIDDEN", "NOT_FOUND", "BAD_REQUEST", "PRECONDITION_FAILED", "CONFLICT"].includes(error.code)) {
      throw Object.assign(new Error(code), { class: "permanent" as const, diagnosticCode: code });
    }
    throw Object.assign(new Error(code), { class: "retryable" as const, diagnosticCode: code });
  }
}
