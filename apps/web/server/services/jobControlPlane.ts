import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import { db, getDb } from "../db";
import {
  workerJobAttempts,
  workerJobActions,
  workerJobCallbacks,
  workerJobEvents,
  workerJobOutbox,
  workerJobScheduleOccurrences,
  workerJobSettlements,
  workerJobDispatches,
  workerJobProviderReservations,
  workerJobs,
  runnerNodes,
  runnerCapabilitySnapshots,
  tenantIdentityActions,
  economicHolds,
  economicEvents,
  type WorkerJob,
} from "../../drizzle/schema";
import {
  canonicalizeJobDefinition,
  computeJobDefinitionHash,
  redactJobPayload,
  validateJobDefinition,
  normalizeIdempotencyKey,
  normalizeActiveDedupeKey,
  validateBoundedPayload,
} from "./jobCanonicalization";
import {
  JobControlPlaneError,
  assertCanonicalJobTransition,
  assertCanonicalLeaseFence,
  type ClassifiedJobError,
  type JobDefinition,
  type JobRef,
  type JobResult,
  type LeaseContext,
  type ExternalWait,
  type ProgressUpdate,
  type AuthenticatedJobCallback,
} from "./jobControlPlaneTypes";
import { CONTENT_PROTECTION_RUNTIME_TYPE } from "../../shared/contentProtectionWorker";
import { validateSpec224ExecutionLease } from "./spec224ExecutionLeaseAuthority";
import type { DevelopmentDependencyEvidence } from "./developmentLifecycleContracts";
import { runJobSettlementHooks } from "./jobSettlementHooks";
import { buildRunnerCancellationCommand } from "./runnerCancellationCommand";
import type { RunnerJobCommand } from "./runnerContracts";
import { applyWorkerJobRetryDeadline, getEffectiveWorkerJobDeadlineMs, VERTICAL_DRAMA_CHARACTER_PROMPT_DEADLINE_MS, withSafeWorkerJobDeadline } from "./workerJobDeadlinePolicy";
import { evaluateSpec224GoalDelegation, mapSpec224GoalGrantAuthorityEvidence, type Spec224GoalGrantAuthorityEvidence } from "./spec224GoalDelegationGrant";
import {
  hasMarketplaceAutoReviewExecutionSlot,
  MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE,
} from "./marketplaceAutoReviewQueuePolicy";

const DEFAULT_LEASE_DURATION_MS: Record<string, number> = {
  short: 90_000,
  long: 180_000,
  external: 60_000,
  cpu: 120_000,
  gpu: 180_000,
  scheduled: 60_000,
};

export function leaseDurationMs(executionClass: string): number {
  const configured = Number(
    process.env[`FEATURE_186_LEASE_${executionClass.toUpperCase()}_MS`]
  );
  if (
    Number.isFinite(configured) &&
    configured >= 10_000 &&
    configured <= 15 * 60_000
  )
    return configured;
  return (
    DEFAULT_LEASE_DURATION_MS[executionClass] ?? DEFAULT_LEASE_DURATION_MS.short
  );
}
export type TxRepo = {
  findJob(jobId: string): Promise<WorkerJob | null>;
  findJobForUpdate?(jobId: string): Promise<WorkerJob | null>;
  hasMarketplaceAutoReviewExecutionSlot?(job: WorkerJob): Promise<boolean>;
  findByIdempotency(
    tenantId: string,
    idempotencyKey: string
  ): Promise<WorkerJob | null>;
  findActiveByDedupeKey?(tenantId: string, activeDedupeKey: string): Promise<WorkerJob | null>;
  lockActiveDedupeKey?(tenantId: string, activeDedupeKey: string): Promise<void>;
  /** Serialize admission decisions so per-tenant/class limits are atomic. */
  lockAdmission?(tenantId: string, executionClass: string): Promise<void>;
  countActiveJobs?(input: {
    tenantId: string;
    executionClass: string;
  }): Promise<number>;
  countActiveJobsGlobal?(executionClass: string): Promise<number>;
  /** Prevent new user-owned work while a tenant transfer owns the source fence. */
  assertNoActiveTenantTransfer?(input: {
    tenantId: string;
    userId: number;
  }): Promise<void>;
  findScheduleOccurrence?(input: {
    tenantId: string;
    scheduleId: string;
    occurrenceKey: string;
  }): Promise<{ workerJobId: string; definitionHash: string } | null>;
  findAttempt(
    jobId: string,
    attempt: number
  ): Promise<{ id: string; leaseGeneration: number } | null>;
  findAttemptDetails?(
    jobId: string,
    attempt: number
  ): Promise<{
    id: string;
    leaseGeneration: number;
    runnerId: string | null;
    leaseTokenHash?: string | null;
    leaseExpiresAt?: Date | null;
    startedAt?: Date | null;
  } | null>;
  assertRunnerAuthorizationBinding?(input: {
    tenantId: string;
    runnerId: string;
    runnerSessionId: string;
    capabilitySnapshotId: string;
    capabilitySnapshotRevision: string;
    now: Date;
    requireOnline?: boolean;
  }): Promise<boolean>;
  assertSpec224ReleaseAuthority?(input: {
    tenantId: string; actorId: number; jobId: string; attemptId: string;
    approvalRef: string; economicsMode?: "tenant_budget" | "provider_managed";
    holdRef?: string; amount?: number; currency?: string; now: Date; deadline?: string;
    goal?: { goalId: string; provider: "codex" | "claude_code" | "microsoft_copilot"; workspaceId: string; repositoryRef: string;
      sourceSha: string; action: string; changedPaths: string[]; allowedWriteSet?: string[]; requiredCapabilities: string[];
      economicsMode?: "tenant_budget" | "provider_managed"; platformScope?: boolean };
  }): Promise<boolean>;
  hasReleasedAuthorizationHold?(input: {
    tenantId: string; jobId: string; attemptId: string; holdId: string; releaseEventKey: string;
  }): Promise<boolean>;
  markDispatchConsumed?(input: {
    jobId: string;
    attemptId?: string;
    adapter: string;
    consumedAt: Date;
  }): Promise<void>;
  findEventByIdempotency(
    jobId: string,
    key: string
  ): Promise<{
    eventType: string;
    payloadJson?: Record<string, unknown>;
  } | null>;
  /** Serialize Runner receipt and settlement work for one external operation. */
  lockRunnerReceiptStream(jobId: string, operationKey: string): Promise<void>;
  findLatestRunnerReceipt(
    jobId: string,
    commandId: string
  ): Promise<{
    eventId: string;
    sequence: number;
    terminal: boolean;
  } | null>;
  findAction(actionId: string): Promise<{
    workerJobId: string;
    command: string;
    reason: string;
    outcomeJson: Record<string, unknown>;
  } | null>;
  insertAction(values: Record<string, unknown>): Promise<void>;
  updateAction(
    actionId: string,
    values: Record<string, unknown>
  ): Promise<void>;
  findCallback(input: {
    adapterNamespace: string;
    providerEventId?: string;
    replayKey?: string;
  }): Promise<{ disposition: string } | null>;
  insertCallback(values: Record<string, unknown>): Promise<boolean>;
  insertJob(values: Record<string, unknown>): Promise<WorkerJob | null>;
  updateJob(input: {
    jobId: string;
    expectedStatus: string;
    expectedTenantId?: string;
    expectedRequestedByUserId?: number;
    expectedAttempt?: number;
    expectedLeaseHash?: string;
    expectedFencingVersion?: number;
    /** Only controlled, audited recovery commands may reopen a terminal job. */
    allowTerminalRecovery?: boolean;
    /** Only SPEC-224's owner-scoped, unstarted authorization hold may return
     * from expired to pending without creating an outbox delivery. */
    allowAuthorizationHoldRecovery?: boolean;
    values: Record<string, unknown>;
  }): Promise<WorkerJob | null>;
  insertAttempt(values: Record<string, unknown>): Promise<void>;
  updateAttempt(input: {
    attemptId: string;
    values: Record<string, unknown>;
  }): Promise<void>;
  insertSettlement(values: Record<string, unknown>): Promise<void>;
  insertEvent(input: {
    workerJobId: string;
    eventType: string;
    attemptId?: string;
    payloadJson?: Record<string, unknown>;
    eventIdempotencyKey: string;
  }): Promise<void>;
  insertOutbox(values: Record<string, unknown>): Promise<void>;
  insertScheduleOccurrence?(values: Record<string, unknown>): Promise<boolean>;
  findOutboxForAttempt(
    jobId: string,
    attemptId?: string
  ): Promise<{
    id: string;
    publishedAt: Date | null;
    cancelledAt: Date | null;
    quarantinedAt: Date | null;
    operatorReviewReason?: string | null;
  } | null>;
  resetOutbox(input: { id: string; nextAttemptAt: Date }): Promise<void>;
  cancelUnpublishedOutbox(input: {
    jobId: string;
    reason: string;
    cancelledAt: Date;
  }): Promise<void>;
  /** Fences provider-poller settlement against a newer poller lease. */
  assertProviderPollLease?(input: {
    operationKey: string;
    pollerLeaseTokenHash: string;
  }): Promise<boolean>;
};

export type JobControlPlaneRepository = {
  transaction<T>(work: (repo: TxRepo) => Promise<T>): Promise<T>;
};

function leaseHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function nowPlus(ms: number, now = new Date()): Date {
  return new Date(now.getTime() + ms);
}

/** Event keys are persisted in varchar(200). Hash variable-sized inputs while
 * retaining a stable, collision-resistant idempotency identity. */
function boundedEventKey(
  prefix: string,
  ...parts: Array<string | number | undefined>
): string {
  const raw = [prefix, ...parts.map(value => String(value ?? ""))].join(":");
  if (raw.length <= 200) return raw;
  const digest = createHash("sha256").update(raw, "utf8").digest("hex");
  return `${prefix.slice(0, 120)}:sha256:${digest}`.slice(0, 200);
}

/** Action IDs are persisted and embedded in lifecycle-event idempotency keys. */
function validateActionId(actionId: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(actionId)) {
    throw new JobControlPlaneError(
      "JOB_ACTION_INVALID",
      "Action identifier is invalid"
    );
  }
}

const KNOWN_JOB_ADAPTERS = new Set([
  "postgres-pull",
  "postgres-direct",
  "cloudflare",
  "cloudflare-queues",
  "cloudflare-workflows",
  "cloudflare-containers",
  "cloudflare-worker-app",
]);

function assertClaimAdapterCompatible(
  runtimeType: string | null | undefined,
  adapter: string
): void {
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(adapter)) {
    throw new JobControlPlaneError(
      "JOB_ADAPTER_INVALID",
      "Job adapter identity is invalid"
    );
  }
  // Unit repositories use a synthetic adapter; production claims must use a
  // server-registered transport identity so a caller cannot self-select a
  // runtime by sending an arbitrary adapter string.
  if (!KNOWN_JOB_ADAPTERS.has(adapter)) {
    if (process.env.NODE_ENV === "test" && adapter === "test") return;
    throw new JobControlPlaneError(
      "JOB_ADAPTER_INVALID",
      "Job adapter is not registered"
    );
  }
  if (!runtimeType) return;
  const allowed =
    runtimeType === "python_job_worker"
      ? new Set([
          "postgres-pull",
          "cloudflare",
          "cloudflare-queues",
          "cloudflare-workflows",
          "cloudflare-containers",
          "cloudflare-worker-app",
        ])
      : runtimeType === "node_job_worker" || runtimeType === "external_runtime"
        ? new Set([
            "postgres-pull",
            "postgres-direct",
            "cloudflare",
            "cloudflare-queues",
            "cloudflare-workflows",
            "cloudflare-containers",
            "cloudflare-worker-app",
          ])
        : null;
  if (allowed && !allowed.has(adapter)) {
    throw new JobControlPlaneError(
      "JOB_ADAPTER_RUNTIME_MISMATCH",
      "Adapter is not permitted for the job runtime"
    );
  }
}

export function canonicalizeStoredStatus(status: string): string {
  switch (status) {
    case "claimed":
      return "leased";
    case "preparing":
    case "uploading":
    case "publishing":
    case "indexing":
      return "running";
    case "completed":
      return "succeeded";
    case "canceled":
      return "cancelled";
    default:
      return status;
  }
}

export function compatibilityStatus(status: string): string {
  switch (canonicalizeStoredStatus(status)) {
    case "leased":
      return "claimed";
    case "running":
    case "waiting_external":
      return "running";
    case "retry_scheduled":
      return "queued";
    case "succeeded":
      return "completed";
    case "cancelled":
      return "canceled";
    case "pending":
      return "queued";
    default:
      return canonicalizeStoredStatus(status);
  }
}

type JobDependencyCheck =
  | { state: "ready" }
  | { state: "waiting" }
  | { state: "failed"; reason: string };

const JOB_DEPENDENCY_CYCLE_SCAN_LIMIT = 128;

function readJobDependencyIds(
  inputJson: unknown
): { ids: string[]; invalid: false } | { ids: []; invalid: true } {
  if (!inputJson || typeof inputJson !== "object" || Array.isArray(inputJson)) {
    return { ids: [], invalid: true };
  }
  const orchestration = (inputJson as Record<string, unknown>).orchestration;
  if (orchestration === undefined) return { ids: [], invalid: false };
  if (
    !orchestration ||
    typeof orchestration !== "object" ||
    Array.isArray(orchestration)
  ) {
    return { ids: [], invalid: true };
  }
  const rawIds = (orchestration as Record<string, unknown>).dependsOnJobIds;
  if (rawIds === undefined) return { ids: [], invalid: false };
  if (!Array.isArray(rawIds)) return { ids: [], invalid: true };
  const ids = rawIds.map(value =>
    typeof value === "string" ? value.trim() : ""
  );
  if (ids.some(id => !/^[a-zA-Z0-9_-]{1,36}$/.test(id))) {
    return { ids: [], invalid: true };
  }
  return { ids: Array.from(new Set(ids)), invalid: false };
}

async function checkJobDependencies(
  repo: TxRepo,
  job: WorkerJob
): Promise<JobDependencyCheck> {
  const parsed = readJobDependencyIds(job.inputJson);
  if (parsed.invalid)
    return { state: "failed", reason: "dependency_contract_invalid" };
  if (parsed.ids.length === 0) return { state: "ready" };
  if (parsed.ids.includes(job.id))
    return { state: "failed", reason: "dependency_cycle" };

  const dependencies = await Promise.all(
    parsed.ids.map(dependencyId => repo.findJob(dependencyId))
  );
  if (dependencies.some(dependency => !dependency)) {
    return { state: "failed", reason: "dependency_missing" };
  }
  if (
    dependencies.some(dependency => {
      const status = canonicalizeStoredStatus(dependency!.status);
      return ["failed", "cancelled", "expired"].includes(status);
    })
  ) {
    return { state: "failed", reason: "dependency_failed" };
  }
  if (dependencies.every(
    dependency => canonicalizeStoredStatus(dependency!.status) === "succeeded"
  )) {
    return { state: "ready" };
  }

  const cycle = await hasJobDependencyCycle(repo, job);
  return cycle === true
    ? { state: "failed", reason: "dependency_cycle" }
    : { state: "waiting" };
}

/**
 * Detect cycles in the unresolved dependency chain before leaving a queued
 * job waiting forever. The scan is bounded and fail-closed: if the graph is
 * larger than the budget, the job remains queued for a later claim rather
 * than being failed without proof of a cycle.
 */
async function hasJobDependencyCycle(
  repo: TxRepo,
  root: WorkerJob
): Promise<boolean | null> {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  let scanned = 0;

  const visit = async (node: WorkerJob): Promise<boolean | null> => {
    if (visiting.has(node.id)) return true;
    if (visited.has(node.id)) return false;
    if (scanned >= JOB_DEPENDENCY_CYCLE_SCAN_LIMIT) return null;
    scanned += 1;
    visiting.add(node.id);

    const parsed = readJobDependencyIds(node.inputJson);
    if (!parsed.invalid) {
      for (const dependencyId of parsed.ids) {
        if (visiting.has(dependencyId)) return true;
        if (visited.has(dependencyId)) continue;

        const dependency = await repo.findJob(dependencyId);
        if (!dependency) continue;
        const status = canonicalizeStoredStatus(dependency.status);
        if (["succeeded", "failed", "cancelled", "expired"].includes(status)) {
          visited.add(dependencyId);
          continue;
        }

        const result = await visit(dependency);
        if (result !== false) return result;
      }
    }

    visiting.delete(node.id);
    visited.add(node.id);
    return false;
  };

  return visit(root);
}

/**
 * Error text is operational metadata, not a log sink. Keep it useful for
 * operators while preventing credentials and control characters from
 * entering the canonical row, event payloads, or admin API.
 */
export function sanitizeJobErrorMessage(
  value: string,
  maxLength = 2000,
  fallback = "unknown_error"
): string {
  const sanitized = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/(bearer\s+)[^\s,;]+/gi, "$1[REDACTED]")
    .replace(
      /((?:authorization|api[_-]?key|token|password|secret|credential)\s*[:=]\s*)[^\s,;]+/gi,
      "$1[REDACTED]"
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return sanitized || fallback;
}

/**
 * Canonical result references must point to durable managed data or a stable
 * domain reference. Expiring/signed URLs and credential-bearing references
 * cannot be used as job identity or durable result state.
 */
export function normalizeResultReference(
  value: string | undefined
): string | null {
  if (value === undefined) return null;
  const reference = value.trim();
  if (
    !reference ||
    reference.length > 2000 ||
    /[\u0000-\u001f\u007f\s]/.test(reference)
  ) {
    throw new JobControlPlaneError(
      "JOB_RESULT_INVALID",
      "Result reference is invalid"
    );
  }
  if (
    /^(?:data|javascript|file):/i.test(reference) ||
    /(?:authorization|api[_-]?key|token|password|secret|credential)\s*=/i.test(
      reference
    )
  ) {
    throw new JobControlPlaneError(
      "JOB_RESULT_INVALID",
      "Result reference is not a durable managed reference"
    );
  }
  try {
    const url = new URL(reference);
    if (url.username || url.password || url.search || url.hash) {
      throw new JobControlPlaneError(
        "JOB_RESULT_INVALID",
        "Signed or credential-bearing result URLs are not allowed"
      );
    }
    if (
      reference.includes("://") &&
      !["http:", "https:"].includes(url.protocol)
    ) {
      throw new JobControlPlaneError(
        "JOB_RESULT_INVALID",
        "Result reference scheme is invalid"
      );
    }
  } catch (error) {
    if (error instanceof JobControlPlaneError) throw error;
    // Opaque managed references such as artifact:123 are valid. URL syntax
    // errors only matter for values that clearly advertise a URL scheme.
    if (
      /^[A-Za-z][A-Za-z0-9+.-]*:/.test(reference) &&
      !/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/.test(reference)
    ) {
      throw new JobControlPlaneError(
        "JOB_RESULT_INVALID",
        "Result reference is invalid"
      );
    }
  }
  return reference;
}

function isRetryableTransactionError(error: unknown): boolean {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  return code === "40001" || code === "40P01" || code === "55P03";
}

function transactionRetryCount(): number {
  const configured = Number(process.env.FEATURE_186_DB_TX_RETRIES ?? 3);
  return Number.isInteger(configured)
    ? Math.max(1, Math.min(configured, 5))
    : 3;
}

async function retryDelay(attempt: number): Promise<void> {
  await new Promise(resolve =>
    setTimeout(resolve, Math.min(250, 10 * 2 ** attempt))
  );
}

function buildDefaultRepository(): JobControlPlaneRepository {
  return {
    async transaction(work) {
      getDb();
      const maxAttempts = transactionRetryCount();
      for (
        let transactionAttempt = 0;
        transactionAttempt < maxAttempts;
        transactionAttempt += 1
      ) {
        try {
          return await db.transaction(async tx => {
            const query = tx as any;
            const repo: TxRepo = {
              async findJob(jobId) {
                const [row] = await query
                  .select()
                  .from(workerJobs)
                  .where(eq(workerJobs.id, jobId))
                  .limit(1);
                return row ?? null;
              },
              async findJobForUpdate(jobId) {
                await query.execute(
                  sql`SELECT "id" FROM "worker_jobs" WHERE "id" = ${jobId} FOR UPDATE`
                );
                const [row] = await query
                  .select()
                  .from(workerJobs)
                  .where(eq(workerJobs.id, jobId))
                  .limit(1);
                return row ?? null;
              },
              hasMarketplaceAutoReviewExecutionSlot(job) {
                return hasMarketplaceAutoReviewExecutionSlot(query, job);
              },
              async findByIdempotency(tenantId, idempotencyKey) {
                const [row] = await query
                  .select()
                  .from(workerJobs)
                  .where(
                    and(
                      eq(workerJobs.tenantId, tenantId),
                      eq(workerJobs.idempotencyKey, idempotencyKey)
                    )
                  )
                  .limit(1);
                return row ?? null;
              },
              async findActiveByDedupeKey(tenantId, activeDedupeKey) {
                const [row] = await query
                  .select()
                  .from(workerJobs)
                  .where(
                    and(
                      eq(workerJobs.tenantId, tenantId),
                      eq(workerJobs.activeDedupeKey, activeDedupeKey),
                      inArray(workerJobs.status, [
                        "pending", "queued", "leased", "claimed", "preparing", "running",
                        "waiting_external", "retry_scheduled", "uploading", "publishing", "indexing",
                      ] as any),
                    ),
                  )
                  .limit(1);
                return row ?? null;
              },
              async lockActiveDedupeKey(tenantId, activeDedupeKey) {
                await query.execute(
                  sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-active-dedupe:${tenantId}:${activeDedupeKey}`}, 0))`
                );
              },
              async lockAdmission(tenantId, executionClass) {
                // The global class lock is acquired before the tenant lock in
                // every transaction. This keeps both limits race-free without
                // introducing an opposing lock order between callers.
                await query.execute(
                  sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-admission:global:${executionClass}`}, 0))`
                );
                await query.execute(
                  sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-admission:tenant:${tenantId}:${executionClass}`}, 0))`
                );
              },
              async countActiveJobs({ tenantId, executionClass }) {
                const rows = await query.execute(sql`
              SELECT COUNT(*)::int AS "count"
              FROM "worker_jobs"
              WHERE "tenantId" = ${tenantId}
                AND "executionClass" = ${executionClass}
                AND "status" IN ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled', 'uploading', 'publishing', 'indexing')
            `);
                return Number(rows[0]?.count ?? 0);
              },
              async countActiveJobsGlobal(executionClass) {
                const rows = await query.execute(sql`
              SELECT COUNT(*)::int AS "count"
              FROM "worker_jobs"
              WHERE "executionClass" = ${executionClass}
                AND "status" IN ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled', 'uploading', 'publishing', 'indexing')
            `);
                return Number(rows[0]?.count ?? 0);
              },
              async assertNoActiveTenantTransfer({ tenantId, userId }) {
                // Approval locks this same source-user row before it creates the
                // transfer plan. Taking the row lock here closes the race where a
                // new user-owned job could pass the plan check immediately before
                // approval commits its fence.
                await query.execute(
                  sql`SELECT 1 FROM "users" WHERE "id" = ${userId} FOR UPDATE`
                );
                const rows = await query.execute(sql`
              SELECT 1
              FROM "tenant_data_transfer_plans" p
              INNER JOIN "worker_jobs" j ON j."id" = p."operationId"
              WHERE p."tenantId" = ${tenantId}
                AND p."sourceUserId" = ${userId}
                AND j."status" NOT IN ('succeeded', 'failed', 'cancelled', 'canceled', 'expired')
              LIMIT 1
            `);
                if (rows.length > 0) {
                  throw new JobControlPlaneError(
                    "TRANSFER_IN_PROGRESS",
                    "User has an active tenant transfer"
                  );
                }
                const identityFence = await query
                  .select({ id: tenantIdentityActions.id })
                  .from(tenantIdentityActions)
                  .where(
                    and(
                      eq(tenantIdentityActions.userId, userId),
                      sql`"sourceTenantId" = ${tenantId}`,
                      sql`"phase" IN ('pending', 'open', 'fenced', 'executing', 'paused')`
                    )
                  )
                  .limit(1);
                if (identityFence.length > 0) {
                  throw new JobControlPlaneError(
                    "TRANSFER_IN_PROGRESS",
                    "User has an active tenant identity move"
                  );
                }
              },
              async findScheduleOccurrence({
                tenantId,
                scheduleId,
                occurrenceKey,
              }) {
                const [row] = await query
                  .select({
                    workerJobId: workerJobScheduleOccurrences.workerJobId,
                    definitionHash: workerJobScheduleOccurrences.definitionHash,
                  })
                  .from(workerJobScheduleOccurrences)
                  .where(
                    and(
                      eq(workerJobScheduleOccurrences.tenantId, tenantId),
                      eq(workerJobScheduleOccurrences.scheduleId, scheduleId),
                      eq(
                        workerJobScheduleOccurrences.occurrenceKey,
                        occurrenceKey
                      )
                    )
                  )
                  .limit(1);
                return row ?? null;
              },
              async findAttempt(jobId, attempt) {
                const [row] = await query
                  .select({
                    id: workerJobAttempts.id,
                    leaseGeneration: workerJobAttempts.leaseGeneration,
                  })
                  .from(workerJobAttempts)
                  .where(
                    and(
                      eq(workerJobAttempts.workerJobId, jobId),
                      eq(workerJobAttempts.attempt, attempt)
                    )
                  )
                  .limit(1);
                return row ?? null;
              },
              async assertRunnerAuthorizationBinding(input) {
                const [runner] = await query
                  .select({
                    trustState: runnerNodes.trustState,
                    status: runnerNodes.status,
                    activeSessionId: runnerNodes.activeSessionId,
                    currentSnapshotRevision:
                      runnerNodes.currentSnapshotRevision,
                    snapshotExpiresAt: runnerNodes.snapshotExpiresAt,
                    revokedAt: runnerNodes.revokedAt,
                  })
                  .from(runnerNodes)
                  .where(
                    and(
                      eq(runnerNodes.runnerId, input.runnerId),
                      eq(runnerNodes.tenantId, input.tenantId)
                    )
                  )
                  .for("update")
                  .limit(1);
                if (
                  !runner ||
                  runner.trustState !== "trusted" ||
                  (input.requireOnline && runner.status !== "online") ||
                  runner.activeSessionId !== input.runnerSessionId ||
                  runner.currentSnapshotRevision !==
                    input.capabilitySnapshotRevision ||
                  runner.revokedAt !== null ||
                  !runner.snapshotExpiresAt ||
                  runner.snapshotExpiresAt <= input.now
                )
                  return false;
                const [snapshot] = await query
                  .select({ id: runnerCapabilitySnapshots.id })
                  .from(runnerCapabilitySnapshots)
                  .where(
                    and(
                      eq(
                        sql<string>`${runnerCapabilitySnapshots.snapshotJson}->>'capabilitySnapshotId'`,
                        input.capabilitySnapshotId
                      ),
                      eq(runnerCapabilitySnapshots.runnerId, input.runnerId),
                      eq(runnerCapabilitySnapshots.tenantId, input.tenantId),
                      eq(
                        runnerCapabilitySnapshots.revision,
                        input.capabilitySnapshotRevision
                      ),
                      gt(runnerCapabilitySnapshots.expiresAt, input.now)
                    )
                  )
                  .limit(1);
                return Boolean(snapshot);
              },
              async assertSpec224ReleaseAuthority(input) {
                const approvals = await query.execute(sql`SELECT id, tenant_id, execution_id, requester_id, status::text AS status,
                    current_approvals, required_approvers, expires_at AT TIME ZONE 'UTC' AS expires_at,
                    revoked_at AT TIME ZONE 'UTC' AS revoked_at, payload, extra_data FROM approval_requests
                  WHERE id = ${input.approvalRef} AND tenant_id = ${input.tenantId}
                    AND requester_id = ${input.actorId}
                    AND status::text = 'APPROVED' AND revoked_at IS NULL
                    AND (expires_at IS NULL OR expires_at > (${input.now.toISOString()}::timestamptz AT TIME ZONE 'UTC'))
                    AND required_approvers IS NOT NULL AND current_approvals >= required_approvers
                  FOR UPDATE`);
                const approval = (approvals as unknown as Array<Record<string, any>>)[0];
                if (!approval) return false;
                const economicsMode = input.economicsMode ?? "tenant_budget";
                if (!input.goal && approval.execution_id === input.jobId &&
                  approval.payload?.kind !== "spec224_goal_delegation_grant") return true;
                if (economicsMode === "provider_managed") {
                  if (!input.goal || input.goal.economicsMode !== "provider_managed" || input.goal.platformScope !== true ||
                    approval.payload?.economicsMode !== "provider_managed" ||
                    approval.payload?.kind !== "spec224_goal_delegation_grant" ||
                    approval.execution_id !== input.goal.goalId) return false;
                  const authority = mapSpec224GoalGrantAuthorityEvidence(approval);
                  if (!authority) return false;
                  const result = evaluateSpec224GoalDelegation({ now: input.now, authority, child: {
                    ...input.goal, tenantId: input.tenantId, actorId: input.actorId,
                    workerJobId: input.jobId, attemptId: input.attemptId, budgetHold: null,
                    economicsMode: "provider_managed",
                  } });
                  return result.status === "READY_FOR_DELEGATION" && typeof input.deadline === "string" &&
                    Date.parse(input.deadline) <= Date.parse(result.binding.expiresAt);
                }
                const holds = await query.execute(sql`SELECT h.id, b."scopeType", b."scopeRef", b.status AS "budgetStatus",
                    b."limitMinorUnits", b."heldMinorUnits", b."capturedMinorUnits", b.currency AS "budgetCurrency"
                  FROM economic_holds h JOIN economic_budgets b ON b.id = h."budgetId" AND b."tenantId" = h."tenantId"
                  WHERE h.id = ${input.holdRef} AND h."tenantId" = ${input.tenantId}
                    AND h."workerJobId" = ${input.jobId} AND h."attemptId" = ${input.attemptId}
                    AND h.status = 'held' AND h."amountMinorUnits" = ${input.amount}
                    AND h.currency = ${input.currency} FOR UPDATE OF h, b`);
                const hold = (holds as unknown as Array<Record<string, any>>)[0];
                if (!hold) return false;
                if (!input.goal || approval.execution_id !== input.goal.goalId || hold.scopeType !== "spec224_goal" ||
                  hold.scopeRef !== `goal:${createHash("sha256").update(input.goal.goalId).digest("hex")}` ||
                  hold.budgetStatus !== "active" || hold.budgetCurrency !== input.currency ||
                  Number(hold.heldMinorUnits) + Number(hold.capturedMinorUnits) > Number(hold.limitMinorUnits)) return false;
                const authority = mapSpec224GoalGrantAuthorityEvidence(approval);
                if (!authority) return false;
                const result = evaluateSpec224GoalDelegation({ now: input.now, authority, child: { ...input.goal,
                  tenantId: input.tenantId, actorId: input.actorId, workerJobId: input.jobId, attemptId: input.attemptId,
                  budgetHold: { reservationRef: input.holdRef, tenantId: input.tenantId, workerJobId: input.jobId,
                    attemptId: input.attemptId, status: "held", amountMinorUnits: input.amount, currency: input.currency } } });
                return result.status === "READY_FOR_DELEGATION" && Number(hold.limitMinorUnits) === Number(authority.payload.budgetLimitMinorUnits) &&
                  typeof input.deadline === "string" && Date.parse(input.deadline) <= Date.parse(result.binding.expiresAt);
              },
              async hasReleasedAuthorizationHold(input) {
                const [hold] = await query.select({ id: economicHolds.id, amount: economicHolds.amountMinorUnits,
                  captured: economicHolds.capturedMinorUnits, released: economicHolds.releasedMinorUnits,
                  status: economicHolds.status })
                  .from(economicHolds)
                  .where(and(eq(economicHolds.id, input.holdId), eq(economicHolds.tenantId, input.tenantId),
                    eq(economicHolds.workerJobId, input.jobId), eq(economicHolds.attemptId, input.attemptId)))
                  .for("update").limit(1);
                if (!hold || hold.status !== "released" || hold.captured !== 0 || hold.released !== hold.amount) return false;
                const [release] = await query.select({ eventType: economicEvents.eventType, payloadJson: economicEvents.payloadJson })
                  .from(economicEvents)
                  .where(and(eq(economicEvents.tenantId, input.tenantId), eq(economicEvents.idempotencyKey, input.releaseEventKey),
                    eq(economicEvents.workerJobId, input.jobId), eq(economicEvents.attemptId, input.attemptId)))
                  .limit(1);
                return release?.eventType === "hold_released" && release.payloadJson?.holdId === hold.id;
              },
              async findAttemptDetails(jobId, attempt) {
                const [row] = await query
                  .select({
                    id: workerJobAttempts.id,
                    leaseGeneration: workerJobAttempts.leaseGeneration,
                    runnerId: workerJobAttempts.runnerId,
                    leaseTokenHash: workerJobAttempts.leaseTokenHash,
                    leaseExpiresAt: workerJobAttempts.leaseExpiresAt,
                    startedAt: workerJobAttempts.startedAt,
                  })
                  .from(workerJobAttempts)
                  .where(
                    and(
                      eq(workerJobAttempts.workerJobId, jobId),
                      eq(workerJobAttempts.attempt, attempt)
                    )
                  )
                  .limit(1);
                return row ?? null;
              },
              async markDispatchConsumed({
                jobId,
                attemptId,
                adapter,
                consumedAt,
              }) {
                const conditions = [
                  eq(workerJobDispatches.workerJobId, jobId),
                  eq(workerJobDispatches.adapter, adapter),
                  isNull(workerJobDispatches.consumedAt),
                ];
                if (attemptId) {
                  conditions.push(
                    or(
                      eq(workerJobDispatches.attemptId, attemptId),
                      isNull(workerJobDispatches.attemptId)
                    ) as any
                  );
                }
                await query
                  .update(workerJobDispatches)
                  .set({
                    consumedAt,
                    publicationStatus: "consumed",
                  })
                  .where(and(...conditions));
              },
              async findEventByIdempotency(jobId, key) {
                const [row] = await query
                  .select({
                    eventType: workerJobEvents.eventType,
                    payloadJson: workerJobEvents.payloadJson,
                  })
                  .from(workerJobEvents)
                  .where(
                    and(
                      eq(workerJobEvents.workerJobId, jobId),
                      eq(workerJobEvents.eventIdempotencyKey, key)
                    )
                  )
                  .limit(1);
                return row ?? null;
              },
              async lockRunnerReceiptStream(jobId, operationKey) {
                await query.execute(sql`
                  SELECT pg_advisory_xact_lock(
                    hashtextextended(${`runner-receipt:${jobId}:${operationKey}`}, 0)
                  )
                `);
              },
              async findLatestRunnerReceipt(jobId, commandId) {
                const rows = await query.execute(sql`
                  SELECT
                    "payloadJson"->>'eventId' AS "eventId",
                    ("payloadJson"->>'sequence')::int AS "sequence",
                    "eventType"
                  FROM "worker_job_events"
                  WHERE "workerJobId" = ${jobId}
                    AND left("eventType", 7) = 'RUNNER_'
                    AND "payloadJson"->>'commandId' = ${commandId}
                  ORDER BY ("payloadJson"->>'sequence')::int DESC, "createdAt" DESC
                  LIMIT 1
                `);
                const row = rows[0];
                if (!row || typeof row.eventId !== "string") return null;
                const sequence = Number(row.sequence);
                return Number.isSafeInteger(sequence) && sequence > 0
                  ? {
                      eventId: row.eventId,
                      sequence,
                      terminal: [
                        "RUNNER_EXECUTION_COMPLETED",
                        "RUNNER_COMMAND_REJECTED",
                        "RUNNER_EXECUTION_FAILED",
                        "RUNNER_CANCEL_ACKNOWLEDGED",
                        "RUNNER_UNKNOWN_OUTCOME",
                      ].includes(String(row.eventType)),
                    }
                  : null;
              },
              async findAction(actionId) {
                const [row] = await query
                  .select({
                    workerJobId: workerJobActions.workerJobId,
                    command: workerJobActions.command,
                    reason: workerJobActions.reason,
                    outcomeJson: workerJobActions.outcomeJson,
                  })
                  .from(workerJobActions)
                  .where(eq(workerJobActions.actionId, actionId))
                  .limit(1);
                return row ?? null;
              },
              async insertAction(values) {
                await query
                  .insert(workerJobActions)
                  .values(values)
                  .onConflictDoNothing();
              },
              async updateAction(actionId, values) {
                await query
                  .update(workerJobActions)
                  .set(values)
                  .where(eq(workerJobActions.actionId, actionId));
              },
              async findCallback(input) {
                const predicates = [
                  eq(
                    workerJobCallbacks.adapterNamespace,
                    input.adapterNamespace
                  ),
                ];
                if (input.providerEventId)
                  predicates.push(
                    eq(
                      workerJobCallbacks.providerEventId,
                      input.providerEventId
                    )
                  );
                else if (input.replayKey)
                  predicates.push(
                    eq(workerJobCallbacks.replayKey, input.replayKey)
                  );
                else return null;
                const [row] = await query
                  .select({ disposition: workerJobCallbacks.disposition })
                  .from(workerJobCallbacks)
                  .where(and(...predicates))
                  .limit(1);
                return row ?? null;
              },
              async insertCallback(values) {
                const rows = await query
                  .insert(workerJobCallbacks)
                  .values(values)
                  .onConflictDoNothing()
                  .returning({ id: workerJobCallbacks.id });
                return rows.length > 0;
              },
              async insertJob(values) {
                const [row] = await query
                  .insert(workerJobs)
                  .values(values)
                  .onConflictDoNothing()
                  .returning();
                return row ?? null;
              },
              async updateJob(input) {
                const requestedStatus = input.values.status;
                if (typeof requestedStatus === "string") {
                  // Keep the transition invariant at the repository boundary so
                  // non-lease recovery/operator paths cannot bypass the shared
                  // lifecycle table. The sole exception is an explicit,
                  // action-audited terminal recovery command; ordinary callers
                  // still cannot reopen failed or expired jobs.
                  const terminalRecovery =
                    input.allowTerminalRecovery === true &&
                    ["failed", "expired"].includes(
                      canonicalizeStoredStatus(input.expectedStatus)
                    ) &&
                    canonicalizeStoredStatus(requestedStatus) === "queued";
                  const authorizationHoldRecovery = input.allowAuthorizationHoldRecovery === true &&
                    canonicalizeStoredStatus(input.expectedStatus) === "expired" &&
                    canonicalizeStoredStatus(requestedStatus) === "pending";
                  if (!terminalRecovery && !authorizationHoldRecovery) {
                    assertCanonicalJobTransition(
                      canonicalizeStoredStatus(input.expectedStatus),
                      canonicalizeStoredStatus(requestedStatus)
                    );
                  }
                }
                const conditions = [
                  eq(workerJobs.id, input.jobId),
                  eq(workerJobs.status, input.expectedStatus as any),
                ];
                if (input.expectedTenantId !== undefined)
                  conditions.push(
                    eq(workerJobs.tenantId, input.expectedTenantId)
                  );
                if (input.expectedRequestedByUserId !== undefined)
                  conditions.push(
                    eq(
                      workerJobs.requestedByUserId,
                      input.expectedRequestedByUserId
                    )
                  );
                if (input.expectedAttempt !== undefined)
                  conditions.push(
                    eq(workerJobs.attempt, input.expectedAttempt)
                  );
                if (input.expectedLeaseHash !== undefined)
                  conditions.push(
                    eq(workerJobs.leaseOwnerToken, input.expectedLeaseHash)
                  );
                if (input.expectedFencingVersion !== undefined)
                  conditions.push(
                    eq(workerJobs.fencingVersion, input.expectedFencingVersion)
                  );
                const [row] = await query
                  .update(workerJobs)
                  .set(input.values)
                  .where(and(...conditions))
                  .returning();
                return row ?? null;
              },
              async insertAttempt(values) {
                await query.insert(workerJobAttempts).values(values);
              },
              async updateAttempt({ attemptId, values }) {
                await query
                  .update(workerJobAttempts)
                  .set(values)
                  .where(eq(workerJobAttempts.id, attemptId));
              },
              async insertSettlement(values) {
                await query
                  .insert(workerJobSettlements)
                  .values(values)
                  .onConflictDoNothing();
              },
              async insertEvent(input) {
                await appendJobEvent(query, input);
              },
              async insertOutbox(values) {
                await query.insert(workerJobOutbox).values(values);
              },
              async insertScheduleOccurrence(values) {
                const rows = await query
                  .insert(workerJobScheduleOccurrences)
                  .values(values)
                  .onConflictDoNothing()
                  .returning({ id: workerJobScheduleOccurrences.id });
                return rows.length > 0;
              },
              async findOutboxForAttempt(jobId, attemptId) {
                const conditions = [eq(workerJobOutbox.workerJobId, jobId)];
                if (attemptId)
                  conditions.push(eq(workerJobOutbox.attemptId, attemptId));
                const [row] = await query
                  .select({
                    id: workerJobOutbox.id,
                    publishedAt: workerJobOutbox.publishedAt,
                    cancelledAt: workerJobOutbox.cancelledAt,
                    quarantinedAt: workerJobOutbox.quarantinedAt,
                    operatorReviewReason: workerJobOutbox.operatorReviewReason,
                  })
                  .from(workerJobOutbox)
                  .where(and(...conditions))
                  .orderBy(sql`${workerJobOutbox.createdAt} DESC`)
                  .limit(1);
                return row ?? null;
              },
              async resetOutbox({ id, nextAttemptAt }) {
                await query
                  .update(workerJobOutbox)
                  .set({
                    nextAttemptAt,
                    cancelledAt: null,
                    quarantinedAt: null,
                    failedReason: null,
                    operatorReviewReason: null,
                    publisherLeaseTokenHash: null,
                    publisherLeaseExpiresAt: null,
                    updatedAt: nextAttemptAt,
                  })
                  .where(eq(workerJobOutbox.id, id));
              },
              async cancelUnpublishedOutbox({ jobId, reason, cancelledAt }) {
                await query
                  .update(workerJobOutbox)
                  .set({
                    cancelledAt,
                    failedReason: reason,
                    operatorReviewReason: null,
                    publisherLeaseTokenHash: null,
                    publisherLeaseExpiresAt: null,
                    updatedAt: cancelledAt,
                  })
                  .where(
                    and(
                      eq(workerJobOutbox.workerJobId, jobId),
                      isNull(workerJobOutbox.publishedAt),
                      isNull(workerJobOutbox.cancelledAt)
                    )
                  );
              },
              async assertProviderPollLease({
                operationKey,
                pollerLeaseTokenHash,
              }) {
                const rows = await query.execute(sql`
              SELECT 1
              FROM "worker_job_provider_reservations"
              WHERE "operationKey" = ${operationKey}
                AND "reservationStatus" = 'reserved'
                AND "pollerLeaseTokenHash" = ${pollerLeaseTokenHash}
              FOR UPDATE
            `);
                return rows.length > 0;
              },
            };
            return work(repo);
          });
        } catch (error) {
          if (
            !isRetryableTransactionError(error) ||
            transactionAttempt + 1 >= maxAttempts
          )
            throw error;
          await retryDelay(transactionAttempt);
        }
      }
      throw new Error("FEATURE_186_TRANSACTION_RETRY_EXHAUSTED");
    },
  };
}

