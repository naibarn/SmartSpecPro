/**
 * Chat tRPC Router
 * Handles conversations, messages, memory, and skill preferences
 */

import crypto from "crypto";
import { z } from "zod";
import { router, protectedProcedure } from "../_core/trpc";
import {
  createConversation,
  createPersonalConversation,
  getConversations,
  getConversationById,
  getPersonalConversation,
  updateConversation,
  deleteConversation,
  restoreConversation,
  permanentlyDeleteConversation,
  emptyTrash,
  deleteEmptyConversations,
  getConversationCount,
  createMessage,
  getMessages,
  getRecentMessages,
  getMessageById,
  updateMessage,
  deleteMessage,
  updateConversationCredits,
  getSummaries,
  getEntityMemories,
  upsertEntityMemory,
  deleteEntityMemory,
  getSkillPreferences,
  updateSkillPreference,
  buildChatContext,
  PERSONAL_PROJECT_ID,
} from "../services/chatService";
import {
  readStoredChatModelSelectionState,
  writeStoredChatModelSelectionState,
} from "../services/chatModelSelection";
import {
  hasEnoughCredits,
  calculateCreditsForLLM,
} from "../services/creditService";
import { TRPCError } from "@trpc/server";
import {
  getAvailableSkills,
  getSkillById,
  getSkillByIdOrType,
  getDefaultEnabledSkills,
  syncSingleSkillIfChanged,
} from "../services/skillRegistry";
import {
  detectSkill,
  extractSkillParams,
  getSkillDetectionSummary,
} from "../services/skillDetector";
import { getSlashCommands as _getSlashCommands } from "../services/userSkillService";
import {
  executeSkill,
  startSkillTask,
  startPythonSkillTask,
  estimateSkillCost,
  canAutoExecute,
  type SkillExecutionResult,
} from "../services/skillExecutor";
import {
  parseSkillCreateAction,
  type SkillCreateAction,
} from "../services/skillActionContract";
import { signBearerToken } from "../_core/tokens";
import {
  skillDetectionLimiter,
  skillExecutionLimiter,
} from "../services/rateLimiter";
import { debugLog, debugError } from "../_core/logger";
import {
  ENABLE_FUNNEL_TRACKING,
  trackFirstConversation,
} from "../services/funnelMilestones";
import { getDb } from "../db";
import {
  skills as skillsTable,
  userSkillVisibility,
  conversations,
  skillPermissions,
  groupMembers,
  workerJobs,
} from "../../drizzle/schema";
import { eq, and, like } from "drizzle-orm";
import { checkRateLimit } from "../middleware/distributedRateLimit";
import { auditLogger } from "../services/auditLogger";
import { checkAbuseGuard, hashPrompt } from "../services/abuseGuard";
import { resolveSkillExecutionPolicy } from "../services/skillExecutionPolicy";
import {
  runPlanner,
  recordStepAttempt,
} from "../services/taskPlannerMiddleware";
import {
  classifyArtifactIntent,
  selectExecutionRoute,
} from "../services/artifactRouter";
import { updateTaskRunArtifact } from "../services/taskRunStore";
import type { UnifiedExecutionRequest } from "../services/executors/types";
import { getAppRuntimeConfig } from "../services/appRuntimeConfig";
import { getTenantFeatureFlags } from "../services/tenantFeatureFlagService";
import {
  normalizeSkillRevenuePricing,
  settleSkillRun,
} from "../services/skillRevenueBilling";
import { clientMessageRuntimeMetadataInputSchema } from "../services/localAiRuntimeMetadata";
import { resolveEffectiveLocalSkillExecutionPolicy } from "../services/localAiSkillPolicy";
import { getRequesterLocalAiSurfaceContext } from "../services/localAiUserContext";
import { readLocalAiConversationOverride } from "../../shared/localAiConversationSettings";
import {
  LOCAL_AI_EXECUTION_MODES,
  LOCAL_AI_VOICE_INPUT_MODES,
  resolveConversationLocalAiMode,
  resolveExplicitChatSessionLocalAiMode,
} from "@smartspec/local-ai-core";
import {
  buildContextStateMessages,
  buildChatExecutionContextPack,
  extractContextHintsFromDynamicParams,
  mergeContextStateHints,
  type ContextStateHints,
} from "../services/contextEngineAdapter";
import { executeChatRuntimeTurn } from "../services/agentRuntime/chatRuntimeOrchestrator";
import { recordContextEngineMetric } from "../services/monitoringService";
import {
  assertConversationThreadScope,
  createConversationThread,
  listRecentConversationThreads,
  listConversationThreads,
  listVisibleConversationProjectTitles,
  touchConversationThread,
  ConversationThreadError,
} from "../services/conversationThreadService";
import {
  getModelsByTypeAsync,
  mapToApiModelId,
} from "../services/modelRegistry";
import {
  buildSmartCharacterLlmPrompt,
  validateSmartCharacterPromptOutput,
} from "../services/smartCharacterPromptOutput";
import { resolveExternalMediaReferenceUrls } from "../services/mediaGenerationService";
import type { UnifiedExecutionResult } from "../services/executors/types";
import { presentCustomerError } from "../../shared/projectIdentityPresentation";

function chatTenantId(ctx: { tenantId?: string | null; user: { currentTenantId?: number | null } }): string {
  return ctx.tenantId ?? String(ctx.user.currentTenantId ?? "default");
}

function mapConversationThreadError(error: unknown): never {
  if (error instanceof ConversationThreadError) {
    throw new TRPCError({
      code: error.code === "THREAD_SCOPE_MISMATCH" ? "FORBIDDEN"
        : error.code === "THREAD_IDEMPOTENCY_CONFLICT" ? "CONFLICT"
          : error.code === "THREAD_CURSOR_INVALID" || error.code === "THREAD_CURSOR_EXPIRED" ? "PRECONDITION_FAILED"
            : "NOT_FOUND",
      message: error.code,
    });
  }
  throw error;
}

type SmartCharacterPromptValidation = ReturnType<
  typeof validateSmartCharacterPromptOutput
>;

function extractUnifiedTextContent(
  result: UnifiedExecutionResult["result"],
): string | null {
  if (result.type !== "text" || !("content" in result)) return null;
  return typeof result.content === "string" ? result.content : null;
}

function extractInvalidSmartCharacterPromptReason(
  validation: SmartCharacterPromptValidation | null,
): string | null {
  if (!validation || validation.ok !== false || !("reason" in validation)) {
    return null;
  }
  return typeof validation.reason === "string" ? validation.reason : null;
}

function extractValidSmartCharacterPromptContent(
  validation: SmartCharacterPromptValidation | null,
): string | null {
  if (!validation || validation.ok !== true || !("content" in validation)) {
    return null;
  }
  return typeof validation.content === "string" ? validation.content : null;
}

function toUnknownRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

function parseExecutionPolicyRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return toUnknownRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return toUnknownRecord(value);
}

const localSkillPlatformSchema = z.enum(["web", "tauri"]).default("web");
const localSkillOriginSchema = z
  .enum([
    "chat",
    "team_room",
    "team_run",
    "public_api",
    "scheduler",
    "channel_bridge",
  ])
  .default("chat");
const localSkillRequestedRouteSchema = z
  .enum(["cloud", "cloud_fallback", "local"])
  .default("cloud");

function normalizeMediaModelIntentText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_/.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function inferMediaModelFromIntentText(
  text: string | undefined,
  type: "image" | "video" | "audio"
): Promise<string | undefined> {
  const normalizedText = normalizeMediaModelIntentText(text ?? "");
  if (!normalizedText) return undefined;

  const models = await getModelsByTypeAsync(type).catch(() => []);
  const candidates = models
    .flatMap(model => {
      const aliases = Array.isArray(model.aliases) ? model.aliases : [];
      return [model.id, model.name, ...aliases].map(candidate => ({
        id: model.id,
        normalized: normalizeMediaModelIntentText(candidate),
      }));
    })
    .filter(candidate => candidate.normalized.length > 0)
    .sort((a, b) => b.normalized.length - a.normalized.length);

  const match = candidates.find(candidate =>
    normalizedText.includes(candidate.normalized)
  );
  return match?.id ? mapToApiModelId(match.id) : undefined;
}

const CHAT_IMAGE_ASPECT_RATIO_VALUES = new Set([
  "1:1",
  "4:5",
  "5:4",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
]);

function normalizeChatImageAspectRatio(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.replace(/\s+/g, "");
  return CHAT_IMAGE_ASPECT_RATIO_VALUES.has(normalized)
    ? normalized
    : undefined;
}

function inferImageAspectRatioFromText(
  text: string | undefined
): string | undefined {
  if (!text) return undefined;
  const labeledMatch = text.match(
    /(?:สัดส่วนภาพ|อัตราส่วนภาพ|image\s*ratio|aspect\s*ratio|ratio)\s*[:：]?\s*(\d{1,2}\s*:\s*\d{1,2})/i
  );
  const labeledRatio = normalizeChatImageAspectRatio(labeledMatch?.[1]);
  if (labeledRatio) return labeledRatio;

  const compactMatch = text.match(/\b(\d{1,2}\s*:\s*\d{1,2})\b/);
  const compactRatio = normalizeChatImageAspectRatio(compactMatch?.[1]);
  if (compactRatio) return compactRatio;

  if (/(?:แนวตั้ง|portrait)/i.test(text)) return "9:16";
  if (/(?:แนวนอน|landscape)/i.test(text)) return "16:9";
  return undefined;
}

