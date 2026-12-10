import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import {
  apiAuditEvents,
  marketplaceKeywordDiscoveries,
  marketplaceProducts,
  marketplaceSearchSnapshots,
  socialGrowthCompanionHandoffs,
  socialGrowthKeywordEvidence,
  socialGrowthProductControls,
} from "../../../drizzle/schema";
import type {
  SocialGrowthKeywordEvidenceItem,
  SocialGrowthKeywordSourceKind,
  SocialGrowthProductControlState,
  SocialGrowthProductOpportunity,
} from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { listSocialAnalyticsPages } from "../socialAnalyticsService";
import { getSocialGrowthPage } from "../socialGrowthService";

type ProductRow = {
  id: string;
  productName: string;
  productCategory: string | null;
  brand: string | null;
  status: string | null;
  updatedAt: Date;
};

type ProductControlRow = typeof socialGrowthProductControls.$inferSelect;
type KeywordEvidenceRow = typeof socialGrowthKeywordEvidence.$inferSelect;

function requireDb() {
  const db = getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Social Growth storage is unavailable",
    });
  }
  return db;
}

function stableKey(parts: Array<string | number | null | undefined>) {
  return createHash("sha256")
    .update(parts.map(value => String(value ?? "")).join("\u001f"))
    .digest("hex");
}

async function requirePageAccess(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  const pages = await listSocialAnalyticsPages(input.tenantId, input.userId);
  const page = pages.find(candidate => candidate.id === input.pageId);
  if (!page) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Social Page not found",
    });
  }
  return page;
}

async function requireProductAccess(input: {
  tenantId: string;
  userId: number;
  productId: string;
}) {
  const db = requireDb();
  const [product] = await db
    .select({
      id: marketplaceProducts.id,
      productName: marketplaceProducts.productName,
      productCategory: marketplaceProducts.productCategory,
      brand: marketplaceProducts.brand,
      status: marketplaceProducts.status,
      updatedAt: marketplaceProducts.updatedAt,
    })
    .from(marketplaceProducts)
    .where(
      and(
        eq(marketplaceProducts.id, input.productId),
        or(
          eq(marketplaceProducts.tenantId, input.tenantId),
          and(
            eq(marketplaceProducts.userId, input.userId),
            isNull(marketplaceProducts.tenantId)
          )
        )
      )
    )
    .limit(1);
  if (!product) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Marketplace product not found",
    });
  }
  return product as ProductRow;
}

function isLivePause(control: ProductControlRow | undefined, now: Date) {
  return Boolean(
    control?.state === "paused" &&
    (!control.snoozedUntil || control.snoozedUntil.getTime() > now.getTime())
  );
}

export function resolveSocialGrowthEffectiveProductControl(
  controls: Array<
    Pick<ProductControlRow, "pageId" | "state" | "reason" | "snoozedUntil">
  >,
  now = new Date()
): SocialGrowthProductOpportunity["control"] {
  const pageControl = controls.find(control => control.pageId !== null);
  const globalControl = controls.find(control => control.pageId === null);
  const globalExcluded = globalControl?.state === "excluded";
  const pageExcluded = pageControl?.state === "excluded";
  if (globalExcluded || pageExcluded) {
    const control = pageExcluded ? pageControl : globalControl;
    return {
      state: "excluded",
      scope: pageExcluded ? "page" : "product",
      reason: control?.reason ?? null,
      snoozedUntil: control?.snoozedUntil?.toISOString() ?? null,
    };
  }
  if (pageControl) {
    const state =
      pageControl.state === "paused" && !isLivePause(pageControl, now)
        ? "active"
        : (pageControl.state as SocialGrowthProductControlState);
    return {
      state,
      scope: "page",
      reason: pageControl.reason,
      snoozedUntil: pageControl.snoozedUntil?.toISOString() ?? null,
    };
  }
  if (globalControl) {
    const state =
      globalControl.state === "paused" && !isLivePause(globalControl, now)
        ? "active"
        : (globalControl.state as SocialGrowthProductControlState);
    return {
      state,
      scope: "product",
      reason: globalControl.reason,
      snoozedUntil: globalControl.snoozedUntil?.toISOString() ?? null,
    };
  }
  return {
    state: "active",
    scope: "default",
    reason: null,
    snoozedUntil: null,
  };
}

