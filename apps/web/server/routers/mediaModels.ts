/**
 * Media Models tRPC Router
 * CRUD operations for AI generation models (Nano Banana Pro, Flux, Veo, etc.)
 */

import { z } from "zod";
import { router, adminProcedure, protectedProcedure } from "../_core/trpc";
import { db } from "../db";
import { mediaModels, mediaProviders } from "../../drizzle/schema";
import { eq, asc, desc, and, ilike, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { clearModelCache } from "../services/modelRegistry";
import {
  filterModelsByMcpProviderAccess,
  filterModelsByDisabledProviders,
  getStaticFallbackModels,
  getStaticModelById,
} from "../services/modelRegistry";
import { listConnectedMcpProviderKeys } from "../services/mcpConnectionService";
import { resolveVerticalDramaCapabilities, deriveModelResolutionOptions } from "../services/modelRegistry";
import { clearSkillRegistryCache } from "../services/skillRegistry";
import { suggestModel } from "./modelSuggestTool";
import { getModelsByTypeAsync } from "../services/modelRegistry";
import { decrypt } from "../services/crypto";
import {
  normalizeMediaProviderName,
  sanitizeMediaModelConfigJson,
} from "../services/mediaProviderUtils";
import { getReadyCodexMediaImageRunner } from "../services/codexMediaImageRunnerService";
import {
  getMediaModelResolutionCounters,
  resetMediaModelResolutionCounters,
} from "../services/mediaGenerationService";
import {
  getModelRegistryCounters,
  resetModelRegistryCounters,
} from "../services/modelRegistry";
import {
  getMediaModelLookupCounters,
  resetMediaModelLookupCounters,
} from "./media";

// Zod schemas
const mediaModelTypeSchema = z.enum(["image", "video", "audio"]);

const adminModelListFiltersSchema = z.object({
  type: mediaModelTypeSchema.optional(),
  provider: z.string().optional(),
  search: z.string().optional(),
  includeDisabled: z.boolean().default(true),
});

const createModelSchema = z.object({
  modelId: z.string().min(1).max(128),
  name: z.string().min(1).max(128),
  description: z.string().optional(),
  modelType: mediaModelTypeSchema,
  provider: z.string().min(1).max(64),
  aliases: z.array(z.string()).default([]),
  creditCost: z.number().int().min(0).default(10),
  aspectRatios: z.array(z.string()).optional(),
  sizes: z.array(z.string()).optional(),
  durations: z.array(z.number()).optional(),
  voices: z.array(z.string()).optional(),
  thinkingModeDefault: z.string().min(1).max(32).default("none"),
  thinkingModes: z.array(z.string().min(1).max(32)).default(["none"]),
  configJson: z.record(z.any()).optional(),
  isEnabled: z.boolean().default(true),
  priority: z.number().int().default(99),
  sortOrder: z.number().int().default(0),
});

const updateModelSchema = z.object({
  id: z.number(),
  modelId: z.string().min(1).max(128).optional(),
  name: z.string().min(1).max(128).optional(),
  description: z.string().nullable().optional(),
  modelType: mediaModelTypeSchema.optional(),
  provider: z.string().min(1).max(64).optional(),
  aliases: z.array(z.string()).optional(),
  creditCost: z.number().int().min(0).optional(),
  aspectRatios: z.array(z.string()).nullable().optional(),
  sizes: z.array(z.string()).nullable().optional(),
  durations: z.array(z.number()).nullable().optional(),
  voices: z.array(z.string()).nullable().optional(),
  thinkingModeDefault: z.string().min(1).max(32).optional(),
  thinkingModes: z.array(z.string().min(1).max(32)).optional(),
  configJson: z.record(z.any()).nullable().optional(),
  isEnabled: z.boolean().optional(),
  priority: z.number().int().optional(),
  sortOrder: z.number().int().optional(),
});

const optionsSourceSchema = z.object({
  type: z.enum(["provider_api", "public_api"]),
  endpoint: z.string().min(1).max(500),
  method: z.enum(["GET", "POST"]).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  queryParam: z.string().max(120).optional(),
  body: z.unknown().optional(),
  itemsPath: z.string().max(120).optional(),
  valueField: z.string().max(120).optional(),
  labelField: z.string().max(120).optional(),
  valueTransform: z.enum(["none", "before_dash"]).optional(),
  cacheTtlSeconds: z.number().int().min(1).max(86400).optional(),
});

type ModelFieldOption = {
  value: string;
  label: string;
};

type MediaProviderStatusRow = {
  providerName: string;
  displayName: string;
  isEnabled: boolean;
  hasApiKey: boolean;
  lastTestResult: { success?: boolean; message?: string } | null;
};

type MediaModelProviderReadiness =
  | "ready"
  | "provider_not_found"
  | "provider_disabled"
  | "missing_api_key"
  | "test_failed";

type AdminModelFilterInput = z.infer<typeof adminModelListFiltersSchema> | undefined;

type AdminModelListCandidate = {
  modelId: string;
  name: string;
  modelType: "image" | "video" | "audio";
  provider: string;
  isEnabled: boolean;
  aliases?: string[] | null;
  configJson?: Record<string, unknown> | null;
};

type PublicMediaModelRow = Pick<
  typeof mediaModels.$inferSelect,
  | "id"
  | "modelId"
  | "name"
  | "description"
  | "modelType"
  | "provider"
  | "creditCost"
  | "aspectRatios"
  | "sizes"
  | "durations"
  | "voices"
  | "thinkingModeDefault"
  | "thinkingModes"
  | "priority"
  | "configJson"
>;
type PublicMediaProviderRow = Pick<
  typeof mediaProviders.$inferSelect,
  "providerName" | "isEnabled"
>;

const modelFieldOptionsCache = new Map<string, { expiresAt: number; options: ModelFieldOption[] }>();

function getProviderReadiness(provider: MediaProviderStatusRow | undefined): {
  providerReady: boolean;
  providerReadiness: MediaModelProviderReadiness;
  providerReadinessMessage: string | null;
  providerDisplayName: string | null;
} {
  if (!provider) {
    return {
      providerReady: false,
      providerReadiness: "provider_not_found",
      providerReadinessMessage: "Provider record not found",
      providerDisplayName: null,
    };
  }

  if (!provider.isEnabled) {
    return {
      providerReady: false,
      providerReadiness: "provider_disabled",
      providerReadinessMessage: "Provider is disabled",
      providerDisplayName: provider.displayName,
    };
  }

  const usesCodexRunner = normalizeMediaProviderName(provider.providerName) === "codex_runner";
  if (!usesCodexRunner && !provider.hasApiKey) {
    return {
      providerReady: false,
      providerReadiness: "missing_api_key",
      providerReadinessMessage: "Provider has no API key configured",
      providerDisplayName: provider.displayName,
    };
  }

  if (!usesCodexRunner && provider.lastTestResult && provider.lastTestResult.success === false) {
    return {
      providerReady: false,
      providerReadiness: "test_failed",
      providerReadinessMessage: provider.lastTestResult.message || "Latest provider health test failed",
      providerDisplayName: provider.displayName,
    };
  }

  return {
    providerReady: true,
    providerReadiness: "ready",
    providerReadinessMessage: usesCodexRunner
      ? "Requires a ready, authenticated Codex CLI Runner in the requesting tenant."
      : provider.lastTestResult?.message || null,
    providerDisplayName: provider.displayName,
  };
}

function getPathValue(source: unknown, path: string): unknown {
  if (!path) return source;
  const segments = path.split(".").filter(Boolean);
  let current: unknown = source;
  for (const segment of segments) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function dedupeFieldOptions(options: ModelFieldOption[]): ModelFieldOption[] {
  const seen = new Set<string>();
  const deduped: ModelFieldOption[] = [];
  for (const option of options) {
    const key = option.value.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(option);
  }
  return deduped;
}

function normalizeCatalogLookupKey(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

function matchesAdminModelFilters(
  model: AdminModelListCandidate,
  input: AdminModelFilterInput,
): boolean {
  if (input?.type && model.modelType !== input.type) {
    return false;
  }

  if (input?.provider && normalizeMediaProviderName(model.provider) !== normalizeMediaProviderName(input.provider)) {
    return false;
  }

  if (input && input.includeDisabled === false && !model.isEnabled) {
    return false;
  }

  const search = input?.search?.trim().toLowerCase();
  if (search) {
    const name = model.name.toLowerCase();
    const modelId = model.modelId.toLowerCase();
    const provider = model.provider.toLowerCase();
    const aliases = Array.isArray(model.aliases)
      ? model.aliases.join(" ").toLowerCase()
      : "";
    const configJson = model.configJson && typeof model.configJson === "object"
      ? JSON.stringify(model.configJson).toLowerCase()
      : "";
    if (
      !name.includes(search) &&
      !modelId.includes(search) &&
      !provider.includes(search) &&
      !aliases.includes(search) &&
      !configJson.includes(search)
    ) {
      return false;
    }
  }

  return true;
}

function collectStaticModelLookupKeys(
  modelId: string,
  configJson: Record<string, unknown> | null | undefined,
): string[] {
  const keys = new Set<string>();

  const addKey = (value: unknown) => {
    if (typeof value !== "string") {
      return;
    }
    const trimmed = value.trim();
    if (trimmed) {
      keys.add(trimmed);
    }
  };

  addKey(modelId);
  if (configJson && typeof configJson === "object") {
    addKey(configJson.kieModelId);
    addKey(configJson.providerModelId);
    addKey(configJson.modelId);

    const apiConfig = configJson.apiConfig;
    if (apiConfig && typeof apiConfig === "object") {
      const apiConfigRecord = apiConfig as Record<string, unknown>;
      addKey(apiConfigRecord.kieModelId);
      addKey(apiConfigRecord.providerModelId);
      addKey(apiConfigRecord.modelId);
    }
  }

  return Array.from(keys);
}

function findStaticModelConfigJson(
  modelId: string,
  configJson: Record<string, unknown> | null | undefined,
): Record<string, unknown> | undefined {
  for (const candidate of collectStaticModelLookupKeys(modelId, configJson)) {
    const staticConfig = getStaticModelById(candidate)?.configJson;
    if (staticConfig) {
      return staticConfig;
    }
  }
  return undefined;
}

function mergeStaticModelConfigJson(
  modelId: string,
  configJson: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  const staticConfig = findStaticModelConfigJson(modelId, configJson);
  const dbConfig = configJson && typeof configJson === "object" ? configJson : null;

  if (!staticConfig && !dbConfig) {
    return null;
  }

  return {
    ...(staticConfig ?? {}),
    ...(dbConfig ?? {}),
  };
}

function applyOptionValueTransform(value: unknown, transform?: "none" | "before_dash"): string {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  if (transform === "before_dash") {
    return trimmed.split(/\s*-\s*/, 1)[0]?.trim() || trimmed;
  }
  return trimmed;
}

function interpolateTemplateValue(template: unknown, query: string): unknown {
  if (typeof template === "string") {
    return template.replaceAll("{{query}}", query);
  }
  if (Array.isArray(template)) {
    return template.map((entry) => interpolateTemplateValue(entry, query));
  }
  if (!template || typeof template !== "object") {
    return template;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(template as Record<string, unknown>)) {
    out[key] = interpolateTemplateValue(value, query);
  }
  return out;
}

async function resolveProviderConnection(providerName: string): Promise<{ baseUrl: string; apiKey: string } | null> {
  const normalizedProviderName = normalizeMediaProviderName(providerName);
  const providers = await db
    .select({
      providerName: mediaProviders.providerName,
      baseUrl: mediaProviders.baseUrl,
      apiKeyEncrypted: mediaProviders.apiKeyEncrypted,
    })
    .from(mediaProviders)
    .limit(200);

  const provider = providers.find((candidate: { providerName: string | null }) => (
    normalizeMediaProviderName(candidate.providerName) === normalizedProviderName
  ));

  if (!provider?.baseUrl || !provider.apiKeyEncrypted) {
    return null;
  }

  const apiKey = decrypt(provider.apiKeyEncrypted);
  if (!apiKey) {
    return null;
  }

  return {
    baseUrl: provider.baseUrl,
    apiKey,
  };
}

async function fetchFieldOptionsFromSource(
  providerName: string,
  source: z.infer<typeof optionsSourceSchema>,
  query?: string,
): Promise<ModelFieldOption[]> {
  const endpointRaw = source.endpoint.trim();
  if (!endpointRaw) return [];

  const sourceType = source.type;
  const method = source.method === "POST" ? "POST" : "GET";
  const itemsPath = source.itemsPath || "data";
  const valueField = source.valueField || "id";
  const labelField = source.labelField || "name";
  const valueTransform = source.valueTransform || "none";
  const cacheTtlSeconds = source.cacheTtlSeconds && source.cacheTtlSeconds > 0 ? source.cacheTtlSeconds : 300;

  const cacheKey = `${sourceType}|${providerName}|${endpointRaw}|${method}|${itemsPath}|${valueField}|${labelField}|${valueTransform}|${query || ""}`;
  const now = Date.now();
  const cached = modelFieldOptionsCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.options;
  }

  let url: URL;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (sourceType === "provider_api") {
    if (/^https?:\/\//i.test(endpointRaw)) return [];
    if (endpointRaw.startsWith("//")) return [];
    if (endpointRaw.includes("..")) return [];

    const connection = await resolveProviderConnection(providerName);
    if (!connection) return [];
    url = new URL(endpointRaw.replace(/^\//, ""), `${connection.baseUrl.replace(/\/$/, "")}/`);
    const normalizedProviderName = providerName.trim().toLowerCase();
    if (normalizedProviderName === "elevenlabs") {
      headers["xi-api-key"] = connection.apiKey;
    } else {
      headers.Authorization = `Bearer ${connection.apiKey}`;
    }
  } else {
    if (!/^https:\/\//i.test(endpointRaw)) return [];
    if (endpointRaw.includes("..")) return [];
    url = new URL(endpointRaw);
  }

  if (query && source.queryParam && source.queryParam.trim().length > 0) {
    url.searchParams.set(source.queryParam.trim(), query);
  }

  if (method === "POST") {
    headers["Content-Type"] = "application/json";
  }

  if (source.headers) {
    for (const [key, value] of Object.entries(source.headers)) {
      const headerValue = typeof value === "string" ? value.trim() : "";
      if (headerValue) {
        headers[key] = headerValue;
      }
    }
  }

  const payload = method === "POST"
    ? interpolateTemplateValue(source.body ?? {}, query ?? "")
    : undefined;

  const response = await fetch(url.toString(), {
    method,
    headers,
    ...(method === "POST" ? { body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok) {
    return [];
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    return [];
  }

  const items = itemsPath ? getPathValue(parsed, itemsPath) : parsed;
  if (!Array.isArray(items)) {
    return [];
  }

  const options: ModelFieldOption[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const valueRaw = getPathValue(item, valueField);
    const labelRaw = getPathValue(item, labelField);
    const value = applyOptionValueTransform(valueRaw, valueTransform);
    const label = typeof labelRaw === "string" ? labelRaw.trim() : value;
    if (!value) continue;
    options.push({ value, label: label || value });
  }

  const deduped = dedupeFieldOptions(options);
  modelFieldOptionsCache.set(cacheKey, {
    expiresAt: now + cacheTtlSeconds * 1000,
    options: deduped,
  });
  return deduped;
}

export const mediaModelsRouter = router({
  // ==================== Admin Operations ====================

  /**
   * List all models (admin)
   */
  adminList: adminProcedure
    .input(adminModelListFiltersSchema.optional())
    .query(async ({ ctx, input }) => {
      try {
        const conditions = [];

        if (input?.type) {
          conditions.push(eq(mediaModels.modelType, input.type));
        }

        if (input?.provider) {
          conditions.push(eq(mediaModels.provider, input.provider));
        }

        if (!input?.includeDisabled) {
          conditions.push(eq(mediaModels.isEnabled, true));
        }

        if (input?.search) {
          const searchLike = `%${input.search}%`;
          conditions.push(
            sql`(${mediaModels.name} ILIKE ${searchLike} OR ${mediaModels.modelId} ILIKE ${searchLike} OR ${mediaModels.provider} ILIKE ${searchLike} OR ${mediaModels.aliases}::text ILIKE ${searchLike} OR ${mediaModels.configJson}::text ILIKE ${searchLike})`
          );
        }

        const models = await db
          .select()
          .from(mediaModels)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(asc(mediaModels.sortOrder), asc(mediaModels.priority));

        const providers = await db
          .select({
            providerName: mediaProviders.providerName,
            displayName: mediaProviders.displayName,
            isEnabled: mediaProviders.isEnabled,
            hasApiKey: mediaProviders.hasApiKey,
            lastTestResult: mediaProviders.lastTestResult,
          })
          .from(mediaProviders)
          .orderBy(asc(mediaProviders.sortOrder), asc(mediaProviders.displayName));

        const providerRows = providers as MediaProviderStatusRow[];
        const providersByName = new Map<string, MediaProviderStatusRow>(
          providerRows.map((provider: MediaProviderStatusRow) => [normalizeMediaProviderName(provider.providerName), provider]),
        );

        return models.map((model: typeof models[number]) => {
          const provider = providersByName.get(normalizeMediaProviderName(model.provider));
          const readiness = getProviderReadiness(provider);
          return {
            ...model,
            configJson: mergeStaticModelConfigJson(model.modelId, model.configJson as Record<string, unknown> | null | undefined),
            ...readiness,
            providerConfigFound: Boolean(provider),
          };
        });
      } catch (error: any) {
        // Same rule as the public `list` below: a failure must NOT be
        // reported as an empty catalog. An admin looking at a silently-empty
        // model list is one click away from re-seeding or pruning a catalog
        // that was never actually missing.
        console.error("[MediaModels] List query failed:", error?.message);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to load media models",
          cause: error,
        });
      }
    }),

  /**
   * List static fallback model templates that are not yet imported into the DB.
   */
  adminTemplates: adminProcedure
    .input(adminModelListFiltersSchema.optional())
    .query(async ({ ctx, input }) => {
      try {
        const [existingRows, providers] = await Promise.all([
          db
            .select({ modelId: mediaModels.modelId })
            .from(mediaModels),
          db
            .select({
              providerName: mediaProviders.providerName,
              displayName: mediaProviders.displayName,
              isEnabled: mediaProviders.isEnabled,
              hasApiKey: mediaProviders.hasApiKey,
              lastTestResult: mediaProviders.lastTestResult,
            })
            .from(mediaProviders)
            .orderBy(asc(mediaProviders.sortOrder), asc(mediaProviders.displayName)),
        ]);

        const existingModelIds = new Set(
          existingRows.map((row: { modelId: string | null }) => normalizeCatalogLookupKey(row.modelId)),
        );

        const providerRows = providers as MediaProviderStatusRow[];
        const providersByName = new Map<string, MediaProviderStatusRow>(
          providerRows.map((provider: MediaProviderStatusRow) => [normalizeMediaProviderName(provider.providerName), provider]),
        );

        return getStaticFallbackModels()
          .map((template) => {
            const provider = providersByName.get(normalizeMediaProviderName(template.provider));
            const readiness = getProviderReadiness(provider);

            return {
              modelId: template.id,
              name: template.name,
              description: template.description || null,
              modelType: template.type,
              provider: normalizeMediaProviderName(template.provider),
              aliases: template.aliases,
              creditCost: template.creditCost,
              aspectRatios: template.aspectRatios ?? null,
              sizes: template.sizes ?? null,
              durations: template.durations ?? null,
              voices: template.voices ?? null,
              configJson: template.configJson ?? null,
              isEnabled: template.isEnabled !== false,
              priority: template.priority ?? 99,
              sortOrder: template.priority ?? 99,
              providerConfigFound: Boolean(provider),
              ...readiness,
            };
          })
          .filter((template) => !existingModelIds.has(normalizeCatalogLookupKey(template.modelId)))
          .filter((template) => matchesAdminModelFilters(template, input))
          .sort((a, b) => (
            a.modelType.localeCompare(b.modelType)
            || a.sortOrder - b.sortOrder
            || a.priority - b.priority
            || a.name.localeCompare(b.name)
          ));
      } catch (error: any) {
        // See `list`'s catch — never render a failure as "no templates".
        console.error("[MediaModels] Template query failed:", error?.message);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to load media model templates",
          cause: error,
        });
      }
    }),

  /**
   * Get single model by ID
   */
  adminGet: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const [model] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.id, input.id));

      if (!model) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Model not found",
        });
      }

      return {
        ...model,
        configJson: mergeStaticModelConfigJson(model.modelId, model.configJson as Record<string, unknown> | null | undefined),
      };
    }),

  /**
   * Get model by modelId
   */
  getByModelId: adminProcedure
    .input(z.object({ modelId: z.string() }))
    .query(async ({ input }) => {
      const [model] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.modelId, input.modelId));

      return model
        ? {
          ...model,
          configJson: mergeStaticModelConfigJson(model.modelId, model.configJson as Record<string, unknown> | null | undefined),
        }
        : null;
    }),

  /**
   * Create new model
   */
  create: adminProcedure
    .input(createModelSchema)
    .mutation(async ({ input }) => {
      const configJson = sanitizeMediaModelConfigJson(input.configJson as Record<string, unknown> | null | undefined);

      // Check if modelId already exists
      const [existing] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.modelId, input.modelId));

      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `Model with ID '${input.modelId}' already exists`,
        });
      }

      const [model] = await db
        .insert(mediaModels)
        .values({
          modelId: input.modelId,
          name: input.name,
          description: input.description,
          modelType: input.modelType,
          provider: normalizeMediaProviderName(input.provider),
          aliases: input.aliases,
          creditCost: input.creditCost,
          aspectRatios: input.aspectRatios,
          sizes: input.sizes,
          durations: input.durations,
          voices: input.voices,
          thinkingModeDefault: input.thinkingModeDefault,
          thinkingModes: input.thinkingModes,
          configJson,
          isEnabled: input.isEnabled,
          priority: input.priority,
          sortOrder: input.sortOrder,
        })
        .returning();

      // Clear caches so changes take effect immediately
      clearModelCache();
      clearSkillRegistryCache();

      return model;
    }),

  /**
   * Import a static fallback model template into the DB-backed admin catalog.
   */
  importTemplate: adminProcedure
    .input(z.object({ modelId: z.string().min(1).max(128) }))
    .mutation(async ({ input }) => {
      const template = getStaticFallbackModels().find((candidate) => candidate.id === input.modelId);
      if (!template) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Static model template '${input.modelId}' not found`,
        });
      }

      const [existing] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.modelId, input.modelId));

      if (existing) {
        return {
          imported: false,
          model: {
            ...existing,
            configJson: mergeStaticModelConfigJson(
              existing.modelId,
              existing.configJson as Record<string, unknown> | null | undefined,
            ),
          },
        };
      }

      const configJson = sanitizeMediaModelConfigJson(
        (template.configJson as Record<string, unknown> | null | undefined) ?? undefined,
      );

      const [created] = await db
        .insert(mediaModels)
        .values({
          modelId: template.id,
          name: template.name,
          description: template.description,
          modelType: template.type,
          provider: normalizeMediaProviderName(template.provider),
          aliases: template.aliases,
          creditCost: template.creditCost,
          aspectRatios: template.aspectRatios,
          sizes: template.sizes,
          durations: template.durations,
          voices: template.voices,
          thinkingModeDefault: template.thinkingModeDefault ?? "none",
          thinkingModes: template.thinkingModes ?? ["none"],
          configJson,
          isEnabled: template.isEnabled !== false,
          priority: template.priority ?? 99,
          sortOrder: template.priority ?? 99,
        })
        .returning();

      clearModelCache();
      clearSkillRegistryCache();

      return {
        imported: true,
        model: {
          ...created,
          configJson: mergeStaticModelConfigJson(
            String(created.modelId ?? ""),
            created.configJson as Record<string, unknown> | null | undefined,
          ),
        },
      };
    }),

  /**
   * Update model
   */
  update: adminProcedure
    .input(updateModelSchema)
    .mutation(async ({ input }) => {
      const { id, ...data } = input;
      const configJson = data.configJson === undefined
        ? undefined
        : sanitizeMediaModelConfigJson(data.configJson as Record<string, unknown> | null | undefined);

      // Check if model exists
      const [existing] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.id, id));

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Model not found",
        });
      }

      // Check if new modelId conflicts
      if (data.modelId && data.modelId !== existing.modelId) {
        const [conflict] = await db
          .select()
          .from(mediaModels)
          .where(eq(mediaModels.modelId, data.modelId));

        if (conflict) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `Model with ID '${data.modelId}' already exists`,
          });
        }
      }

      const [updated] = await db
        .update(mediaModels)
        .set({
          ...data,
          ...(data.provider ? { provider: normalizeMediaProviderName(data.provider) } : {}),
          ...(configJson !== undefined ? { configJson } : {}),
          updatedAt: new Date(),
        })
        .where(eq(mediaModels.id, id))
        .returning();

      // Clear caches so changes take effect immediately
      clearModelCache();
      clearSkillRegistryCache();

      return updated;
    }),

  /**
   * Delete model
   */
  delete: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const [deleted] = await db
        .delete(mediaModels)
        .where(eq(mediaModels.id, input.id))
        .returning();

      if (!deleted) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Model not found",
        });
      }

      // Clear caches so changes take effect immediately
      clearModelCache();
      clearSkillRegistryCache();

      return { success: true };
    }),

  /**
   * Toggle model enabled/disabled
   */
  toggleEnabled: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const [model] = await db
        .select()
        .from(mediaModels)
        .where(eq(mediaModels.id, input.id));

      if (!model) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Model not found",
        });
      }

      const [updated] = await db
        .update(mediaModels)
        .set({
          isEnabled: !model.isEnabled,
          updatedAt: new Date(),
        })
        .where(eq(mediaModels.id, input.id))
        .returning();

      // Clear caches so changes take effect immediately
      clearModelCache();
      clearSkillRegistryCache();

      return updated;
    }),

  /**
   * Disable all models whose backing provider is not ready for runtime use.
   */
  disableUnavailable: adminProcedure
    .mutation(async () => {
      const [models, providers] = await Promise.all([
        db.select().from(mediaModels).orderBy(asc(mediaModels.id)),
        db.select({
          providerName: mediaProviders.providerName,
          displayName: mediaProviders.displayName,
          isEnabled: mediaProviders.isEnabled,
          hasApiKey: mediaProviders.hasApiKey,
          lastTestResult: mediaProviders.lastTestResult,
        }).from(mediaProviders),
      ]);

      const providerRows = providers as MediaProviderStatusRow[];
      const providersByName = new Map<string, MediaProviderStatusRow>(
        providerRows.map((provider: MediaProviderStatusRow) => [normalizeMediaProviderName(provider.providerName), provider]),
      );

      const unavailableEnabledModels = models.filter((model: typeof models[number]) => {
        if (!model.isEnabled) {
          return false;
        }
        const provider = providersByName.get(normalizeMediaProviderName(model.provider));
        return !getProviderReadiness(provider).providerReady;
      });

      for (const model of unavailableEnabledModels) {
        await db
          .update(mediaModels)
          .set({
            isEnabled: false,
            updatedAt: new Date(),
          })
          .where(eq(mediaModels.id, model.id));
      }

      if (unavailableEnabledModels.length > 0) {
        clearModelCache();
        clearSkillRegistryCache();
      }

      return {
        success: true,
        disabledCount: unavailableEnabledModels.length,
        disabledModelIds: unavailableEnabledModels.map((model: typeof unavailableEnabledModels[number]) => model.modelId),
      };
    }),

  /**
   * Reorder models (update sortOrder)
   */
  reorder: adminProcedure
    .input(z.object({
      items: z.array(z.object({
        id: z.number(),
        sortOrder: z.number(),
      })),
    }))
    .mutation(async ({ input }) => {
      for (const item of input.items) {
        await db
          .update(mediaModels)
          .set({ sortOrder: item.sortOrder, updatedAt: new Date() })
          .where(eq(mediaModels.id, item.id));
      }

      // Clear caches so changes take effect immediately
      clearModelCache();
      clearSkillRegistryCache();

      return { success: true };
    }),

  /**
   * Get statistics
   */
  stats: adminProcedure.query(async () => {
    try {
      const [models, providers] = await Promise.all([
        db.select().from(mediaModels),
        db.select({
          providerName: mediaProviders.providerName,
          displayName: mediaProviders.displayName,
          isEnabled: mediaProviders.isEnabled,
          hasApiKey: mediaProviders.hasApiKey,
          lastTestResult: mediaProviders.lastTestResult,
        }).from(mediaProviders),
      ]);

      const providerRows = providers as MediaProviderStatusRow[];
      const providersByName = new Map<string, MediaProviderStatusRow>(
        providerRows.map((provider: MediaProviderStatusRow) => [normalizeMediaProviderName(provider.providerName), provider]),
      );
      const unavailable = models.filter((model: typeof models[number]) => {
        const provider = providersByName.get(normalizeMediaProviderName(model.provider));
        return !getProviderReadiness(provider).providerReady;
      }).length;

      return {
        total: models.length,
        enabled: models.filter((m: (typeof models)[number]) => m.isEnabled).length,
        unavailable,
        byType: {
          image: models.filter((m: (typeof models)[number]) => m.modelType === "image").length,
          video: models.filter((m: (typeof models)[number]) => m.modelType === "video").length,
          audio: models.filter((m: (typeof models)[number]) => m.modelType === "audio").length,
        },
        providers: [...new Set(models.map((m: (typeof models)[number]) => m.provider))],
      };
    } catch (error: any) {
      // Never report a failure as all-zero counters — a dashboard reading
      // "0 models, 0 enabled" is indistinguishable from a wiped catalog and
      // has previously prompted destructive "fix-up" actions.
      console.error("[MediaModels] Stats query failed:", error?.message);
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to load media model stats",
        cause: error,
      });
    }
  }),

  /**
   * Runtime observability counters for model resolution/fallback behavior
   */
  runtimeCounters: adminProcedure.query(() => {
    const mediaLookup = getMediaModelLookupCounters();
    const mediaResolution = getMediaModelResolutionCounters();
    const modelRegistry = getModelRegistryCounters();

    const fallbackTotal =
      mediaLookup.pricingDbMissFallback +
      mediaLookup.metadataDbMissFallback +
      mediaLookup.defaultFallbackStatic +
      mediaResolution.providerDefaultFallback +
      modelRegistry.staticFallbackHits;

    return {
      generatedAt: new Date().toISOString(),
      mediaLookup,
      mediaResolution,
      modelRegistry,
      fallbackTotal,
    };
  }),

  /**
   * Reset runtime observability counters
   */
  resetRuntimeCounters: adminProcedure.mutation(() => {
    resetMediaModelLookupCounters();
    resetMediaModelResolutionCounters();
    resetModelRegistryCounters();
    return {
      success: true,
      resetAt: new Date().toISOString(),
    };
  }),

  /**
   * Preview dynamic field options for admin configuration UI
   */
  previewFieldOptions: adminProcedure
    .input(z.object({
      provider: z.string().min(1).max(64),
      optionsSource: optionsSourceSchema,
      query: z.string().max(120).optional(),
      limit: z.number().int().min(1).max(2000).default(2000),
    }))
    .mutation(async ({ input }) => {
      const options = await fetchFieldOptionsFromSource(
        input.provider,
        input.optionsSource,
        input.query,
      );
      return {
        options: options.slice(0, input.limit),
      };
    }),

  // ==================== Public Operations ====================

  /**
   * List enabled models (for clients)
   * Returns { models: [...], providers: [...] } for UI consumption
   *
   * `verticalDramaReady: true` filters to video models with 9:16 +
   * start-frame capability sufficient for Vertical Drama Series episode
   * rendering (Vertical Drama Storyboard Completion Plan, Phase 0.4). Every
   * returned model also carries `supportsStartFrame` / `maxReferenceImages`
   * / `nativeAudioDialogue` / `verticalDramaReady` capability badges
   * regardless of the filter, so callers that don't pass the filter (e.g.
   * the generic Media Studio model picker) still get the metadata.
   */
  list: protectedProcedure
    .input(z.object({
      type: mediaModelTypeSchema.optional(),
      search: z.string().optional(),
      verticalDramaReady: z.boolean().optional(),
    }).optional())
    .query(async ({ ctx, input }) => {
      try {
        const conditions = [eq(mediaModels.isEnabled, true)];

        if (input?.type) {
          conditions.push(eq(mediaModels.modelType, input.type));
        }

        if (input?.search) {
          conditions.push(
            sql`(${mediaModels.name} ILIKE ${`%${input.search}%`} OR ${mediaModels.modelId} ILIKE ${`%${input.search}%`} OR ${mediaModels.provider} ILIKE ${`%${input.search}%`})`
          );
        }

        const [models, providerRows, connectedMcpProviderKeys]: [
          PublicMediaModelRow[],
          PublicMediaProviderRow[],
          Set<string>,
        ] = await Promise.all([
          db
            .select({
              id: mediaModels.id,
              modelId: mediaModels.modelId,
              name: mediaModels.name,
              description: mediaModels.description,
              modelType: mediaModels.modelType,
              provider: mediaModels.provider,
              creditCost: mediaModels.creditCost,
              aspectRatios: mediaModels.aspectRatios,
              sizes: mediaModels.sizes,
              durations: mediaModels.durations,
              voices: mediaModels.voices,
              thinkingModeDefault: mediaModels.thinkingModeDefault,
              thinkingModes: mediaModels.thinkingModes,
              priority: mediaModels.priority,
              configJson: mediaModels.configJson,
            })
            .from(mediaModels)
            .where(and(...conditions))
            .orderBy(asc(mediaModels.sortOrder), asc(mediaModels.priority)),
          db
            .select({
              providerName: mediaProviders.providerName,
              isEnabled: mediaProviders.isEnabled,
            })
            .from(mediaProviders),
          ctx
            ? listConnectedMcpProviderKeys({
                tenantId: ctx.tenantId ?? ctx.user.currentTenantId,
                userId: ctx.user.id,
              })
            : Promise.resolve(new Set<string>()),
        ]);

        const accessEligibleModels = filterModelsByMcpProviderAccess(
          filterModelsByDisabledProviders(models, providerRows),
          connectedMcpProviderKeys,
        );
        const codexRunnerModelsRequested = accessEligibleModels.some(
          (model) => normalizeMediaProviderName(model.provider) === "codex_runner",
        );
        const codexRunnerReady = codexRunnerModelsRequested
          ? Boolean(await getReadyCodexMediaImageRunner({
              tenantId: String(ctx.tenantId ?? ctx.user.currentTenantId ?? ""),
              userId: ctx.user.id,
            }).catch(() => null))
          : false;
        // Keep the Runner-backed model selectable while its Runner is offline.
        // Readiness is presentation metadata; dispatch still validates the
        // tenant's current authenticated Runner and never falls back silently.
        const eligibleModels = accessEligibleModels;

        const modelsWithCapabilities = eligibleModels.map((model: (typeof eligibleModels)[number]) => {
          const mergedConfigJson = mergeStaticModelConfigJson(
            model.modelId,
            model.configJson as Record<string, unknown> | null | undefined,
          );
          const capabilities = resolveVerticalDramaCapabilities(model.modelId, {
            type: model.modelType,
            aspectRatios: model.aspectRatios ?? undefined,
            configJson: mergedConfigJson ?? undefined,
          });
          // Normalized dynamic resolution/size options (storyboard-complete
          // plan Phase 6.2) — derived from configJson.inputFields /
          // supportedResolutions / the `sizes` column, with per-option
          // credit cost when pricing is resolution-tiered. `undefined` when
          // the model has no resolution/size signal at all.
          const resolutionOptions = deriveModelResolutionOptions({
            creditCost: model.creditCost,
            sizes: model.sizes ?? undefined,
            configJson: mergedConfigJson ?? undefined,
          });
          const usesCodexRunner =
            normalizeMediaProviderName(model.provider) === "codex_runner";
          return {
            ...model,
            configJson: mergedConfigJson,
            ...(usesCodexRunner ? { providerReady: codexRunnerReady } : {}),
            ...capabilities,
            resolutionOptions,
          };
        });

        const filteredModels = input?.verticalDramaReady
          ? modelsWithCapabilities.filter(
              (model: (typeof modelsWithCapabilities)[number]) => model.verticalDramaReady === true,
            )
          : modelsWithCapabilities;

        // Get unique providers for grouping (post-filter, so the provider
        // list reflects only what's actually shown).
        const providers = [
          ...new Set(filteredModels.map((m: (typeof filteredModels)[number]) => m.provider)),
        ];

        return {
          models: filteredModels,
          providers,
        };
      } catch (error: any) {
        // Never report a FAILURE as an empty catalog. Returning
        // `{ models: [] }` with a 200 here made a DB timeout / pool
        // exhaustion indistinguishable from "this tenant has no models":
        // TanStack sees `isError: false, isLoading: false`, caches the empty
        // result and never retries, and every one of the 17 client call sites
        // renders a model picker with nothing to choose and no error state.
        // Surfacing the error lets the query retry and lets each UI show its
        // own loading/error affordance instead.
        console.error("[MediaModels] Public list query failed:", error?.message);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to load media models",
          cause: error,
        });
      }
    }),

  /**
   * Small, task-scoped model set for authoring surfaces.  The media model
   * catalog is intentionally not exposed here: the editor should offer the
   * admin-recommended shortlist only, with its default chosen by cost within
   * that shortlist.
   */
  listRecommendedImageModels: protectedProcedure.query(async ({ ctx } = {} as any) => {
    const connectedMcpProviderKeys = ctx
      ? await listConnectedMcpProviderKeys({
          tenantId: ctx.tenantId ?? ctx.user.currentTenantId,
          userId: ctx.user.id,
        })
      : new Set<string>();
    const suggestion = await suggestModel("image", "balanced", connectedMcpProviderKeys);
    const recommendedIds = [
      suggestion.recommended?.model_id,
      ...suggestion.alternatives.map((model) => model.model_id),
    ].filter((modelId): modelId is string => Boolean(modelId));
    const rows = filterModelsByMcpProviderAccess(
      await getModelsByTypeAsync("image"),
      connectedMcpProviderKeys,
    );
    const codexRunnerReady = rows.some(
      (row) => normalizeMediaProviderName(row.provider) === "codex_runner",
    )
      ? Boolean(await getReadyCodexMediaImageRunner({
          tenantId: String(ctx?.tenantId ?? ctx?.user?.currentTenantId ?? ""),
          userId: Number(ctx?.user?.id),
        }).catch(() => null))
      : false;
    const byId = new Map(rows.map((row) => [row.id, row]));
    const models = recommendedIds
      .map((modelId) => {
        const row = byId.get(modelId);
        if (!row) return null;
        const usesCodexRunner = normalizeMediaProviderName(row.provider) === "codex_runner";
        return {
          modelId: row.id,
          name: row.name,
          provider: row.provider,
          description: row.description,
          creditCost: row.creditCost,
          ...(usesCodexRunner ? { providerReady: codexRunnerReady } : {}),
        };
      })
      .filter((model): model is NonNullable<typeof model> => model !== null)
      .sort((a, b) => a.creditCost - b.creditCost || a.modelId.localeCompare(b.modelId));

    return {
      models: models.map((model, index) => ({ ...model, isDefault: index === 0 })),
    };
  }),

  /**
   * Video Studio image-to-video picker. Keep this deliberately parallel to
   * the image picker: only the model-suggest shortlist is exposed, and the
   * cheapest model inside that shortlist is the automatic default.
   */
  listRecommendedVideoModels: protectedProcedure.query(async ({ ctx } = {} as any) => {
    const connectedMcpProviderKeys = ctx
      ? await listConnectedMcpProviderKeys({
          tenantId: ctx.tenantId ?? ctx.user.currentTenantId,
          userId: ctx.user.id,
        })
      : new Set<string>();
    const suggestion = await suggestModel("video", "balanced", connectedMcpProviderKeys);
    const recommendedIds = [
      suggestion.recommended?.model_id,
      ...suggestion.alternatives.map((model) => model.model_id),
    ].filter((modelId): modelId is string => Boolean(modelId));
    const rows = filterModelsByMcpProviderAccess(
      await getModelsByTypeAsync("video"),
      connectedMcpProviderKeys,
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const models = recommendedIds
      .map((modelId) => {
        const row = byId.get(modelId);
        if (!row) return null;
        return {
          modelId: row.id,
          name: row.name,
          provider: row.provider,
          description: row.description,
          creditCost: row.creditCost,
          durations: row.durations ?? [],
          aspectRatios: row.aspectRatios ?? [],
          configJson: row.configJson ?? null,
        };
      })
      .filter((model): model is NonNullable<typeof model> => model !== null)
      .sort((a, b) => a.creditCost - b.creditCost || a.modelId.localeCompare(b.modelId));

    return {
      models: models.map((model, index) => ({ ...model, isDefault: index === 0 })),
    };
  }),

  /**
   * Video Studio TTS catalog. The recommended set is kept at the top, but
   * every enabled text-to-speech/dialogue model remains selectable so a
   * provider tier such as UVoice Standard/Natural/Premium is not hidden just
   * because its catalog priority is lower than the first four suggestions.
   * Music, SFX, transcription, voice-changing, and voice-isolation models
   * are excluded because they cannot narrate a scene script.
   */
  listRecommendedAudioModels: protectedProcedure.query(async ({ ctx } = {} as any) => {
    const connectedMcpProviderKeys = ctx
      ? await listConnectedMcpProviderKeys({
          tenantId: ctx.tenantId ?? ctx.user.currentTenantId,
          userId: ctx.user.id,
        })
      : new Set<string>();
    const suggestion = await suggestModel("audio", "balanced", connectedMcpProviderKeys);
    const recommendedIds = [
      suggestion.recommended?.model_id,
      ...suggestion.alternatives.map((model) => model.model_id),
    ].filter((modelId): modelId is string => Boolean(modelId));
    const rows = filterModelsByMcpProviderAccess(
      await getModelsByTypeAsync("audio"),
      connectedMcpProviderKeys,
    );
    const recommendedIdSet = new Set(recommendedIds);
    const ttsModels = rows.filter((model) => {
      const id = model.id.toLowerCase();
      const name = model.name.toLowerCase();
      const config = model.configJson as Record<string, unknown> | null | undefined;
      const generateType = String(config?.generateType ?? "").toLowerCase();
      const fields = Array.isArray(config?.inputFields)
        ? config.inputFields as Array<Record<string, unknown>>
        : [];
      const hasVoiceField = fields.some((field) => String(field.key ?? "").toLowerCase().includes("voice"));
      const speechSignal = /(tts|text[-_ ]to[-_ ]speech|text[-_ ]to[-_ ]dialogue|dialogue)/i.test(
        `${id} ${name} ${generateType}`,
      );
      const excludedAudioTool = /(sound|sfx|music|effect|speech[-_ ]to[-_ ]text|voice[-_ ]?(changer|isolat))/i.test(
        `${id} ${name} ${generateType}`,
      );
      return !excludedAudioTool && (speechSignal || hasVoiceField || (model.voices?.length ?? 0) > 0);
    });
    const compareCost = (a: (typeof ttsModels)[number], b: (typeof ttsModels)[number]) =>
      a.creditCost - b.creditCost || (a.priority ?? 99) - (b.priority ?? 99) || a.id.localeCompare(b.id);
    const models = [...ttsModels].sort((a, b) => {
      const aRecommended = recommendedIdSet.has(a.id);
      const bRecommended = recommendedIdSet.has(b.id);
      if (aRecommended !== bRecommended) return aRecommended ? -1 : 1;
      return aRecommended
        ? compareCost(a, b)
        : (a.priority ?? 99) - (b.priority ?? 99) || a.creditCost - b.creditCost || a.id.localeCompare(b.id);
    });
    const defaultModel = ttsModels
      .filter((model) => recommendedIdSet.has(model.id))
      .sort(compareCost)[0] ?? ttsModels.slice().sort(compareCost)[0];

    return {
      models: models.map((model) => ({
        modelId: model.id,
        name: model.name,
        provider: model.provider,
        description: model.description,
        creditCost: model.creditCost,
        voices: model.voices ?? [],
        configJson: model.configJson ?? null,
        isRecommended: recommendedIdSet.has(model.id),
        isDefault: model.id === defaultModel?.id,
      })),
    };
  }),

  /**
   * Get available providers
   */
  providers: adminProcedure.query(async () => {
    try {
      const result = await db.instance
        .selectDistinct({ provider: mediaModels.provider })
        .from(mediaModels);

      return result.map((r: (typeof result)[number]) => r.provider);
    } catch (error: any) {
      // Was a completely silent swallow (no log, no signal) — see `list`.
      console.error("[MediaModels] Providers query failed:", error?.message);
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to load media providers",
        cause: error,
      });
    }
  }),
});
