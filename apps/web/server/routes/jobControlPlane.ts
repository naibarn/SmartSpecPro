import type { Express, Request, Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, sql } from "drizzle-orm";

import { compareCachedInternalToken } from "../services/appRuntimeConfig";
import { createJobControlPlane, recordAuthenticatedJobCallback } from "../services/jobControlPlane";
import { createControlPlaneJob } from "../services/jobControlPlaneGateway";
import {
  createSpec224ApprovalContinuation,
  createSpec224ExternalApprovalAuthority,
  parseSpec224ExternalApprovalPayload,
} from "../services/spec224ApprovalContinuation";
import { db, getDb } from "../db";
import { workerJobAttempts, workerJobDispatches, workerJobs } from "../../drizzle/schema";
import { prepareCloudflareMediaProbe } from "../services/cloudflareMediaProbe";
import { parseMediaProbeCandidate } from "../services/cloudflareMediaProbeContracts";
import { createJobReporter } from "../services/jobReporter";
import { M3_PARITY_CONTRACT, M3_PARITY_JOB, m3ParityJobInputSchema } from "../services/cloudflareM3ParityJobContract";

const M3_PARITY_JOB_TYPES = new Set([
  `${M3_PARITY_JOB}.credit_billing_acceptance`,
  `${M3_PARITY_JOB}.queue_recovery_acceptance`,
]);

const leaseSchema = z.object({
  jobId: z.string().min(1).max(36),
  attemptId: z.string().min(1),
  leaseToken: z.string().min(1),
  fencingVersion: z.number().int().nonnegative(),
  expiresAt: z.string().default(""),
});
const progressSchema = z.object({
  progress: z.number().finite().min(0).max(100),
  stage: z.string().trim().min(1).max(100),
  message: z.string().max(500).optional(),
  measured: z.record(z.union([z.number(), z.string().max(200), z.boolean()])).optional(),
});
const legacyStatusSchema = z.record(z.unknown()).refine(value => Object.keys(value).length <= 100, { message: "Legacy status contains too many fields" });
type DispatchObservation = {
  adapter: string;
  referenceNamespace: string;
  dedupeKey: string;
  publicationStatus: string;
  queueJobId: string | null;
  celeryTaskId: string | null;
  providerJobId: string | null;
  workflowInstanceId: string | null;
  containerInstanceId: string | null;
  createdAt: Date;
  publishedAt: Date | null;
  consumedAt: Date | null;
};
const resultSchema = z.object({ resultRef: z.string().max(2000).optional(), output: z.record(z.unknown()).optional() });
const errorSchema = z.object({ code: z.string().trim().min(1).max(100), message: z.string().max(2000), class: z.enum(["retryable", "permanent", "unknown"]), operatorReviewRequired: z.boolean().optional() });
const externalWaitSchema = z.object({ operationKey: z.string().trim().min(1).max(200), providerReference: z.string().max(255).optional(), resumeAfter: z.string().datetime({ offset: true }) });
const externalSettlementSchema = z.object({
  jobId: z.string().trim().min(1).max(36),
  resultRef: z.string().trim().min(1).max(255).optional(),
  operationKey: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(1).max(500).optional(),
  operatorReviewRequired: z.boolean().optional(),
  pollerLeaseTokenHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
});
const p213ApprovalDecisionSchema = z.object({
  jobId: z.string().trim().min(1).max(36),
  tenantId: z.string().trim().min(1).max(36),
  operationKey: z.string().trim().min(1).max(200),
  approvalRequestId: z.string().trim().min(1).max(255),
  decision: z.enum(["approved", "rejected"]),
  runnerId: z.string().trim().min(1).max(160),
  adapter: z.string().trim().min(1).max(80),
  actionId: z.string().trim().min(1).max(255),
  runnerSessionId: z.string().trim().min(1).max(160),
  fencingVersion: z.number().int().nonnegative(),
  approverId: z.number().int().positive(),
});
const externalRegistrationSchema = z.object({
  jobId: z.string().trim().min(1).max(36),
  operationKey: z.string().trim().min(1).max(200),
  provider: z.string().trim().min(1).max(64),
  providerJobId: z.string().trim().min(1).max(255),
  nextPollAt: z.string().datetime({ offset: true }),
  providerDeadlineAt: z.string().datetime({ offset: true }),
});
const callbackSchema = z.object({
  adapterNamespace: z.string().trim().min(1).max(120),
  providerEventId: z.string().trim().min(1).max(255).optional(),
  replayKey: z.string().trim().min(1).max(255).optional(),
  occurredAt: z.string().datetime({ offset: true }),
  tenantId: z.string().trim().min(1).max(36).optional(),
  jobId: z.string().trim().min(1).max(36).optional(),
  businessAttempt: z.number().int().positive().optional(),
  payload: z.record(z.unknown()),
}).refine(value => Boolean(value.providerEventId) !== Boolean(value.replayKey), { message: "Callback requires exactly one replay identity" });