function isCategoryMatch(
  category: string | null,
  preferences: string[],
  observedTopCategories: string[]
) {
  const normalized = category?.trim().toLocaleLowerCase() ?? "";
  if (!normalized) return "unknown" as const;
  const expected = [...preferences, ...observedTopCategories]
    .map(value => value.trim().toLocaleLowerCase())
    .filter(Boolean);
  if (expected.includes(normalized)) return "strong_match" as const;
  if (
    expected.some(
      value => value.includes(normalized) || normalized.includes(value)
    )
  ) {
    return "possible_match" as const;
  }
  return expected.length ? ("unknown" as const) : ("possible_match" as const);
}

export function classifySocialGrowthProductOpportunity(input: {
  product: ProductRow;
  inventoryState: SocialGrowthProductOpportunity["pageState"];
  failedProductionRunCount: number;
  lastActivityAt: string | null;
  control: SocialGrowthProductOpportunity["control"];
  suitability: SocialGrowthProductOpportunity["suitability"];
}): SocialGrowthProductOpportunity {
  const rationale: string[] = [];
  let recommendation: SocialGrowthProductOpportunity["recommendation"];
  if (input.control.state === "excluded") {
    recommendation = "excluded";
    rationale.push("policy_excluded");
  } else if (input.control.state === "paused") {
    recommendation = "paused";
    rationale.push("policy_paused");
  } else if (input.inventoryState === "active_production") {
    recommendation = "continue_existing_work";
    rationale.push("active_production_exists");
  } else if (
    input.inventoryState === "video_ready" ||
    input.inventoryState === "ready_to_publish"
  ) {
    recommendation = "continue_prepared_content";
    rationale.push("prepared_content_exists");
  } else if (input.inventoryState === "new_to_page") {
    recommendation = "try_new_product";
    rationale.push("no_linked_page_history");
  } else {
    recommendation = "rotate_content_angle";
    rationale.push("reuse_with_new_angle");
  }
  if (input.suitability === "strong_match") {
    rationale.push("category_matches_strategy");
  } else if (input.suitability === "possible_match") {
    rationale.push("category_limited_evidence");
  } else {
    rationale.push("category_fit_unknown");
  }
  if (input.product.status && input.product.status !== "active") {
    rationale.push("catalog_not_active");
    if (recommendation === "try_new_product")
      recommendation = "review_product_match";
  }
  return {
    productId: input.product.id,
    productName: input.product.productName,
    category: input.product.productCategory,
    brand: input.product.brand,
    catalogStatus: input.product.status,
    catalogUpdatedAt: input.product.updatedAt.toISOString(),
    pageState: input.inventoryState,
    failedProductionRunCount: input.failedProductionRunCount,
    control: input.control,
    recommendation,
    suitability: input.suitability,
    rationale,
    lastActivityAt: input.lastActivityAt,
  };
}

export async function listSocialGrowthProductOpportunities(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  const page = await getSocialGrowthPage(input);
  const db = requireDb();
  const products = await db
    .select({
      id: marketplaceProducts.id,
      productName: marketplaceProducts.productName,
      productCategory: marketplaceProducts.productCategory,
      brand: marketplaceProducts.brand,
      status: marketplaceProducts.status,
      updatedAt: marketplaceProducts.updatedAt,
    })
    .from(marketplaceProducts)
    .where(
      or(
        eq(marketplaceProducts.tenantId, input.tenantId),
        and(
          eq(marketplaceProducts.userId, input.userId),
          isNull(marketplaceProducts.tenantId)
        )
      )
    )
    .orderBy(desc(marketplaceProducts.updatedAt))
    .limit(500);
  if (!products.length) return [];
  const controls = await db
    .select()
    .from(socialGrowthProductControls)
    .where(
      and(
        eq(socialGrowthProductControls.tenantId, input.tenantId),
        inArray(
          socialGrowthProductControls.productId,
          products.map(product => product.id)
        ),
        or(
          isNull(socialGrowthProductControls.pageId),
          eq(socialGrowthProductControls.pageId, input.pageId)
        )
      )
    );
  const controlsByProduct = new Map<string, ProductControlRow[]>();
  for (const control of controls) {
    const list = controlsByProduct.get(control.productId) ?? [];
    list.push(control);
    controlsByProduct.set(control.productId, list);
  }
  const inventoryByProduct = new Map(
    page.productInventory.map(item => [item.productId, item])
  );
  const strategy = page.growthStrategy.strategy;
  const preferences = [
    ...strategy.productCategoryPreferences,
    ...strategy.primaryContentCategories,
    ...strategy.expansionCategories,
  ];
  const topCategories = page.dna.observed.content.topProductCategories;
  return products.map(product => {
    const inventory = inventoryByProduct.get(product.id);
    const productControls = controlsByProduct.get(product.id) ?? [];
    return classifySocialGrowthProductOpportunity({
      product,
      inventoryState: inventory?.pageState ?? "new_to_page",
      failedProductionRunCount: inventory?.failedRunCount ?? 0,
      lastActivityAt: inventory?.lastActivityAt ?? null,
      control: resolveSocialGrowthEffectiveProductControl(productControls),
      suitability: isCategoryMatch(
        product.productCategory,
        preferences,
        topCategories
      ),
    });
  });
}

