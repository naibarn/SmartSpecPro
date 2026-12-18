import { createHash } from "node:crypto";

export type ProviderClass = "kie_ai" | "wavespeed_ai" | "openrouter";
export type ProviderKind = "llm" | "media";

/** Internal shared guardrails for Codex Subscription turns. These are local
 * admission ceilings, not claims about provider/account quota. */
export type CodexSubscriptionAdmissionLimits = {
  windowSeconds: number;
  maxTokensPerWindow: number;
  maxConcurrentTurnsPerUser: number;
  maxOutputTokensPerTurn: number;
};

function boundedIntegerEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name}_INVALID`);
  }
  return value;
}

export function getCodexSubscriptionAdmissionLimits(): CodexSubscriptionAdmissionLimits {
  return {
    windowSeconds: boundedIntegerEnv("SPEC224_CODEX_TOKEN_WINDOW_SECONDS", 3_600, 60, 86_400),
    maxTokensPerWindow: boundedIntegerEnv("SPEC224_CODEX_MAX_TOKENS_PER_WINDOW", 500_000, 1, 2_000_000_000),
    maxConcurrentTurnsPerUser: boundedIntegerEnv("SPEC224_CODEX_MAX_CONCURRENT_TURNS_PER_USER", 2, 1, 32),
    maxOutputTokensPerTurn: boundedIntegerEnv("SPEC224_CODEX_MAX_OUTPUT_TOKENS_PER_TURN", 8_192, 1, 131_072),
  };
}

export type ProviderSchedulerLimits = {
  submissionWindowSeconds: number;
  submissionWindowMax: number;
  dailyWindowSeconds?: number;
  dailyWindowMax?: number;
  providerMaxConcurrent: number;
  userMaxConcurrent: number;
  pollMinDelayMs: number;
  pollMaxDelayMs: number;
  providerDeadlineMs: number;
  fairnessCooldownMs: number;
};

export type ProviderSchedulerAdminSettings = {
  kie_ai: {
    submissionWindowMax: number;
    providerMaxConcurrent: number;
    userMaxConcurrent: number;
  };
  openrouter: {
    submissionWindowMax: number;
    dailyWindowMax: number;
    providerMaxConcurrent: number;
    userMaxConcurrent: number;
  };
};

export const DEFAULT_PROVIDER_SCHEDULER_ADMIN_SETTINGS: ProviderSchedulerAdminSettings = {
  kie_ai: { submissionWindowMax: 16, providerMaxConcurrent: 50, userMaxConcurrent: 8 },
  openrouter: { submissionWindowMax: 18, dailyWindowMax: 1_000, providerMaxConcurrent: 10, userMaxConcurrent: 5 },
};

let providerSchedulerAdminSettings = DEFAULT_PROVIDER_SCHEDULER_ADMIN_SETTINGS;

export function validateProviderSchedulerAdminSettings(value: unknown): ProviderSchedulerAdminSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("PROVIDER_SCHEDULER_SETTINGS_INVALID");
  }
  const candidate = value as Partial<ProviderSchedulerAdminSettings>;
  const kie = candidate.kie_ai;
  const openrouter = candidate.openrouter;
  if (!kie || !openrouter) throw new Error("PROVIDER_SCHEDULER_SETTINGS_INVALID");
  const bounded = (current: unknown, min: number, max: number): current is number =>
    typeof current === "number" && Number.isSafeInteger(current) && current >= min && current <= max;
  if (!bounded(kie.submissionWindowMax, 1, 16) ||
      !bounded(kie.providerMaxConcurrent, 1, 100) ||
      !bounded(kie.userMaxConcurrent, 1, 32) ||
      kie.userMaxConcurrent > kie.providerMaxConcurrent ||
      !bounded(openrouter.submissionWindowMax, 1, 18) ||
      !bounded(openrouter.dailyWindowMax, 1, 1_000) ||
      !bounded(openrouter.providerMaxConcurrent, 1, 10) ||
      !bounded(openrouter.userMaxConcurrent, 1, 10) ||
      openrouter.userMaxConcurrent > openrouter.providerMaxConcurrent) {
    throw new Error("PROVIDER_SCHEDULER_SETTINGS_OUT_OF_RANGE");
  }
  return {
    kie_ai: { ...kie },
    openrouter: { ...openrouter },
  };
}

export function setProviderSchedulerAdminSettings(value: unknown): ProviderSchedulerAdminSettings {
  providerSchedulerAdminSettings = validateProviderSchedulerAdminSettings(value);
  return providerSchedulerAdminSettings;
}

export function getProviderSchedulerAdminSettings(): ProviderSchedulerAdminSettings {
  return {
    kie_ai: { ...providerSchedulerAdminSettings.kie_ai },
    openrouter: { ...providerSchedulerAdminSettings.openrouter },
  };
}

const LIMITS: Record<ProviderClass, ProviderSchedulerLimits> = {
  kie_ai: {
    submissionWindowSeconds: 10,
    submissionWindowMax: 16,
    providerMaxConcurrent: 50,
    userMaxConcurrent: 8,
    pollMinDelayMs: 5_000,
    pollMaxDelayMs: 30_000,
    providerDeadlineMs: 2 * 60 * 60_000,
    fairnessCooldownMs: 15_000,
  },
  wavespeed_ai: {
    submissionWindowSeconds: 60,
    submissionWindowMax: 5,
    providerMaxConcurrent: 2,
    userMaxConcurrent: 3,
    pollMinDelayMs: 5_000,
    pollMaxDelayMs: 30_000,
    providerDeadlineMs: 2 * 60 * 60_000,
    fairnessCooldownMs: 15_000,
  },
  openrouter: {
    submissionWindowSeconds: 60,
    submissionWindowMax: 18,
    dailyWindowSeconds: 24 * 60 * 60,
    dailyWindowMax: 1_000,
    providerMaxConcurrent: 10,
    userMaxConcurrent: 5,
    pollMinDelayMs: 2_000,
    pollMaxDelayMs: 15_000,
    providerDeadlineMs: 30 * 60_000,
    fairnessCooldownMs: 15_000,
  },
};

export function normalizeProviderClass(provider: string): ProviderClass | null {
  const normalized = provider.trim().toLowerCase().replace(/[.\-]/g, "_");
  if (normalized === "kie" || normalized === "kieai") return "kie_ai";
  if (normalized === "wavespeed" || normalized === "wavespeedai") return "wavespeed_ai";
  if (normalized === "open_router") return "openrouter";
  return normalized in LIMITS ? normalized as ProviderClass : null;
}

export function getProviderSchedulerLimits(
  provider: string,
  overrides?: Partial<ProviderSchedulerLimits>,
): ProviderSchedulerLimits | null {
  const providerClass = normalizeProviderClass(provider);
  if (!providerClass) return null;
  const base = LIMITS[providerClass];
  const configured = providerSchedulerAdminSettings[providerClass as "kie_ai" | "openrouter"];
  return {
    ...base,
    ...(configured ?? {}),
    ...overrides,
    fairnessCooldownMs: Math.min(
      15_000,
      Math.max(0, overrides?.fairnessCooldownMs ?? base.fairnessCooldownMs),
    ),
  };
}

export function deriveServerUserKey(tenantId: string, userId: number | string): string {
  return createHash("sha256")
    .update(`${tenantId.trim()}\0${String(userId).trim()}`, "utf8")
    .digest("hex");
}

export function deriveProviderOperationKey(input: {
  jobId: string;
  businessAttempt: number;
  provider: string;
  logicalOperation: string;
}): string {
  const provider = normalizeProviderClass(input.provider) ?? input.provider.trim().toLowerCase();
  const material = `${provider}\0${input.jobId}\0${input.businessAttempt}\0${input.logicalOperation}`;
  return `feature-186:${createHash("sha256").update(material, "utf8").digest("hex")}`;
}

export type PollScheduleInput = {
  provider: string;
  pollAttempt: number;
  now?: Date;
  retryAfterMs?: number;
  providerDeadlineAt?: Date;
};

export function computeNextPollAt(input: PollScheduleInput): Date | null {
  const limits = getProviderSchedulerLimits(input.provider);
  if (!limits) return null;
  const now = input.now ?? new Date();
  const attempt = Math.max(0, Math.trunc(input.pollAttempt));
  const exponential = Math.min(
    limits.pollMaxDelayMs,
    limits.pollMinDelayMs * 2 ** Math.min(attempt, 8),
  );
  const delayMs = Math.min(
    limits.pollMaxDelayMs,
    Math.max(limits.pollMinDelayMs, input.retryAfterMs ?? exponential),
  );
  const next = new Date(now.getTime() + delayMs);
  if (input.providerDeadlineAt && next > input.providerDeadlineAt) return input.providerDeadlineAt;
  return next;
}

export type FairnessCandidate = {
  jobId: string;
  userKey: string;
  eligibleAt: Date;
  lastServedAt?: Date | null;
  priority: number;
  createdAt: Date;
};

export type FairnessSelection<T extends FairnessCandidate = FairnessCandidate> = {
  selected: T[];
  sameUserFallbackUsed: boolean;
};

/**
 * Deterministic fair selection for a single provider pool. SQL callers should
 * apply the same ordering while locking rows; this pure function is the
 * contract test and avoids hiding fairness in process memory.
 */
export function selectFairProviderCandidates<T extends FairnessCandidate>(input: {
  candidates: T[];
  now?: Date;
  capacity: number;
  competitorExists: boolean;
  lastSelectedUserKey?: string;
  fairnessCooldownMs?: number;
}): FairnessSelection<T> {
  const now = input.now ?? new Date();
  const capacity = Math.max(0, Math.trunc(input.capacity));
  const eligible = input.candidates
    .filter(candidate => candidate.eligibleAt <= now)
    .sort((a, b) =>
      a.eligibleAt.getTime() - b.eligibleAt.getTime()
      || (a.lastServedAt?.getTime() ?? 0) - (b.lastServedAt?.getTime() ?? 0)
      || b.priority - a.priority
      || a.createdAt.getTime() - b.createdAt.getTime()
      || a.jobId.localeCompare(b.jobId),
    );
  if (capacity === 0 || eligible.length === 0) return { selected: [], sameUserFallbackUsed: false };

  const selected: T[] = [];
  const usedUsers = new Set<string>();
  const cooldownMs = Math.min(15_000, Math.max(0, input.fairnessCooldownMs ?? 15_000));
  const preferred = input.lastSelectedUserKey;
  const competitor = eligible.find(candidate => candidate.userKey !== preferred);
  const first = competitor ?? eligible[0];
  selected.push(first);
  usedUsers.add(first.userKey);

  for (const candidate of eligible) {
    if (selected.length >= capacity) break;
    if (candidate.userKey !== first.userKey) {
      selected.push(candidate);
      usedUsers.add(candidate.userKey);
    }
  }

  const sameUserFallbackUsed = Boolean(
    !input.competitorExists
    && selected.length < capacity
    && usedUsers.size === 1
    && first.userKey === preferred,
  );
  // `cooldownMs` is intentionally clamped above and returned through the
  // caller's persisted fairnessEligibleAt calculation. Keeping the variable
  // here documents that the 15s cap is part of selection policy.
  void cooldownMs;
  return { selected, sameUserFallbackUsed };
}

export function nextFairnessEligibleAt(now = new Date(), cooldownMs = 15_000): Date {
  return new Date(now.getTime() + Math.min(15_000, Math.max(0, cooldownMs)));
}

export function isProviderPollDue(nextPollAt: Date | null | undefined, now = new Date()): boolean {
  return Boolean(nextPollAt && nextPollAt.getTime() <= now.getTime());
}
