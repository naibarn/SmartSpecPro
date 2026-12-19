import { PRODUCTION_INGRESS_CONTRACT } from "./cloudflareProductionIngressContract";
import { HTTP_CANDIDATE_JOB, HTTP_CANDIDATE_CONTRACT } from "./cloudflareHttpCandidateContract";
import { HTTP_RUNTIME_JOB, HTTP_RUNTIME_CONTRACT } from "./cloudflareHttpRuntimeContract";
import { createHttpRuntimeExecutor } from "./cloudflareHttpRuntimeExecutor";
import { createHttpCandidateExecutor } from "./cloudflareHttpCandidateExecutor";
import { createCloudflareProductionIngressExecutor } from "./cloudflareProductionIngressExecutor";
import { NATIVE_PROVISION_CONTRACT, NATIVE_PROVISION_JOB } from "./cloudflareNativeProvisionContract";
import { PRIVATE_DATABASE_CONTRACT, PRIVATE_DATABASE_JOB, PRIVATE_DATABASE_RENEWAL_CONTRACT, PRIVATE_DATABASE_RENEWAL_JOB } from "./cloudflarePrivateDatabaseContract";
import { createCloudflarePrivateDatabaseExecutor } from "./cloudflarePrivateDatabaseExecutor";
import { createCloudflarePrivateDatabaseRenewalExecutor } from "./cloudflarePrivateDatabaseRenewalExecutor";
import { createCloudflareNativeProvisionExecutor } from "./cloudflareNativeProvisionExecutor";
import { HTTP_IMAGE_PROVISION_CONTRACT, HTTP_IMAGE_PROVISION_JOB } from "./cloudflareHttpImageProvisionContract";
import { createCloudflareHttpImageProvisionExecutor } from "./cloudflareHttpImageProvisionExecutor";
import { ORIGIN_PROVISION_CONTRACT, ORIGIN_PROVISION_JOB } from "./cloudflareOriginProvisionContract";
import { createCloudflareOriginProvisionExecutor } from "./cloudflareOriginProvisionExecutor";
import { createHash } from "node:crypto";
import type { JobExecutor } from "./jobExecutor";
import type { ExecutionClass, LeaseContext } from "./jobControlPlaneTypes";
import type {
  GeoSourceRefreshJobEnvelope,
  GeoSourceRefreshPipelineDependencies,
  GeoSourceRefreshPipelineResult,
} from "./geoSources/refreshPipeline";
import type { ChatIngressEvent } from "@shared/channelTypes";
import { executeExternalAgentTask } from "./externalAgentTaskExecutor";
import { executeComputerUseBrowserJob } from "./computerUseRunnerJobExecutor";
import {
  CODEX_MEDIA_IMAGE_CONTRACT_VERSION,
  CODEX_MEDIA_IMAGE_JOB_TYPE,
  executeCodexMediaImageJob,
} from "./codexMediaImageJobExecutor";
import { createResearchNotesSummaryExecutor } from "./researchNotesSummaryExecutor";
import { isFeature186HardCutoverEnabled } from "./cloudflareRuntimeTarget";
import { omitUndefinedJobPayloadProperties } from "./feature186VerticalDramaJobAdapter";
import {
  executeInferenceSettlementRecoveryJob,
  executeInferenceSettlementSweepJob,
} from "./inference/settlementRecoveryJob";
import {
  executeSpec224FullVerification,
} from "./spec224VerificationExecutor";
import {
  SPEC224_FULL_VERIFICATION_CONTRACT,
  SPEC224_FULL_VERIFICATION_JOB_TYPE,
} from "./spec224VerificationJob";
import { DEVELOPER_FAST_LANE_CONTRACT, DEVELOPER_FAST_LANE_JOB } from "./spec224DeveloperFastLaneContract";
import { executeSpec224DeveloperFastLaneJob } from "./spec224DeveloperFastLaneExecutor";
import { CLOUDFLARE_STAGING_ORIGIN_CONTRACT } from "./cloudflareStagingOriginContract";
import { CLOUDFLARE_STAGING_DEPLOYMENT_CONTRACT, CLOUDFLARE_STAGING_DEPLOYMENT_JOB } from "./cloudflareStagingDeploymentContract";
import { createCloudflareStagingDeploymentExecutor } from "./cloudflareStagingDeploymentExecutor";
import { createCloudflareStagingDeploymentRuntime } from "./cloudflareStagingDeploymentRuntime";
import { CLOUDFLARE_PRODUCTION_DEPLOYMENT_CONTRACT } from "./cloudflareProductionDeploymentContract";
import { CLOUDFLARE_PRODUCTION_DEPLOYMENT_JOB, createCloudflareProductionDeploymentExecutor } from "./cloudflareProductionDeploymentExecutor";
import { createCloudflareProductionDeploymentRuntime } from "./cloudflareProductionDeploymentRuntime";
import { CLOUDFLARE_PRODUCTION_QUEUE_CONTRACT, CLOUDFLARE_PRODUCTION_QUEUE_JOB, createCloudflareProductionQueueExecutor } from "./cloudflareProductionQueueProvision";
import { CLOUDFLARE_PRODUCTION_DATABASE_CONTRACT, CLOUDFLARE_PRODUCTION_DATABASE_JOB, createCloudflareProductionDatabaseExecutor } from "./cloudflareProductionDatabaseExecutor";
import { M3_PARITY_CONTRACT, M3_PARITY_JOB } from "./cloudflareM3ParityJobContract";
import { createM3CreditBillingExecutor } from "./cloudflareM3ParityExecutor";
import { createM3QueueRecoveryExecutor } from "./cloudflareM3QueueRecoveryExecutor";
import { MINI_APP_FACTORY_RUN_ANCHOR_CONTRACT, MINI_APP_FACTORY_RUN_ANCHOR_JOB_TYPE, executeMiniAppFactoryRunAnchor } from "./miniAppFactoryRunAnchor";
import {
  executeMarketplaceAutoReviewWorkerJob,
  MARKETPLACE_AUTO_REVIEW_WORKER_CONTRACT_VERSION,
  MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE,
  marketplaceAutoReviewWorkerInputSchema,
} from "./marketplaceAutoReviewWorkerJob";
import {
  executeMarketplaceCaptureImageMirrorJob,
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_CONTRACT_VERSION,
  MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_TYPE,
  marketplaceCaptureImageMirrorInputSchema,
} from "./marketplaceCaptureImageMirrorJob";
import {
  executeMarketplaceProductCaptionVariants,
  MARKETPLACE_PRODUCT_CAPTION_CONTRACT_VERSION,
  MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE,
  marketplaceProductCaptionJobInputSchema,
} from "./marketplaceProductSocialCaptionJobs";
import {
  executeMarketplaceAutoReviewReelsComposition,
  executeMarketplaceAutoReviewReelsPublish,
  marketplaceAutoReviewReelsWorkerInputSchema,
} from "./marketplaceAutoReviewReelsService";
import { MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE } from "./marketplaceAutoReviewReelsJobContract";
import {
  MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT,
  MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE,
  marketplaceAutoReviewReelsCompositionInputSchema,
} from "./marketplaceAutoReviewReelsComposition";
import {
  executeMarketplaceAutoReviewPhotoPostPublish,
  MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE,
  marketplaceAutoReviewPhotoPostWorkerInputSchema,
} from "./marketplaceAutoReviewPhotoPostService";
import {
  executeMarketplaceAutoReviewAffiliateCommentCheck,
  MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT,
  MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_JOB_TYPE,
  marketplaceAutoReviewAffiliateCommentJobInputSchema,
} from "./marketplaceAutoReviewAffiliateCommentJob";
import { executeLegacyComplianceMediaScan } from "./legacyComplianceMediaScanService";

export type JobExecutorRegistration = {
  jobType: string;
  executionClass: ExecutionClass;
  contractVersions: ReadonlySet<string>;
  executor: JobExecutor;
};

const GEO_SOURCE_REFRESH_JOB_TYPE = "geo.source.refresh";
const GEO_SOURCE_REFRESH_CONTRACT_VERSION = "feature-186-v1";
const GEO_SOURCE_REFRESH_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const GEO_SOURCE_REFRESH_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const INTELLIGENCE_RESEARCH_JOB_TYPE = "intelligence.research.execute";
const INTELLIGENCE_RESEARCH_CONTRACT_VERSION = "spec266-research-v1";
const INTELLIGENCE_RESEARCH_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

export interface IntelligenceResearchJobEnvelope {
  readonly contractVersion: "spec266-research-v1";
  readonly researchRequestId: string;
}

export interface IntelligenceResearchExecutionReceipt {
  readonly researchRunId: string;
  readonly status: "completed" | "partial";
  readonly candidateCount: number;
}

export interface IntelligenceResearchExecutorRuntime {
  /** Loads the admitted request and all provider/policy bindings from server-owned storage. */
  readonly execute: (input: {
    readonly tenantId: string;
    readonly researchRequestId: string;
    readonly canonicalJobId: string;
    readonly lease: LeaseContext;
    readonly reporter: Parameters<JobExecutor>[0]["reporter"];
    /** Runtime must stop provider work and avoid new writes when this signal aborts. */
    readonly signal: AbortSignal;
  }) => Promise<IntelligenceResearchExecutionReceipt>;
}

class IntelligenceResearchExecutorError extends Error {
  readonly class: "retryable" | "permanent" | "unknown";
  readonly diagnosticCode: string;

  constructor(code: string, errorClass: "retryable" | "permanent" | "unknown" = "permanent") {
    super(code);
    this.name = "IntelligenceResearchExecutorError";
    this.diagnosticCode = code;
    this.class = errorClass;
  }
}