// ── Security: forbidden patterns in LLM-generated skillContent ───────────────
const ISC_FORBIDDEN_PATTERNS = [
  /\bSELECT\b.*\bFROM\b/i, // SQL queries
  /\bINSERT INTO\b|\bDROP TABLE\b/i, // destructive SQL
  /open\s*\(|readFile|writeFile/, // file access
  /process\.env|os\.environ/, // env access
  /eval\s*\(|exec\s*\(/, // code execution
  /import\s+os|import\s+subprocess/, // dangerous Python imports
  /require\s*\(['"](fs|child_process|path)['"]\)/, // dangerous Node imports
];

function _validateSkillContent(content: string): string | null {
  if (content.length > 50_000)
    return "skillContent too long (max 50 000 chars)";
  for (const pat of ISC_FORBIDDEN_PATTERNS) {
    if (pat.test(content)) {
      return `skillContent contains forbidden pattern: ${pat.source}`;
    }
  }
  return null; // ok
}

/**
 * Handle the `create_skill` action returned by the ISC Python skill.
 * - Rate limit: 3/hour, 10/day, 5/10 min burst
 * - Dedup: no duplicate slug per user
 * - Security: validate skillContent against forbidden patterns
 * - Storage: insert into skills + userSkillVisibility (private to creator)
 */
async function handleIscCreateSkill(
  action: SkillCreateAction,
  userId: number
): Promise<{ ok: true; skillId: number } | { ok: false; reason: string }> {
  // 1. Rate limiting (hourly / daily / burst)
  const [hourly, daily, burst] = await Promise.all([
    checkRateLimit(`isc_create:${userId}`, 3, 3_600),
    checkRateLimit(`isc_create_daily:${userId}`, 10, 86_400),
    checkRateLimit(`isc_create_burst:${userId}`, 5, 600),
  ]);
  if (!hourly.allowed)
    return { ok: false, reason: "Rate limit: max 3 skills per hour" };
  if (!daily.allowed)
    return { ok: false, reason: "Rate limit: max 10 skills per day" };
  if (!burst.allowed)
    return {
      ok: false,
      reason: "Rate limit: too many skills created in 10 minutes",
    };

  // 2. Security validation
  const secErr = _validateSkillContent(action.skillContent);
  if (secErr) return { ok: false, reason: `Security check failed: ${secErr}` };

  // Force safe values regardless of what ISC generated
  const safeSlug = action.slug.replace(/[^a-z0-9-]/g, "-").slice(0, 80);

  const db = await getDb();
  if (!db) {
    return { ok: false, reason: "Database not available" };
  }

  // 3. Deduplication with auto-rename: find all existing slugs that start with
  //    this base slug so we can pick the next available suffix (-2, -3, …).
  const existingRows = await db
    .select({ slug: skillsTable.slug })
    .from(skillsTable)
    .where(
      and(
        like(skillsTable.slug, `${safeSlug}%`),
        eq(skillsTable.createdBy, userId)
      )
    );

  const slugSet = new Set(existingRows.map(r => r.slug));

  let finalSlug = safeSlug;
  let finalName = action.name.slice(0, 255);

  if (slugSet.has(safeSlug)) {
    let counter = 2;
    let found = false;
    while (counter <= 99) {
      const candidate = `${safeSlug.slice(0, 77)}-${counter}`;
      if (!slugSet.has(candidate)) {
        finalSlug = candidate;
        finalName = `${action.name.slice(0, 250)} (${counter})`;
        found = true;
        break;
      }
      counter++;
    }
    if (!found) {
      return {
        ok: false,
        reason: `Too many skills with the name '${safeSlug}' — please delete some before creating more.`,
      };
    }
    console.log(
      `[ISC] Slug '${safeSlug}' already exists for user ${userId} — using '${finalSlug}' instead`
    );
  }

  // 4. Insert skill (user-private: visibleByDefault=false, enabledByDefault=false)
  const [newSkill] = await db
    .insert(skillsTable)
    .values({
      slug: finalSlug,
      name: finalName,
      description: action.description.slice(0, 1000),
      skillContent: action.skillContent,
      systemPrompt: action.skillContent,
      executionMode: "llm-only", // ALWAYS — no code execution
      importSource: "isc-user",
      createdBy: userId,
      isEnabled: true,
      enabledByDefault: false, // not in global defaults
      visibleByDefault: false, // not in lazy-init for other users
      isAutoTrigger: false,
      triggerPatterns: action.triggerPatterns ?? [],
      category: "other" as any,
      priority: 30,
    })
    .returning({ id: skillsTable.id });

  // 5. Grant visibility to the creating user only
  await db
    .insert(userSkillVisibility)
    .values({
      userId,
      skillId: newSkill.id,
      visible: true,
      autoTriggerEnabled: false, // user must invoke explicitly
    })
    .onConflictDoNothing();

  console.log(
    `[ISC] Created private skill '${finalSlug}' (id=${newSkill.id}) for user ${userId}`
  );
  return { ok: true, skillId: newSkill.id };
}

// Helper to create secure token for skill execution
function createSkillToken(userId: number, tenantId?: string | null): string {
  return signBearerToken(
    {
      sub: String(userId),
      ...(tenantId ? { tenantId } : {}),
      type: "access", // Required by Python backend for token validation
      scopes: ["skill:execute"],
      jti: `skill_${Date.now()}_${crypto.randomBytes(12).toString("hex")}`,
    },
    "15m"
  );
}

function stringifyChatContent(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(stringifyChatContent).filter(Boolean).join("\n");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["content", "text", "body", "value", "summary"]) {
      const raw = record[key];
      if (typeof raw === "string" && raw.trim()) {
        return raw.trim();
      }
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function buildChatSkillContextState(input: {
  conversationId: number | null;
  conversationTitle?: string | null;
  conversationModel?: string | null;
  activePersonaId?: string | null;
  skillName: string;
  activeNoteContent: string;
  recentMessages: Array<{
    role: "user" | "assistant" | "system";
    content: unknown;
    createdAt?: Date | string;
  }>;
  summaries: Array<{
    summary: string;
    createdAt?: Date | string;
    updatedAt?: Date | string;
  }>;
}): ContextStateHints {
  const conversationScope =
    input.conversationId != null
      ? `conversation:${input.conversationId}`
      : "conversation:unknown";
  const recentMessages = input.recentMessages
    .filter(message => message.role !== "system")
    .slice(-4)
    .map((message, index) => ({
      title: `${message.role === "assistant" ? "Assistant" : "User"} note ${index + 1}`,
      content: stringifyChatContent(message.content),
      source: conversationScope,
      freshness: "recent" as const,
      trust:
        message.role === "assistant"
          ? ("derived" as const)
          : ("trusted" as const),
    }))
    .filter(block => block.content.trim().length > 0);

  const latestSummary = [...input.summaries]
    .reverse()
    .find(
      summary =>
        typeof summary.summary === "string" && summary.summary.trim().length > 0
    );

  const recentAssistant = [...input.recentMessages]
    .reverse()
    .find(
      message =>
        message.role === "assistant" &&
        stringifyChatContent(message.content).trim().length > 0
    );

  const workingSummaryText =
    latestSummary?.summary?.trim() ||
    stringifyChatContent(recentAssistant?.content);

  const projectStateParts = [
    input.conversationTitle
      ? `Conversation title: ${input.conversationTitle}`
      : null,
    input.conversationModel
      ? `Conversation model: ${input.conversationModel}`
      : null,
    input.activePersonaId ? `Active persona: ${input.activePersonaId}` : null,
    `Skill: ${input.skillName}`,
    `Current room: chat`,
  ].filter((part): part is string => Boolean(part));

  return {
    sessionState: {
      title: "Session state",
      content: [
        `Conversation: ${conversationScope}`,
        input.conversationTitle ? `Title: ${input.conversationTitle}` : null,
        input.conversationModel ? `Model: ${input.conversationModel}` : null,
        input.activePersonaId ? `Persona: ${input.activePersonaId}` : null,
        `Skill: ${input.skillName}`,
        `Surface: chat`,
      ]
        .filter((part): part is string => Boolean(part))
        .join("\n"),
      source: "chat.executeSkill",
      trust: "trusted",
      freshness: "fresh",
    },
    activeNote: {
      title: "Current request",
      content: input.activeNoteContent.trim(),
      source: "chat.executeSkill",
      trust: "trusted",
      freshness: "fresh",
    },
    recentNotes: recentMessages,
    projectState: {
      title: "Conversation state",
      content: projectStateParts.join("\n"),
      source: conversationScope,
      trust: "trusted",
      freshness: "recent",
    },
    ...(workingSummaryText
      ? {
          workingSummary: {
            title: "Working summary",
            content: workingSummaryText,
            source: conversationScope,
            trust: "derived",
            freshness: "recent",
          },
        }
      : {}),
  };
}

// ==================== Zod Schemas ====================

const messageRoleSchema = z.enum(["user", "assistant", "system"]);

const attachmentSchema = z.object({
  type: z.enum(["image", "file", "audio", "video"]),
  // Allow both full URLs (http/https) and relative paths (/uploads/... or /api/storage/files/...)
  url: z
    .string()
    .refine(
      val =>
        val.startsWith("http://") ||
        val.startsWith("https://") ||
        val.startsWith("/uploads/") ||
        val.startsWith("/api/storage/files/"),
      {
        message:
          "URL must be a valid http/https URL or a relative /uploads/ or /api/storage/files/ path",
      }
    ),
  key: z.string().optional(),
  name: z.string().optional(),
  size: z.number().optional(),
  mimeType: z.string().optional(),
  thumbnail: z.string().optional(),
});

const artifactSchema = z.object({
  id: z.string(),
  type: z.enum([
    "code",
    "markdown",
    "image",
    "video",
    "pdf",
    "file",
    "slideshow",
    "chart",
    "table",
    "mermaid",
    "svg",
    "react",
    "html",
  ]),
  title: z.string().optional(),
  content: z.union([z.string(), z.array(z.string())]),
  language: z.string().optional(),
  metadata: z.record(z.any()).optional(),
});

// Skill execution parameter validation
const skillAspectRatioSchema = z.enum(["1:1", "16:9", "9:16", "4:3", "3:4"]);
const skillVoiceSchema = z.enum([
  "alloy",
  "echo",
  "fable",
  "onyx",
  "nova",
  "shimmer",
]);
const skillQualitySchema = z.enum(["low", "medium", "high"]);
const skillStyleSchema = z.string().max(50); // Accept any style value (cinematic, realistic, artistic, etc.)
const localAiExecutionModeSchema = z.enum(LOCAL_AI_EXECUTION_MODES);
const localAiVoiceInputModeSchema = z.enum(LOCAL_AI_VOICE_INPUT_MODES);
const localAiConversationOverrideSchema = z
  .object({
    enabled: z.boolean().optional(),
    mode: localAiExecutionModeSchema.optional(),
    preferredProfileId: z.string().max(120).nullable().optional(),
    disableForConversation: z.boolean().optional(),
    voiceInputMode: localAiVoiceInputModeSchema.optional(),
    updatedAt: z.string().max(64).nullable().optional(),
  })
  .nullable()
  .optional();

const skillSettingsSchema = z.object({
  autoDetect: z.boolean().default(true),
  enabledSkills: z.array(z.string()).default([]),
  detectionMode: z.enum(["ask", "auto", "explicit"]).default("auto"),
  llmSelection: z
    .object({
      mode: z.enum(["explicit", "auto-global", "auto-provider"]),
      modelId: z.string().max(100).nullable().optional(),
      providerId: z.number().int().positive().nullable().optional(),
      providerName: z.string().max(120).nullable().optional(),
      lastResolvedModelId: z.string().max(100).nullable().optional(),
      lastResolvedProviderId: z.number().int().positive().nullable().optional(),
      lastResolvedProviderName: z.string().max(120).nullable().optional(),
      lastResolvedRouteFamily: z
        .enum(["chat-completions", "messages", "responses", "unknown"])
        .nullable()
        .optional(),
      updatedAt: z.string().max(64).nullable().optional(),
    })
    .optional(),
  localAiConversation: localAiConversationOverrideSchema,
});

const chatModelSelectionSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("explicit"),
    modelId: z.string().min(1).max(100),
    providerId: z.number().int().positive().nullable().optional(),
    providerName: z.string().max(120).nullable().optional(),
  }),
  z.object({
    mode: z.literal("auto-global"),
  }),
  z.object({
    mode: z.literal("auto-provider"),
    providerId: z.number().int().positive(),
    providerName: z.string().max(120).nullable().optional(),
  }),
]);

async function assertChatAutoModelSelectionEnabled(
  tenantId: string,
  modelSelection: z.infer<typeof chatModelSelectionSchema> | null | undefined
): Promise<void> {
  if (!modelSelection || modelSelection.mode === "explicit") {
    return;
  }

  const flags = await getTenantFeatureFlags(tenantId);
  if (!flags.chatAutoModelSelection) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Chat auto model selection is not enabled for this tenant",
    });
  }
}

function assertNoClientManagedLlmSelectionPayload(
  skillSettings: z.infer<typeof skillSettingsSchema> | undefined
): void {
  if (!skillSettings) {
    return;
  }

  if (readStoredChatModelSelectionState(skillSettings)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "skillSettings.llmSelection must not be sent by clients; use modelSelection instead",
    });
  }
}

const entityTypeSchema = z.enum(["user", "project", "preference", "technical"]);
type MessageAttachment = z.infer<typeof attachmentSchema>;

// ==================== Validation Helpers ====================

/**
 * Validate dynamic parameters from skill forms
 * - Type checking for known field types
 * - XSS prevention for string fields
 * - URL validation for image uploads
 */
function validateDynamicParams(
  params: Record<string, any>,
  skill: { configJson?: Record<string, any> | null }
): string[] {
  const errors: string[] = [];

  // Get expected params from skill config
  const configJson = skill.configJson || {};
  const expectedParams = configJson.inputFields || [];
  if (!Array.isArray(expectedParams) || expectedParams.length === 0) {
    return errors;
  }

  // Validate each parameter
  for (const [key, value] of Object.entries(params)) {
    const fieldDef = expectedParams.find((f: any) => f.id === key);

    if (!fieldDef) {
      // Unknown parameter - log but don't block (for backward compatibility)
      console.warn(`[executeSkill] Unknown parameter: ${key} for skill`);
      continue;
    }

    // Type validation
    switch (fieldDef.type) {
      case "number":
        if (typeof value !== "number") {
          errors.push(`${key} must be a number`);
        }
        break;
      case "boolean":
        if (typeof value !== "boolean") {
          errors.push(`${key} must be a boolean`);
        }
        break;
      case "text":
      case "textarea":
        if (typeof value !== "string") {
          errors.push(`${key} must be a string`);
        } else {
          // XSS prevention
          if (/<script|javascript:|on\w+\s*=/i.test(value)) {
            errors.push(`${key} contains invalid characters`);
          }
          // Max length check
          if (fieldDef.maxLength && value.length > fieldDef.maxLength) {
            errors.push(
              `${key} exceeds maximum length of ${fieldDef.maxLength}`
            );
          }
        }
        break;
      case "select":
        // Validate option exists
        const validOptions = (fieldDef.options || []).map((o: any) => o.value);
        if (validOptions.length > 0 && !validOptions.includes(value)) {
          errors.push(`${key} has invalid value`);
        }
        break;
      case "imageUpload":
      case "images":
        // Validate URLs
        if (Array.isArray(value)) {
          for (const url of value) {
            if (!isValidUploadUrl(url)) {
              errors.push(`${key} contains invalid URL: ${url}`);
            }
          }
        } else if (typeof value === "string" && !isValidUploadUrl(value)) {
          errors.push(`${key} has invalid URL`);
        }
        break;
    }
  }

  return errors;
}

/**
 * Validate image input URLs
 * - Allow relative URLs (/uploads/...)
 * - Allow public http/https URLs
 * - Allow data:image/*;base64,... URIs
 * - Reject dangerous protocols like javascript: and non-image data: URLs
 */
function isValidUploadUrl(url: string): boolean {
  if (!url || typeof url !== "string") return false;

  // Reject dangerous protocols
  if (/^(javascript|vbscript):/i.test(url)) {
    return false;
  }

  if (/^data:/i.test(url)) {
    return /^data:image\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/=\s]+$/i.test(url);
  }

  // Allow relative URLs
  if (url.startsWith("/uploads/")) return true;
  if (url.startsWith("/")) return true; // Other relative paths

  // Allow http/https from any domain (images are served from CDN)
  try {
    const urlObj = new URL(url);
    return urlObj.protocol === "http:" || urlObj.protocol === "https:";
  } catch {
    return false;
  }
}

// ==================== Chat Router ====================