async function writeKeywordEvidence(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
  keyword: string;
  sourceKind: SocialGrowthKeywordSourceKind;
  provider?: string | null;
  locale?: string | null;
  evidenceRef?: Record<string, unknown>;
  observedMetrics?: SocialGrowthKeywordEvidenceItem["observedMetrics"];
  confidence?: number | null;
  idempotencyKey: string;
}) {
  const db = requireDb();
  assertSocialGrowthKeywordEvidenceMetrics(input);
  await db
    .insert(socialGrowthKeywordEvidence)
    .values({
      tenantId: input.tenantId,
      userId: input.userId,
      pageId: input.pageId,
      productId: input.productId,
      keyword: input.keyword.trim().slice(0, 160),
      sourceKind: input.sourceKind,
      provider: input.provider ?? null,
      locale: input.locale ?? null,
      evidenceRefJson: input.evidenceRef ?? {},
      observedMetricsJson: input.observedMetrics ?? null,
      confidence: input.confidence == null ? null : String(input.confidence),
      idempotencyKey: input.idempotencyKey,
    })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(socialGrowthKeywordEvidence)
    .where(
      and(
        eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
        eq(socialGrowthKeywordEvidence.idempotencyKey, input.idempotencyKey)
      )
    )
    .limit(1);
  if (!row) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  return keywordEvidenceReadModel(row);
}

function keywordEvidenceReadModel(
  row: KeywordEvidenceRow
): SocialGrowthKeywordEvidenceItem {
  return {
    id: row.id,
    keyword: row.keyword,
    sourceKind: row.sourceKind as SocialGrowthKeywordSourceKind,
    provider: row.provider,
    locale: row.locale,
    evidenceRef: row.evidenceRefJson ?? {},
    observedMetrics: row.observedMetricsJson ?? null,
    confidence: row.confidence == null ? null : Number(row.confidence),
    createdAt: row.createdAt.toISOString(),
  };
}

export function buildSocialGrowthProductKeywordSuggestions(
  product: Pick<ProductRow, "productName" | "productCategory" | "brand">,
  locale: "th-TH" | "en-US"
) {
  const suggestions =
    locale === "th-TH"
      ? [
          { keyword: product.productName, field: "productName" },
          { keyword: `${product.productName} รีวิว`, field: "productName" },
          { keyword: `${product.productName} ใช้ดีไหม`, field: "productName" },
          ...(product.productCategory
            ? [
                {
                  keyword: `${product.productCategory} รีวิว`,
                  field: "productCategory",
                },
                {
                  keyword: `แนะนำ${product.productCategory}`,
                  field: "productCategory",
                },
              ]
            : []),
          ...(product.brand
            ? [
                {
                  keyword: `${product.brand} ${product.productName}`,
                  field: "brand",
                },
              ]
            : []),
        ]
      : [
          { keyword: product.productName, field: "productName" },
          { keyword: `${product.productName} review`, field: "productName" },
          { keyword: `${product.productName} worth it`, field: "productName" },
          ...(product.productCategory
            ? [
                {
                  keyword: `best ${product.productCategory}`,
                  field: "productCategory",
                },
                {
                  keyword: `${product.productCategory} review`,
                  field: "productCategory",
                },
              ]
            : []),
          ...(product.brand
            ? [
                {
                  keyword: `${product.brand} ${product.productName}`,
                  field: "brand",
                },
              ]
            : []),
        ];
  const unique = new Map<string, { keyword: string; field: string }>();
  for (const suggestion of suggestions) {
    const keyword = suggestion.keyword
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 160);
    if (keyword)
      unique.set(keyword.toLocaleLowerCase(), { ...suggestion, keyword });
  }
  return [...unique.values()];
}

export function assertSocialGrowthKeywordEvidenceMetrics(input: {
  sourceKind: SocialGrowthKeywordSourceKind;
  observedMetrics: SocialGrowthKeywordEvidenceItem["observedMetrics"];
}) {
  if (input.sourceKind === "llm_hypothesis" && input.observedMetrics != null) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Generated keyword hypotheses cannot include measured popularity",
    });
  }
}