function isIntelligenceResearchJobEnvelope(value: unknown): value is IntelligenceResearchJobEnvelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  return Object.keys(input).length === 2 &&
    Object.keys(input).every(key => key === "contractVersion" || key === "researchRequestId") &&
    input.contractVersion === INTELLIGENCE_RESEARCH_CONTRACT_VERSION &&
    typeof input.researchRequestId === "string" && INTELLIGENCE_RESEARCH_ID.test(input.researchRequestId);
}

function isIntelligenceResearchReceipt(value: unknown): value is IntelligenceResearchExecutionReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = value as Record<string, unknown>;
  return Object.keys(receipt).length === 3 &&
    Object.keys(receipt).every(key => ["researchRunId", "status", "candidateCount"].includes(key)) &&
    typeof receipt.researchRunId === "string" && INTELLIGENCE_RESEARCH_ID.test(receipt.researchRunId) &&
    (receipt.status === "completed" || receipt.status === "partial") &&
    Number.isSafeInteger(receipt.candidateCount) && Number(receipt.candidateCount) >= 0;
}

async function executeResearchWithLeaseHeartbeat(
  input: Parameters<IntelligenceResearchExecutorRuntime["execute"]>[0],
  execute: IntelligenceResearchExecutorRuntime["execute"],
): Promise<IntelligenceResearchExecutionReceipt> {
  const controller = new AbortController();
  let heartbeatError: unknown;
  let heartbeatInFlight: Promise<void> | undefined;
  let rejectOnAbort: (() => void) | undefined;
  let active = true;
  const timer = setInterval(() => {
    if (!active || heartbeatInFlight) return;
    heartbeatInFlight = input.reporter.heartbeat(input.lease).catch(error => {
      heartbeatError = error;
      active = false;
      controller.abort(error);
    }).finally(() => {
      heartbeatInFlight = undefined;
    });
  }, 15_000);
  timer.unref?.();

  try {
    const work = execute({ ...input, signal: controller.signal });
    const aborted = new Promise<never>((_resolve, reject) => {
      const rejectOnAbortWork = () => reject(new Error("INTELLIGENCE_RESEARCH_LEASE_ABORTED"));
      rejectOnAbort = rejectOnAbortWork;
      if (controller.signal.aborted) rejectOnAbortWork();
      else controller.signal.addEventListener("abort", rejectOnAbortWork, { once: true });
    });
    const receipt = await Promise.race([work, aborted]);
    if (heartbeatInFlight) await heartbeatInFlight;
    if (heartbeatError !== undefined) {
      throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_LEASE_HEARTBEAT_FAILED", "unknown");
    }
    return receipt;
  } catch (error) {
    if (heartbeatError !== undefined) {
      throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_LEASE_HEARTBEAT_FAILED", "unknown");
    }
    throw error;
  } finally {
    active = false;
    clearInterval(timer);
    if (rejectOnAbort) controller.signal.removeEventListener("abort", rejectOnAbort);
  }
}

/**
 * Canonical long-running research seam. The job carries only an admitted
 * request reference; policy, provider selection, credentials, storage, and
 * artifact admission are resolved by the server runtime.
 */
export function createIntelligenceResearchJobExecutor(
  runtime?: IntelligenceResearchExecutorRuntime,
): JobExecutor {
  return async ({ context, lease, reporter }) => {
    if (!runtime) throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_RUNTIME_NOT_CONFIGURED", "retryable");
    if (!runtime || typeof runtime.execute !== "function") {
      throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_RUNTIME_INVALID");
    }
    if (!INTELLIGENCE_RESEARCH_ID.test(context.tenantId) || !isIntelligenceResearchJobEnvelope(context.input)) {
      throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_JOB_INVALID");
    }

    await reporter.assertActive(lease);
    const receipt = await executeResearchWithLeaseHeartbeat({
      tenantId: context.tenantId,
      researchRequestId: context.input.researchRequestId,
      canonicalJobId: lease.jobId,
      lease,
      reporter,
    }, runtime.execute);
    if (!isIntelligenceResearchReceipt(receipt)) {
      throw new IntelligenceResearchExecutorError("INTELLIGENCE_RESEARCH_RUNTIME_RESULT_INVALID");
    }
    await reporter.assertActive(lease);
    return { output: { ...receipt } };
  };
}

export type GeoSourceRefreshPipelineRunner = (
  input: Parameters<typeof import("./geoSources/refreshPipeline")["runGeoSourceRefreshPipeline"]>[0],
  dependencies: GeoSourceRefreshPipelineDependencies,
) => Promise<GeoSourceRefreshPipelineResult>;

/**
 * The source policy, adapter registry, transport and record bindings are
 * server-owned runtime configuration. They cannot come from worker input.
 */
export interface GeoSourceRefreshExecutorRuntime {
  readonly purpose: string;
  readonly geography: string;
  readonly dependencies: Omit<GeoSourceRefreshPipelineDependencies, "reporter">;
  /** Injectable only for the canonical runtime composition and focused tests. */
  readonly runPipeline?: GeoSourceRefreshPipelineRunner;
}

class GeoSourceRefreshExecutorError extends Error {
  readonly class = "permanent" as const;
  readonly diagnosticCode: string;

  constructor(code: string) {
    super(code);
    this.name = "GeoSourceRefreshExecutorError";
    this.diagnosticCode = code;
  }
}

function isGeoSourceRefreshJobEnvelope(value: unknown): value is GeoSourceRefreshJobEnvelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const hasId = (field: string) => typeof input[field] === "string" && GEO_SOURCE_REFRESH_ID.test(input[field]);
  const windowStart = input.windowStart;
  return hasId("sourceId") && hasId("sourceRef") && hasId("adapterId") && hasId("adapterVersion") &&
    Number.isSafeInteger(input.configurationRevision) && Number(input.configurationRevision) >= 1 &&
    typeof windowStart === "string" && GEO_SOURCE_REFRESH_INSTANT.test(windowStart) &&
    !Number.isNaN(Date.parse(windowStart)) && new Date(windowStart).toISOString() === windowStart;
}

function isGeoSourceRefreshRuntime(value: GeoSourceRefreshExecutorRuntime): boolean {
  return GEO_SOURCE_REFRESH_ID.test(value.purpose) && GEO_SOURCE_REFRESH_ID.test(value.geography) &&
    Boolean(value.dependencies) && typeof value.dependencies === "object";
}

/**
 * Creates the canonical executor for one explicitly approved server runtime.
 * This is deliberately dependency-injected: queued input never selects a
 * provider URL, adapter, source policy, or persistence implementation.
 */
export function createGeoSourceRefreshJobExecutor(
  runtime?: GeoSourceRefreshExecutorRuntime,
): JobExecutor {
  return async ({ context, lease, reporter }) => {
    if (!runtime) throw new GeoSourceRefreshExecutorError("GEO_SOURCE_REFRESH_RUNTIME_NOT_CONFIGURED");
    if (!isGeoSourceRefreshRuntime(runtime)) {
      throw new GeoSourceRefreshExecutorError("GEO_SOURCE_REFRESH_RUNTIME_INVALID");
    }
    if (!GEO_SOURCE_REFRESH_ID.test(context.tenantId) || !isGeoSourceRefreshJobEnvelope(context.input)) {
      throw new GeoSourceRefreshExecutorError("GEO_SOURCE_REFRESH_JOB_INVALID");
    }

    const runPipeline = runtime.runPipeline ?? (await import("./geoSources/refreshPipeline")).runGeoSourceRefreshPipeline;
    const result = await runPipeline({
      tenantId: context.tenantId,
      purpose: runtime.purpose,
      geography: runtime.geography,
      lease,
      job: context.input,
    }, {
      ...runtime.dependencies,
      reporter,
    });
    if (!result.ok) throw new GeoSourceRefreshExecutorError(result.code);
    return {
      output: {
        captureId: result.captureId,
        captureCreated: result.captureCreated,
        observationsInserted: result.observationsInserted,
        observationsReplayed: result.observationsReplayed,
      },
    };
  };
}

class Feature186DomainExecutionError extends Error {
  readonly code = "DOMAIN_EXECUTION_FAILED";
  readonly class = "unknown" as const;

  constructor(jobType: string, status: string, detail?: string) {
    super(
      `${jobType} domain projection did not complete (status=${status}${detail ? `, detail=${detail}` : ""})`
    );
    this.name = "Feature186DomainExecutionError";
  }
}

function assertDomainExecutionSucceeded<T extends { status?: unknown; error?: unknown }>(
  jobType: string,
  record: T | null,
  acceptedStatuses: readonly string[] = ["succeeded"]
): asserts record is T {
  const status = typeof record?.status === "string" ? record.status : "missing";
  if (record && acceptedStatuses.includes(status)) return;
  const detail =
    typeof record?.error === "string" ? record.error.slice(0, 500) : undefined;
  throw new Feature186DomainExecutionError(jobType, status, detail);
}

async function withLeaseHeartbeat<T>(
  lease: LeaseContext,
  reporter: { heartbeat(lease: LeaseContext): Promise<void> },
  work: () => Promise<T>,
): Promise<T> {
  let active = true;
  const timer = setInterval(() => {
    if (!active) return;
    void reporter.heartbeat(lease).catch(error => {
      console.warn("[Feature186] long-running executor heartbeat failed", {
        jobId: lease.jobId,
        error: error instanceof Error ? error.message.slice(0, 300) : "unknown_error",
      });
    });
  }, 15_000);
  timer.unref?.();
  try {
    return await work();
  } finally {
    active = false;
    clearInterval(timer);
  }
}

/**
 * Server-owned mapping from canonical job types to business handlers.
 * Transport code may resolve this registry, but domain producers never do.
 */
export class JobExecutorRegistry {
  private readonly registrations = new Map<string, JobExecutorRegistration>();

