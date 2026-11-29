import { createControlPlaneJob, type CreateControlPlaneJobInput } from "./jobControlPlaneGateway";
import type { JobRef } from "./jobControlPlaneTypes";
import {
  VERTICAL_DRAMA_CHARACTER_PROMPT_DEADLINE_MS,
  getVerticalDramaStoryDeadlineMs,
  getVerticalDramaStoryExecutionTimeoutMs,
} from "./workerJobDeadlinePolicy";
export { isFeature186HardCutoverEnabled } from "./cloudflareRuntimeTarget";

export const FEATURE_186_CONTRACT_VERSION = "feature-186-v1";

/**
 * TypeScript optional properties are represented as `undefined` in memory,
 * while the canonical job contract is JSON-only. Omit those object
 * properties at the adapter boundary so domain records can be passed through
 * without making every producer hand-build a second payload shape.
 *
 * Arrays intentionally retain undefined elements: an undefined array item is
 * not an optional object property and must still be rejected by the strict
 * canonicalizer. Unsupported values and circular references are also left for
 * the canonicalizer to reject rather than being silently coerced.
 */
export function omitUndefinedJobPayloadProperties(value: unknown): unknown {
  const ancestors = new WeakSet<object>();

  const visit = (current: unknown): unknown => {
    if (current === null || typeof current !== "object") return current;
    if (ancestors.has(current)) return current;

    ancestors.add(current);
    try {
      if (Array.isArray(current)) return current.map(visit);

      const prototype = Object.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) return current;

      const normalized: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(
        current as Record<string, unknown>
      )) {
        if (child !== undefined) {
          // defineProperty keeps JSON keys such as "__proto__" as data
          // properties instead of invoking Object.prototype's setter.
          Object.defineProperty(normalized, key, {
            configurable: true,
            enumerable: true,
            value: visit(child),
            writable: true,
          });
        }
      }
      return normalized;
    } finally {
      ancestors.delete(current);
    }
  };

  return visit(value);
}

/**
 * Bind an existing producer UUID to the canonical worker_jobs row. In the
 * hard-cutover path, dispatch, lifecycle, retry, fencing, and result are all
 * owned by the control plane. Legacy domain projections may still exist only
 * for compatibility callers with the hard cutover flag disabled.
 */
export function buildFeature186VerticalDramaJob(input: {
  jobId: string;
  tenantId: string;
  userId?: number;
  jobType: string;
  executionClass: "short" | "long" | "external" | "cpu";
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  activeDedupeKey?: string;
}): CreateControlPlaneJobInput {
  const storyExecutionTimeoutMs = getVerticalDramaStoryExecutionTimeoutMs(
    input.jobType,
    input.payload,
  );
  const storyDeadlineMs = getVerticalDramaStoryDeadlineMs(input.jobType, input.payload);
  const characterPromptDeadlineMs = input.jobType === "vertical_drama.character_prompt"
    ? VERTICAL_DRAMA_CHARACTER_PROMPT_DEADLINE_MS
    : null;
  const fixedDeadlineMs = storyDeadlineMs ?? characterPromptDeadlineMs;
  return {
    context: {
      tenantId: input.tenantId,
      actorType: input.userId ? "user" : "system",
      ...(input.userId ? { actorId: input.userId } : {}),
      authorizationScope: `feature-186:${input.jobType}`,
      correlationId: `feature-186:${input.jobType}:${input.jobId}`,
      idempotencyKey:
        input.idempotencyKey ?? `feature-186:${input.jobType}:${input.jobId}`,
    },
    definition: {
      contractVersion: FEATURE_186_CONTRACT_VERSION,
      jobType: input.jobType,
      executionClass: input.executionClass,
      input: omitUndefinedJobPayloadProperties(input.payload) as Record<
        string,
        unknown
      >,
      ...(input.activeDedupeKey ? { activeDedupeKey: input.activeDedupeKey } : {}),
      retryPolicy: {
        maxAttempts: 3,
        baseDelayMs: 5_000,
        maxDelayMs: 5 * 60_000,
        jitter: "bounded",
        deadlineMs: fixedDeadlineMs ?? 6 * 60 * 60_000,
        ...(fixedDeadlineMs !== null ? { deadlineMode: "fixed" as const } : {}),
        allowedErrorClasses: ["retryable", "timeout", "unavailable"],
      },
      timeoutPolicy: {
        softTimeoutMs: storyExecutionTimeoutMs === null
          ? 10 * 60_000
          : Math.min(60 * 60_000, storyExecutionTimeoutMs),
        hardTimeoutMs: storyExecutionTimeoutMs ?? 60 * 60_000,
      },
    },
    createOptions: {
      canonicalJobId: input.jobId,
      runtimeType: "node_job_worker",
      // Vertical Drama jobs are provider-backed authoring/generation work.
      // Accept them into the durable canonical queue even when the provider
      // or this tenant has no submission slot yet. Provider scheduling must
      // happen at execution/submission time, never by rejecting this create.
      admissionMode: "durable_queue",
    },
  };
}

export async function createFeature186VerticalDramaJobRef(
  input: Parameters<typeof buildFeature186VerticalDramaJob>[0],
): Promise<JobRef> {
  return createControlPlaneJob(buildFeature186VerticalDramaJob(input));
}

/** Backward-compatible id return for producers that do not need dedupe metadata. */
export async function createFeature186VerticalDramaJob(input: {
  jobId: string;
  tenantId: string;
  userId?: number;
  jobType: string;
  executionClass: "short" | "long" | "external" | "cpu";
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  activeDedupeKey?: string;
}): Promise<string> {
  return (await createFeature186VerticalDramaJobRef(input)).jobId;
}