export const chatRouter = router({
  // ==================== Conversations ====================

  /**
   * Create a new conversation
   */
  createConversation: protectedProcedure
    .input(
      z.object({
        title: z.string().max(255).optional(),
        model: z.string().max(100).optional(),
        modelSelection: chatModelSelectionSchema.optional(),
        systemPrompt: z.string().optional(),
        projectId: z.string().max(100).optional(),
        personaId: z.string().uuid().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertChatAutoModelSelectionEnabled(
        ctx.tenantId || "default",
        input.modelSelection
      );

      if (input.projectId === PERSONAL_PROJECT_ID) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Use createPersonalConversation for personal chats",
        });
      }

      const initialSkillSettings = input.modelSelection
        ? writeStoredChatModelSelectionState(undefined, {
            mode: input.modelSelection.mode,
            modelId:
              input.modelSelection.mode === "explicit"
                ? input.modelSelection.modelId
                : null,
            providerId:
              "providerId" in input.modelSelection
                ? (input.modelSelection.providerId ?? null)
                : null,
            providerName:
              "providerName" in input.modelSelection
                ? (input.modelSelection.providerName ?? null)
                : null,
          })
        : undefined;
      const conversation = await createConversation({
        userId: ctx.user.id,
        title: input.title,
        model:
          input.modelSelection?.mode === "explicit"
            ? input.modelSelection.modelId
            : input.model,
        skillSettings: initialSkillSettings as any,
        systemPrompt: input.systemPrompt,
        projectId: input.projectId,
        tenantId: ctx.tenantId || null,
        personaId: input.personaId ?? null,
      });

      // Track first conversation milestone (non-blocking, behind feature flag)
      if (ENABLE_FUNNEL_TRACKING) {
        trackFirstConversation({
          tenantId: ctx.user.registeredDomain || "default",
          domain: ctx.user.registeredDomain || undefined,
          userId: ctx.user.id,
          source: "chat.createConversation",
          channel: "web",
        }).catch(err => {
          console.warn("[Funnel] trackFirstConversation failed:", err);
        });
      }

      return {
        id: conversation.id,
        title: conversation.title,
        model: conversation.model,
        modelSelection: readStoredChatModelSelectionState(
          conversation.skillSettings
        ),
        projectId: (conversation as any).projectId,
        createdAt: conversation.createdAt,
      };
    }),

  /**
   * Create a locked personal conversation
   */
  createPersonalConversation: protectedProcedure
    .input(
      z.object({
        title: z.string().max(255).optional(),
        model: z.string().max(100).optional(),
        modelSelection: chatModelSelectionSchema.optional(),
        systemPrompt: z.string().optional(),
        personaId: z.string().uuid().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertChatAutoModelSelectionEnabled(
        ctx.tenantId || "default",
        input.modelSelection
      );

      const initialSkillSettings = input.modelSelection
        ? writeStoredChatModelSelectionState(undefined, {
            mode: input.modelSelection.mode,
            modelId:
              input.modelSelection.mode === "explicit"
                ? input.modelSelection.modelId
                : null,
            providerId:
              "providerId" in input.modelSelection
                ? (input.modelSelection.providerId ?? null)
                : null,
            providerName:
              "providerName" in input.modelSelection
                ? (input.modelSelection.providerName ?? null)
                : null,
          })
        : undefined;
      const conversation = await createPersonalConversation({
        userId: ctx.user.id,
        title: input.title || "Personal Chat",
        model:
          input.modelSelection?.mode === "explicit"
            ? input.modelSelection.modelId
            : input.model,
        skillSettings: initialSkillSettings as any,
        systemPrompt: input.systemPrompt,
        tenantId: ctx.tenantId || null,
        personaId: input.personaId ?? null,
      });

      if (ENABLE_FUNNEL_TRACKING) {
        trackFirstConversation({
          tenantId: ctx.user.registeredDomain || "default",
          domain: ctx.user.registeredDomain || undefined,
          userId: ctx.user.id,
          source: "chat.createPersonalConversation",
          channel: "web",
        }).catch(err => {
          console.warn("[Funnel] trackFirstConversation failed:", err);
        });
      }

      return {
        id: conversation.id,
        title: conversation.title,
        model: conversation.model,
        modelSelection: readStoredChatModelSelectionState(
          conversation.skillSettings
        ),
        projectId: (conversation as any).projectId,
        createdAt: conversation.createdAt,
      };
    }),

  /**
   * List user's conversations
   */
  listConversations: protectedProcedure
    .input(
      z.object({
        limit: z.number().min(1).max(100).default(20),
        offset: z.number().min(0).default(0),
        cursor: z.number().int().min(0).nullable().optional(),
        isArchived: z.boolean().optional(),
        search: z.string().nullable().optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const offset = input.cursor ?? input.offset;
      const search = input.search?.trim() || undefined;
      const conversations = await getConversations({
        userId: ctx.user.id,
        isArchived: input.isArchived ?? false,
        search,
        limit: input.limit,
        offset,
      });

      const total = await getConversationCount(
        ctx.user.id,
        input.isArchived ?? false,
        search
      );
      const hasMore = offset + conversations.length < total;
      const projectTitles = await listVisibleConversationProjectTitles({
        tenantId: chatTenantId(ctx),
        userId: ctx.user.id,
        projectIds: conversations.map(conversation => (conversation as any).projectId).filter((id): id is string => typeof id === "string" && id !== PERSONAL_PROJECT_ID),
      });

      return {
        conversations: conversations.map(c => ({
          id: c.id,
          title: c.title,
          model: c.model,
          modelSelection: readStoredChatModelSelectionState(c.skillSettings),
          messageCount: c.messageCount,
          isPinned: c.isPinned,
          isArchived: c.isArchived,
          totalCreditsUsed: c.totalCreditsUsed,
          projectId: (c as any).projectId || null,
          projectTitle: projectTitles.get((c as any).projectId) ?? null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        })),
        total,
        hasMore,
        nextCursor: hasMore ? offset + conversations.length : null,
      };
    }),

  /**
   * Resolve the user's locked personal conversation without relying on list pagination.
   */
  getPersonalConversation: protectedProcedure.query(async ({ ctx }) => {
    const conversation = await getPersonalConversation({
      userId: ctx.user.id,
      tenantId: ctx.tenantId || ctx.user.currentTenantId?.toString?.() || null,
    });

    if (!conversation) {
      return null;
    }

    return {
      id: conversation.id,
      title: conversation.title,
      model: conversation.model,
      modelSelection: readStoredChatModelSelectionState(
        conversation.skillSettings
      ),
      messageCount: conversation.messageCount,
      isPinned: conversation.isPinned,
      isArchived: conversation.isArchived,
      totalCreditsUsed: conversation.totalCreditsUsed,
      projectId: (conversation as any).projectId || null,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    };
  }),

  /**
   * Get a single conversation with settings
   */
  getConversation: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const conversation = await getConversationById(input.id, ctx.user.id);

      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      return {
        id: conversation.id,
        title: conversation.title,
        model: conversation.model,
        modelSelection: readStoredChatModelSelectionState(
          conversation.skillSettings
        ),
        temperature: conversation.temperature
          ? parseFloat(conversation.temperature)
          : 0.7,
        systemPrompt: conversation.systemPrompt,
        skillSettings: conversation.skillSettings,
        messageCount: conversation.messageCount,
        isPinned: conversation.isPinned,
        isArchived: conversation.isArchived,
        totalCreditsUsed: conversation.totalCreditsUsed,
        projectId: (conversation as any).projectId || null,
        memoryMode: (conversation as any).memoryMode || "full",
        personaId: (conversation as any).personaId || null,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      };
    }),

  /**
   * Update conversation settings
   */
  updateConversation: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().max(255).optional(),
        model: z.string().max(100).nullable().optional(),
        modelSelection: chatModelSelectionSchema.nullable().optional(),
        temperature: z.number().min(0).max(2).optional(),
        systemPrompt: z.string().nullable().optional(),
        skillSettings: skillSettingsSchema.optional(),
        isPinned: z.boolean().optional(),
        isArchived: z.boolean().optional(),
        projectId: z.string().max(100).nullable().optional(),
        memoryMode: z.enum(["full", "no_long", "off"]).optional(),
        personaId: z.string().uuid().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, modelSelection, ...data } = input;
      assertNoClientManagedLlmSelectionPayload(data.skillSettings);
      await assertChatAutoModelSelectionEnabled(
        ctx.tenantId || "default",
        modelSelection
      );
      const currentConversation = await getConversationById(id, ctx.user.id);
      if (!currentConversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      // Convert temperature to string for numeric column
      const updateData: any = { ...data };
      if (data.temperature !== undefined) {
        updateData.temperature = data.temperature.toString();
      }

      if (data.skillSettings !== undefined) {
        const existingModelSelection = readStoredChatModelSelectionState(
          currentConversation.skillSettings as
            Record<string, unknown> | null | undefined
        );
        updateData.skillSettings = existingModelSelection
          ? writeStoredChatModelSelectionState(
              data.skillSettings as Record<string, unknown>,
              {
                mode: existingModelSelection.mode,
                modelId:
                  existingModelSelection.mode === "explicit"
                    ? (existingModelSelection.modelId ?? null)
                    : null,
                providerId:
                  "providerId" in existingModelSelection
                    ? (existingModelSelection.providerId ?? null)
                    : null,
                providerName:
                  "providerName" in existingModelSelection
                    ? (existingModelSelection.providerName ?? null)
                    : null,
              }
            )
          : data.skillSettings;
      }

      if (modelSelection !== undefined) {
        updateData.skillSettings = writeStoredChatModelSelectionState(
          (updateData.skillSettings as
            Record<string, unknown> | null | undefined) ??
            (currentConversation.skillSettings as
              Record<string, unknown> | null | undefined) ??
            {},
          modelSelection
            ? {
                mode: modelSelection.mode,
                modelId:
                  modelSelection.mode === "explicit"
                    ? modelSelection.modelId
                    : null,
                providerId:
                  "providerId" in modelSelection
                    ? (modelSelection.providerId ?? null)
                    : null,
                providerName:
                  "providerName" in modelSelection
                    ? (modelSelection.providerName ?? null)
                    : null,
              }
            : null
        ) as any;
        updateData.model =
          modelSelection?.mode === "explicit" ? modelSelection.modelId : null;
      }

      await updateConversation(id, ctx.user.id, updateData);

      return { success: true };
    }),

  /**
   * Delete a conversation
   */
  deleteConversation: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await deleteConversation(input.id, ctx.user.id);
      return { success: true };
    }),

  /**
   * Delete all empty conversations (0 messages)
   */
  deleteEmptyConversations: protectedProcedure.mutation(async ({ ctx }) => {
    const count = await deleteEmptyConversations(ctx.user.id);
    return { deletedCount: count };
  }),

  /**
   * Delete multiple conversations by IDs
   */
  deleteMultipleConversations: protectedProcedure
    .input(z.object({ ids: z.array(z.number()).min(1).max(100) }))
    .mutation(async ({ ctx, input }) => {
      let deleted = 0;
      for (const id of input.ids) {
        await deleteConversation(id, ctx.user.id);
        deleted++;
      }
      return { deletedCount: deleted };
    }),

  // ==================== Trash ====================

  /**
   * List trashed conversations
   */
  listTrashedConversations: protectedProcedure.query(async ({ ctx }) => {
    const trashedConversations = await getConversations({
      userId: ctx.user.id,
      trashedOnly: true,
      limit: 100,
    } as any);
    return { conversations: trashedConversations };
  }),

  /**
   * Restore a trashed conversation
   */
  restoreConversation: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await restoreConversation(input.id, ctx.user.id);
      return { success: true };
    }),

  /**
   * Restore multiple trashed conversations
   */
  restoreMultipleConversations: protectedProcedure
    .input(z.object({ ids: z.array(z.number()).min(1).max(100) }))
    .mutation(async ({ ctx, input }) => {
      for (const id of input.ids) {
        await restoreConversation(id, ctx.user.id);
      }
      return { restoredCount: input.ids.length };
    }),

  /**
   * Permanently delete a trashed conversation
   */
  permanentlyDeleteConversation: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await permanentlyDeleteConversation(input.id, ctx.user.id);
      return { success: true };
    }),

  /**
   * Empty trash — permanently delete all trashed conversations
   */
  emptyTrash: protectedProcedure.mutation(async ({ ctx }) => {
    const count = await emptyTrash(ctx.user.id);
    return { deletedCount: count };
  }),

  /** Durable thread navigation for one existing conversation. */
  listConversationThreads: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }).strict())
    .query(async ({ ctx, input }) => {
      try {
        return await listConversationThreads({
          conversationId: input.conversationId,
          userId: ctx.user.id,
          tenantId: chatTenantId(ctx),
        });
      } catch (error) {
        return mapConversationThreadError(error);
      }
    }),

  touchConversationThread: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      threadId: z.string().uuid().nullable().optional(),
    }).strict())
    .mutation(async ({ ctx, input }) => {
      try {
        await touchConversationThread({
          conversationId: input.conversationId,
          ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
          userId: ctx.user.id,
          tenantId: chatTenantId(ctx),
        });
        return { touched: true };
      } catch (error) {
        return mapConversationThreadError(error);
      }
    }),

  createConversationThread: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      title: z.string().trim().min(1).max(160).optional(),
      parentThreadId: z.string().uuid().optional(),
      idempotencyKey: z.string().trim().min(16).max(160),
    }).strict())
    .mutation(async ({ ctx, input }) => {
      try {
        return await createConversationThread({
          ...input,
          userId: ctx.user.id,
          tenantId: chatTenantId(ctx),
        });
      } catch (error) {
        return mapConversationThreadError(error);
      }
    }),

  // ==================== Messages ====================

  /**
   * Get messages for a conversation
   */
  getMessages: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        limit: z.number().min(1).max(100).default(50),
        offset: z.number().min(0).default(0),
        beforeId: z.number().optional(),
        threadId: z.string().uuid().nullable().optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      // Verify conversation ownership
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      if (input.threadId) {
        try {
          await assertConversationThreadScope({
            conversationId: input.conversationId,
            threadId: input.threadId,
            userId: ctx.user.id,
            tenantId: chatTenantId(ctx),
          });
        } catch (error) {
          mapConversationThreadError(error);
        }
      }

      const messages = await getMessages(input.conversationId, {
        limit: input.limit,
        offset: input.offset,
        beforeId: input.beforeId,
        ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
      });

      return messages.map(m => ({
        id: m.id,
        role: m.role,
        content: m.content,
        attachments: m.attachments || [],
        artifacts: m.artifacts || [],
        skillUsed: m.skillUsed,
        skillArgs: m.skillArgs,
        inputTokens: m.inputTokens,
        outputTokens: m.outputTokens,
        creditsUsed: m.creditsUsed,
        modelUsed: m.modelUsed,
        runtimeMetadata: m.runtimeMetadata,
        error: m.error,
        isRegenerated: m.isRegenerated,
        createdAt: m.createdAt,
      }));
    }),

  /**
   * Get per-response cost data for a message.
   * Returns token usage, credits, latency, and provider info.
   * Admins additionally see costUsd.
   */
  getMessageCost: protectedProcedure
    .input(z.object({ messageId: z.number() }))
    .query(async ({ ctx, input }) => {
      const { getMessageCost } = await import("../services/messageCostService");
      try {
        return await getMessageCost({
          messageId: input.messageId,
          userId: ctx.user.id,
          userRole: ctx.user.role,
        });
      } catch (err: any) {
        if (err.message === "FORBIDDEN") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Access denied" });
        }
        if (err.message === "NOT_FOUND") {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Message not found",
          });
        }
        throw err;
      }
    }),

  /**
   * Send a message (non-streaming, returns full response)
   * For streaming, use the SSE endpoint at /api/chat/stream
   */
  sendMessage: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        threadId: z.string().uuid().nullable().optional(),
        content: z.string().min(1).max(100000),
        attachments: z.array(attachmentSchema).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Verify conversation ownership
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }
      if (input.threadId) {
        try {
          await assertConversationThreadScope({
            conversationId: input.conversationId,
            threadId: input.threadId,
            userId: ctx.user.id,
            tenantId: chatTenantId(ctx),
          });
        } catch (error) {
          mapConversationThreadError(error);
        }
      }

      // Check credits (estimate based on input)
      const estimatedInputTokens = Math.ceil(input.content.length / 4);
      const estimatedCredits = calculateCreditsForLLM(estimatedInputTokens, 0);

      const hasCredits = await hasEnoughCredits(ctx.user.id, estimatedCredits);
      if (!hasCredits) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Insufficient credits",
        });
      }

      // Abuse guard: detect duplicate/burst/loop patterns
      const abuseResult = await checkAbuseGuard({
        userId: ctx.user.id,
        namespace: "chat",
        promptHash: hashPrompt(input.content),
      });
      if (!abuseResult.allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Request blocked: ${abuseResult.reason}. Retry after ${abuseResult.retryAfter}s.`,
        });
      }

      // Create user message
      const userMessage = await createMessage({
        conversationId: input.conversationId,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        role: "user",
        content: input.content,
        attachments: input.attachments || [],
      });

      // --- Multimodal memory ingestion hook (section 08 / 09) ---
      // Fire-and-forget: errors here MUST NOT block message creation.
      // Gate 1 (section 09): only run when multimodalMemory feature flag is enabled.
      const imageAttachments = (input.attachments || []).filter(
        a => a.type === "image"
      );
      if (imageAttachments.length > 0) {
        (async () => {
          try {
            const { getTenantFeatureFlags } =
              await import("../services/tenantFeatureFlagService");
            const tenantId = (ctx.user as any).tenantId || "";
            const tenantFlags = await getTenantFeatureFlags(tenantId);
            if (!tenantFlags.multimodalMemory) return;

            const { createAssetFromAttachment } =
              await import("../services/mediaAssetService");
            const { addRecentAsset } =
              await import("../services/visualStateService");

            for (const attachment of imageAttachments) {
              try {
                const asset = await createAssetFromAttachment(
                  attachment as any,
                  {
                    userId: ctx.user.id,
                    tenantId: (ctx.user as any).tenantId || "",
                    conversationId: input.conversationId,
                    messageId: userMessage.id,
                    projectId: (conversation as any).projectId,
                  }
                );

                // Register in visual state (enables context packing in section 07)
                await addRecentAsset(input.conversationId, asset.assetId).catch(
                  (err: unknown) => {
                    debugLog("Chat", "addRecentAsset failed (non-fatal)", err);
                  }
                );

                // Credit pre-check (0.5 credits per image for full vision pipeline)
                const VISION_PIPELINE_COST = 0.5;
                const canAfford = await hasEnoughCredits(
                  ctx.user.id,
                  VISION_PIPELINE_COST
                );

                if (canAfford) {
                  // Dispatch async vision analysis to Python backend (fire-and-forget)
                  getAppRuntimeConfig()
                    .then(runtime =>
                      fetch(
                        `${runtime.pythonBackendUrl}/api/v1/vision/analyze`,
                        {
                          method: "POST",
                          headers: {
                            "Content-Type": "application/json",
                            ...(runtime.webGatewayToken
                              ? { "x-proxy-token": runtime.webGatewayToken }
                              : {}),
                          },
                          body: JSON.stringify({
                            asset_id: asset.assetId,
                            image_url: attachment.url,
                            tenant_id: (ctx.user as any).tenantId || "",
                            user_id: ctx.user.id,
                          }),
                        }
                      )
                    )
                    .catch((err: unknown) => {
                      debugLog(
                        "Chat",
                        "Vision analysis dispatch failed (non-fatal)",
                        { assetId: asset.assetId, err }
                      );
                    });
                } else {
                  debugLog("Chat", "Insufficient credits for vision analysis", {
                    userId: ctx.user.id,
                    assetId: asset.assetId,
                  });
                }
              } catch (err) {
                debugLog(
                  "Chat",
                  "Asset ingestion failed for attachment (non-fatal)",
                  {
                    url: attachment.url,
                    err,
                  }
                );
              }
            }
          } catch (err) {
            debugLog(
              "Chat",
              "Multimodal ingestion hook failed (non-fatal)",
              err
            );
          }
        })();
      }

      // Return the user message immediately
      // The actual LLM response should be handled via streaming endpoint
      return {
        id: userMessage.id,
        role: userMessage.role,
        content: userMessage.content,
        attachments: userMessage.attachments,
        createdAt: userMessage.createdAt,
      };
    }),

  /**
   * Save assistant message (called after streaming completes)
   */
  saveAssistantMessage: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        threadId: z.string().uuid().nullable().optional(),
        content: z.string(),
        inputTokens: z.number().default(0),
        outputTokens: z.number().default(0),
        modelUsed: z.string().optional(),
        artifacts: z.array(artifactSchema).optional(),
        skillUsed: z.string().optional(),
        skillArgs: z.record(z.any()).optional(),
        error: z.string().optional(),
        runtimeMetadata: clientMessageRuntimeMetadataInputSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      debugLog("Chat", "saveAssistantMessage called", {
        conversationId: input.conversationId,
        contentLength: input.content?.length,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        userId: ctx.user.id,
      });

      // Verify conversation ownership
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        debugLog("Chat", "Conversation not found for user", ctx.user.id);
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }
      if (input.threadId) {
        try {
          await assertConversationThreadScope({
            conversationId: input.conversationId,
            threadId: input.threadId,
            userId: ctx.user.id,
            tenantId: chatTenantId(ctx),
          });
        } catch (error) {
          mapConversationThreadError(error);
        }
      }
      debugLog("Chat", "Found conversation", {
        id: conversation.id,
        title: conversation.title,
      });

      // Calculate credits for tracking purposes only
      // NOTE: Credits are already deducted by the streaming endpoint (/api/llm/stream)
      // This is just for recording the credit usage on the message
      const creditsUsed = calculateCreditsForLLM(
        input.inputTokens,
        input.outputTokens
      );
      debugLog("Chat", "Calculated credits for tracking", creditsUsed);

      // Update conversation total credits (tracking only, not deducting)
      if (creditsUsed > 0) {
        await updateConversationCredits(input.conversationId, creditsUsed);
      }

      // Create assistant message with traceId for cost correlation
      debugLog("Chat", "Creating assistant message...");
      const { getTraceId } = await import("../services/traceContext");
      const { sanitizeMessageRuntimeMetadata } =
        await import("../services/localAiRuntimeMetadata");
      const message = await createMessage({
        conversationId: input.conversationId,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        role: "assistant",
        content: input.content,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        creditsUsed: creditsUsed.toString(),
        modelUsed: input.modelUsed || conversation.model || undefined,
        artifacts: input.artifacts || [],
        skillUsed: input.skillUsed,
        skillArgs: input.skillArgs,
        error: input.error,
        runtimeMetadata: sanitizeMessageRuntimeMetadata({
          ...(input.runtimeMetadata ?? {}),
          source:
            input.runtimeMetadata?.source === "hybrid" ? "hybrid" : "cloud",
          model: input.modelUsed || conversation.model || undefined,
        }),
        traceId: getTraceId(),
      });

      // --- Channel bridge fan-out (section-08) ---
      try {
        const { channelGateway } = await import("../services/channelGateway");
        const hasChannels = await channelGateway.hasActiveChannels(
          input.conversationId,
          "chat"
        );
        if (hasChannels) {
          await channelGateway.emitEgress({
            eventId: crypto.randomUUID(),
            conversationId: String(input.conversationId),
            conversationType: "chat",
            messageId: String(message.id),
            tenantId: String(ctx.user.currentTenantId ?? ""),
            targets: [],
            rendering: {
              plainText: input.content,
            },
          });
        }
      } catch (err) {
        debugError("Chat", "emitEgress failed for saveAssistantMessage", err);
      }

      return {
        id: message.id,
        creditsUsed,
        runtimeMetadata: message.runtimeMetadata ?? null,
      };
    }),

  /**
   * Delete a message
   */
  deleteMessage: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const message = await getMessageById(input.id);
      if (!message) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Message not found",
        });
      }

      // Verify conversation ownership (prevents IDOR — user must own the conversation)
      const conversation = await getConversationById(
        message.conversationId,
        ctx.user.id
      );
      if (!conversation || conversation.userId !== ctx.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Not authorized",
        });
      }

      await deleteMessage(input.id);
      return { success: true };
    }),

  // ==================== Memory ====================

  /**
   * Get chat context for LLM (includes memory)
   */
  getChatContext: protectedProcedure
    .input(z.object({ conversationId: z.number() }))
    .query(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      const context = await buildChatContext(
        input.conversationId,
        ctx.user.id,
        conversation.systemPrompt || undefined,
        {
          tenantId: (conversation as any).tenantId || ctx.tenantId || undefined,
          projectId: (conversation as any).projectId ?? null,
        }
      );

      return context;
    }),

  /**
   * Get user's entity memories
   */
  getEntityMemories: protectedProcedure
    .input(
      z.object({
        entityType: entityTypeSchema.optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const memories = await getEntityMemories(ctx.user.id, input.entityType);

      return memories.map(m => ({
        id: m.id,
        entityType: m.entityType,
        entityName: m.entityName,
        facts: m.facts,
        confidence: m.confidence ? parseFloat(m.confidence) : 0.8,
        reinforcementCount: m.reinforcementCount,
        lastAccessedAt: m.lastAccessedAt,
        createdAt: m.createdAt,
      }));
    }),

  /**
   * Add or update entity memory
   */
  upsertEntityMemory: protectedProcedure
    .input(
      z.object({
        entityType: entityTypeSchema,
        entityName: z.string().min(1).max(255),
        facts: z.array(z.string().min(1).max(1000)),
        sourceConversationId: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const memory = await upsertEntityMemory({
        userId: ctx.user.id,
        entityType: input.entityType,
        entityName: input.entityName,
        facts: input.facts,
        sourceConversationId: input.sourceConversationId,
      });

      return {
        id: memory.id,
        entityType: memory.entityType,
        entityName: memory.entityName,
        facts: memory.facts,
      };
    }),

  /**
   * Delete entity memory
   */
  deleteEntityMemory: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await deleteEntityMemory(input.id, ctx.user.id);
      return { success: true };
    }),

  // ==================== Skill Preferences ====================

  /**
   * Get skill preferences for a conversation
   */
  getSkillPreferences: protectedProcedure
    .input(z.object({ conversationId: z.number() }))
    .query(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      return getSkillPreferences(input.conversationId);
    }),

  /**
   * Update skill preference for a conversation
   */
  updateSkillPreference: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        skillId: z.string().min(1).max(100),
        enabled: z.boolean().optional(),
        priority: z.number().min(0).max(100).optional(),
        customSettings: z.record(z.any()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      const { conversationId, skillId, ...data } = input;
      await updateSkillPreference(conversationId, skillId, data);

      return { success: true };
    }),

  // ==================== Summaries ====================

  /**
   * Get conversation summaries
   */
  getSummaries: protectedProcedure
    .input(z.object({ conversationId: z.number() }))
    .query(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      const summaries = await getSummaries(input.conversationId);

      return summaries.map(s => ({
        id: s.id,
        summary: s.summary,
        messageRangeStart: s.messageRangeStart,
        messageRangeEnd: s.messageRangeEnd,
        messageCount: s.messageCount,
        createdAt: s.createdAt,
      }));
    }),

  // ==================== Skills ====================

  /**
   * Get all available skills
   */
  getAvailableSkills: protectedProcedure
    .input(
      z
        .object({
          platform: localSkillPlatformSchema.optional(),
          origin: localSkillOriginSchema.optional(),
        })
        .optional()
    )
    .query(async ({ ctx, input }) => {
      const skills = getAvailableSkills();
      const localAiContext = await getRequesterLocalAiSurfaceContext({
        userId: ctx.user.id,
        tenantId: ctx.tenantId ?? String(ctx.user.currentTenantId ?? ""),
        platform: input?.platform ?? "web",
      });

      return skills.map(s => ({
        id: s.id,
        name: s.name,
        description: s.description,
        icon: s.icon,
        type: s.type,
        models: s.models || [],
        defaultModel: s.defaultModel,
        enabledByDefault: s.enabledByDefault,
        creditMultiplier: s.creditMultiplier,
        priority: s.priority,
        localExecutionPolicy: resolveEffectiveLocalSkillExecutionPolicy({
          skill: s,
          platform: input?.platform ?? "web",
          origin: input?.origin ?? "chat",
          userPresent: true,
          featureEnabled: localAiContext.policy.featureEnabled,
          forceCloudOnly: localAiContext.policy.forceCloudOnly,
          userEnabled: localAiContext.syncedPreferences.enabled,
          executionMode: localAiContext.syncedPreferences.mode,
        }),
      }));
    }),

  /**
   * Get slash commands for current user (lightweight list of visible skills)
   */
  getSlashCommands: protectedProcedure.query(async ({ ctx }) => {
    return _getSlashCommands(ctx.user.id);
  }),

  /** Cross-conversation, owner-scoped Thread navigation; status is job-derived. */
  listRecentConversationThreads: protectedProcedure
    .input(z.object({
      cursor: z.string().trim().max(2048).nullable().optional(),
      // tRPC's useInfiniteQuery adds direction to each page request.
      direction: z.enum(["forward", "backward"]).optional(),
      limit: z.number().int().min(1).max(50).default(30),
      search: z.string().trim().max(100).optional(),
      projectId: z.string().trim().min(1).max(100).optional(),
      status: z.enum(["WORKING", "WAITING_ON_YOU", "READY_FOR_REVIEW", "LANDING", "IDLE", "RESOLVED", "UNKNOWN", "STALE", "UNAVAILABLE", "ERROR"]).optional(),
    }).strict())
    .query(async ({ ctx, input }) => {
      try {
        return await listRecentConversationThreads({
          cursor: input.cursor,
          limit: input.limit,
          search: input.search,
          projectId: input.projectId,
          status: input.status,
          userId: ctx.user.id,
          tenantId: chatTenantId(ctx),
        });
      } catch (error) {
        return mapConversationThreadError(error);
      }
    }),

  /**
   * Get a single skill by ID
   */
  getSkill: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        platform: localSkillPlatformSchema.optional(),
        origin: localSkillOriginSchema.optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const skill = getSkillById(input.id);

      if (!skill) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Skill not found",
        });
      }

      const localAiContext = await getRequesterLocalAiSurfaceContext({
        userId: ctx.user.id,
        tenantId: ctx.tenantId ?? String(ctx.user.currentTenantId ?? ""),
        platform: input.platform ?? "web",
      });

      return {
        id: skill.id,
        name: skill.name,
        description: skill.description,
        icon: skill.icon,
        type: skill.type,
        models: skill.models || [],
        defaultModel: skill.defaultModel,
        enabledByDefault: skill.enabledByDefault,
        creditMultiplier: skill.creditMultiplier,
        priority: skill.priority,
        localExecutionPolicy: resolveEffectiveLocalSkillExecutionPolicy({
          skill,
          platform: input.platform ?? "web",
          origin: input.origin ?? "chat",
          userPresent: true,
          featureEnabled: localAiContext.policy.featureEnabled,
          forceCloudOnly: localAiContext.policy.forceCloudOnly,
          userEnabled: localAiContext.syncedPreferences.enabled,
          executionMode: localAiContext.syncedPreferences.mode,
        }),
      };
    }),

  /**
   * Get default enabled skill IDs
   */
  getDefaultSkills: protectedProcedure.query(async () => {
    return getDefaultEnabledSkills();
  }),

  /**
   * Detect skill from a message
   */
  detectSkill: protectedProcedure
    .input(
      z.object({
        message: z.string().max(5000), // Limit message length
        conversationId: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Rate limiting
      const rateLimitKey = `user:${ctx.user.id}`;
      if (!skillDetectionLimiter.isAllowed(rateLimitKey)) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Rate limit exceeded. Try again in ${Math.ceil(skillDetectionLimiter.getResetTime(rateLimitKey) / 1000)} seconds.`,
        });
      }

      // Get conversation skill settings if conversationId provided
      let skillSettings = null;
      if (input.conversationId) {
        const conversation = await getConversationById(
          input.conversationId,
          ctx.user.id
        );
        if (conversation) {
          skillSettings = conversation.skillSettings;
        }
      }

      let result;
      try {
        result = await detectSkill(
          input.message,
          input.conversationId,
          skillSettings as any,
          ctx.user.id
        );
      } catch (error) {
        debugError(
          "Chat",
          "detectSkill failed; falling back to no-skill match",
          error
        );
        return {
          detected: false,
          skill: null,
          confidence: 0,
          matchedTrigger: null,
          suggestedPrompt: null,
          patternChainTo: null,
          params: null,
        };
      }

      if (!result.detected || !result.skill) {
        return {
          detected: false,
          skill: null,
          confidence: 0,
          matchedTrigger: null,
          suggestedPrompt: null,
          patternChainTo: null,
          params: null,
        };
      }

      // Extract skill parameters
      const params = extractSkillParams(input.message, result.skill);

      return {
        detected: true,
        skill: {
          id: result.skill.id,
          name: result.skill.name,
          type: result.skill.type,
          models: result.skill.models || [],
          defaultModel: result.skill.defaultModel,
          creditMultiplier: result.skill.creditMultiplier,
          executionMode: result.skill.executionMode || "llm-only",
          chainTo: result.skill.chainTo || null,
        },
        confidence: result.confidence,
        matchedTrigger: result.matchedTrigger,
        suggestedPrompt: result.suggestedPrompt,
        // Per-pattern chainTo from matched trigger pattern (takes precedence)
        patternChainTo: result.patternChainTo || null,
        params,
      };
    }),

  /**
   * Analyze user intent using the same routing pipeline as Teams (routeRoomIntent).
   * Returns routing decision for chat or skill execution.
   * Both Chat and Teams share this intent analysis logic for consistency.
   */
  analyzeIntent: protectedProcedure
    .input(
      z.object({
        message: z.string().min(1).max(10000),
        conversationId: z.number().optional(),
        hasImages: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { routeRoomIntent } = await import("../services/roomIntentRouter");
      let decision;
      try {
        decision = await routeRoomIntent({
          message: input.message,
          origin: "human_user",
          context: "room_message",
          userId: ctx.user.id,
          tenantId: ctx.tenantId || "default",
          conversationId: input.conversationId,
          hasImages: input.hasImages,
        });
      } catch (error) {
        debugError(
          "Chat",
          "analyzeIntent failed; falling back to chat route",
          error
        );
        decision = {
          route: "chat" as const,
          reason: "intent_analysis_unavailable",
          confidence: 0,
          source: "fallback" as const,
        };
      }

      // Enrich with skill metadata when a skill is selected
      let skillMeta: {
        executionMode: string;
        category: string;
        name: string;
        type: string;
        chainTo: string | null;
      } | null = null;

      if (decision.selectedSkillId) {
        const skill = getSkillById(decision.selectedSkillId);
        if (skill) {
          skillMeta = {
            executionMode: skill.executionMode || "llm-only",
            category: skill.category || "",
            name: skill.name,
            type: skill.type,
            chainTo: skill.chainTo || null,
          };
        }
      }

      return {
        route: decision.route,
        reason: decision.reason,
        selectedSkillId: decision.selectedSkillId ?? null,
        confidence: decision.confidence,
        source: decision.source,
        routingStrategy: decision.routingStrategy ?? null,
        taskProfile: decision.taskProfile ?? null,
        candidateSkills: decision.candidateSkills ?? null,
        skillMeta,
      };
    }),

  /**
   * Get skill detection summary for a conversation
   */
  getSkillSummary: protectedProcedure
    .input(z.object({ conversationId: z.number() }))
    .query(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      const summary = await getSkillDetectionSummary(input.conversationId);

      return {
        enabledSkills: summary.enabledSkills.map(s => ({
          id: s.id,
          name: s.name,
          icon: s.icon,
          type: s.type,
        })),
        disabledSkills: summary.disabledSkills.map(s => ({
          id: s.id,
          name: s.name,
          icon: s.icon,
          type: s.type,
        })),
        skillSettings: conversation.skillSettings,
      };
    }),

  /**
   * Batch update skill preferences for a conversation
   */
  batchUpdateSkillPreferences: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        preferences: z.array(
          z.object({
            skillId: z.string(),
            enabled: z.boolean(),
            priority: z.number().min(0).max(100).optional(),
          })
        ),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      // Update each skill preference
      for (const pref of input.preferences) {
        await updateSkillPreference(input.conversationId, pref.skillId, {
          enabled: pref.enabled,
          priority: pref.priority,
        });
      }

      return { success: true, updated: input.preferences.length };
    }),

  /**
   * Execute a detected skill
   */
  executeSkill: protectedProcedure
    .input(
      z.object({
        skillId: z.string().min(1).max(50),
        prompt: z.string().max(5000).optional(),
        model: z.string().max(50).optional(),
        aspectRatio: skillAspectRatioSchema.optional(),
        numImages: z.number().min(1).max(4).optional(),
        duration: z.number().min(1).max(60).optional(),
        voice: skillVoiceSchema.optional(),
        quality: skillQualitySchema.optional(),
        style: skillStyleSchema.optional(),
        conversationId: z.number().optional(),
        projectId: z.string().max(100).nullable().optional(),
        platform: localSkillPlatformSchema.optional(),
        origin: localSkillOriginSchema.optional(),
        requestedExecutionRoute: localSkillRequestedRouteSchema.optional(),
        // Reference images support (1-5 images) - accept relative URLs like /uploads/...
        referenceImageUrls: z.array(z.string().min(1)).max(5).optional(),
        referenceStyleUrl: z.string().min(1).optional(),
        // Dynamic fields from configJson.inputFields
        resolution: z.string().max(10).optional(),
        apiConfig: z.record(z.string()).optional(),
        extraParams: z.record(z.any()).optional(),
        // Alias for extraParams - used by dynamic skill forms
        dynamicParams: z.record(z.any()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Rate limiting for skill execution
      const rateLimitKey = `user:${ctx.user.id}`;
      if (!skillExecutionLimiter.isAllowed(rateLimitKey)) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Rate limit exceeded for skill execution. Try again in ${Math.ceil(skillExecutionLimiter.getResetTime(rateLimitKey) / 1000)} seconds.`,
        });
      }

      // Abuse guard: detect duplicate/burst/loop patterns
      const skillAbuseResult = await checkAbuseGuard({
        userId: ctx.user.id,
        namespace: "skill",
        promptHash: hashPrompt(input.prompt || input.skillId, input.skillId),
      });
      if (!skillAbuseResult.allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Request blocked: ${skillAbuseResult.reason}. Retry after ${skillAbuseResult.retryAfter}s.`,
        });
      }

      // ── Skill Orchestrator intercept ──────────────────────────────────────
      // When user selects "skill-orchestrator", use LLM classification to find
      // the right skill, then re-route to the normal skill execution flow.
      if (input.skillId === "skill-orchestrator") {
        const userPrompt =
          input.prompt ||
          (input.extraParams?.request as string) ||
          (input.dynamicParams?.request as string) ||
          (input.extraParams?.prompt as string) ||
          (input.dynamicParams?.prompt as string) ||
          "";
        if (!userPrompt.trim()) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Please describe what you need so the orchestrator can find the right skill.",
          });
        }

        // Use orchestrator for CLASSIFICATION ONLY — find the best skill
        const hasImages =
          input.referenceImageUrls && input.referenceImageUrls.length > 0;
        const { classifyIntent } =
          await import("../services/skillIntentClassifier");
        const classification = await classifyIntent(
          userPrompt,
          ctx.user.id,
          ctx.tenantId ?? "default",
          input.conversationId,
          undefined, // traceId
          { hasImages: !!hasImages }
        );

        if (
          !classification ||
          classification.skills.length === 0 ||
          classification.skills[0].confidence < 0.5
        ) {
          return {
            success: false,
            skillId: input.skillId,
            type: "text" as const,
            message:
              "ไม่พบ Skill ที่ตรงกับคำขอ กรุณาลองอธิบายเพิ่มเติม หรือเลือก Skill โดยตรง",
            resultUrl: undefined as string | undefined,
            resultUrls: undefined as string[] | undefined,
          };
        }

        const matchedSkill = classification.skills[0];
        console.log(
          `[Orchestrator] classified → ${matchedSkill.skillId} (confidence: ${matchedSkill.confidence})`
        );

        // Auto-detect language from prompt — Thai chars present = Thai, otherwise English
        const hasThai = /[\u0E00-\u0E7F]/.test(userPrompt);
        const detectedLang = hasThai ? "th" : "en";

        // Re-route: replace skillId with matched skill, keep user's prompt
        input.skillId = matchedSkill.skillId;
        input.prompt = userPrompt;
        // Pass detected language + any extracted params to the matched skill
        input.dynamicParams = {
          ...input.dynamicParams,
          ...matchedSkill.extractedParams,
          language: detectedLang,
        };

        // Fall through to normal skill execution below
      }

      // Use getSkillByIdOrType to support both skill IDs and skill types
      const resolvedSkill = getSkillByIdOrType(input.skillId);

      if (!resolvedSkill) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Skill '${input.skillId}' not found. Available skills can be viewed in Media Studio.`,
        });
      }
      const skill = resolvedSkill;

      // Authorization: match the chat skill picker visibility rules.
      // Public skills, owned skills, and private skills shared via active groups are
      // executable immediately, even before a per-user visibility row exists.
      {
        const db = await getDb();
        if (!db) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Database not available",
          });
        }
        const [accessCheck] = await db
          .select({
            id: skillsTable.id,
            visibility: skillsTable.visibility,
            createdBy: skillsTable.createdBy,
            explicitVisible: userSkillVisibility.visible,
          })
          .from(skillsTable)
          .leftJoin(
            userSkillVisibility,
            and(
              eq(userSkillVisibility.skillId, skillsTable.id),
              eq(userSkillVisibility.userId, ctx.user.id)
            )
          )
          .where(
            and(
              eq(skillsTable.slug, input.skillId),
              eq(skillsTable.isEnabled, true)
            )
          )
          .limit(1);

        const [groupShare] = accessCheck
          ? await db
              .select({ id: skillPermissions.id })
              .from(skillPermissions)
              .innerJoin(
                groupMembers,
                and(
                  eq(groupMembers.groupId, skillPermissions.groupId),
                  eq(groupMembers.userId, ctx.user.id),
                  eq(groupMembers.status, "active")
                )
              )
              .where(eq(skillPermissions.skillId, accessCheck.id))
              .limit(1)
          : [];

        const hasSkillAccess = Boolean(
          accessCheck &&
          accessCheck.explicitVisible !== false &&
          (accessCheck.visibility === "public" ||
            accessCheck.createdBy === ctx.user.id ||
            (accessCheck.visibility === "private" && groupShare))
        );

        if (accessCheck && !hasSkillAccess) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: `Skill '${input.skillId}' is not available in your account.`,
          });
        }
      }

      let conversationRecord: Awaited<
        ReturnType<typeof getConversationById>
      > | null = null;
      let conversationModel: string | undefined;
      let activePersonaId: string | null = null;
      if (input.conversationId) {
        conversationRecord = await getConversationById(
          input.conversationId,
          ctx.user.id
        );
        conversationModel = conversationRecord?.model ?? undefined;
        activePersonaId = (conversationRecord as any)?.activePersonaId ?? null;
      }

      const localAiContext = await getRequesterLocalAiSurfaceContext({
        userId: ctx.user.id,
        tenantId: ctx.tenantId ?? String(ctx.user.currentTenantId ?? ""),
        platform: input.platform ?? "web",
      });
      const conversationLocalAiOverride =
        typeof input.conversationId === "number" && input.conversationId > 0
          ? readLocalAiConversationOverride(
              conversationRecord?.skillSettings?.localAiConversation
            )
          : null;
      const effectiveLocalAiExecutionMode =
        (input.origin ?? "chat") === "chat"
          ? resolveExplicitChatSessionLocalAiMode(conversationLocalAiOverride)
          : resolveConversationLocalAiMode(
              localAiContext.syncedPreferences,
              conversationLocalAiOverride
            );
      const effectiveLocalPolicy = resolveEffectiveLocalSkillExecutionPolicy({
        skill,
        platform: input.platform ?? "web",
        origin: input.origin ?? "chat",
        userPresent: true,
        featureEnabled: localAiContext.policy.featureEnabled,
        forceCloudOnly: localAiContext.policy.forceCloudOnly,
        userEnabled: localAiContext.syncedPreferences.enabled,
        executionMode: effectiveLocalAiExecutionMode,
      });
      const executionMode = (skill as any).executionMode as string | undefined;
      const allowCloudForMediaApiSkill = executionMode === "media-generate";

      if (input.requestedExecutionRoute === "local") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Local skill execution must run on the local runtime surface and should not be proxied through the server executeSkill path.",
        });
      }

      if (
        localAiContext.policy.featureEnabled &&
        localAiContext.syncedPreferences.enabled &&
        effectiveLocalAiExecutionMode === "local_only" &&
        !localAiContext.policy.forceCloudOnly &&
        !allowCloudForMediaApiSkill
      ) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            effectiveLocalPolicy.reason ===
            "local_only_requires_local_safe_skill"
              ? "This skill is not approved for Local Only mode. Switch Local AI mode away from local_only or use a reviewed local-safe skill."
              : "Local Only mode is enabled for this account, so cloud skill execution is blocked for this request.",
        });
      }

      // Merge dynamicParams with extraParams (dynamicParams takes precedence)
      const mergedExtraParams = {
        ...input.extraParams,
        ...input.dynamicParams,
      };
      const referenceImageUrls = input.referenceImageUrls ?? [];
      const dynamicModel =
        typeof mergedExtraParams.model === "string"
          ? mergedExtraParams.model
          : typeof mergedExtraParams.modelId === "string"
            ? mergedExtraParams.modelId
            : typeof mergedExtraParams.mediaModel === "string"
              ? mergedExtraParams.mediaModel
              : undefined;
      const intentText =
        typeof mergedExtraParams.modelIntentText === "string"
          ? mergedExtraParams.modelIntentText
          : input.prompt;
      const mediaIntentType =
        skill.type === "video-generation" ||
        skill.type === "image-video-generation"
          ? "video"
          : skill.type === "audio-generation"
            ? "audio"
            : "image";
      const requestedSkillModel =
        input.model ??
        dynamicModel ??
        (executionMode === "media-generate"
          ? await inferMediaModelFromIntentText(intentText, mediaIntentType)
          : undefined);
      const inferredAspectRatio =
        normalizeChatImageAspectRatio(input.aspectRatio) ??
        normalizeChatImageAspectRatio(mergedExtraParams.aspectRatio) ??
        normalizeChatImageAspectRatio(mergedExtraParams.aspect_ratio) ??
        inferImageAspectRatioFromText(
          `${input.prompt ?? ""}\n${intentText ?? ""}`
        );

      // Validate dynamicParams if provided
      if (Object.keys(mergedExtraParams).length > 0) {
        const validationErrors = validateDynamicParams(
          mergedExtraParams,
          skill as any
        );
        if (validationErrors.length > 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Validation failed: ${validationErrors.join(", ")}`,
          });
        }
      }

      // Sync skill if SKILL.md has changed since last load (updates systemPrompt in DB)
      await syncSingleSkillIfChanged(input.skillId);

      let recentConversationMessages: Array<{
        role: "user" | "assistant" | "system";
        content: unknown;
        createdAt?: Date | string;
      }> = [];
      let conversationSummaries: Array<{
        summary: string;
        createdAt?: Date | string;
        updatedAt?: Date | string;
      }> = [];
      if (input.conversationId) {
        recentConversationMessages = await getRecentMessages(
          input.conversationId,
          8
        );
        conversationSummaries = await getSummaries(input.conversationId);
      }

      const skillRequestPrompt =
        input.prompt ||
        (input.extraParams?.request as string) ||
        (input.dynamicParams?.request as string) ||
        (input.extraParams?.prompt as string) ||
        (input.dynamicParams?.prompt as string) ||
        "";

      const chatContextBuildStartMs = Date.now();
      const chatContextState = buildChatSkillContextState({
        conversationId: input.conversationId ?? null,
        conversationTitle: conversationRecord?.title ?? null,
        conversationModel,
        activePersonaId,
        skillName: skill.name,
        activeNoteContent: skillRequestPrompt,
        recentMessages: recentConversationMessages,
        summaries: conversationSummaries,
      });
      const incomingContextState =
        extractContextHintsFromDynamicParams(mergedExtraParams);
      const executionDynamicParams = {
        ...mergedExtraParams,
        contextState:
          mergeContextStateHints(incomingContextState, chatContextState) ??
          chatContextState,
      };

      // Check execution mode for LLM-based skills (enhance-prompt, llm-only)
      const isLLMSkill =
        executionMode === "enhance-prompt" || executionMode === "llm-only";

      // Check if skill can be auto-executed
      // Python-mode skills are always executable (they handle their own subprocess)
      // LLM-based skills are handled below via executeWithFallback
      const isPythonMode = executionMode === "python";
      const skillRunId = crypto.randomUUID();
      if (!isPythonMode && !isLLMSkill && !canAutoExecute(skill)) {
        return {
          success: false,
          skillId: input.skillId,
          type: "text" as const,
          error: `Skill '${skill.name}' cannot be automatically executed`,
          message: undefined as string | undefined,
          resultUrl: undefined as string | undefined,
          resultUrls: undefined as string[] | undefined,
        };
      }

      // All server-side skill execution is admitted to the canonical worker
      // control plane. This closes the old request-direct LLM/media path and
      // keeps provider calls serialized by the shared worker capacity policy.
      const queuedReferenceImageUrls =
        referenceImageUrls.length > 0
          ? referenceImageUrls
          : Array.isArray(mergedExtraParams.reference_images)
            ? (mergedExtraParams.reference_images as unknown[]).filter(
                (value): value is string =>
                  typeof value === "string" && value.length > 0
              )
            : undefined;
      const { taskId } = await startSkillTask(
        skill,
        {
          prompt: skillRequestPrompt,
          conversationId: input.conversationId?.toString(),
          context: {
            conversationModel: conversationModel ?? null,
            activePersonaId,
            contextState: executionDynamicParams.contextState,
          },
          model: requestedSkillModel,
          aspectRatio: inferredAspectRatio,
          numImages:
            input.numImages ??
            (mergedExtraParams.numImages !== undefined
              ? Number(mergedExtraParams.numImages)
              : undefined),
          duration:
            input.duration ??
            (mergedExtraParams.duration !== undefined
              ? Number(mergedExtraParams.duration)
              : undefined),
          voice: input.voice,
          quality: (input.quality ?? mergedExtraParams.quality) as
            string | undefined,
          style: (input.style ?? mergedExtraParams.style) as string | undefined,
          referenceImageUrls: queuedReferenceImageUrls,
          referenceStyleUrl: input.referenceStyleUrl,
          resolution: input.resolution,
          apiConfig: input.apiConfig,
          extraParams: executionDynamicParams as Record<string, any>,
          publicUrl: ctx.publicUrl ?? undefined,
          runId: skillRunId,
        },
        ctx.user.id,
        ctx.tenantId ?? ""
      );

      return {
        success: true,
        skillId: input.skillId,
        type: "text" as const,
        isAsync: true,
        taskId,
        message: "⏳ งานถูกส่งเข้าคิวกลางแล้ว กำลังรอ worker ประมวลผล...",
        resultUrl: undefined as string | undefined,
        resultUrls: undefined as string[] | undefined,
      };

      // ── LLM-based skills: call LLM with skill system prompt + user form data ──
      if (isLLMSkill) {
        const skillTenantId =
          ctx.tenantId ?? String(ctx.user!.currentTenantId ?? "");
        const trustedAppContext = ctx.trustedAppContext ?? null;
        // ── Unified Orchestrator Path (feature-flagged) ─────────────────
        // When unifiedSkillExecution is enabled, delegate to the unified
        // orchestrator instead of the inline code below. On orchestrator
        // error, fall through to the existing path as a safety net.
        let handledByUnified = false;
        try {
          const { getTenantFeatureFlags } =
            await import("../services/tenantFeatureFlagService");
          const flags = await getTenantFeatureFlags(skillTenantId);

          const shouldUseUnifiedSkillExecution =
            flags.unifiedSkillExecution &&
            input.skillId !== "smart-character-creator-pro";

          if (!shouldUseUnifiedSkillExecution && flags.unifiedSkillExecution) {
            console.info(
              "[executeSkill] Skipping unified skill execution for specialized skill",
              {
                skillId: input.skillId,
                reason: "requires specialized LLM prompt validation",
              }
            );
          }

          if (shouldUseUnifiedSkillExecution) {
            const { executeUnified } =
              await import("../services/unifiedOrchestrator");
            // Build attachments from reference images
            const refImages =
              referenceImageUrls.length > 0
                ? referenceImageUrls
                : Array.isArray(mergedExtraParams.reference_images)
                  ? (mergedExtraParams.reference_images as unknown[]).filter(
                      (u): u is string => typeof u === "string" && u.length > 0
                    )
                  : [];
            const attachments = refImages.map((url: string) => ({
              type: "image" as const,
              url,
            }));

            const request: UnifiedExecutionRequest = {
              channel: "chat",
              userId: ctx.user.id,
              tenantId: skillTenantId,
              userMessage: skillRequestPrompt,
              attachments: attachments.length > 0 ? attachments : undefined,
              dynamicParams: executionDynamicParams as Record<string, unknown>,
              conversationContext: {
                conversationId: input.conversationId,
                conversationModel,
                activePersonaId,
                publicUrl: ctx.publicUrl ?? undefined,
                trustedAppContext,
              },
              traceId: crypto.randomUUID(),
              routeHint: {
                selectedSkillId: input.skillId,
                route: "skill",
                reason: "chat_execute_skill",
              },
              // Skill billing is settled atomically below from the fixed
              // tenant/skill-owner price; the unified model estimate is only
              // an execution detail and must not create a second charge.
              creditMode: "skip",
            };

            const result = await executeUnified(request);
            handledByUnified = true;
            const unifiedSucceeded = result.metadata?.success !== false;
            const unifiedError =
              typeof result.metadata?.error === "string"
                ? result.metadata.error
                : "Unified skill execution failed.";
            const unifiedTextContent = extractUnifiedTextContent(result.result);
            const textContent = unifiedTextContent?.trim() ?? "";
            const hasUnifiedTextResult = unifiedTextContent !== null;
            const unifiedInputTokens =
              typeof result.tokens.input === "number" ? result.tokens.input : 0;
            const unifiedOutputTokens =
              typeof result.tokens.output === "number" ? result.tokens.output : 0;

            if (!unifiedSucceeded) {
              return {
                success: false,
                skillId: input.skillId,
                type: "text" as const,
                error: unifiedError,
                message: undefined as string | undefined,
                resultUrl: undefined as string | undefined,
                resultUrls: undefined as string[] | undefined,
              };
            }

            if (hasUnifiedTextResult && !textContent) {
              return {
                success: false,
                skillId: input.skillId,
                type: "text" as const,
                error: "Skill execution returned an empty response.",
                message: undefined as string | undefined,
                resultUrl: undefined as string | undefined,
                resultUrls: undefined as string[] | undefined,
              };
            }

            const settlement = await settleSkillRun({
              runId: skillRunId,
              userId: ctx.user.id,
              tenantId,
              skillSlug: input.skillId,
              description: `Skill run: ${skill.name}`,
              metadata: {
                runtimeKind: "llm",
                originSurface: "chat",
                model: result.modelUsed ?? undefined,
              },
            });

            // Persist as assistant message (chat owns persistence during rollout)
            const conversationId = input.conversationId;
            if (typeof conversationId === "number" && hasUnifiedTextResult) {
              try {
                await createMessage({
                  conversationId,
                  role: "assistant",
                  content: textContent,
                  inputTokens: unifiedInputTokens,
                  outputTokens: unifiedOutputTokens,
                  creditsUsed: String(settlement.totalCredits),
                  modelUsed: result.modelUsed ?? undefined,
                  skillUsed: input.skillId,
                });
              } catch (err) {
                console.error(
                  "[executeSkill] Failed to save unified skill message:",
                  err
                );
              }
            }

            return {
              success: true,
              skillId: input.skillId,
              type: "text" as const,
              message: hasUnifiedTextResult ? textContent : undefined,
              creditsUsed: settlement.totalCredits,
              resultUrl: undefined as string | undefined,
              resultUrls: undefined as string[] | undefined,
              error: undefined as string | undefined,
            };
          }
        } catch (err) {
          if (handledByUnified) {
            throw err; // Re-throw if we already committed to unified path
          }
          debugError(
            "Chat",
            "[executeSkill] Unified orchestrator failed, falling back:",
            err
          );
          auditLogger.log({
            eventType: "unified_fallback" as any,
            userId: ctx.user.id,
            requestPayload: {
              channel: "chat",
              skillId: input.skillId,
              error: String(err),
            },
          });
        }
        // ── END Unified Orchestrator Path ───────────────────────────────

        const { getProviderForModel } = await import("../services/llmRouter");
        const { executeSkillLlmWithFallback } =
          await import("../services/skillModelFallback");

        // Load skill's systemPrompt and knowledgebase from DB
        const skillDb = await getDb();
        if (!skillDb) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Database not available",
          });
        }
        const [skillRow] = await skillDb
          .select({
            systemPrompt: skillsTable.systemPrompt,
            knowledgebase: skillsTable.knowledgebase,
          })
          .from(skillsTable)
          .where(
            and(
              eq(skillsTable.slug, input.skillId),
              eq(skillsTable.isEnabled, true)
            )
          )
          .limit(1);
        const skillSystemPrompt = skillRow?.systemPrompt ?? "";
        const skillKnowledgebase = skillRow?.knowledgebase ?? "";

        // Build LLM messages — content can be string or multimodal array
        const llmMessages: Array<{
          role: string;
          content:
            | string
            | Array<{
                type: string;
                text?: string;
                image_url?: { url: string };
              }>;
        }> = [];
        let userPrompt = skillRequestPrompt;

        // For image_prompt_engineer, use the specialized prompt builder
        if (
          input.skillId === "image_prompt_engineer" ||
          input.skillId === "create-image-prompt"
        ) {
          try {
            const { buildSystemPrompt, buildUserPrompt } =
              await import("../services/promptEnhancementService");
            const request = {
              userInput: mergedExtraParams.request || skillRequestPrompt || "",
              ...mergedExtraParams,
            };
            llmMessages.push({
              role: "system",
              content: buildSystemPrompt(request),
            });
            userPrompt = buildUserPrompt(request);
          } catch (err) {
            console.error(
              "[executeSkill] Failed to build prompt enhancement prompts:",
              err
            );
            // Fallback to generic skill system prompt
            if (skillSystemPrompt) {
              llmMessages.push({
                role: "system",
                content: skillSystemPrompt,
              });
            }
          }
        } else if (input.skillId === "smart-character-creator-pro") {
          llmMessages.push({
            role: "system",
            content: [
              "You are Smart Character Creator Pro, a concise creative photography director.",
              "Generate polished, copy-ready AI image prompts from structured form data.",
              "Use strong visual language and preserve character consistency.",
              "Return plain text only. Never output JSON, tables, code blocks, or command suffixes such as --ar 9:16.",
            ].join("\n"),
          });
          userPrompt = buildSmartCharacterLlmPrompt(
            executionDynamicParams as Record<string, unknown>
          );
        } else {
          // Generic LLM skill: use DB systemPrompt + knowledgebase
          if (skillSystemPrompt) {
            let sysPrompt = skillSystemPrompt.substring(0, 12000);
            if (skillKnowledgebase) {
              sysPrompt += `\n\n[DOMAIN KNOWLEDGE]\n${skillKnowledgebase.substring(0, 8000)}`;
            }
            llmMessages.push({ role: "system", content: sysPrompt });
          }

          // Format dynamicParams as additional context in the user prompt
          // Exclude reference_images — they are sent as multimodal image_url content parts instead
          if (Object.keys(mergedExtraParams).length > 0) {
            const paramSummary = Object.entries(mergedExtraParams)
              .filter(
                ([k, v]) =>
                  v !== undefined &&
                  v !== null &&
                  v !== "" &&
                  k !== "reference_images"
              )
              .map(
                ([k, v]) =>
                  `- ${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`
              )
              .join("\n");
            if (paramSummary) {
              userPrompt += `\n\nForm inputs:\n${paramSummary}`;
            }
          }
        }

        const fallbackActiveNote: ContextStateHints["activeNote"] = {
          title: "Current request",
          content: (userPrompt || input.prompt || `Use ${skill.name}`).trim(),
          source: "chat.executeSkill",
          trust: "trusted",
          freshness: "fresh",
        };

        // Build user message — multimodal with images when referenceImageUrls provided
        // Also check dynamicParams.reference_images (from ImageSourcePicker / skill form)
        const refImageUrls: string[] =
          referenceImageUrls.length > 0
            ? referenceImageUrls
            : Array.isArray(mergedExtraParams.reference_images)
              ? (mergedExtraParams.reference_images as unknown[]).filter(
                  (u): u is string => typeof u === "string" && u.length > 0
              )
              : [];
        const contextTenantId = ctx.tenantId;
        const mediaReferenceOwner:
          | { userId: number; tenantId: string }
          | undefined =
          typeof contextTenantId === "string" && contextTenantId.length > 0
            ? { userId: ctx.user.id, tenantId: contextTenantId }
            : undefined;
        const resolvedRefImageUrls =
          (await resolveExternalMediaReferenceUrls(
            refImageUrls,
            mediaReferenceOwner,
            ctx.publicUrl
          )) ?? [];
        const hasRefImages = resolvedRefImageUrls.length > 0;
        const attachments = hasRefImages
          ? resolvedRefImageUrls.map((url: string) => ({
              type: "image" as const,
              url,
            }))
          : undefined;
        if (hasRefImages) {
          const baseUrl = (ctx.publicUrl || "").replace(/\/+$/, "");
          const contentParts: Array<{
            type: string;
            text?: string;
            image_url?: { url: string };
          }> = [{ type: "text", text: userPrompt || `Use ${skill.name}` }];
          for (const imgUrl of resolvedRefImageUrls) {
            // Convert relative URLs (e.g. /uploads/...) to absolute for external LLM API
            const absoluteUrl =
              imgUrl.startsWith("http") || /^data:image\//i.test(imgUrl)
                ? imgUrl
                : `${baseUrl}${imgUrl}`;
            contentParts.push({
              type: "image_url",
              image_url: { url: absoluteUrl },
            });
          }
          llmMessages.push({ role: "user", content: contentParts });
        } else if (input.skillId === "smart-character-creator-pro") {
          // This skill already receives a compact, purpose-built prompt above.
          // Avoid adding the full skill knowledge/context pack here; it can push
          // execution beyond Cloudflare's request timeout.
          llmMessages.push({
            role: "user",
            content: userPrompt || `Use ${skill.name}`,
          });
        } else {
          llmMessages.push({
            role: "user",
            content: userPrompt || `Use ${skill.name}`,
          });
        }

        const fallbackContextState: ContextStateHints = mergeContextStateHints(
          incomingContextState,
          {
            ...chatContextState,
            activeNote: fallbackActiveNote,
          }
        ) ?? {
          ...chatContextState,
          activeNote: fallbackActiveNote,
        };

        if (
          input.skillId === "image_prompt_engineer" ||
          input.skillId === "create-image-prompt"
        ) {
          const contextStateMessages =
            buildContextStateMessages(fallbackContextState);
          if (contextStateMessages.length > 0) {
            const insertAt = llmMessages.findIndex(
              message => message.role !== "system"
            );
            const position = insertAt === -1 ? llmMessages.length : insertAt;
            llmMessages.splice(position, 0, ...contextStateMessages);
          }
        } else {
          try {
            const effectiveSkillSystemPrompt = skillSystemPrompt
              ? `${skillSystemPrompt.substring(0, 12000)}${
                  skillKnowledgebase
                    ? `\n\n[DOMAIN KNOWLEDGE]\n${skillKnowledgebase.substring(0, 8000)}`
                    : ""
                }`
              : "";
            const fallbackContextPack = await buildChatExecutionContextPack(
              {
                channel: "chat",
                userId: ctx.user.id,
                tenantId:
                  ctx.tenantId ?? String(ctx.user.currentTenantId ?? ""),
                userMessage: userPrompt || `Use ${skill.name}`,
                attachments,
                dynamicParams: executionDynamicParams as Record<
                  string,
                  unknown
                >,
                conversationContext: {
                  conversationId: input.conversationId,
                  conversationModel,
                  activePersonaId,
                  publicUrl: ctx.publicUrl ?? undefined,
                  trustedAppContext,
                },
              },
              {
                skillSystemPrompt: effectiveSkillSystemPrompt,
                knowledgebase: null,
                dynamicParams: {
                  ...executionDynamicParams,
                  contextState: fallbackContextState,
                },
                label: "chat.executeSkill",
              }
            );
            llmMessages.length = 0;
            llmMessages.push(...fallbackContextPack.messages);
          } catch (err) {
            console.warn(
              "[executeSkill] shared chat context pack failed, falling back to legacy state injection:",
              err
            );
            const contextStateMessages =
              buildContextStateMessages(fallbackContextState);
            if (contextStateMessages.length > 0) {
              const insertAt = llmMessages.findIndex(
                message => message.role !== "system"
              );
              const position = insertAt === -1 ? llmMessages.length : insertAt;
              llmMessages.splice(position, 0, ...contextStateMessages);
            }
          }
        }
        void recordContextEngineMetric({
          source: "chat_skill_fallback",
          surface: "chat",
          contextState: fallbackContextState,
          tenantId: ctx.tenantId ?? String(ctx.user.currentTenantId ?? ""),
          userId: ctx.user.id,
          conversationId: input.conversationId ?? null,
          projectId: input.projectId ?? null,
          skillId: input.skillId,
          latencyMs: Date.now() - chatContextBuildStartMs,
        }).catch(err => {
          console.warn("[executeSkill] context-engine metric failed:", err);
        });

        // Determine model: skill policy first, conversation model as fallback
        // Build dynamic model requirements based on context
        // skill.executionPolicy may be a raw JSON string from DB — parse if needed
        const parsedPolicy = parseExecutionPolicyRecord(skill.executionPolicy);
        const baseReqs = toUnknownRecord(parsedPolicy?.requirements) ?? {};
        const dynamicReqs: Record<string, unknown> = { ...baseReqs };
        const skillPolicy = parsedPolicy;

        // When reference images are present, require a vision-capable model
        if (hasRefImages) {
          dynamicReqs.supportsVision = true;
        }

        // When skill needs web search (e.g., product reviewers), require web-search model
        if (
          skillPolicy?.requires_web_search ||
          skillPolicy?.requires_citations
        ) {
          dynamicReqs.supportsWebSearch = true;
        }

        // When skill needs thinking mode, require thinking-capable model
        if (
          skillPolicy?.requires_thinking ||
          skillPolicy?.thinking_level_hint === "high" ||
          skillPolicy?.thinking_level_hint === "medium"
        ) {
          dynamicReqs.supportsThinking = true;
        }

        // For product reviews and complex skills: prefer newer, high-capability models
        // by requiring large context + web search + thinking
        const isReviewSkill =
          (skill.category || "").includes("review") ||
          (skill.type || "").includes("review");
        const isComplexTask =
          isReviewSkill || skillPolicy?.thinking_level_hint === "high";
        if (isComplexTask) {
          dynamicReqs.supportsWebSearch = true;
          dynamicReqs.supportsThinking = true;
          // Require 500K+ context to skip gpt-4o-mini (128K) and select
          // newer models like gemini-3-flash (1M) or gpt-5.4 (1M)
          if (
            !dynamicReqs.contextLength ||
            (dynamicReqs.contextLength as number) < 500_000
          ) {
            dynamicReqs.contextLength = 500_000;
          }
        }

        const hasOverrides =
          JSON.stringify(dynamicReqs) !== JSON.stringify(baseReqs);
        if (hasOverrides) {
          console.log(
            `[Orchestrator] model requirements override:`,
            dynamicReqs
          );
        }
        const skillForPolicy = hasOverrides
          ? {
              ...skill,
              executionPolicy: {
                ...(skillPolicy || {}),
                mode: "requirements" as const,
                requirements: dynamicReqs,
              },
            }
          : skill;
        const executionPolicy = await resolveSkillExecutionPolicy({
          skill: skillForPolicy,
          conversationModel,
        });

        // Wire task planner for skill execution tracking
        const plannerResult = await runPlanner({
          sourceType: "skill",
          userId: ctx.user.id,
          tenantId: skillTenantId,
          conversationModel,
          skillSlug: input.skillId,
          executionPolicy: {
            fixedModel: executionPolicy.modelId ?? undefined,
            mode:
              executionPolicy.modelSource === "requirements_match"
                ? "requirements"
                : executionPolicy.modelSource === "conversation" ||
                    executionPolicy.modelSource === "system_default"
                  ? "hybrid"
                  : "fixed",
          },
        });

        // Artifact classification for presentation/report skills
        const plannedTask = plannerResult;
        const plannedTaskRunId = plannedTask?.taskRunId;
        const plannedTaskPlan = plannedTask?.plan;
        const plannedTaskSnapshot = plannedTask?.snapshot;
        if (
          plannedTaskPlan !== undefined &&
          plannedTaskRunId !== undefined
        ) {
          const artifactIntent = classifyArtifactIntent({
            sourceType: "skill",
            skillSlug: input.skillId,
          });
          if (artifactIntent !== "chat_reply") {
            const artifactRoute = selectExecutionRoute({
              artifactIntent,
              complexity: plannedTaskPlan.complexity,
              modelSupportsStructuredOutput: true,
            });
            updateTaskRunArtifact(plannedTaskRunId, {
              artifactIntent,
              executionRoute: artifactRoute.route,
              routeReason: artifactRoute.routeReason,
            }).catch(() => {});
          }
        }

        // Model selection: when dynamic requirements were injected (vision/search),
        // use executionPolicy result which respects those requirements.
        // Otherwise, planner is primary with executionPolicy as fallback.
        let llmModel: string | null;
        if (hasOverrides && executionPolicy.modelId) {
          llmModel = executionPolicy.modelId;
          debugLog(
            "Chat",
            `[executeSkill] model from requirements override: ${llmModel} (matched: ${JSON.stringify(executionPolicy.matchedCapabilities)})`
          );
        } else {
          const plannerResolvedModel = plannedTask?.resolvedModel ?? null;
          llmModel =
            typeof plannerResolvedModel === "string"
              ? plannerResolvedModel
              : executionPolicy.modelId;
        }
        if (!llmModel) {
          return {
            success: false,
            skillId: input.skillId,
            type: "text" as const,
            error:
              "No enabled LLM model available. Please check model settings.",
            message: undefined as string | undefined,
            resultUrl: undefined as string | undefined,
            resultUrls: undefined as string[] | undefined,
          };
        }

        debugLog(
          "Chat",
          `[executeSkill] LLM skill '${input.skillId}' mode='${executionMode}', model=${llmModel}, modelSource=${executionPolicy.modelSource}, refImages=${refImageUrls.length}`
        );
        if (input.skillId === "smart-character-creator-pro") {
          console.info("[executeSkill] smart-character LLM dispatch", {
            model: executionPolicy.modelId,
            modelSource: executionPolicy.modelSource,
            allowFreeModels: executionPolicy.allowFreeModels,
            messageCount: llmMessages.length,
            userPromptLength: userPrompt.length,
            referenceImageCount: refImageUrls.length,
            maxTokens: 2200,
          });
        }

        // Execute with intelligent model-level fallback (tries up to 5 models)
        // Enable thinking mode when skill requires it (sends reasoning.effort="high")
        const skillRequiresThinking =
          parsedPolicy?.requires_thinking === true ||
          parsedPolicy?.thinking_level_hint === "high" ||
          parsedPolicy?.thinking_level_hint === "medium";
        const fallbackResult =
          input.skillId === "smart-character-creator-pro"
            ? await Promise.race([
                executeSkillLlmWithFallback({
                  messages: llmMessages,
                  skillSlug: input.skillId,
                  userId: ctx.user.id,
                  executionPolicy,
                  enableThinking: false,
                  maxModelAttempts: 1,
                  maxTokens: 2200,
                  temperature: 0.35,
                }),
                new Promise<
                  Awaited<ReturnType<typeof executeSkillLlmWithFallback>>
                >(resolve => {
                  setTimeout(() => {
                    resolve({
                      success: false,
                      error:
                        "LLM prompt generation timed out before returning a usable prompt.",
                      inputTokens: 0,
                      outputTokens: 0,
                      attempts: [],
                      totalDurationMs: 85_000,
                      rawData: { usage: { cost: 0 }, timedOut: true },
                    });
                  }, 85_000);
                }),
              ])
            : (
                await executeChatRuntimeTurn({
                  tenantId: skillTenantId,
                  userId: ctx.user.id,
                  objective: userPrompt || `Use ${skill.name}`,
                  skillSlug: input.skillId,
                  executionPolicy,
                  contextPackRequest: {
                    surface: "chat",
                    request: {
                      channel: "chat",
                      userId: ctx.user.id,
                      tenantId: skillTenantId,
                      userMessage: userPrompt || `Use ${skill.name}`,
                      attachments,
                      dynamicParams: executionDynamicParams as Record<
                        string,
                        unknown
                      >,
                      conversationContext: {
                        conversationId: input.conversationId,
                        conversationModel,
                        activePersonaId,
                        publicUrl: ctx.publicUrl ?? undefined,
                        trustedAppContext,
                      },
                    },
                    tenantId: skillTenantId,
                    skillSystemPrompt: skillSystemPrompt
                      ? skillSystemPrompt.substring(0, 12000)
                      : null,
                    knowledgebase: skillKnowledgebase
                      ? skillKnowledgebase.substring(0, 8000)
                      : null,
                    dynamicParams: {
                      ...executionDynamicParams,
                      contextState: fallbackContextState,
                    },
                    label: "chat.executeSkill",
                  },
                  requestLabel: `chat:${input.skillId}`,
                  legacyExecute: async () =>
                    executeSkillLlmWithFallback({
                      messages: llmMessages,
                      skillSlug: input.skillId,
                      userId: ctx.user.id,
                      executionPolicy,
                      enableThinking: skillRequiresThinking || undefined,
                      maxTokens:
                        typeof parsedPolicy?.max_tokens_hint === "number"
                          ? parsedPolicy.max_tokens_hint
                          : undefined,
                    }),
                })
              ).value;

        const fallbackContent =
          typeof fallbackResult.content === "string" ? fallbackResult.content : null;
        const fallbackModel =
          typeof fallbackResult.modelId === "string" ? fallbackResult.modelId : null;
        const fallbackProvider = fallbackResult.provider ?? null;
        if (
          !fallbackResult.success ||
          fallbackContent === null ||
          fallbackModel === null ||
          fallbackProvider === null
        ) {
          // Log attempt history summary
          const attemptSummary = fallbackResult.attempts
            .map(
              a =>
                `#${a.attempt} ${a.providerName}/${a.modelId} → ${a.errorType || "no_provider"} (${a.durationMs}ms)`
            )
            .join("; ");
          console.error(
            `[executeSkill] All models failed for '${input.skillId}': ${attemptSummary}`
          );

          return {
            success: false,
            skillId: input.skillId,
            type: "text" as const,
            error:
              fallbackResult.error ||
              "LLM skill execution failed after all model attempts",
            message: undefined as string | undefined,
            resultUrl: undefined as string | undefined,
            resultUrls: undefined as string[] | undefined,
          };
        }

        // Success — extract results from the successful attempt
        const rawContent = fallbackContent;
        const usedModel = fallbackModel;
        const provider = fallbackProvider;
        const smartCharacterValidation =
          input.skillId === "smart-character-creator-pro"
            ? validateSmartCharacterPromptOutput(rawContent)
            : null;
        const invalidSmartCharacterReason =
          extractInvalidSmartCharacterPromptReason(smartCharacterValidation);
        if (invalidSmartCharacterReason !== null) {
          console.error(
            `[executeSkill] Smart character skill returned invalid prompt output: ${invalidSmartCharacterReason}`,
            {
              modelId: fallbackResult.modelId,
              providerName: fallbackResult.provider?.providerName,
              contentLength: rawContent.length,
              contentPreview: rawContent.slice(0, 240),
            }
          );

          return {
            success: false,
            skillId: input.skillId,
            type: "text" as const,
            error: invalidSmartCharacterReason,
            message: undefined as string | undefined,
            resultUrl: undefined as string | undefined,
            resultUrls: undefined as string[] | undefined,
          };
        }

        const content =
          extractValidSmartCharacterPromptContent(smartCharacterValidation) ??
          rawContent;
        const inputTokens = fallbackResult.inputTokens ?? 0;
        const outputTokens = fallbackResult.outputTokens ?? 0;

        // Log if fallback was needed
        if (fallbackResult.attempts.length > 1) {
          const failedAttempts = fallbackResult.attempts.filter(
            a => !a.success
          );
          console.info(
            `[executeSkill] Skill '${input.skillId}' succeeded on attempt ${fallbackResult.attempts.length} ` +
              `(${provider.providerName}/${usedModel}) after ${failedAttempts.length} failed attempt(s): ` +
              failedAttempts
                .map(a => `${a.providerName}/${a.modelId}→${a.errorType}`)
                .join(", ")
          );
        }

        // Settle the fixed skill price once the model result is successful.
        const usageCost = (
          fallbackResult.rawData?.usage as { cost?: number } | undefined
        )?.cost;
        const settlement = await settleSkillRun({
          runId: skillRunId,
          userId: ctx.user.id,
          tenantId: skillTenantId,
          skillSlug: input.skillId,
          description: `Skill run: ${skill.name}`,
          metadata: {
            runtimeKind: "llm",
            llmModel: usedModel,
            providerName: provider.providerName,
            originSurface: "chat",
            inputTokens,
            outputTokens,
            providerCostUsd: usageCost,
          },
        });
        const creditsUsed = settlement.totalCredits;

        // Record step attempt for planner tracking
        if (
          plannedTaskPlan !== undefined &&
          plannedTaskRunId !== undefined
        ) {
          recordStepAttempt({
            taskRunId: plannedTaskRunId,
            plan: plannedTaskPlan,
            model: usedModel,
            provider: provider.providerName,
            inputTokens,
            outputTokens,
            costUsd: usageCost?.toString(),
            snapshot: plannedTaskSnapshot,
            creditsUsed,
          }).catch(() => {});
        }

        // Save as assistant message in conversation
        const conversationId = input.conversationId;
        if (typeof conversationId === "number") {
          try {
            await createMessage({
              conversationId,
              role: "assistant",
              content,
              inputTokens,
              outputTokens,
              creditsUsed: creditsUsed.toString(),
              modelUsed: usedModel,
              skillUsed: input.skillId,
            });
          } catch (err) {
            console.error(
              "[executeSkill] Failed to save LLM skill message:",
              err
            );
          }
        }

        return {
          success: true,
          skillId: input.skillId,
          type: "text" as const,
          message: content,
          creditsUsed,
          resultUrl: undefined as string | undefined,
          resultUrls: undefined as string[] | undefined,
          error: undefined as string | undefined,
        };
      }

      // Use the user's session token for media generation (from context)
      // This ensures the Python backend receives a valid token signed with the same secret
      const userToken =
        ctx.userToken || createSkillToken(ctx.user.id, ctx.tenantId);

      // Resolve referenceImageUrls: prefer top-level input, fall back to dynamicParams.reference_images
      const resolvedRefImageUrls: string[] | undefined =
        referenceImageUrls.length > 0
          ? referenceImageUrls
          : (Array.isArray(mergedExtraParams.reference_images)
              ? (mergedExtraParams.reference_images as unknown[]).filter(
                  (u): u is string => typeof u === "string" && u.length > 0
                )
              : undefined) || undefined;

      // Python skills: run asynchronously to prevent HTTP timeout (Cloudflare 100s limit).
      // We return a taskId immediately; the client polls chat.getSkillTaskResult until done.
      if (isPythonMode) {
        const skillCreditCost =
          normalizeSkillRevenuePricing(skill).totalCredits;
        if (skillCreditCost > 0) {
          const hasCredits = await hasEnoughCredits(
            ctx.user.id,
            skillCreditCost
          );
          if (!hasCredits) {
            return {
              success: false,
              skillId: input.skillId,
              type: "text" as const,
              error: `Insufficient credits. Need ${skillCreditCost} credit${skillCreditCost === 1 ? "" : "s"} to run this skill.`,
              message: undefined as string | undefined,
              resultUrl: undefined as string | undefined,
              resultUrls: undefined as string[] | undefined,
            };
          }
        }

        const skillParams = {
          prompt: input.prompt || "",
          model: requestedSkillModel,
          aspectRatio: inferredAspectRatio,
          numImages:
            input.numImages ??
            (mergedExtraParams.numImages !== undefined
              ? Number(mergedExtraParams.numImages)
              : undefined),
          duration:
            input.duration ??
            (mergedExtraParams.duration !== undefined
              ? Number(mergedExtraParams.duration)
              : undefined),
          voice: input.voice,
          quality: (input.quality ?? mergedExtraParams.quality) as
            string | undefined,
          style: (input.style ?? mergedExtraParams.style) as string | undefined,
          referenceImageUrls: resolvedRefImageUrls,
          referenceStyleUrl: input.referenceStyleUrl,
          resolution: input.resolution,
          apiConfig: input.apiConfig,
          extraParams: mergedExtraParams,
          publicUrl: ctx.publicUrl ?? undefined,
          runId: skillRunId,
        };

        const userId = ctx.user.id;
        const { taskId } = await startPythonSkillTask(
          skill,
          skillParams,
          userId,
          ctx.tenantId ?? ""
        );

        return {
          success: true,
          skillId: input.skillId,
          type: "text" as const,
          isAsync: true,
          taskId,
          message:
            "⏳ กำลังประมวลผล — Python skill กำลังทำงานในพื้นหลัง กรุณารอสักครู่...",
          resultUrl: undefined as string | undefined,
          resultUrls: undefined as string[] | undefined,
        };
      }

      // Execute the skill (media generation and python skills)
      // When params come from a dynamic form (dynamicParams), they arrive in mergedExtraParams
      // rather than as top-level inputs. Fall back to mergedExtraParams values so form-submitted
      // aspectRatio, numImages, duration, quality, style are honoured.
      let result = await executeSkill(
        skill,
        {
          prompt: input.prompt || "",
          model: requestedSkillModel,
          aspectRatio: inferredAspectRatio,
          numImages:
            input.numImages ??
            (mergedExtraParams.numImages !== undefined
              ? Number(mergedExtraParams.numImages)
              : undefined),
          duration:
            input.duration ??
            (mergedExtraParams.duration !== undefined
              ? Number(mergedExtraParams.duration)
              : undefined),
          voice: input.voice,
          quality: (input.quality ?? mergedExtraParams.quality) as
            string | undefined,
          style: (input.style ?? mergedExtraParams.style) as string | undefined,
          referenceImageUrls: resolvedRefImageUrls,
          referenceStyleUrl: input.referenceStyleUrl,
          resolution: input.resolution,
          apiConfig: input.apiConfig,
          extraParams: mergedExtraParams,
          publicUrl: ctx.publicUrl ?? undefined,
          runId: skillRunId,
        },
        ctx.user.id,
        userToken,
        ctx.tenantId ?? undefined
      );

      // Handle structured actions from Python skills (e.g. ISC create_skill)
      const skillCreateAction = parseSkillCreateAction(result._action);
      if (result.success && skillCreateAction) {
        const createResult = await handleIscCreateSkill(
          skillCreateAction,
          ctx.user.id
        );
        const savedSkillId =
          "skillId" in createResult ? createResult.skillId : undefined;
        const createFailureReason =
          "reason" in createResult ? createResult.reason : undefined;
        if (savedSkillId !== undefined) {
          result = {
            ...result,
            message:
              (result.message ?? "") +
              `\n\n✅ **Skill saved** (id: ${savedSkillId}) — visible in your Skills panel.`,
          };
        } else {
          result = {
            ...result,
            message:
              (result.message ?? "") +
              `\n\n⚠️ **Could not save skill**: ${createFailureReason ?? "Unknown error"}`,
          };
        }
      }

      // Persist the media result as an assistant message in the conversation
      const conversationId = input.conversationId;
      if (typeof conversationId === "number" && result.success) {
        try {
          let content = "";
          let attachments: MessageAttachment[] = [];

          const resultUrls = result.resultUrls ?? [];
          if (result.type === "image" && resultUrls.length > 0) {
            content = `Generated image${resultUrls.length > 1 ? "s" : ""}:\n\n${resultUrls.map((url: string) => `![Generated Image](${url})`).join("\n\n")}`;
            attachments = resultUrls.map((url: string, i: number) => ({
              type: "image" as const,
              url,
              name: `generated-image-${i + 1}.png`,
            }));
          } else if (result.type === "video" && result.isAsync) {
            content = `Video generation started. ${result.message || ""}\n\nYou can check the progress in the Media History page.`;
          } else {
            const resultUrl = result.resultUrl;
            if (resultUrl) {
            content =
              result.type === "image"
                ? `Generated image:\n\n![Generated Image](${resultUrl})`
                : `Generated ${result.type}:\n\n[View ${result.type}](${resultUrl})`;
            if (result.type === "image") {
              attachments = [
                {
                  type: "image",
                  url: resultUrl,
                  name: "generated-image.png",
                },
              ];
            }
            } else {
              content = result.message || "Media generated successfully!";
            }
          }

          if (result.creditsUsed) {
            content += `\n\n*Credits used: ${result.creditsUsed}*`;
          }

          await createMessage({
            conversationId,
            role: "assistant",
            content,
            attachments: attachments.length > 0 ? attachments : undefined,
            skillUsed: input.skillId,
            creditsUsed: result.creditsUsed
              ? String(result.creditsUsed)
              : undefined,
          });
        } catch (err) {
          console.error("[executeSkill] Failed to save media message:", err);
        }
      }

      return result;
    }),

  /**
   * Estimate credit cost for skill execution
   */
  estimateSkillCost: protectedProcedure
    .input(
      z.object({
        skillId: z.string(),
        model: z.string().optional(),
        numImages: z.number().optional(),
        duration: z.number().optional(),
      })
    )
    .query(async ({ input }) => {
      // Use getSkillByIdOrType to support both skill IDs and skill types
      const skill = getSkillByIdOrType(input.skillId);

      if (!skill) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Skill '${input.skillId}' not found`,
        });
      }

      const cost = estimateSkillCost(skill, {
        prompt: "",
        model: input.model,
        numImages: input.numImages,
        duration: input.duration,
      });

      return {
        skillId: input.skillId,
        skillName: skill.name,
        estimatedCredits: cost,
        model: input.model || skill.defaultModel,
      };
    }),

  /**
   * Add skill/media credits to conversation total
   * Called after skill execution (image/video/audio generation) to track usage
   */
  addSkillCreditsToConversation: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        creditsUsed: z.number().min(0),
        skillUsed: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Verify conversation ownership
      const conversation = await getConversationById(
        input.conversationId,
        ctx.user.id
      );
      if (!conversation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }

      // Update conversation total credits
      if (input.creditsUsed > 0) {
        await updateConversationCredits(
          input.conversationId,
          input.creditsUsed
        );
        debugLog("Chat", "Added skill credits to conversation", {
          conversationId: input.conversationId,
          creditsUsed: input.creditsUsed,
          skillUsed: input.skillUsed,
        });
      }

      return { success: true, creditsAdded: input.creditsUsed };
    }),

  /** Poll the canonical worker_jobs result of an async skill task. */
  getSkillTaskResult: protectedProcedure
    .input(z.object({ taskId: z.string().max(200) }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        return { status: "not_found" as const, skillId: "", result: null };
      const [job] = await db
        .select({
          status: workerJobs.status,
          inputJson: workerJobs.inputJson,
          outputJson: workerJobs.outputJson,
          failureReason: workerJobs.failureReason,
        })
        .from(workerJobs)
        .where(
          and(
            eq(workerJobs.id, input.taskId),
            eq(
              workerJobs.tenantId,
              ctx.tenantId ?? String(ctx.user.currentTenantId ?? "")
            ),
            eq(workerJobs.requestedByUserId, ctx.user.id),
            eq(workerJobs.jobType, "skill.execute")
          )
        )
        .limit(1);
      if (!job) {
        return { status: "not_found" as const, skillId: "", result: null };
      }
      const inputJson =
        job.inputJson && typeof job.inputJson === "object"
          ? (job.inputJson as Record<string, unknown>)
          : {};
      const outputJson =
        job.outputJson && typeof job.outputJson === "object"
          ? (job.outputJson as Record<string, unknown>)
          : {};
      const result = outputJson.skillExecutionResult as
        SkillExecutionResult | undefined;
      const status = [
        "succeeded",
        "completed",
        "failed",
        "cancelled",
        "canceled",
        "expired",
      ].includes(job.status)
        ? "done"
        : "running";
      return {
        status,
        skillId: typeof inputJson.skillId === "string" ? inputJson.skillId : "",
        result:
          result ??
          (job.failureReason
            ? {
                success: false,
                skillId:
                  typeof inputJson.skillId === "string"
                    ? inputJson.skillId
                    : "",
                type: "text" as const,
                error: presentCustomerError(
                  new Error(job.failureReason),
                  "Skill execution failed. Please try again.",
                ),
              }
            : null),
      };
    }),

  /**
   * Confirm orchestration parameters and execute skill directly.
   * Called by OrchestrationConfirmForm after user fills missing fields.
   * Feature 045: Hybrid Skill Orchestrator (Section 11).
   */
  confirmOrchestration: protectedProcedure
    .input(
      z.object({
        conversationId: z.number(),
        skillId: z.string(),
        params: z
          .record(z.unknown())
          .refine(
            v => JSON.stringify(v).length < 50_000,
            "Params payload too large (max 50 KB)"
          ),
        traceId: z.string(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // 1. Verify conversation ownership
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      const [conv] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, input.conversationId),
            eq(conversations.userId, ctx.user.id)
          )
        )
        .limit(1);

      if (!conv) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Conversation not found",
        });
      }

      // 2. Look up skill and execute
      const { getSkillByIdAsync } = await import("../services/skillRegistry");
      const { startSkillTask } = await import("../services/skillExecutor");
      const skillDef = await getSkillByIdAsync(input.skillId);
      if (!skillDef) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Skill not found: ${input.skillId}`,
        });
      }

      // 3. Execute skill with confirmed params
      const execParams = {
        prompt:
          (input.params.prompt as string) ||
          (input.params.topic as string) ||
          (input.params.content as string) ||
          "",
        conversationId: input.conversationId.toString(),
        extraParams: input.params as Record<string, any>,
        traceId: input.traceId,
      };

      const { taskId } = await startSkillTask(
        skillDef,
        execParams,
        ctx.user.id,
        ctx.tenantId ?? ""
      );

      return {
        type: "orchestration_result" as const,
        sections: [
          {
            skillId: input.skillId,
            type: "text",
            content: `งานถูกส่งเข้าคิวกลางแล้ว (taskId: ${taskId})`,
            urls: undefined,
            creditsUsed: 0,
            durationMs: 0,
          },
        ],
        totalCreditsUsed: 0,
        traceId: input.traceId,
      };
    }),
});