export async function researchSocialGrowthProductKeywords(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
  locale: "th-TH" | "en-US";
}) {
  await requirePageAccess(input);
  const product = await requireProductAccess(input);
  const source = [product.productName, product.brand, product.productCategory]
    .filter(Boolean)
    .join(" ");
  const suggestions = buildSocialGrowthProductKeywordSuggestions(
    product,
    input.locale
  );
  const result: SocialGrowthKeywordEvidenceItem[] = [];
  for (const suggestion of suggestions) {
    result.push(
      await writeKeywordEvidence({
        ...input,
        keyword: suggestion.keyword,
        sourceKind: "deterministic_suggestion",
        confidence: 0.65,
        evidenceRef: {
          productId: product.id,
          sourceField: suggestion.field,
          sourceTextDigest: stableKey([source]),
          generator: "social-growth-keyword-templates-v1",
        },
        idempotencyKey: `growth-keyword:${stableKey([
          input.tenantId,
          input.pageId,
          product.id,
          input.locale,
          suggestion.keyword.toLocaleLowerCase(),
        ])}`,
      })
    );
  }
  return result;
}

export async function linkMarketplaceKeywordDiscovery(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
  discoveryId: string;
}) {
  await requirePageAccess(input);
  await requireProductAccess(input);
  const db = requireDb();
  const [discovery] = await db
    .select()
    .from(marketplaceKeywordDiscoveries)
    .where(
      and(
        eq(marketplaceKeywordDiscoveries.id, input.discoveryId),
        eq(marketplaceKeywordDiscoveries.tenantId, input.tenantId),
        eq(marketplaceKeywordDiscoveries.userId, input.userId)
      )
    )
    .limit(1);
  if (!discovery) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Marketplace keyword discovery not found",
    });
  }
  const [snapshot] = await db
    .select()
    .from(marketplaceSearchSnapshots)
    .where(
      and(
        eq(marketplaceSearchSnapshots.id, discovery.snapshotId),
        eq(marketplaceSearchSnapshots.tenantId, input.tenantId),
        eq(marketplaceSearchSnapshots.userId, input.userId)
      )
    )
    .limit(1);
  if (!snapshot) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Marketplace search snapshot not found",
    });
  }
  const row = await writeKeywordEvidence({
    ...input,
    keyword: discovery.keyword,
    sourceKind:
      snapshot.sourceMode === "live_mcp" ||
      snapshot.sourceMode === "openai_hosted_shopee_mcp"
        ? "connector_observation"
        : "capture_observation",
    provider: discovery.provider,
    locale: snapshot.locale,
    evidenceRef: {
      discoveryId: discovery.id,
      snapshotId: snapshot.id,
      sourceMode: snapshot.sourceMode,
      region: snapshot.region,
      fieldCoveragePercent: snapshot.fieldCoveragePercent,
      unknownFieldCount: snapshot.unknownFieldCount,
    },
    observedMetrics: {
      resultCount: snapshot.itemCount,
      capturedAt: (
        snapshot.sourceCapturedAt ?? snapshot.capturedAt
      ).toISOString(),
    },
    confidence: snapshot.fieldCoveragePercent / 100,
    idempotencyKey: `growth-discovery:${stableKey([
      input.tenantId,
      input.userId,
      input.pageId,
      input.productId,
      discovery.id,
    ])}`,
  });
  return row;
}

export async function listSocialGrowthKeywordEvidence(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId?: string | null;
}) {
  await requirePageAccess(input);
  if (input.productId)
    await requireProductAccess({ ...input, productId: input.productId });
  const db = requireDb();
  const rows = await db
    .select()
    .from(socialGrowthKeywordEvidence)
    .where(
      and(
        eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
        eq(socialGrowthKeywordEvidence.userId, input.userId),
        eq(socialGrowthKeywordEvidence.pageId, input.pageId),
        ...(input.productId
          ? [eq(socialGrowthKeywordEvidence.productId, input.productId)]
          : [])
      )
    )
    .orderBy(desc(socialGrowthKeywordEvidence.createdAt))
    .limit(100);
  return rows.map(keywordEvidenceReadModel);
}