const createSchema = z.object({
  context: z.object({
    tenantId: z.string().trim().min(1).max(36),
    actorType: z.enum(["user", "admin", "system"]),
    actorId: z.number().int().positive().optional(),
    authorizationScope: z.string().trim().min(1).max(160),
    correlationId: z.string().trim().min(1).max(160),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  }),
  definition: z.object({
    contractVersion: z.string().trim().min(1).max(40),
    jobType: z.string().trim().min(1).max(100),
    executionClass: z.enum(["short", "long", "external", "cpu", "gpu", "scheduled"]),
    priority: z.number().int().min(-1000).max(1000).optional(),
    input: z.record(z.unknown()),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    retryPolicy: z.object({
      maxAttempts: z.number().int().min(1).max(20),
      baseDelayMs: z.number().int().min(0).max(900000),
      maxDelayMs: z.number().int().min(0).max(3600000),
      jitter: z.enum(["none", "bounded", "recorded"]),
      deadlineMs: z.number().int().positive().max(7 * 24 * 60 * 60 * 1000),
      allowedErrorClasses: z.array(z.string().min(1).max(64)).max(20),
    }),
    timeoutPolicy: z.object({
      softTimeoutMs: z.number().int().min(0).max(7 * 24 * 60 * 60 * 1000),
      hardTimeoutMs: z.number().int().positive().max(7 * 24 * 60 * 60 * 1000),
    }),
    requiredCapabilities: z.record(z.unknown()).optional(),
    schedule: z.object({
      scheduleId: z.string().trim().min(1).max(160),
      occurrenceKey: z.string().trim().min(1).max(200),
      scheduleVersion: z.string().trim().min(1).max(80),
      timezone: z.string().trim().min(1).max(80),
      missedOccurrencePolicy: z.enum(["skip", "coalesce", "catch_up"]),
    }).optional(),
  }),
  runtimeType: z.enum(["python_job_worker", "node_job_worker"]).optional(),
  admissionMode: z.enum(["strict", "durable_queue"]).optional(),
});

function internalAuth(req: Request, res: Response): boolean {
  if (compareCachedInternalToken(req.header("x-internal-token"))) return true;
  res.status(401).json({ error: "Invalid internal token" });
  return false;
}

function cloudflareControlPlaneAuth(req: Request, res: Response): boolean {
  const expected = process.env.CLOUDFLARE_CONTROL_PLANE_TOKEN?.trim() ?? "";
  const provided = req.header("x-cloudflare-control-plane-token")?.trim() ?? "";
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (expectedBytes.length > 0 && expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes)) return true;
  res.status(401).json({ error: "CLOUDFLARE_CONTROL_PLANE_AUTH_REQUIRED" });
  return false;
}

const canonicalCloudflareEnvelopeSchema = z.object({
  job_id: z.string().trim().min(1).max(36),
  business_attempt: z.number().int().positive(),
  attempt_id: z.string().trim().min(1).max(512).nullable(),
  contract_version: z.string().trim().min(1).max(40),
  dispatch_id: z.string().trim().min(1).max(128),
  dedupe_key: z.string().trim().min(1).max(200),
  routing_metadata: z.record(z.unknown()),
}).strict();

const cloudflareResultSchema = resultSchema.strict().refine(
  result => Buffer.byteLength(JSON.stringify(result), "utf8") <= 24 * 1024,
  { message: "Cloudflare job result is too large" },
);
const cloudflareDeliverySchema = z.object({
  jobId: z.string().trim().min(1).max(36),
  envelope: canonicalCloudflareEnvelopeSchema,
  claim: leaseSchema,
  delivery: z.object({
    queueName: z.literal("smartspec-canonical-job-queue-production"),
    messageId: z.string().trim().min(1).max(200),
    workerVersionId: z.string().uuid(),
    dispatchId: z.string().trim().min(1).max(128),
    dedupeKey: z.string().trim().min(1).max(200),
  }).strict().optional(),
}).strict();
const CLOUDFLARE_DELIVERY_ADAPTERS = new Set(["cloudflare-queues", "cloudflare-workflows"]);
const CLOUDFLARE_CANONICAL_RUNTIMES = new Set(["node_job_worker", "python_job_worker", "external_runtime"]);

