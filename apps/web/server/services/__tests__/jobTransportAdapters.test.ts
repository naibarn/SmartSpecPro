import { HTTP_CANDIDATE_CONTRACT, HTTP_CANDIDATE_JOB } from "../cloudflareHttpCandidateContract";
import { describe, expect, it, vi } from "vitest";
import { HTTP_IMAGE_PROVISION_CONTRACT, HTTP_IMAGE_PROVISION_JOB } from "../cloudflareHttpImageProvisionContract";
import { CLOUDFLARE_PRODUCTION_QUEUE_CONTRACT, CLOUDFLARE_PRODUCTION_QUEUE_JOB } from "../cloudflareProductionQueueProvision";
import { CLOUDFLARE_PRODUCTION_DATABASE_CONTRACT, CLOUDFLARE_PRODUCTION_DATABASE_JOB } from "../cloudflareProductionDatabaseExecutor";
import { M3_PARITY_CONTRACT, M3_PARITY_JOB } from "../cloudflareM3ParityJobContract";
import { validateJobDefinition } from "../jobCanonicalization";
import { MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT } from "../marketplaceAutoReviewAffiliateCommentContract";

import {
  CloudflareQueueHttpJobTransportAdapter,
  PostgresPullJobTransportAdapter,
  assertAdapterSupports,
} from "../jobTransportAdapters";