export const defaultJobControlPlaneRepository = buildDefaultRepository();

export type Spec224GoalExecutionStart = {
  outcome: "STARTED" | "ALREADY_STARTED";
  runId: string;
  approvalRef: string;
  eventIdempotencyKey: string;
};

export type Spec224GoalExecutionStartResult = Spec224GoalExecutionStart | {
  outcome: "DENIED";
  reason: string;
};

/**
 * Owner-scoped Goal runs use the exact approved Goal Grant and held budget as
 * their start authority. Platform Engineering runs continue through the
 * stronger source-attestation/recovery-grant admission path.
 */
export async function commitSpec224GoalDelegatedExecutionStart(
  input: { tenantId: string; requestedByUserId: number; lease: LeaseContext },
  repository: JobControlPlaneRepository = defaultJobControlPlaneRepository,
): Promise<Spec224GoalExecutionStartResult> {
  return repository.transaction(async repo => {
    const job = await repo.findJobForUpdate?.(input.lease.jobId);
    if (!job || job.tenantId !== input.tenantId || job.requestedByUserId !== input.requestedByUserId ||
      job.status !== "running" ||
      job.fencingVersion !== input.lease.fencingVersion)
      return { outcome: "DENIED", reason: "SPEC224_GOAL_START_JOB_FENCE_INVALID" };

    const inputJson = job.inputJson as Record<string, any> | null;
    const progressJson = job.progressJson as Record<string, any> | null;
    const run = (progressJson?.spec224 ?? inputJson?.spec224Run) as Record<string, any> | null;
    const metadata = run?.metadata as Record<string, any> | null;
    const execution = metadata?.spec224Execution as Record<string, any> | null;
    const manifest = inputJson?.manifest as Record<string, any> | null;
    const binding = (progressJson?.spec224Authorization as Record<string, any> | null)?.binding ??
      (manifest?.policyBinding as Record<string, any> | null);
    const attempt = await repo.findAttemptDetails?.(job.id, job.attempt);
    const sourceSha = typeof run?.baseRevision === "string" ? /^git:([a-f0-9]{40}|[a-f0-9]{64})$/i.exec(run.baseRevision)?.[1] : null;
    const actions: Record<string, string> = {
      DISCOVERY: "discover", PLANNING: "plan", PLAN_VERIFY: "verify", IMPLEMENT: "implement",
      BUILD: "build", TEST: "test", DEBUG_REPAIR: "repair", REVIEW: "review",
      FIX_REVIEW_FINDINGS: "repair", VERIFY: "verify", REGRESSION: "test", FINAL_VERIFY: "verify",
    };
    const action = typeof run?.state === "string" ? actions[run.state] : undefined;
    if (!attempt || attempt.id !== input.lease.attemptId || !run || !execution || execution.platformScope !== false ||
      !run.runId || !run.goalId || run.tenantId !== input.tenantId || Number(run.actorId) !== input.requestedByUserId ||
      run.workerJobId !== job.id || !sourceSha || !action || !Array.isArray(execution.allowedWriteSet) ||
      !Array.isArray(manifest?.requestedCapabilities) || !binding || binding.workspaceRef !== run.workspaceId ||
      !binding.approvalRef || !binding.runnerId || !binding.runnerSessionId || !binding.capabilitySnapshotId ||
      !binding.capabilitySnapshotRevision || !binding.authorizationGrantRef || !binding.deadline ||
      !repo.assertRunnerAuthorizationBinding || !repo.assertSpec224ReleaseAuthority)
      return { outcome: "DENIED", reason: "SPEC224_GOAL_START_BINDING_INVALID" };

    const now = new Date();
    // `attempt.runnerId` identifies the worker_jobs consumer holding this
    // lease; it is not the downstream SmartAIHub Runner selected by the Goal.
    // Bind the target Runner through the live authorization snapshot below.
    if (Date.parse(binding.deadline) <= now.getTime() ||
      !(await repo.assertRunnerAuthorizationBinding({ tenantId: input.tenantId, runnerId: binding.runnerId,
        runnerSessionId: binding.runnerSessionId, capabilitySnapshotId: binding.capabilitySnapshotId,
        capabilitySnapshotRevision: binding.capabilitySnapshotRevision, now, requireOnline: true })))
      return { outcome: "DENIED", reason: "SPEC224_GOAL_START_RUNNER_BINDING_INVALID" };

    const economicsMode = binding.economicsMode === "provider_managed" ? "provider_managed" : "tenant_budget";
    if (economicsMode === "provider_managed")
      return { outcome: "DENIED", reason: "SPEC224_GOAL_START_ECONOMICS_MODE_INVALID" };
    const goal = {
      goalId: run.goalId,
      provider: manifest.provider,
      workspaceId: run.workspaceId,
      repositoryRef: run.repositoryRef,
      sourceSha,
      action,
      changedPaths: [],
      allowedWriteSet: execution.allowedWriteSet as string[],
      requiredCapabilities: manifest.requestedCapabilities as string[],
      economicsMode,
      platformScope: false,
    };
    const authorityValid = await repo.assertSpec224ReleaseAuthority({
      tenantId: input.tenantId, actorId: input.requestedByUserId, jobId: job.id, attemptId: attempt.id,
      approvalRef: binding.approvalRef, economicsMode,
      holdRef: binding.budgetReservationRef, amount: binding.budgetCapMinorUnits,
      currency: binding.currency, now, deadline: binding.deadline, goal,
    });
    if (!authorityValid)
      return { outcome: "DENIED", reason: "SPEC224_GOAL_GRANT_OR_BUDGET_NOT_ACTIVE" };

    const eventIdempotencyKey = `spec224:goal-start:${createHash("sha256").update(`${run.runId}:${attempt.id}`).digest("hex")}`;
    const prior = await repo.findEventByIdempotency(job.id, eventIdempotencyKey);
    const expectedPayload = {
      schemaVersion: "spec224.goal-execution-start.v1",
      tenantId: input.tenantId,
      actorId: input.requestedByUserId,
      runId: run.runId,
      workerJobId: job.id,
      attemptId: attempt.id,
      attempt: job.attempt,
      workerJobFencingVersion: input.lease.fencingVersion,
      approvalRef: binding.approvalRef,
      runnerId: binding.runnerId,
      runnerSessionId: binding.runnerSessionId,
      capabilitySnapshotId: binding.capabilitySnapshotId,
      capabilitySnapshotRevision: binding.capabilitySnapshotRevision,
      // Lifecycle events are recursively redacted by appendJobEvent. Store a
      // stable digest so dispatch can verify the exact grant without persisting
      // the protected authorization reference in event history.
      grantRefDigest: createHash("sha256").update(binding.authorizationGrantRef).digest("hex"),
      workspaceId: run.workspaceId,
      sourceSha,
      startedAt: now.toISOString(),
    };
    if (prior) {
      const payload = prior.payloadJson ?? {};
      const expectedStablePayload = { ...expectedPayload };
      const priorStablePayload = { ...payload };
      delete expectedStablePayload.startedAt;
      delete priorStablePayload.startedAt;
      if (prior.eventType !== "SPEC224_GOAL_EXECUTION_STARTED" ||
        typeof payload.startedAt !== "string" ||
        !isDeepStrictEqual(priorStablePayload, expectedStablePayload))
        return { outcome: "DENIED", reason: "SPEC224_GOAL_START_EVENT_CONFLICT" };
      return { outcome: "ALREADY_STARTED", runId: run.runId, approvalRef: binding.approvalRef, eventIdempotencyKey };
    }
    await repo.insertEvent({ workerJobId: job.id, eventType: "SPEC224_GOAL_EXECUTION_STARTED",
      eventIdempotencyKey, attemptId: attempt.id, payloadJson: expectedPayload });
    return { outcome: "STARTED", runId: run.runId, approvalRef: binding.approvalRef, eventIdempotencyKey };
  });
}

export async function hasSpec224GoalDelegatedExecutionStart(input: {
  command: Pick<RunnerJobCommand, "jobId" | "attempt" | "fencingToken" | "tenantId" | "userId" | "runnerId" | "runnerSessionId" | "capabilitySnapshotId" | "capabilitySnapshotRevision" | "idempotencyKey" | "workspaceRef" | "authorizationGrantRef">;
  repository?: JobControlPlaneRepository;
}): Promise<boolean> {
  const repository = input.repository ?? defaultJobControlPlaneRepository;
  return repository.transaction(async repo => {
    const event = await repo.findEventByIdempotency(input.command.jobId, input.command.idempotencyKey);
    const payload = event?.payloadJson ?? {};
    return event?.eventType === "SPEC224_GOAL_EXECUTION_STARTED" &&
      payload.schemaVersion === "spec224.goal-execution-start.v1" &&
      payload.workerJobId === input.command.jobId && payload.attempt === input.command.attempt &&
      payload.workerJobFencingVersion === input.command.fencingToken && payload.tenantId === input.command.tenantId &&
      payload.actorId === input.command.userId && payload.runnerId === input.command.runnerId &&
      payload.runnerSessionId === input.command.runnerSessionId &&
      payload.capabilitySnapshotId === input.command.capabilitySnapshotId &&
      payload.capabilitySnapshotRevision === input.command.capabilitySnapshotRevision &&
      payload.grantRefDigest === createHash("sha256").update(input.command.authorizationGrantRef).digest("hex") &&
      payload.workspaceId === input.command.workspaceRef && typeof payload.approvalRef === "string" &&
      payload.approvalRef.length > 0 && typeof payload.sourceSha === "string";
  });
}

function omitUndefinedEventValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitUndefinedEventValues);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => [key, omitUndefinedEventValues(child)])
  );
}