async function getAuthorizedCloudflareJob(envelope: z.infer<typeof canonicalCloudflareEnvelopeSchema>) {
  const [row] = await getDb().select({
    jobId: workerJobs.id, tenantId: workerJobs.tenantId, requestedByUserId: workerJobs.requestedByUserId,
    jobType: workerJobs.jobType, status: workerJobs.status, runtimeType: workerJobs.runtimeType,
    executionClass: workerJobs.executionClass, contractVersion: workerJobs.contractVersion,
    attempt: workerJobs.attempt, input: workerJobs.inputJson, requiredCapabilities: workerJobs.capabilityRequirementsJson, operatorReviewRequired: workerJobs.operatorReviewRequired,
    leaseExpiresAt: workerJobs.leaseExpiresAt, startedAt: workerJobs.startedAt,
    timeoutPolicyJson: workerJobs.timeoutPolicyJson, timeoutSeconds: workerJobs.timeoutSeconds,
    dispatchId: workerJobDispatches.id, dispatchAttemptId: workerJobDispatches.attemptId,
    dispatchDedupeKey: workerJobDispatches.dedupeKey, dispatchAdapter: workerJobDispatches.adapter,
    publicationStatus: workerJobDispatches.publicationStatus, publishedAt: workerJobDispatches.publishedAt,
    consumedAt: workerJobDispatches.consumedAt,
  }).from(workerJobs).innerJoin(workerJobDispatches, and(
    eq(workerJobDispatches.workerJobId, workerJobs.id),
    eq(workerJobDispatches.id, envelope.dispatch_id),
  )).where(and(eq(workerJobs.id, envelope.job_id), eq(workerJobDispatches.dedupeKey, envelope.dedupe_key))).limit(1);
  if (!row) {
    const [job] = await getDb().select({ id: workerJobs.id }).from(workerJobs).where(eq(workerJobs.id, envelope.job_id)).limit(1);
    return job ? { state: "dispatch_pending" as const } : { state: "not_found" as const };
  }
  const attemptDedupeKey = `job:${envelope.job_id}:attempt:${envelope.business_attempt}`;
  if (row.contractVersion !== envelope.contract_version ||
      !CLOUDFLARE_DELIVERY_ADAPTERS.has(row.dispatchAdapter) || row.dispatchDedupeKey !== envelope.dedupe_key ||
      !(row.dispatchDedupeKey === attemptDedupeKey || row.dispatchDedupeKey.startsWith(`${attemptDedupeKey}:`)) ||
      row.dispatchAttemptId !== envelope.attempt_id || !row.publishedAt ||
      !(row.publicationStatus === "published" || (row.publicationStatus === "consumed" && row.consumedAt)) ||
      (row.dispatchAdapter === "cloudflare-workflows" && (row.tenantId !== process.env.CLOUDFLARE_WORKFLOW_TENANT_ID?.trim() ||
        !(Date.parse(process.env.CLOUDFLARE_WORKFLOW_EXPIRES_AT ?? "") > Date.now()))) ||
      !CLOUDFLARE_CANONICAL_RUNTIMES.has(row.runtimeType) || Object.keys(envelope.routing_metadata).length > 16) {
    return { state: "envelope_mismatch" as const };
  }
  return { state: "authorized" as const, row };
}

function fail(res: Response, error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "JOB_CONTROL_PLANE_ERROR";
  const status = code === "JOB_NOT_FOUND" ? 404 : code === "JOB_STATE_CONFLICT" || code === "JOB_LEASE_STALE" ? 409 : 400;
  res.status(status).json({ error: code });
}

