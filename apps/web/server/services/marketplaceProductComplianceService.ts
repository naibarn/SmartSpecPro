import crypto from "node:crypto";
import { nanoid } from "nanoid";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, ilike, isNull, lt, ne, or, sql } from "drizzle-orm";

import {
  legacyComplianceAssessments,
  legacyComplianceAuditEvents,
  marketplaceProductComplianceEvidence,
  marketplaceProductComplianceProfiles,
  marketplaceProductImages,
  marketplaceProducts,
} from "../../drizzle/schema";
import { getDb, type DrizzleDB } from "../db";
import { assertR2StorageActive, storageHeadFile, storagePresignGet, storagePresignPut, storageStreamFile } from "../storage";
import { LegacyComplianceApiError, LegacyComplianceClient, type LegacyComplianceSubmission } from "./legacyComplianceClient";
import { getAppRuntimeConfig } from "./appRuntimeConfig";
import { marketplaceMediaUrl } from "./marketplaceMediaUrl";
import { classifyMarketplaceProductWithSkill } from "./marketplaceProductClassificationSkillRunner";
import {
  marketplaceProductClassificationSuggestionSchema,
  type MarketplaceProductClassificationSuggestion,
} from "../../shared/marketplaceProductClassification";

const PRODUCT_CATEGORIES = new Set([
  "GENERAL",
  "FOOD",
  "COSMETICS",
  "MEDICAL_DEVICE",
  "HERBAL",
  "DRUG",
  "SPECIAL_REGULATED_PRODUCT",
  "WEAPONS",
  "TOBACCO",
  "ANIMALS_AND_CARCASSES",
  "POWDERED_MILK",
  "JEWELRY_INVESTMENT_METALS",
  "JEWELRY_RING",
  "JEWELRY_EARRINGS",
  "JEWELRY_WRIST_BRACELET",
  "JEWELRY_ANKLET",
  "JEWELRY_CHARM_PENDANT",
  "SERVICE_UTILITIES",
  "SERVICE_DONATION",
  "SERVICE_LOCAL",
  "SERVICE_INVESTMENT",
]);
const EVIDENCE_TYPES = new Set([
  "PRODUCT_LABEL",
  "PRODUCT_REGISTRATION",
  "PRODUCT_AUTHORIZATION",
  "ADVERTISING_LICENSE",
  "DISTRIBUTOR_AUTHORIZATION",
  "CLAIM_SUBSTANTIATION",
  "OTHER_OFFICIAL_DOCUMENT",
]);
const ALLOWED_EVIDENCE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;

type ProductComplianceIdentity = {
  brand?: string;
  sku?: string;
  model?: string;
  intendedUse?: string;
  registrationNumber?: string;
};

type ProductAccess = {
  id: string;
  platform: string;
  productName: string;
  brand: string | null;
  productCategory: string | null;
  descriptionText: string | null;
  descriptionJson: Record<string, unknown> | null;
  specsJson: Record<string, unknown> | null;
  updatedAt: Date;
};

async function resolveDb(): Promise<DrizzleDB> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database not available" });
  return db;
}

async function loadOwnedProduct(input: { tenantId: string; userId: number; productId: string }, db: DrizzleDB): Promise<ProductAccess> {
  const [product] = await db.select({
    id: marketplaceProducts.id,
    platform: marketplaceProducts.platform,
    productName: marketplaceProducts.productName,
    brand: marketplaceProducts.brand,
    affiliateUrl: marketplaceProducts.affiliateUrl,
    productCategory: marketplaceProducts.productCategory,
    descriptionText: marketplaceProducts.descriptionText,
    descriptionJson: marketplaceProducts.descriptionJson,
    specsJson: marketplaceProducts.specsJson,
    updatedAt: marketplaceProducts.updatedAt,
  }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, input.productId),
    eq(marketplaceProducts.tenantId, input.tenantId),
    eq(marketplaceProducts.userId, input.userId),
  )).limit(1);
  if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
  return product;
}

const COMPLIANCE_PRODUCT_OPTIONS_DEFAULT_LIMIT = 20;
const COMPLIANCE_PRODUCT_OPTIONS_MAX_LIMIT = 50;

function encodeComplianceProductOptionsCursor(row: {
  id: string;
  cursorUpdatedAt: string;
}): string {
  const payload = JSON.stringify({
    id: row.id,
    updatedAt: row.cursorUpdatedAt,
  });
  return Buffer.from(payload).toString("base64url");
}

function decodeComplianceProductOptionsCursor(cursor: string | null | undefined): {
  id: string;
  updatedAt: string;
} | null {
  if (!cursor) return null;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    const id = typeof parsed.id === "string" ? parsed.id.trim() : "";
    const updatedAt = typeof parsed.updatedAt === "string" ? parsed.updatedAt : "";
    if (
      !id ||
      id.length > 64 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(updatedAt) ||
      Number.isNaN(Date.parse(updatedAt))
    ) {
      throw new Error("invalid cursor");
    }
    return { id, updatedAt };
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid product list cursor" });
  }
}

