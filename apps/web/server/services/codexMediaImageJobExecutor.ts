import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { getDb } from "../db";
import { ensureExternalMediaAssetDurable } from "./durableMediaAssetService";
import { canReadManagedStorageKey } from "./managedStorageAuthorizationService";
import { parseManagedMediaUrl } from "./managedMediaAccessService";
import {
  getCachedPublicAppUrl,
  getCachedRunnerControlPlaneOrigin,
} from "./appRuntimeConfig";
import {
  issueCodexMediaImageGrant,
} from "./codexMediaImageArtifactService";
import { getReadyCodexMediaImageRunner } from "./codexMediaImageRunnerService";
import { dispatchRunnerJobCommand } from "./runnerJobCommandClient";
import { validateRunnerJobCommand } from "./runnerJobCommandContracts";
import type { JobControlPlane } from "./jobControlPlane";
import type { RunnerJobCommand } from "./runnerContracts";
import type { JobExecutorContext } from "./jobExecutor";
import type { LeaseContext } from "./jobControlPlaneTypes";
import type { createJobReporter } from "./jobReporter";

export const CODEX_MEDIA_IMAGE_JOB_TYPE = "codex_media_image_generation";
export const CODEX_MEDIA_IMAGE_CONTRACT_VERSION = "codex-media-image-v1";

type CodexMediaImageInput = {
  contractVersion: typeof CODEX_MEDIA_IMAGE_CONTRACT_VERSION;
  mediaTaskId: string;
};

function parseInput(value: unknown): CodexMediaImageInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("CODEX_MEDIA_IMAGE_JOB_INPUT_INVALID");
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 2 ||
    Object.keys(input).some(key => !["contractVersion", "mediaTaskId"].includes(key)) ||
    input.contractVersion !== CODEX_MEDIA_IMAGE_CONTRACT_VERSION ||
    typeof input.mediaTaskId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.mediaTaskId)
  ) throw new Error("CODEX_MEDIA_IMAGE_JOB_INPUT_INVALID");
  return input as CodexMediaImageInput;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function imageAspectRatio(parameters: Record<string, unknown>): string {
  const raw = String(parameters.aspect_ratio ?? parameters.aspectRatio ?? "1:1").trim().toLowerCase();
  const normalized = raw === "portrait" ? "9:16" : raw === "landscape" ? "16:9" : raw;
  return ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16"].includes(normalized)
    ? normalized
    : "1:1";
}

function referenceStorageKey(value: string): string | null {
  const managedRelative = parseManagedMediaUrl(value);
  if (managedRelative) return managedRelative.key;
  try {
    const parsed = new URL(value);
    const allowedOrigins = new Set([
      new URL(getCachedPublicAppUrl()).origin,
      new URL(getCachedRunnerControlPlaneOrigin()).origin,
    ]);
    if (parsed.search || parsed.hash || parsed.username || parsed.password || !allowedOrigins.has(parsed.origin)) return null;
    return parseManagedMediaUrl(parsed.pathname)?.key ?? null;
  } catch {
    return null;
  }
}

async function loadMediaTask(input: {
  mediaTaskId: string;
  tenantId: string;
  userId: number;
  jobId: string;
}) {
  const db = getDb();
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const rows = await db.execute(sql`
      SELECT id, user_id, tenant_id, media_type, status, model, prompt, parameters,
             task_id, celery_task_id
      FROM media_tasks
      WHERE id = ${input.mediaTaskId}
        AND tenant_id = ${input.tenantId}
        AND user_id = ${input.userId}
      LIMIT 1
    `) as unknown as Array<Record<string, unknown>>;
    const task = rows[0];
    if (!task) throw new Error("CODEX_MEDIA_IMAGE_TASK_NOT_FOUND");
    if (task.status !== "pending") throw new Error("CODEX_MEDIA_IMAGE_TASK_STATE_INVALID");
    if (task.celery_task_id !== input.jobId) {
      await delay(100);
      continue;
    }
    if (task.media_type !== "image" || task.task_id) {
      throw new Error("CODEX_MEDIA_IMAGE_TASK_STATE_INVALID");
    }
    if (task.model !== "codex-cli-image-generation") {
      throw new Error("CODEX_MEDIA_IMAGE_TASK_MODEL_MISMATCH");
    }
    const prompt = typeof task.prompt === "string" ? task.prompt.trim() : "";
    if (!prompt || prompt.length > 8_000) throw new Error("CODEX_MEDIA_IMAGE_PROMPT_INVALID");
    return { prompt, parameters: record(task.parameters) };
  }
  throw new Error("CODEX_MEDIA_IMAGE_JOB_BINDING_NOT_READY");
}