  register(registration: JobExecutorRegistration): void {
    if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(registration.jobType)) {
      throw new Error("JOB_EXECUTOR_INVALID_TYPE");
    }
    if (this.registrations.has(registration.jobType)) {
      throw new Error(`JOB_EXECUTOR_DUPLICATE:${registration.jobType}`);
    }
    if (registration.contractVersions.size === 0) {
      throw new Error(`JOB_EXECUTOR_NO_CONTRACT:${registration.jobType}`);
    }
    this.registrations.set(registration.jobType, registration);
  }

  resolve(
    jobType: string,
    contractVersion: string
  ): JobExecutorRegistration | undefined {
    const registration = this.registrations.get(jobType);
    if (!registration || !registration.contractVersions.has(contractVersion))
      return undefined;
    return registration;
  }

  has(jobType: string, contractVersion: string): boolean {
    return Boolean(this.resolve(jobType, contractVersion));
  }

  entries(): JobExecutorRegistration[] {
    return [...this.registrations.values()];
  }
}

export function createJobExecutorRegistry(
  registrations: readonly JobExecutorRegistration[] = []
): JobExecutorRegistry {
  const registry = new JobExecutorRegistry();
  for (const registration of registrations) registry.register(registration);
  return registry;
}

export const defaultJobExecutorRegistry = createJobExecutorRegistry();

// Runtime authority is composed lazily when a canonical staging job executes.
// Missing target, grant, artifact, identity, or credentials still fail closed.
defaultJobExecutorRegistry.register({
  jobType: CLOUDFLARE_STAGING_DEPLOYMENT_JOB,
  executionClass: "long",
  contractVersions: new Set([CLOUDFLARE_STAGING_DEPLOYMENT_CONTRACT, CLOUDFLARE_STAGING_ORIGIN_CONTRACT]),
  executor: createCloudflareStagingDeploymentExecutor(
    createCloudflareStagingDeploymentRuntime
  ),
});

// Production uses a separate target, exact route snapshot, and independently
// approved canary/promotion/rollback grant. Missing config remains fail-closed.
defaultJobExecutorRegistry.register({
  jobType: CLOUDFLARE_PRODUCTION_DEPLOYMENT_JOB,
  executionClass: "long",
  contractVersions: new Set([CLOUDFLARE_PRODUCTION_DEPLOYMENT_CONTRACT, PRODUCTION_INGRESS_CONTRACT]),
  executor: input => input.context.contractVersion === PRODUCTION_INGRESS_CONTRACT
    ? createCloudflareProductionIngressExecutor(createCloudflareProductionDeploymentRuntime)(input)
    : createCloudflareProductionDeploymentExecutor(createCloudflareProductionDeploymentRuntime)(input),
});

defaultJobExecutorRegistry.register({
  jobType: HTTP_CANDIDATE_JOB,
  executionClass: "long",
  contractVersions: new Set([HTTP_CANDIDATE_CONTRACT]),
  executor: createHttpCandidateExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: HTTP_RUNTIME_JOB,
  executionClass: "long",
  contractVersions: new Set([HTTP_RUNTIME_CONTRACT]),
  executor: createHttpRuntimeExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: CLOUDFLARE_PRODUCTION_QUEUE_JOB,
  executionClass: "long",
  contractVersions: new Set([CLOUDFLARE_PRODUCTION_QUEUE_CONTRACT]),
  executor: createCloudflareProductionQueueExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: CLOUDFLARE_PRODUCTION_DATABASE_JOB,
  executionClass: "long",
  contractVersions: new Set([CLOUDFLARE_PRODUCTION_DATABASE_CONTRACT]),
  executor: createCloudflareProductionDatabaseExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: `${M3_PARITY_JOB}.credit_billing_acceptance`,
  executionClass: "short",
  contractVersions: new Set([M3_PARITY_CONTRACT]),
  executor: createM3CreditBillingExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: `${M3_PARITY_JOB}.queue_recovery_acceptance`,
  executionClass: "short",
  contractVersions: new Set([M3_PARITY_CONTRACT]),
  executor: createM3QueueRecoveryExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: ORIGIN_PROVISION_JOB, executionClass: "long",
  contractVersions: new Set([ORIGIN_PROVISION_CONTRACT]),
  executor: createCloudflareOriginProvisionExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: NATIVE_PROVISION_JOB, executionClass: "long",
  contractVersions: new Set([NATIVE_PROVISION_CONTRACT]),
  executor: createCloudflareNativeProvisionExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: PRIVATE_DATABASE_JOB, executionClass: "long",
  contractVersions: new Set([PRIVATE_DATABASE_CONTRACT]),
  executor: createCloudflarePrivateDatabaseExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: PRIVATE_DATABASE_RENEWAL_JOB, executionClass: "long",
  contractVersions: new Set([PRIVATE_DATABASE_RENEWAL_CONTRACT]),
  executor: createCloudflarePrivateDatabaseRenewalExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: HTTP_IMAGE_PROVISION_JOB, executionClass: "long",
  contractVersions: new Set([HTTP_IMAGE_PROVISION_CONTRACT]),
  executor: createCloudflareHttpImageProvisionExecutor(),
});

// Development-only local Node executor. It uses a server-owned private pipe
// for model admission and never binds this work to a Protected Runner grant.
defaultJobExecutorRegistry.register({
  jobType: DEVELOPER_FAST_LANE_JOB,
  executionClass: "long",
  contractVersions: new Set([DEVELOPER_FAST_LANE_CONTRACT]),
  executor: executeSpec224DeveloperFastLaneJob,
});

defaultJobExecutorRegistry.register({
  jobType: "external_agent_task",
  executionClass: "external",
  contractVersions: new Set(["feature-186-v1"]),
  executor: executeExternalAgentTask,
});

defaultJobExecutorRegistry.register({
  jobType: "mini_app_factory.stage",
  executionClass: "long",
  contractVersions: new Set(["mini-app-factory-stage-v1"]),
  executor: async input => {
    const factory = await import("./miniAppFactoryStageWorker");
    return factory.createMiniAppFactoryStageJobExecutor(
      factory.getConfiguredMiniAppFactoryStageWorkerRuntime,
    )(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: MINI_APP_FACTORY_RUN_ANCHOR_JOB_TYPE,
  executionClass: "short",
  contractVersions: new Set([MINI_APP_FACTORY_RUN_ANCHOR_CONTRACT]),
  executor: executeMiniAppFactoryRunAnchor,
});

defaultJobExecutorRegistry.register({
  jobType: "mini_app_factory.recovery_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async input => {
    const recovery = await import("../jobs/miniAppFactoryRecoveryJob");
    return recovery.executeMiniAppFactoryRecoverySweep(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: "computer_use.browser",
  executionClass: "external",
  contractVersions: new Set(["feature-186-v1"]),
  executor: executeComputerUseBrowserJob,
});

// Source adapters are not inferred from a payload. Until a deployment binds an
// approved source policy/registry/transport to this executor, it fails closed.
defaultJobExecutorRegistry.register({
  jobType: GEO_SOURCE_REFRESH_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([GEO_SOURCE_REFRESH_CONTRACT_VERSION]),
  executor: createGeoSourceRefreshJobExecutor(),
});

// Research execution uses the admitted request identity persisted by the
// canonical admission transaction. No provider/runtime binding is available
// until the owning composition supplies one, so the default remains closed.
defaultJobExecutorRegistry.register({
  jobType: INTELLIGENCE_RESEARCH_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([INTELLIGENCE_RESEARCH_CONTRACT_VERSION]),
  executor: createIntelligenceResearchJobExecutor(),
});

defaultJobExecutorRegistry.register({
  jobType: "research_notes.summarize",
  executionClass: "long",
  contractVersions: new Set(["mini-app-research-v1"]),
  executor: createResearchNotesSummaryExecutor(),
});

// Full verification is durably routable through the canonical worker only.
// The default executor records NOT_CONFIGURED until a workspace runtime is bound.
defaultJobExecutorRegistry.register({
  jobType: SPEC224_FULL_VERIFICATION_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([SPEC224_FULL_VERIFICATION_CONTRACT]),
  executor: executeSpec224FullVerification,
});

// Python compatibility jobs are executed by the Python runtime. Registration
// is still required so the canonical create gateway rejects unknown job types
// before writing an outbox row. If routing is misconfigured, fail closed in
// Node rather than executing a Python payload locally.
defaultJobExecutorRegistry.register({
  jobType: "python.legacy_task",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async () => {
    throw new Error("PYTHON_RUNTIME_REQUIRED");
  },
});

defaultJobExecutorRegistry.register({
  jobType: "channel.delivery",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { _processDeliveryJob } = await import("./deliveryQueue");
    const input = context.input as Record<string, unknown>;
    await _processDeliveryJob({
      data: input,
      attemptsMade: Math.max(0, context.attempt - 1),
    } as any);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "channel.webhook_ingest",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    const event = (context.input as { event?: ChatIngressEvent }).event;
    if (!event || typeof event !== "object" || event.tenantId !== context.tenantId) {
      throw Object.assign(new Error("CHANNEL_WEBHOOK_EVENT_INVALID"), { class: "permanent" });
    }
    await reporter.assertActive(lease);
    let active = true;
    const heartbeat = setInterval(() => {
      if (!active) return;
      void reporter.heartbeat(lease).catch(error => {
        console.warn("[Feature186] channel webhook heartbeat failed", {
          jobId: lease.jobId,
          error: error instanceof Error ? error.message.slice(0, 200) : "unknown_error",
        });
      });
    }, 15_000);
    heartbeat.unref?.();
    try {
      const { channelGateway } = await import("./channelGateway");
      const result = await channelGateway.ingest(event);
      if (!result.ok) {
        const permanent = ["no_connection", "revoked", "no_channel"].includes(String(result.errorCode));
        throw Object.assign(new Error(result.error || "CHANNEL_WEBHOOK_INGEST_FAILED"), {
          class: permanent ? "permanent" : "retryable",
        });
      }
      await reporter.assertActive(lease);
      return { responseMessageId: result.responseMessageId ?? null };
    } finally {
      active = false;
      clearInterval(heartbeat);
    }
  },
});

defaultJobExecutorRegistry.register({
  jobType: "llm.inference_settlement_reconcile",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: executeInferenceSettlementRecoveryJob,
});

defaultJobExecutorRegistry.register({
  jobType: "llm.inference_settlement_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: executeInferenceSettlementSweepJob,
});

defaultJobExecutorRegistry.register({
  jobType: "automation.execute",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { executeJob } = await import("./jobAutomationService");
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("AUTOMATION_JOB_ID_MISSING");
    await executeJob(input.jobId);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "database.backup",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { runDatabaseBackupJob } = await import("../jobs/databaseBackupJob");
    const input = context.input as { backupJobId?: unknown; mode?: unknown };
    if (
      typeof input.backupJobId !== "string" ||
      (input.mode !== "safe" && input.mode !== "full")
    ) {
      throw new Error("DATABASE_BACKUP_INPUT_INVALID");
    }
    await runDatabaseBackupJob({
      backupJobId: input.backupJobId,
      mode: input.mode,
    });
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "database.backup.maintenance",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { cleanupExpiredDatabaseBackups, reconcileStaleDatabaseBackupJobs } =
      await import("../services/databaseBackupService");
    await reconcileStaleDatabaseBackupJobs();
    await cleanupExpiredDatabaseBackups();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "worker.heartbeat_retention",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeWorkerHeartbeatRetention } =
      await import("../jobs/workerHeartbeatRetentionJob");
    const result = await executeWorkerHeartbeatRetention();
    await reporter.assertActive(lease);
    return result;
  },
});