describe("job transport adapters", () => {
  it.each(["credit_billing_acceptance", "queue_recovery_acceptance"])("routes exact M3 %s jobs only through Cloudflare Queues", operation => {
    const input = { jobType: `${M3_PARITY_JOB}.${operation}`, executionClass: "short", contractVersion: M3_PARITY_CONTRACT };
    const queues = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    expect(new PostgresPullJobTransportAdapter().supports(input)).toBe(false);
    expect(queues.supports(input)).toBe(true);
    expect(queues.supports({ ...input, jobType: `${input.jobType}.other` })).toBe(false);
    expect(queues.supports({ ...input, contractVersion: "feature-186-v1" })).toBe(false);
  });
  it("admits the registered native Candidate contract only on PostgreSQL transport", () => {
    const input = { jobType: HTTP_CANDIDATE_JOB, executionClass: "long", contractVersion: HTTP_CANDIDATE_CONTRACT };
    expect(new PostgresPullJobTransportAdapter().supports(input)).toBe(true);
    expect(new CloudflareQueueHttpJobTransportAdapter("https://fixture.invalid", "fixture").supports(input)).toBe(false);
    expect(new PostgresPullJobTransportAdapter().supports({ ...input, contractVersion: HTTP_CANDIDATE_CONTRACT + "-unknown" })).toBe(false);
  });
  it("admits Facebook Photo Post jobs on PostgreSQL pull", () => {
    expect(new PostgresPullJobTransportAdapter().supports({
      jobType: "social.facebook.photo.publish",
      executionClass: "long",
      contractVersion: "feature-187-v1",
    })).toBe(true);
  });
  it("admits Codex media image jobs on PostgreSQL pull only", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = {
      jobType: "codex_media_image_generation",
      executionClass: "long",
      contractVersion: "codex-media-image-v1",
    };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "codex-media-image-v2" })).toBe(false);
  });
  it("admits Auto Review affiliate comment jobs on PostgreSQL pull only", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = {
      jobType: "social.facebook.auto_review.affiliate_comment",
      executionClass: "short",
      contractVersion: MARKETPLACE_AUTO_REVIEW_AFFILIATE_COMMENT_CONTRACT,
    };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: `${input.contractVersion}-unknown` })).toBe(false);
  });
  it("admits the exact Production Queue provisioning contract on PostgreSQL pull only", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: CLOUDFLARE_PRODUCTION_QUEUE_JOB, executionClass: "long", contractVersion: CLOUDFLARE_PRODUCTION_QUEUE_CONTRACT };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: `${CLOUDFLARE_PRODUCTION_QUEUE_CONTRACT}-unknown` })).toBe(false);
  });
  it("admits the exact Production Database provisioning contract on PostgreSQL pull only", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: CLOUDFLARE_PRODUCTION_DATABASE_JOB, executionClass: "long", contractVersion: CLOUDFLARE_PRODUCTION_DATABASE_CONTRACT };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: `${CLOUDFLARE_PRODUCTION_DATABASE_CONTRACT}-unknown` })).toBe(false);
  });

  it("admits HTTP image jobs into the real canonical envelope and PostgreSQL-only transport", () => {
    const input = { jobType: HTTP_IMAGE_PROVISION_JOB, executionClass: "long" as const, contractVersion: HTTP_IMAGE_PROVISION_CONTRACT };
    expect(() => validateJobDefinition({ ...input, tenantId: "tenant-test", requestedByUserId: 1, input: {},
      retryPolicy: { maxAttempts: 2, baseDelayMs: 1000, maxDelayMs: 5000, jitter: "none", deadlineMs: 600000, allowedErrorClasses: ["retryable"] },
      timeoutPolicy: { softTimeoutMs: 0, hardTimeoutMs: 600000 } })).not.toThrow();
    expect(new PostgresPullJobTransportAdapter().supports(input)).toBe(true);
    expect(new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "fixture").supports(input)).toBe(false);
    expect(new PostgresPullJobTransportAdapter().supports({ ...input, contractVersion: HTTP_IMAGE_PROVISION_CONTRACT + "-unknown" })).toBe(false);
  });
  it("admits protected database provisioning on PostgreSQL pull and rejects Cloudflare queue execution", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: "cloudflare.staging.private_database.provision", executionClass: "long", contractVersion: "cloudflare-staging-private-db-v1" };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "cloudflare-staging-private-db-v2" })).toBe(false);
  });
  it("admits staging native provisioning only on the canonical PostgreSQL transport", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: "cloudflare.staging.native.provision", executionClass: "long", contractVersion: "cloudflare-staging-native-provision-v1" };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "cloudflare-staging-native-provision-v2" })).toBe(false);
  });
  it("admits only the registered Developer Fast Lane contract on PostgreSQL pull", async () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: "developer.fast_lane", executionClass: "long", contractVersion: "developer-fast-lane-v1" };
    expect(() => assertAdapterSupports(postgres, input)).not.toThrow();
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "developer-fast-lane-v2" })).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "unsupported" })).toBe(false);
    const reference = await postgres.publish({
      jobId: "developer-job", businessAttempt: 1, outboxId: "developer-outbox",
      dedupeKey: "job:developer-job:attempt:1", contractVersion: input.contractVersion,
      routingMetadata: {},
    });
    expect(reference.adapter).toBe("postgres-pull");
  });
  it("admits the staging deployment contract only on the canonical PostgreSQL transport", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: "cloudflare.staging.deploy", executionClass: "long", contractVersion: "cloudflare-staging-deploy-v1" };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "cloudflare-staging-deploy-v2" })).toBe(false);
    expect(postgres.supports({ ...input, contractVersion: "cloudflare-staging-origin-v2" })).toBe(true);
    expect(cloudflare.supports({ ...input, contractVersion: "cloudflare-staging-origin-v2" })).toBe(false);
  });

  it("rejects unsupported contract versions before publish", () => {
    const adapter = new PostgresPullJobTransportAdapter();
    expect(() => assertAdapterSupports(adapter, {
      jobType: "test",
      executionClass: "short",
      contractVersion: "unknown",
    })).toThrow("JOB_ADAPTER_UNSUPPORTED");
  });

  it("accepts content-protection contracts on canonical transports", () => {
    const adapters = [
      new PostgresPullJobTransportAdapter(),
      new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token"),
    ];
    for (const adapter of adapters) {
      expect(adapter.supports({
        jobType: "content_protection.protect",
        executionClass: "cpu",
        contractVersion: "content-protection.v1",
      })).toBe(true);
      expect(adapter.supports({
        jobType: "content_protection.verify",
        executionClass: "cpu",
        contractVersion: "content-protection.verify.v1",
      })).toBe(true);
    }
  });

  it("routes the Research Notes contract only through the PostgreSQL worker transport", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    expect(postgres.supports({
      jobType: "research_notes.summarize",
      executionClass: "long",
      contractVersion: "mini-app-research-v1",
    })).toBe(true);
    expect(cloudflare.supports({
      jobType: "research_notes.summarize",
      executionClass: "long",
      contractVersion: "mini-app-research-v1",
    })).toBe(false);
  });

  it("routes Factory stages through the configured PostgreSQL-pull worker only", () => {
    const postgres = new PostgresPullJobTransportAdapter();
    const cloudflare = new CloudflareQueueHttpJobTransportAdapter("https://runtime.example", "runtime-token");
    const input = { jobType: "mini_app_factory.stage", executionClass: "long", contractVersion: "mini-app-factory-stage-v1" };
    expect(postgres.supports(input)).toBe(true);
    expect(cloudflare.supports(input)).toBe(false);
  });

  it("publishes a PostgreSQL-pull reference without touching a broker", async () => {
    const adapter = new PostgresPullJobTransportAdapter();
    const reference = await adapter.publish({
      jobId: "canonical-pull-1",
      businessAttempt: 1,
      outboxId: "outbox-pull-1",
      dedupeKey: "job:canonical-pull-1:attempt:1",
      contractVersion: "feature-186-v1",
      routingMetadata: {},
    });

    expect(reference).toMatchObject({
      adapter: "postgres-pull",
      referenceNamespace: "postgres-pull",
      queueJobId: "postgres-pull:job:canonical-pull-1:attempt:1",
    });
    expect(await adapter.inspect(reference)).toBe("unknown");
  });

  it("publishes the canonical envelope to the Cloudflare Queue boundary", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ accepted: true, dispatchId: "cf-dispatch-1" }),
      { status: 202, headers: { "content-type": "application/json" } },
    ));
    const adapter = new CloudflareQueueHttpJobTransportAdapter(
      "https://runtime.example/",
      "runtime-token",
      undefined,
      fetchImpl,
    );
    const reference = await adapter.publish({
      jobId: "canonical-cf-1",
      businessAttempt: 1,
      outboxId: "outbox-cf-1",
      dedupeKey: "job:canonical-cf-1:attempt:1",
      contractVersion: "feature-186-v1",
      routingMetadata: { executionClass: "short" },
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://runtime.example/internal/jobs/publish",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ authorization: "Bearer runtime-token" }),
        body: JSON.stringify({
          job_id: "canonical-cf-1",
          business_attempt: 1,
          attempt_id: null,
          contract_version: "feature-186-v1",
          dispatch_id: "outbox-cf-1",
          dedupe_key: "job:canonical-cf-1:attempt:1",
          routing_metadata: { executionClass: "short" },
        }),
      }),
    );
    expect(reference).toMatchObject({
      adapter: "cloudflare-queues",
      referenceNamespace: "cloudflare-queues",
      queueJobId: "cf-dispatch-1",
    });
    expect(await adapter.inspect(reference)).toBe("unknown");
  });
});
