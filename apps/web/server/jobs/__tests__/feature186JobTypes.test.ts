import { describe, expect, it } from "vitest";

import {
  isPostgresNodeJobType,
  POSTGRES_NODE_JOB_TYPES,
} from "../feature186JobTypes";
import { defaultJobExecutorRegistry } from "../../services/jobExecutorRegistry";

describe("Feature 195 PostgreSQL node worker admission", () => {
  it.each([
    ["social.facebook.reels.publish", "feature-186-v1"],
    ["social.facebook.photo.publish", "feature-187-v1"],
    ["social.facebook.auto_review.affiliate_comment", "marketplace-auto-review-comment-v1"],
    ["compliance.media.scan", "feature-186-v1"],
  ])("pulls the registered Facebook publishing job %s instead of leaving it queued", (jobType, contract) => {
    expect(isPostgresNodeJobType(jobType)).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(jobType, contract)).toBeDefined();
  });

  it.each([
    ["workspace.authority.safe_action", "feature-186-v1"],
    ["cloudflare.staging.http.image.provision", "cloudflare-staging-http-image-v1"],
    ["vertical_drama.speaker_people_detection", "feature-186-v1"],
  ])("pulls the registered %s executor instead of leaving published jobs queued", (jobType, contract) => {
    expect(isPostgresNodeJobType(jobType)).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(jobType, contract)).toBeDefined();
  });
  it.each(["emergency.report.intake", "emergency.evidence.retention"])("retains canonical Node execution for %s", jobType => {
    expect(isPostgresNodeJobType(jobType)).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")).toBeDefined();
  });
  it("admits the bounded Cloudflare staging deployment executor", () => {
    expect(isPostgresNodeJobType("cloudflare.staging.deploy")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      "cloudflare.staging.deploy",
      "cloudflare-staging-origin-v2",
    )).toBeDefined();
    expect(defaultJobExecutorRegistry.resolve(
      "cloudflare.staging.deploy",
      "cloudflare-staging-deploy-v1",
    )).toBeDefined();
  });
  it("admits the exact owner-authorized Staging database lease renewal job", () => {
    const jobType = "cloudflare.staging.private_database.renew_lease";
    expect(isPostgresNodeJobType(jobType)).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      jobType,
      "cloudflare-staging-private-db-renewal-v1",
    )).toBeDefined();
    expect(defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")).toBeUndefined();
  });
  it("admits the registered Production Queue preparation executor", () => {
    expect(isPostgresNodeJobType("cloudflare.production.queue.provision")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      "cloudflare.production.queue.provision",
      "cloudflare-production-queue-provision-v1",
    )).toBeDefined();
  });
  it("admits isolated Production native preparation without using the M2 deployment contract", () => {
    expect(isPostgresNodeJobType("cloudflare.production.native.prepare")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve("cloudflare.production.native.prepare", "cloudflare-production-native-prepare-v1")).toBeDefined();
    expect(defaultJobExecutorRegistry.resolve("cloudflare.production.native.prepare", "cloudflare-production-ingress-v1")).toBeUndefined();
  });
  it("admits the exact grant-bound Production Database provisioning executor", () => {
    expect(isPostgresNodeJobType("cloudflare.production.database.provision")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      "cloudflare.production.database.provision",
      "cloudflare-prod-db-provision-v1",
    )).toBeDefined();
  });
  it.each(["credit_billing_acceptance", "queue_recovery_acceptance"])("registers only the exact M3 parity executor for %s", operation => {
    const jobType = `cloudflare.production.m3.parity.acceptance.${operation}`;
    expect(defaultJobExecutorRegistry.resolve(jobType, "cloudflare-m3-parity-acceptance-v1")).toBeDefined();
    expect(defaultJobExecutorRegistry.resolve(jobType, "feature-186-v1")).toBeUndefined();
  });
  it("admits external_agent_task through the canonical worker path", () => {
    expect(POSTGRES_NODE_JOB_TYPES.has("external_agent_task")).toBe(true);
    expect(isPostgresNodeJobType("external_agent_task")).toBe(true);
  });

  it("admits Codex media image generation through its registered canonical executor", () => {
    const jobType = "codex_media_image_generation";
    expect(POSTGRES_NODE_JOB_TYPES.has(jobType)).toBe(true);
    expect(isPostgresNodeJobType(jobType)).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(jobType, "codex-media-image-v1")).toBeDefined();
  });

  it("admits the registered Google Drive cleanup job through the canonical worker path", () => {
    expect(POSTGRES_NODE_JOB_TYPES.has("gdrive.edit_session_cleanup")).toBe(true);
    expect(isPostgresNodeJobType("gdrive.edit_session_cleanup")).toBe(true);
  });

  it("admits Library RAG projection reconciliation through the canonical worker path", () => {
    expect(isPostgresNodeJobType("library.rag_projection_sync")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      "library.rag_projection_sync",
      "feature-186-v1",
    )).toBeDefined();
  });

  it("admits both AutoTeam recovery jobs through the registered canonical worker path", () => {
    for (const jobType of ["auto-team.recovery.scan", "auto-team.recovery.evaluate"]) {
      expect(isPostgresNodeJobType(jobType)).toBe(true);
      expect(defaultJobExecutorRegistry.resolve(
        jobType,
        jobType === "auto-team.recovery.evaluate" ? "auto-team-recovery-v1" : "feature-186-v1",
      )).toBeDefined();
    }
  });

  it("admits the registered workspace authority audit through the canonical worker path", () => {
    expect(isPostgresNodeJobType("workspace.authority.audit")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve(
      "workspace.authority.audit",
      "feature-186-v1",
    )).toBeDefined();
  });

  it("routes Research Notes summaries to the server-owned canonical worker executor", () => {
    expect(isPostgresNodeJobType("research_notes.summarize")).toBe(true);
    expect(defaultJobExecutorRegistry.resolve("research_notes.summarize", "mini-app-research-v1")).toBeDefined();
  });

  it("does not register the retired workflow-node executor in the canonical worker", () => {
    expect(isPostgresNodeJobType("workflow.node.execute")).toBe(false);
    expect(defaultJobExecutorRegistry.resolve("workflow.node.execute", "feature-186-v1")).toBeUndefined();
  });

  it("does not broaden admission to arbitrary external job types", () => {
    expect(isPostgresNodeJobType("external_agent_task:arbitrary")).toBe(false);
    expect(isPostgresNodeJobType("runner.exec")).toBe(false);
  });
});