export async function listMarketplaceProductComplianceOptions(input: {
  tenantId: string;
  userId: number;
  query?: string;
  limit?: number;
  cursor?: string | null;
}) {
  const db = await resolveDb();
  const limit = Math.min(
    Math.max(input.limit ?? COMPLIANCE_PRODUCT_OPTIONS_DEFAULT_LIMIT, 1),
    COMPLIANCE_PRODUCT_OPTIONS_MAX_LIMIT,
  );
  const cursor = decodeComplianceProductOptionsCursor(input.cursor);
  const search = input.query?.trim().slice(0, 120);
  const rows = await db.select({
    id: marketplaceProducts.id,
    productName: marketplaceProducts.productName,
    brand: marketplaceProducts.brand,
    platform: marketplaceProducts.platform,
    cursorUpdatedAt: sql<string>`to_char(${marketplaceProducts.updatedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    classificationStatus: marketplaceProductComplianceProfiles.classificationStatus,
    productAuthorizationStatus: marketplaceProductComplianceProfiles.productAuthorizationStatus,
    advertisingAuthorizationStatus: marketplaceProductComplianceProfiles.advertisingAuthorizationStatus,
  }).from(marketplaceProducts).leftJoin(marketplaceProductComplianceProfiles, and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, marketplaceProducts.id),
  )).where(and(
    eq(marketplaceProducts.tenantId, input.tenantId),
    eq(marketplaceProducts.userId, input.userId),
    search ? or(
      ilike(marketplaceProducts.productName, `%${search}%`),
      ilike(marketplaceProducts.brand, `%${search}%`),
      ilike(marketplaceProducts.id, `%${search}%`),
    ) : undefined,
    cursor ? or(
      sql`${marketplaceProducts.updatedAt} < ${cursor.updatedAt}::timestamptz`,
      and(
        sql`${marketplaceProducts.updatedAt} = ${cursor.updatedAt}::timestamptz`,
        lt(marketplaceProducts.id, cursor.id),
      ),
    ) : undefined,
  )).orderBy(desc(marketplaceProducts.updatedAt), desc(marketplaceProducts.id)).limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  return {
    items: pageRows.map((row) => {
      const {
        cursorUpdatedAt: _cursorUpdatedAt,
        ...option
      } = row;
      return {
        ...option,
        classificationStatus: option.classificationStatus ?? "CLASSIFICATION_REQUIRED",
        productAuthorizationStatus: option.productAuthorizationStatus ?? "UNVERIFIED",
        advertisingAuthorizationStatus: option.advertisingAuthorizationStatus ?? "UNVERIFIED",
      };
    }),
    nextCursor: hasMore && pageRows.length > 0
      ? encodeComplianceProductOptionsCursor(pageRows[pageRows.length - 1]!)
      : null,
  };
}

async function ensureProfile(input: {
  tenantId: string;
  userId: number;
  product: ProductAccess;
  db: DrizzleDB;
}) {
  const [existing] = await input.db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.product.id),
  )).limit(1);
  if (existing) return existing;
  const [created] = await input.db.insert(marketplaceProductComplianceProfiles).values({
    tenantId: input.tenantId,
    productId: input.product.id,
    classificationStatus: "CLASSIFICATION_REQUIRED",
    productAuthorizationStatus: "UNVERIFIED",
    advertisingAuthorizationStatus: "UNVERIFIED",
    productIdentity: { brand: input.product.brand ?? undefined },
    createdByUserId: input.userId,
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [raced] = await input.db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.product.id),
  )).limit(1);
  if (!raced) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create product compliance profile" });
  return raced;
}

function safeIdentity(input: unknown): ProductComplianceIdentity {
  const value = isRecord(input) ? input : {};
  const fields = ["brand", "sku", "model", "intendedUse", "registrationNumber"] as const;
  return Object.fromEntries(fields.flatMap((field) => {
    const raw = value[field];
    if (typeof raw !== "string") return [];
    const normalized = raw.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, field === "intendedUse" ? 1000 : 256);
    return normalized ? [[field, normalized]] : [];
  })) as ProductComplianceIdentity;
}

async function appendAudit(input: {
  tenantId: string;
  actorUserId: number;
  eventType: string;
  subjectRef: string;
  reasonCode?: string;
  metadata?: Record<string, unknown>;
}, db: DrizzleDB): Promise<void> {
  await db.insert(legacyComplianceAuditEvents).values({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    eventType: input.eventType,
    subjectRef: input.subjectRef,
    reasonCode: input.reasonCode ?? null,
    metadata: input.metadata ?? {},
  });
}

async function persistAiClassificationCandidate(input: {
  tenantId: string;
  userId: number;
  productId: string;
  inputDigest: string;
  suggestion: MarketplaceProductClassificationSuggestion;
  db: DrizzleDB;
}): Promise<void> {
  const now = new Date();
  await input.db.insert(marketplaceProductComplianceProfiles).values({
    tenantId: input.tenantId,
    productId: input.productId,
    aiSuggestedCategoryId: input.suggestion.categoryId,
    aiSuggestedProductKind: input.suggestion.productKind,
    aiSuggestionConfidence: input.suggestion.confidence,
    aiSuggestionInputDigest: input.inputDigest,
    aiSuggestionUpdatedAt: now,
    createdByUserId: input.userId,
  }).onConflictDoUpdate({
    target: [marketplaceProductComplianceProfiles.tenantId, marketplaceProductComplianceProfiles.productId],
    set: {
      aiSuggestedCategoryId: input.suggestion.categoryId,
      aiSuggestedProductKind: input.suggestion.productKind,
      aiSuggestionConfidence: input.suggestion.confidence,
      aiSuggestionInputDigest: input.inputDigest,
      aiSuggestionUpdatedAt: now,
      updatedAt: now,
    },
  });
}

type ProductClassificationSource = {
  inputDigest: string;
  description: string;
  specs: Record<string, unknown>;
  imageUrls: string[];
};

function stringifyProductDetail(value: Record<string, unknown> | null, limit: number): string {
  if (!value) return "";
  try {
    return JSON.stringify(value).slice(0, limit);
  } catch {
    return "";
  }
}

async function loadProductClassificationSource(input: {
  tenantId: string;
  userId: number;
  product: ProductAccess;
  db: DrizzleDB;
}): Promise<ProductClassificationSource> {
  const images = await input.db.select({
    url: marketplaceProductImages.url,
    storageKey: marketplaceProductImages.storageKey,
    originalSourceUrl: marketplaceProductImages.originalSourceUrl,
    sortOrder: marketplaceProductImages.sortOrder,
  }).from(marketplaceProductImages).where(
    eq(marketplaceProductImages.productId, input.product.id),
  ).orderBy(marketplaceProductImages.sortOrder, marketplaceProductImages.createdAt);
  const imageUrls = images
    .map(image => marketplaceMediaUrl(image.storageKey, image.url))
    .filter((url): url is string => Boolean(url))
    .slice(0, 3);
  const detailParts = [
    input.product.descriptionText?.trim() ?? "",
    stringifyProductDetail(input.product.descriptionJson, 2500),
  ].filter(Boolean);
  const description = detailParts.join("\n").slice(0, 6000);
  const specs = input.product.specsJson ?? {};
  const inputDigest = crypto.createHash("sha256").update(JSON.stringify({
    productId: input.product.id,
    productName: input.product.productName,
    brand: input.product.brand,
    marketplaceCategoryHint: input.product.productCategory,
    description,
    specs: stringifyProductDetail(specs, 3000),
    images: images.map(image => ({
      storageKey: image.storageKey,
      sourceUrl: image.originalSourceUrl,
      sortOrder: image.sortOrder,
    })),
  })).digest("hex");
  return { inputDigest, description, specs, imageUrls };
}

async function readCachedProductClassificationSuggestion(input: {
  tenantId: string;
  productId: string;
  inputDigest: string;
  db: DrizzleDB;
}): Promise<MarketplaceProductClassificationSuggestion | null> {
  const [event] = await input.db.select({
    metadata: legacyComplianceAuditEvents.metadata,
    createdAt: legacyComplianceAuditEvents.createdAt,
  }).from(legacyComplianceAuditEvents).where(and(
    eq(legacyComplianceAuditEvents.tenantId, input.tenantId),
    eq(legacyComplianceAuditEvents.subjectRef, `marketplace-product:${input.productId}`),
    eq(legacyComplianceAuditEvents.eventType, "PRODUCT_CLASSIFICATION_SUGGESTED"),
  )).orderBy(desc(legacyComplianceAuditEvents.createdAt)).limit(1);
  const metadata = event?.metadata;
  if (!metadata || metadata.inputDigest !== input.inputDigest || !metadata.suggestion || typeof metadata.suggestion !== "object") {
    return null;
  }
  const suggestion = marketplaceProductClassificationSuggestionSchema.safeParse(metadata.suggestion);
  if (!suggestion.success) return null;
  return {
    ...suggestion.data,
    skillId: "marketplace-product-classifier",
    skillVersion: typeof metadata.skillVersion === "string" ? metadata.skillVersion : "unknown",
    suggestedAt: event.createdAt.toISOString(),
  };
}

export async function suggestMarketplaceProductClassification(input: {
  tenantId: string;
  userId: number;
  productId: string;
}) {
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  const source = await loadProductClassificationSource({ ...input, product, db });
  const cached = await readCachedProductClassificationSuggestion({
    tenantId: input.tenantId,
    productId: product.id,
    inputDigest: source.inputDigest,
    db,
  });
  if (cached) {
    await persistAiClassificationCandidate({
      tenantId: input.tenantId,
      userId: input.userId,
      productId: product.id,
      inputDigest: source.inputDigest,
      suggestion: cached,
      db,
    });
    return { suggestion: cached, inputDigest: source.inputDigest, cached: true, creditsUsed: 0 };
  }

  const runtimeConfig = await getAppRuntimeConfig();
  const result = await classifyMarketplaceProductWithSkill({
    ...input,
    inputDigest: source.inputDigest,
    productName: product.productName,
    brand: product.brand,
    description: source.description,
    marketplaceCategoryHint: product.productCategory,
    specs: source.specs,
    imageUrls: source.imageUrls,
    publicUrl: runtimeConfig.publicUrl || runtimeConfig.appPublicUrl || runtimeConfig.appUrl,
  });
  const {
    skillId: _skillId,
    skillVersion,
    suggestedAt: _suggestedAt,
    ...suggestion
  } = result.suggestion;
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    eventType: "PRODUCT_CLASSIFICATION_SUGGESTED",
    subjectRef: `marketplace-product:${product.id}`,
    reasonCode: `AI_CATEGORY_SUGGESTION_${suggestion.categoryId}`,
    metadata: {
      inputDigest: source.inputDigest,
      skillId: "marketplace-product-classifier",
      skillVersion,
      suggestion,
      model: result.model,
      provider: result.provider,
      creditsUsed: result.creditsUsed,
      imageCount: source.imageUrls.length,
    },
  }, db);
  await persistAiClassificationCandidate({
    tenantId: input.tenantId,
    userId: input.userId,
    productId: product.id,
    inputDigest: source.inputDigest,
    suggestion: result.suggestion,
    db,
  });
  return { ...result, inputDigest: source.inputDigest, cached: false };
}

export async function getMarketplaceProductComplianceProfile(input: {
  tenantId: string;
  userId: number;
  productId: string;
}) {
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  const classificationSource = await loadProductClassificationSource({ ...input, product, db });
  const classificationSuggestion = await readCachedProductClassificationSuggestion({
    tenantId: input.tenantId,
    productId: product.id,
    inputDigest: classificationSource.inputDigest,
    db,
  });
  const [profile] = await db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.productId),
  )).limit(1);
  const evidence = profile ? await db.select({
    id: marketplaceProductComplianceEvidence.id,
    evidenceType: marketplaceProductComplianceEvidence.evidenceType,
    evidenceRef: marketplaceProductComplianceEvidence.evidenceRef,
    digest: marketplaceProductComplianceEvidence.digest,
    jurisdiction: marketplaceProductComplianceEvidence.jurisdiction,
    platform: marketplaceProductComplianceEvidence.platform,
    mediaType: marketplaceProductComplianceEvidence.mediaType,
    licenseeRef: marketplaceProductComplianceEvidence.licenseeRef,
    validFrom: marketplaceProductComplianceEvidence.validFrom,
    validUntil: marketplaceProductComplianceEvidence.validUntil,
    verificationStatus: marketplaceProductComplianceEvidence.verificationStatus,
    verifiedAt: marketplaceProductComplianceEvidence.verifiedAt,
    createdAt: marketplaceProductComplianceEvidence.createdAt,
  }).from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
  )).orderBy(desc(marketplaceProductComplianceEvidence.createdAt)).limit(100) : [];
  const [latestAssessment] = profile ? await db.select({
    id: legacyComplianceAssessments.id,
    checkpoint: legacyComplianceAssessments.checkpoint,
    decision: legacyComplianceAssessments.decision,
    verificationStatus: legacyComplianceAssessments.verificationStatus,
    commercialPublishAllowed: legacyComplianceAssessments.commercialPublishAllowed,
    allowedActions: legacyComplianceAssessments.allowedActions,
    policyVersions: legacyComplianceAssessments.policyVersions,
    findingsSummary: legacyComplianceAssessments.findingsSummary,
    createdAt: legacyComplianceAssessments.createdAt,
  }).from(legacyComplianceAssessments).where(and(
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.productId, input.productId),
  )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(1) : [];
  const savedProposalEvents = await db.select({
    metadata: legacyComplianceAuditEvents.metadata,
    createdAt: legacyComplianceAuditEvents.createdAt,
  }).from(legacyComplianceAuditEvents).where(and(
    eq(legacyComplianceAuditEvents.tenantId, input.tenantId),
    eq(legacyComplianceAuditEvents.subjectRef, `marketplace-product:${input.productId}`),
    eq(legacyComplianceAuditEvents.eventType, "PRODUCT_CLASSIFICATION_PROPOSED"),
  )).orderBy(desc(legacyComplianceAuditEvents.createdAt)).limit(50);
  const savedProposalEvent = savedProposalEvents.find((event) => {
    const metadata = event.metadata;
    return metadata.inputDigest === classificationSource.inputDigest &&
      metadata.categoryId === profile?.categoryId &&
      isRecord(metadata.suggestion);
  });
  const savedProposalMetadata = savedProposalEvent?.metadata;
  const rawSavedSuggestion = savedProposalMetadata && isRecord(savedProposalMetadata.suggestion)
    ? savedProposalMetadata.suggestion
    : null;
  const savedProposalSuggestion = rawSavedSuggestion
    ? marketplaceProductClassificationSuggestionSchema.safeParse({
        categoryId: rawSavedSuggestion.categoryId,
        productKind: rawSavedSuggestion.productKind,
        confidence: rawSavedSuggestion.confidence,
        summary: rawSavedSuggestion.summary,
        evidence: rawSavedSuggestion.evidence,
        uncertainties: rawSavedSuggestion.uncertainties,
      })
    : null;
  const savedClassificationProposal = savedProposalEvent && savedProposalMetadata &&
    savedProposalSuggestion?.success && savedProposalMetadata.categoryId === savedProposalSuggestion.data.categoryId
    ? {
        categoryId: savedProposalSuggestion.data.categoryId,
        inputDigest: classificationSource.inputDigest,
        suggestion: {
          ...savedProposalSuggestion.data,
          skillId: "marketplace-product-classifier",
          skillVersion: typeof rawSavedSuggestion?.skillVersion === "string" ? rawSavedSuggestion.skillVersion : "unknown",
          suggestedAt: typeof rawSavedSuggestion?.suggestedAt === "string"
            ? rawSavedSuggestion.suggestedAt
            : savedProposalEvent.createdAt.toISOString(),
        },
        savedAt: savedProposalEvent.createdAt.toISOString(),
      }
    : null;
  return {
    product: {
      id: product.id,
      productName: product.productName,
      brand: product.brand,
      marketplaceCategoryHint: product.productCategory,
      sourceMarketplace: product.platform,
      classificationInputDigest: classificationSource.inputDigest,
    },
    classificationSuggestion,
    savedClassificationProposal,
    profile: profile ? {
      id: profile.id,
      categoryId: profile.categoryId,
      classificationStatus: profile.classificationStatus,
      productAuthorizationStatus: profile.productAuthorizationStatus,
      advertisingAuthorizationStatus: profile.advertisingAuthorizationStatus,
      productIdentity: profile.productIdentity,
      verifiedAt: profile.verifiedAt,
      updatedAt: profile.updatedAt,
    } : {
      id: null,
      categoryId: null,
      classificationStatus: "CLASSIFICATION_REQUIRED" as const,
      productAuthorizationStatus: "UNVERIFIED" as const,
      advertisingAuthorizationStatus: "UNVERIFIED" as const,
      productIdentity: { brand: product.brand },
      verifiedAt: null,
      updatedAt: product.updatedAt,
    },
    evidence,
    latestAssessment: latestAssessment ?? null,
  };
}

export async function getMarketplaceProductComplianceForPublish(input: {
  tenantId: string;
  userId: number;
  productId: string;
}) {
  const db = await resolveDb();
  const product = await db.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, input.productId),
    eq(marketplaceProducts.tenantId, input.tenantId),
    eq(marketplaceProducts.userId, input.userId),
  )).limit(1);
  if (!product[0]) return null;
  const [profile] = await db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.productId),
  )).limit(1);
  if (!profile) return null;
  const evidence = await db.select().from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
  )).orderBy(desc(marketplaceProductComplianceEvidence.createdAt)).limit(100);
  return {
    product: {
      ref: input.productId,
      categoryId: profile.categoryId,
      classificationStatus: profile.classificationStatus as "CLASSIFICATION_REQUIRED" | "UNVERIFIED" | "VERIFIED",
    },
    evidence: evidence.map((item) => ({
      ref: item.evidenceRef,
      type: item.evidenceType,
      verificationStatus: item.verificationStatus as "UNVERIFIED" | "VERIFIED",
      productRef: input.productId,
      licenseeRef: item.licenseeRef ?? undefined,
      jurisdiction: item.jurisdiction,
      platform: item.platform ?? undefined,
      mediaType: item.mediaType ?? undefined,
      validFrom: item.validFrom?.toISOString(),
      validUntil: item.validUntil?.toISOString(),
      digest: item.digest,
    })),
  };
}

export async function saveMarketplaceProductComplianceClassification(input: {
  tenantId: string;
  userId: number;
  productId: string;
  categoryId: string | null;
  productIdentity: unknown;
}) {
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  const classificationSource = await loadProductClassificationSource({ ...input, product, db });
  const suggestionSnapshot = await readCachedProductClassificationSuggestion({
    tenantId: input.tenantId,
    productId: product.id,
    inputDigest: classificationSource.inputDigest,
    db,
  });
  const categoryId = input.categoryId?.trim().toUpperCase() || null;
  if (categoryId && !PRODUCT_CATEGORIES.has(categoryId)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Unsupported compliance product category" });
  }
  const identity = safeIdentity(input.productIdentity);
  const [profile] = await db.insert(marketplaceProductComplianceProfiles).values({
    tenantId: input.tenantId,
    productId: product.id,
    categoryId,
    classificationStatus: categoryId ? "UNVERIFIED" : "CLASSIFICATION_REQUIRED",
    productAuthorizationStatus: "UNVERIFIED",
    advertisingAuthorizationStatus: "UNVERIFIED",
    productIdentity: identity,
    createdByUserId: input.userId,
    verifiedByUserId: null,
    verifiedAt: null,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: [marketplaceProductComplianceProfiles.tenantId, marketplaceProductComplianceProfiles.productId],
    set: {
      categoryId,
      classificationStatus: categoryId ? "UNVERIFIED" : "CLASSIFICATION_REQUIRED",
      productAuthorizationStatus: "UNVERIFIED",
      advertisingAuthorizationStatus: "UNVERIFIED",
      productIdentity: identity,
      verifiedByUserId: null,
      verifiedAt: null,
      updatedAt: new Date(),
    },
  }).returning();
  if (!profile) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save product classification" });
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    eventType: "PRODUCT_CLASSIFICATION_PROPOSED",
    subjectRef: `marketplace-product:${product.id}`,
    reasonCode: categoryId ? "CLASSIFICATION_REQUIRES_REVIEW" : "PRODUCT_CLASSIFICATION_REQUIRED",
    metadata: {
      categoryId,
      classificationStatus: profile.classificationStatus,
      inputDigest: classificationSource.inputDigest,
      suggestion: suggestionSnapshot,
    },
  }, db);
  return { profileId: profile.id, categoryId, classificationStatus: profile.classificationStatus, verificationStatus: "UNVERIFIED" as const };
}

export async function createMarketplaceComplianceEvidenceUpload(input: {
  tenantId: string;
  userId: number;
  productId: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
}) {
  if (!/^[\w .()'-]{1,180}$/.test(input.fileName) || !ALLOWED_EVIDENCE_TYPES.has(input.contentType) ||
      !Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes < 1 || input.fileSizeBytes > MAX_EVIDENCE_BYTES) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid compliance evidence file" });
  }
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  await assertR2StorageActive();
  const extension = input.fileName.split(".").pop()?.toLowerCase();
  const validExtension = input.contentType === "application/pdf" ? extension === "pdf" :
    input.contentType === "image/png" ? extension === "png" : ["jpg", "jpeg"].includes(extension ?? "");
  if (!validExtension) throw new TRPCError({ code: "BAD_REQUEST", message: "File extension does not match its content type" });
  const key = `product-compliance/${input.tenantId}/${product.id}/${nanoid(24)}.${extension}`;
  const upload = await storagePresignPut(key, input.contentType, input.fileSizeBytes, 600);
  if (!upload) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Private direct upload is unavailable for the active storage provider" });
  return { uploadUrl: upload.url, storageKey: upload.key, expiresInSeconds: 600, verificationStatus: "UNVERIFIED" as const };
}

export async function addMarketplaceProductComplianceEvidence(input: {
  tenantId: string;
  userId: number;
  productId: string;
  evidenceType: string;
  storageKey: string;
  digest: string;
  jurisdiction?: string;
  platform?: string | null;
  mediaType?: string | null;
  licenseeRef?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
}) {
  const evidenceType = input.evidenceType.trim().toUpperCase();
  if (!EVIDENCE_TYPES.has(evidenceType) || !/^[a-f0-9]{64}$/.test(input.digest)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid compliance evidence metadata" });
  }
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  const expectedPrefix = `product-compliance/${input.tenantId}/${product.id}/`;
  if (!input.storageKey.startsWith(expectedPrefix) || input.storageKey.length > 512) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Evidence file is outside this tenant and product" });
  }
  const head = await storageHeadFile(input.storageKey);
  if (!head || !head.contentType || !ALLOWED_EVIDENCE_TYPES.has(head.contentType) || !head.contentLength || head.contentLength > MAX_EVIDENCE_BYTES) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Evidence file is missing or unsupported" });
  }
  const stored = await storageStreamFile(input.storageKey);
  if (!stored || stored.isPartial || stored.totalLength !== head.contentLength) {
    throw new TRPCError({ code: "CONFLICT", message: "Evidence file changed before it could be registered" });
  }
  const hash = crypto.createHash("sha256");
  let bytes = 0;
  for await (const chunk of stored.stream as AsyncIterable<Uint8Array>) {
    bytes += chunk.byteLength;
    if (bytes > MAX_EVIDENCE_BYTES) throw new TRPCError({ code: "BAD_REQUEST", message: "Evidence file exceeds the size limit" });
    hash.update(chunk);
  }
  const actualDigest = hash.digest("hex");
  if (actualDigest !== input.digest || bytes !== head.contentLength) {
    throw new TRPCError({ code: "CONFLICT", message: "Evidence digest does not match the uploaded file" });
  }

  const profile = await ensureProfile({ tenantId: input.tenantId, userId: input.userId, product, db });
  const validFrom = input.validFrom ? parseDate(input.validFrom, "validFrom") : null;
  const validUntil = input.validUntil ? parseDate(input.validUntil, "validUntil") : null;
  if (validFrom && validUntil && validUntil <= validFrom) throw new TRPCError({ code: "BAD_REQUEST", message: "validUntil must be after validFrom" });
  const evidenceRef = input.storageKey;
  const [evidence] = await db.insert(marketplaceProductComplianceEvidence).values({
    tenantId: input.tenantId,
    profileId: profile.id,
    evidenceType,
    evidenceRef,
    digest: actualDigest,
    jurisdiction: input.jurisdiction?.trim().toUpperCase() || "TH",
    platform: input.platform?.trim().toUpperCase() || null,
    mediaType: input.mediaType?.trim().toLowerCase() || head.contentType,
    licenseeRef: input.licenseeRef?.trim().slice(0, 192) || null,
    validFrom,
    validUntil,
    verificationStatus: "UNVERIFIED",
    createdByUserId: input.userId,
  }).returning();
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    eventType: "PRODUCT_EVIDENCE_ADDED",
    subjectRef: `marketplace-product:${product.id}`,
    reasonCode: "EVIDENCE_REQUIRES_REVIEW",
    metadata: { evidenceId: evidence.id, evidenceType, digest: actualDigest },
  }, db);

  let coreSync: "RECORDED" | "PENDING" = "RECORDED";
  try {
    await new LegacyComplianceClient().submitProductEvidence(input.tenantId, product.id, {
      evidenceRef,
      evidenceType,
      digest: actualDigest,
    });
  } catch {
    coreSync = "PENDING";
  }
  return { evidenceId: evidence.id, verificationStatus: evidence.verificationStatus, coreSync };
}

export async function recheckMarketplaceProductCompliance(input: {
  tenantId: string;
  userId: number;
  productId: string;
}) {
  const db = await resolveDb();
  const product = await loadOwnedProduct(input, db);
  const profile = await ensureProfile({ tenantId: input.tenantId, userId: input.userId, product, db });
  const evidence = await db.select().from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
  )).orderBy(desc(marketplaceProductComplianceEvidence.createdAt)).limit(100);
  const platform = product.platform === "shopee" ? "SHOPEE_AFFILIATE" : product.platform === "tiktok_shop" ? "TIKTOK_SHOP" : null;
  const digest = crypto.createHash("sha256").update(JSON.stringify({
    productId: product.id,
    categoryId: profile.categoryId,
    classificationStatus: profile.classificationStatus,
    authorizationStatus: profile.productAuthorizationStatus,
    advertisingAuthorizationStatus: profile.advertisingAuthorizationStatus,
    productIdentity: profile.productIdentity,
    evidence: evidence.map((item) => ({ type: item.evidenceType, digest: item.digest, status: item.verificationStatus, validUntil: item.validUntil?.toISOString() ?? null })),
  })).digest("hex");
  const contentVersion = `product:${product.id}:${profile.updatedAt.toISOString()}:${digest.slice(0, 16)}`.slice(0, 160);
  const submission: LegacyComplianceSubmission = {
    action: "CHECK_COMPLIANCE",
    checkpoint: "PRODUCT_INTAKE",
    jurisdiction: "TH",
    platform,
    commerciality: "COMMERCIAL",
    product: {
      ref: product.id,
      categoryId: profile.categoryId,
      classificationStatus: profile.classificationStatus as NonNullable<LegacyComplianceSubmission["product"]>["classificationStatus"],
    },
    evidence: evidence.map((item) => ({
      ref: item.evidenceRef,
      type: item.evidenceType,
      verificationStatus: item.verificationStatus as "UNVERIFIED" | "VERIFIED",
      productRef: product.id,
      licenseeRef: item.licenseeRef ?? undefined,
      jurisdiction: item.jurisdiction,
      platform: item.platform ?? undefined,
      mediaType: item.mediaType ?? undefined,
      validFrom: item.validFrom?.toISOString(),
      validUntil: item.validUntil?.toISOString(),
      digest: item.digest,
    })),
    aiGenerated: false,
    contentDigest: digest,
    contentVersion,
    idempotencyKey: `legacy-product-check:${product.id}:${crypto.randomUUID()}`,
  };
  let response;
  try {
    response = await new LegacyComplianceClient().check(input.tenantId, submission);
  } catch (error) {
    if (error instanceof LegacyComplianceApiError) {
      await appendAudit({ tenantId: input.tenantId, actorUserId: input.userId, eventType: "COMPLIANCE_RECHECK_UNAVAILABLE", subjectRef: `marketplace-product:${product.id}`, reasonCode: error.code }, db);
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "ยังตรวจสอบนโยบายไม่ได้ ข้อมูลสินค้าและเอกสารยังถูกบันทึกไว้ ลองตรวจสอบอีกครั้งภายหลัง" });
    }
    throw error;
  }
  const [assessment] = await db.insert(legacyComplianceAssessments).values({
    tenantId: input.tenantId,
    productId: product.id,
    productRef: product.id,
    checkpoint: submission.checkpoint,
    action: submission.action,
    platform: platform ?? null,
    jurisdiction: "TH",
    contentDigest: digest,
    contentVersion,
    decision: response.evaluation.decision,
    verificationStatus: response.evaluation.verificationStatus,
    coreReceiptId: response.receipt.receiptId,
    commercialPublishAllowed: response.evaluation.commercialPublishAllowed,
    allowedActions: response.evaluation.allowedActions,
    policyVersions: response.evaluation.policyVersions,
    findingsSummary: response.evaluation.findings.map((finding) => ({
      reasonCode: finding.reasonCode,
      decision: finding.decision,
      scope: finding.scope,
      verificationStatus: finding.verificationStatus,
      affectedScope: finding.affectedScope,
      sourceUrl: finding.sourceUrl,
    })),
    createdByUserId: input.userId,
  }).returning();
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    eventType: "PRODUCT_COMPLIANCE_RECHECKED",
    subjectRef: `marketplace-product:${product.id}`,
    reasonCode: response.evaluation.findings[0]?.reasonCode,
    metadata: { assessmentId: assessment.id, decision: response.evaluation.decision, verificationStatus: response.evaluation.verificationStatus },
  }, db);
  return { assessment, evaluation: response.evaluation, receipt: response.receipt };
}

export async function getMarketplaceProductComplianceAdminDetail(input: { tenantId: string; productId: string }) {
  const db = await resolveDb();
  const [product] = await db.select({
    id: marketplaceProducts.id,
    productName: marketplaceProducts.productName,
    brand: marketplaceProducts.brand,
    productCategory: marketplaceProducts.productCategory,
    sourceUrl: marketplaceProducts.sourceUrl,
    platform: marketplaceProducts.platform,
  }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, input.productId),
    eq(marketplaceProducts.tenantId, input.tenantId),
  )).limit(1);
  if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
  const [profile] = await db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.productId),
  )).limit(1);
  const evidence = profile ? await db.select().from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
  )).orderBy(desc(marketplaceProductComplianceEvidence.createdAt)).limit(100) : [];
  const assessments = await db.select().from(legacyComplianceAssessments).where(and(
    eq(legacyComplianceAssessments.tenantId, input.tenantId),
    eq(legacyComplianceAssessments.productId, input.productId),
  )).orderBy(desc(legacyComplianceAssessments.createdAt)).limit(50);
  return { product, profile: profile ?? null, evidence, assessments };
}

export async function listMarketplaceProductComplianceAdminQueue(input: { limit?: number }) {
  const db = await resolveDb();
  const rows = await db.select({
    productId: marketplaceProducts.id,
    tenantId: marketplaceProducts.tenantId,
    productName: marketplaceProducts.productName,
    brand: marketplaceProducts.brand,
    marketplaceCategoryHint: marketplaceProducts.productCategory,
    platform: marketplaceProducts.platform,
    categoryId: marketplaceProductComplianceProfiles.categoryId,
    classificationStatus: marketplaceProductComplianceProfiles.classificationStatus,
    productAuthorizationStatus: marketplaceProductComplianceProfiles.productAuthorizationStatus,
    advertisingAuthorizationStatus: marketplaceProductComplianceProfiles.advertisingAuthorizationStatus,
    profileUpdatedAt: marketplaceProductComplianceProfiles.updatedAt,
  }).from(marketplaceProducts).leftJoin(marketplaceProductComplianceProfiles, and(
    eq(marketplaceProductComplianceProfiles.tenantId, marketplaceProducts.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, marketplaceProducts.id),
  )).where(or(
    isNull(marketplaceProductComplianceProfiles.id),
    ne(marketplaceProductComplianceProfiles.classificationStatus, "VERIFIED"),
    ne(marketplaceProductComplianceProfiles.productAuthorizationStatus, "VERIFIED"),
    ne(marketplaceProductComplianceProfiles.advertisingAuthorizationStatus, "VERIFIED"),
  )).orderBy(desc(marketplaceProducts.updatedAt)).limit(Math.min(Math.max(input.limit ?? 50, 1), 100));
  return rows;
}

export async function getMarketplaceProductComplianceEvidenceReviewUrl(input: {
  tenantId: string;
  productId: string;
  evidenceId: string;
  actorUserId: number;
}) {
  const db = await resolveDb();
  const [evidence] = await db.select({
    evidenceRef: marketplaceProductComplianceEvidence.evidenceRef,
    digest: marketplaceProductComplianceEvidence.digest,
  }).from(marketplaceProductComplianceEvidence).innerJoin(
    marketplaceProductComplianceProfiles,
    and(
      eq(marketplaceProductComplianceProfiles.id, marketplaceProductComplianceEvidence.profileId),
      eq(marketplaceProductComplianceProfiles.tenantId, marketplaceProductComplianceEvidence.tenantId),
      eq(marketplaceProductComplianceProfiles.productId, input.productId),
    ),
  ).where(and(
    eq(marketplaceProductComplianceEvidence.id, input.evidenceId),
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
  )).limit(1);
  if (!evidence) throw new TRPCError({ code: "NOT_FOUND", message: "Evidence not found" });
  const actualDigest = await digestStoredEvidence(evidence.evidenceRef);
  if (actualDigest !== evidence.digest) throw new TRPCError({ code: "CONFLICT", message: "Evidence file changed after upload" });
  const signed = await storagePresignGet(evidence.evidenceRef, 600);
  if (!signed) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Private evidence download is unavailable for the active storage provider" });
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    eventType: "PRODUCT_EVIDENCE_REVIEWED",
    subjectRef: `marketplace-product:${input.productId}`,
    reasonCode: "ADMIN_TEMPORARY_EVIDENCE_ACCESS",
    metadata: { evidenceId: input.evidenceId, digest: evidence.digest },
  }, db);
  return { url: signed.url, expiresInSeconds: 600 };
}

export async function verifyMarketplaceProductComplianceEvidence(input: {
  tenantId: string;
  actorUserId: number;
  productId: string;
  evidenceId: string;
  reason: string;
}) {
  const db = await resolveDb();
  const reason = input.reason.trim().slice(0, 1000);
  if (reason.length < 10) throw new TRPCError({ code: "BAD_REQUEST", message: "Verification reason must contain at least 10 characters" });
  const [product] = await db.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, input.productId), eq(marketplaceProducts.tenantId, input.tenantId),
  )).limit(1);
  if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
  const [profile] = await db.select().from(marketplaceProductComplianceProfiles).where(and(
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
    eq(marketplaceProductComplianceProfiles.productId, input.productId),
  )).limit(1);
  if (!profile) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Create a product classification profile before verifying evidence" });
  const [evidence] = await db.select().from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.id, input.evidenceId),
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
    eq(marketplaceProductComplianceEvidence.verificationStatus, "UNVERIFIED"),
  )).limit(1);
  if (!evidence) throw new TRPCError({ code: "NOT_FOUND", message: "Unverified evidence not found" });
  if (evidence.validUntil && evidence.validUntil <= new Date()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Expired evidence cannot be verified" });
  const actualDigest = await digestStoredEvidence(evidence.evidenceRef);
  if (actualDigest !== evidence.digest) throw new TRPCError({ code: "CONFLICT", message: "Evidence file changed after upload" });

  const verifiedAt = new Date();
  const [verified] = await db.insert(marketplaceProductComplianceEvidence).values({
    tenantId: evidence.tenantId,
    profileId: evidence.profileId,
    evidenceType: evidence.evidenceType,
    evidenceRef: evidence.evidenceRef,
    digest: evidence.digest,
    jurisdiction: evidence.jurisdiction,
    platform: evidence.platform,
    mediaType: evidence.mediaType,
    licenseeRef: evidence.licenseeRef,
    validFrom: evidence.validFrom,
    validUntil: evidence.validUntil,
    verificationStatus: "VERIFIED",
    createdByUserId: evidence.createdByUserId,
    verifiedByUserId: input.actorUserId,
    verifiedAt,
  }).returning();
  const productAuthorizationStatus = ["PRODUCT_AUTHORIZATION", "PRODUCT_REGISTRATION"].includes(evidence.evidenceType)
    ? "VERIFIED"
    : profile.productAuthorizationStatus;
  const advertisingAuthorizationStatus = evidence.evidenceType === "ADVERTISING_LICENSE"
    ? "VERIFIED"
    : profile.advertisingAuthorizationStatus;
  await db.update(marketplaceProductComplianceProfiles).set({
    productAuthorizationStatus,
    advertisingAuthorizationStatus,
    updatedAt: verifiedAt,
  }).where(and(
    eq(marketplaceProductComplianceProfiles.id, profile.id),
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
  ));
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    eventType: "PRODUCT_EVIDENCE_VERIFIED",
    subjectRef: `marketplace-product:${input.productId}`,
    reasonCode: evidence.evidenceType,
    metadata: { evidenceId: verified.id, digest: evidence.digest, reason },
  }, db);
  return { evidenceId: verified.id, evidenceType: verified.evidenceType, verificationStatus: "VERIFIED" as const, verifiedAt };
}

export async function verifyMarketplaceProductClassification(input: {
  tenantId: string;
  actorUserId: number;
  productId: string;
  categoryId: string;
  reason: string;
}) {
  const db = await resolveDb();
  const categoryId = input.categoryId.trim().toUpperCase();
  const reason = input.reason.trim().slice(0, 1000);
  if (!PRODUCT_CATEGORIES.has(categoryId)) throw new TRPCError({ code: "BAD_REQUEST", message: "Unsupported compliance product category" });
  if (reason.length < 10) throw new TRPCError({ code: "BAD_REQUEST", message: "Classification review reason must contain at least 10 characters" });
  const [product] = await db.select({ id: marketplaceProducts.id, userId: marketplaceProducts.userId, brand: marketplaceProducts.brand }).from(marketplaceProducts).where(and(
    eq(marketplaceProducts.id, input.productId), eq(marketplaceProducts.tenantId, input.tenantId),
  )).limit(1);
  if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
  const profile = await ensureProfile({
    tenantId: input.tenantId,
    userId: product.userId,
    product: { id: product.id, platform: "unknown", productName: "", brand: product.brand, productCategory: null, updatedAt: new Date() },
    db,
  });
  const [labelEvidence] = await db.select({ id: marketplaceProductComplianceEvidence.id }).from(marketplaceProductComplianceEvidence).where(and(
    eq(marketplaceProductComplianceEvidence.tenantId, input.tenantId),
    eq(marketplaceProductComplianceEvidence.profileId, profile.id),
    eq(marketplaceProductComplianceEvidence.verificationStatus, "VERIFIED"),
    or(
      eq(marketplaceProductComplianceEvidence.evidenceType, "PRODUCT_LABEL"),
      eq(marketplaceProductComplianceEvidence.evidenceType, "PRODUCT_REGISTRATION"),
      eq(marketplaceProductComplianceEvidence.evidenceType, "PRODUCT_AUTHORIZATION"),
    ),
  )).limit(1);
  if (!labelEvidence) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Verify at least one official identity or product-label document before approving classification" });
  const verifiedAt = new Date();
  const [updated] = await db.update(marketplaceProductComplianceProfiles).set({
    categoryId,
    classificationStatus: "VERIFIED",
    verifiedByUserId: input.actorUserId,
    verifiedAt,
    updatedAt: verifiedAt,
  }).where(and(
    eq(marketplaceProductComplianceProfiles.id, profile.id),
    eq(marketplaceProductComplianceProfiles.tenantId, input.tenantId),
  )).returning();
  await appendAudit({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    eventType: "PRODUCT_CLASSIFICATION_VERIFIED",
    subjectRef: `marketplace-product:${input.productId}`,
    reasonCode: categoryId,
    metadata: { categoryId, reason, verifiedEvidenceId: labelEvidence.id },
  }, db);
  return { profileId: updated.id, categoryId, classificationStatus: "VERIFIED" as const, verifiedAt };
}

async function digestStoredEvidence(storageKey: string): Promise<string> {
  const stored = await storageStreamFile(storageKey);
  if (!stored || stored.isPartial || stored.totalLength <= 0 || stored.totalLength > MAX_EVIDENCE_BYTES) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Evidence file is unavailable" });
  }
  const hash = crypto.createHash("sha256");
  let byteCount = 0;
  for await (const chunk of stored.stream as AsyncIterable<Uint8Array>) {
    byteCount += chunk.byteLength;
    if (byteCount > MAX_EVIDENCE_BYTES) throw new TRPCError({ code: "BAD_REQUEST", message: "Evidence file exceeds the size limit" });
    hash.update(chunk);
  }
  if (byteCount !== stored.totalLength) throw new TRPCError({ code: "CONFLICT", message: "Evidence file is incomplete" });
  return hash.digest("hex");
}

function parseDate(value: string, field: string): Date {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: `Invalid ${field}` });
  return date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