export async function appendJobEvent(
  query: any,
  input: {
    workerJobId: string;
    eventType: string;
    attemptId?: string;
    payloadJson?: Record<string, unknown>;
    eventIdempotencyKey: string;
  }
): Promise<void> {
  if (
    !input.eventType ||
    input.eventType.length > 100 ||
    !input.eventIdempotencyKey ||
    input.eventIdempotencyKey.length > 200
  ) {
    throw new JobControlPlaneError(
      "JOB_EVENT_INVALID",
      "Lifecycle event identity is invalid"
    );
  }
  const safePayload = omitUndefinedEventValues(
    input.payloadJson ?? {}
  ) as Record<string, unknown>;
  validateBoundedPayload(safePayload, "event.payload");
  await query.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${input.workerJobId}))`
  );
  const existingRows = await query.execute(sql`
    SELECT "eventType"
    FROM "worker_job_events"
    WHERE "workerJobId" = ${input.workerJobId}
      AND "eventIdempotencyKey" = ${input.eventIdempotencyKey}
    LIMIT 1
  `);
  const existingEventType = existingRows[0]?.eventType;
  if (existingEventType) {
    if (existingEventType !== input.eventType) {
      throw new JobControlPlaneError(
        "JOB_EVENT_IDEMPOTENCY_CONFLICT",
        "Event key was already used for another event type"
      );
    }
    return;
  }
  const sequenceRows = await query.execute(sql`
    SELECT COALESCE(MAX("eventSequence"), 0) + 1 AS "nextSequence"
    FROM "worker_job_events"
    WHERE "workerJobId" = ${input.workerJobId}
  `);
  const eventSequence = Number(sequenceRows[0]?.nextSequence ?? 1);
  await query.insert(workerJobEvents).values({
    workerJobId: input.workerJobId,
    eventType: input.eventType,
    eventSequence,
    attemptId: input.attemptId ?? null,
    eventIdempotencyKey: input.eventIdempotencyKey,
    payloadJson: redactJobPayload(safePayload) as Record<string, unknown>,
  });
}

/**
 * Transaction port for feature-owned workflows that must create a canonical
 * job atomically with their own plan/checkpoint records. The caller supplies
 * the existing transaction; this port still owns canonical job defaults,
 * definition hashing, initial lifecycle events, and the dispatch outbox.
 */
export async function createCanonicalJobInTransaction(input: {
  query: any;
  definition: JobDefinition;
  options?: CreateJobOptions;
  createdPayload?: Record<string, unknown>;
  queuedPayload?: Record<string, unknown>;
  /**
   * Transfer approval preflights admission before taking its source-user
   * fence. This preserves the repository-wide global/class -> tenant -> user
   * lock order; all other callers use the default in-port check.
   */
  admissionAlreadyChecked?: boolean;
}): Promise<JobRef> {
  const normalizedDefinitionBase =
    input.definition.idempotencyKey !== undefined || input.definition.activeDedupeKey !== undefined
      ? {
          ...input.definition,
          ...(input.definition.idempotencyKey !== undefined
            ? { idempotencyKey: normalizeIdempotencyKey(input.definition.idempotencyKey) }
            : {}),
          ...(input.definition.activeDedupeKey !== undefined
            ? { activeDedupeKey: normalizeActiveDedupeKey(input.definition.activeDedupeKey) }
            : {}),
        }
      : input.definition;
  const safeRetryPolicy = withSafeWorkerJobDeadline({
    jobType: normalizedDefinitionBase.jobType,
    contractVersion: normalizedDefinitionBase.contractVersion,
    tenantId: normalizedDefinitionBase.tenantId,
    requestedByUserId: normalizedDefinitionBase.requestedByUserId,
    runtimeType: input.options?.runtimeType ?? "node_job_worker",
    executionClass: normalizedDefinitionBase.executionClass,
    inputJson: normalizedDefinitionBase.input,
    retryPolicyJson: normalizedDefinitionBase.retryPolicy,
  }).retryPolicyJson;
  const normalizedDefinition = { ...normalizedDefinitionBase, retryPolicy: safeRetryPolicy as JobDefinition["retryPolicy"] };
  validateJobDefinition(normalizedDefinition);
  const definitionHash = computeJobDefinitionHash(normalizedDefinition);
  if (normalizedDefinition.activeDedupeKey) {
    await input.query.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-active-dedupe:${normalizedDefinition.tenantId}:${normalizedDefinition.activeDedupeKey}`}, 0))`
    );
    const [active] = await input.query
      .select({ id: workerJobs.id })
      .from(workerJobs)
      .where(and(
        eq(workerJobs.tenantId, normalizedDefinition.tenantId),
        eq(workerJobs.activeDedupeKey, normalizedDefinition.activeDedupeKey),
        inArray(workerJobs.status, [
          "pending", "queued", "leased", "claimed", "preparing", "running",
          "waiting_external", "retry_scheduled", "uploading", "publishing", "indexing",
        ] as any),
      ))
      .limit(1);
    if (active) return { jobId: active.id, created: false };
  }
  const jobId = input.options?.canonicalJobId ?? randomUUID();
  if (!/^[a-zA-Z0-9_-]{1,36}$/.test(jobId)) {
    throw new JobControlPlaneError(
      "JOB_ID_INVALID",
      "Canonical job ID is invalid"
    );
  }
  const [collision] = await input.query
    .select({ id: workerJobs.id })
    .from(workerJobs)
    .where(eq(workerJobs.id, jobId))
    .limit(1);
  if (collision)
    throw new JobControlPlaneError(
      "JOB_ID_CONFLICT",
      "Canonical job ID is already bound to another job"
    );

  if (!input.admissionAlreadyChecked) {
    await enforceCanonicalJobAdmissionInTransaction(input.query, {
      tenantId: normalizedDefinition.tenantId,
      executionClass: normalizedDefinition.executionClass,
      admissionMode: input.options?.admissionMode,
    });
  }
  if (normalizedDefinition.requestedByUserId !== undefined) {
    await assertNoActiveTenantTransferInTransaction(input.query, {
      tenantId: normalizedDefinition.tenantId,
      userId: normalizedDefinition.requestedByUserId,
    });
  }

  const now = new Date();
  const [row] = await input.query
    .insert(workerJobs)
    .values({
      id: jobId,
      tenantId: normalizedDefinition.tenantId,
      requestedByUserId: normalizedDefinition.requestedByUserId ?? null,
      requestedBySystemComponent:
        input.options?.requestedBySystemComponent ?? null,
      workerId: input.options?.workerId ?? null,
      runtimeType: input.options?.runtimeType ?? "node_job_worker",
      jobType: normalizedDefinition.jobType,
      executionClass: normalizedDefinition.executionClass,
      contractVersion: normalizedDefinition.contractVersion,
      status: input.options?.deferredAdmission ? "pending" : "queued",
      priority: normalizedDefinition.priority ?? 0,
      capabilityRequirementsJson:
        normalizedDefinition.requiredCapabilities ?? {},
      threadId: typeof normalizedDefinition.input?.chatThreadId === "string"
        ? normalizedDefinition.input.chatThreadId
        : null,
      inputJson: normalizedDefinition.input,
      retryPolicyJson: normalizedDefinition.retryPolicy,
      timeoutPolicyJson: normalizedDefinition.timeoutPolicy,
      timeoutSeconds: Math.ceil(
        normalizedDefinition.timeoutPolicy.hardTimeoutMs / 1000
      ),
      idempotencyKey: normalizedDefinition.idempotencyKey ?? null,
      activeDedupeKey: normalizedDefinition.activeDedupeKey ?? null,
      definitionHash,
      attempt: 1,
      maxAttempts: normalizedDefinition.retryPolicy.maxAttempts,
      progressJson: {},
      fencingVersion: 0,
      operatorReviewRequired: false,
      scheduledAt: normalizedDefinition.scheduledAt
        ? new Date(normalizedDefinition.scheduledAt)
        : null,
      createdAt: now,
    })
    .returning({ id: workerJobs.id });
  if (!row)
    throw new JobControlPlaneError(
      "JOB_CREATE_FAILED",
      "Canonical job could not be created"
    );

  await appendJobEvent(input.query, {
    workerJobId: row.id,
    eventType: "CREATED",
    eventIdempotencyKey: `created:${row.id}`,
    payloadJson: input.createdPayload,
  });
  if (!input.options?.deferredAdmission) {
    await appendJobEvent(input.query, {
      workerJobId: row.id,
      eventType: "QUEUED",
      eventIdempotencyKey: `queued:${row.id}`,
      payloadJson: input.queuedPayload,
    });
    await appendJobEvent(input.query, {
      workerJobId: row.id,
      eventType: "DISPATCH_REQUESTED",
      eventIdempotencyKey: `dispatch-requested:${row.id}:1`,
      payloadJson: { attempt: 1 },
    });
    await input.query.insert(workerJobOutbox).values({
    workerJobId: row.id,
    envelopeVersion: normalizedDefinition.contractVersion,
    envelopeJson: {
      jobId: row.id,
      businessAttempt: 1,
      contractVersion: normalizedDefinition.contractVersion,
      dedupeKey: `job:${row.id}:attempt:1`,
    },
    dedupeKey: `job:${row.id}:attempt:1`,
    nextAttemptAt: normalizedDefinition.scheduledAt
      ? new Date(normalizedDefinition.scheduledAt)
      : now,
    });
  } else {
    await appendJobEvent(input.query, {
      workerJobId: row.id,
      eventType: "AUTHORIZATION_HOLD_PLACED",
      eventIdempotencyKey: `authorization-hold:${row.id}`,
      payloadJson: { reason: "external_execution_authorization_required" },
    });
  }
  return { jobId: row.id, created: true };
}

/**
 * Feature-specific transaction port for cancelling a queued job while another
 * control-plane operation owns the surrounding PostgreSQL transaction. This
 * keeps transfer approval from reimplementing lifecycle cancellation or
 * mutating worker_jobs directly. It intentionally accepts only queueable
 * states; active work must be handled by the ordinary fenced cancel command.
 */
export async function cancelQueuedJobInTransaction(input: {
  query: any;
  jobId: string;
  reason: string;
  actionId: string;
  actorId?: number;
  scope?: JobMutationScope;
  requireUnclaimed?: boolean;
}): Promise<"cancelled" | "ignored"> {
  validateActionId(input.actionId);
  const safeReason = sanitizeJobErrorMessage(
    input.reason,
    2000,
    "cancelled_by_request"
  );
  const [job] = await input.query
    .select()
    .from(workerJobs)
    .where(eq(workerJobs.id, input.jobId))
    .for("update")
    .limit(1);
  assertJobMutationScope(job ?? null, input.scope);
  if (!job)
    throw new JobControlPlaneError("JOB_NOT_FOUND", "Job was not found");
  if (job.status === "cancelled") return "ignored";
  if (input.requireUnclaimed) {
    const [attempt] = await input.query
      .select({ runnerId: workerJobAttempts.runnerId, leaseTokenHash: workerJobAttempts.leaseTokenHash,
        leaseExpiresAt: workerJobAttempts.leaseExpiresAt, startedAt: workerJobAttempts.startedAt })
      .from(workerJobAttempts)
      .where(and(eq(workerJobAttempts.workerJobId, job.id), eq(workerJobAttempts.attempt, job.attempt)))
      .for("update")
      .limit(1);
    if (job.workerId || job.leaseOwnerToken || job.leaseExpiresAt || job.startedAt
      || attempt?.runnerId || attempt?.leaseTokenHash || attempt?.leaseExpiresAt || attempt?.startedAt) {
      throw new JobControlPlaneError(
        "ACTIVE_JOB_BLOCKED",
        "Worker assignment or execution evidence prevents queued-job recovery"
      );
    }
  }
  if (["succeeded", "failed", "expired"].includes(job.status)) {
    throw new JobControlPlaneError(
      "JOB_STATE_CONFLICT",
      "Job cannot be cancelled in its current state"
    );
  }
  if (!["pending", "queued", "retry_scheduled"].includes(job.status)) {
    throw new JobControlPlaneError(
      "ACTIVE_JOB_BLOCKED",
      "Active canonical work must finish before it can be cancelled"
    );
  }

  const [existing] = await input.query
    .select()
    .from(workerJobActions)
    .where(eq(workerJobActions.actionId, input.actionId))
    .limit(1);
  if (
    existing &&
    (existing.workerJobId !== job.id ||
      existing.command !== "cancel" ||
      existing.reason !== safeReason.slice(0, 500))
  ) {
    throw new JobControlPlaneError(
      "IDEMPOTENCY_CONFLICT",
      "Action key was already used for another command or target"
    );
  }
  if (
    existing &&
    (existing.outcomeJson as Record<string, unknown>)?.accepted === true
  )
    return "ignored";
  if (!existing) {
    await input.query
      .insert(workerJobActions)
      .values({
        id: randomUUID(),
        actionId: input.actionId,
        workerJobId: job.id,
        command: "cancel",
        actorId: input.actorId ?? null,
        reason: safeReason.slice(0, 500),
        expectedStatus: job.status,
        expectedAttempt: job.attempt,
        expectedFencingVersion: job.fencingVersion,
        authorizationScope:
          input.scope?.authorizationScope ?? "feature-189-transfer",
        outcomeJson: {},
      })
      .onConflictDoNothing();
  }
  const [winner] = await input.query
    .select()
    .from(workerJobActions)
    .where(eq(workerJobActions.actionId, input.actionId))
    .limit(1);
  if (
    !winner ||
    winner.workerJobId !== job.id ||
    winner.command !== "cancel" ||
    winner.reason !== safeReason.slice(0, 500)
  ) {
    throw new JobControlPlaneError(
      "IDEMPOTENCY_CONFLICT",
      "Action key was already used for another command or target"
    );
  }

  const now = new Date();
  const updated = await input.query
    .update(workerJobs)
    .set({
      status: "cancelled",
      statusReason: safeReason,
      leaseOwnerToken: null,
      leaseExpiresAt: null,
      finishedAt: now,
    })
    .where(
      and(
        eq(workerJobs.id, job.id),
        eq(workerJobs.status, job.status),
        eq(workerJobs.attempt, job.attempt),
        eq(workerJobs.fencingVersion, job.fencingVersion)
      )
    )
    .returning({ id: workerJobs.id });
  if (updated.length === 0)
    throw new JobControlPlaneError(
      "JOB_STATE_CONFLICT",
      "Job changed while cancelling"
    );
  await input.query
    .update(workerJobOutbox)
    .set({
      cancelledAt: now,
      failedReason: `cancelled:${safeReason}`,
      publisherLeaseTokenHash: null,
      publisherLeaseExpiresAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(workerJobOutbox.workerJobId, job.id),
        isNull(workerJobOutbox.publishedAt),
        isNull(workerJobOutbox.cancelledAt)
      )
    );
  const [attempt] = await input.query
    .select({ id: workerJobAttempts.id })
    .from(workerJobAttempts)
    .where(
      and(
        eq(workerJobAttempts.workerJobId, job.id),
        eq(workerJobAttempts.attempt, job.attempt)
      )
    )
    .limit(1);
  if (attempt)
    await input.query
      .update(workerJobAttempts)
      .set({
        finishedAt: now,
        terminalClass: "cancelled",
        recoveryReason: safeReason.slice(0, 500),
      })
      .where(eq(workerJobAttempts.id, attempt.id));
  const keyPrefix = `operator:${input.actionId}`;
  await appendJobEvent(input.query, {
    workerJobId: job.id,
    eventType: "OPERATOR_ACTION",
    attemptId: attempt?.id,
    eventIdempotencyKey: `${keyPrefix}:action`,
    payloadJson: {
      action: "cancel",
      reason: safeReason.slice(0, 500),
      actorId: input.actorId,
      targetAttempt: job.attempt,
      targetStatus: job.status,
    },
  });
  await appendJobEvent(input.query, {
    workerJobId: job.id,
    eventType: "CANCEL_REQUESTED",
    attemptId: attempt?.id,
    eventIdempotencyKey: `${keyPrefix}:requested`,
    payloadJson: {
      reason: safeReason.slice(0, 500),
      actionId: input.actionId,
      actorId: input.actorId,
    },
  });
  await appendJobEvent(input.query, {
    workerJobId: job.id,
    eventType: "CANCELLED",
    attemptId: attempt?.id,
    eventIdempotencyKey: `${keyPrefix}:cancelled`,
    payloadJson: {
      reason: safeReason.slice(0, 500),
      actionId: input.actionId,
      actorId: input.actorId,
    },
  });
  await input.query
    .update(workerJobActions)
    .set({
      outcomeJson: { accepted: true, phase: "cancelled", jobId: job.id },
      effectiveAt: now,
    })
    .where(eq(workerJobActions.id, winner.id));
  return "cancelled";
}

/**
 * Feature-specific transaction port for resuming a transfer that was
 * deliberately paused behind an operator-review gate. The caller owns the
 * surrounding transaction/action record; this port owns the canonical job
 * transition, outbox settlement, and lifecycle evidence.
 */
export async function resumeReviewGatedJobInTransaction(input: {
  query: any;
  jobId: string;
  reason: string;
  actionId: string;
  expectedJobType?: string;
  scope?: JobMutationScope;
}): Promise<{ jobId: string; attempt: number; created: boolean }> {
  validateActionId(input.actionId);
  const safeReason = sanitizeJobErrorMessage(
    input.reason,
    500,
    "authorized_resume"
  );
  const [job] = await input.query
    .select()
    .from(workerJobs)
    .where(eq(workerJobs.id, input.jobId))
    .for("update")
    .limit(1);
  assertJobMutationScope(job ?? null, input.scope);
  if (!job)
    throw new JobControlPlaneError("JOB_NOT_FOUND", "Job was not found");
  if (input.expectedJobType && job.jobType !== input.expectedJobType) {
    throw new JobControlPlaneError(
      "JOB_STATE_CONFLICT",
      "Job type cannot be resumed by this command"
    );
  }
  if (job.status !== "retry_scheduled" || !job.operatorReviewRequired) {
    throw new JobControlPlaneError(
      "OPERATOR_REVIEW_REQUIRED",
      "Only a review-gated retry-scheduled job can be resumed"
    );
  }

  const now = new Date();
  const updated = await input.query
    .update(workerJobs)
    .set({
      status: "queued",
      nextRetryAt: null,
      operatorReviewRequired: false,
      operatorReviewReason: null,
      statusReason: `resumed:${input.actionId}`,
    })
    .where(
      and(
        eq(workerJobs.id, job.id),
        eq(workerJobs.status, "retry_scheduled"),
        eq(workerJobs.attempt, job.attempt),
        eq(workerJobs.fencingVersion, job.fencingVersion)
      )
    )
    .returning({ id: workerJobs.id });
  if (updated.length === 0)
    throw new JobControlPlaneError(
      "JOB_STATE_CONFLICT",
      "Job changed while resuming"
    );

  const [pendingOutbox] = await input.query
    .select({ id: workerJobOutbox.id })
    .from(workerJobOutbox)
    .where(
      and(
        eq(workerJobOutbox.workerJobId, job.id),
        isNull(workerJobOutbox.publishedAt),
        isNull(workerJobOutbox.cancelledAt)
      )
    )
    .orderBy(sql`${workerJobOutbox.createdAt} DESC`)
    .limit(1);
  if (pendingOutbox) {
    await input.query
      .update(workerJobOutbox)
      .set({
        nextAttemptAt: now,
        failedReason: null,
        operatorReviewReason: null,
        quarantinedAt: null,
        publisherLeaseTokenHash: null,
        publisherLeaseExpiresAt: null,
        updatedAt: now,
      })
      .where(eq(workerJobOutbox.id, pendingOutbox.id));
  } else {
    await input.query
      .insert(workerJobOutbox)
      .values({
        workerJobId: job.id,
        envelopeVersion: job.contractVersion,
        envelopeJson: {
          jobId: job.id,
          businessAttempt: job.attempt,
          contractVersion: job.contractVersion,
          reason: "authorized_resume",
          actionId: input.actionId,
        },
        dedupeKey: `job:${job.id}:attempt:${job.attempt}:resume:${input.actionId}`,
        nextAttemptAt: now,
      })
      .onConflictDoNothing();
  }

  const [attempt] = await input.query
    .select({ id: workerJobAttempts.id })
    .from(workerJobAttempts)
    .where(
      and(
        eq(workerJobAttempts.workerJobId, job.id),
        eq(workerJobAttempts.attempt, job.attempt)
      )
    )
    .limit(1);
  await appendJobEvent(input.query, {
    workerJobId: job.id,
    eventType: "RECOVERED",
    attemptId: attempt?.id,
    eventIdempotencyKey: `authorized-resume:${input.actionId}`,
    payloadJson: { actionId: input.actionId, reason: safeReason },
  });
  await appendJobEvent(input.query, {
    workerJobId: job.id,
    eventType: "DISPATCH_REQUESTED",
    attemptId: attempt?.id,
    eventIdempotencyKey: `dispatch-requested:authorized-resume:${input.actionId}`,
    payloadJson: {
      attempt: job.attempt,
      reason: safeReason,
      actionId: input.actionId,
    },
  });
  return { jobId: job.id, attempt: job.attempt, created: true };
}

async function prepareOperatorAction(
  repo: TxRepo,
  input: {
    actionId: string;
    jobId: string;
    command: "cancel" | "requeue" | "recover_checkpoint" | "recover_review" | "force_fail";
    reason: string;
    actorId?: number;
    authorizationScope?: string;
    job: WorkerJob;
  }
): Promise<boolean> {
  validateActionId(input.actionId);
  const normalizedReason = sanitizeJobErrorMessage(
    input.reason,
    500,
    "unspecified"
  );
  const existing = await repo.findAction(input.actionId);
  if (existing) {
    if (
      existing.workerJobId !== input.jobId ||
      existing.command !== input.command ||
      existing.reason !== normalizedReason
    ) {
      throw new JobControlPlaneError(
        "IDEMPOTENCY_CONFLICT",
        "Action key was already used for another command or target"
      );
    }
    return false;
  }
  await repo.insertAction({
    id: randomUUID(),
    actionId: input.actionId,
    workerJobId: input.jobId,
    command: input.command,
    actorId: input.actorId ?? null,
    reason: normalizedReason,
    expectedStatus: input.job.status,
    expectedAttempt: input.job.attempt,
    expectedFencingVersion: input.job.fencingVersion,
    authorizationScope:
      input.authorizationScope ?? "job-control-plane.internal",
    outcomeJson: {},
  });
  // A concurrent transaction may have won the unique action key race.
  const inserted = await repo.findAction(input.actionId);
  if (
    inserted &&
    (inserted.workerJobId !== input.jobId ||
      inserted.command !== input.command ||
      inserted.reason !== normalizedReason)
  ) {
    throw new JobControlPlaneError(
      "IDEMPOTENCY_CONFLICT",
      "Action key was already used for another command or target"
    );
  }
  return true;
}

async function finishOperatorAction(
  repo: TxRepo,
  actionId: string,
  outcome: Record<string, unknown>
): Promise<void> {
  validateActionId(actionId);
  await repo.updateAction(actionId, {
    outcomeJson: redactJobPayload(outcome) as Record<string, unknown>,
    effectiveAt: new Date(),
  });
}

export type RecordJobCallbackResult = {
  disposition: "accepted" | "rejected" | "duplicate";
  callbackIdempotencyKey: string;
  originalDisposition?: "accepted" | "rejected";
};

const TERMINAL_CALLBACK_JOB_STATES = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "expired",
]);

function callbackReplayWindowMs(): number {
  const configured = Number(
    process.env.FEATURE_186_CALLBACK_REPLAY_WINDOW_SECONDS
  );
  const seconds = Number.isFinite(configured)
    ? Math.max(30, Math.min(configured, 86_400))
    : 900;
  return seconds * 1000;
}

/**
 * Persist callback evidence after the adapter has authenticated the request.
 * This function deliberately only records/reconciles evidence; it never
 * claims or completes a job from provider input.
 */
export async function recordAuthenticatedJobCallback(
  input: AuthenticatedJobCallback,
  repository: JobControlPlaneRepository = defaultJobControlPlaneRepository
): Promise<RecordJobCallbackResult> {
  if (!input.signatureVerified)
    throw new JobControlPlaneError(
      "CALLBACK_REJECTED",
      "Callback signature was not verified"
    );
  if (!input.adapterNamespace || input.adapterNamespace.length > 120)
    throw new JobControlPlaneError(
      "CALLBACK_INVALID",
      "Callback adapter namespace is invalid"
    );
  if (
    input.businessAttempt !== undefined &&
    (!Number.isSafeInteger(input.businessAttempt) || input.businessAttempt < 1)
  )
    throw new JobControlPlaneError(
      "CALLBACK_INVALID",
      "Callback business attempt is invalid"
    );
  const providerEventId = input.providerEventId?.trim() || undefined;
  const replayKey = input.replayKey?.trim() || undefined;
  const callbackKey = providerEventId || replayKey;
  if (
    !callbackKey ||
    (providerEventId && replayKey) ||
    callbackKey.length > 255
  )
    throw new JobControlPlaneError(
      "CALLBACK_INVALID",
      "Callback requires exactly one bounded provider event or replay key"
    );
  const occurredAt = new Date(input.occurredAt);
  if (!Number.isFinite(occurredAt.getTime()))
    throw new JobControlPlaneError(
      "CALLBACK_INVALID",
      "Callback timestamp is invalid"
    );
  const ageMs = Date.now() - occurredAt.getTime();
  const clockSkewMs = 5 * 60 * 1000;
  if (ageMs > callbackReplayWindowMs() || ageMs < -clockSkewMs) {
    throw new JobControlPlaneError(
      "CALLBACK_REPLAY_WINDOW",
      "Callback timestamp is outside the accepted replay window"
    );
  }
  validateBoundedPayload(input.payload, "callback.payload");

  return repository.transaction(async repo => {
    const duplicate = await repo.findCallback({
      adapterNamespace: input.adapterNamespace,
      ...(providerEventId ? { providerEventId } : { replayKey }),
    });
    if (duplicate)
      return {
        disposition: "duplicate",
        originalDisposition:
          duplicate.disposition === "accepted" ||
          duplicate.disposition === "rejected"
            ? duplicate.disposition
            : undefined,
        callbackIdempotencyKey: `${input.adapterNamespace}:${callbackKey}`,
      };

    const job = input.jobId
      ? await (repo.findJobForUpdate?.(input.jobId) ?? repo.findJob(input.jobId))
      : null;
    const jobTenantCorrelated = Boolean(
      job && (!input.tenantId || job.tenantId === input.tenantId)
    );
    const missingAttemptAfterRetry =
      input.businessAttempt === undefined &&
      job !== null &&
      job.attempt > 1;
    const attemptCorrelated =
      input.businessAttempt === undefined
        ? !missingAttemptAfterRetry
        : job?.attempt === input.businessAttempt;
    const terminalJob = Boolean(
      job && TERMINAL_CALLBACK_JOB_STATES.has(job.status)
    );
    const correlated = jobTenantCorrelated && attemptCorrelated && !terminalJob;
    const callbackCorrelationReason = terminalJob
      ? "job_already_terminal"
      : missingAttemptAfterRetry
        ? "business_attempt_missing_after_retry"
        : undefined;
    const disposition = correlated ? "accepted" : "rejected";
    const inserted = await repo.insertCallback({
      id: randomUUID(),
      adapterNamespace: input.adapterNamespace,
      providerEventId: providerEventId ?? null,
      replayKey: replayKey ?? null,
      tenantId: jobTenantCorrelated ? (job?.tenantId ?? null) : (input.tenantId ?? null),
      workerJobId: jobTenantCorrelated ? (job?.id ?? null) : null,
      signatureVerified: true,
      disposition,
      payloadJson: redactJobPayload({
        ...input.payload,
        ...(input.businessAttempt === undefined
          ? {}
          : { callbackBusinessAttempt: input.businessAttempt }),
        ...(callbackCorrelationReason ? { callbackCorrelationReason } : {}),
      }) as Record<string, unknown>,
      occurredAt,
      observedAt: new Date(),
    });
    if (!inserted) {
      const raced = await repo.findCallback({
        adapterNamespace: input.adapterNamespace,
        ...(providerEventId ? { providerEventId } : { replayKey }),
      });
      return {
        disposition: "duplicate",
        originalDisposition:
          raced?.disposition === "accepted" || raced?.disposition === "rejected"
            ? raced.disposition
            : undefined,
        callbackIdempotencyKey: `${input.adapterNamespace}:${callbackKey}`,
      };
    }
    if (job && jobTenantCorrelated) {
      await repo.insertEvent({
        workerJobId: job.id,
        eventType:
          disposition === "accepted"
            ? "CALLBACK_ACCEPTED"
            : "CALLBACK_REJECTED",
        eventIdempotencyKey: boundedEventKey(
          "callback",
          input.adapterNamespace,
          callbackKey
        ),
        payloadJson: {
          adapterNamespace: input.adapterNamespace,
          disposition,
          ...(input.businessAttempt === undefined
            ? {}
            : { callbackBusinessAttempt: input.businessAttempt }),
          ...(input.businessAttempt !== undefined && !attemptCorrelated
            ? { currentBusinessAttempt: job.attempt }
            : {}),
          ...(callbackCorrelationReason
            ? {
                ...(job ? { currentBusinessAttempt: job.attempt } : {}),
                callbackCorrelationReason,
              }
            : {}),
        },
      });
    }
    return {
      disposition,
      callbackIdempotencyKey: `${input.adapterNamespace}:${callbackKey}`,
    };
  });
}

export type CreateJobOptions = {
  runtimeType?: string;
  workerId?: string | null;
  requestedBySystemComponent?: string | null;
  /** Provider-backed work is accepted durably before a provider slot exists. */
  admissionMode?: "strict" | "durable_queue";
  /** Hold externally executed work until persisted authorization is bound. */
  deferredAdmission?: boolean;
  /**
   * Internal migration hook for domain job records that already have a
   * durable UUID. It is never accepted from the public gateway payload.
   */
  canonicalJobId?: string;
};

export function matchesExistingJobDefinitionAfterAdminDeadlineChange(
  definition: JobDefinition,
  existing: WorkerJob,
): boolean {
  if (existing.definitionHash === computeJobDefinitionHash(definition)) return true;
  const storedDeadlineMs = Number(existing.retryPolicyJson?.deadlineMs);
  if (!Number.isFinite(storedDeadlineMs) || storedDeadlineMs <= 0) return false;
  const retryPolicy = { ...definition.retryPolicy, deadlineMs: storedDeadlineMs };
  const legacyRetryPolicy = { ...retryPolicy };
  delete legacyRetryPolicy.deadlineMode;
  const candidates: JobDefinition[] = [
    { ...definition, retryPolicy },
    { ...definition, retryPolicy: legacyRetryPolicy },
  ];
  return candidates.some(candidate => existing.definitionHash === computeJobDefinitionHash(candidate));
}

export type JobMutationScope = {
  tenantId: string;
  requestedByUserId?: number;
  authorizationScope?: string;
};

const DEFAULT_ADMISSION_LIMITS: Record<
  string,
  { perTenant: number; global: number }
> = {
  short: { perTenant: 8, global: 64 },
  long: { perTenant: 4, global: 32 },
  external: { perTenant: 4, global: 16 },
  cpu: { perTenant: 2, global: 16 },
  gpu: { perTenant: 1, global: 8 },
  scheduled: { perTenant: 2, global: 16 },
};

function admissionLimit(
  executionClass: string,
  scope: "perTenant" | "global"
): number {
  const envName = `FEATURE_186_MAX_CONCURRENT_${scope === "perTenant" ? "PER_TENANT" : "GLOBAL"}_${executionClass.toUpperCase()}`;
  const configured = Number(process.env[envName]);
  if (Number.isInteger(configured) && configured > 0 && configured <= 100_000)
    return configured;
  return (
    DEFAULT_ADMISSION_LIMITS[executionClass]?.[scope] ??
    DEFAULT_ADMISSION_LIMITS.short[scope]
  );
}

async function enforceAdmission(
  repo: TxRepo,
  input: {
    tenantId: string;
    executionClass: string;
    admissionMode?: CreateJobOptions["admissionMode"];
  }
): Promise<void> {
  if (input.admissionMode === "durable_queue") return;
  // Test repositories can omit the database-specific admission methods. The
  // production repository always supplies them, so this remains a contract
  // seam rather than an in-memory source of truth.
  if (
    !repo.lockAdmission ||
    !repo.countActiveJobs ||
    !repo.countActiveJobsGlobal
  )
    return;
  await repo.lockAdmission(input.tenantId, input.executionClass);
  const tenantCount = await repo.countActiveJobs(input);
  const globalCount = await repo.countActiveJobsGlobal(input.executionClass);
  const tenantLimit = admissionLimit(input.executionClass, "perTenant");
  const globalLimit = admissionLimit(input.executionClass, "global");
  if (tenantCount >= tenantLimit || globalCount >= globalLimit) {
    throw new JobControlPlaneError(
      "JOB_ADMISSION_BACKPRESSURE",
      "Job admission capacity is temporarily exhausted",
      {
        executionClass: input.executionClass,
        tenantActive: tenantCount,
        tenantLimit,
        globalActive: globalCount,
        globalLimit,
      }
    );
  }
}

/**
 * The transaction-port variant of admission control. Feature-owned workflows
 * such as tenant transfer approval receive a raw Drizzle transaction rather
 * than the repository facade, so they must use the same database locks and
 * limits as the public create path.
 */
export async function enforceCanonicalJobAdmissionInTransaction(
  query: any,
  input: {
    tenantId: string;
    executionClass: string;
    admissionMode?: CreateJobOptions["admissionMode"];
  }
): Promise<void> {
  if (input.admissionMode === "durable_queue") return;
  await query.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-admission:global:${input.executionClass}`}, 0))`
  );
  await query.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-186-admission:tenant:${input.tenantId}:${input.executionClass}`}, 0))`
  );
  const tenantRows = await query.execute(sql`
    SELECT COUNT(*)::int AS "count"
    FROM "worker_jobs"
    WHERE "tenantId" = ${input.tenantId}
      AND "executionClass" = ${input.executionClass}
      AND "status" IN ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled', 'uploading', 'publishing', 'indexing')
  `);
  const globalRows = await query.execute(sql`
    SELECT COUNT(*)::int AS "count"
    FROM "worker_jobs"
    WHERE "executionClass" = ${input.executionClass}
      AND "status" IN ('pending', 'queued', 'leased', 'claimed', 'preparing', 'running', 'waiting_external', 'retry_scheduled', 'uploading', 'publishing', 'indexing')
  `);
  const tenantActive = Number(tenantRows[0]?.count ?? 0);
  const globalActive = Number(globalRows[0]?.count ?? 0);
  const tenantLimit = admissionLimit(input.executionClass, "perTenant");
  const globalLimit = admissionLimit(input.executionClass, "global");
  if (tenantActive >= tenantLimit || globalActive >= globalLimit) {
    throw new JobControlPlaneError(
      "JOB_ADMISSION_BACKPRESSURE",
      "Job admission capacity is temporarily exhausted",
      {
        executionClass: input.executionClass,
        tenantActive,
        tenantLimit,
        globalActive,
        globalLimit,
      }
    );
  }
}

/**
 * Preserve the same source-user transfer fence when a feature-owned workflow
 * creates a job inside its own transaction. The row lock is intentionally
 * acquired after admission locks; normal Job Control Plane creates use the
 * same order through the repository implementation.
 */
async function assertNoActiveTenantTransferInTransaction(
  query: any,
  input: { tenantId: string; userId: number }
): Promise<void> {
  await query.execute(
    sql`SELECT 1 FROM "users" WHERE "id" = ${input.userId} FOR UPDATE`
  );
  const rows = await query.execute(sql`
    SELECT 1
    FROM "tenant_data_transfer_plans" p
    INNER JOIN "worker_jobs" j ON j."id" = p."operationId"
    WHERE p."tenantId" = ${input.tenantId}
      AND p."sourceUserId" = ${input.userId}
      AND j."status" NOT IN ('succeeded', 'failed', 'cancelled', 'canceled', 'expired')
    LIMIT 1
  `);
  if (rows.length > 0) {
    throw new JobControlPlaneError(
      "TRANSFER_IN_PROGRESS",
      "User has an active tenant transfer"
    );
  }
}

function assertJobMutationScope(
  job: WorkerJob | null,
  scope?: JobMutationScope
): void {
  if (!scope || !job) return;
  if (job.tenantId !== scope.tenantId) {
    throw new JobControlPlaneError(
      "JOB_NOT_FOUND",
      "Job is outside the authorized tenant scope"
    );
  }
  if (
    scope.requestedByUserId !== undefined &&
    job.requestedByUserId !== scope.requestedByUserId
  ) {
    throw new JobControlPlaneError(
      "JOB_NOT_FOUND",
      "Job is outside the authorized actor scope"
    );
  }
}

export type JobControlPlane = ReturnType<typeof createJobControlPlane>;

export type ComputerUseApprovalRequestInput = {
  tenantId: string;
  operationKey: string;
  approvalRequestId: string;
  runnerId: string;
  runnerSessionId: string;
  capabilitySnapshotId: string;
  capabilitySnapshotRevision: string;
  currentCommandId: string;
  actionId: string;
  semanticState: Record<string, unknown>;
  provider?: "codex" | "claude_code";
};

export type ComputerUseApprovalDecisionInput = {
  jobId: string;
  tenantId: string;
  operationKey: string;
  approvalRequestId: string;
  decision: "approved" | "rejected";
  runnerId: string;
  adapter: string;
  actionId: string;
  runnerSessionId: string;
  fencingVersion: number;
  approverId: number;
  schemaVersion?: "spec224.approval-decision.v1";
  deliveryId?: string;
  decisionEpoch?: number;
  payloadDigest?: string;
  capabilitySnapshotId?: string;
  capabilitySnapshotRevision?: string;
  providerRequestId?: string;
  provider?: "codex" | "claude_code";
};

export type Spec224ApprovalDeliveryReceiptInput = {
  jobId: string;
  tenantId: string;
  approvalRequestId: string;
  operationId: string;
  decision: "approved" | "rejected" | "expired" | "cancelled";
  deliveryId: string;
  decisionEpoch: number;
  payloadDigest: string;
  result: "resumed" | "failed" | "duplicate" | "operator_review" | "cancel_requested";
  acknowledged?: boolean;
};

export function createJobControlPlane(
  repository: JobControlPlaneRepository = defaultJobControlPlaneRepository
) {
  return {
    /** Reserve an identity for approval/budget binding without a lease or an
     * outbox delivery. claim() reuses this attempt after authorization. */
    async prepareAuthorizationAttempt(input: { jobId: string; tenantId: string; requestedByUserId: number }): Promise<string> {
      return repository.transaction(async repo => {
        const job = await (repo.findJobForUpdate?.(input.jobId) ?? repo.findJob(input.jobId));
        if (!job || job.tenantId !== input.tenantId || job.requestedByUserId !== input.requestedByUserId)
          throw new JobControlPlaneError("JOB_NOT_FOUND", "Job was not found");
        if (job.jobType !== "external_agent_task")
          throw new JobControlPlaneError("JOB_STATE_CONFLICT", "Only an external task can reserve authorization");
        const existing = await repo.findAttempt(job.id, job.attempt);
        if (existing) return existing.id;
        if (job.status !== "pending")
          throw new JobControlPlaneError("JOB_STATE_CONFLICT", "Only a pending external task can reserve authorization");
        const attemptId = randomUUID();
        await repo.insertAttempt({ id: attemptId, workerJobId: job.id, attempt: job.attempt, leaseGeneration: 0 });
        await repo.insertEvent({ workerJobId: job.id, attemptId, eventType: "AUTHORIZATION_ATTEMPT_RESERVED",
          eventIdempotencyKey: `authorization-attempt:${job.id}:${job.attempt}`, payloadJson: { attempt: job.attempt } });
        return attemptId;
      });
    },
    /** Recover the SAME SPEC-224 job only when it expired before dispatch, or
     * when a proven unlaunched authorization hold was fully released. The
     * fresh attempt remains pending behind a new authorization hold; this
     * method never writes outbox. */
    async resumeUnstartedAuthorizationHold(input: {
      jobId: string;
      runId: string;
      tenantId: string;
      requestedByUserId: number;
    }): Promise<{ attemptId: string; resumed: boolean } | null> {
      return repository.transaction(async repo => {
        const job = await (repo.findJobForUpdate?.(input.jobId) ?? repo.findJob(input.jobId));
        if (!job || job.tenantId !== input.tenantId || job.requestedByUserId !== input.requestedByUserId ||
          job.jobType !== "external_agent_task") return null;
        const run = job.inputJson?.spec224Run as Record<string, unknown> | undefined;
        const projection = job.progressJson?.spec224 as Record<string, unknown> | undefined;
        if (!run || !projection || run.runId !== input.runId || projection.runId !== input.runId ||
          run.tenantId !== input.tenantId || Number(run.actorId) !== input.requestedByUserId ||
          run.workerJobId !== job.id || projection.workerJobId !== job.id) return null;
        if (await repo.findEventByIdempotency(job.id, `authorization-hold-released:${job.id}`)) return null;
        const authorization = job.progressJson?.spec224Authorization as Record<string, unknown> | undefined;
        if (job.status === "pending") {
          const current = await repo.findAttempt(job.id, job.attempt);
          if (!current) return null;
          const binding = authorization?.binding as Record<string, unknown> | undefined;
          if (!binding) {
            if (authorization?.approvalRef || authorization?.budgetReservationRef) return null;
            return { attemptId: current.id, resumed: false };
          }
          const providerManaged = binding.economicsMode === "provider_managed";
          if (job.attempt >= job.maxAttempts || job.startedAt != null || job.heartbeatAt != null ||
            job.leaseOwnerToken != null || job.leaseExpiresAt != null || job.fencingVersion !== 0 ||
            (providerManaged
              ? job.inputJson?.spec224Run?.metadata?.spec224Execution?.platformScope !== true ||
                binding.budgetReservationRef !== undefined || binding.budgetCapMinorUnits !== undefined || binding.currency !== undefined
              : typeof binding.budgetReservationRef !== "string") ||
            await repo.findEventByIdempotency(job.id, `authorization-hold-released:${job.id}`) ||
            await repo.findEventByIdempotency(job.id, `lease:${current.id}`) ||
            await repo.findEventByIdempotency(job.id, `dispatch-requested:${job.id}:${job.attempt}`) ||
            await repo.findOutboxForAttempt(job.id)) return null;
          const releaseEventKey = `release:spec224:authorization-failed:${createHash("sha256").update(`${input.runId}:${current.id}`).digest("hex")}`;
          const released = providerManaged || await repo.hasReleasedAuthorizationHold?.({ tenantId: input.tenantId, jobId: job.id,
            attemptId: current.id, holdId: binding.budgetReservationRef as string, releaseEventKey });
          if (!released) return null;
          const inputJson = { ...job.inputJson };
          const manifest = inputJson.manifest && typeof inputJson.manifest === "object" && !Array.isArray(inputJson.manifest)
            ? { ...inputJson.manifest as Record<string, unknown> } : null;
          if (!manifest || !isDeepStrictEqual(manifest.policyBinding, binding)) return null;
          delete manifest.policyBinding;
          inputJson.manifest = manifest;
          const progressJson = { ...job.progressJson, spec224Authorization: {
            status: providerManaged ? "APPROVAL_REQUIRED" : "BUDGET_REQUIRED",
            recoveryCode: providerManaged ? "PREVIOUS_PROVIDER_ADMISSION_RETRIED" : "PREVIOUS_HOLD_RELEASED", updatedAt: new Date().toISOString(),
          } };
          const nextAttempt = job.attempt + 1;
          const attemptId = randomUUID();
          const updated = await repo.updateJob({ jobId: job.id, expectedStatus: "pending", expectedAttempt: job.attempt,
            expectedFencingVersion: 0, expectedTenantId: input.tenantId, expectedRequestedByUserId: input.requestedByUserId,
            values: { attempt: nextAttempt, statusReason: "spec224_authorization_hold_resumed", inputJson, progressJson } });
          if (!updated) return null;
          await repo.insertAttempt({ id: attemptId, workerJobId: job.id, attempt: nextAttempt, leaseGeneration: 0 });
          await repo.insertEvent({ workerJobId: job.id, attemptId, eventType: "SPEC224_AUTHORIZATION_HOLD_RESUMED",
            eventIdempotencyKey: `spec224-auth-hold-resumed:${job.id}:${job.attempt}:${nextAttempt}`,
            payloadJson: { runId: input.runId, previousAttempt: job.attempt, attempt: nextAttempt, reason: "previous_hold_released_before_dispatch" } });
          return { attemptId, resumed: true };
        }
        if (authorization?.binding || authorization?.approvalRef || authorization?.budgetReservationRef) return null;
        if (job.status !== "expired" || job.errorCode !== "JOB_DEADLINE_EXPIRED" ||
          job.statusReason !== "job_deadline" || job.attempt >= job.maxAttempts ||
          job.startedAt != null || job.heartbeatAt != null || job.leaseOwnerToken != null ||
          job.leaseExpiresAt != null || job.fencingVersion !== 0) return null;
        const previousAttempt = await repo.findAttempt(job.id, job.attempt);
        if (!previousAttempt || await repo.findEventByIdempotency(job.id, `lease:${previousAttempt.id}`) ||
          await repo.findEventByIdempotency(job.id, `dispatch-requested:${job.id}:${job.attempt}`) ||
          await repo.findOutboxForAttempt(job.id)) return null;
        const nextAttempt = job.attempt + 1;
        const attemptId = randomUUID();
        const updated = await repo.updateJob({
          jobId: job.id,
          expectedStatus: "expired",
          expectedAttempt: job.attempt,
          expectedFencingVersion: 0,
          expectedTenantId: input.tenantId,
          expectedRequestedByUserId: input.requestedByUserId,
          allowAuthorizationHoldRecovery: true,
          values: {
            status: "pending",
            statusReason: "spec224_authorization_hold_resumed",
            attempt: nextAttempt,
            nextRetryAt: null,
            errorCode: null,
            errorMessage: null,
            failureReason: null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            heartbeatAt: null,
            finishedAt: null,
          },
        });
        if (!updated) return null;
        await repo.insertAttempt({ id: attemptId, workerJobId: job.id, attempt: nextAttempt, leaseGeneration: 0 });
        await repo.insertEvent({ workerJobId: job.id, attemptId,
          eventType: "SPEC224_AUTHORIZATION_HOLD_RESUMED",
          eventIdempotencyKey: `spec224-auth-hold-resumed:${job.id}:${job.attempt}:${nextAttempt}`,
          payloadJson: { runId: input.runId, previousAttempt: job.attempt, attempt: nextAttempt } });
        return { attemptId, resumed: true };
      });
    },
    async releaseAuthorizationHold(input: { jobId: string; tenantId: string; requestedByUserId: number }): Promise<boolean> {
      return repository.transaction(async repo => {
        const job = await (repo.findJobForUpdate?.(input.jobId) ?? repo.findJob(input.jobId));
        if (!job || job.tenantId !== input.tenantId || job.requestedByUserId !== input.requestedByUserId) return false;
        // The hold release, queue transition and outbox insert commit together.
        // Treat their durable release event as idempotent proof even if a later
        // worker attempt has already leased or settled the job.
        if (await repo.findEventByIdempotency(job.id, `authorization-hold-released:${job.id}`)) return true;
        if (job.status !== "pending" || job.jobType !== "external_agent_task") return false;
        const jobInput = job.inputJson as Record<string, any>;
        const progress = job.progressJson as Record<string, any>;
        const manifest = jobInput.manifest;
        const specRun = jobInput.spec224Run;
        const auth = progress.spec224Authorization;
        const binding = auth?.binding;
        if (!manifest || auth?.status !== "READY_FOR_LIVE" || !binding ||
          !isDeepStrictEqual(manifest.policyBinding, binding) ||
          !specRun || specRun.workerJobId !== job.id || specRun.tenantId !== job.tenantId ||
          Number(specRun.actorId) !== job.requestedByUserId ||
          [binding.runnerId, binding.runnerSessionId, binding.capabilitySnapshotId, binding.capabilitySnapshotRevision,
            binding.authorizationGrantRef, binding.approvalRef, binding.workspaceRef, binding.deadline]
            .some(value => typeof value !== "string" || !value.trim())) return false;
        const economicsMode = binding.economicsMode ?? "tenant_budget";
        if (economicsMode !== "tenant_budget" && economicsMode !== "provider_managed") return false;
        if (economicsMode === "tenant_budget" && specRun.goalId && (typeof binding.budgetReservationRef !== "string" ||
          !Number.isSafeInteger(binding.budgetCapMinorUnits) || typeof binding.currency !== "string")) return false;
        if (economicsMode === "provider_managed" && specRun.metadata?.spec224Execution?.platformScope !== true) return false;
        const deadline = Date.parse(binding.deadline);
        if (!Number.isFinite(deadline) || deadline <= Date.now()) return false;
        const authorized = await repo.assertRunnerAuthorizationBinding?.({
          tenantId: input.tenantId, runnerId: binding.runnerId, runnerSessionId: binding.runnerSessionId,
          capabilitySnapshotId: binding.capabilitySnapshotId, capabilitySnapshotRevision: binding.capabilitySnapshotRevision,
          now: new Date(), requireOnline: Boolean(specRun.goalId),
        });
        if (!authorized) return false;
        const attempt = await repo.findAttempt(job.id, job.attempt);
        const rootId = typeof specRun.runId === "string" ? createHash("sha256").update(`spec224-worker-job:run:${specRun.runId}`).digest("hex").slice(0, 32) : "";
        const root = rootId ? await repo.findJob(rootId) : null;
        const rootManifest = (root?.inputJson as Record<string, any> | undefined)?.manifest;
        const rootRun = (root?.inputJson as Record<string, any> | undefined)?.spec224Run;
        const execution = specRun.metadata?.spec224Execution;
        const sourceSha = typeof specRun.baseRevision === "string" ? /^git:([a-f0-9]{40}|[a-f0-9]{64})$/i.exec(specRun.baseRevision)?.[1] : undefined;
        const actions: Record<string, string> = { DISCOVERY: "discover", PLANNING: "plan", PLAN_VERIFY: "verify", IMPLEMENT: "implement", BUILD: "build", TEST: "test", DEBUG_REPAIR: "repair", REVIEW: "review", FIX_REVIEW_FINDINGS: "repair", VERIFY: "verify", REGRESSION: "test", FINAL_VERIFY: "verify" };
        const goal = root && root.tenantId === input.tenantId && root.requestedByUserId === input.requestedByUserId &&
          rootManifest?.goalId === specRun.goalId && manifest.goalId === specRun.goalId && rootManifest.provider === manifest.provider &&
          rootManifest.runtime === manifest.runtime && rootManifest.planId === manifest.planId &&
          rootManifest.planRevision === manifest.planRevision && isDeepStrictEqual(rootManifest.skillIds, manifest.skillIds) &&
          isDeepStrictEqual(rootManifest.requestedCapabilities, manifest.requestedCapabilities) &&
          rootRun?.runId === specRun.runId && rootRun.repositoryRef === specRun.repositoryRef &&
          rootRun.baseRevision === specRun.baseRevision && rootRun.workspaceId === specRun.workspaceId &&
          isDeepStrictEqual(rootRun.metadata?.spec224Execution, specRun.metadata?.spec224Execution) &&
          rootRun.metadata?.spec224Workspace?.runnerId === binding.runnerId &&
          ["codex", "claude_code", "microsoft_copilot"].includes(manifest.provider) &&
          manifest.workspaceId === specRun.workspaceId && binding.workspaceRef === specRun.workspaceId &&
          typeof specRun.repositoryRef === "string" && sourceSha && actions[specRun.state] &&
          Array.isArray(execution?.allowedWriteSet) && execution.allowedWriteSet.every((p: unknown) => typeof p === "string") &&
          Array.isArray(manifest.requestedCapabilities) && manifest.requestedCapabilities.every((c: unknown) => typeof c === "string")
          ? { goalId: specRun.goalId as string, provider: manifest.provider as "codex" | "claude_code" | "microsoft_copilot", workspaceId: specRun.workspaceId as string,
            repositoryRef: specRun.repositoryRef as string, sourceSha, action: actions[specRun.state],
            changedPaths: [], allowedWriteSet: execution.allowedWriteSet as string[], requiredCapabilities: manifest.requestedCapabilities as string[],
            economicsMode: economicsMode as "tenant_budget" | "provider_managed",
            platformScope: execution.platformScope === true }
          : undefined;
        const platformExecution = execution?.platformScope === true || specRun.metadata?.spec224Workspace?.platformScope === true;
        if (goal && platformExecution) {
          if (!attempt || typeof binding.runnerId !== "string" || typeof binding.executionLeaseId !== "string" || !Number.isSafeInteger(binding.executionLeaseGeneration) ||
            binding.executionLeaseSourceSha !== goal.sourceSha || typeof binding.executionLeaseSourceFingerprint !== "string") return false;
          try {
            await validateSpec224ExecutionLease({
              leaseId: binding.executionLeaseId, fencingGeneration: binding.executionLeaseGeneration as number,
              runnerId: String(binding.runnerId),
              workspaceId: goal.workspaceId, runId: String(specRun.runId), jobId: job.id, attemptId: attempt.id,
              tenantId: input.tenantId, actorId: input.requestedByUserId, sourceSha: goal.sourceSha,
              sourceFingerprint: binding.executionLeaseSourceFingerprint, changedPaths: [],
            });
          } catch { return false; }
        }
        if (!attempt || !repo.assertSpec224ReleaseAuthority || !(await repo.assertSpec224ReleaseAuthority({
          tenantId: input.tenantId, actorId: input.requestedByUserId, jobId: job.id, attemptId: attempt.id,
          approvalRef: binding.approvalRef, economicsMode,
          ...(economicsMode === "tenant_budget" && !goal && typeof binding.budgetCapMinorUnits !== "number" ? {} :
            economicsMode === "provider_managed" ? {} : { holdRef: binding.budgetReservationRef,
              amount: binding.budgetCapMinorUnits, currency: binding.currency }), now: new Date(), deadline: binding.deadline, goal,
        }))) return false;
        const updated = await repo.updateJob({ jobId: job.id, expectedStatus: "pending", expectedTenantId: input.tenantId,
          expectedRequestedByUserId: input.requestedByUserId, values: { status: "queued", statusReason: null, scheduledAt: new Date() } });
        if (!updated) return false;
        await repo.insertEvent({ workerJobId: job.id, eventType: "QUEUED", eventIdempotencyKey: `queued:${job.id}` });
        await repo.insertEvent({ workerJobId: job.id, eventType: "AUTHORIZATION_HOLD_RELEASED",
          eventIdempotencyKey: `authorization-hold-released:${job.id}`, payloadJson: { runnerId: binding.runnerId,
            capabilitySnapshotId: binding.capabilitySnapshotId, approvalRef: binding.approvalRef,
            economicsMode,
            ...(economicsMode === "provider_managed" ? {} : { budgetReservationRef: binding.budgetReservationRef }) } });
        await repo.insertEvent({ workerJobId: job.id, eventType: "DISPATCH_REQUESTED",
          eventIdempotencyKey: `dispatch-requested:${job.id}:${job.attempt}`, payloadJson: { attempt: job.attempt } });
        await repo.insertOutbox({ workerJobId: job.id, envelopeVersion: job.contractVersion,
          envelopeJson: { jobId: job.id, businessAttempt: job.attempt, contractVersion: job.contractVersion,
            dedupeKey: `job:${job.id}:attempt:${job.attempt}` }, dedupeKey: `job:${job.id}:attempt:${job.attempt}`, nextAttemptAt: new Date() });
        return true;
      });
    },
    async getContext(jobId: string, scope?: JobMutationScope) {
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return null;
        assertJobMutationScope(job, scope);
        const inputJson = job.inputJson && typeof job.inputJson === "object" && !Array.isArray(job.inputJson)
          ? job.inputJson as Record<string, unknown>
          : null;
        const progressJson = job.progressJson && typeof job.progressJson === "object" && !Array.isArray(job.progressJson)
          ? job.progressJson as Record<string, unknown>
          : null;
        const spec224Projection = progressJson?.spec224;
        const spec224Input = inputJson?.spec224Run;
        const validSpec224Input = spec224Input && typeof spec224Input === "object" && !Array.isArray(spec224Input)
          ? spec224Input as Record<string, unknown>
          : null;
        const validProjectedRun = spec224Projection && typeof spec224Projection === "object" && !Array.isArray(spec224Projection)
          ? spec224Projection as Record<string, unknown>
          : null;
        const isProjectedRunCandidate = Boolean(
          validProjectedRun &&
          typeof validProjectedRun.runId === "string" && validProjectedRun.runId.trim() &&
          validProjectedRun.tenantId === job.tenantId &&
          Number(validProjectedRun.actorId) === job.requestedByUserId &&
          validProjectedRun.workerJobId === job.id &&
          Number.isSafeInteger(validProjectedRun.projectionVersion) &&
          Number.isSafeInteger(validProjectedRun.fencingVersion)
        );
        const isInputRunCandidate = Boolean(
          validSpec224Input &&
          typeof validSpec224Input.runId === "string" && validSpec224Input.runId.trim() &&
          validSpec224Input.tenantId === job.tenantId &&
          Number(validSpec224Input.actorId) === job.requestedByUserId &&
          validSpec224Input.workerJobId === job.id &&
          Number.isSafeInteger(validSpec224Input.projectionVersion) &&
          Number.isSafeInteger(validSpec224Input.fencingVersion)
        );
        const spec224AdmissionBindingValid = Boolean(
          isProjectedRunCandidate || isInputRunCandidate
        );
        // A stale but otherwise canonical marker is still a protected run and
        // must fail closed; binding validity is exposed separately so it can
        // never be confused with admission evidence.
        const hasSpec224Projection = Boolean(
          validProjectedRun && typeof validProjectedRun.runId === "string" && validProjectedRun.runId.trim()
        );
        const hasSpec224InputMarker = Boolean(
          validSpec224Input && typeof validSpec224Input.runId === "string" && validSpec224Input.runId.trim()
        );
        const requiresSpec224Admission = hasSpec224Projection || hasSpec224InputMarker;
        const projectedMetadata = (validProjectedRun?.metadata ?? validSpec224Input?.metadata) as Record<string, any> | undefined;
        const projectedExecution = projectedMetadata?.spec224Execution as Record<string, unknown> | undefined;
        const projectedWorkspace = projectedMetadata?.spec224Workspace as Record<string, unknown> | undefined;
        const explicitlyOwnerScoped = projectedExecution?.platformScope === false || projectedWorkspace?.platformScope === false;
        const requiresSpec224GoalExecutionStart = requiresSpec224Admission && explicitlyOwnerScoped;
        const requiresSpec224ProtectedExecutionStart = requiresSpec224Admission && !explicitlyOwnerScoped;
        return {
          jobId: job.id,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          jobType: job.jobType,
          executionClass: job.executionClass,
          contractVersion: job.contractVersion,
          input: job.inputJson ?? {},
          instructions: job.instructionsJson ?? {},
          requiredCapabilities: job.capabilityRequirementsJson ?? {},
          attempt: job.attempt,
          maxAttempts: job.maxAttempts,
          createdAt: job.createdAt.toISOString(),
          retryPolicy: job.retryPolicyJson ?? {},
          timeoutSeconds: job.timeoutSeconds,
          timeoutPolicy: job.timeoutPolicyJson ?? {
            softTimeoutMs: 0,
            hardTimeoutMs: job.timeoutSeconds * 1000,
          },
          requiresSpec224Admission,
          requiresSpec224GoalExecutionStart,
          requiresSpec224ProtectedExecutionStart,
          spec224AdmissionBindingValid,
          workerJobFencingVersion: job.fencingVersion,
          statusReason: job.statusReason,
        };
      });
    },

    /** Read the active owner-scoped job for a dedupe scope from the canonical row. */
    async getActiveJobByDedupeKey(input: {
      tenantId: string;
      activeDedupeKey: string;
      requestedByUserId?: number;
    }) {
      const activeDedupeKey = normalizeActiveDedupeKey(input.activeDedupeKey);
      return repository.transaction(async repo => {
        if (!repo.findActiveByDedupeKey) return null;
        const job = await repo.findActiveByDedupeKey(input.tenantId, activeDedupeKey);
        if (
          !job ||
          job.tenantId !== input.tenantId ||
          input.requestedByUserId !== undefined &&
            job.requestedByUserId !== input.requestedByUserId
        ) return null;
        return {
          jobId: job.id,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          jobType: job.jobType,
          status: canonicalizeStoredStatus(job.status),
          input: redactJobPayload(job.inputJson ?? {}) as Record<string, unknown>,
          progress: redactJobPayload(job.progressJson ?? {}) as Record<string, unknown>,
          output: job.outputJson
            ? redactJobPayload(job.outputJson) as Record<string, unknown>
            : null,
          errorCode: job.errorCode ?? null,
          errorMessage: job.errorMessage ?? job.failureReason ?? job.statusReason ?? null,
          createdAt: job.createdAt?.toISOString() ?? new Date(0).toISOString(),
          updatedAt: (job.heartbeatAt ?? job.finishedAt ?? job.startedAt ?? job.createdAt)?.toISOString()
            ?? new Date(0).toISOString(),
        };
      });
    },

    /** Read the durable lifecycle and domain payload projection for an owner-scoped job. */
    async getJobSnapshot(jobId: string, scope?: JobMutationScope) {
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return null;
        assertJobMutationScope(job, scope);
        return {
          jobId: job.id,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          jobType: job.jobType,
          status: canonicalizeStoredStatus(job.status),
          input: redactJobPayload(job.inputJson ?? {}) as Record<string, unknown>,
          progress: redactJobPayload(job.progressJson ?? {}) as Record<string, unknown>,
          output: job.outputJson
            ? redactJobPayload(job.outputJson) as Record<string, unknown>
            : null,
          errorCode: job.errorCode ?? null,
          errorMessage: job.errorMessage ?? job.failureReason ?? job.statusReason ?? null,
          attempt: job.attempt,
          maxAttempts: job.maxAttempts,
          createdAt: job.createdAt?.toISOString() ?? new Date(0).toISOString(),
          updatedAt: (job.heartbeatAt ?? job.finishedAt ?? job.startedAt ?? job.createdAt)?.toISOString()
            ?? new Date(0).toISOString(),
        };
      });
    },

    /**
     * Return a bounded, transport-independent status snapshot. The raw lease
     * token and durable input are deliberately excluded; transport adapters
     * are reported by the caller from the dispatch ledger.
     */
    async getStatus(jobId: string, scope?: JobMutationScope) {
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return null;
        assertJobMutationScope(job, scope);
        const attemptDetails = await repo.findAttemptDetails?.(
          job.id,
          job.attempt
        );
        const now = new Date();
        const canonicalStatus = canonicalizeStoredStatus(job.status);
        const hasLease = Boolean(
          job.leaseExpiresAt && job.leaseExpiresAt.getTime() > now.getTime()
        );
        const stale = Boolean(
          job.leaseExpiresAt &&
          job.leaseExpiresAt.getTime() <= now.getTime() &&
          ["leased", "running", "waiting_external"].includes(canonicalStatus)
        );
        return {
          jobId: job.id,
          tenantId: job.tenantId,
          jobType: job.jobType,
          executionClass: job.executionClass,
          contractVersion: job.contractVersion,
          status: canonicalStatus,
          compatibilityStatus: compatibilityStatus(job.status),
          attempt: job.attempt,
          maxAttempts: job.maxAttempts,
          createdAt: job.createdAt?.toISOString() ?? null,
          startedAt: job.startedAt?.toISOString() ?? null,
          workerAssigned: Boolean(job.workerId),
          nextRetryAt: job.nextRetryAt?.toISOString() ?? null,
          lease: {
            active: hasLease,
            stale,
            assignmentEvidence: Boolean(attemptDetails?.runnerId || attemptDetails?.leaseTokenHash
              || attemptDetails?.leaseExpiresAt || attemptDetails?.startedAt),
            heartbeatAt: job.heartbeatAt?.toISOString() ?? null,
            expiresAt: job.leaseExpiresAt?.toISOString() ?? null,
            fencingVersion: job.fencingVersion,
            runnerId: attemptDetails?.runnerId ?? null,
          },
          operatorReviewRequired: job.operatorReviewRequired,
          operatorReviewReason: job.operatorReviewReason?.slice(0, 500) ?? null,
          errorCode: job.errorCode ?? null,
          errorMessage:
            (job.errorMessage ?? job.failureReason ?? job.statusReason)
              ? sanitizeJobErrorMessage(
                  job.errorMessage ??
                    job.failureReason ??
                    job.statusReason ??
                    "unknown_error"
                )
              : null,
          progress: redactJobPayload(job.progressJson ?? {}) as Record<
            string,
            unknown
          >,
          output: job.outputJson
            ? (redactJobPayload(job.outputJson) as Record<string, unknown>)
            : null,
          // Result references may be URLs for compatibility consumers. Apply
          // the same protected-reference redaction as payload/output fields;
          // status APIs must never turn a signed URL into durable API output.
          resultRef: job.resultRef ? redactJobPayload(job.resultRef) : null,
          terminal: ["succeeded", "failed", "cancelled", "expired"].includes(
            canonicalStatus
          ),
        };
      });
    },

    /**
     * Persist the reconciler's evidence-backed decision without changing the
     * lifecycle state. The event key is stable per attempt and reason, so a
     * periodic sweep can safely repeat the observation.
     */
    async recordReconciliation(input: {
      jobId: string;
      action: string;
      reasonCode: string;
      explanation: string;
      evidence?: Record<string, unknown>;
    }): Promise<"recorded" | "ignored"> {
      const action = sanitizeJobErrorMessage(input.action, 80, "inspect");
      const reasonCode = sanitizeJobErrorMessage(
        input.reasonCode,
        120,
        "unknown"
      );
      const explanation = sanitizeJobErrorMessage(
        input.explanation,
        500,
        "No reconciliation explanation"
      );
      if (input.evidence)
        validateBoundedPayload(input.evidence, "reconciliation.evidence");
      return repository.transaction(async repo => {
        const job = await repo.findJob(input.jobId);
        if (!job) return "ignored";
        await repo.insertEvent({
          workerJobId: job.id,
          eventType: "RECONCILED",
          attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
          eventIdempotencyKey: boundedEventKey(
            "reconcile",
            job.id,
            job.attempt,
            action,
            reasonCode
          ),
          payloadJson: {
            action,
            reasonCode,
            explanation,
            evidence: input.evidence ?? {},
          },
        });
        return "recorded";
      });
    },

    /**
     * Reject an envelope that cannot be executed without claiming a lease.
     * This is intentionally a terminal, operator-visible outcome so an
     * unsupported message cannot loop forever in the transport.
     */
    async rejectUnsupportedDelivery(input: {
      jobId: string;
      reason: string;
      contractVersion?: string;
    }): Promise<boolean> {
      return repository.transaction(async repo => {
        const job = await repo.findJob(input.jobId);
        if (
          !job ||
          ["succeeded", "failed", "cancelled", "expired"].includes(job.status)
        )
          return false;
        const safeReason = sanitizeJobErrorMessage(
          input.reason,
          500,
          "unsupported_delivery"
        );
        const updated = await repo.updateJob({
          jobId: job.id,
          expectedStatus: job.status,
          expectedAttempt: job.attempt,
          values: {
            status: "failed",
            statusReason: `unsupported_delivery:${safeReason}`,
            errorCode: "UNSUPPORTED_JOB_CONTRACT",
            errorMessage: safeReason,
            operatorReviewRequired: true,
            operatorReviewReason: safeReason,
            finishedAt: new Date(),
          },
        });
        if (!updated) return false;
        await repo.insertEvent({
          workerJobId: job.id,
          eventType: "FAILED",
          eventIdempotencyKey: `unsupported-delivery:${job.id}:${job.attempt}:${input.contractVersion ?? "unknown"}`,
          payloadJson: {
            reason: safeReason,
            contractVersion: input.contractVersion ?? "unknown",
            source: "consumer",
          },
        });
        return true;
      });
    },

    async create(
      definition: JobDefinition,
      options: CreateJobOptions = {}
    ): Promise<JobRef> {
  const policyDefinition = await applyWorkerJobRetryDeadline(
    definition,
    options.runtimeType ?? (definition.jobType.startsWith("python.") ? "python_job_worker" : "node_job_worker"),
  );
  const normalizedDefinition =
        policyDefinition.idempotencyKey !== undefined || policyDefinition.activeDedupeKey !== undefined
          ? {
              ...policyDefinition,
              ...(policyDefinition.idempotencyKey !== undefined
                ? { idempotencyKey: normalizeIdempotencyKey(policyDefinition.idempotencyKey) }
                : {}),
              ...(policyDefinition.activeDedupeKey !== undefined
                ? { activeDedupeKey: normalizeActiveDedupeKey(policyDefinition.activeDedupeKey) }
                : {}),
            }
          : policyDefinition;
      validateJobDefinition(normalizedDefinition);
      const definitionHash = computeJobDefinitionHash(normalizedDefinition);
      const createOnce = () =>
        repository.transaction(async repo => {
          if (normalizedDefinition.schedule && repo.findScheduleOccurrence) {
            const existingOccurrence = await repo.findScheduleOccurrence({
              tenantId: normalizedDefinition.tenantId,
              scheduleId: normalizedDefinition.schedule.scheduleId,
              occurrenceKey: normalizedDefinition.schedule.occurrenceKey,
            });
            if (existingOccurrence) {
              const existingJob = await repo.findJob(existingOccurrence.workerJobId);
              if (!existingJob || !matchesExistingJobDefinitionAfterAdminDeadlineChange(normalizedDefinition, existingJob)) {
                throw new JobControlPlaneError(
                  "IDEMPOTENCY_CONFLICT",
                  "Schedule occurrence was already used for another job definition"
                );
              }
              return { jobId: existingOccurrence.workerJobId, created: false };
            }
          }
          if (normalizedDefinition.idempotencyKey) {
            const existing = await repo.findByIdempotency(
              normalizedDefinition.tenantId,
              normalizedDefinition.idempotencyKey
            );
            if (existing) {
              if (!matchesExistingJobDefinitionAfterAdminDeadlineChange(normalizedDefinition, existing)) {
                throw new JobControlPlaneError(
                  "IDEMPOTENCY_CONFLICT",
                  "Idempotency key was already used for another job definition"
                );
              }
              return { jobId: existing.id, created: false };
            }
          }
          if (normalizedDefinition.activeDedupeKey) {
            if (!repo.lockActiveDedupeKey || !repo.findActiveByDedupeKey) {
              throw new JobControlPlaneError(
                "JOB_DEDUPE_UNAVAILABLE",
                "Active job deduplication is not configured for this repository"
              );
            }
            await repo.lockActiveDedupeKey(
              normalizedDefinition.tenantId,
              normalizedDefinition.activeDedupeKey
            );
            const active = await repo.findActiveByDedupeKey(
              normalizedDefinition.tenantId,
              normalizedDefinition.activeDedupeKey
            );
            if (active) return { jobId: active.id, created: false };
          }

          const jobId = options.canonicalJobId ?? randomUUID();
          if (!/^[a-zA-Z0-9_-]{1,36}$/.test(jobId)) {
            throw new JobControlPlaneError(
              "JOB_ID_INVALID",
              "Canonical job ID is invalid"
            );
          }
          const canonicalIdCollision = await repo.findJob(jobId);
          if (canonicalIdCollision) {
            throw new JobControlPlaneError(
              "JOB_ID_CONFLICT",
              "Canonical job ID is already bound to another job"
            );
          }
          await enforceAdmission(repo, {
            tenantId: normalizedDefinition.tenantId,
            executionClass: normalizedDefinition.executionClass,
            admissionMode: options.admissionMode,
          });
          if (
            normalizedDefinition.requestedByUserId !== undefined &&
            repo.assertNoActiveTenantTransfer
          ) {
            await repo.assertNoActiveTenantTransfer({
              tenantId: normalizedDefinition.tenantId,
              userId: normalizedDefinition.requestedByUserId,
            });
          }
          const row = await repo.insertJob({
            id: jobId,
            tenantId: normalizedDefinition.tenantId,
            requestedByUserId: normalizedDefinition.requestedByUserId ?? null,
            requestedBySystemComponent:
              options.requestedBySystemComponent ?? null,
            workerId: options.workerId ?? null,
            runtimeType: options.runtimeType ?? "node_job_worker",
            jobType: normalizedDefinition.jobType,
            executionClass: normalizedDefinition.executionClass,
            contractVersion: normalizedDefinition.contractVersion,
            status: options.deferredAdmission ? "pending" : "queued",
            priority: normalizedDefinition.priority ?? 0,
            capabilityRequirementsJson:
              normalizedDefinition.requiredCapabilities ?? {},
            threadId: typeof normalizedDefinition.input?.chatThreadId === "string"
              ? normalizedDefinition.input.chatThreadId
              : null,
            inputJson: normalizedDefinition.input,
            retryPolicyJson: normalizedDefinition.retryPolicy,
            timeoutPolicyJson: normalizedDefinition.timeoutPolicy,
            timeoutSeconds: Math.ceil(
              normalizedDefinition.timeoutPolicy.hardTimeoutMs / 1000
            ),
            idempotencyKey: normalizedDefinition.idempotencyKey ?? null,
            activeDedupeKey: normalizedDefinition.activeDedupeKey ?? null,
            definitionHash,
            attempt: 1,
            maxAttempts: normalizedDefinition.retryPolicy.maxAttempts,
            progressJson: {},
            fencingVersion: 0,
            operatorReviewRequired: false,
            scheduledAt: normalizedDefinition.scheduledAt
              ? new Date(normalizedDefinition.scheduledAt)
              : null,
          });
          if (!row) {
            if (normalizedDefinition.idempotencyKey) {
              const winner = await repo.findByIdempotency(
                normalizedDefinition.tenantId,
                normalizedDefinition.idempotencyKey
              );
              if (winner?.definitionHash === definitionHash)
                return { jobId: winner.id, created: false };
            }
            if (normalizedDefinition.activeDedupeKey && repo.findActiveByDedupeKey) {
              const winner = await repo.findActiveByDedupeKey(
                normalizedDefinition.tenantId,
                normalizedDefinition.activeDedupeKey
              );
              if (winner) return { jobId: winner.id, created: false };
            }
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Job creation lost an idempotency race"
            );
          }

          await repo.insertEvent({
            workerJobId: row.id,
            eventType: "CREATED",
            eventIdempotencyKey: `created:${row.id}`,
          });
          if (options.deferredAdmission) {
            await repo.insertEvent({
              workerJobId: row.id,
              eventType: "AUTHORIZATION_HOLD_PLACED",
              eventIdempotencyKey: `authorization-hold:${row.id}`,
            });
          } else {
            await repo.insertEvent({
              workerJobId: row.id,
              eventType: "QUEUED",
              eventIdempotencyKey: `queued:${row.id}`,
            });
            await repo.insertEvent({
              workerJobId: row.id,
              eventType: "DISPATCH_REQUESTED",
              eventIdempotencyKey: `dispatch-requested:${row.id}:1`,
              payloadJson: { attempt: 1 },
            });
            await repo.insertOutbox({
            workerJobId: row.id,
            envelopeVersion: normalizedDefinition.contractVersion,
            envelopeJson: {
              jobId: row.id,
              businessAttempt: 1,
              contractVersion: normalizedDefinition.contractVersion,
              dedupeKey: `job:${row.id}:attempt:1`,
            },
            dedupeKey: `job:${row.id}:attempt:1`,
            nextAttemptAt: normalizedDefinition.scheduledAt
              ? new Date(normalizedDefinition.scheduledAt)
              : new Date(),
            });
          }
          if (normalizedDefinition.schedule) {
            if (
              !repo.insertScheduleOccurrence ||
              !repo.findScheduleOccurrence
            ) {
              throw new JobControlPlaneError(
                "SCHEDULE_PERSISTENCE_UNAVAILABLE",
                "Scheduled job persistence is not available"
              );
            }
            const insertedOccurrence = await repo.insertScheduleOccurrence({
              tenantId: normalizedDefinition.tenantId,
              scheduleId: normalizedDefinition.schedule.scheduleId,
              occurrenceKey: normalizedDefinition.schedule.occurrenceKey,
              scheduleVersion: normalizedDefinition.schedule.scheduleVersion,
              timezone: normalizedDefinition.schedule.timezone,
              definitionHash,
              workerJobId: row.id,
            });
            if (!insertedOccurrence) {
              throw new JobControlPlaneError(
                "SCHEDULE_OCCURRENCE_RACE",
                "Schedule occurrence was created concurrently"
              );
            }
          }
          return { jobId: row.id, created: true };
        });
      try {
        return await createOnce();
      } catch (error) {
        if (
          (error as { code?: string })?.code === "SCHEDULE_OCCURRENCE_RACE" &&
          normalizedDefinition.schedule &&
          repository
        ) {
          return repository.transaction(async repo => {
            const winner = await repo.findScheduleOccurrence?.({
              tenantId: normalizedDefinition.tenantId,
              scheduleId: normalizedDefinition.schedule!.scheduleId,
              occurrenceKey: normalizedDefinition.schedule!.occurrenceKey,
            });
            if (!winner) throw error;
            if (winner.definitionHash !== definitionHash)
              throw new JobControlPlaneError(
                "IDEMPOTENCY_CONFLICT",
                "Schedule occurrence was already used for another job definition"
              );
            return { jobId: winner.workerJobId, created: false };
          });
        }
        if (
          !normalizedDefinition.idempotencyKey ||
          (error as { code?: string })?.code !== "23505"
        )
          throw error;
        return repository.transaction(async repo => {
          const winner = await repo.findByIdempotency(
            normalizedDefinition.tenantId,
            normalizedDefinition.idempotencyKey!
          );
          if (!winner) throw error;
          if (winner.definitionHash !== definitionHash)
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Idempotency key was already used for another job definition"
            );
          return { jobId: winner.id, created: false };
        });
      }
    },

    async claim(input: {
      jobId: string;
      runnerId: string;
      adapter: string;
      attemptId?: string;
    }): Promise<LeaseContext | null> {
      return repository.transaction(async repo => {
        const job = await repo.findJob(input.jobId);
        if (!job || job.status !== "queued") return null;
        assertClaimAdapterCompatible(job.runtimeType, input.adapter);
        const dependencyCheck = await checkJobDependencies(repo, job);
        if (dependencyCheck.state === "waiting") return null;
        if (dependencyCheck.state === "failed") {
          const updated = await repo.updateJob({
            jobId: job.id,
            expectedStatus: job.status,
            expectedAttempt: job.attempt,
            expectedFencingVersion: job.fencingVersion,
            values: {
              status: "failed",
              statusReason: dependencyCheck.reason,
              errorCode: "JOB_DEPENDENCY_BLOCKED",
              errorMessage:
                "A prerequisite Job could not complete successfully",
              operatorReviewRequired: true,
              operatorReviewReason: dependencyCheck.reason,
              finishedAt: new Date(),
            },
          });
          if (updated) {
            await repo.cancelUnpublishedOutbox({
              jobId: job.id,
              reason: dependencyCheck.reason,
              cancelledAt: new Date(),
            });
            await repo.insertEvent({
              workerJobId: job.id,
              eventType: "FAILED",
              eventIdempotencyKey: `dependency-failed:${job.id}:${job.attempt}:${dependencyCheck.reason}`,
              payloadJson: { reason: dependencyCheck.reason },
            });
          }
          return null;
        }
        if (job.attempt > job.maxAttempts) return null;
        const existingAttempt = await repo.findAttempt(job.id, job.attempt);
        if (
          input.attemptId &&
          (!existingAttempt || existingAttempt.id !== input.attemptId)
        )
          return null;
        if (
          job.jobType === MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE &&
          job.runtimeType === "node_job_worker" &&
          repo.hasMarketplaceAutoReviewExecutionSlot &&
          !(await repo.hasMarketplaceAutoReviewExecutionSlot(job))
        )
          return null;
        const attemptId = existingAttempt?.id ?? randomUUID();
        const token = randomUUID();
        const fencingVersion = Math.max(
          job.fencingVersion + 1,
          existingAttempt?.leaseGeneration ?? 0
        );
        const expiresAt = nowPlus(leaseDurationMs(job.executionClass));
        const claimed = await repo.updateJob({
          jobId: job.id,
          expectedStatus: "queued",
          expectedAttempt: job.attempt,
          expectedFencingVersion: job.fencingVersion,
          values: {
            status: "leased",
            leaseOwnerToken: leaseHash(token),
            leaseExpiresAt: expiresAt,
            heartbeatAt: new Date(),
            fencingVersion,
            statusReason: `claimed:${input.adapter}`,
          },
        });
        if (!claimed) return null;
        if (existingAttempt) {
          await repo.updateAttempt({
            attemptId,
            values: {
              leaseGeneration: fencingVersion,
              runnerId: input.runnerId,
              leaseTokenHash: leaseHash(token),
              leaseExpiresAt: expiresAt,
            },
          });
        } else {
          await repo.insertAttempt({
            id: attemptId,
            workerJobId: job.id,
            attempt: job.attempt,
            leaseGeneration: fencingVersion,
            runnerId: input.runnerId,
            leaseTokenHash: leaseHash(token),
            leaseExpiresAt: expiresAt,
          });
        }
        await repo.markDispatchConsumed?.({
          jobId: job.id,
          attemptId,
          adapter: input.adapter,
          consumedAt: new Date(),
        });
        await repo.insertEvent({
          workerJobId: job.id,
          eventType: "LEASE_ACQUIRED",
          attemptId,
          eventIdempotencyKey: `lease:${attemptId}`,
          payloadJson: {
            runnerId: input.runnerId,
            adapter: input.adapter,
            fencingVersion,
          },
        });
        return {
          jobId: job.id,
          attemptId,
          leaseToken: token,
          fencingVersion,
          expiresAt: expiresAt.toISOString(),
        };
      });
    },

    /**
     * Hold a queued job before a resumable domain pause is acknowledged.
     * This closes the gap between a domain pause request and an outbox
     * publisher/consumer racing to start the next execution.
     */
    async holdQueued(
      jobId: string,
      operationKey: string,
      reason = "paused_by_domain"
    ): Promise<boolean> {
      if (!operationKey.trim() || operationKey.length > 200) {
        throw new JobControlPlaneError(
          "JOB_EXTERNAL_WAIT_INVALID",
          "External operation key is invalid"
        );
      }
      const safeReason = sanitizeJobErrorMessage(
        reason,
        500,
        "paused_by_domain"
      );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return false;
        if (job.status === "waiting_external") {
          const progress =
            job.progressJson &&
            typeof job.progressJson === "object" &&
            !Array.isArray(job.progressJson)
              ? (job.progressJson as {
                  externalWait?: { operationKey?: unknown };
                })
              : undefined;
          // An already-held external wait belongs to exactly one provider
          // operation. Do not let a late/duplicate submission attach a
          // different provider reference to the same canonical job.
          return progress?.externalWait?.operationKey === operationKey;
        }
        // A retry can already be scheduled when the domain pause arrives.
        // Holding it here prevents the due-retry reconciler from publishing
        // another attempt while the resumable domain operation is paused.
        if (job.status !== "queued" && job.status !== "retry_scheduled")
          return false;
        const previousProgress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const now = new Date();
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedAttempt: job.attempt,
          values: {
            status: "waiting_external",
            statusReason: safeReason,
            progressJson: {
              ...previousProgress,
              externalWait: {
                operationKey,
                reason: safeReason,
                resumeAfter: "9999-12-31T00:00:00.000Z",
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return false;
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: safeReason,
          cancelledAt: now,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "WAITING_EXTERNAL",
          eventIdempotencyKey: boundedEventKey(
            "queued-hold",
            jobId,
            job.attempt,
            job.status,
            operationKey
          ),
          payloadJson: {
            reason: safeReason,
            operationKey,
            source: "domain_pause",
          },
        });
        return true;
      });
    },

    /**
     * Fail closed when an external provider submission is ambiguous. This is
     * intentionally separate from worker-lease failure: the provider call may
     * already be running, so automatic retry would risk a paid duplicate.
     */
    async markProviderSubmissionReview(
      jobId: string,
      operationKey: string,
      reason: string,
      now = new Date()
    ): Promise<boolean> {
      if (!operationKey.trim() || operationKey.length > 200) {
        throw new JobControlPlaneError(
          "JOB_EXTERNAL_WAIT_INVALID",
          "Provider operation key is invalid"
        );
      }
      const safeReason = sanitizeJobErrorMessage(
        reason,
        500,
        "provider_submission_ambiguous"
      );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return false;
        if (job.status === "failed" && job.operatorReviewRequired) return true;
        if (job.status !== "queued") return false;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "queued",
          expectedAttempt: job.attempt,
          values: {
            status: "failed",
            statusReason: "provider_submission_ambiguous",
            errorCode: "PROVIDER_SUBMISSION_AMBIGUOUS",
            errorMessage: safeReason,
            operatorReviewRequired: true,
            operatorReviewReason: safeReason,
            finishedAt: now,
          },
        });
        if (!updated) return false;
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: "provider_submission_ambiguous",
          cancelledAt: now,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "FAILED",
          eventIdempotencyKey: `provider-review:${operationKey}`,
          payloadJson: {
            code: "PROVIDER_SUBMISSION_AMBIGUOUS",
            operationKey,
            operatorReviewRequired: true,
          },
        });
        return true;
      });
    },

    async start(lease: LeaseContext): Promise<void> {
      await guardedLeaseUpdate(
        repository,
        lease,
        "leased",
        "running",
        "STARTED",
        {},
        { startedAt: new Date() }
      );
    },

    async heartbeat(lease: LeaseContext): Promise<void> {
      return repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        const now = new Date();
        const timeoutPolicy = (job?.timeoutPolicyJson ?? {}) as Record<
          string,
          unknown
        >;
        const hardTimeoutMs =
          Number.isFinite(Number(timeoutPolicy.hardTimeoutMs)) &&
          Number(timeoutPolicy.hardTimeoutMs) > 0
            ? Number(timeoutPolicy.hardTimeoutMs)
            : job
              ? job.timeoutSeconds * 1000
              : 0;
        const executionStartedAt = job?.startedAt ?? job?.createdAt;
        if (
          !job ||
          job.status !== "running" ||
          !executionStartedAt ||
          now.getTime() >= executionStartedAt.getTime() + hardTimeoutMs
        ) {
          if (job?.status === "running") {
            const expired = await repo.updateJob({
              jobId: lease.jobId,
              expectedStatus: "running",
              expectedAttempt: job.attempt,
              expectedLeaseHash: leaseHash(lease.leaseToken),
              expectedFencingVersion: lease.fencingVersion,
              values: {
                status: "expired",
                statusReason: "hard_timeout",
                errorCode: "JOB_TIMEOUT",
                errorMessage: "Job hard deadline has elapsed",
                leaseOwnerToken: null,
                leaseExpiresAt: null,
                finishedAt: now,
              },
            });
            if (expired) {
              await repo.cancelUnpublishedOutbox({
                jobId: lease.jobId,
                reason: "expired:hard_timeout",
                cancelledAt: now,
              });
              await repo.updateAttempt({
                attemptId: lease.attemptId,
                values: {
                  finishedAt: now,
                  terminalClass: "expired",
                  recoveryReason: "hard_timeout",
                },
              });
              await repo.insertEvent({
                workerJobId: lease.jobId,
                eventType: "TIMEOUT",
                attemptId: lease.attemptId,
                eventIdempotencyKey: `timeout:${lease.attemptId}`,
                payloadJson: { kind: "hard" },
              });
              await repo.insertEvent({
                workerJobId: lease.jobId,
                eventType: "EXPIRED",
                attemptId: lease.attemptId,
                eventIdempotencyKey: `expired:${lease.attemptId}`,
                payloadJson: { reason: "hard_timeout" },
              });
            }
          }
          throw new JobControlPlaneError(
            "JOB_TIMEOUT",
            "Job hard deadline has elapsed"
          );
        }
        const hardDeadlineAt = new Date(
          executionStartedAt.getTime() + hardTimeoutMs
        );
        const requestedLeaseExpiry = nowPlus(
          leaseDurationMs(job.executionClass),
          now
        );
        const leaseExpiresAt = new Date(
          Math.min(requestedLeaseExpiry.getTime(), hardDeadlineAt.getTime())
        );
        const updated = await repo.updateJob({
          jobId: lease.jobId,
          expectedStatus: "running",
          expectedAttempt: job.attempt,
          expectedLeaseHash: leaseHash(lease.leaseToken),
          expectedFencingVersion: lease.fencingVersion,
          values: { heartbeatAt: now, leaseExpiresAt },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_LEASE_STALE",
            "Job lease is no longer active"
          );
        await repo.insertEvent({
          workerJobId: lease.jobId,
          eventType: "HEARTBEAT",
          attemptId: lease.attemptId,
          eventIdempotencyKey: `heartbeat:${lease.attemptId}:${now.toISOString()}`,
          payloadJson: {},
        });
      });
    },

    async progress(lease: LeaseContext, update: ProgressUpdate): Promise<void> {
      if (
        !Number.isFinite(update.progress) ||
        update.progress < 0 ||
        update.progress > 100 ||
        !update.stage ||
        update.stage.length > 100 ||
        (update.message?.length ?? 0) > 500
      ) {
        throw new JobControlPlaneError(
          "JOB_PROGRESS_INVALID",
          "Progress must be between 0 and 100 with a stage"
        );
      }
      validateBoundedPayload(update.measured ?? {}, "progress.measured");
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        const previous = job?.progressJson && typeof job.progressJson === "object" && !Array.isArray(job.progressJson)
          ? job.progressJson as Record<string, unknown>
          : {};
        const sameStage = previous?.stage === update.stage;
        if (
          sameStage &&
          typeof previous?.progress === "number" &&
          update.progress < previous.progress
        ) {
          throw new JobControlPlaneError(
            "JOB_PROGRESS_REGRESSION",
            "Progress cannot move backward within a stage"
          );
        }
        const updated = await repo.updateJob({
          jobId: lease.jobId,
          expectedStatus: "running",
          expectedAttempt: job?.attempt,
          expectedLeaseHash: leaseHash(lease.leaseToken),
          expectedFencingVersion: lease.fencingVersion,
          values: { progressJson: { ...previous, ...update } },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_LEASE_STALE",
            "Job lease is no longer active"
          );
        await repo.insertEvent({
          workerJobId: lease.jobId,
          eventType: "PROGRESS",
          attemptId: lease.attemptId,
          eventIdempotencyKey: `progress:${lease.attemptId}:${update.stage}:${update.progress}`,
          payloadJson: update,
        });
      });
    },

    /**
     * Compatibility bridge for Python task families that still expose a
     * domain-specific status payload. It is lease-fenced and stores the
     * bounded payload only as a progress projection; it never becomes a
     * second lifecycle state machine.
     */
    async reportLegacyStatus(
      lease: LeaseContext,
      legacyStatus: Record<string, unknown>
    ): Promise<void> {
      validateBoundedPayload(legacyStatus, "legacyStatus");
      const rawProgress = Number(legacyStatus.progress);
      const progress = Number.isFinite(rawProgress)
        ? Math.max(
            0,
            Math.min(100, rawProgress <= 1 ? rawProgress * 100 : rawProgress)
          )
        : String(legacyStatus.status ?? "").toLowerCase() === "completed"
          ? 100
          : 0;
      const stageValue =
        legacyStatus.phase ??
        legacyStatus.stage ??
        legacyStatus.status ??
        "running";
      const stage = String(stageValue).trim().slice(0, 100) || "running";
      const message =
        typeof legacyStatus.message === "string"
          ? legacyStatus.message.slice(0, 500)
          : undefined;
      const safeLegacyStatus = redactJobPayload(legacyStatus) as Record<
        string,
        unknown
      >;
      const eventDigest = createHash("sha256")
        .update(JSON.stringify(safeLegacyStatus), "utf8")
        .digest("hex")
        .slice(0, 32);
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        const previousProgress = job?.progressJson && typeof job.progressJson === "object" && !Array.isArray(job.progressJson)
          ? job.progressJson as Record<string, unknown>
          : {};
        const updated = await repo.updateJob({
          jobId: lease.jobId,
          expectedStatus: "running",
          expectedAttempt: job?.attempt,
          expectedLeaseHash: leaseHash(lease.leaseToken),
          expectedFencingVersion: lease.fencingVersion,
          values: {
            progressJson: {
              ...previousProgress,
              progress,
              stage,
              ...(message ? { message } : {}),
              legacyStatus: safeLegacyStatus,
            },
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_LEASE_STALE",
            "Job lease is no longer active"
          );
        await repo.insertEvent({
          workerJobId: lease.jobId,
          eventType: "PROGRESS",
          attemptId: lease.attemptId,
          eventIdempotencyKey: `legacy-progress:${lease.attemptId}:${eventDigest}`,
          payloadJson: { progress, stage, ...(message ? { message } : {}) },
        });
      });
    },

    /** Append predicate evidence from a fenced producer lease for durable consumers. */
    async recordDevelopmentEvidence(
      lease: LeaseContext,
      input: { idempotencyKey: string; evidence: DevelopmentDependencyEvidence; eventType?: string }
    ): Promise<void> {
      const idempotencyKey = input.idempotencyKey.trim();
      const eventType = input.eventType?.trim() || "DEVELOPMENT_EVIDENCE";
      if (!idempotencyKey || idempotencyKey.length > 160)
        throw new JobControlPlaneError("JOB_EVENT_INVALID", "Development evidence idempotency key is invalid");
      if (!/^[A-Z][A-Z0-9_.:-]{0,99}$/.test(eventType))
        throw new JobControlPlaneError("JOB_EVENT_INVALID", "Development evidence event type is invalid");
      const evidence = redactJobPayload(input.evidence) as Record<string, unknown>;
      validateBoundedPayload(evidence, "developmentEvidence");
      let producerTenantId: string | null = null;
      let developmentEvidence: Record<string, unknown> | null = null;
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        if (!job) throw new JobControlPlaneError("JOB_NOT_FOUND", "Development evidence producer job is missing");
        producerTenantId = job.tenantId;
        const eventIdempotencyKey = boundedEventKey("development-evidence", lease.attemptId, idempotencyKey);
        developmentEvidence = {
          ...evidence,
          reference: `worker-job-event:${lease.jobId}:${idempotencyKey}`,
        };
        const previous = await repo.findEventByIdempotency(lease.jobId, eventIdempotencyKey);
        if (previous) {
          const previousEvidence = previous.payloadJson?.developmentEvidence;
          if (previous.eventType !== eventType || JSON.stringify(previousEvidence) !== JSON.stringify(developmentEvidence)) {
            throw new JobControlPlaneError("JOB_EVENT_IDEMPOTENCY_CONFLICT", "Development evidence key was reused with different evidence");
          }
          return;
        }
        await repo.insertEvent({
          workerJobId: lease.jobId,
          eventType,
          attemptId: lease.attemptId,
          eventIdempotencyKey,
          payloadJson: { developmentEvidence },
        });
      });
      if (producerTenantId && developmentEvidence) {
        const watcher = await import("./developmentLifecycleDependencyWatcher");
        await watcher.wakeDevelopmentLifecycleWaitersFromEvidence({
          tenantId: producerTenantId,
          eventType,
          evidence: developmentEvidence as unknown as DevelopmentDependencyEvidence,
        });
      }
    },

    async waitForExternal(
      lease: LeaseContext,
      input: ExternalWait
    ): Promise<void> {
      if (
        !input.operationKey ||
        input.operationKey.length > 200 ||
        (input.providerReference?.length ?? 0) > 255 ||
        (input.reason !== undefined && !["budget", "provider_capacity", "authorization"].includes(input.reason)) ||
        Number.isNaN(Date.parse(input.resumeAfter))
      )
        throw new JobControlPlaneError(
          "JOB_EXTERNAL_WAIT_INVALID",
          "External wait metadata is invalid"
        );
      const providerReference = input.providerReference?.trim() || undefined;
      const normalizedProviderReference = providerReference
        ? normalizeResultReference(providerReference)
        : null;
      if (
        normalizedProviderReference &&
        normalizedProviderReference.length > 255
      )
        throw new JobControlPlaneError(
          "JOB_EXTERNAL_WAIT_INVALID",
          "External provider reference is invalid"
        );
      if (input.metadata !== undefined)
        validateBoundedPayload(input.metadata, "externalWait.metadata");
      // The bounded payload validator rejects undefined object values. Keep
      // optional provider metadata absent when no provider reference exists;
      // otherwise a deferred/unknown executor failure can fail a second time
      // while trying to release its lease.
      const safeExternalWait = {
        operationKey: input.operationKey,
        resumeAfter: input.resumeAfter,
        ...(input.reason ? { reason: input.reason } : {}),
        ...(normalizedProviderReference
          ? { providerReference: normalizedProviderReference }
          : {}),
        ...(input.metadata
          ? {
              metadata: redactJobPayload(input.metadata) as Record<
                string,
                unknown
              >,
            }
          : {}),
      };
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        const previousProgress =
          job?.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const updated = await repo.updateJob({
          jobId: lease.jobId,
          expectedStatus: "running",
          expectedAttempt: job?.attempt,
          expectedLeaseHash: leaseHash(lease.leaseToken),
          expectedFencingVersion: lease.fencingVersion,
          values: {
            status: "waiting_external",
            ...(input.reason === "authorization" ? { statusReason: "WAITING_AUTHORIZATION" } : {}),
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            heartbeatAt: new Date(),
            // Preserve the last domain-specific projection (for example an
            // awaiting_answers continuation) while the execution lease is
            // released. Otherwise a status reader loses its resumable state.
            progressJson: {
              ...previousProgress,
              externalWait: safeExternalWait,
            },
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_LEASE_STALE",
            "Job lease is no longer active"
          );
        await repo.insertEvent({
          workerJobId: lease.jobId,
          eventType: input.reason === "budget" ? "WAITING_BUDGET" :
            input.reason === "provider_capacity" ? "WAITING_CAPACITY" :
              input.reason === "authorization" ? "WAITING_AUTHORIZATION" : "WAITING_EXTERNAL",
          attemptId: lease.attemptId,
          eventIdempotencyKey: boundedEventKey(
            "waiting-external",
            lease.attemptId,
            input.operationKey
          ),
          payloadJson: safeExternalWait,
        });
      });
    },

    async resumeExternal(
      jobId: string,
      runnerId: string,
      adapter: string,
      inputJson?: Record<string, unknown>,
      resumeKey = "default",
      advanceAttempt = false
    ): Promise<boolean> {
      if (inputJson !== undefined)
        validateBoundedPayload(inputJson, "externalResume.input");
      const normalizedResumeKey = resumeKey.trim();
      if (!normalizedResumeKey || normalizedResumeKey.length > 255) {
        throw new JobControlPlaneError(
          "JOB_EXTERNAL_RESUME_INVALID",
          "External resume key is invalid"
        );
      }
      const resumeDigest = createHash("sha256")
        .update(normalizedResumeKey, "utf8")
        .digest("hex")
        .slice(0, 32);
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        const progress =
          job?.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as {
                externalWait?: { operationKey?: unknown };
              })
            : undefined;
        const operationKey =
          typeof progress?.externalWait?.operationKey === "string"
            ? progress.externalWait.operationKey
            : "unknown";
        const operationDigest = createHash("sha256")
          .update(operationKey, "utf8")
          .digest("hex")
          .slice(0, 32);
        const eventKey = `external-resumed:${jobId}:${operationDigest}:${resumeDigest}`;
        if (await repo.findEventByIdempotency(jobId, eventKey)) return true;
        if (!job || job.status !== "waiting_external") return false;
        const previousAttemptNumber = job.attempt;
        const nextAttempt = advanceAttempt
          ? previousAttemptNumber + 1
          : previousAttemptNumber;
        if (nextAttempt > job.maxAttempts) return false;
        const previousProgress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            status: "queued",
            ...(advanceAttempt ? { attempt: nextAttempt } : {}),
            statusReason: `external_resumed:${adapter}`,
            ...(inputJson ? { inputJson } : {}),
            progressJson: {
              ...previousProgress,
              progress: 0,
              stage: "resuming",
              legacyStatus: { status: "queued", message: "Resuming execution" },
            },
          },
        });
        if (!updated) return false;
        const previousAttempt = await repo.findAttempt(
          jobId,
          previousAttemptNumber
        );
        const nextAttemptId = advanceAttempt
          ? randomUUID()
          : previousAttempt?.id;
        if (advanceAttempt && previousAttempt) {
          await repo.updateAttempt({
            attemptId: previousAttempt.id,
            values: {
              finishedAt: new Date(),
              terminalClass: "retryable",
              recoveryReason: "external_resume_retry",
            },
          });
        }
        if (advanceAttempt && nextAttemptId) {
          await repo.insertAttempt({
            id: nextAttemptId,
            workerJobId: jobId,
            attempt: nextAttempt,
            leaseGeneration: 0,
            recoveryReason: "external_resume_retry",
          });
        }
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RECOVERED",
          attemptId: previousAttempt?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            runnerId,
            adapter,
            resumeKey: resumeDigest,
            previousAttempt: previousAttemptNumber,
            nextAttempt,
          },
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "DISPATCH_REQUESTED",
          attemptId: nextAttemptId,
          eventIdempotencyKey: `dispatch-requested:external-resume:${jobId}:${nextAttempt}:${resumeDigest}`,
          payloadJson: {
            attempt: nextAttempt,
            reason: "external_resumed",
            previousAttempt: advanceAttempt ? previousAttemptNumber : undefined,
          },
        });
        await repo.insertOutbox({
          workerJobId: jobId,
          attemptId: nextAttemptId,
          envelopeVersion: job.contractVersion,
          envelopeJson: {
            jobId,
            businessAttempt: nextAttempt,
            contractVersion: job.contractVersion,
            ...(nextAttemptId ? { attemptId: nextAttemptId } : {}),
            reason: "external_resumed",
            resumeKey: resumeDigest,
          },
          dedupeKey: `job:${jobId}:attempt:${nextAttempt}:external-resume:${resumeDigest}`,
          nextAttemptAt: new Date(),
        });
        return true;
      });
    },

    async complete(lease: LeaseContext, result: JobResult): Promise<void> {
      const completingJob = typeof repository.findJob === "function"
        ? await repository.findJob(lease.jobId)
        : undefined;
      const resultRef = normalizeResultReference(result.resultRef);
      validateBoundedPayload(result.output ?? {}, "result.output");
      const safeResult = {
        ...result,
        resultRef: resultRef ?? undefined,
        output: redactJobPayload(result.output ?? {}) as Record<
          string,
          unknown
        >,
      };
      await guardedLeaseUpdate(
        repository,
        lease,
        "running",
        "succeeded",
        "COMPLETED",
        safeResult,
        {
          resultRef,
          outputJson: safeResult.output,
          errorCode: null,
          errorMessage: null,
          failureReason: null,
          leaseOwnerToken: null,
          leaseExpiresAt: null,
          finishedAt: new Date(),
        },
        {
          settlementKey: `result:${lease.jobId}:${lease.attemptId}`,
          settlementType: "result",
        }
      );
      if (completingJob?.jobType) {
        try {
          await runJobSettlementHooks({ jobId: lease.jobId, jobType: completingJob.jobType });
        } catch (error) {
          console.error("[Feature186] post-settlement hook failed", {
            jobId: lease.jobId,
            jobType: completingJob.jobType,
            error: error instanceof Error ? error.message.slice(0, 300) : "unknown_error",
          });
        }
      }
    },

    async fail(lease: LeaseContext, error: ClassifiedJobError): Promise<void> {
      if (
        !error.code ||
        error.code.length > 100 ||
        !error.message ||
        error.message.length > 2000
      )
        throw new JobControlPlaneError(
          "JOB_ERROR_INVALID",
          "Classified error is invalid"
        );
      const safeMessage = sanitizeJobErrorMessage(error.message);
      const failingJob = typeof repository.findJob === "function"
        ? await repository.findJob(lease.jobId)
        : undefined;
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        await assertLeaseAttempt(repo, lease, job);
        if (!job || job.status !== "running") {
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job is no longer running"
          );
        }
        const policy = (job.retryPolicyJson ?? {}) as Record<string, unknown>;
        const allowedErrors = Array.isArray(policy.allowedErrorClasses)
          ? policy.allowedErrorClasses.filter(
              (item): item is string => typeof item === "string"
            )
          : [];
        const now = new Date();
        const effectiveDeadlineMs = await getEffectiveWorkerJobDeadlineMs({
          jobType: job.jobType,
          contractVersion: job.contractVersion,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          runtimeType: job.runtimeType,
          executionClass: job.executionClass,
          input: job.inputJson ?? {},
          retryPolicy: policy as { deadlineMs?: number; deadlineMode?: "adaptive" | "fixed" },
          timeoutSeconds: job.timeoutSeconds, createdAt: job.createdAt, attempt: job.attempt,
        });
        const withinDeadline = now.getTime() < job.createdAt.getTime() + effectiveDeadlineMs;
        const allowed =
          allowedErrors.length === 0 ||
          allowedErrors.includes(error.code) ||
          allowedErrors.includes(error.class);
        const shouldRetry =
          error.class === "retryable" &&
          allowed &&
          withinDeadline &&
          job.attempt < job.maxAttempts;
        const nextStatus = shouldRetry ? "retry_scheduled" : "failed";
        const nextAttempt = shouldRetry ? job.attempt + 1 : job.attempt;
        const nextAttemptId = shouldRetry ? randomUUID() : undefined;
        const baseDelayMs =
          Number.isFinite(Number(policy.baseDelayMs)) &&
          Number(policy.baseDelayMs) >= 0
            ? Number(policy.baseDelayMs)
            : 60_000;
        const maxDelayMs =
          Number.isFinite(Number(policy.maxDelayMs)) &&
          Number(policy.maxDelayMs) >= baseDelayMs
            ? Number(policy.maxDelayMs)
            : 900_000;
        const jitter =
          policy.jitter === "bounded" || policy.jitter === "recorded"
            ? policy.jitter
            : "none";
        const retryDelayMs = calculateRetryDelay(
          job.attempt,
          baseDelayMs,
          maxDelayMs,
          jitter,
          job.id,
          Array.isArray(policy.retryDelaysMs)
            ? policy.retryDelaysMs.filter((delay): delay is number => Number.isSafeInteger(delay) && delay >= 0)
            : undefined
        );
        const nextRetryAt = shouldRetry ? nowPlus(retryDelayMs, now) : null;
        const updated = await repo.updateJob({
          jobId: job.id,
          expectedStatus: "running",
          expectedAttempt: job.attempt,
          expectedLeaseHash: leaseHash(lease.leaseToken),
          expectedFencingVersion: lease.fencingVersion,
          values: {
            status: nextStatus,
            attempt: nextAttempt,
            statusReason: error.code,
            failureReason: safeMessage,
            errorCode: error.code,
            errorMessage: safeMessage,
            nextRetryAt,
            operatorReviewRequired:
              error.class === "unknown" ||
              error.operatorReviewRequired === true,
            operatorReviewReason:
              error.class === "unknown" || error.operatorReviewRequired === true
                ? sanitizeJobErrorMessage(error.message, 500)
                : null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: nextStatus === "failed" ? new Date() : null,
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Lease is stale"
          );
        const safeMetadata = error.metadata
          ? (redactJobPayload(error.metadata) as Record<string, unknown>)
          : undefined;
        await repo.updateAttempt({
          attemptId: lease.attemptId,
          values: {
            finishedAt: new Date(),
            terminalClass: nextStatus === "failed" ? error.class : "retryable",
            recoveryReason: error.code,
          },
        });
        if (!shouldRetry) {
          await repo.cancelUnpublishedOutbox({
            jobId: job.id,
            reason: `failed:${error.code}`,
            cancelledAt: now,
          });
        }
        if (shouldRetry && nextAttemptId) {
          await repo.insertAttempt({
            id: nextAttemptId,
            workerJobId: job.id,
            attempt: nextAttempt,
            leaseGeneration: 0,
            recoveryReason: error.code,
          });
          await repo.insertEvent({
            workerJobId: job.id,
            eventType: "DISPATCH_REQUESTED",
            attemptId: nextAttemptId,
            eventIdempotencyKey: `dispatch-requested:${job.id}:${nextAttempt}`,
            payloadJson: { attempt: nextAttempt, reason: error.code },
          });
          await repo.insertOutbox({
            workerJobId: job.id,
            attemptId: nextAttemptId,
            envelopeVersion: job.contractVersion,
            envelopeJson: {
              jobId: job.id,
              businessAttempt: nextAttempt,
              contractVersion: job.contractVersion,
              attemptId: nextAttemptId,
            },
            dedupeKey: `job:${job.id}:attempt:${nextAttempt}`,
            nextAttemptAt: nextRetryAt,
          });
        }
        await repo.insertEvent({
          workerJobId: job.id,
          eventType:
            nextStatus === "retry_scheduled" ? "RETRY_SCHEDULED" : "FAILED",
          attemptId: lease.attemptId,
          eventIdempotencyKey: `failure:${lease.attemptId}:${error.code}`,
          payloadJson: {
            code: error.code,
            class: error.class,
            nextAttempt: shouldRetry ? nextAttempt : undefined,
            retryDelayMs: shouldRetry ? retryDelayMs : undefined,
            jitter: shouldRetry ? jitter : undefined,
            operatorReviewRequired: error.operatorReviewRequired ?? false,
            ...(safeMetadata && Object.keys(safeMetadata).length > 0
              ? { metadata: safeMetadata }
              : {}),
          },
        });
      });
      if (failingJob?.jobType) {
        try {
          await runJobSettlementHooks({ jobId: lease.jobId, jobType: failingJob.jobType });
        } catch (hookError) {
          console.error("[Feature186] post-failure hook failed", {
            jobId: lease.jobId,
            jobType: failingJob.jobType,
            error: hookError instanceof Error ? hookError.message.slice(0, 300) : "unknown_error",
          });
        }
      }
    },

    async requestSoftTimeout(
      jobId: string,
      now = new Date()
    ): Promise<"requested" | "ignored"> {
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job || job.status !== "running" || !job.startedAt)
          return "ignored";
        const policy = (job.timeoutPolicyJson ?? {}) as Record<string, unknown>;
        const softTimeoutMs = Number(policy.softTimeoutMs);
        if (
          !Number.isFinite(softTimeoutMs) ||
          softTimeoutMs <= 0 ||
          now.getTime() < job.startedAt.getTime() + softTimeoutMs
        )
          return "ignored";
        const eventKey = `soft-timeout:${job.id}:${job.attempt}`;
        if (await repo.findEventByIdempotency(job.id, eventKey))
          return "requested";
        const updated = await repo.updateJob({
          jobId: job.id,
          expectedStatus: "running",
          expectedAttempt: job.attempt,
          values: { statusReason: "soft_timeout_requested" },
        });
        if (!updated) return "ignored";
        await repo.insertEvent({
          workerJobId: job.id,
          eventType: "TIMEOUT",
          attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            kind: "soft",
            requestedAt: now.toISOString(),
            cooperative: true,
          },
        });
        return "requested";
      });
    },

    async requestCancel(
      jobId: string,
      reason = "cancelled_by_request",
      actionId?: string,
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<boolean> {
      if (actionId !== undefined) validateActionId(actionId);
      const safeReason = sanitizeJobErrorMessage(
        reason,
        2000,
        "cancelled_by_request"
      );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        assertJobMutationScope(job, scope);
        if (!job)
          throw new JobControlPlaneError("JOB_NOT_FOUND", "Job was not found");
        const keyPrefix = actionId
          ? `operator:${actionId}`
          : `cancel:${jobId}:${job.attempt}`;
        const requestEventKey = `cancel:${jobId}:${job.attempt}:requested`;
        const previousRequest = await repo.findEventByIdempotency(
          jobId,
          requestEventKey
        );
        if (previousRequest)
          return previousRequest.payloadJson?.runnerCancellationRequired === true;

        const progress =
          job.progressJson && typeof job.progressJson === "object" && !Array.isArray(job.progressJson)
            ? job.progressJson as Record<string, unknown>
            : {};
        const externalWait =
          progress.externalWait && typeof progress.externalWait === "object" && !Array.isArray(progress.externalWait)
            ? progress.externalWait as Record<string, unknown>
            : {};
        const metadata =
          externalWait.metadata && typeof externalWait.metadata === "object" && !Array.isArray(externalWait.metadata)
            ? externalWait.metadata as Record<string, unknown>
            : {};
        const commandTemplate =
          metadata.commandTemplate && typeof metadata.commandTemplate === "object" && !Array.isArray(metadata.commandTemplate)
            ? metadata.commandTemplate as Record<string, unknown>
            : null;
        const operationKey = typeof externalWait.operationKey === "string" ? externalWait.operationKey : null;
        let cancellation: ReturnType<typeof buildRunnerCancellationCommand> | null = null;
        if (commandTemplate && operationKey && ["running", "waiting_external"].includes(job.status)) {
          cancellation = buildRunnerCancellationCommand({ job, operationKey, template: commandTemplate });
        }
        if (operationKey && ["running", "waiting_external"].includes(job.status) && !cancellation)
          throw new JobControlPlaneError(
            "RUNNER_CANCEL_BINDING_REQUIRED",
            "An external operation cannot be cancelled without its persisted Runner command binding"
          );
        if (actionId && job) {
          const existingAction = await repo.findAction(actionId);
          if (
            existingAction &&
            (existingAction.workerJobId !== jobId ||
              existingAction.command !== "cancel" ||
              existingAction.reason !== safeReason.slice(0, 500))
          ) {
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Action key was already used for another command or target"
            );
          }
          if (existingAction) return cancellation !== null;
        }
        if (
          ["succeeded", "failed", "cancelled", "expired"].includes(job.status)
        ) {
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job cannot be cancelled in its current state"
          );
        }
        if (
          actionId &&
          !(await prepareOperatorAction(repo, {
            actionId,
            jobId,
            command: "cancel",
            reason: safeReason,
            actorId,
            authorizationScope: scope?.authorizationScope,
            job,
          }))
        )
          return false;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            statusReason: `cancel_requested:${safeReason}`,
            ...(cancellation ? {} : { leaseOwnerToken: null, leaseExpiresAt: null }),
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job changed while requesting cancellation"
          );
        if (actionId)
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "OPERATOR_ACTION",
            eventIdempotencyKey: `${keyPrefix}:action`,
            payloadJson: {
              action: "cancel",
              reason: safeReason.slice(0, 500),
              actorId,
              targetAttempt: job.attempt,
              targetStatus: job.status,
            },
          });
        const attempt = await repo.findAttempt(jobId, job.attempt);
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "CANCEL_REQUESTED",
          attemptId: attempt?.id,
          eventIdempotencyKey: requestEventKey,
          payloadJson: {
            reason: safeReason.slice(0, 500),
            actionId,
            actorId,
            runnerCancellationRequired: cancellation !== null,
            ...(cancellation ? {
              cancellationOperationId: cancellation.operationId,
              targetCommandId: cancellation.command.payload.targetCommandId,
            } : {}),
          },
        });
        if (cancellation) {
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "RUNNER_CANCEL_INTENT",
            attemptId: attempt?.id,
            eventIdempotencyKey: `runner-cancel:${cancellation.operationId}:intent`,
            payloadJson: {
              schemaVersion: "runner-cancellation.v1",
              operationId: cancellation.operationId,
              tenantId: job.tenantId,
              workerJobId: job.id,
              attempt: job.attempt,
              fencingVersion: job.fencingVersion,
              originalOperationKey: operationKey,
              cancellationRequestEventKey: requestEventKey,
              targetCommandId: cancellation.command.payload.targetCommandId,
              command: cancellation.command as unknown as Record<string, unknown>,
              actorId,
            },
          });
          await repo.insertOutbox({
            workerJobId: jobId,
            attemptId: attempt?.id ?? null,
            envelopeVersion: "runner-cancel-v1",
            envelopeJson: {
              kind: "runner.cancel.v1",
              operationId: cancellation.operationId,
              command: cancellation.command as unknown as Record<string, unknown>,
            },
            dedupeKey: `runner-cancel:${cancellation.operationId}`,
            nextAttemptAt: new Date(),
          });
        }
        if (actionId)
          await finishOperatorAction(repo, actionId, {
            accepted: true,
            phase: "requested",
            jobId,
          });
        return cancellation !== null;
      });
    },

    async finalizeCancel(
      jobId: string,
      reason = "cancelled_by_request",
      actionId?: string,
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<void> {
      if (actionId !== undefined) validateActionId(actionId);
      const safeReason = sanitizeJobErrorMessage(
        reason,
        2000,
        "cancelled_by_request"
      );
      await repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return;
        assertJobMutationScope(job, scope);
        if (job.status === "cancelled") {
          if (actionId)
            await finishOperatorAction(repo, actionId, {
              accepted: true,
              phase: "cancelled",
              jobId,
            });
          return;
        }
        if (["succeeded", "failed", "expired"].includes(job.status))
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job cannot be cancelled in its current state"
          );
        const keyPrefix = actionId
          ? `operator:${actionId}`
          : `cancel:${jobId}:${job.attempt}`;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            status: "cancelled",
            statusReason: safeReason,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: new Date(),
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job changed while finalizing cancellation"
          );
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: `cancelled:${safeReason}`,
          cancelledAt: new Date(),
        });
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: new Date(),
              terminalClass: "cancelled",
              recoveryReason: safeReason.slice(0, 500),
            },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "CANCELLED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `${keyPrefix}:cancelled`,
          payloadJson: { reason: safeReason.slice(0, 500), actionId, actorId },
        });
      });
    },

    async reconcileCancellationRequest(
      jobId: string
    ): Promise<"finalized" | "pending" | "ignored"> {
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job || job.status === "cancelled") return "ignored";
        if (!job.statusReason?.startsWith("cancel_requested:"))
          return "ignored";
        if (["succeeded", "failed", "expired"].includes(job.status))
          return "ignored";
        const requestEvent = await repo.findEventByIdempotency(
          jobId,
          `cancel:${jobId}:${job.attempt}:requested`
        );
        if (requestEvent?.payloadJson?.runnerCancellationRequired === true)
          return "pending";
        const reason =
          job.statusReason.slice("cancel_requested:".length).slice(0, 2000) ||
          "cancelled_by_request";
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedAttempt: job.attempt,
          values: {
            status: "cancelled",
            statusReason: reason,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: new Date(),
          },
        });
        if (!updated) return "ignored";
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: `cancelled:${reason}`,
          cancelledAt: new Date(),
        });
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: new Date(),
              terminalClass: "cancelled",
              recoveryReason: reason,
            },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "CANCELLED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `cancel:${jobId}:${job.attempt}:cancelled`,
          payloadJson: { reason, recovered: true },
        });
        return "finalized";
      });
    },

    async cancel(
      jobId: string,
      reason = "cancelled_by_request",
      actionId?: string,
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<void> {
      try {
        const runnerCancellationRequired = await this.requestCancel(
          jobId, reason, actionId, actorId, scope
        );
        if (runnerCancellationRequired) return;
      } catch (error) {
        if (
          !(error instanceof JobControlPlaneError) ||
          error.code !== "JOB_STATE_CONFLICT"
        )
          throw error;
        const current = await this.getStatus(jobId, scope);
        // Another actor may have completed/cancelled the job between the
        // caller's read and this command. Cancellation is idempotent at the
        // control-plane boundary; a terminal winner is already the desired
        // outcome and must not become a user-visible failure.
        if (
          !current ||
          ["succeeded", "failed", "cancelled", "expired"].includes(
            current.status
          )
        )
          return;
        if (current.statusReason?.startsWith("cancel_requested:")) {
          await this.reconcileCancellationRequest(jobId);
          return;
        }
        throw error;
      }
      try {
        await this.finalizeCancel(jobId, reason, actionId, actorId, scope);
      } catch (error) {
        if (
          !(error instanceof JobControlPlaneError) ||
          error.code !== "JOB_STATE_CONFLICT"
        )
          throw error;
        const current = await this.getStatus(jobId, scope);
        if (
          !current ||
          ["succeeded", "failed", "cancelled", "expired"].includes(
            current.status
          )
        )
          return;
        if (current.statusReason?.startsWith("cancel_requested:")) {
          await this.reconcileCancellationRequest(jobId);
          return;
        }
        throw error;
      }
      const cancelledJob = typeof repository.findJob === "function"
        ? await repository.findJob(jobId)
        : undefined;
      if (cancelledJob?.jobType) {
        try {
          await runJobSettlementHooks({ jobId, jobType: cancelledJob.jobType });
        } catch (hookError) {
          console.error("[Feature186] post-cancellation hook failed", {
            jobId,
            jobType: cancelledJob.jobType,
            error: hookError instanceof Error ? hookError.message.slice(0, 300) : "unknown_error",
          });
        }
      }
    },

    async makeRetryDue(
      jobId: string,
      actionId?: string,
      actorId?: number,
      reason = "retry_due",
      scope?: JobMutationScope
    ): Promise<boolean> {
      if (actionId !== undefined) validateActionId(actionId);
      const safeReason = sanitizeJobErrorMessage(reason, 2000, "retry_due");
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        const existingAction = actionId
          ? await repo.findAction(actionId)
          : null;
        if (existingAction) {
          if (
            existingAction.workerJobId !== jobId ||
            existingAction.command !== "requeue" ||
            existingAction.reason !== safeReason.slice(0, 500)
          ) {
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Action key was already used for another command or target"
            );
          }
          assertJobMutationScope(job, scope);
          return true;
        }
        assertJobMutationScope(job, scope);
        const currentAttempt = job
          ? await repo.findAttempt(jobId, job.attempt)
          : null;
        const existingOutbox = job
          ? await repo.findOutboxForAttempt(jobId, currentAttempt?.id)
          : null;
        const isQuarantinedDispatchRecovery =
          job?.status === "queued" &&
          job.operatorReviewRequired &&
          Boolean(actionId) &&
          existingOutbox?.quarantinedAt !== null &&
          existingOutbox?.quarantinedAt !== undefined &&
          existingOutbox.operatorReviewReason ===
            "adapter_contract_unsupported";
        if (
          !job ||
          (job.status !== "retry_scheduled" && !isQuarantinedDispatchRecovery)
        )
          return false;
        if (
          actionId &&
          !(await prepareOperatorAction(repo, {
            actionId,
            jobId,
            command: "requeue",
            reason: safeReason,
            actorId,
            authorizationScope: scope?.authorizationScope,
            job,
          }))
        )
          return true;
        if (job.operatorReviewRequired && !actionId) return false;
        if (job.statusReason?.startsWith("cancel_requested:")) return false;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            ...(job.status === "retry_scheduled"
              ? { status: "queued" }
              : {
                  statusReason: "operator_requeue:adapter_contract_unsupported",
                }),
            ...(job.jobType === "content_protection.protect"
              ? { runtimeType: CONTENT_PROTECTION_RUNTIME_TYPE }
              : {}),
            nextRetryAt: null,
            errorCode: null,
            errorMessage: null,
            failureReason: null,
            operatorReviewRequired: false,
            operatorReviewReason: null,
          },
        });
        if (!updated) return false;
        if (existingOutbox && !existingOutbox.publishedAt) {
          await repo.resetOutbox({
            id: existingOutbox.id,
            nextAttemptAt: new Date(),
          });
        } else if (!existingOutbox) {
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "DISPATCH_REQUESTED",
            attemptId: currentAttempt?.id,
            eventIdempotencyKey: `dispatch-requested:${jobId}:${job.attempt}:requeue`,
            payloadJson: {
              attempt: job.attempt,
              reason: actionId ? "operator_requeue" : "retry_due",
            },
          });
          await repo.insertOutbox({
            workerJobId: jobId,
            attemptId: currentAttempt?.id,
            envelopeVersion: job.contractVersion,
            envelopeJson: {
              jobId,
              businessAttempt: job.attempt,
              contractVersion: job.contractVersion,
              attemptId: currentAttempt?.id,
              reason: actionId ? "operator_requeue" : "retry_due",
            },
            dedupeKey: `job:${jobId}:attempt:${job.attempt}`,
            nextAttemptAt: new Date(),
          });
        }
        if (actionId)
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "OPERATOR_ACTION",
            eventIdempotencyKey: `operator:${actionId}:action`,
            payloadJson: {
              action: "requeue",
              reason: safeReason.slice(0, 500),
              actorId,
              targetAttempt: job.attempt,
              targetStatus: job.status,
            },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RECOVERED",
          eventIdempotencyKey: actionId
            ? `operator:${actionId}:requeue`
            : `retry-due:${jobId}:${job.attempt}`,
          payloadJson: {
            attempt: job.attempt,
            actionId,
            reason: safeReason.slice(0, 500),
          },
        });
        if (actionId)
          await finishOperatorAction(repo, actionId, {
            accepted: true,
            phase: "requeued",
            jobId,
          });
        return true;
      });
    },

    /**
     * Recover a checkpoint-bearing domain job after an evidence-backed
     * failure. This is deliberately narrower than `makeRetryDue`: it is the
     * only ordinary API that may reopen a review-gated failed story job or a
     * lease-expired story job, and it always creates exactly one new business
     * attempt plus one durable outbox intent on the same canonical job.
     */
    async recoverCheckpoint(
      jobId: string,
      actionId: string,
      reason: string,
      evidence: { checkpointDigest: string; completedEpisodeCount?: number },
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<boolean> {
      if (!actionId || !reason.trim() || reason.length > 500) {
        throw new JobControlPlaneError(
          "JOB_ACTION_INVALID",
          "Checkpoint recovery action is invalid"
        );
      }
      validateActionId(actionId);
      if (!/^[a-f0-9]{32,64}$/i.test(evidence.checkpointDigest)) {
        throw new JobControlPlaneError(
          "JOB_RECOVERY_EVIDENCE_INVALID",
          "Checkpoint recovery evidence is invalid"
        );
      }
      const safeReason = sanitizeJobErrorMessage(
        reason,
        500,
        "checkpoint_recovery"
      );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        const normalizedReason = safeReason;
        const existingAction = await repo.findAction(actionId);
        if (existingAction) {
          if (
            existingAction.workerJobId !== jobId ||
            existingAction.command !== "recover_checkpoint" ||
            existingAction.reason !== normalizedReason
          ) {
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Action key was already used for another command or target"
            );
          }
          assertJobMutationScope(job, scope);
          return true;
        }
        assertJobMutationScope(job, scope);
        if (!job || job.jobType !== "vertical_drama.story") return false;
        const recoverableFailed =
          job.status === "failed" && job.operatorReviewRequired;
        const recoverableLeaseExpiry =
          job.status === "expired" && job.errorCode === "LEASE_EXPIRED";
        if (!recoverableFailed && !recoverableLeaseExpiry) return false;
        if (job.attempt >= job.maxAttempts && !recoverableLeaseExpiry)
          return false;

        if (
          !(await prepareOperatorAction(repo, {
            actionId,
            jobId,
            command: "recover_checkpoint",
            reason: normalizedReason,
            actorId,
            authorizationScope: scope?.authorizationScope,
            job,
          }))
        )
          return true;

        const nextAttempt = job.attempt + 1;
        const nextAttemptId = randomUUID();
        const now = new Date();
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            status: "queued",
            attempt: nextAttempt,
            // A user-confirmed checkpoint recovery is one bounded new
            // attempt. The story-domain recovery counter caps these explicit
            // repairs; keep the canonical attempt ceiling in sync so the
            // recovered delivery can actually be claimed.
            maxAttempts: Math.max(job.maxAttempts, nextAttempt),
            nextRetryAt: null,
            statusReason: "checkpoint_recovery",
            operatorReviewRequired: false,
            operatorReviewReason: null,
            errorCode: null,
            errorMessage: null,
            failureReason: null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            heartbeatAt: null,
            startedAt: null,
            finishedAt: null,
          },
          allowTerminalRecovery: true,
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job changed while recovering checkpoint"
          );

        const previousAttempt = await repo.findAttempt(jobId, job.attempt);
        if (previousAttempt) {
          await repo.updateAttempt({
            attemptId: previousAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: "recovered",
              recoveryReason: normalizedReason,
            },
          });
        }
        await repo.insertAttempt({
          id: nextAttemptId,
          workerJobId: jobId,
          attempt: nextAttempt,
          leaseGeneration: 0,
          recoveryReason: normalizedReason,
        });
        const payload = {
          action: "recover_checkpoint",
          reason: normalizedReason,
          actorId,
          targetAttempt: job.attempt,
          nextAttempt,
          checkpointDigest: evidence.checkpointDigest,
          ...(evidence.completedEpisodeCount !== undefined
            ? { completedEpisodeCount: evidence.completedEpisodeCount }
            : {}),
        };
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "OPERATOR_ACTION",
          attemptId: previousAttempt?.id,
          eventIdempotencyKey: `operator:${actionId}:action`,
          payloadJson: payload,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RECOVERED",
          attemptId: nextAttemptId,
          eventIdempotencyKey: `operator:${actionId}:recovered`,
          payloadJson: payload,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "DISPATCH_REQUESTED",
          attemptId: nextAttemptId,
          eventIdempotencyKey: `dispatch-requested:${jobId}:${nextAttempt}:checkpoint-recovery`,
          payloadJson: { attempt: nextAttempt, reason: "checkpoint_recovery" },
        });
        await repo.insertOutbox({
          workerJobId: jobId,
          attemptId: nextAttemptId,
          envelopeVersion: job.contractVersion,
          envelopeJson: {
            jobId,
            businessAttempt: nextAttempt,
            attemptId: nextAttemptId,
            contractVersion: job.contractVersion,
            reason: "checkpoint_recovery",
          },
          dedupeKey: `job:${jobId}:attempt:${nextAttempt}:checkpoint-recovery`,
          nextAttemptAt: now,
        });
        await finishOperatorAction(repo, actionId, {
          accepted: true,
          phase: "checkpoint_recovered",
          jobId,
          attempt: nextAttempt,
          evidence: { checkpointDigest: evidence.checkpointDigest },
        });
        return true;
      });
    },

    /**
     * Recover a terminal job without creating a replacement canonical job.
     * Normal callers require the operator-review gate; the only unreviewed
     * exception is the exact, user-scoped fixed Remotion pre-submission
     * runtime regression encoded in `knownRuntime`. The action key and the
     * new attempt/outbox are committed in the same transaction so a repeated
     * repair request cannot double-dispatch.
     */
    async recoverReviewGatedJob(
      jobId: string,
      actionId: string,
      reason: string,
      evidence: {
        disposition: "pre_submission_failure" | "provider_operation_resolved";
        operationKey?: string;
        knownRuntime?: "remotion_revision_id" | "remotion_worker_runtime_repaired" | "vertical_drama_character_prompt_prestart_timeout" | "content_protection_provider" | "cloudflare_staging_compile" | "cloudflare_staging_bootstrap_receipt" | "cloudflare_staging_native_readback" | "cloudflare_staging_private_database_rejection" | "cloudflare_production_database_dispatch_quarantine" | "cloudflare_production_database_credential_guard" | "cloudflare_production_database_provider_recovery" | "cloudflare_production_database_readback_recovery" | "cloudflare_production_ingress_origin_binding" | "cloudflare_http_image_prebuild_rate_limit" | "cloudflare_native_runtime_prewrite";
        replacementGrantRef?: string;
        replacementGrantExpiresAt?: string;
      },
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<boolean> {
      validateActionId(actionId);
      if (!reason.trim() || reason.length > 500) {
        throw new JobControlPlaneError(
          "JOB_RECOVERY_EVIDENCE_INVALID",
          "Review recovery reason is invalid"
        );
      }
      if (
        !evidence ||
        !evidence.disposition ||
        (evidence.operationKey !== undefined &&
          (evidence.operationKey.length === 0 ||
            evidence.operationKey.length > 200)) ||
        (evidence.knownRuntime !== undefined &&
          evidence.knownRuntime !== "remotion_revision_id" &&
          evidence.knownRuntime !== "remotion_worker_runtime_repaired" &&
          evidence.knownRuntime !== "vertical_drama_character_prompt_prestart_timeout" &&
          evidence.knownRuntime !== "content_protection_provider" &&
          evidence.knownRuntime !== "cloudflare_staging_compile" &&
          evidence.knownRuntime !== "cloudflare_staging_bootstrap_receipt" &&
          evidence.knownRuntime !== "cloudflare_staging_native_readback" &&
          evidence.knownRuntime !== "cloudflare_staging_private_database_rejection" &&
          evidence.knownRuntime !== "cloudflare_production_database_dispatch_quarantine" &&
          evidence.knownRuntime !== "cloudflare_production_database_credential_guard" &&
          evidence.knownRuntime !== "cloudflare_production_database_provider_recovery" &&
          evidence.knownRuntime !== "cloudflare_production_database_readback_recovery" &&
          evidence.knownRuntime !== "cloudflare_production_ingress_origin_binding" &&
          evidence.knownRuntime !== "cloudflare_http_image_prebuild_rate_limit" &&
          evidence.knownRuntime !== "cloudflare_native_runtime_prewrite") ||
        (evidence.replacementGrantRef !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(evidence.replacementGrantRef)) ||
        (evidence.replacementGrantExpiresAt !== undefined && !Number.isFinite(Date.parse(evidence.replacementGrantExpiresAt)))
      ) {
        throw new JobControlPlaneError(
          "JOB_RECOVERY_EVIDENCE_INVALID",
          "Review recovery evidence is invalid"
        );
      }
      const safeReason = sanitizeJobErrorMessage(
        reason,
        500,
        "operator_review_recovery"
      );
      const actionReason = `${safeReason}:${evidence.disposition}${evidence.knownRuntime ? `:${evidence.knownRuntime}` : ""}${evidence.replacementGrantRef ? `:${evidence.replacementGrantRef}` : ""}${evidence.replacementGrantExpiresAt ? `:${evidence.replacementGrantExpiresAt}` : ""}`;
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        const existingAction = await repo.findAction(actionId);
        if (existingAction) {
          if (
            existingAction.workerJobId !== jobId ||
            existingAction.command !== "recover_review" ||
            existingAction.reason !== actionReason
          ) {
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Action key was already used for another command or target"
            );
          }
          assertJobMutationScope(job, scope);
          return true;
        }
        assertJobMutationScope(job, scope);
        const failureText = job
          ? [
              job.errorCode,
              job.errorMessage,
              job.failureReason,
              job.statusReason,
            ]
              .filter((value): value is string => typeof value === "string")
              .join(" ")
          : "";
        const knownRemotionRevisionFailure =
          evidence.knownRuntime === "remotion_revision_id" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          job?.jobType === "remotion_render_video" &&
          failureText.includes("revisionId is not defined");
        // The render never reached a worker: the deployed runtime did not
        // advertise its requested post-pass contract. Allow one same-job
        // recovery after the owner installs the repaired runtime, while
        // rejecting any job that had a worker, lease, heartbeat, or execution.
        const knownRemotionWorkerRuntimeRecovery =
          evidence.knownRuntime === "remotion_worker_runtime_repaired" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          actorId === job?.requestedByUserId &&
          scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "remotion_render_video" &&
          job.status === "expired" &&
          job.statusReason === "job_deadline" &&
          job.errorCode === "JOB_DEADLINE_EXPIRED" &&
          job.workerId == null &&
          job.startedAt == null &&
          job.heartbeatAt == null &&
          job.fencingVersion === 0 &&
          job.leaseOwnerToken == null &&
          job.leaseExpiresAt == null &&
          job.attempt === 1 &&
          job.maxAttempts === 1;
        // A character prompt that exhausted its queue window without a lease
        // may use exactly one owner-scoped same-job retry. It must never have
        // reached worker/provider execution, and the retry carries its own
        // bounded deadline window while retaining the canonical job identity.
        const knownVerticalDramaCharacterPromptPrestartRecovery =
          evidence.knownRuntime === "vertical_drama_character_prompt_prestart_timeout" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          actorId === job?.requestedByUserId &&
          scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "vertical_drama.character_prompt" &&
          job.contractVersion === "feature-186-v1" &&
          job.runtimeType === "node_job_worker" &&
          job.executionClass === "long" &&
          job.status === "expired" &&
          job.statusReason === "job_deadline" &&
          job.errorCode === "JOB_DEADLINE_EXPIRED" &&
          !job.operatorReviewRequired &&
          job.workerId == null &&
          job.startedAt == null &&
          job.heartbeatAt == null &&
          job.fencingVersion === 0 &&
          job.leaseOwnerToken == null &&
          job.leaseExpiresAt == null &&
          job.attempt === 1 &&
          job.maxAttempts === 3 &&
          typeof job.inputJson?.jobId === "string" &&
          job.inputJson.jobId.length > 0;
        const knownCloudflareCompileRejection =
          evidence.knownRuntime === "cloudflare_staging_compile" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          job?.jobType === "cloudflare.staging.deploy" &&
          job?.errorCode === "CLOUDFLARE_HTTP_400_API_10021";
        const knownCloudflareBootstrapReceipt =
          evidence.knownRuntime === "cloudflare_staging_bootstrap_receipt" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          job?.jobType === "cloudflare.staging.deploy" &&
          job?.inputJson?.action === "bootstrap" &&
          job?.inputJson?.targetId === "smartspec-cloudflare-staging" &&
          job?.errorCode === "CLOUDFLARE_BOOTSTRAP_EXISTING_WORKER_DENIED";
        const knownProtectionProviderFailure =
          evidence.knownRuntime === "content_protection_provider" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "worker_jobs.user_retry" &&
          job?.jobType === "content_protection.protect" &&
          ["failed", "expired"].includes(job?.status ?? "") &&
          [
            "PROTECTION_PROVIDER_CAPABILITY_UNAVAILABLE",
            "JOB_DEADLINE_EXPIRED",
            "JOB_TIMEOUT",
            "Job deadline has elapsed",
            "Job hard deadline has elapsed",
          ].some(marker => failureText.includes(marker));
        // One explicit recovery of the original, single-attempt provisioning
        // job. Its executor retains the original grant and persisted resource
        // checkpoint, so verification never adopts another job's resources.
        const knownNativeReadbackFailure =
          evidence.knownRuntime === "cloudflare_staging_native_readback" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "worker_jobs.admin_requeue" &&
          job?.jobType === "cloudflare.staging.native.provision" &&
          job.contractVersion === "cloudflare-staging-native-provision-v1" &&
          job.status === "failed" && job.attempt === 1 && job.maxAttempts === 1 &&
          ["NATIVE_PROVIDER_READBACK_MISMATCH", "NATIVE_CREATED_WORKFLOW_INVALID"].includes(job.errorCode ?? "") &&
          typeof job.inputJson?.planDigest === "string" && /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          evidence.operationKey === `native-provision:${job.id}:${job.inputJson.planDigest}`;
        // A definite client rejection did not create Hyperdrive. The executor
        // still verifies its encrypted step checkpoint and every prior resource
        // before resuming; uncertain writes retain their own review fence.
        const knownPrivateDatabaseRejection =
          evidence.knownRuntime === "cloudflare_staging_private_database_rejection" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "worker_jobs.admin_requeue" &&
          job?.jobType === "cloudflare.staging.private_database.provision" &&
          job.contractVersion === "cloudflare-staging-private-db-v1" &&
          job.status === "failed" && job.errorCode === "PRIVATE_DATABASE_HTTP_400" &&
          typeof job.inputJson?.planDigest === "string" && /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          evidence.operationKey === `private-database:${job.id}:${job.inputJson.planDigest}`;
        const knownProductionDatabaseDispatchQuarantine =
          evidence.knownRuntime === "cloudflare_production_database_dispatch_quarantine" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "infrastructure.cloudflare_production_database_recover" &&
          job?.jobType === "cloudflare.production.database.provision" &&
          job.contractVersion === "cloudflare-prod-db-provision-v1" &&
          job.status === "expired" && job.errorCode === "JOB_DEADLINE_EXPIRED" &&
          job.operatorReviewRequired && job.operatorReviewReason === "adapter_contract_unsupported" &&
          job.attempt < job.maxAttempts && job.startedAt == null && job.heartbeatAt == null &&
          job.fencingVersion === 0 && typeof job.inputJson?.planDigest === "string" &&
          /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          typeof evidence.replacementGrantRef === "string" &&
          typeof evidence.replacementGrantExpiresAt === "string" &&
          Date.parse(evidence.replacementGrantExpiresAt) > Date.now() &&
          Date.parse(evidence.replacementGrantExpiresAt) <= Date.now() + 15 * 60_000 &&
          evidence.operationKey === `production-database-dispatch:${job.id}:${job.inputJson.planDigest}`;
        // One NEW authenticated Owner action may authorize one additional
        // attempt after the definite void-credential guard defect. This is not
        // an automatic retry or reuse of the exhausted two-attempt authority.
        const knownProductionDatabaseCredentialGuard =
          evidence.knownRuntime === "cloudflare_production_database_credential_guard" &&
          evidence.disposition === "pre_submission_failure" &&
          scope?.authorizationScope === "infrastructure.cloudflare_production_database_guard_reauthorize" &&
          actorId === job?.requestedByUserId && scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "cloudflare.production.database.provision" && job.contractVersion === "cloudflare-prod-db-provision-v1" &&
          job.status === "failed" && job.errorCode === "CLOUDFLARE_PRODUCTION_DATABASE_CREDENTIAL_UNAVAILABLE" &&
          job.attempt === 2 && job.maxAttempts === 2 && job.fencingVersion === 1 && job.leaseOwnerToken == null &&
          job.leaseExpiresAt == null && typeof job.inputJson?.planDigest === "string" && /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          typeof evidence.replacementGrantRef === "string" && evidence.replacementGrantRef !== job.inputJson.grantRef &&
          typeof evidence.replacementGrantExpiresAt === "string" && Date.parse(evidence.replacementGrantExpiresAt) > Date.now() &&
          Date.parse(evidence.replacementGrantExpiresAt) <= Date.now() + 15 * 60_000 &&
          evidence.operationKey === `production-database-credential-guard:${job.id}:${job.inputJson.planDigest}`;
        // Exactly one fresh Owner-authorized recovery of the original CF2015
        // job. The API reconciles its encrypted VPC checkpoint before renewal;
        // the executor independently rechecks grant, checkpoint and provider state.
        const knownProductionDatabaseProviderRecovery =
          evidence.knownRuntime === "cloudflare_production_database_provider_recovery" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "infrastructure.cloudflare_production_database_provider_reauthorize" &&
          actorId === job?.requestedByUserId && scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "cloudflare.production.database.provision" && job.contractVersion === "cloudflare-prod-db-provision-v1" &&
          job.status === "failed" && job.errorCode === "CLOUDFLARE_PRODUCTION_DATABASE_HTTP_400_CF_2015" &&
          job.attempt === 3 && job.maxAttempts === 3 && job.leaseOwnerToken == null && job.leaseExpiresAt == null &&
          typeof job.inputJson?.planDigest === "string" && /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          typeof evidence.replacementGrantRef === "string" && evidence.replacementGrantRef !== job.inputJson.grantRef &&
          typeof evidence.replacementGrantExpiresAt === "string" && Date.parse(evidence.replacementGrantExpiresAt) > Date.now() &&
          Date.parse(evidence.replacementGrantExpiresAt) <= Date.now() + 15 * 60_000 &&
          evidence.operationKey === `production-database-provider:${job.id}:${job.inputJson.planDigest}`;
        // One further Owner-scoped recovery is allowed only after Attempt 4
        // created the exact checkpoint-owned Hyperdrive but failed its readback
        // because Cloudflare returned an empty optional mTLS object.
        const knownProductionDatabaseReadbackRecovery =
          evidence.knownRuntime === "cloudflare_production_database_readback_recovery" &&
          evidence.disposition === "provider_operation_resolved" &&
          scope?.authorizationScope === "infrastructure.cloudflare_production_database_provider_reauthorize" &&
          actorId === job?.requestedByUserId && scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "cloudflare.production.database.provision" && job.contractVersion === "cloudflare-prod-db-provision-v1" &&
          job.status === "failed" && job.errorCode === "CLOUDFLARE_PRODUCTION_HYPERDRIVE_READBACK_MISMATCH" &&
          job.attempt === 4 && job.maxAttempts === 4 && job.fencingVersion === 3 &&
          job.leaseOwnerToken == null && job.leaseExpiresAt == null &&
          typeof job.inputJson?.planDigest === "string" && /^[a-f0-9]{64}$/.test(job.inputJson.planDigest) &&
          typeof evidence.replacementGrantRef === "string" && evidence.replacementGrantRef !== job.inputJson.grantRef &&
          typeof evidence.replacementGrantExpiresAt === "string" && Date.parse(evidence.replacementGrantExpiresAt) > Date.now() &&
          Date.parse(evidence.replacementGrantExpiresAt) <= Date.now() + 15 * 60_000 &&
          evidence.operationKey === `production-database-provider-readback:${job.id}:${job.inputJson.planDigest}:attempt:5`;
        // The original ingress grant binds the job, not an attempt count. One
        // definite pre-provider wiring failure may resume under that SAME live
        // grant/deadline; no replacement authority or traffic scope is created.
        const knownIngressOriginBinding = evidence.knownRuntime === "cloudflare_production_ingress_origin_binding" &&
          ["pre_submission_failure","provider_operation_resolved"].includes(evidence.disposition) && scope?.authorizationScope === "infrastructure.cloudflare_production_ingress_technical_recovery" &&
          actorId == null && scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "cloudflare.production.deploy" && job.contractVersion === "cloudflare-production-ingress-v1" &&
          job.status === "failed" && (([1,2].includes(job.attempt) && job.errorCode === "CLOUDFLARE_PRODUCTION_ORIGIN_GRANT_REQUIRED" && evidence.disposition === "pre_submission_failure") ||
            (job.attempt === 3 && job.errorCode === "CLOUDFLARE_PRODUCTION_INGRESS_APPLICATION_PROBE_FAILED" && evidence.disposition === "provider_operation_resolved")) && job.maxAttempts === job.attempt && job.fencingVersion === job.attempt && job.leaseOwnerToken == null &&
          job.inputJson?.action === "ingress-canary" && evidence.replacementGrantRef === job.inputJson.grantRef &&
          typeof evidence.replacementGrantExpiresAt === "string" && Date.parse(evidence.replacementGrantExpiresAt) > Date.now()+300000 &&
          new Date(job.createdAt).getTime()+900000 > Date.now()+300000 &&
          evidence.operationKey === `ingress-origin-binding:${job.id}:${job.inputJson.buildDigest}`;
        // Technical recovery of the same admitted image job, before any
        // publication intent. The service verifies the live original grant and
        // empty checkpoint; no replacement grant or extra attempt is issued.
        const knownImagePrebuildRateLimit = evidence.knownRuntime === "cloudflare_http_image_prebuild_rate_limit" &&
          evidence.disposition === "pre_submission_failure" && scope?.authorizationScope === "infrastructure.cloudflare_http_image_technical_recovery" &&
          actorId == null && scope.requestedByUserId === job?.requestedByUserId &&
          job?.jobType === "cloudflare.staging.http.image.provision" && job.contractVersion === "cloudflare-staging-http-image-v1" &&
          job.status === "failed" && job.operatorReviewRequired && job.errorCode === "CloudflareHttpImageError" &&
          job.errorMessage === "HTTP_IMAGE_AUTHORITY_DENIED" && job.attempt === 1 && job.maxAttempts === 2 &&
          job.fencingVersion === 1 && job.leaseOwnerToken == null && job.leaseExpiresAt == null &&
          evidence.replacementGrantRef === job.inputJson?.grantRef &&
          typeof evidence.replacementGrantExpiresAt === "string" && Date.parse(evidence.replacementGrantExpiresAt) > Date.now()+480000 &&
          evidence.operationKey === `http-image-prebuild:${job.id}:${job.inputJson?.planDigest}`;
        // One technical recovery before any role/provider/compute mutation.
        // The trusted runtime service verifies the original live Owner intent,
        // encrypted PREPARING checkpoint and unchanged reviewed plan. No new
        // intent, image, paid-start budget or traffic scope is issued. Recovery
        // dispatch is bounded by the unchanged original Owner intent expiry.
        const knownNativeRuntimePrewrite = evidence.knownRuntime === "cloudflare_native_runtime_prewrite" &&
          evidence.disposition === "pre_submission_failure" && actorId == null &&
          scope?.authorizationScope === "infrastructure.cloudflare_native_runtime_technical_recovery" &&
          scope.requestedByUserId === job?.requestedByUserId && job?.jobType === "cloudflare.production.native.runtime.verify" &&
          job.contractVersion === "cloudflare-native-runtime-verify-v1" && job.status === "failed" &&
          job.errorCode === "HTTP_RUNTIME_PROVIDER_HTTP_200" && job.attempt === 1 && job.maxAttempts === 1 &&
          job.fencingVersion === 1 && job.leaseOwnerToken == null && job.leaseExpiresAt == null &&
          evidence.replacementGrantRef === job.id && typeof evidence.replacementGrantExpiresAt === "string" &&
          Date.parse(evidence.replacementGrantExpiresAt) > Date.now() + 15 * 60_000 &&
          Date.parse(evidence.replacementGrantExpiresAt) <= new Date(job.createdAt).getTime() + 45 * 60_000 &&
          evidence.operationKey === `native-runtime-prewrite:${job.id}:${job.inputJson?.planDigest}`;
        if (
          !job ||
          (evidence.knownRuntime === "cloudflare_http_image_prebuild_rate_limit" && !knownImagePrebuildRateLimit) ||
          (evidence.knownRuntime === "cloudflare_native_runtime_prewrite" && !knownNativeRuntimePrewrite) ||
          (job.jobType === "cloudflare.production.native.runtime.verify" && !knownNativeRuntimePrewrite) ||
          (job.jobType === "cloudflare.production.database.provision" && !knownProductionDatabaseDispatchQuarantine && !knownProductionDatabaseCredentialGuard && !knownProductionDatabaseProviderRecovery && !knownProductionDatabaseReadbackRecovery) ||
          !["failed", "expired"].includes(job.status) ||
          (!job.operatorReviewRequired &&
            !knownRemotionRevisionFailure &&
            !knownRemotionWorkerRuntimeRecovery &&
            !knownVerticalDramaCharacterPromptPrestartRecovery &&
            !knownProtectionProviderFailure &&
            !knownCloudflareCompileRejection &&
            !knownCloudflareBootstrapReceipt &&
            !knownNativeReadbackFailure &&
            !knownPrivateDatabaseRejection &&
            !knownProductionDatabaseDispatchQuarantine && !knownProductionDatabaseCredentialGuard && !knownProductionDatabaseProviderRecovery && !knownProductionDatabaseReadbackRecovery && !knownIngressOriginBinding && !knownNativeRuntimePrewrite) ||
          (job.attempt >= job.maxAttempts && !knownRemotionWorkerRuntimeRecovery && !knownNativeReadbackFailure && !knownProductionDatabaseCredentialGuard && !knownProductionDatabaseProviderRecovery && !knownProductionDatabaseReadbackRecovery && !knownIngressOriginBinding && !knownNativeRuntimePrewrite)
        )
          return false;

        if (
          !(await prepareOperatorAction(repo, {
            actionId,
            jobId,
            command: "recover_review",
            reason: actionReason,
            actorId,
            authorizationScope: scope?.authorizationScope,
            job,
          }))
        )
          return true;

        const previousAttempt = await repo.findAttempt(jobId, job.attempt);
        const nextAttempt = job.attempt + 1;
        const nextAttemptId = randomUUID();
        const now = new Date();
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            status: "queued",
            ...(job.jobType === "content_protection.protect"
              ? { runtimeType: CONTENT_PROTECTION_RUNTIME_TYPE }
              : {}),
            attempt: nextAttempt,
            nextRetryAt: null,
            statusReason: "operator_review_recovery",
            ...(knownRemotionWorkerRuntimeRecovery ? {
              retryPolicyJson: {
                ...job.retryPolicyJson,
                remotionRuntimeRecovery: {
                  attempt: nextAttempt,
                  retrySource: "unassigned_runtime_contract",
                  authorizedAt: now.toISOString(),
                  expiresAt: new Date(now.getTime() + Math.min(Math.max(job.timeoutSeconds, 60) * 1000, 60 * 60_000)).toISOString(),
                },
              },
            } : {}),
            ...(knownVerticalDramaCharacterPromptPrestartRecovery ? {
              retryPolicyJson: {
                ...job.retryPolicyJson,
                verticalDramaCharacterPromptRecovery: {
                  attempt: nextAttempt,
                  authorizedAt: now.toISOString(),
                  expiresAt: new Date(now.getTime() + VERTICAL_DRAMA_CHARACTER_PROMPT_DEADLINE_MS).toISOString(),
                },
              },
            } : {}),
            ...((knownProductionDatabaseDispatchQuarantine || knownProductionDatabaseCredentialGuard || knownProductionDatabaseProviderRecovery || knownProductionDatabaseReadbackRecovery)
              ? { inputJson: { ...job.inputJson, grantRef: evidence.replacementGrantRef },
                  retryPolicyJson: { ...job.retryPolicyJson, productionDatabaseRecovery: {
                    attempt: nextAttempt, grantRef: evidence.replacementGrantRef, authorizedAt: now.toISOString(),
                    expiresAt: new Date(Math.min(Date.parse(evidence.replacementGrantExpiresAt!), now.getTime() + 12 * 60_000)).toISOString(),
                  } } }
              : {}),
            ...((knownRemotionWorkerRuntimeRecovery || knownVerticalDramaCharacterPromptPrestartRecovery || knownNativeReadbackFailure || knownProductionDatabaseCredentialGuard || knownProductionDatabaseProviderRecovery || knownProductionDatabaseReadbackRecovery || knownIngressOriginBinding || knownNativeRuntimePrewrite) ? { maxAttempts: nextAttempt } : {}),
            ...(knownNativeRuntimePrewrite ? { retryPolicyJson: { ...job.retryPolicyJson, httpRuntimePrewriteRecovery: {
              attempt: nextAttempt, intentId: job.id, planDigest: job.inputJson.planDigest,
              authorizedAt: now.toISOString(), expiresAt: new Date(Math.min(Date.parse(evidence.replacementGrantExpiresAt!), now.getTime() + 20 * 60_000)).toISOString(),
            } } } : {}),
            ...(knownImagePrebuildRateLimit ? { retryPolicyJson: { ...job.retryPolicyJson, httpImagePrebuildRecovery: {
              attempt: nextAttempt, grantRef: evidence.replacementGrantRef, authorizedAt: now.toISOString(),
              expiresAt: new Date(Math.min(Date.parse(evidence.replacementGrantExpiresAt!), now.getTime()+10*60_000)).toISOString(),
            } } } : {}),
            errorCode: null,
            errorMessage: null,
            failureReason: null,
            operatorReviewRequired: false,
            operatorReviewReason: null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            heartbeatAt: null,
            startedAt: null,
            finishedAt: null,
          },
          allowTerminalRecovery: true,
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job changed while recovering operator review"
          );

        if (previousAttempt) {
          await repo.updateAttempt({
            attemptId: previousAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: "recovered",
              recoveryReason: safeReason,
            },
          });
        }
        await repo.insertAttempt({
          id: nextAttemptId,
          workerJobId: jobId,
          attempt: nextAttempt,
          leaseGeneration: 0,
          recoveryReason: safeReason,
        });
        const payload = {
          action: "recover_review",
          reason: safeReason,
          actorId,
          targetAttempt: job.attempt,
          nextAttempt,
          previousErrorCode: job.errorCode ?? null,
          recoveryDisposition: evidence.disposition,
          ...(evidence.knownRuntime
            ? { knownRuntime: evidence.knownRuntime }
            : {}),
          ...(evidence.operationKey
            ? { operationKey: evidence.operationKey }
            : {}),
        };
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "OPERATOR_ACTION",
          attemptId: previousAttempt?.id,
          eventIdempotencyKey: `operator:${actionId}:action`,
          payloadJson: payload,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RECOVERED",
          attemptId: nextAttemptId,
          eventIdempotencyKey: `operator:${actionId}:recovered`,
          payloadJson: payload,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "DISPATCH_REQUESTED",
          attemptId: nextAttemptId,
          eventIdempotencyKey: `dispatch-requested:${jobId}:${nextAttempt}:review-recovery`,
          payloadJson: {
            attempt: nextAttempt,
            reason: "operator_review_recovery",
          },
        });
        await repo.insertOutbox({
          workerJobId: jobId,
          attemptId: nextAttemptId,
          envelopeVersion: job.contractVersion,
          envelopeJson: {
            jobId,
            businessAttempt: nextAttempt,
            attemptId: nextAttemptId,
            contractVersion: job.contractVersion,
            reason: "operator_review_recovery",
          },
          dedupeKey: `job:${jobId}:attempt:${nextAttempt}:review-recovery`,
          nextAttemptAt: now,
        });
        await finishOperatorAction(repo, actionId, {
          accepted: true,
          phase: "review_recovered",
          jobId,
          attempt: nextAttempt,
          evidence: { disposition: evidence.disposition },
        });
        return true;
      });
    },

    async forceFail(
      jobId: string,
      reason: string,
      actionId: string,
      actorId?: number,
      scope?: JobMutationScope
    ): Promise<void> {
      validateActionId(actionId);
      const safeReason = sanitizeJobErrorMessage(
        reason,
        2000,
        "operator_force_fail"
      );
      await repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        assertJobMutationScope(job, scope);
        const existingAction = await repo.findAction(actionId);
        if (existingAction) {
          if (
            existingAction.workerJobId !== jobId ||
            existingAction.command !== "force_fail" ||
            existingAction.reason !== safeReason.slice(0, 500)
          ) {
            throw new JobControlPlaneError(
              "IDEMPOTENCY_CONFLICT",
              "Action key was already used for another command or target"
            );
          }
          return;
        }
        if (
          !job ||
          ["succeeded", "failed", "cancelled", "expired"].includes(job.status)
        )
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job cannot be force-failed in its current state"
          );
        if (
          await repo.findEventByIdempotency(
            jobId,
            `operator:${actionId}:failed`
          )
        )
          return;
        if (
          !(await prepareOperatorAction(repo, {
            actionId,
            jobId,
            command: "force_fail",
            reason: safeReason,
            actorId,
            authorizationScope: scope?.authorizationScope,
            job,
          }))
        )
          return;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedTenantId: scope?.tenantId,
          expectedRequestedByUserId: scope?.requestedByUserId,
          expectedAttempt: job.attempt,
          values: {
            status: "failed",
            statusReason: "operator_force_fail",
            failureReason: safeReason,
            errorCode: "OPERATOR_FORCE_FAIL",
            errorMessage: safeReason,
            operatorReviewRequired: true,
            operatorReviewReason: safeReason.slice(0, 500),
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: new Date(),
          },
        });
        if (!updated)
          throw new JobControlPlaneError(
            "JOB_STATE_CONFLICT",
            "Job changed while force-failing"
          );
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: "failed:operator_force_fail",
          cancelledAt: new Date(),
        });
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: new Date(),
              terminalClass: "operator",
              recoveryReason: safeReason.slice(0, 500),
            },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "OPERATOR_ACTION",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `operator:${actionId}:action`,
          payloadJson: {
            action: "force_fail",
            reason: safeReason.slice(0, 500),
            actorId,
            targetAttempt: job.attempt,
            targetStatus: job.status,
          },
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "FAILED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `operator:${actionId}:failed`,
          payloadJson: {
            code: "OPERATOR_FORCE_FAIL",
            operatorReviewRequired: true,
          },
        });
        await finishOperatorAction(repo, actionId, {
          accepted: true,
          phase: "force_failed",
          jobId,
        });
      });
    },

    async failExternalWait(
      jobId: string,
      reason: string,
      operatorReviewRequired = true,
      now = new Date(),
      operationKey?: string,
      pollerLeaseTokenHash?: string,
      approvalDelivery?: Omit<
        Spec224ApprovalDeliveryReceiptInput,
        "acknowledged"
      >,
      failure?: { failureKind: "timeout" | "dispatch_failed" | "runner_failed" | "runner_unknown"; errorCode?: string }
    ): Promise<"failed" | "ignored"> {
      const failureKind = failure?.failureKind ?? "timeout";
      const safeReason = sanitizeJobErrorMessage(
        reason,
        2000,
        failureKind === "dispatch_failed"
          ? "runner_command_dispatch_failed"
          : failureKind === "runner_failed"
            ? "runner_execution_failed"
            : failureKind === "runner_unknown"
              ? "runner_execution_outcome_unknown"
            : "external_wait_timeout"
      );
      const failureCode = failureKind === "timeout"
        ? "EXTERNAL_WAIT_TIMEOUT"
        : (failure?.errorCode && /^[A-Z][A-Z0-9_]{1,100}$/.test(failure.errorCode)
          ? failure.errorCode
          : failureKind === "dispatch_failed"
            ? "RUNNER_COMMAND_DISPATCH_FAILED"
            : failureKind === "runner_unknown"
              ? "RUNNER_EXTERNAL_AGENT_OUTCOME_UNKNOWN"
              : "RUNNER_EXTERNAL_AGENT_FAILED");
      const failureReason = failureKind === "dispatch_failed"
        ? "external_dispatch_failed"
        : failureKind === "runner_failed"
          ? "external_runner_failed"
          : failureKind === "runner_unknown"
            ? "external_runner_outcome_unknown"
            : "external_wait_timeout";
      return repository.transaction(async repo => {
        if (operationKey)
          await repo.lockRunnerReceiptStream(jobId, operationKey);
        const job = await repo.findJob(jobId);
        if (!job || job.status !== "waiting_external") return "ignored";
        if (
          approvalDelivery &&
          (approvalDelivery.jobId !== jobId ||
            approvalDelivery.tenantId !== job.tenantId ||
            approvalDelivery.operationId !== operationKey)
        )
          return "ignored";
        if (operationKey) {
          const externalWait =
            job.progressJson &&
            typeof job.progressJson === "object" &&
            !Array.isArray(job.progressJson)
              ? (
                  job.progressJson as {
                    externalWait?: { operationKey?: string };
                  }
                ).externalWait
              : undefined;
          if (externalWait?.operationKey !== operationKey) return "ignored";
        }
        if (
          operationKey &&
          pollerLeaseTokenHash &&
          repo.assertProviderPollLease &&
          !(await repo.assertProviderPollLease({
            operationKey,
            pollerLeaseTokenHash,
          }))
        )
          return "ignored";
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            status: "failed",
            statusReason: failureReason,
            failureReason: safeReason,
            errorCode: failureCode,
            errorMessage: safeReason,
            operatorReviewRequired,
            finishedAt: now,
          },
        });
        if (!updated) return "ignored";
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: "failed",
              recoveryReason: safeReason.slice(0, 500),
            },
          });
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: `failed:${failureReason}`,
          cancelledAt: now,
        });
        if (failureKind === "timeout")
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "TIMEOUT",
            attemptId: currentAttempt?.id,
            eventIdempotencyKey: `external-timeout:${jobId}:${job.attempt}`,
            payloadJson: { reason: safeReason.slice(0, 500) },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "FAILED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `external-failed:${jobId}:${job.attempt}`,
          payloadJson: {
            code: failureCode,
            operatorReviewRequired,
          },
        });
        if (approvalDelivery) {
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "APPROVAL_DELIVERY_RECONCILED",
            eventIdempotencyKey:
              `spec224-approval-delivery:${approvalDelivery.deliveryId}`.slice(
                0,
                200
              ),
            payloadJson: {
              schemaVersion: "spec224.approval-decision.v1",
              approvalRequestId: approvalDelivery.approvalRequestId,
              operationId: approvalDelivery.operationId,
              decision: approvalDelivery.decision,
              deliveryId: approvalDelivery.deliveryId,
              decisionEpoch: approvalDelivery.decisionEpoch,
              payloadDigest: approvalDelivery.payloadDigest,
              result: approvalDelivery.result,
              recordedAt: now.toISOString(),
            },
          });
        }
        return "failed";
      });
    },

    /** Normalize a shared Runner receipt into the canonical job event ledger.
     * Runner never receives a database handle; terminal settlement is performed
     * by this control-plane boundary after the receipt has been fenced to the
     * exact external operation key. */
    async recordRunnerReceipt(input: {
      jobId: string;
      commandId: string;
      eventId: string;
      eventType: string;
      sequence: number;
      runnerId: string;
      runnerSessionId: string;
      /** Set only by the authenticated WSS route for a reconnect recovery report. */
      recoveryReporterSessionId?: string;
      /** Current authenticated WSS control-plane origin, required for recovery reports. */
      controlPlaneOrigin?: string;
      tenantId: string;
      payload?: Record<string, unknown>;
    }): Promise<"recorded" | "duplicate" | "late" | "ignored"> {
      if (
        !input.jobId.trim() ||
        !input.commandId.trim() ||
        !input.eventId.trim() ||
        !input.runnerId.trim() ||
        !input.runnerSessionId.trim()
      )
        return "ignored";
      if (!Number.isSafeInteger(input.sequence) || input.sequence < 1)
        return "ignored";
      if (input.payload)
        validateBoundedPayload(input.payload, "runner.receipt.payload");
      return repository.transaction(async repo => {
        const initialJob = await repo.findJob(input.jobId);
        if (!initialJob || initialJob.tenantId !== input.tenantId)
          return "ignored";
        const eventType = `RUNNER_${input.eventType}`.slice(0, 100);
        const recoveredFromRunnerSessionId =
          typeof input.payload?.recoveredFromRunnerSessionId === "string"
            ? input.payload.recoveredFromRunnerSessionId
            : undefined;
        const isCurrentSessionRecoveryReport =
          input.eventType === "UNKNOWN_OUTCOME" &&
          typeof input.recoveryReporterSessionId === "string" &&
          input.recoveryReporterSessionId === input.runnerSessionId &&
          typeof input.controlPlaneOrigin === "string" &&
          input.controlPlaneOrigin.length > 0 &&
          typeof recoveredFromRunnerSessionId === "string" &&
          recoveredFromRunnerSessionId.length > 0 &&
          recoveredFromRunnerSessionId !== input.runnerSessionId;
        const canonicalRunnerSessionId = isCurrentSessionRecoveryReport
          ? recoveredFromRunnerSessionId
          : input.runnerSessionId;
        const eventKey = boundedEventKey(
          "runner-receipt",
          input.commandId,
          input.eventId
        );
        const receiptPayload = {
          ...(input.payload ?? {}),
          commandId: input.commandId,
          eventId: input.eventId,
          sequence: input.sequence,
          runnerId: input.runnerId,
          runnerSessionId: canonicalRunnerSessionId,
          ...(isCurrentSessionRecoveryReport
            ? {
                recoveryReporterSessionId: input.recoveryReporterSessionId,
                recoveryReporterControlPlaneOrigin: input.controlPlaneOrigin,
              }
            : {}),
        };
        const receiptMatchesPersisted = (persisted: Record<string, unknown>) => {
          if (isDeepStrictEqual(persisted, receiptPayload)) return true;
          if (!isCurrentSessionRecoveryReport) return false;
          const persistedStable = { ...persisted };
          const currentStable = { ...receiptPayload };
          delete persistedStable.recoveryReporterSessionId;
          delete currentStable.recoveryReporterSessionId;
          return (
            persistedStable.runnerSessionId === recoveredFromRunnerSessionId &&
            isDeepStrictEqual(persistedStable, currentStable)
          );
        };
        const rejectCancellationReceipt = async (reason: string) => {
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "RUNNER_CANCEL_RECEIPT_REJECTED",
            eventIdempotencyKey: boundedEventKey("runner-cancel-receipt-rejected", input.commandId, input.eventId, reason),
            payloadJson: {
              schemaVersion: "runner-cancellation-rejection.v1",
              tenantId: input.tenantId,
              commandId: input.commandId,
              receiptEventId: input.eventId,
              eventType: input.eventType,
              reason,
            },
          });
          return "ignored" as const;
        };
        // A Runner may replay an exact receipt after settlement when the ACK
        // was lost. The original event and its continuation intent were
        // committed atomically, so acknowledge only an exact persisted match
        // before requiring the now-cleared externalWait projection.
        const earlyPriorReceipt = await repo.findEventByIdempotency(
          input.jobId,
          eventKey
        );
        if (
          earlyPriorReceipt &&
          earlyPriorReceipt.eventType === eventType &&
          receiptMatchesPersisted(earlyPriorReceipt.payloadJson ?? {})
        )
          return "duplicate";
        if (
          earlyPriorReceipt &&
          ["succeeded", "failed", "cancelled", "expired"].includes(
            initialJob.status
          )
        ) {
          const conflictingPayloadDigest = createHash("sha256")
            .update(JSON.stringify({ eventType, receiptPayload }), "utf8")
            .digest("hex");
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "RUNNER_RECEIPT_CONFLICT",
            eventIdempotencyKey: boundedEventKey(
              "runner-receipt-conflict",
              input.commandId,
              input.eventId,
              conflictingPayloadDigest
            ),
            payloadJson: {
              schemaVersion: "runner-receipt-conflict.v1",
              tenantId: input.tenantId,
              actorId: initialJob.requestedByUserId,
              commandId: input.commandId,
              receiptEventId: input.eventId,
              acceptedEventType: earlyPriorReceipt.eventType,
              conflictingEventType: eventType,
              conflictingPayloadDigest,
            },
          });
          return "ignored";
        }
        const cancellationOperationId = input.payload?.cancellationOperationId;
        const targetCommandId = input.payload?.targetCommandId;
        if (
          (typeof cancellationOperationId === "string" && typeof targetCommandId === "string") ||
          ["CANCEL_ACKNOWLEDGED", "UNKNOWN_OUTCOME", "COMMAND_REJECTED"].includes(input.eventType)
        ) {
          if (input.eventType === "CANCEL_ACKNOWLEDGED" && (typeof cancellationOperationId !== "string" || typeof targetCommandId !== "string"))
            return rejectCancellationReceipt("cancellation_correlation_missing");
          if (typeof cancellationOperationId === "string" && typeof targetCommandId === "string") {
            const intentKey = `runner-cancel:${cancellationOperationId}:intent`;
            const intent = await repo.findEventByIdempotency(input.jobId, intentKey);
            const intentPayload = intent?.payloadJson;
            const command = intentPayload?.command as Record<string, any> | undefined;
            const intentAttempt = intentPayload?.attempt;
            const intentFence = intentPayload?.fencingVersion;
            const operationKey = intentPayload?.originalOperationKey;
            if (
              intent?.eventType !== "RUNNER_CANCEL_INTENT" ||
              intentPayload?.operationId !== cancellationOperationId ||
              intentPayload?.tenantId !== input.tenantId ||
              intentPayload?.workerJobId !== input.jobId ||
              intentAttempt !== initialJob.attempt ||
              intentFence !== initialJob.fencingVersion ||
              command?.commandId !== input.commandId ||
              command?.runnerId !== input.runnerId ||
              command?.runnerSessionId !== input.runnerSessionId ||
              command?.payload?.targetCommandId !== targetCommandId ||
              command?.payload?.cancellationOperationId !== cancellationOperationId ||
              typeof operationKey !== "string" ||
              input.eventType === "CANCEL_ACKNOWLEDGED" && input.payload?.status !== "cancelled"
            ) return rejectCancellationReceipt("cancel_intent_or_binding_mismatch");
            await repo.lockRunnerReceiptStream(input.jobId, operationKey);
            const job = await repo.findJob(input.jobId);
            if (!job || job.tenantId !== input.tenantId || job.attempt !== intentAttempt || job.fencingVersion !== intentFence)
              return rejectCancellationReceipt("canonical_job_fence_mismatch");
            const progress = job.progressJson && typeof job.progressJson === "object"
              ? job.progressJson as { externalWait?: { operationKey?: unknown; metadata?: Record<string, unknown> } }
              : {};
            const metadata = progress.externalWait?.metadata ?? {};
            if (
              progress.externalWait?.operationKey !== operationKey ||
              metadata.commandId !== targetCommandId ||
              metadata.runnerId !== input.runnerId ||
              metadata.runnerSessionId !== input.runnerSessionId ||
              metadata.capabilitySnapshotId !== command.capabilitySnapshotId ||
              metadata.capabilitySnapshotRevision !== command.capabilitySnapshotRevision
            ) return rejectCancellationReceipt("original_execution_binding_mismatch");
            const requestEventKey = intentPayload?.cancellationRequestEventKey;
            const requestEvent = typeof requestEventKey === "string"
              ? await repo.findEventByIdempotency(input.jobId, requestEventKey)
              : null;
            const dispatch = await repo.findEventByIdempotency(
              input.jobId,
              `runner-cancel:${cancellationOperationId}:dispatched`
            );
            if (
              requestEvent?.payloadJson?.runnerCancellationRequired !== true ||
              requestEvent.payloadJson.cancellationOperationId !== cancellationOperationId ||
              dispatch && dispatch.eventType !== "RUNNER_CANCEL_DISPATCHED" ||
              !job.statusReason?.startsWith("cancel_requested:")
            ) return rejectCancellationReceipt("request_or_dispatch_state_mismatch");
            // A fast Runner may return its receipt before the outbox publisher
            // commits the HTTP-accepted dispatch event. The authenticated
            // receipt is itself durable proof that delivery occurred; close
            // that narrow response/commit race under the same operation lock.
            if (!dispatch) await repo.insertEvent({
              workerJobId: job.id,
              eventType: "RUNNER_CANCEL_DISPATCHED",
              attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
              eventIdempotencyKey: `runner-cancel:${cancellationOperationId}:dispatched`,
              payloadJson: { schemaVersion: "runner-cancellation-delivery.v1", operationId: cancellationOperationId, commandId: input.commandId, targetCommandId, runnerId: input.runnerId, runnerSessionId: input.runnerSessionId, dispatchStatus: "receipt_confirmed" },
            });
            const prior = await repo.findEventByIdempotency(input.jobId, eventKey);
            if (prior) {
              if (prior.eventType === eventType && isDeepStrictEqual(prior.payloadJson, receiptPayload)) return "duplicate";
              await repo.insertEvent({
                workerJobId: job.id,
                eventType: "RUNNER_RECEIPT_CONFLICT",
                attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
                eventIdempotencyKey: boundedEventKey("runner-cancel-conflict", input.commandId, input.eventId),
                payloadJson: { schemaVersion: "runner-cancel-conflict.v1", tenantId: input.tenantId, commandId: input.commandId, eventId: input.eventId, acceptedEventType: prior.eventType, conflictingEventType: eventType },
              });
              return "ignored";
            }
            const persistCancellationReceipt = async () => repo.insertEvent({
              workerJobId: job.id,
              eventType,
              attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
              eventIdempotencyKey: eventKey,
              payloadJson: receiptPayload,
            });
            if (input.eventType !== "CANCEL_ACKNOWLEDGED") {
              if (["UNKNOWN_OUTCOME", "COMMAND_REJECTED"].includes(input.eventType)) {
                const reviewReason = input.eventType === "UNKNOWN_OUTCOME"
                  ? "runner_cancellation_outcome_unknown"
                  : "runner_cancellation_not_confirmed";
                const reviewUpdate = await repo.updateJob({
                  jobId: job.id,
                  expectedStatus: job.status,
                  expectedTenantId: input.tenantId,
                  expectedAttempt: job.attempt,
                  expectedFencingVersion: job.fencingVersion,
                  values: {
                    status: "failed",
                    statusReason: "runner_cancellation_review_required",
                    failureReason: reviewReason,
                    errorCode: "RUNNER_CANCELLATION_REVIEW_REQUIRED",
                    errorMessage: reviewReason,
                    operatorReviewRequired: true,
                    finishedAt: new Date(),
                    leaseOwnerToken: null,
                    leaseExpiresAt: null,
                  },
                });
                if (!reviewUpdate) return rejectCancellationReceipt("review_state_compare_and_swap_failed");
                await persistCancellationReceipt();
                const failedAttempt = await repo.findAttempt(job.id, job.attempt);
                if (failedAttempt) await repo.updateAttempt({
                  attemptId: failedAttempt.id,
                  values: { finishedAt: new Date(), terminalClass: "failed", recoveryReason: reviewReason },
                });
                await repo.cancelUnpublishedOutbox({
                  jobId: job.id,
                  reason: "failed:runner_cancellation_review_required",
                  cancelledAt: new Date(),
                });
                await repo.insertEvent({
                  workerJobId: job.id,
                  eventType: "RUNNER_CANCELLATION_REVIEW_REQUIRED",
                  attemptId: failedAttempt?.id,
                  eventIdempotencyKey: `runner-cancel:${cancellationOperationId}:operator-review`,
                  payloadJson: {
                    schemaVersion: "runner-cancellation-review.v1",
                    operationId: cancellationOperationId,
                    targetCommandId,
                    commandId: input.commandId,
                    receiptEventId: input.eventId,
                    reason: reviewReason,
                  },
                });
              } else await persistCancellationReceipt();
              return "recorded";
            }
            const updated = await repo.updateJob({
              jobId: job.id,
              expectedStatus: job.status,
              expectedTenantId: input.tenantId,
              expectedAttempt: job.attempt,
              expectedFencingVersion: job.fencingVersion,
              values: { status: "cancelled", statusReason: "cancelled:runner_acknowledged", leaseOwnerToken: null, leaseExpiresAt: null, finishedAt: new Date() },
            });
            if (!updated) return rejectCancellationReceipt("cancel_state_compare_and_swap_failed");
            await persistCancellationReceipt();
            await repo.cancelUnpublishedOutbox({ jobId: job.id, reason: "cancelled:runner_acknowledged", cancelledAt: new Date() });
            const attempt = await repo.findAttempt(job.id, job.attempt);
            if (attempt) await repo.updateAttempt({ attemptId: attempt.id, values: { finishedAt: new Date(), terminalClass: "cancelled", recoveryReason: "runner_acknowledged" } });
            await repo.insertEvent({
              workerJobId: job.id,
              eventType: "CANCELLED",
              attemptId: attempt?.id,
              eventIdempotencyKey: `runner-cancel:${cancellationOperationId}:settled`,
              payloadJson: { reason: "runner_acknowledged", cancellationOperationId, targetCommandId, receiptEventId: input.eventId, runnerId: input.runnerId, runnerSessionId: input.runnerSessionId },
            });
            const runInput = job.inputJson && typeof job.inputJson === "object"
              ? (job.inputJson as Record<string, unknown>).spec224Run
              : undefined;
            const runProjection = job.progressJson && typeof job.progressJson === "object"
              ? (job.progressJson as Record<string, unknown>).spec224
              : undefined;
            const runBinding = runProjection && typeof runProjection === "object"
              ? runProjection as Record<string, unknown>
              : runInput && typeof runInput === "object" ? runInput as Record<string, unknown> : null;
            const runId = typeof runBinding?.runId === "string" ? runBinding.runId : null;
            if (runId) {
              if (
                runBinding?.tenantId !== input.tenantId || runBinding.actorId !== job.requestedByUserId ||
                (runProjection && (runBinding.workerJobId !== job.id || !Number.isSafeInteger(runBinding.projectionVersion) || !Number.isSafeInteger(runBinding.fencingVersion)))
              ) throw new JobControlPlaneError("SPEC224_CONTINUATION_BINDING_INVALID", "Cancellation receipt does not match the persisted DevelopmentRun binding");
              const continuationOperationId = createHash("sha256").update([
                "spec224-runner-continuation-v1", runId, job.id, job.attempt, input.commandId, input.eventId,
              ].join("\0"), "utf8").digest("hex");
              await repo.insertEvent({
                workerJobId: job.id,
                eventType: "SPEC224_CONTINUATION_PENDING",
                attemptId: attempt?.id,
                eventIdempotencyKey: boundedEventKey("spec224-continuation", continuationOperationId),
                payloadJson: {
                  schemaVersion: "spec224.runner-continuation.v1",
                  operationId: continuationOperationId,
                  runId,
                  tenantId: input.tenantId,
                  actorId: job.requestedByUserId,
                  workerJobId: job.id,
                  attempt: job.attempt,
                  workerJobFencingVersion: job.fencingVersion,
                  developmentRunRevision: typeof runBinding.projectionVersion === "number" ? runBinding.projectionVersion : null,
                  developmentRunFencingVersion: typeof runBinding.fencingVersion === "number" ? runBinding.fencingVersion : null,
                  receiptEventId: input.eventId,
                  receiptEventType: eventType,
                  receiptSequence: input.sequence,
                  resultRef: null,
                  errorCode: null,
                  commandId: input.commandId,
                  operationKey,
                  runnerId: input.runnerId,
                  runnerSessionId: input.runnerSessionId,
                  capabilitySnapshotId: command.capabilitySnapshotId,
                  capabilitySnapshotRevision: command.capabilitySnapshotRevision,
                  leaseId: command.leaseId,
                  leaseFenceVersion: command.fencingToken,
                  policyBinding: metadata.policyBinding ?? null,
                  state: "PENDING",
                },
              });
            }
            return "recorded";
          }
        }
        const initialProgress =
          initialJob.progressJson &&
          typeof initialJob.progressJson === "object" &&
          !Array.isArray(initialJob.progressJson)
            ? (initialJob.progressJson as {
                externalWait?: { operationKey?: unknown };
              })
            : {};
        const lockOperationKey = initialProgress.externalWait?.operationKey;
        if (typeof lockOperationKey !== "string") return "ignored";
        await repo.lockRunnerReceiptStream(input.jobId, lockOperationKey);
        // Re-read after obtaining the operation lock. If the job moved to a
        // different external operation while this transaction waited, never
        // process its receipt under the stale operation's fencing lock.
        const job = await repo.findJob(input.jobId);
        if (!job) return "ignored";
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as {
                externalWait?: {
                  operationKey?: unknown;
                  metadata?: Record<string, unknown>;
                };
              })
            : {};
        if (job.tenantId !== input.tenantId) return "ignored";
        const operationKey = progress.externalWait?.operationKey;
        const currentCommandId = progress.externalWait?.metadata?.commandId;
        if (
          typeof operationKey !== "string" ||
          operationKey !== lockOperationKey ||
          (typeof currentCommandId === "string"
            ? currentCommandId !== input.commandId
            : operationKey !== `runner-command:${input.commandId}`)
        ) {
          return ["succeeded", "failed", "cancelled", "expired"].includes(
            job.status
          )
            ? "late"
            : "ignored";
        }
        const metadata = progress.externalWait.metadata ?? {};
        const commandTemplate =
          metadata.commandTemplate &&
          typeof metadata.commandTemplate === "object" &&
          !Array.isArray(metadata.commandTemplate)
            ? (metadata.commandTemplate as Record<string, unknown>)
            : {};
        if (
          isCurrentSessionRecoveryReport &&
          commandTemplate.controlPlaneOrigin !== input.controlPlaneOrigin
        )
          return "ignored";
        if (
          (typeof metadata.runnerId === "string" &&
            metadata.runnerId !== input.runnerId) ||
          (typeof metadata.runnerSessionId === "string" &&
            metadata.runnerSessionId !== canonicalRunnerSessionId) ||
          (typeof metadata.commandId === "string" &&
            metadata.commandId !== input.commandId)
        )
          return "ignored";
        if (metadata.executionKind === "external_agent_task") {
          const receiptAttempt = input.payload?.attempt;
          const receiptLeaseId = input.payload?.leaseId;
          const receiptFence = input.payload?.fenceVersion;
          if (
            !Number.isSafeInteger(receiptAttempt) ||
            receiptAttempt !== job.attempt ||
            typeof metadata.leaseId !== "string" ||
            receiptLeaseId !== metadata.leaseId ||
            !Number.isSafeInteger(receiptFence) ||
            receiptFence !== metadata.fenceVersion
          )
            return "ignored";
          if (
            isCurrentSessionRecoveryReport &&
            (metadata.runnerSessionId !== recoveredFromRunnerSessionId ||
              input.payload?.capabilitySnapshotId !== metadata.capabilitySnapshotId ||
              input.payload?.capabilitySnapshotRevision !==
                metadata.capabilitySnapshotRevision)
          )
            return "ignored";
        }
        const spec224Input =
          job.inputJson && typeof job.inputJson === "object"
            ? (job.inputJson as Record<string, unknown>).spec224Run
            : undefined;
        const spec224Projection =
          job.progressJson && typeof job.progressJson === "object"
            ? (job.progressJson as Record<string, unknown>).spec224
            : undefined;
        const spec224 =
          spec224Projection && typeof spec224Projection === "object"
            ? (spec224Projection as Record<string, unknown>)
            : spec224Input && typeof spec224Input === "object"
              ? (spec224Input as Record<string, unknown>)
              : null;
        const spec224RunId =
          spec224 && typeof spec224.runId === "string" ? spec224.runId : null;
        const validSpec224Binding = Boolean(
          spec224RunId &&
          spec224?.tenantId === input.tenantId &&
          spec224?.actorId === job.requestedByUserId &&
          (!spec224Projection ||
            (spec224.workerJobId === job.id &&
              Number.isSafeInteger(spec224.projectionVersion) &&
              Number.isSafeInteger(spec224.fencingVersion)))
        );
        const ensureSpec224ContinuationIntent = async () => {
          if (!spec224RunId) return;
          if (
            ![
              "EXECUTION_COMPLETED",
              "EXECUTION_FAILED",
              "COMMAND_REJECTED",
              "UNKNOWN_OUTCOME",
              "CANCEL_ACKNOWLEDGED",
            ].includes(input.eventType)
          )
            return;
          if (!validSpec224Binding)
            throw new JobControlPlaneError(
              "SPEC224_CONTINUATION_BINDING_INVALID",
              "Runner receipt does not match the persisted DevelopmentRun binding"
            );
          const capabilitySnapshotId = metadata.capabilitySnapshotId;
          const capabilitySnapshotRevision =
            metadata.capabilitySnapshotRevision;
          if (
            typeof metadata.runnerId !== "string" ||
            typeof metadata.runnerSessionId !== "string" ||
            metadata.runnerId !== input.runnerId ||
            metadata.runnerSessionId !== canonicalRunnerSessionId ||
            typeof capabilitySnapshotId !== "string" ||
            typeof capabilitySnapshotRevision !== "string"
          )
            throw new JobControlPlaneError(
              "SPEC224_RUNNER_CAPABILITY_BINDING_MISSING",
              "Runner receipt has no persisted capability and session binding"
            );
          if (
            input.payload?.capabilitySnapshotId !== undefined &&
            input.payload.capabilitySnapshotId !== capabilitySnapshotId
          )
            throw new JobControlPlaneError(
              "SPEC224_RUNNER_CAPABILITY_MISMATCH",
              "Runner receipt capability snapshot differs from the persisted binding"
            );
          if (
            input.payload?.capabilitySnapshotRevision !== undefined &&
            input.payload.capabilitySnapshotRevision !==
              capabilitySnapshotRevision
          )
            throw new JobControlPlaneError(
              "SPEC224_RUNNER_CAPABILITY_MISMATCH",
              "Runner receipt capability revision differs from the persisted binding"
            );
          const operationId = createHash("sha256")
            .update(
              [
                "spec224-runner-continuation-v1",
                spec224RunId,
                job.id,
                job.attempt,
                input.commandId,
                input.eventId,
              ].join("\0"),
              "utf8"
            )
            .digest("hex");
          const continuationKey = boundedEventKey(
            "spec224-continuation",
            operationId
          );
          const existingIntent = await repo.findEventByIdempotency(
            job.id,
            continuationKey
          );
          const intentPayload = {
            schemaVersion: "spec224.runner-continuation.v1",
            operationId,
            runId: spec224RunId,
            tenantId: input.tenantId,
            actorId: job.requestedByUserId,
            workerJobId: job.id,
            attempt: job.attempt,
            workerJobFencingVersion: job.fencingVersion,
            developmentRunRevision:
              typeof spec224?.projectionVersion === "number"
                ? spec224.projectionVersion
                : null,
            developmentRunFencingVersion:
              typeof spec224?.fencingVersion === "number"
                ? spec224.fencingVersion
                : null,
            receiptEventId: input.eventId,
            receiptEventType: eventType,
            receiptSequence: input.sequence,
            resultRef:
              typeof input.payload?.resultRef === "string"
                ? input.payload.resultRef
                : null,
            errorCode:
              typeof input.payload?.errorCode === "string"
                ? input.payload.errorCode
                : null,
            commandId: input.commandId,
            operationKey,
            runnerId: input.runnerId,
            runnerSessionId: canonicalRunnerSessionId,
            capabilitySnapshotId,
            capabilitySnapshotRevision,
            leaseId: metadata.leaseId ?? null,
            leaseFenceVersion: metadata.fenceVersion ?? null,
            policyBinding: metadata.policyBinding ?? null,
            state: "PENDING",
          };
          if (existingIntent) {
            const persistedIntent = existingIntent.payloadJson ?? {};
            if (
              existingIntent.eventType !== "SPEC224_CONTINUATION_PENDING" ||
              persistedIntent.schemaVersion !== intentPayload.schemaVersion ||
              persistedIntent.operationId !== operationId ||
              persistedIntent.runId !== spec224RunId ||
              persistedIntent.tenantId !== input.tenantId ||
              persistedIntent.workerJobId !== job.id ||
              persistedIntent.attempt !== job.attempt ||
              persistedIntent.receiptEventId !== input.eventId ||
              persistedIntent.commandId !== input.commandId ||
              persistedIntent.runnerSessionId !== canonicalRunnerSessionId ||
              persistedIntent.capabilitySnapshotId !== capabilitySnapshotId ||
              persistedIntent.capabilitySnapshotRevision !==
                capabilitySnapshotRevision
            )
              throw new JobControlPlaneError(
                "SPEC224_CONTINUATION_IDEMPOTENCY_CONFLICT",
                "Runner continuation identity conflicts with persisted intent"
              );
            return;
          }
          await repo.insertEvent({
            workerJobId: job.id,
            eventType: "SPEC224_CONTINUATION_PENDING",
            attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
            eventIdempotencyKey: continuationKey,
            payloadJson: intentPayload,
          });
        };
        const priorReceipt = await repo.findEventByIdempotency(
          input.jobId,
          eventKey
        );
        if (priorReceipt) {
          if (
            priorReceipt.eventType === eventType &&
            receiptMatchesPersisted(priorReceipt.payloadJson ?? {})
          ) {
            await ensureSpec224ContinuationIntent();
            return "duplicate";
          }
          if (spec224RunId) {
            const conflictingPayloadDigest = createHash("sha256")
              .update(JSON.stringify({ eventType, receiptPayload }), "utf8")
              .digest("hex");
            await repo.insertEvent({
              workerJobId: job.id,
              eventType: "RUNNER_RECEIPT_CONFLICT",
              attemptId: (await repo.findAttempt(job.id, job.attempt))?.id,
              eventIdempotencyKey: boundedEventKey(
                "runner-receipt-conflict",
                input.commandId,
                input.eventId,
                conflictingPayloadDigest
              ),
              payloadJson: {
                schemaVersion: "spec224.runner-receipt-conflict.v1",
                runId: spec224RunId,
                commandId: input.commandId,
                receiptEventId: input.eventId,
                acceptedEventType: priorReceipt.eventType,
                conflictingEventType: eventType,
                conflictingPayloadDigest,
                tenantId: input.tenantId,
                actorId: job.requestedByUserId,
              },
            });
          }
          return "ignored";
        }
        const latestReceipt = await repo.findLatestRunnerReceipt(
          input.jobId,
          input.commandId
        );
        if (
          latestReceipt &&
          (latestReceipt.terminal ||
            input.sequence < latestReceipt.sequence ||
            (input.sequence === latestReceipt.sequence &&
              input.eventId !== latestReceipt.eventId))
        )
          return "ignored";
        await repo.insertEvent({
          workerJobId: input.jobId,
          eventType,
          attemptId: (await repo.findAttempt(input.jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: receiptPayload,
        });
        await ensureSpec224ContinuationIntent();
        return "recorded";
      });
    },

    /** Advance one semantic Computer Use job to the next command on the same
     * external-wait seam. The operation key remains stable; only the current
     * fenced command identity and semantic lineage projection advance. */
    async advanceComputerUseRunnerStage(
      jobId: string,
      operationKey: string,
      input: {
        currentCommandId: string;
        nextCommandId: string;
        nextStage: string;
        metadata?: Record<string, unknown>;
      },
      now = new Date()
    ): Promise<boolean> {
      if (
        !jobId.trim() ||
        !operationKey.trim() ||
        !input.currentCommandId.trim() ||
        !input.nextCommandId.trim() ||
        !input.nextStage.trim()
      )
        return false;
      if (input.metadata)
        validateBoundedPayload(
          input.metadata,
          "computerUse.runnerStage.metadata"
        );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job || job.status !== "waiting_external") return false;
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait =
          progress.externalWait && typeof progress.externalWait === "object"
            ? (progress.externalWait as Record<string, unknown>)
            : {};
        const metadata =
          externalWait.metadata &&
          typeof externalWait.metadata === "object" &&
          !Array.isArray(externalWait.metadata)
            ? (externalWait.metadata as Record<string, unknown>)
            : {};
        if (
          externalWait.operationKey !== operationKey ||
          metadata.commandId !== input.currentCommandId
        )
          return false;
        const eventKey = `runner-stage:${jobId}:${job.attempt}:${input.nextCommandId}`;
        if (await repo.findEventByIdempotency(jobId, eventKey)) return true;
        const nextMetadata = {
          ...metadata,
          ...(input.metadata ?? {}),
          commandId: input.nextCommandId,
          commandStage: input.nextStage,
        };
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            statusReason: `runner_${input.nextStage}`.slice(0, 100),
            progressJson: {
              ...progress,
              externalWait: {
                ...externalWait,
                metadata: redactJobPayload(nextMetadata) as Record<
                  string,
                  unknown
                >,
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return false;
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RUNNER_STAGE_ADVANCED",
          attemptId: (await repo.findAttempt(jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            operationKey,
            previousCommandId: input.currentCommandId,
            commandId: input.nextCommandId,
            stage: input.nextStage,
            ...(input.metadata ?? {}),
          },
        });
        return true;
      });
    },

    /**
     * Project an existing Approval Service request onto the canonical
     * computer-use external wait. This deliberately does not add a lifecycle
     * status: `waiting_external` remains the only durable worker state while
     * the bounded approval projection explains why the lease is released.
     */
    async requestComputerUseApproval(
      jobId: string,
      input: ComputerUseApprovalRequestInput,
      now = new Date()
    ): Promise<"requested" | "duplicate" | "ignored"> {
      if (
        !jobId.trim() ||
        !input.tenantId.trim() ||
        !input.operationKey.trim() ||
        !input.approvalRequestId.trim() ||
        !input.runnerId.trim() ||
        !input.runnerSessionId.trim() ||
        !input.capabilitySnapshotId.trim() ||
        !input.capabilitySnapshotRevision.trim() ||
        !input.currentCommandId.trim() ||
        !input.actionId.trim()
      )
        return "ignored";
      validateBoundedPayload(
        input.semanticState,
        "computerUse.approval.semanticState"
      );
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (
          !job ||
          job.tenantId !== input.tenantId ||
          job.status !== "waiting_external"
        )
          return "ignored";
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait =
          progress.externalWait &&
          typeof progress.externalWait === "object" &&
          !Array.isArray(progress.externalWait)
            ? (progress.externalWait as Record<string, unknown>)
            : {};
        const metadata =
          externalWait.metadata &&
          typeof externalWait.metadata === "object" &&
          !Array.isArray(externalWait.metadata)
            ? (externalWait.metadata as Record<string, unknown>)
            : {};
        if (
          externalWait.operationKey !== input.operationKey ||
          metadata.commandId !== input.currentCommandId
        )
          return "ignored";
        if (
          metadata.runnerId !== input.runnerId ||
          metadata.runnerSessionId !== input.runnerSessionId ||
          metadata.capabilitySnapshotId !== input.capabilitySnapshotId ||
          metadata.capabilitySnapshotRevision !==
            input.capabilitySnapshotRevision
        )
          return "ignored";
        const existing =
          metadata.approval &&
          typeof metadata.approval === "object" &&
          !Array.isArray(metadata.approval)
            ? (metadata.approval as Record<string, unknown>)
            : null;
        if (existing) {
          return existing.requestId === input.approvalRequestId &&
            existing.state === "pending"
            ? "duplicate"
            : "ignored";
        }
        const eventKey =
          `computer-use-approval-requested:${jobId}:${input.approvalRequestId}`.slice(
            0,
            200
          );
        if (await repo.findEventByIdempotency(jobId, eventKey))
          return "duplicate";
        const approval = {
          state: "pending",
          requestId: input.approvalRequestId,
          actionId: input.actionId,
          commandId: input.currentCommandId,
          runnerId: input.runnerId,
          runnerSessionId: input.runnerSessionId,
          capabilitySnapshotId: input.capabilitySnapshotId,
          capabilitySnapshotRevision: input.capabilitySnapshotRevision,
          ...(input.provider ? { provider: input.provider } : {}),
          fencingVersion: job.fencingVersion,
          operationKey: input.operationKey,
          requestedAt: now.toISOString(),
          semanticState: input.semanticState,
        };
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedTenantId: input.tenantId,
          expectedAttempt: job.attempt,
          values: {
            statusReason: "waiting_approval",
            progressJson: {
              ...progress,
              externalWait: {
                ...externalWait,
                metadata: redactJobPayload({ ...metadata, approval }) as Record<
                  string,
                  unknown
                >,
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return "ignored";
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "WAITING_APPROVAL",
          attemptId: (await repo.findAttempt(jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            operationKey: input.operationKey,
            approvalRequestId: input.approvalRequestId,
            actionId: input.actionId,
            commandId: input.currentCommandId,
            runnerId: input.runnerId,
            runnerSessionId: input.runnerSessionId,
            capabilitySnapshotId: input.capabilitySnapshotId,
            capabilitySnapshotRevision: input.capabilitySnapshotRevision,
            fencingVersion: job.fencingVersion,
            requestedAt: now.toISOString(),
          },
        });
        return "requested";
      });
    },

    /**
     * Apply one Approval Service decision to the same Feature 195 job. The
     * transaction fences request/job/session/action/generation and makes the
     * approve path enqueue exactly one continuation or closes the job without
     * any Runner dispatch on rejection.
     */
    async resolveComputerUseApproval(
      input: ComputerUseApprovalDecisionInput,
      now = new Date()
    ): Promise<"resumed" | "failed" | "duplicate" | "ignored"> {
      if (
        !input.jobId.trim() ||
        !input.tenantId.trim() ||
        !input.operationKey.trim() ||
        !input.approvalRequestId.trim() ||
        !input.runnerId.trim() ||
        !input.adapter.trim() ||
        !input.actionId.trim() ||
        !input.runnerSessionId.trim() ||
        !Number.isSafeInteger(input.fencingVersion) ||
        !Number.isSafeInteger(input.approverId) ||
        ((input.schemaVersion !== undefined ||
          input.deliveryId !== undefined ||
          input.decisionEpoch !== undefined ||
          input.payloadDigest !== undefined) &&
          (input.schemaVersion !== "spec224.approval-decision.v1" ||
            !input.deliveryId?.trim() ||
            input.deliveryId.length > 100 ||
            input.decisionEpoch !== 1 ||
            !input.payloadDigest ||
            !/^[a-f0-9]{64}$/.test(input.payloadDigest) ||
            !input.capabilitySnapshotId?.trim() ||
            !input.capabilitySnapshotRevision?.trim() ||
            !input.providerRequestId?.trim() ||
            (input.provider !== "codex" && input.provider !== "claude_code" && input.provider !== "microsoft_copilot")))
      )
        return "ignored";
      return repository.transaction(async repo => {
        const job = await repo.findJob(input.jobId);
        if (!job || job.tenantId !== input.tenantId) return "ignored";
        const eventKey = (
          input.deliveryId
            ? `spec224-approval-delivery:${input.deliveryId}`
            : `computer-use-approval-resolved:${input.jobId}:${input.approvalRequestId}:${input.decision}`
        ).slice(0, 200);
        const priorDecision = await repo.findEventByIdempotency(
          input.jobId,
          eventKey
        );
        if (priorDecision) {
          if (
            input.payloadDigest &&
            priorDecision.payloadJson?.payloadDigest !== input.payloadDigest
          )
            return "ignored";
          return "duplicate";
        }
        if (job.status !== "waiting_external") return "ignored";
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait =
          progress.externalWait &&
          typeof progress.externalWait === "object" &&
          !Array.isArray(progress.externalWait)
            ? (progress.externalWait as Record<string, unknown>)
            : {};
        const metadata =
          externalWait.metadata &&
          typeof externalWait.metadata === "object" &&
          !Array.isArray(externalWait.metadata)
            ? (externalWait.metadata as Record<string, unknown>)
            : {};
        const approval =
          metadata.approval &&
          typeof metadata.approval === "object" &&
          !Array.isArray(metadata.approval)
            ? (metadata.approval as Record<string, unknown>)
            : null;
        if (
          externalWait.operationKey !== input.operationKey ||
          !approval ||
          approval.state !== "pending" ||
          approval.requestId !== input.approvalRequestId ||
          approval.actionId !== input.actionId ||
          (input.schemaVersion !== undefined &&
            (approval.commandId !== input.providerRequestId ||
              approval.provider !== input.provider)) ||
          (input.schemaVersion !== undefined &&
            (approval.capabilitySnapshotId !== input.capabilitySnapshotId ||
              approval.capabilitySnapshotRevision !==
                input.capabilitySnapshotRevision)) ||
          approval.runnerId !== input.runnerId ||
          approval.runnerSessionId !== input.runnerSessionId ||
          approval.fencingVersion !== input.fencingVersion ||
          job.fencingVersion !== input.fencingVersion
        )
          return "ignored";
        if (
          input.schemaVersion &&
          (!repo.assertRunnerAuthorizationBinding ||
            !(await repo.assertRunnerAuthorizationBinding({
              tenantId: input.tenantId,
              runnerId: input.runnerId,
              runnerSessionId: input.runnerSessionId,
              capabilitySnapshotId: input.capabilitySnapshotId!,
              capabilitySnapshotRevision: input.capabilitySnapshotRevision!,
              now,
            })))
        )
          return "ignored";
        const attempt = await repo.findAttempt(input.jobId, job.attempt);
        const resolvedApproval = {
          ...approval,
          state: input.decision,
          approverId: input.approverId,
          resolvedAt: now.toISOString(),
        };
        if (input.decision === "rejected") {
          const updated = await repo.updateJob({
            jobId: input.jobId,
            expectedStatus: "waiting_external",
            expectedTenantId: input.tenantId,
            expectedAttempt: job.attempt,
            values: {
              status: "failed",
              statusReason: "approval_rejected",
              failureReason: "APPROVAL_DENIED",
              errorCode: "APPROVAL_DENIED",
              errorMessage: "The certified browser action was rejected",
              operatorReviewRequired: false,
              finishedAt: now,
              updatedAt: now,
              progressJson: {
                ...progress,
                externalWait: {
                  ...externalWait,
                  metadata: redactJobPayload({
                    ...metadata,
                    approval: resolvedApproval,
                  }) as Record<string, unknown>,
                },
              },
            },
          });
          if (!updated) return "ignored";
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "APPROVAL_RESOLVED",
            attemptId: attempt?.id,
            eventIdempotencyKey: eventKey,
            payloadJson: {
              approvalRequestId: input.approvalRequestId,
              decision: input.decision,
              actionId: input.actionId,
              approverId: input.approverId,
              resolvedAt: now.toISOString(),
              ...(input.deliveryId
                ? {
                    schemaVersion: input.schemaVersion,
                    deliveryId: input.deliveryId,
                    decisionEpoch: input.decisionEpoch,
                    payloadDigest: input.payloadDigest,
                    operationId: input.operationKey,
                    result: "failed",
                  }
                : {}),
            },
          });
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "APPROVAL_REJECTED",
            attemptId: attempt?.id,
            eventIdempotencyKey:
              `computer-use-approval-rejected:${input.jobId}:${input.approvalRequestId}`.slice(
                0,
                200
              ),
            payloadJson: {
              approvalRequestId: input.approvalRequestId,
              actionId: input.actionId,
              reason: "APPROVAL_DENIED",
            },
          });
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "FAILED",
            attemptId: attempt?.id,
            eventIdempotencyKey:
              `computer-use-approval-failed:${input.jobId}:${input.approvalRequestId}`.slice(
                0,
                200
              ),
            payloadJson: {
              code: "APPROVAL_DENIED",
              operatorReviewRequired: false,
            },
          });
          return "failed";
        }

        const originalInput =
          job.inputJson &&
          typeof job.inputJson === "object" &&
          !Array.isArray(job.inputJson)
            ? (job.inputJson as Record<string, unknown>)
            : {};
        const originalPayload =
          originalInput.payload &&
          typeof originalInput.payload === "object" &&
          !Array.isArray(originalInput.payload)
            ? (originalInput.payload as Record<string, unknown>)
            : {};
        const continuation = {
          approvalRequestId: input.approvalRequestId,
          actionId: input.actionId,
          runnerId: input.runnerId,
          runnerSessionId: input.runnerSessionId,
          capabilitySnapshotId: approval.capabilitySnapshotId,
          capabilitySnapshotRevision: approval.capabilitySnapshotRevision,
          fencingVersion: input.fencingVersion,
          semanticState: approval.semanticState,
        };
        const resumedInput = {
          ...originalInput,
          payload: { ...originalPayload, approvalContinuation: continuation },
        };
        validateBoundedPayload(
          resumedInput,
          "computerUse.approval.resumeInput"
        );
        const resumeDigest = createHash("sha256")
          .update(input.approvalRequestId, "utf8")
          .digest("hex")
          .slice(0, 32);
        const updated = await repo.updateJob({
          jobId: input.jobId,
          expectedStatus: "waiting_external",
          expectedTenantId: input.tenantId,
          expectedAttempt: job.attempt,
          values: {
            status: "queued",
            statusReason: "approval_approved",
            inputJson: resumedInput,
            progressJson: {
              ...progress,
              approvalContinuation: continuation,
              externalWait: {
                ...externalWait,
                metadata: redactJobPayload({
                  ...metadata,
                  approval: resolvedApproval,
                }) as Record<string, unknown>,
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return "ignored";
        await repo.insertEvent({
          workerJobId: input.jobId,
          eventType: "APPROVAL_RESOLVED",
          attemptId: attempt?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            approvalRequestId: input.approvalRequestId,
            decision: input.decision,
            actionId: input.actionId,
            approverId: input.approverId,
            resolvedAt: now.toISOString(),
            ...(input.deliveryId
              ? {
                  schemaVersion: input.schemaVersion,
                  deliveryId: input.deliveryId,
                  decisionEpoch: input.decisionEpoch,
                  payloadDigest: input.payloadDigest,
                  operationId: input.operationKey,
                  result: "resumed",
                }
              : {}),
          },
        });
        await repo.insertEvent({
          workerJobId: input.jobId,
          eventType: "APPROVAL_APPROVED",
          attemptId: attempt?.id,
          eventIdempotencyKey:
            `computer-use-approval-approved:${input.jobId}:${input.approvalRequestId}`.slice(
              0,
              200
            ),
          payloadJson: {
            approvalRequestId: input.approvalRequestId,
            actionId: input.actionId,
          },
        });
        await repo.insertEvent({
          workerJobId: input.jobId,
          eventType: "RECOVERED",
          attemptId: attempt?.id,
          eventIdempotencyKey: `external-resumed:${input.jobId}:approval:${resumeDigest}`,
          payloadJson: {
            runnerId: input.runnerId,
            adapter: input.adapter,
            resumeKey: resumeDigest,
            previousAttempt: job.attempt,
            nextAttempt: job.attempt,
          },
        });
        await repo.insertEvent({
          workerJobId: input.jobId,
          eventType: "DISPATCH_REQUESTED",
          attemptId: attempt?.id,
          eventIdempotencyKey: `dispatch-requested:approval:${input.jobId}:${job.attempt}:${resumeDigest}`,
          payloadJson: {
            attempt: job.attempt,
            reason: "approval_approved",
            approvalRequestId: input.approvalRequestId,
          },
        });
        await repo.insertOutbox({
          workerJobId: input.jobId,
          attemptId: attempt?.id,
          envelopeVersion: job.contractVersion,
          envelopeJson: {
            jobId: input.jobId,
            businessAttempt: job.attempt,
            ...(attempt?.id ? { attemptId: attempt.id } : {}),
            reason: "approval_approved",
            resumeKey: resumeDigest,
          },
          dedupeKey: `job:${input.jobId}:attempt:${job.attempt}:approval-resume:${resumeDigest}`,
          nextAttemptAt: now,
        });
        return "resumed";
      });
    },

    async recordSpec224ApprovalDelivery(
      input: Spec224ApprovalDeliveryReceiptInput,
      now = new Date()
    ): Promise<boolean> {
      if (
        !input.jobId.trim() ||
        !input.tenantId.trim() ||
        !input.approvalRequestId.trim() ||
        !input.operationId.trim() ||
        !input.deliveryId.trim() ||
        input.decisionEpoch !== 1 ||
        !/^[a-f0-9]{64}$/.test(input.payloadDigest)
      )
        return false;
      return repository.transaction(async repo => {
        const job = await repo.findJob(input.jobId);
        if (!job || job.tenantId !== input.tenantId) return false;
        const decisionKey =
          `spec224-approval-delivery:${input.deliveryId}`.slice(0, 200);
        const existing = await repo.findEventByIdempotency(
          input.jobId,
          decisionKey
        );
        if (
          existing &&
          existing.payloadJson?.payloadDigest !== input.payloadDigest
        )
          return false;
        if (!existing) {
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "APPROVAL_DELIVERY_RECONCILED",
            eventIdempotencyKey: decisionKey,
            payloadJson: {
              schemaVersion: "spec224.approval-decision.v1",
              approvalRequestId: input.approvalRequestId,
              operationId: input.operationId,
              decision: input.decision,
              deliveryId: input.deliveryId,
              decisionEpoch: input.decisionEpoch,
              payloadDigest: input.payloadDigest,
              result: input.result,
              recordedAt: now.toISOString(),
            },
          });
        }
        if (input.acknowledged) {
          const ackKey = `spec224-approval-ack:${input.deliveryId}`.slice(
            0,
            200
          );
          const ack = await repo.findEventByIdempotency(input.jobId, ackKey);
          if (ack)
            return ack.payloadJson?.payloadDigest === input.payloadDigest;
          await repo.insertEvent({
            workerJobId: input.jobId,
            eventType: "APPROVAL_DELIVERY_ACKNOWLEDGED",
            eventIdempotencyKey: ackKey,
            payloadJson: {
              schemaVersion: "spec224.approval-decision.v1",
              approvalRequestId: input.approvalRequestId,
              operationId: input.operationId,
              deliveryId: input.deliveryId,
              decisionEpoch: input.decisionEpoch,
              payloadDigest: input.payloadDigest,
              acknowledgedAt: now.toISOString(),
            },
          });
        }
        return true;
      });
    },

    async recordComputerUseSemanticStage(
      jobId: string,
      operationKey: string,
      stage: string,
      payload: Record<string, unknown> = {},
      now = new Date()
    ): Promise<boolean> {
      if (!jobId.trim() || !operationKey.trim() || !stage.trim()) return false;
      validateBoundedPayload(payload, "computerUse.semanticStage.payload");
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (
          !job ||
          ["succeeded", "failed", "cancelled", "expired"].includes(job.status)
        )
          return false;
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as {
                externalWait?: { operationKey?: unknown };
              })
            : {};
        if (progress.externalWait?.operationKey !== operationKey) return false;
        const digest = createHash("sha256")
          .update(JSON.stringify(payload), "utf8")
          .digest("hex")
          .slice(0, 32);
        const eventKey = `computer-use-stage:${jobId}:${job.attempt}:${stage}:${digest}`;
        if (await repo.findEventByIdempotency(jobId, eventKey)) return true;
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: stage.slice(0, 100),
          attemptId: (await repo.findAttempt(jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            operationKey,
            stage,
            recordedAt: now.toISOString(),
            ...payload,
          },
        });
        return true;
      });
    },

    /** Keep a Computer Use job in the existing external-wait state while the
     * Spec 208 independent verifier evaluates the post-action evidence. */
    async markComputerUseVerificationPending(
      jobId: string,
      operationKey: string,
      metadata: Record<string, unknown> = {},
      now = new Date()
    ): Promise<boolean> {
      if (!jobId.trim() || !operationKey.trim()) return false;
      validateBoundedPayload(metadata, "computerUse.verification.metadata");
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job || job.status !== "waiting_external") return false;
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait = progress.externalWait as
          { operationKey?: unknown } | undefined;
        if (externalWait?.operationKey !== operationKey) return false;
        const eventKey = `verification-waiting:${jobId}:${job.attempt}`;
        if (await repo.findEventByIdempotency(jobId, eventKey)) return true;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            statusReason: "waiting_verification",
            progressJson: {
              ...progress,
              computerUseVerification: {
                state: "waiting",
                operationKey,
                markedAt: now.toISOString(),
                ...metadata,
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return false;
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "WAITING_VERIFICATION",
          attemptId: (await repo.findAttempt(jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: { operationKey, ...metadata },
        });
        return true;
      });
    },

    async startComputerUseVerification(
      jobId: string,
      operationKey: string,
      verificationId: string,
      now = new Date()
    ): Promise<boolean> {
      if (!jobId.trim() || !operationKey.trim() || !verificationId.trim())
        return false;
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job || job.status !== "waiting_external") return false;
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait = progress.externalWait as
          { operationKey?: unknown } | undefined;
        if (externalWait?.operationKey !== operationKey) return false;
        const eventKey = `verification-started:${jobId}:${job.attempt}:${verificationId}`;
        if (await repo.findEventByIdempotency(jobId, eventKey)) return true;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            statusReason: "verification_started",
            progressJson: {
              ...progress,
              computerUseVerification: {
                ...((progress.computerUseVerification as
                  Record<string, unknown> | undefined) ?? {}),
                state: "started",
                operationKey,
                verificationId,
                startedAt: now.toISOString(),
              },
            },
            updatedAt: now,
          },
        });
        if (!updated) return false;
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "VERIFICATION_STARTED",
          attemptId: (await repo.findAttempt(jobId, job.attempt))?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: { operationKey, verificationId },
        });
        return true;
      });
    },

    async completeComputerUseVerification(
      jobId: string,
      operationKey: string,
      input: {
        verificationId: string;
        result: "PASS" | "FAIL" | "REOBSERVE" | "INCONCLUSIVE";
        reasonCode: string;
        verificationEvidenceRef: string;
      },
      now = new Date()
    ): Promise<"succeeded" | "waiting" | "ignored"> {
      if (
        !jobId.trim() ||
        !operationKey.trim() ||
        !input.verificationId.trim() ||
        !input.reasonCode.trim() ||
        !input.verificationEvidenceRef.trim()
      )
        return "ignored";
      return repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (!job) return "ignored";
        if (job.status === "succeeded") return "succeeded";
        if (job.status !== "waiting_external") return "ignored";
        const progress =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as Record<string, unknown>)
            : {};
        const externalWait = progress.externalWait as
          { operationKey?: unknown } | undefined;
        if (externalWait?.operationKey !== operationKey) return "ignored";
        const eventKey = `verification-completed:${jobId}:${input.verificationId}`;
        if (await repo.findEventByIdempotency(jobId, eventKey))
          return "waiting";
        const attempt = await repo.findAttempt(jobId, job.attempt);
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "VERIFICATION_COMPLETED",
          attemptId: attempt?.id,
          eventIdempotencyKey: eventKey,
          payloadJson: {
            operationKey,
            verificationId: input.verificationId,
            result: input.result,
            reasonCode: input.reasonCode.slice(0, 200),
            verificationEvidenceRef: input.verificationEvidenceRef.slice(
              0,
              255
            ),
          },
        });
        const verificationProgress = {
          ...progress,
          computerUseVerification: {
            ...((progress.computerUseVerification as
              Record<string, unknown> | undefined) ?? {}),
            state:
              input.result === "PASS"
                ? "completed"
                : input.result.toLowerCase(),
            operationKey,
            verificationId: input.verificationId,
            result: input.result,
            reasonCode: input.reasonCode.slice(0, 200),
            verificationEvidenceRef: input.verificationEvidenceRef.slice(
              0,
              255
            ),
            completedAt: now.toISOString(),
          },
        };
        if (input.result !== "PASS") {
          await repo.updateJob({
            jobId,
            expectedStatus: "waiting_external",
            expectedAttempt: job.attempt,
            values: {
              statusReason: `verification_${input.result.toLowerCase()}`,
              progressJson: verificationProgress,
              updatedAt: now,
            },
          });
          return "waiting";
        }
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            status: "succeeded",
            statusReason: "verified",
            resultRef: input.verificationEvidenceRef.slice(0, 255),
            errorCode: null,
            errorMessage: null,
            progressJson: verificationProgress,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: now,
            updatedAt: now,
          },
        });
        if (!updated) return "ignored";
        if (attempt)
          await repo.updateAttempt({
            attemptId: attempt.id,
            values: {
              finishedAt: now,
              terminalClass: "succeeded",
              recoveryReason: "independent_verification_passed",
            },
          });
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: "verified:computer_use",
          cancelledAt: now,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "COMPLETED",
          attemptId: attempt?.id,
          eventIdempotencyKey: `computer-use-verified:${jobId}:${input.verificationId}`,
          payloadJson: {
            operationKey,
            verificationId: input.verificationId,
            verificationEvidenceRef: input.verificationEvidenceRef,
            source: "spec208-independent-verifier",
          },
        });
        return "succeeded";
      });
    },

    /** Guarded terminal settlement for a provider poller that reacquired the
     * external operation by its durable operation key. No worker lease is
     * required because the waiting state deliberately released it. */
    async completeExternal(
      jobId: string,
      resultRef: string,
      operationKey: string,
      now = new Date(),
      pollerLeaseTokenHash?: string
    ): Promise<boolean> {
      const safeResultRef = normalizeResultReference(resultRef);
      if (
        !safeResultRef ||
        safeResultRef.length > 255 ||
        !operationKey.trim() ||
        operationKey.length > 200
      )
        return false;
      return repository.transaction(async repo => {
        // Serialize receipt-route and restart-reconciler settlement for the
        // same operation before either path locks the job row or event stream.
        await repo.lockRunnerReceiptStream(jobId, operationKey);
        const job = await repo.findJob(jobId);
        if (!job) return false;
        const externalWait =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as { externalWait?: { operationKey?: string } })
                .externalWait
            : undefined;
        if (externalWait?.operationKey !== operationKey) return false;
        if (
          pollerLeaseTokenHash &&
          repo.assertProviderPollLease &&
          !(await repo.assertProviderPollLease({
            operationKey,
            pollerLeaseTokenHash,
          }))
        )
          return false;
        if (job.status === "succeeded") return true;
        if (job.status !== "waiting_external") return false;
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: "waiting_external",
          expectedAttempt: job.attempt,
          values: {
            status: "succeeded",
            statusReason: "provider_completed",
            resultRef: safeResultRef,
            errorCode: null,
            errorMessage: null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: now,
          },
        });
        if (!updated) return false;
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: "succeeded",
              recoveryReason: "provider_poll_completed",
            },
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "COMPLETED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `provider-completed:${operationKey}`,
          payloadJson: {
            operationKey,
            resultRef: safeResultRef,
            source: "provider-poller",
          },
        });
        return true;
      });
    },

    async expireDeadline(
      jobId: string,
      now = new Date()
    ): Promise<"expired" | "ignored"> {
      const result = await repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (
          !job ||
          ["succeeded", "failed", "cancelled", "expired"].includes(job.status)
        )
          return { outcome: "ignored" as const, jobType: undefined };
        const externalWait =
          job.progressJson &&
          typeof job.progressJson === "object" &&
          !Array.isArray(job.progressJson)
            ? (job.progressJson as { externalWait?: { operationKey?: string } })
                .externalWait
            : undefined;
        // User-paused storyboard runs are resumable and must not become
        // terminal merely because the user left the page for a while.
        if (
          job.status === "waiting_external" &&
          externalWait?.operationKey?.startsWith("storyboard.pause:")
        )
          return { outcome: "ignored" as const, jobType: undefined };
        const spec224Run = job.inputJson?.spec224Run as Record<string, unknown> | undefined;
        const spec224Projection = job.progressJson?.spec224 as Record<string, unknown> | undefined;
        const isSpec224AuthorizationHold = job.jobType === "external_agent_task" &&
          job.status === "pending" && Boolean(spec224Run && spec224Projection &&
            typeof spec224Run.runId === "string" && spec224Projection.runId === spec224Run.runId &&
            spec224Run.workerJobId === job.id && spec224Projection.workerJobId === job.id) &&
          Boolean(await repo.findAttempt(job.id, job.attempt)) &&
          !(await repo.findEventByIdempotency(job.id, `authorization-hold-released:${job.id}`));
        // Approval time is not execution time. Keep the deferred job in its
        // durable authorization hold until the bound grant/budget is released.
        if (isSpec224AuthorizationHold)
          return { outcome: "ignored" as const, jobType: undefined };
        const marketplaceJob =
          job.jobType === MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE;
        if (marketplaceJob && !job.startedAt && ["queued", "leased"].includes(job.status))
          return { outcome: "ignored" as const, jobType: undefined };
        // A scheduled job has no execution budget to expire until a worker
        // starts it; otherwise long-dated posts expire while still queued.
        if (job.scheduledAt && !job.startedAt)
          return { outcome: "ignored" as const, jobType: undefined };
        const policy = (job.retryPolicyJson ?? {}) as Record<string, unknown>;
        // Keep pre-policy backlog untouched during rollout. Only jobs admitted
        // with an explicit deadline mode participate in automatic expiry.
        if (policy.deadlineMode !== "adaptive" && policy.deadlineMode !== "fixed")
          return { outcome: "ignored" as const, jobType: undefined };
        const deadlineMs = await getEffectiveWorkerJobDeadlineMs({
          jobType: job.jobType,
          contractVersion: job.contractVersion,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          runtimeType: job.runtimeType,
          executionClass: job.executionClass,
          input: job.inputJson ?? {},
          retryPolicy: policy as { deadlineMs?: number; deadlineMode?: "adaptive" | "fixed" },
          timeoutSeconds: job.timeoutSeconds, createdAt: job.createdAt, attempt: job.attempt,
        });
        const deadlineAnchor = marketplaceJob
          ? job.startedAt ?? job.createdAt
          : job.jobType === "external_agent_task" && spec224Run && spec224Projection
            ? job.scheduledAt ?? job.createdAt
            : job.createdAt;
        if (now.getTime() < deadlineAnchor.getTime() + deadlineMs)
          return { outcome: "ignored" as const, jobType: undefined };
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedAttempt: job.attempt,
          values: {
            status: "expired",
            statusReason: "job_deadline",
            errorCode: "JOB_DEADLINE_EXPIRED",
            errorMessage: "Job deadline has elapsed",
            nextRetryAt: null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            finishedAt: now,
          },
        });
        if (!updated) return { outcome: "ignored" as const, jobType: undefined };
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: "expired",
              recoveryReason: "job_deadline",
            },
          });
        await repo.cancelUnpublishedOutbox({
          jobId,
          reason: "expired:job_deadline",
          cancelledAt: now,
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "TIMEOUT",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `deadline-timeout:${jobId}:${job.attempt}`,
          payloadJson: { kind: "deadline" },
        });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "EXPIRED",
          attemptId: currentAttempt?.id,
          eventIdempotencyKey: `deadline-expired:${jobId}:${job.attempt}`,
          payloadJson: { reason: "job_deadline" },
        });
        return { outcome: "expired" as const, jobType: job.jobType };
      });
      if (result.outcome === "expired") await runExpiredJobSettlementHook(jobId, result.jobType);
      return result.outcome;
    },

    async recoverExpiredLease(
      jobId: string,
      now = new Date()
    ): Promise<"recovered" | "ignored"> {
      const result = await repository.transaction(async repo => {
        const job = await repo.findJob(jobId);
        if (
          !job ||
          !["leased", "running", "waiting_external"].includes(job.status) ||
          !job.leaseExpiresAt ||
          job.leaseExpiresAt > now
        )
          return { outcome: "ignored" as const, jobType: undefined, status: undefined };
        const currentAttempt = await repo.findAttempt(jobId, job.attempt);
        const policy = (job.retryPolicyJson ?? {}) as Record<string, unknown>;
        // Legacy jobs remain reviewable and are not automatically requeued.
        if (policy.deadlineMode !== "adaptive" && policy.deadlineMode !== "fixed")
          return { outcome: "ignored" as const, jobType: undefined, status: undefined };
        const effectiveDeadlineMs = await getEffectiveWorkerJobDeadlineMs({
          jobType: job.jobType,
          contractVersion: job.contractVersion,
          tenantId: job.tenantId,
          requestedByUserId: job.requestedByUserId,
          runtimeType: job.runtimeType,
          executionClass: job.executionClass,
          input: job.inputJson ?? {},
          retryPolicy: policy as { deadlineMs?: number; deadlineMode?: "adaptive" | "fixed" },
          timeoutSeconds: job.timeoutSeconds, createdAt: job.createdAt, attempt: job.attempt,
        });
        const withinDeadline = now.getTime() < job.createdAt.getTime() + effectiveDeadlineMs;
        const shouldRetry = withinDeadline && job.attempt < job.maxAttempts;
        const nextAttempt = shouldRetry ? job.attempt + 1 : job.attempt;
        const nextAttemptId = shouldRetry ? randomUUID() : undefined;
        const nextStatus = shouldRetry ? "retry_scheduled" : "expired";
        const baseDelayMs =
          Number.isFinite(Number(policy.baseDelayMs)) &&
          Number(policy.baseDelayMs) >= 0
            ? Number(policy.baseDelayMs)
            : 1000;
        const maxDelayMs =
          Number.isFinite(Number(policy.maxDelayMs)) &&
          Number(policy.maxDelayMs) >= baseDelayMs
            ? Number(policy.maxDelayMs)
            : 900000;
        const jitter =
          policy.jitter === "bounded" || policy.jitter === "recorded"
            ? policy.jitter
            : "none";
        const retryDelay = calculateRetryDelay(
          job.attempt,
          baseDelayMs,
          maxDelayMs,
          jitter,
          job.id
        );
        const updated = await repo.updateJob({
          jobId,
          expectedStatus: job.status,
          expectedAttempt: job.attempt,
          expectedFencingVersion: job.fencingVersion,
          values: {
            status: nextStatus,
            attempt: nextAttempt,
            nextRetryAt: shouldRetry ? nowPlus(retryDelay, now) : null,
            leaseOwnerToken: null,
            leaseExpiresAt: null,
            heartbeatAt: now,
            finishedAt: shouldRetry ? null : now,
            statusReason: "lease_expired",
            errorCode: shouldRetry ? "LEASE_EXPIRED_RETRYING" : "LEASE_EXPIRED",
            errorMessage:
              "Execution lease expired before the attempt completed",
          },
        });
        if (!updated) return { outcome: "ignored" as const, jobType: undefined, status: undefined };
        if (currentAttempt)
          await repo.updateAttempt({
            attemptId: currentAttempt.id,
            values: {
              finishedAt: now,
              terminalClass: nextStatus === "expired" ? "expired" : "retryable",
              recoveryReason: "lease_expired",
            },
          });
        if (nextStatus === "expired")
          await repo.cancelUnpublishedOutbox({
            jobId,
            reason: "expired:lease_expired",
            cancelledAt: now,
          });
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "LEASE_EXPIRED",
          eventIdempotencyKey: `lease-expired:${jobId}:${job.fencingVersion}`,
          payloadJson: { attempt: job.attempt, priorStatus: job.status },
        });
        if (shouldRetry && nextAttemptId) {
          await repo.insertAttempt({
            id: nextAttemptId,
            workerJobId: jobId,
            attempt: nextAttempt,
            leaseGeneration: 0,
            recoveryReason: "lease_expired",
          });
          await repo.insertEvent({
            workerJobId: jobId,
            eventType: "DISPATCH_REQUESTED",
            attemptId: nextAttemptId,
            eventIdempotencyKey: `dispatch-requested:${jobId}:${nextAttempt}`,
            payloadJson: { attempt: nextAttempt, reason: "lease_expired" },
          });
          await repo.insertOutbox({
            workerJobId: jobId,
            attemptId: nextAttemptId,
            envelopeVersion: job.contractVersion,
            envelopeJson: {
              jobId,
              businessAttempt: nextAttempt,
              contractVersion: job.contractVersion,
              attemptId: nextAttemptId,
            },
            dedupeKey: `job:${jobId}:attempt:${nextAttempt}`,
            nextAttemptAt: nowPlus(retryDelay, now),
          });
        }
        await repo.insertEvent({
          workerJobId: jobId,
          eventType: "RECOVERED",
          eventIdempotencyKey: `recovered:${jobId}:${job.fencingVersion}`,
          payloadJson: {
            nextStatus,
            nextAttempt,
            retryDelayMs: shouldRetry ? retryDelay : undefined,
            jitter: shouldRetry ? jitter : undefined,
          },
        });
        return { outcome: "recovered" as const, jobType: job.jobType, status: nextStatus };
      });
      if (result.outcome === "recovered" && result.status === "expired") {
        await runExpiredJobSettlementHook(jobId, result.jobType);
      }
      return result.outcome;
    },

    async assertActive(lease: LeaseContext): Promise<void> {
      await repository.transaction(async repo => {
        const job = await repo.findJob(lease.jobId);
        const attempt = job
          ? await repo.findAttempt(job.id, job.attempt)
          : null;
        if (
          !job ||
          !attempt ||
          attempt.id !== lease.attemptId ||
          attempt.leaseGeneration !== lease.fencingVersion ||
          job.status !== "running" ||
          job.leaseOwnerToken !== leaseHash(lease.leaseToken) ||
          job.fencingVersion !== lease.fencingVersion
        ) {
          throw new JobControlPlaneError(
            "JOB_LEASE_STALE",
            "Job lease is no longer active"
          );
        }
      });
    },
  };
}

async function guardedLeaseUpdate(
  repository: JobControlPlaneRepository,
  lease: LeaseContext,
  expectedStatus: string,
  nextStatus: string,
  eventType: string,
  payload: Record<string, unknown>,
  values: Record<string, unknown> = {},
  settlement?: { settlementKey: string; settlementType: string }
): Promise<void> {
  assertCanonicalJobTransition(expectedStatus, nextStatus);
  await repository.transaction(async repo => {
    const job = await repo.findJob(lease.jobId);
    await assertLeaseAttempt(repo, lease, job);
    const updated = await repo.updateJob({
      jobId: lease.jobId,
      expectedStatus,
      expectedLeaseHash: leaseHash(lease.leaseToken),
      expectedFencingVersion: lease.fencingVersion,
      values: { ...values, status: nextStatus },
    });
    if (!updated)
      throw new JobControlPlaneError(
        "JOB_LEASE_STALE",
        "Job lease is no longer active"
      );
    if (settlement) {
      await repo.insertSettlement({
        workerJobId: lease.jobId,
        attemptId: lease.attemptId,
        settlementKey: settlement.settlementKey,
        settlementType: settlement.settlementType,
        payloadJson: redactJobPayload(payload) as Record<string, unknown>,
      });
      await repo.insertEvent({
        workerJobId: lease.jobId,
        eventType: "SETTLEMENT_RECORDED",
        attemptId: lease.attemptId,
        eventIdempotencyKey: `settlement:${settlement.settlementKey}`,
        payloadJson: {
          settlementType: settlement.settlementType,
          settlementKey: settlement.settlementKey,
        },
      });
    }
    if (eventType === "STARTED") {
      await repo.updateAttempt({
        attemptId: lease.attemptId,
        values: {
          startedAt: new Date(),
          leaseExpiresAt: values.leaseExpiresAt ?? job!.leaseExpiresAt,
        },
      });
    } else if (eventType === "COMPLETED") {
      await repo.updateAttempt({
        attemptId: lease.attemptId,
        values: { finishedAt: new Date(), terminalClass: "succeeded" },
      });
    }
    await repo.insertEvent({
      workerJobId: lease.jobId,
      eventType,
      attemptId: lease.attemptId,
      eventIdempotencyKey: boundedEventKey(
        eventType.toLowerCase(),
        lease.attemptId,
        createHash("sha256")
          .update(JSON.stringify(payload), "utf8")
          .digest("hex")
      ),
      payloadJson: payload,
    });
  });
}

async function assertLeaseAttempt(
  repo: TxRepo,
  lease: LeaseContext,
  job: WorkerJob | null
): Promise<void> {
  if (!job)
    throw new JobControlPlaneError(
      "JOB_LEASE_STALE",
      "Job lease is no longer active"
    );
  const attempt = await repo.findAttempt(job.id, job.attempt);
  if (!attempt)
    throw new JobControlPlaneError(
      "JOB_LEASE_STALE",
      "Job attempt lease is no longer active"
    );
  assertCanonicalLeaseFence({
    expectedAttemptId: lease.attemptId,
    actualAttemptId: attempt.id,
    expectedFencingVersion: lease.fencingVersion,
    actualFencingVersion: attempt.leaseGeneration,
  });
}

export function isRetryableError(error: unknown): boolean {
  if (
    error &&
    typeof error === "object" &&
    "class" in error &&
    (error as { class?: unknown }).class === "retryable"
  )
    return true;
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
  } | null;
  const code = String(candidate?.code ?? candidate?.name ?? "").toUpperCase();
  const status = Number(candidate?.statusCode ?? candidate?.status);
  return (
    [
      "TIMEOUTERROR",
      "ABORTERROR",
      "ECONNRESET",
      "ETIMEDOUT",
      "EAI_AGAIN",
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "UNAVAILABLE",
      "TEMPORARY_UNAVAILABLE",
      "RETRYABLE",
    ].includes(code) ||
    /^HTTP_?(408|429|502|503|504)$/.test(code) ||
    status === 408 ||
    status === 429 ||
    (Number.isInteger(status) && status >= 500 && status <= 599)
  );
}

/**
 * Convert executor failures into the three control-plane classes. A
 * non-retryable error is not automatically permanent: provider ambiguity,
 * malformed runtime errors, and missing evidence must remain operator-review
 * failures instead of being silently treated as safe business failures.
 */
export function classifyJobError(
  error: unknown
): "retryable" | "permanent" | "unknown" {
  if (error && typeof error === "object" && "class" in error) {
    const explicitClass = (error as { class?: unknown }).class;
    if (
      explicitClass === "retryable" ||
      explicitClass === "permanent" ||
      explicitClass === "unknown"
    )
      return explicitClass;
  }
  if (isRetryableError(error)) return "retryable";
  const candidate = error as {
    code?: unknown;
    name?: unknown;
    status?: unknown;
    statusCode?: unknown;
  } | null;
  const code = String(candidate?.code ?? candidate?.name ?? "").toUpperCase();
  const status = Number(candidate?.statusCode ?? candidate?.status);
  if (
    (Number.isInteger(status) &&
      status >= 400 &&
      status <= 499 &&
      status !== 408 &&
      status !== 429) ||
    [
      "INVALID_INPUT",
      "INVALID_REQUEST",
      "INVALID_CREDENTIAL",
      "PERMISSION_DENIED",
      "FORBIDDEN",
      "UNAUTHORIZED",
      "INSUFFICIENT_CREDIT",
      "POLICY_REJECTED",
      "UNSUPPORTED_FORMAT",
      "UNSUPPORTED_JOB_CONTRACT",
      "JOB_EXECUTOR_UNREGISTERED",
      "JOB_CONTEXT_INVALID",
      "AUTOMATION_DOMAIN_FAILURE",
    ].includes(code) ||
    (/^HTTP_?4\d{2}$/.test(code) && !/^HTTP_?(408|429)$/.test(code))
  ) {
    return "permanent";
  }
  return "unknown";
}

export function calculateRetryDelay(
  attempt: number,
  baseDelayMs = 1000,
  maxDelayMs = 900_000,
  jitter: "none" | "bounded" | "recorded" = "none",
  seed = "",
  retryDelaysMs?: number[]
): number {
  if (
    !Number.isSafeInteger(attempt) ||
    attempt < 1 ||
    !Number.isFinite(baseDelayMs) ||
    baseDelayMs < 0 ||
    !Number.isFinite(maxDelayMs) ||
    maxDelayMs < baseDelayMs
  ) {
    throw new JobControlPlaneError(
      "RETRY_POLICY_INVALID",
      "Retry delay policy is invalid"
    );
  }
  if (jitter !== "none" && jitter !== "bounded" && jitter !== "recorded")
    throw new JobControlPlaneError(
      "RETRY_POLICY_INVALID",
      "Retry jitter policy is invalid"
    );
  const configuredDelay = retryDelaysMs?.[attempt - 1];
  const exponential = Math.min(
    maxDelayMs,
    Number.isSafeInteger(configuredDelay) && configuredDelay! >= 0
      ? configuredDelay!
      : baseDelayMs * 2 ** (attempt - 1)
  );
  if (jitter === "none" || exponential === 0) return exponential;
  const digest = createHash("sha256")
    .update(`${seed}:${attempt}`, "utf8")
    .digest();
  const fraction = digest.readUInt32BE(0) / 0xffffffff;
  return Math.min(maxDelayMs, Math.round(exponential * (1 + fraction * 0.25)));
}

export {
  canonicalizeJobDefinition,
  computeJobDefinitionHash,
  redactJobPayload,
  validateJobDefinition,
  normalizeIdempotencyKey,
};
async function runExpiredJobSettlementHook(jobId: string, jobType: string | undefined): Promise<void> {
  if (!jobType) return;
  try {
    await runJobSettlementHooks({ jobId, jobType });
  } catch (error) {
    console.error("[Feature186] post-expiry hook failed", {
      jobId,
      jobType,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown_error",
    });
  }
}