export async function setSocialGrowthProductControl(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  scope: "product" | "page";
  productId: string;
  state: SocialGrowthProductControlState;
  reason?: string | null;
  snoozedUntil?: string | null;
}) {
  await requirePageAccess(input);
  await requireProductAccess(input);
  const db = requireDb();
  const now = new Date();
  const snoozedUntil =
    input.state === "paused" && input.snoozedUntil
      ? new Date(input.snoozedUntil)
      : null;
  if (snoozedUntil && snoozedUntil.getTime() <= now.getTime()) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Pause end time must be in the future",
    });
  }
  if (
    snoozedUntil &&
    snoozedUntil.getTime() > now.getTime() + 366 * 86400_000
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Pause end time must be within one year",
    });
  }
  const saved = await db.transaction(async tx => {
    await tx.execute(
      sql`SELECT "id" FROM "marketplace_products" WHERE "id" = ${input.productId} FOR UPDATE`
    );
    const controlledPageId = input.scope === "product" ? null : input.pageId;
    const [existing] = await tx
      .select()
      .from(socialGrowthProductControls)
      .where(
        and(
          eq(socialGrowthProductControls.tenantId, input.tenantId),
          eq(socialGrowthProductControls.productId, input.productId),
          ...(controlledPageId === null
            ? [isNull(socialGrowthProductControls.pageId)]
            : [eq(socialGrowthProductControls.pageId, controlledPageId)])
        )
      )
      .limit(1);
    const values = {
      state: input.state,
      reason: input.reason?.trim() || null,
      snoozedUntil,
      changedByUserId: input.userId,
      updatedAt: now,
    };
    let savedControl: ProductControlRow;
    if (existing) {
      const [updated] = await tx
        .update(socialGrowthProductControls)
        .set(values)
        .where(eq(socialGrowthProductControls.id, existing.id))
        .returning();
      savedControl = updated;
    } else {
      const [created] = await tx
        .insert(socialGrowthProductControls)
        .values({
          tenantId: input.tenantId,
          productId: input.productId,
          pageId: controlledPageId,
          ...values,
        })
        .returning();
      savedControl = created;
    }
    await tx.insert(apiAuditEvents).values({
      traceId: randomUUID().replace(/-/g, "").slice(0, 32),
      eventType: "social_growth_product_control_changed",
      userId: input.userId,
      endpoint: "/api/trpc/socialGrowth.setProductControl",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        productId: input.productId,
        state: savedControl.state,
        reason: savedControl.reason,
        scope: input.scope,
      },
    });
    return savedControl;
  });
  return saved;
}