async function buildReferenceImages(input: {
  values: unknown;
  tenantId: string;
  userId: number;
  mediaTaskId: string;
  jobId: string;
  attempt: number;
  runnerId: string;
  runnerSessionId: string;
}) {
  if (input.values === undefined || input.values === null || input.values === "") return [];
  const values = Array.isArray(input.values) ? input.values : [input.values];
  if (values.length > 8) throw new Error("CODEX_MEDIA_IMAGE_TOO_MANY_REFERENCES");
  const result: Array<{ referenceUrl: string; readGrant: string }> = [];
  const stagedReferences = new Map<string, string>();
  const referenceUrl = `${getCachedRunnerControlPlaneOrigin().replace(/\/+$/, "")}/api/runners/media-artifacts/reference`;
  for (const value of values) {
    if (typeof value !== "string") throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_INVALID");
    let storageKey = referenceStorageKey(value);
    if (!storageKey) {
      let externalUrl: URL;
      try {
        externalUrl = new URL(value);
      } catch {
        throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_INVALID");
      }
      if (
        externalUrl.protocol !== "https:" || externalUrl.username ||
        externalUrl.password || externalUrl.hash
      ) throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_INVALID");
      const stagedKey = stagedReferences.get(value);
      if (stagedKey) {
        storageKey = stagedKey;
      } else {
        const durable = await ensureExternalMediaAssetDurable({
          tenantId: input.tenantId,
          userId: input.userId,
          mediaType: "image",
          sourceType: "codex_media_image_reference",
          sourceUrl: value,
          originalUrl: null,
          identity: `${input.mediaTaskId}:${result.length}`,
          maxDownloadBytes: 20 * 1024 * 1024,
          allowedDownloadMimeTypes: ["image/png", "image/jpeg", "image/webp"],
          persistOriginalUrl: false,
        });
        if (durable.copy.fileSize > 20 * 1024 * 1024) {
          throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_TOO_LARGE");
        }
        storageKey = durable.copy.storageKey;
        stagedReferences.set(value, storageKey);
      }
    }
    if (!storageKey) throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_INVALID");
    const allowed = await canReadManagedStorageKey(storageKey, {
      tenantId: input.tenantId,
      userId: input.userId,
    });
    if (!allowed) throw new Error("CODEX_MEDIA_IMAGE_REFERENCE_FORBIDDEN");
    const readGrant = issueCodexMediaImageGrant({
      operation: "reference",
      tenantId: input.tenantId,
      userId: input.userId,
      mediaTaskId: input.mediaTaskId,
      jobId: input.jobId,
      attempt: input.attempt,
      runnerId: input.runnerId,
      runnerSessionId: input.runnerSessionId,
      storageKey,
    });
    result.push({ referenceUrl, readGrant });
  }
  return result;
}