export function registerJobControlPlaneRoutes(app: Express): void {
  app.post("/api/internal/job-control-plane/create", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid create request" });
    try {
      const result = await createControlPlaneJob({
        context: parsed.data.context,
        definition: parsed.data.definition,
        createOptions: {
          runtimeType: parsed.data.runtimeType,
          admissionMode: parsed.data.admissionMode,
        },
      });
      return res.json(result);
    } catch (error) { return fail(res, error); }
  });

  // Dedicated Cloudflare Worker boundary. It exposes only the canonical
  // dispatch, claim and lease settlement operations required by native jobs;
  // the general internal gateway credential is never accepted here.
  app.post("/api/internal/cloudflare-job-control/context", async (req, res) => {
    if (!cloudflareControlPlaneAuth(req, res)) return;
    const parsed = z.object({ jobId: z.string().trim().min(1).max(36), envelope: canonicalCloudflareEnvelopeSchema }).strict().safeParse(req.body);
    if (!parsed.success || parsed.data.jobId !== parsed.data.envelope.job_id) return res.status(400).json({ error: "CLOUDFLARE_JOB_CONTEXT_INVALID" });
    try {
      const authorized = await getAuthorizedCloudflareJob(parsed.data.envelope);
      if (authorized.state === "not_found") return res.status(404).json({ error: "JOB_NOT_FOUND" });
      if (authorized.state === "dispatch_pending") return res.status(503).json({ error: "CLOUDFLARE_DISPATCH_NOT_VISIBLE" });
      if (authorized.state !== "authorized") return res.status(409).json({ error: "CLOUDFLARE_DISPATCH_MISMATCH" });
      if (authorized.row.attempt !== parsed.data.envelope.business_attempt) return res.json({ job: null, disposition: "ack" });
      const context = await createJobControlPlane().getContext(parsed.data.jobId, {
        tenantId: authorized.row.tenantId,
        requestedByUserId: authorized.row.requestedByUserId ?? undefined,
      });
      if (!context) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      return res.json({ job: {
        jobId: context.jobId, tenantId: context.tenantId, contractVersion: context.contractVersion,
        businessAttempt: context.attempt, status: authorized.row.status, operatorReviewRequired: authorized.row.operatorReviewRequired,
        jobType: context.jobType, executionClass: context.executionClass, input: context.input, requiredCapabilities: context.requiredCapabilities,
      } });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/cloudflare-job-control/claim", async (req, res) => {
    if (!cloudflareControlPlaneAuth(req, res)) return;
    const parsed = z.object({ jobId: z.string().trim().min(1).max(36), envelope: canonicalCloudflareEnvelopeSchema }).strict().safeParse(req.body);
    if (!parsed.success || parsed.data.jobId !== parsed.data.envelope.job_id) return res.status(400).json({ error: "CLOUDFLARE_JOB_CLAIM_INVALID" });
    try {
      const authorized = await getAuthorizedCloudflareJob(parsed.data.envelope);
      if (authorized.state === "dispatch_pending") return res.status(503).json({ error: "CLOUDFLARE_DISPATCH_NOT_VISIBLE" });
      if (authorized.state !== "authorized") return res.status(409).json({ error: "CLOUDFLARE_DISPATCH_MISMATCH" });
      if (authorized.row.attempt !== parsed.data.envelope.business_attempt ||
          ["succeeded", "failed", "cancelled", "canceled", "expired"].includes(authorized.row.status) || authorized.row.operatorReviewRequired) {
        return res.json({ state: "terminal" });
      }
      const adapter = authorized.row.dispatchAdapter;
      const lease = await createJobControlPlane().claim({ jobId: parsed.data.jobId, runnerId: `${adapter}:${process.env.CLOUDFLARE_ENVIRONMENT?.slice(0, 64) || "worker"}`,
        adapter, attemptId: parsed.data.envelope.attempt_id ?? undefined });
      if (!lease) return res.json({ state: "retry" });
      await createJobControlPlane().start(lease);
      return res.json({ state: "claimed", claim: { attemptId: lease.attemptId, leaseToken: lease.leaseToken, fencingVersion: lease.fencingVersion, expiresAt: lease.expiresAt } });
    } catch (error) { return fail(res, error); }
  });

  // Native Workflow orchestration may delegate this one idempotent domain
  // operation to its existing Node executor. This is a hybrid execution port,
  // not a generic internal-token proxy or a caller-selected executor registry.
  app.post("/api/internal/cloudflare-job-control/execute", async (req, res) => {
    if (!cloudflareControlPlaneAuth(req, res)) return;
    const parsed = cloudflareDeliverySchema.safeParse(req.body);
    if (!parsed.success || parsed.data.jobId !== parsed.data.envelope.job_id || parsed.data.claim.jobId !== parsed.data.jobId) return res.status(400).json({ error: "CLOUDFLARE_JOB_EXECUTION_INVALID" });
    try {
      const authorized = await getAuthorizedCloudflareJob(parsed.data.envelope);
      const m3Parity = authorized.state === "authorized" &&
        M3_PARITY_JOB_TYPES.has(authorized.row.jobType) &&
        authorized.row.contractVersion === M3_PARITY_CONTRACT;
      if (m3Parity) {
        const delivery = parsed.data.delivery;
        const transport = process.env.CLOUDFLARE_WORKFLOW_TRANSPORT?.trim();
        if (!delivery || transport !== "queues" ||
            authorized.row.dispatchAdapter !== "cloudflare-queues" ||
            authorized.row.tenantId !== process.env.CLOUDFLARE_WORKFLOW_TENANT_ID?.trim() ||
            !(Date.parse(process.env.CLOUDFLARE_WORKFLOW_EXPIRES_AT ?? "") > Date.now()) ||
            authorized.row.executionClass !== "short" || authorized.row.runtimeType !== "node_job_worker" ||
            authorized.row.status !== "running" || authorized.row.operatorReviewRequired ||
            authorized.row.attempt !== parsed.data.envelope.business_attempt ||
            !authorized.row.leaseExpiresAt || authorized.row.leaseExpiresAt.getTime() <= Date.now() ||
            delivery.dispatchId !== parsed.data.envelope.dispatch_id ||
            delivery.dedupeKey !== parsed.data.envelope.dedupe_key ||
            delivery.dedupeKey !== `job:${parsed.data.jobId}:attempt:${parsed.data.envelope.business_attempt}`) {
          return res.status(409).json({ error: "M3_PARITY_QUEUE_DELIVERY_NOT_ADMITTED" });
        }
        const controlPlane = createJobControlPlane();
        const context = await controlPlane.getContext(parsed.data.jobId, {
          tenantId: authorized.row.tenantId,
          requestedByUserId: authorized.row.requestedByUserId ?? undefined,
        });
        const input = context && m3ParityJobInputSchema.safeParse(context.input);
        if (!context || !input?.success || context.jobId !== parsed.data.jobId ||
            context.tenantId !== authorized.row.tenantId ||
            context.attempt !== parsed.data.envelope.business_attempt ||
            context.jobType !== authorized.row.jobType ||
            context.contractVersion !== M3_PARITY_CONTRACT || context.executionClass !== "short" ||
            context.requestedByUserId !== authorized.row.requestedByUserId ||
            input.data.submissionId !== context.jobId || input.data.tenantId !== context.tenantId ||
            input.data.operation !== context.jobType.slice(`${M3_PARITY_JOB}.`.length) ||
            input.data.contractVersion !== context.contractVersion) {
          return res.status(409).json({ error: "M3_PARITY_JOB_SCOPE_MISMATCH" });
        }
        await controlPlane.assertActive(parsed.data.claim);
        await controlPlane.heartbeat(parsed.data.claim);
        const { defaultJobExecutorRegistry } = await import("../services/jobExecutorRegistry");
        const registration = defaultJobExecutorRegistry.resolve(context.jobType, context.contractVersion);
        if (!registration || registration.executionClass !== "short")
          return res.status(503).json({ error: "M3_PARITY_EXECUTOR_UNAVAILABLE" });
        const result = await registration.executor({
          context: { ...context, cloudflareQueueDelivery: delivery },
          lease: parsed.data.claim,
          reporter: createJobReporter(controlPlane),
          controlPlane,
        });
        await controlPlane.assertActive(parsed.data.claim);
        return res.json({ result: cloudflareResultSchema.parse(result) });
      }
      if (authorized.state === "authorized" && authorized.row.attempt === parsed.data.envelope.business_attempt &&
          !authorized.row.operatorReviewRequired && parseMediaProbeCandidate(authorized.row)) {
        // This branch prepares owned R2 input only. CPU work happens inside
        // the fixed private Runner, never through a Python/command proxy.
        return res.json(await prepareCloudflareMediaProbe(authorized.row, parsed.data.claim, createJobControlPlane()));
      }
      if (authorized.state !== "authorized" || authorized.row.attempt !== parsed.data.envelope.business_attempt ||
          !["workflows", "queues"].includes(process.env.CLOUDFLARE_WORKFLOW_TRANSPORT?.trim() || "workflows") ||
          authorized.row.tenantId !== process.env.CLOUDFLARE_WORKFLOW_TENANT_ID?.trim() ||
          !(Date.parse(process.env.CLOUDFLARE_WORKFLOW_EXPIRES_AT ?? "") > Date.now()) ||
          authorized.row.dispatchAdapter !== ((process.env.CLOUDFLARE_WORKFLOW_TRANSPORT?.trim() || "workflows") === "queues" ? "cloudflare-queues" : "cloudflare-workflows") ||
          authorized.row.runtimeType !== "node_job_worker" || authorized.row.jobType !== "emergency.report.intake" ||
          authorized.row.contractVersion !== "feature-186-v1" || authorized.row.executionClass !== "short" ||
          authorized.row.status !== "running" || authorized.row.operatorReviewRequired ||
          !authorized.row.leaseExpiresAt || authorized.row.leaseExpiresAt.getTime() <= Date.now()) {
        return res.status(409).json({ error: "CLOUDFLARE_JOB_EXECUTION_NOT_ADMITTED" });
      }
      const controlPlane = createJobControlPlane();
      const context = await controlPlane.getContext(parsed.data.jobId, {
        tenantId: authorized.row.tenantId, requestedByUserId: authorized.row.requestedByUserId ?? undefined,
      });
      if (!context || context.jobId !== parsed.data.jobId || context.tenantId !== authorized.row.tenantId ||
          context.attempt !== parsed.data.envelope.business_attempt || context.jobType !== authorized.row.jobType ||
          context.contractVersion !== authorized.row.contractVersion || context.executionClass !== "short" ||
          context.input.tenantId !== context.tenantId || typeof context.input.reportId !== "string" ||
          !context.input.reportId || context.input.reportId.length > 36 ||
          Object.keys(context.input).some(key => key !== "reportId" && key !== "tenantId")) {
        return res.status(409).json({ error: "CLOUDFLARE_JOB_EXECUTION_SCOPE_MISMATCH" });
      }
      // Check both the current fence and the hard execution deadline before
      // the domain operation. The executor checks the fence around its write.
      await controlPlane.assertActive(parsed.data.claim);
      await controlPlane.heartbeat(parsed.data.claim);
      const { defaultJobExecutorRegistry } = await import("../services/jobExecutorRegistry");
      const registration = defaultJobExecutorRegistry.resolve(context.jobType, context.contractVersion);
      if (!registration || registration.executionClass !== context.executionClass) return res.status(503).json({ error: "CLOUDFLARE_JOB_EXECUTOR_UNAVAILABLE" });
      const result = await registration.executor({ context, lease: parsed.data.claim, reporter: createJobReporter(controlPlane), controlPlane });
      await controlPlane.assertActive(parsed.data.claim);
      return res.json({ result: cloudflareResultSchema.parse(result) });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/cloudflare-job-control/complete", async (req, res) => {
    if (!cloudflareControlPlaneAuth(req, res)) return;
    const parsed = cloudflareDeliverySchema.extend({ result: cloudflareResultSchema }).safeParse(req.body);
    if (!parsed.success || parsed.data.jobId !== parsed.data.envelope.job_id || parsed.data.claim.jobId !== parsed.data.jobId) return res.status(400).json({ error: "CLOUDFLARE_JOB_SETTLEMENT_INVALID" });
    try {
      const authorized = await getAuthorizedCloudflareJob(parsed.data.envelope);
      if (authorized.state !== "authorized" || authorized.row.attempt !== parsed.data.envelope.business_attempt) return res.status(409).json({ error: "CLOUDFLARE_DISPATCH_MISMATCH" });
      await createJobControlPlane().complete(parsed.data.claim, parsed.data.result);
      return res.json({ state: "completed" });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/cloudflare-job-control/fail", async (req, res) => {
    if (!cloudflareControlPlaneAuth(req, res)) return;
    const parsed = z.object({ jobId: z.string().trim().min(1).max(36), envelope: canonicalCloudflareEnvelopeSchema, claim: leaseSchema,
      reason: z.string().trim().min(1).max(500) }).strict().safeParse(req.body);
    if (!parsed.success || parsed.data.jobId !== parsed.data.envelope.job_id || parsed.data.claim.jobId !== parsed.data.jobId) return res.status(400).json({ error: "CLOUDFLARE_JOB_FAILURE_INVALID" });
    try {
      const authorized = await getAuthorizedCloudflareJob(parsed.data.envelope);
      if (authorized.state !== "authorized") return res.status(409).json({ error: "CLOUDFLARE_DISPATCH_MISMATCH" });
      const code = authorized.row.jobType === "emergency.report.intake" ? "transient" : "unavailable";
      await createJobControlPlane().fail(parsed.data.claim, { code, message: parsed.data.reason, class: "retryable" });
      const [settled] = await getDb().select({ status: workerJobs.status, operatorReviewRequired: workerJobs.operatorReviewRequired })
        .from(workerJobs).where(eq(workerJobs.id, parsed.data.jobId)).limit(1);
      if (!settled) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      if (settled.status === "retry_scheduled") return res.json({ state: "retry" });
      if (["failed", "cancelled", "canceled", "expired", "succeeded"].includes(settled.status) || settled.operatorReviewRequired) {
        return res.json({ state: "quarantine" });
      }
      return res.status(503).json({ error: "CLOUDFLARE_JOB_FAILURE_NOT_SETTLED" });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/ready", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      runtimeType: z.literal("python_job_worker"),
      limit: z.number().int().min(1).max(100).default(1),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid ready request" });
    try {
      getDb();
      const jobs = await db.select({
        jobId: workerJobs.id,
        attempt: workerJobs.attempt,
        attemptId: workerJobAttempts.id,
      })
        .from(workerJobs)
        // The first PostgreSQL-pull envelope intentionally has no attemptId;
        // claim() creates the attempt and lease atomically. Keep initial
        // queued jobs visible to the pull worker while still returning a
        // pinned attemptId for retries.
        .leftJoin(workerJobAttempts, and(
          eq(workerJobAttempts.workerJobId, workerJobs.id),
          eq(workerJobAttempts.attempt, workerJobs.attempt),
        ))
        .where(and(
          eq(workerJobs.runtimeType, parsed.data.runtimeType),
          eq(workerJobs.status, "queued"),
          eq(workerJobs.operatorReviewRequired, false),
          sql`exists (
            select 1
            from ${workerJobDispatches} dispatch
            where dispatch."workerJobId" = ${workerJobs.id}
              and dispatch."referenceNamespace" = 'postgres-pull'
              and dispatch."publicationStatus" = 'published'
              and dispatch."consumedAt" is null
              and dispatch."dedupeKey" like 'job:' || ${workerJobs.id} || ':attempt:' || ${workerJobs.attempt} || '%'
          )`,
        ))
        .orderBy(desc(workerJobs.priority), asc(workerJobs.createdAt), asc(workerJobs.id))
        .limit(parsed.data.limit);
      return res.json({ jobs });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/context", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      jobId: z.string().min(1),
      tenantId: z.string().trim().min(1).max(36).optional(),
      requestedByUserId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid context request" });
    try {
      const context = await createJobControlPlane().getContext(parsed.data.jobId, parsed.data.tenantId ? {
        tenantId: parsed.data.tenantId,
        requestedByUserId: parsed.data.requestedByUserId,
      } : undefined);
      if (!context) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      return res.json({ context });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/status", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      jobId: z.string().trim().min(1).max(36),
      includeDispatches: z.boolean().default(true),
      tenantId: z.string().trim().min(1).max(36).optional(),
      requestedByUserId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid status request" });
    try {
      getDb();
      const snapshot = await createJobControlPlane().getStatus(parsed.data.jobId, parsed.data.tenantId ? {
        tenantId: parsed.data.tenantId,
        requestedByUserId: parsed.data.requestedByUserId,
      } : undefined);
      if (!snapshot) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      const dispatches: DispatchObservation[] = parsed.data.includeDispatches
        ? await db.select({
          adapter: workerJobDispatches.adapter,
          referenceNamespace: workerJobDispatches.referenceNamespace,
          dedupeKey: workerJobDispatches.dedupeKey,
          publicationStatus: workerJobDispatches.publicationStatus,
          queueJobId: workerJobDispatches.queueJobId,
          celeryTaskId: workerJobDispatches.celeryTaskId,
          providerJobId: workerJobDispatches.providerJobId,
          workflowInstanceId: workerJobDispatches.workflowInstanceId,
          containerInstanceId: workerJobDispatches.containerInstanceId,
          createdAt: workerJobDispatches.createdAt,
          publishedAt: workerJobDispatches.publishedAt,
          consumedAt: workerJobDispatches.consumedAt,
        })
          .from(workerJobDispatches)
          .where(eq(workerJobDispatches.workerJobId, parsed.data.jobId))
          .orderBy(desc(workerJobDispatches.createdAt))
          .limit(20)
        : [];
      return res.json({
        status: snapshot,
        transportObservations: dispatches.map(dispatch => ({
          ...dispatch,
          createdAt: dispatch.createdAt.toISOString(),
          publishedAt: dispatch.publishedAt?.toISOString() ?? null,
          consumedAt: dispatch.consumedAt?.toISOString() ?? null,
        })),
      });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/latest", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      taskName: z.string().trim().min(1).max(200),
      tenantId: z.string().trim().min(1).max(36).optional(),
      requestedByUserId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid latest-job request" });
    if (true && !parsed.data.tenantId) {
      return res.status(400).json({ error: "JOB_TENANT_REQUIRED" });
    }
    try {
      getDb();
      const [job] = await db.select({ jobId: workerJobs.id })
        .from(workerJobs)
        .where(and(
          eq(workerJobs.jobType, "python.legacy_task"),
          sql`${workerJobs.inputJson}->>'taskName' = ${parsed.data.taskName}`,
          ...(parsed.data.tenantId ? [eq(workerJobs.tenantId, parsed.data.tenantId)] : []),
          ...(parsed.data.requestedByUserId ? [eq(workerJobs.requestedByUserId, parsed.data.requestedByUserId)] : []),
        ))
        .orderBy(desc(workerJobs.createdAt), desc(workerJobs.id))
        .limit(1);
      return res.json({ jobId: job?.jobId ?? null });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/legacy-status", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      taskName: z.string().trim().min(1).max(200).optional(),
      taskId: z.string().trim().min(1).max(255),
      tenantId: z.string().trim().min(1).max(36).optional(),
      requestedByUserId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid legacy status request" });
    try {
      getDb();
      const taskIdJson = JSON.stringify([parsed.data.taskId]);
      const conditions = [
        eq(workerJobs.jobType, "python.legacy_task"),
        sql`(
          ${workerJobs.id} = ${parsed.data.taskId}
          OR
          ${workerJobs.inputJson}->'kwargs'->>'task_id' = ${parsed.data.taskId}
          OR ${workerJobs.inputJson}->'kwargs'->>'taskId' = ${parsed.data.taskId}
          OR ${workerJobs.inputJson}->'args' @> ${taskIdJson}::jsonb
        )`,
      ];
      if (parsed.data.taskName) {
        conditions.push(sql`${workerJobs.inputJson}->>'taskName' = ${parsed.data.taskName}`);
      }
      if (parsed.data.tenantId) conditions.push(eq(workerJobs.tenantId, parsed.data.tenantId));
      if (parsed.data.requestedByUserId) conditions.push(eq(workerJobs.requestedByUserId, parsed.data.requestedByUserId));
      const [job] = await db.select({ jobId: workerJobs.id })
        .from(workerJobs)
        .where(and(...conditions))
        .orderBy(desc(workerJobs.createdAt), desc(workerJobs.id))
        .limit(1);
      if (!job) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      const snapshot = await createJobControlPlane().getStatus(job.jobId);
      if (!snapshot) return res.status(404).json({ error: "JOB_NOT_FOUND" });
      return res.json({ status: snapshot });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/cancel", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      jobId: z.string().trim().min(1).max(36),
      reason: z.string().trim().min(1).max(500).default("cancelled_by_request"),
      actionId: z.string().trim().min(1).max(128),
      actorId: z.number().int().positive().optional(),
      tenantId: z.string().trim().min(1).max(36).optional(),
      requestedByUserId: z.number().int().positive().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid cancel request" });
    try {
      await createJobControlPlane().cancel(
        parsed.data.jobId,
        parsed.data.reason,
        parsed.data.actionId,
        parsed.data.actorId,
        parsed.data.tenantId ? {
          tenantId: parsed.data.tenantId,
          requestedByUserId: parsed.data.requestedByUserId,
        } : undefined,
      );
      return res.json({ ok: true, jobId: parsed.data.jobId });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/claim", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({ jobId: z.string().min(1).max(36), runnerId: z.string().min(1).max(160), adapter: z.string().min(1).max(80), attemptId: z.string().min(1).max(80).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid claim request" });
    try {
      const lease = await createJobControlPlane().claim(parsed.data);
      return res.json({ lease });
    } catch (error) { return fail(res, error); }
  });

  const leaseAction = (path: string, action: (lease: z.infer<typeof leaseSchema>, body: Record<string, unknown>) => Promise<void>) => {
    app.post(`/api/internal/job-control-plane/${path}`, async (req, res) => {
      if (!internalAuth(req, res)) return;
      const parsed = leaseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid lease request" });
      try { await action(parsed.data, req.body as Record<string, unknown>); return res.json({ ok: true }); }
      catch (error) { return fail(res, error); }
    });
  };

  leaseAction("start", (lease) => createJobControlPlane().start(lease));
  leaseAction("assert-active", (lease) => createJobControlPlane().assertActive(lease));
  leaseAction("heartbeat", (lease) => createJobControlPlane().heartbeat(lease));
  leaseAction("wait-for-external", (lease, body) => createJobControlPlane().waitForExternal(lease, externalWaitSchema.parse(body.externalWait)));
  leaseAction("progress", (lease, body) => {
    const progress = progressSchema.parse(body.progress);
    return createJobControlPlane().progress(lease, progress);
  });
  leaseAction("legacy-progress", (lease, body) => {
    const legacyStatus = legacyStatusSchema.parse(body.legacyStatus);
    return createJobControlPlane().reportLegacyStatus(lease, legacyStatus);
  });
  leaseAction("complete", (lease, body) => createJobControlPlane().complete(lease, resultSchema.parse(body.result)));
  leaseAction("fail", (lease, body) => createJobControlPlane().fail(lease, errorSchema.parse(body.error)));

  app.post("/api/internal/job-control-plane/resume-external", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = z.object({
      jobId: z.string().min(1),
      runnerId: z.string().min(1).max(160),
      adapter: z.string().min(1).max(80),
      resumeKey: z.string().trim().min(1).max(255).optional(),
      inputJson: z.record(z.unknown()).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid external resume request" });
    try {
      const resumed = await createJobControlPlane().resumeExternal(
        parsed.data.jobId,
        parsed.data.runnerId,
        parsed.data.adapter,
        parsed.data.inputJson,
        parsed.data.resumeKey,
      );
      return res.json({ resumed });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/complete-external", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = externalSettlementSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.resultRef) return res.status(400).json({ error: "Invalid external completion request" });
    try {
      const completed = await createJobControlPlane().completeExternal(
        parsed.data.jobId,
        parsed.data.resultRef,
        parsed.data.operationKey,
        new Date(),
        parsed.data.pollerLeaseTokenHash,
      );
      return res.json({ completed });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/fail-external-wait", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = externalSettlementSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.reason) return res.status(400).json({ error: "Invalid external failure request" });
    try {
      const failed = await createJobControlPlane().failExternalWait(
        parsed.data.jobId,
        parsed.data.reason,
        parsed.data.operatorReviewRequired ?? false,
        new Date(),
        parsed.data.operationKey,
        parsed.data.pollerLeaseTokenHash,
      );
      return res.json({ failed });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/approval-decision", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = p213ApprovalDecisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid P213 approval decision request" });
    try {
      const result = await createJobControlPlane().resolveComputerUseApproval(parsed.data);
      return res.json({ result });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/register-external-provider", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = externalRegistrationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid external provider registration request" });
    try {
      const { registerPostgresProviderOperation } = await import("../services/postgresProviderSchedulerRepository");
      const registered = await registerPostgresProviderOperation({
        ...parsed.data,
        nextPollAt: new Date(parsed.data.nextPollAt),
        providerDeadlineAt: new Date(parsed.data.providerDeadlineAt),
      });
      return res.json({ registered });
    } catch (error) { return fail(res, error); }
  });

  app.post("/api/internal/job-control-plane/callback", async (req, res) => {
    if (!internalAuth(req, res)) return;
    const parsed = callbackSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid callback request" });
    try {
      const result = await recordAuthenticatedJobCallback({ ...parsed.data, signatureVerified: true });
      if (result.disposition === "accepted" && parsed.data.payload.kind === "approval_required") {
        const correlation = parseSpec224ExternalApprovalPayload(parsed.data.payload);
        if (!correlation || (parsed.data.jobId && parsed.data.jobId !== correlation.jobId)) {
          return res.status(400).json({ error: "Invalid Spec 224 approval correlation" });
        }
        try {
          const continuation = createSpec224ApprovalContinuation({
            authority: createSpec224ExternalApprovalAuthority(),
            controlPlane: createJobControlPlane(),
          });
          const approval = await continuation.request(correlation);
          return res.json({ ...result, spec224Approval: approval });
        } catch (error) {
          await createJobControlPlane().failExternalWait(
            correlation.jobId,
            error instanceof Error ? error.message : "SPEC224_APPROVAL_CONTINUATION_FAILED",
            true,
            new Date(),
            correlation.operationKey,
          );
          return res.status(409).json({ error: "Spec 224 approval continuation requires operator review" });
        }
      }
      return res.json(result);
    } catch (error) { return fail(res, error); }
  });
}