export async function createSocialGrowthCompanionHandoff(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId?: string | null;
  keywordEvidenceIds: string[];
  requestId: string;
}) {
  await requirePageAccess(input);
  if (input.productId)
    await requireProductAccess({ ...input, productId: input.productId });
  const db = requireDb();
  const evidence = await db
    .select({ id: socialGrowthKeywordEvidence.id })
    .from(socialGrowthKeywordEvidence)
    .where(
      and(
        eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
        eq(socialGrowthKeywordEvidence.userId, input.userId),
        eq(socialGrowthKeywordEvidence.pageId, input.pageId),
        inArray(socialGrowthKeywordEvidence.id, input.keywordEvidenceIds),
        ...(input.productId
          ? [eq(socialGrowthKeywordEvidence.productId, input.productId)]
          : [])
      )
    );
  if (evidence.length !== input.keywordEvidenceIds.length) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "One or more selected keywords are unavailable for this Page",
    });
  }
  const idempotencyKey = `companion:${stableKey([
    input.tenantId,
    input.userId,
    input.requestId,
    input.pageId,
    input.productId,
    ...[...input.keywordEvidenceIds].sort(),
  ])}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60_000);
  const [existing] = await db
    .select()
    .from(socialGrowthCompanionHandoffs)
    .where(
      and(
        eq(socialGrowthCompanionHandoffs.tenantId, input.tenantId),
        eq(socialGrowthCompanionHandoffs.userId, input.userId),
        eq(socialGrowthCompanionHandoffs.idempotencyKey, idempotencyKey)
      )
    )
    .limit(1);
  if (existing) {
    if (existing.consumedAt || existing.expiresAt <= now) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "This Companion handoff is no longer available; create a new handoff",
      });
    }
    return {
      handoffId: existing.id,
      expiresAt: existing.expiresAt.toISOString(),
    };
  }
  const [created] = await db
    .insert(socialGrowthCompanionHandoffs)
    .values({
      tenantId: input.tenantId,
      userId: input.userId,
      pageId: input.pageId,
      productId: input.productId ?? null,
      keywordEvidenceIdsJson: input.keywordEvidenceIds,
      idempotencyKey,
      expiresAt,
    })
    .onConflictDoNothing()
    .returning();
  if (!created) {
    const [reconciled] = await db
      .select()
      .from(socialGrowthCompanionHandoffs)
      .where(
        and(
          eq(socialGrowthCompanionHandoffs.tenantId, input.tenantId),
          eq(socialGrowthCompanionHandoffs.userId, input.userId),
          eq(socialGrowthCompanionHandoffs.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);
    if (!reconciled) throw new TRPCError({ code: "CONFLICT" });
    if (reconciled.consumedAt || reconciled.expiresAt <= now) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "This Companion handoff is no longer available; create a new handoff",
      });
    }
    return {
      handoffId: reconciled.id,
      expiresAt: reconciled.expiresAt.toISOString(),
    };
  }
  await db.insert(apiAuditEvents).values({
    traceId: randomUUID().replace(/-/g, "").slice(0, 32),
    eventType: "social_growth_companion_handoff_created",
    userId: input.userId,
    endpoint: "/api/trpc/socialGrowth.createCompanionHandoff",
    statusCode: 200,
    metadata: {
      tenantId: input.tenantId,
      pageId: input.pageId,
      productId: input.productId ?? null,
      keywordCount: input.keywordEvidenceIds.length,
      expiresAt: created.expiresAt.toISOString(),
    },
  });
  return { handoffId: created.id, expiresAt: created.expiresAt.toISOString() };
}

export async function consumeSocialGrowthCompanionHandoff(input: {
  tenantId: string;
  userId: number;
  handoffId: string;
}) {
  const db = requireDb();
  return db.transaction(async tx => {
    const now = new Date();
    const [handoff] = await tx
      .update(socialGrowthCompanionHandoffs)
      .set({ consumedAt: now })
      .where(
        and(
          eq(socialGrowthCompanionHandoffs.id, input.handoffId),
          eq(socialGrowthCompanionHandoffs.tenantId, input.tenantId),
          eq(socialGrowthCompanionHandoffs.userId, input.userId),
          isNull(socialGrowthCompanionHandoffs.consumedAt),
          gt(socialGrowthCompanionHandoffs.expiresAt, now)
        )
      )
      .returning();
    if (!handoff) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Companion handoff is expired, already used, or unavailable",
      });
    }
    const keywords = await tx
      .select({
        keyword: socialGrowthKeywordEvidence.keyword,
        sourceKind: socialGrowthKeywordEvidence.sourceKind,
        provider: socialGrowthKeywordEvidence.provider,
        locale: socialGrowthKeywordEvidence.locale,
        observedMetrics: socialGrowthKeywordEvidence.observedMetricsJson,
      })
      .from(socialGrowthKeywordEvidence)
      .where(
        and(
          eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
          eq(socialGrowthKeywordEvidence.userId, input.userId),
          eq(socialGrowthKeywordEvidence.pageId, handoff.pageId),
          inArray(
            socialGrowthKeywordEvidence.id,
            handoff.keywordEvidenceIdsJson
          )
        )
      );
    if (keywords.length !== handoff.keywordEvidenceIdsJson.length) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Companion handoff evidence is no longer available",
      });
    }
    const [product] = handoff.productId
      ? await tx
          .select({ productName: marketplaceProducts.productName })
          .from(marketplaceProducts)
          .where(
            and(
              eq(marketplaceProducts.id, handoff.productId),
              or(
                eq(marketplaceProducts.tenantId, input.tenantId),
                and(
                  eq(marketplaceProducts.userId, input.userId),
                  isNull(marketplaceProducts.tenantId)
                )
              )
            )
          )
          .limit(1)
      : [];
    await tx.insert(apiAuditEvents).values({
      traceId: randomUUID().replace(/-/g, "").slice(0, 32),
      eventType: "social_growth_companion_handoff_consumed",
      userId: input.userId,
      endpoint: "/api/marketplace-captures/social-growth/handoffs/:handoffId",
      statusCode: 200,
      metadata: {
        tenantId: input.tenantId,
        pageId: handoff.pageId,
        productId: handoff.productId,
        keywordCount: keywords.length,
      },
    });
    return {
      pageId: handoff.pageId,
      productId: handoff.productId,
      productName: product?.productName ?? null,
      keywords: keywords.map(keyword => ({
        keyword: keyword.keyword,
        sourceKind: keyword.sourceKind,
        provider: keyword.provider,
        locale: keyword.locale,
        observedMetrics: keyword.observedMetrics,
      })),
    };
  });
}