export async function executeCodexMediaImageJob(input: {
  context: JobExecutorContext;
  lease: LeaseContext;
  reporter: Pick<ReturnType<typeof createJobReporter>, "waitForExternal" | "assertActive">;
  controlPlane: Pick<JobControlPlane, "failExternalWait">;
}): Promise<{ deferred: true; output: Record<string, unknown> }> {
  const jobInput = parseInput(input.context.input);
  const tenantId = String(input.context.tenantId ?? "").trim();
  const userId = Number(input.context.requestedByUserId);
  if (!tenantId || !Number.isSafeInteger(userId) || userId <= 0)
    throw new Error("CODEX_MEDIA_IMAGE_ACTOR_REQUIRED");
  const { prompt, parameters } = await loadMediaTask({
    mediaTaskId: jobInput.mediaTaskId,
    tenantId,
    userId,
    jobId: input.context.jobId,
  });
  const requestedCount = Number(parameters.n ?? parameters.numImages ?? 1);
  if (!Number.isSafeInteger(requestedCount) || requestedCount !== 1)
    throw new Error("CODEX_MEDIA_IMAGE_OUTPUT_COUNT_UNSUPPORTED");
  const extraParams = record(parameters.extra_params ?? parameters.extraParams);
  const requestedFormat = String(parameters.output_format ?? extraParams.output_format ?? "png").trim().toLowerCase();
  if (requestedFormat !== "png") throw new Error("CODEX_MEDIA_IMAGE_OUTPUT_FORMAT_UNSUPPORTED");
  const runner = await getReadyCodexMediaImageRunner({ tenantId, userId });
  if (!runner) throw new Error("CODEX_MEDIA_IMAGE_RUNNER_NOT_READY");

  const operationKey = `external-agent:codex-media-image:${input.context.jobId}:${input.context.attempt}`;
  const deadline = new Date(Date.now() + Math.min(input.context.timeoutSeconds * 1000, 30 * 60 * 1000)).toISOString();
  const storageKeyPrefix = `media-jobs/${tenantId}/${userId}/${jobInput.mediaTaskId}/codex-${input.context.jobId}-${input.context.attempt}`;
  const artifactUploadGrant = issueCodexMediaImageGrant({
    operation: "upload",
    tenantId,
    userId,
    mediaTaskId: jobInput.mediaTaskId,
    jobId: input.context.jobId,
    attempt: input.context.attempt,
    runnerId: runner.runnerId,
    runnerSessionId: runner.runnerSessionId,
    storageKeyPrefix,
  });
  const referenceValues = parameters.reference_image_urls ??
    parameters.referenceImageUrls ??
    extraParams.reference_image_urls ??
    extraParams.image_urls ??
    parameters.reference_style_url;
  const referenceImages = await buildReferenceImages({
    values: referenceValues,
    tenantId,
    userId,
    mediaTaskId: jobInput.mediaTaskId,
    jobId: input.context.jobId,
    attempt: input.context.attempt,
    runnerId: runner.runnerId,
    runnerSessionId: runner.runnerSessionId,
  });
  const controlPlaneOrigin = getCachedRunnerControlPlaneOrigin().replace(/\/+$/, "");
  const command: RunnerJobCommand = validateRunnerJobCommand({
    commandId: randomUUID(),
    commandType: "execute",
    contractVersion: "runner-job-v1",
    jobId: input.context.jobId,
    attempt: input.context.attempt,
    leaseId: `lease:${input.lease.jobId}:${input.lease.attemptId}`,
    fencingToken: input.lease.fencingVersion,
    tenantId,
    userId,
    runnerId: runner.runnerId,
    runnerSessionId: runner.runnerSessionId,
    capabilitySnapshotId: runner.capabilitySnapshotId,
    capabilitySnapshotRevision: runner.capabilitySnapshotRevision,
    controlPlaneOrigin,
    executionKind: "external_agent_task",
    adapterId: "codex.v1",
    ...(runner.adapterVersion ? { adapterVersionConstraint: runner.adapterVersion } : {}),
    idempotencyKey: `codex-media-image:${input.context.jobId}:${input.context.attempt}`,
    deadline,
    authorizationGrantRef: runner.authorizationEvidenceRef,
    inputRef: `codex-media-image:${jobInput.mediaTaskId}`,
    payload: {
      mediaImageGeneration: {
        contractVersion: CODEX_MEDIA_IMAGE_CONTRACT_VERSION,
        mediaTaskId: jobInput.mediaTaskId,
        instructionText: prompt,
        aspectRatio: imageAspectRatio(parameters),
        outputFormat: "png",
        referenceImages,
        artifactUploadUrl: `${controlPlaneOrigin}/api/runners/media-artifacts/upload`,
        artifactUploadGrant,
      },
    },
  });
  await input.reporter.assertActive(input.lease);
  await input.reporter.waitForExternal(input.lease, {
    operationKey,
    providerReference: `runner-command:${command.commandId}`,
    resumeAfter: command.deadline,
    metadata: {
      commandId: command.commandId,
      runnerId: command.runnerId,
      runnerSessionId: command.runnerSessionId,
      capabilitySnapshotId: command.capabilitySnapshotId,
      capabilitySnapshotRevision: command.capabilitySnapshotRevision,
      leaseId: command.leaseId,
      fenceVersion: command.fencingToken,
      executionKind: command.executionKind,
      adapterId: command.adapterId,
      idempotencyKey: command.idempotencyKey,
      codexMediaImage: {
        contractVersion: CODEX_MEDIA_IMAGE_CONTRACT_VERSION,
        mediaTaskId: jobInput.mediaTaskId,
        jobId: input.context.jobId,
        storageKeyPrefix,
        attempt: input.context.attempt,
        runnerId: command.runnerId,
        runnerSessionId: command.runnerSessionId,
        userId,
        tenantId,
      },
    },
  });
  try {
    await dispatchRunnerJobCommand(command);
  } catch (error) {
    await input.controlPlane.failExternalWait(
      command.jobId,
      error instanceof Error ? error.message : "RUNNER_COMMAND_DISPATCH_FAILED",
      true,
      new Date(),
      operationKey,
    );
    return { deferred: true, output: { mediaTaskId: jobInput.mediaTaskId, status: "dispatch_failed" } };
  }
  return {
    deferred: true,
    output: {
      mediaTaskId: jobInput.mediaTaskId,
      runnerId: runner.runnerId,
      runnerSessionId: runner.runnerSessionId,
      commandId: command.commandId,
      status: "waiting_for_runner_receipt",
    },
  };
}