defaultJobExecutorRegistry.register({
  jobType: "spec224.runner_input_retention",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeSpec224RunnerInputRetentionJob } =
      await import("../jobs/spec224RunnerInputRetentionJob");
    const result = await executeSpec224RunnerInputRetentionJob();
    await reporter.assertActive(lease);
    return { output: result };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "gdrive.edit_session_cleanup",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { runGDriveSessionCleanup } =
      await import("../jobs/gdriveSessionCleanup");
    await runGDriveSessionCleanup();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "library.trash_purge",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeTrashPurge } = await import("../jobs/purgeOldTrashItems");
    await executeTrashPurge();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "library.rag_projection_sync",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    await reporter.assertActive(lease);
    const input = context.input as { libraryItemId?: unknown };
    if (!Number.isSafeInteger(input.libraryItemId) || Number(input.libraryItemId) <= 0) {
      throw Object.assign(new Error("LIBRARY_RAG_PROJECTION_INPUT_INVALID"), {
        class: "permanent" as const,
      });
    }
    const { syncLibraryDocumentRagProjection } =
      await import("./libraryRagProjectionSync");
    let result: {
      status: "disabled" | "route_missing" | "synced";
      indexed: number;
      deleted: number;
    };
    try {
      result = await syncLibraryDocumentRagProjection(
        context.tenantId,
        Number(input.libraryItemId),
        undefined,
        undefined,
        async progress => {
          await reporter.heartbeat(lease);
          await reporter.progress(lease, {
            progress: Math.min(99, Math.floor((progress.completed / Math.max(progress.total, 1)) * 100)),
            stage: `rag_projection_${progress.stage}`,
            measured: {
              completedOperations: progress.completed,
              totalOperations: progress.total,
            },
          });
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const status = Number(message.split(":").at(-1));
      const candidate = error as {
        name?: unknown;
        code?: unknown;
        cause?: { code?: unknown };
      } | null;
      const code = String(candidate?.cause?.code ?? candidate?.code ?? candidate?.name ?? "").toUpperCase();
      if (
        message === "RETRIEVAL_ROUTE_CAPACITY_BLOCKED" ||
        (message.startsWith("AI_SEARCH_PROVIDER_REQUEST_FAILED:") &&
          (status === 408 || status === 429 || status >= 500)) ||
        /timeout|temporarily unavailable|connection reset/i.test(message) ||
        ["ABORTERROR", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"].includes(code)
      ) {
        throw Object.assign(error instanceof Error ? error : new Error("RAG_PROVIDER_UNAVAILABLE"), {
          class: "retryable" as const,
        });
      }
      if (/^RAG_PROJECTION_(SPLIT_REQUIRED|SIZE_HARD_LIMIT|.*_INVALID|.*_REQUIRED)$/.test(message)) {
        throw Object.assign(error instanceof Error ? error : new Error("RAG_PROJECTION_INPUT_INVALID"), {
          class: "permanent" as const,
        });
      }
      throw error;
    }
    if (result.status !== "synced") {
      throw Object.assign(new Error(`LIBRARY_RAG_PROJECTION_${result.status.toUpperCase()}`), {
        class: "retryable" as const,
      });
    }
    await reporter.assertActive(lease);
    return { output: { indexed: result.indexed, deleted: result.deleted } };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "capacity.assessment",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { runCapacityAssessment } =
      await import("../services/capacityAssessmentService");
    await runCapacityAssessment(
      context.input as {
      assessmentId: number;
      requestedByUserId: number | null;
      tenantId: string;
      trigger: "manual" | "scheduled";
      }
    );
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "skill.execute",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async input => {
    const { executeSkillJob } = await import("./skillJobExecutor");
    return executeSkillJob(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: "scheduled.skill.execute",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const input = context.input as { scheduleId?: unknown };
    const scheduleId = Number(input.scheduleId);
    if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) {
      throw new Error("SCHEDULED_SKILL_ID_INVALID");
    }
    const { deliverScheduledMessage } = await import("./scheduler");
    await deliverScheduledMessage(scheduleId, { executeSkillInWorker: true });
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "storyboard.skill.run",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter, controlPlane }) => {
    const { runStoryboardSkillBackground } =
      await import("./storyboardSkillFrameworkWorker");
    const input = context.input as { runId?: unknown };
    if (typeof input.runId !== "string" || !input.runId) {
      throw new Error("STORYBOARD_RUN_ID_MISSING");
    }
    return runStoryboardSkillBackground({
      runId: input.runId,
      context,
      lease,
      reporter,
      controlPlane,
    });
  },
});

defaultJobExecutorRegistry.register({
  jobType: "notification.escalation",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeEscalationCheck } = await import("../jobs/escalationJob");
    await executeEscalationCheck();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "notification.digest",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeDigestRun } = await import("../jobs/notificationDigestJob");
    await executeDigestRun();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "notification.retention",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { executeRetentionCleanup } =
      await import("../jobs/notificationRetentionJob");
    await executeRetentionCleanup();
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "notification.webhook_delivery",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    await reporter.assertActive(lease);
    const { deliverWebhook } = await import("./notificationWebhookService");
    const input = context.input as { webhookId?: unknown; payload?: unknown };
    if (
      typeof input.webhookId !== "number" ||
      !input.payload ||
      typeof input.payload !== "object"
    ) {
      throw new Error("NOTIFICATION_WEBHOOK_INPUT_INVALID");
    }
    await deliverWebhook(input.webhookId, input.payload as any);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.character_prompt",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_CHARACTER_PROMPT_JOB_ID_MISSING");
    const { runVerticalDramaCharacterPromptJob } =
      await import("./verticalDramaCharacterPromptJobs");
    const { runVerticalDramaCharacterPromptJobExecutor } =
      await import("../routers/verticalDramaCharacters");
    await reporter.assertActive(lease);
    const result = await runVerticalDramaCharacterPromptJob(
      input.jobId,
      runVerticalDramaCharacterPromptJobExecutor
    );
    await reporter.assertActive(lease);
    return result && typeof result === "object" && !Array.isArray(result)
      ? { output: result as Record<string, unknown> }
      : { output: { result } };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.book.compose",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const tenantId = String(input.tenantId ?? "");
    const userId = Number(input.userId);
    const bookId = Number(input.bookId);
    const revisionId = Number(input.revisionId);
    const imageDensity = input.imageDensity;
    const modelId = typeof input.modelId === "string" ? input.modelId : undefined;
    const targetChapterId = typeof input.targetChapterId === "string" ? input.targetChapterId : undefined;
    const preferredProviderId = Number.isSafeInteger(input.preferredProviderId) ? Number(input.preferredProviderId) : undefined;
    if (!tenantId || !Number.isSafeInteger(userId) || !Number.isSafeInteger(bookId) || !Number.isSafeInteger(revisionId) ||
        !["none", "chapter_openers", "occasional", "all_shots"].includes(String(imageDensity))) {
      throw new Error("BOOK_COMPOSITION_JOB_INPUT_INVALID");
    }
    const { composeVerticalDramaBookRevision } = await import("./verticalDramaBookComposition");
    await reporter.assertActive(lease);
    const output = await withLeaseHeartbeat(lease, reporter, () => composeVerticalDramaBookRevision({
      tenantId, userId, bookId, revisionId,
      imageDensity: imageDensity as "none" | "chapter_openers" | "occasional" | "all_shots",
      modelId,
      preferredProviderId,
      targetChapterId,
      onProgress: progress => reporter.progress(lease, {
        progress: Math.round(progress.completedChapters / Math.max(1, progress.totalChapters) * 100),
        stage: "composing_chapters",
        message: `Composed ${progress.completedChapters} of ${progress.totalChapters} chapters`,
      }),
    }));
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.book.cover",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const tenantId = String(input.tenantId ?? "");
    const userId = Number(input.userId);
    const bookId = Number(input.bookId);
    const revisionId = Number(input.revisionId);
    const roundId = String(input.roundId ?? "");
    const jobId = String(input.jobId ?? "");
    const modelId = String(input.modelId ?? "");
    if (!tenantId || !Number.isSafeInteger(userId) || !Number.isSafeInteger(bookId) || !Number.isSafeInteger(revisionId) || !roundId || !jobId || !modelId) {
      throw new Error("BOOK_COVER_JOB_INPUT_INVALID");
    }
    const { clearVerticalDramaBookCoverJob, generateVerticalDramaBookCoverCandidates } = await import("./verticalDramaBookCoverService");
    await reporter.assertActive(lease);
    let output: { roundId: string; candidates: unknown[] };
    try {
      output = await withLeaseHeartbeat(lease, reporter, () => generateVerticalDramaBookCoverCandidates({
        tenantId, userId, bookId, revisionId, roundId, jobId, modelId,
        onProgress: async (completed, total) => reporter.progress(lease, { progress: Math.round(completed / total * 100), stage: "generating_cover_candidates", message: `Generated ${completed} of ${total} cover candidates` }),
      }));
    } catch (error) {
      await clearVerticalDramaBookCoverJob({ tenantId, userId, bookId, jobId }).catch(() => undefined);
      throw error;
    }
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.book.export",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const tenantId = String(input.tenantId ?? "");
    const userId = Number(input.userId);
    const artifactId = Number(input.artifactId);
    if (!tenantId || !Number.isSafeInteger(userId) || !Number.isSafeInteger(artifactId)) {
      throw new Error("BOOK_EXPORT_JOB_INPUT_INVALID");
    }
    const { exportApprovedVerticalDramaBook } = await import("./verticalDramaBookExportService");
    await reporter.assertActive(lease);
    const output = await withLeaseHeartbeat(lease, reporter, () => exportApprovedVerticalDramaBook({
      tenantId, userId, artifactId,
      onProgress: (stage, progress) => reporter.progress(lease, { progress, stage, message: `Book export ${stage}` }),
      assertActive: () => reporter.assertActive(lease),
    }));
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.draft_composition",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_DRAFT_COMPOSITION_JOB_ID_MISSING");
    const { runVerticalDramaDraftCompositionJob } =
      await import("./verticalDramaDraftCompositionJobs");
    const { getVerticalDramaDraftCompositionStatus } =
      await import("./verticalDramaDraftCompositionJobs");
    await reporter.assertActive(lease);
    await runVerticalDramaDraftCompositionJob(input.jobId);
    const domainInput = context.input as any;
    const record = await getVerticalDramaDraftCompositionStatus(
      input.jobId,
      {
      tenantId: String(domainInput.tenantId ?? ""),
      userId: Number(domainInput.userId),
      },
      Number(domainInput.seriesId)
    );
    assertDomainExecutionSucceeded("vertical_drama.draft_composition", record, [
      "ready_for_qc",
    ]);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.draft_quality_qc",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { runId?: unknown; seriesId?: unknown };
    if (
      typeof input.runId !== "string" ||
      !input.runId ||
      !Number.isSafeInteger(input.seriesId) ||
      Number(input.seriesId) <= 0 ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0
    )
      throw new Error("VD_DRAFT_QC_JOB_INPUT_INVALID");
    const { runVerticalDramaDraftQualityQcJob } =
      await import("./verticalDramaDraftQualityQcJobs");
    const { getVerticalDramaDraftQualityQcStatus } =
      await import("./verticalDramaDraftQualityQcJobs");
    await reporter.assertActive(lease);
    await withLeaseHeartbeat(lease, reporter, () =>
      runVerticalDramaDraftQualityQcJob(input.runId as string),
    );
    const record = await getVerticalDramaDraftQualityQcStatus(
      input.runId,
      {
        tenantId: context.tenantId,
        userId: Number(context.requestedByUserId),
      },
      Number(input.seriesId)
    );
    assertDomainExecutionSucceeded("vertical_drama.draft_quality_qc", record);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_AUTO_REVIEW_WORKER_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([
    MARKETPLACE_AUTO_REVIEW_WORKER_CONTRACT_VERSION,
  ]),
  executor: async ({ context, reporter, lease }) => {
    const input = marketplaceAutoReviewWorkerInputSchema.safeParse(
      context.input
    );
    if (
      !input.success ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0 ||
      !context.tenantId
    ) {
      throw new Error("MARKETPLACE_AUTO_REVIEW_JOB_INPUT_INVALID");
    }
    await reporter.progress(lease, {
      progress: 1,
      stage: "marketplace_auto_review",
    });
    await withLeaseHeartbeat(lease, reporter, () =>
      executeMarketplaceAutoReviewWorkerJob({
        job: input.data,
        tenantId: context.tenantId,
        userId: Number(context.requestedByUserId),
        jobId: context.jobId,
        reportProgress: progress => reporter.progress(lease, progress),
      })
    );
    await reporter.assertActive(lease);
    return {
      output: {
        runId: input.data.runId,
        operation: input.data.operation,
        completed: true,
      },
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_AUTO_REVIEW_REELS_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = marketplaceAutoReviewReelsWorkerInputSchema.safeParse(context.input);
    if (
      !input.success ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0 ||
      !context.tenantId
    ) throw new Error("MARKETPLACE_AUTO_REVIEW_REELS_JOB_INPUT_INVALID");
    await reporter.progress(lease, { progress: 1, stage: "preflight" });
    const result = await withLeaseHeartbeat(lease, reporter, () =>
      executeMarketplaceAutoReviewReelsPublish({
        tenantId: context.tenantId,
        userId: Number(context.requestedByUserId),
        postId: input.data.postId,
        runId: input.data.runId,
        intentHash: input.data.intentHash,
        workerAttempt: context.attempt,
        reportProgress: progress => reporter.progress(lease, progress),
      }),
    );
    await reporter.assertActive(lease);
    return {
      output: {
        postId: input.data.postId,
        runId: input.data.runId,
        publicationStatus: result.status,
        providerPostId: "providerPostId" in result ? result.providerPostId ?? null : null,
      },
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT]),
  executor: async ({ context, reporter, lease }) => {
    const input = marketplaceAutoReviewReelsCompositionInputSchema.safeParse(context.input);
    if (!input.success || !Number.isSafeInteger(context.requestedByUserId) || Number(context.requestedByUserId) <= 0 || !context.tenantId) {
      throw new Error("MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_INPUT_INVALID");
    }
    await reporter.progress(lease, { progress: 1, stage: "preflight" });
    const result = await withLeaseHeartbeat(lease, reporter, () => executeMarketplaceAutoReviewReelsComposition({
      tenantId: context.tenantId!,
      userId: Number(context.requestedByUserId),
      jobId: context.jobId,
      data: input.data,
      reportProgress: progress => reporter.progress(lease, progress),
    }));
    await reporter.assertActive(lease);
    return { output: { ...result, completed: true } };
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set(["feature-187-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = marketplaceAutoReviewPhotoPostWorkerInputSchema.safeParse(context.input);
    if (!input.success || !Number.isSafeInteger(context.requestedByUserId) || Number(context.requestedByUserId) <= 0 || !context.tenantId) {
      throw new Error("MARKETPLACE_AUTO_REVIEW_PHOTO_POST_JOB_INPUT_INVALID");
    }
    await reporter.progress(lease, { progress: 1, stage: "preflight" });
    const result = await withLeaseHeartbeat(lease, reporter, () => executeMarketplaceAutoReviewPhotoPostPublish({
      tenantId: context.tenantId!,
      userId: Number(context.requestedByUserId),
      postId: input.data.postId,
      runId: input.data.runId,
      intentHash: input.data.intentHash,
      reportProgress: progress => reporter.progress(lease, progress),
    }));
    await reporter.assertActive(lease);
    return { output: { postId: input.data.postId, runId: input.data.runId, publicationStatus: result.status, providerPostId: "providerPostId" in result ? result.providerPostId ?? null : null } };
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_JOB_TYPE,
  executionClass: "short",
  contractVersions: new Set([MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT]),
  executor: async ({ context, reporter, lease }) => {
    const input = marketplaceAutoReviewAffiliateCommentJobInputSchema.safeParse(context.input);
    if (!input.success || !context.tenantId || !Number.isSafeInteger(context.requestedByUserId) || Number(context.requestedByUserId) <= 0) {
      throw new Error("MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_JOB_INPUT_INVALID");
    }
    await reporter.progress(lease, { progress: 5, stage: "facebook_processing_check" });
    const result = await executeMarketplaceAutoReviewAffiliateCommentCheck({
      tenantId: context.tenantId,
      userId: Number(context.requestedByUserId),
      job: input.data,
    });
    await reporter.assertActive(lease);
    return { output: { postId: input.data.postId, ...result } };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "compliance.media.scan",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const payload = context.input as { assessmentId?: unknown };
    if (
      typeof payload.assessmentId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(payload.assessmentId) ||
      !context.tenantId ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0
    ) throw new Error("COMPLIANCE_MEDIA_SCAN_JOB_INPUT_INVALID");
    await reporter.progress(lease, { progress: 1, stage: "compliance_media_scan" });
    const result = await withLeaseHeartbeat(lease, reporter, () =>
      executeLegacyComplianceMediaScan({
        tenantId: context.tenantId!,
        userId: Number(context.requestedByUserId),
        assessmentId: payload.assessmentId as string,
        reportProgress: progress => reporter.progress(lease, progress),
      })
    );
    await reporter.assertActive(lease);
    return { output: result };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.episode_stage",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as {
      runId?: unknown;
      owner?: unknown;
      opts?: unknown;
      stage?: unknown;
      clearDownstreamOnSuccess?: unknown;
    };
    if (!Number.isInteger(input.runId) || !input.owner || !input.opts)
      throw new Error("VD_EPISODE_STAGE_INPUT_INVALID");
    const { VerticalDramaEpisodePipeline } =
      await import("./verticalDramaEpisodePipeline");
    const { createVerticalDramaProviderRoutingPort } =
      await import("./verticalDramaProviderRouting");
    const pipeline = new VerticalDramaEpisodePipeline(
      createVerticalDramaProviderRoutingPort()
    );
    await reporter.assertActive(lease);
    const stage = input.stage ?? "storyboard_shotgrid";
    if (stage === "storyboard_shotgrid") {
      await pipeline.runStoryboardShotgridStageJob(
        input.owner as any,
        input.runId as number,
        input.opts as any,
        input.clearDownstreamOnSuccess === true
      );
    } else {
      await pipeline.runEpisodeStageJob(
        input.owner as any,
        input.runId as number,
        stage as any,
        input.opts as any
      );
    }
    const episodeRun = (await pipeline.listEpisodeRuns(input.owner as any)).find(
      run => run.id === input.runId
    ) ?? null;
    assertDomainExecutionSucceeded("vertical_drama.episode_stage", episodeRun);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.interactive",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_INTERACTIVE_JOB_ID_MISSING");
    const { runVerticalDramaInteractiveJob } =
      await import("./verticalDramaInteractiveJobs");
    const { runVerticalDramaInteractiveJobExecutor } =
      await import("./verticalDramaInteractiveJobExecutor");
    const { getVerticalDramaInteractiveJobStatus } =
      await import("./verticalDramaInteractiveJobs");
    await reporter.assertActive(lease);
    await withLeaseHeartbeat(lease, reporter, () =>
      runVerticalDramaInteractiveJob(
        input.jobId,
        runVerticalDramaInteractiveJobExecutor
      )
    );
    const domainInput = context.input as any;
    const record = await getVerticalDramaInteractiveJobStatus(input.jobId, {
      tenantId: String(domainInput.tenantId ?? ""),
      userId: Number(domainInput.userId),
      scopeKey: String(domainInput.scopeKey ?? ""),
    });
    assertDomainExecutionSucceeded("vertical_drama.interactive", record);
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.speaker_people_detection",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const {
      verticalDramaSpeakerPeopleDetectionJobPayloadSchema,
      verticalDramaSpeakerPeopleDetectionResultSchema,
    } = await import("./verticalDramaSpeakerPeopleDetectionJob");
    const payload = verticalDramaSpeakerPeopleDetectionJobPayloadSchema.parse(
      context.input
    );
    const userId = context.requestedByUserId;
    if (
      !context.tenantId ||
      typeof userId !== "number" ||
      !Number.isSafeInteger(userId) ||
      userId < 1
    ) {
      throw new Error("VD_SPEAKER_PEOPLE_OWNER_CONTEXT_MISSING");
    }
    const { executeVerticalDramaSpeakerPeopleDetectionJob } =
      await import("../routers/verticalDramaEpisodes");
    await reporter.assertActive(lease);
    const result = await withLeaseHeartbeat(lease, reporter, () =>
      executeVerticalDramaSpeakerPeopleDetectionJob({
        ...payload,
        tenantId: context.tenantId,
        userId,
        idempotencyRunId: context.jobId,
      })
    );
    await reporter.assertActive(lease);
    return {
      output: omitUndefinedJobPayloadProperties(
        verticalDramaSpeakerPeopleDetectionResultSchema.parse(result)
      ) as Record<string, unknown>,
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.shot_prompt",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_SHOT_PROMPT_JOB_ID_MISSING");
    const { runVerticalDramaShotPromptJobExecutor } =
      await import("../routers/verticalDramaEpisodes");
    const domainInput = context.input as any;
    await reporter.assertActive(lease);
    const { executeVerticalDramaShotPromptJobExecutor } =
      await import("./verticalDramaShotPromptJobs");
    const result = await withLeaseHeartbeat(
      lease,
      reporter,
      () => executeVerticalDramaShotPromptJobExecutor(
        input.jobId,
        domainInput,
        runVerticalDramaShotPromptJobExecutor,
      ),
    );
    await reporter.assertActive(lease);
    return {
      output: omitUndefinedJobPayloadProperties(result) as Record<
        string,
        unknown
      >,
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.shot_video_prompt",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_SHOT_VIDEO_PROMPT_JOB_ID_MISSING");
    const { runVerticalDramaShotVideoPromptJobExecutor } =
      await import("../routers/verticalDramaEpisodes");
    const domainInput = context.input as any;
    await reporter.assertActive(lease);
    const { executeVerticalDramaShotVideoPromptJobExecutor } =
      await import("./verticalDramaShotVideoPromptJobs");
    const result = await withLeaseHeartbeat(
      lease,
      reporter,
      () => executeVerticalDramaShotVideoPromptJobExecutor(
        input.jobId,
        domainInput,
        runVerticalDramaShotVideoPromptJobExecutor,
      ),
    );
    await reporter.assertActive(lease);
    return {
      output: omitUndefinedJobPayloadProperties(result) as Record<
        string,
        unknown
      >,
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "vertical_drama.story",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { jobId?: unknown };
    if (typeof input.jobId !== "string" || !input.jobId)
      throw new Error("VD_STORY_JOB_ID_MISSING");
    const seriesId = (context.input as { seriesId?: unknown }).seriesId;
    const userId = context.requestedByUserId;
    if (
      typeof context.tenantId !== "string" ||
      !context.tenantId ||
      typeof userId !== "number" ||
      !Number.isSafeInteger(userId) ||
      !Number.isSafeInteger(seriesId) ||
      Number(seriesId) < 1
    ) {
      throw new Error("VD_STORY_OWNER_CONTEXT_MISSING");
    }
    const { runVerticalDramaStoryJob } =
      await import("./verticalDramaStoryJobs");
    const { runVerticalDramaStoryJobExecutor } =
      await import("../routers/verticalDramaSeries");
    await reporter.assertActive(lease);
    const record = await withLeaseHeartbeat(
      lease,
      reporter,
      () => runVerticalDramaStoryJob(
        input.jobId,
        (payload, onProgress, resume) =>
          runVerticalDramaStoryJobExecutor(payload, onProgress, { ...resume, workerLease: lease }),
        undefined,
        {
          tenantId: context.tenantId,
          userId,
          seriesId: Number(seriesId),
        },
      ),
    );
    await reporter.assertActive(lease);
    assertDomainExecutionSucceeded("vertical_drama.story", record);
    const domainResult = record.result;
    const deepJobId = record.kind === "plan" && domainResult && typeof domainResult === "object"
      ? (domainResult as { deepJobId?: unknown }).deepJobId
      : undefined;
    const resultSummary = {
      type: Array.isArray(domainResult)
        ? "array"
        : domainResult !== null && typeof domainResult === "object"
          ? "object"
          : typeof domainResult,
      ...(Array.isArray(domainResult)
        ? { itemCount: domainResult.length }
        : domainResult !== null && typeof domainResult === "object"
          ? { fieldCount: Object.keys(domainResult).length }
          : {}),
    };
    return {
      output: {
        storyJobId: record.jobId,
        kind: record.kind,
        status: record.status,
        seriesId: Number(seriesId),
        ...(typeof deepJobId === "string" ? { deepJobId } : {}),
        resultSummary,
      },
    };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "media.deferred_retry",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as { deferredTaskId?: unknown };
    if (typeof input.deferredTaskId !== "string" || !input.deferredTaskId.startsWith("deferred-")) {
      throw new Error("DEFERRED_MEDIA_TASK_ID_INVALID");
    }
    const { executeDeferredVideoRetryJob } =
      await import("./deferredMediaRetryService");
    await reporter.assertActive(lease);
    const output = await withLeaseHeartbeat(lease, reporter, () =>
      executeDeferredVideoRetryJob(input.deferredTaskId as string),
    );
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.upload_post.schedule_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ reporter, lease }) => {
    await reporter.assertActive(lease);
    const { enqueueDueUploadPostDispatches } = await import("./uploadPostService");
    const output = await enqueueDueUploadPostDispatches({ limit: 50 });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.growth.daily_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const systemTenantId = String(process.env.FEATURE_186_SYSTEM_TENANT_ID ?? "").trim();
    if (!systemTenantId || context.tenantId !== systemTenantId || context.requestedByUserId != null) {
      throw Object.assign(new Error("SOCIAL_GROWTH_AUTOMATION_SYSTEM_CONTEXT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { enqueueSocialGrowthAutomationPages } = await import("./socialGrowth/automation");
    const output = await enqueueSocialGrowthAutomationPages({
      systemTenantId: context.tenantId,
      requestedByUserId: context.requestedByUserId,
    });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.facebook.reels.reconcile_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const systemTenantId = String(process.env.FEATURE_186_SYSTEM_TENANT_ID ?? "").trim();
    if (!systemTenantId || context.tenantId !== systemTenantId || context.requestedByUserId != null || Object.keys(context.input).length !== 0) {
      throw Object.assign(new Error("FACEBOOK_REELS_RECONCILIATION_SYSTEM_CONTEXT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { enqueueMarketplaceAutoReviewReelsReconciliation } = await import("./marketplaceAutoReviewReelsService");
    const output = await enqueueMarketplaceAutoReviewReelsReconciliation({
      systemTenantId: context.tenantId,
      requestedByUserId: context.requestedByUserId,
      limit: 50,
    });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.facebook.reels.reconcile_post",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const postId = Number(input.postId);
    const tenantId = typeof input.tenantId === "string" ? input.tenantId : "";
    const userId = Number(input.userId);
    if (context.requestedByUserId != null || !tenantId || context.tenantId !== tenantId || !Number.isSafeInteger(postId) || postId <= 0 || !Number.isSafeInteger(userId) || userId <= 0) {
      throw Object.assign(new Error("FACEBOOK_REELS_RECONCILIATION_JOB_INPUT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { reconcileMarketplaceAutoReviewReelsPublicationAutomatically } = await import("./marketplaceAutoReviewReelsService");
    const output = await reconcileMarketplaceAutoReviewReelsPublicationAutomatically({ postId, tenantId, userId });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.growth.page_automation",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const automationSettingId = typeof input.automationSettingId === "string" ? input.automationSettingId : "";
    const pageId = Number(input.pageId);
    const localDate = typeof input.localDate === "string" ? input.localDate : "";
    if (context.requestedByUserId != null || !/^[0-9a-f-]{36}$/i.test(automationSettingId) ||
        !Number.isSafeInteger(pageId) || pageId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
      throw Object.assign(new Error("SOCIAL_GROWTH_AUTOMATION_JOB_INPUT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { executeSocialGrowthPageAutomation } = await import("./socialGrowth/automation");
    const output = await withLeaseHeartbeat(lease, reporter, () => executeSocialGrowthPageAutomation({
      tenantId: context.tenantId,
      automationSettingId,
      pageId,
      localDate,
    }));
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.analytics.sync",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const pageId = Number(input.pageId);
    if (input.tenantId !== context.tenantId || !Number.isSafeInteger(pageId) || pageId <= 0 ||
        typeof input.dateFrom !== "string" || typeof input.dateTo !== "string") {
      throw Object.assign(new Error("SOCIAL_ANALYTICS_SYNC_INPUT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { syncSocialAnalyticsPage } = await import("./socialAnalyticsService");
    try {
      const output = await syncSocialAnalyticsPage({
        tenantId: context.tenantId,
        userId: context.requestedByUserId ?? undefined,
        pageId,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
      });
      await reporter.assertActive(lease);
      return { output };
    } catch (error) {
      const source = error as Error & { class?: "retryable" | "permanent"; diagnosticCode?: string; code?: string };
      const permanentInputError = ["BAD_REQUEST", "NOT_FOUND", "PRECONDITION_FAILED"].includes(source.code ?? "");
      throw Object.assign(new Error(source.diagnosticCode ?? source.message ?? "SOCIAL_ANALYTICS_SYNC_FAILED"), {
        class: source.class ?? (permanentInputError ? "permanent" : "retryable"),
        diagnosticCode: source.diagnosticCode ?? "SOCIAL_ANALYTICS_SYNC_FAILED",
      });
    }
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.analytics.age_checkpoint_sync",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const pageId = Number(input.pageId);
    const capturePosts = Array.isArray(input.capturePosts) ? input.capturePosts : [];
    if (
      input.tenantId !== context.tenantId ||
      !Number.isSafeInteger(pageId) ||
      pageId <= 0 ||
      typeof input.dateFrom !== "string" ||
      typeof input.dateTo !== "string" ||
      typeof input.ageCheckpoint !== "string" ||
      capturePosts.length < 1 ||
      capturePosts.length > 100 ||
      capturePosts.some(post => !post || typeof post !== "object")
    ) {
      throw Object.assign(new Error("SOCIAL_ANALYTICS_AGE_SYNC_INPUT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { syncSocialAnalyticsPage } = await import("./socialAnalyticsService");
    try {
      const output = await syncSocialAnalyticsPage({
        tenantId: context.tenantId,
        pageId,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
        ageCheckpoint: input.ageCheckpoint,
        capturePosts: capturePosts as Parameters<typeof syncSocialAnalyticsPage>[0]["capturePosts"],
      });
      await reporter.assertActive(lease);
      return { output };
    } catch (error) {
      const source = error as Error & { class?: "retryable" | "permanent"; diagnosticCode?: string; code?: string };
      const permanentInputError = ["BAD_REQUEST", "NOT_FOUND", "PRECONDITION_FAILED"].includes(source.code ?? "");
      throw Object.assign(new Error(source.diagnosticCode ?? source.message ?? "SOCIAL_ANALYTICS_AGE_SYNC_FAILED"), {
        class: source.class ?? (permanentInputError ? "permanent" : "retryable"),
        diagnosticCode: source.diagnosticCode ?? "SOCIAL_ANALYTICS_AGE_SYNC_FAILED",
      });
    }
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.analytics.daily_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    if (context.tenantId !== String(process.env.FEATURE_186_SYSTEM_TENANT_ID ?? "").trim() || context.requestedByUserId != null) {
      throw Object.assign(new Error("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { enqueueDailySocialAnalyticsSyncs } = await import("../jobs/socialAnalyticsJob");
    const output = await enqueueDailySocialAnalyticsSyncs({
      systemTenantId: context.tenantId,
      requestedByUserId: context.requestedByUserId,
    });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.analytics.age_checkpoint_sweep",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    if (context.tenantId !== String(process.env.FEATURE_186_SYSTEM_TENANT_ID ?? "").trim() || context.requestedByUserId != null) {
      throw Object.assign(new Error("SOCIAL_ANALYTICS_SWEEP_SYSTEM_CONTEXT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { enqueueSocialAnalyticsAgeCheckpointSyncs } = await import("../jobs/socialAnalyticsJob");
    const output = await enqueueSocialAnalyticsAgeCheckpointSyncs({
      systemTenantId: context.tenantId,
      requestedByUserId: context.requestedByUserId,
    });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "social.upload_post.publish",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const uploadPostJobId = Number(input.uploadPostJobId);
    const userId = context.requestedByUserId;
    if (!Number.isSafeInteger(uploadPostJobId) || uploadPostJobId <= 0 ||
        !Number.isSafeInteger(userId) || !userId ||
        typeof input.expectedUpdatedAt !== "string" || typeof input.scheduledAt !== "string") {
      throw Object.assign(new Error("UPLOAD_POST_SCHEDULED_DISPATCH_INPUT_INVALID"), { class: "permanent" as const });
    }
    await reporter.assertActive(lease);
    const { dispatchScheduledUploadPostJob } = await import("./uploadPostService");
    const output = await dispatchScheduledUploadPostJob({
      tenantId: context.tenantId,
      userId,
      uploadPostJobId,
      expectedUpdatedAt: input.expectedUpdatedAt,
      scheduledAt: input.scheduledAt,
      attempt: context.attempt,
    });
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "video.render",
  executionClass: "cpu",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async () => {
    // Video rendering is a Cloudflare Container/Worker App capability. Keep
    // the Node executor fail-closed so a local pull worker cannot accidentally
    // execute a heavy render in the web process.
    throw new Error("CLOUDFLARE_CONTAINER_REQUIRED");
  },
});

defaultJobExecutorRegistry.register({
  jobType: "content_protection.protect",
  executionClass: "cpu",
  contractVersions: new Set(["content-protection.v1"]),
  executor: async () => {
    // Protection is a native Worker App lane. Keeping this registration only
    // satisfies the canonical producer contract; the PostgreSQL Node worker
    // must never execute a provider boundary that cannot produce a verified
    // artifact. Routing is enforced again by POSTGRES_NODE_JOB_TYPES.
    throw new Error("CONTENT_PROTECTION_NATIVE_WORKER_REQUIRED");
  },
});

defaultJobExecutorRegistry.register({
  jobType: "content_protection.verify",
  executionClass: "cpu",
  contractVersions: new Set(["content-protection.verify.v1"]),
  executor: async input => {
    const { executeContentProtectionVerificationJob } =
      await import("./contentProtection/verification");
    return executeContentProtectionVerificationJob(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: "video.intelligence",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as {
      kind?: unknown;
      projectId?: unknown;
      tenantId?: unknown;
      userId?: unknown;
      input?: unknown;
    };
    if (
      typeof input.kind !== "string" ||
      !Number.isSafeInteger(input.projectId) ||
      typeof input.tenantId !== "string" ||
      !input.tenantId ||
      !Number.isSafeInteger(input.userId) ||
      !input.input ||
      typeof input.input !== "object" ||
      Array.isArray(input.input)
    ) {
      throw new Error("VIDEO_INTELLIGENCE_INPUT_INVALID");
    }
    const { executeVideoIntelligenceJobExecutor } = await import("./videoIntelligenceJobs");
    const { runVideoIntelligenceJobExecutor } =
      await import("../routers/videoProjects");
    await reporter.assertActive(lease);
    const output = await withLeaseHeartbeat(lease, reporter, () =>
      executeVideoIntelligenceJobExecutor(
        {
          kind: input.kind as any,
          projectId: input.projectId as number,
          tenantId: input.tenantId as string,
          userId: input.userId as number,
          input: input.input as Record<string, unknown>,
        },
        runVideoIntelligenceJobExecutor,
        progress =>
          reporter.progress(lease, {
            progress: 50,
            stage: progress.stage,
            ...(progress.message ? { message: progress.message } : {}),
          }),
      ),
    );
    await reporter.assertActive(lease);
    return { output };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "video.composition_scan",
  executionClass: "long",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, reporter, lease }) => {
    const input = context.input as Record<string, unknown>;
    const operationOptions =
      input.operation === "media.composition_scan" &&
      input.options &&
      typeof input.options === "object" &&
      !Array.isArray(input.options)
        ? (input.options as Record<string, unknown>)
      : input;
    if (
      operationOptions.contractVersion !== undefined &&
      operationOptions.contractVersion !== "feature-186-v1"
    ) {
      throw new Error("COMPOSITION_SCAN_TRANSPORT_CONTRACT_VERSION_INVALID");
    }
    if (
      operationOptions.compositionContractVersion !== undefined &&
      operationOptions.compositionContractVersion !== "feature-191.v1"
    ) {
      throw new Error("COMPOSITION_SCAN_CONTRACT_VERSION_INVALID");
    }
    const sourceFingerprint =
      typeof operationOptions.sourceFingerprint === "string"
        ? operationOptions.sourceFingerprint
        : "";
    const projectRevisionId =
      operationOptions.projectRevisionId === undefined
      ? null
        : typeof operationOptions.projectRevisionId === "string" &&
            operationOptions.projectRevisionId.length <= 160
      ? operationOptions.projectRevisionId.trim() || "invalid"
        : "invalid";
    const analysisMode =
      operationOptions.analysisMode === "quick" ||
      operationOptions.analysisMode === "full_scan"
        ? operationOptions.analysisMode
        : null;
    const markRevision = operationOptions.markRevision;
    const trimRange =
      operationOptions.trimRange &&
      typeof operationOptions.trimRange === "object" &&
      !Array.isArray(operationOptions.trimRange)
        ? (operationOptions.trimRange as { startMs?: unknown; endMs?: unknown })
      : null;
    const aspectProfile =
      typeof operationOptions.aspectProfile === "string"
        ? operationOptions.aspectProfile
        : "";
    if (
      !sourceFingerprint ||
      sourceFingerprint.length > 256 ||
      projectRevisionId === "invalid" ||
      !analysisMode ||
      !Number.isSafeInteger(markRevision) ||
      Number(markRevision) < 0 ||
      !trimRange ||
      !Number.isSafeInteger(trimRange.startMs) ||
      !Number.isSafeInteger(trimRange.endMs) ||
      Number(trimRange.startMs) < 0 ||
      Number(trimRange.endMs) <= Number(trimRange.startMs) ||
      !aspectProfile.trim() ||
      aspectProfile.length > 80 ||
      typeof operationOptions.policyFingerprint !== "string" ||
      operationOptions.policyFingerprint.length > 256 ||
      typeof operationOptions.capabilityProfileFingerprint !== "string" ||
      operationOptions.capabilityProfileFingerprint.length > 256
    ) {
      throw new Error("COMPOSITION_SCAN_EVIDENCE_INVALID");
    }
    const evidenceRef =
      typeof operationOptions.evidenceRef === "string" &&
      operationOptions.evidenceRef.trim()
      ? operationOptions.evidenceRef.trim().slice(0, 256)
        : `composition-evidence:${createHash("sha256")
            .update(
              JSON.stringify({
        sourceFingerprint,
        ...(projectRevisionId ? { projectRevisionId } : {}),
        trimRange,
        aspectProfile,
        markRevision,
        analysisMode,
        policyFingerprint: operationOptions.policyFingerprint,
                capabilityProfileFingerprint:
                  operationOptions.capabilityProfileFingerprint,
              }),
              "utf8"
            )
            .digest("hex")
            .slice(0, 32)}`;
    await reporter.progress(lease, {
      progress: 90,
      stage: "composition_scan_validation",
      message:
        "Validated source-bound scan metadata; detector evidence is degraded until capability is available",
    });
    await reporter.assertActive(lease);
    return {
      output: {
        sourceFingerprint,
        ...(projectRevisionId ? { projectRevisionId } : {}),
        evidenceRef,
        analysisMode,
        markRevision,
        trimRange,
        aspectProfile,
        status: "degraded",
        warnings: ["object_interaction_detector_unavailable"],
      },
    };
  },
});

for (const registration of [
  ["memory.archive_cleanup", "short", "executeArchiveCleanup"],
  ["memory.chunk_cleanup", "short", "executeChunkCleanup"],
  ["memory.embedding_reconciliation", "long", "executeEmbeddingReconciliation"],
  ["memory.eviction", "long", "executeMemoryEviction"],
] as const) {
  defaultJobExecutorRegistry.register({
    jobType: registration[0],
    executionClass: registration[1],
    contractVersions: new Set(["feature-186-v1"]),
    executor: async ({ reporter, lease }) => {
      await reporter.assertActive(lease);
      const maintenance = await import("../jobs/memoryMaintenanceJobs");
      await maintenance[registration[2]]();
      await reporter.assertActive(lease);
      return {};
    },
  });
}

defaultJobExecutorRegistry.register({
  jobType: "tenant_data_transfer",
  executionClass: "long",
  contractVersions: new Set(["feature-189-v1"]),
  executor: async ({ lease, reporter, controlPlane }) => {
    const { executeTenantDataTransferJob } =
      await import("./tenantDataTransfer");
    return executeTenantDataTransferJob({
      jobId: lease.jobId,
      lease,
      reporter,
      controlPlane,
    });
  },
});

defaultJobExecutorRegistry.register({
  jobType: "emergency.report.intake",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const input = context.input as { reportId?: unknown; tenantId?: unknown };
    if (typeof input.reportId !== "string" || input.tenantId !== context.tenantId) {
      throw new Error("EMERGENCY_REPORT_INTAKE_INPUT_INVALID");
    }
    const { markEmergencyReportReadyForTriage } = await import("../jobs/spec260EmergencyReportJob");
    await markEmergencyReportReadyForTriage({ reportId: input.reportId, tenantId: context.tenantId, canonicalJobId: lease.jobId });
    await reporter.assertActive(lease);
    return {};
  },
});

defaultJobExecutorRegistry.register({
  jobType: "emergency.evidence.retention",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ lease, reporter }) => {
    await reporter.assertActive(lease);
    const { reconcileEmergencyEvidenceUploads } = await import("../jobs/spec260EvidenceRetentionJob");
    const result = await reconcileEmergencyEvidenceUploads(5);
    await reporter.assertActive(lease);
    return result;
  },
});

defaultJobExecutorRegistry.register({
  jobType: "workspace.authority.audit",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { executeWorkspaceAuthorityAudit } = await import("../jobs/workspaceAuthorityAuditJob");
    const result = await executeWorkspaceAuthorityAudit({ tenantId: context.tenantId });
    await reporter.assertActive(lease);
    return { output: result };
  },
});

defaultJobExecutorRegistry.register({
  jobType: "workspace.authority.safe_action",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async ({ context, lease, reporter }) => {
    await reporter.assertActive(lease);
    const { executeWorkspaceAuthoritySafeAction } = await import("../jobs/workspaceAuthoritySafeActionJob");
    const result = await executeWorkspaceAuthoritySafeAction({
      ...(context.input as Parameters<typeof executeWorkspaceAuthoritySafeAction>[0]),
      jobId: context.jobId,
    }, process.env, { assertActive: () => reporter.assertActive(lease) });
    await reporter.assertActive(lease);
    return result;
  },
});

defaultJobExecutorRegistry.register({
  jobType: "auto-team.recovery.scan",
  executionClass: "short",
  contractVersions: new Set(["feature-186-v1"]),
  executor: async input => {
    const { executeAutoTeamRecoveryScan } = await import(
      "./autoTeamRecoveryScanExecutor"
    );
    return executeAutoTeamRecoveryScan(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: "auto-team.recovery.evaluate",
  executionClass: "long",
  contractVersions: new Set(["auto-team-recovery-v1"]),
  executor: async input => {
    const { executeAutoTeamRecoveryEvaluation } = await import(
      "./autoTeamRecoveryEvaluationExecutor"
    );
    return executeAutoTeamRecoveryEvaluation(input);
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([MARKETPLACE_CAPTURE_IMAGE_MIRROR_CONTRACT_VERSION]),
  executor: async ({ context, lease, reporter }) => {
    const input = marketplaceCaptureImageMirrorInputSchema.safeParse(context.input);
    if (
      !input.success ||
      !context.tenantId ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0
    ) {
      throw new Error("MARKETPLACE_CAPTURE_IMAGE_MIRROR_JOB_INPUT_INVALID");
    }
    await reporter.progress(lease, { progress: 1, stage: "marketplace_capture_image_mirror" });
    const result = await withLeaseHeartbeat(lease, reporter, () =>
      executeMarketplaceCaptureImageMirrorJob({
        ...input.data,
        userId: Number(context.requestedByUserId),
        tenantId: context.tenantId,
        jobId: context.jobId,
        reportProgress: progress => reporter.progress(lease, progress),
      }),
    );
    await reporter.assertActive(lease);
    return result;
  },
});

defaultJobExecutorRegistry.register({
  jobType: MARKETPLACE_PRODUCT_CAPTION_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([MARKETPLACE_PRODUCT_CAPTION_CONTRACT_VERSION]),
  executor: async ({ context, lease, reporter }) => {
    const input = marketplaceProductCaptionJobInputSchema.safeParse(
      context.input,
    );
    if (
      !input.success ||
      !context.tenantId ||
      !Number.isSafeInteger(context.requestedByUserId) ||
      Number(context.requestedByUserId) <= 0
    ) {
      throw new Error("MARKETPLACE_PRODUCT_CAPTION_JOB_INPUT_INVALID");
    }
    await reporter.progress(lease, {
      progress: 1,
      stage: "marketplace_product_caption_variants",
      message: "กำลังเตรียมข้อมูลสินค้า",
    });
    const result = await withLeaseHeartbeat(lease, reporter, () =>
      executeMarketplaceProductCaptionVariants({
        ...input.data,
        userId: Number(context.requestedByUserId),
        tenantId: context.tenantId,
        jobId: context.jobId,
        reportProgress: progress => reporter.progress(lease, progress),
      }),
    );
    await reporter.assertActive(lease);
    return result;
  },
});

defaultJobExecutorRegistry.register({
  jobType: CODEX_MEDIA_IMAGE_JOB_TYPE,
  executionClass: "long",
  contractVersions: new Set([CODEX_MEDIA_IMAGE_CONTRACT_VERSION]),
  executor: executeCodexMediaImageJob,
});
