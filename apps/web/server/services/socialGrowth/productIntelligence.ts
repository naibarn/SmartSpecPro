import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import {
  apiAuditEvents,
  groupMembers,
  marketplaceKeywordDiscoveries,
  marketplaceAutoReviewRuns,
  marketplaceProductGroupShares,
  marketplaceProducts,
  marketplaceSearchSnapshots,
  socialGrowthCompanionHandoffs,
  socialGrowthKeywordEvidence,
  socialGrowthProductControls,
  socialGrowthTrackedProductKeywords,
  socialPostAnalyticsSnapshots,
  socialPosts,
  workerJobs,
  userGroups,
} from "../../../drizzle/schema";
import type {
  SocialGrowthKeywordEvidenceItem,
  SocialGrowthKeywordSourceKind,
  SocialGrowthPerformanceCohort,
  SocialGrowthProductControlState,
  SocialGrowthProductOpportunity,
} from "../../../shared/socialGrowth";
import { socialGrowthPageKeywordResearchResultSchema } from "../../../shared/socialGrowth";
import { getDb } from "../../db";
import { marketplaceOwnerTenantScope } from "../marketplaceTenantScope";
import { listSocialAnalyticsPages } from "../socialAnalyticsService";
import { getSocialGrowthPage } from "../socialGrowthService";
import { getSkillByIdAsync, syncSingleSkillIfChanged } from "../skillRegistry";
import { startSkillTask } from "../skillExecutor";
import {
  matchTrackedProductKeywords,
  normalizeTrackedProductKeyword,
  type ProductContentKeywordPost,
  type TrackedProductKeyword,
} from "./productContentKeywords";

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

const PAGE_KEYWORD_RESEARCH_SKILL_ID = "social-growth-keyword-researcher";
// Require 5+ posts, >=30% of categorized output, category n>=3 and Page n>=5;
// the category's 7-day median must be below 75% of the Page median.
const CATEGORY_SATURATION_MIN_POSTS = 5;
const CATEGORY_SATURATION_MIN_SHARE = 0.3;
const CATEGORY_SATURATION_MIN_CATEGORY_SAMPLES = 3;
const CATEGORY_SATURATION_MIN_PAGE_SAMPLES = 5;
const CATEGORY_SATURATION_WEAK_PERFORMANCE_RATIO = 0.75;

export function evaluateSocialGrowthCategorySaturation(input: {
  productionPostCount: number;
  productionShare: number | null;
  categoryPerformance: {
    metrics: { views: { median?: number | null; sampleCount: number } };
  } | null;
  pagePerformance: {
    metrics: { views: { median?: number | null; sampleCount: number } };
  } | null;
}): NonNullable<SocialGrowthProductOpportunity["categorySaturation"]> {
  const categoryViews = input.categoryPerformance?.metrics.views;
  const pageViews = input.pagePerformance?.metrics.views;
  const categoryMedianViews = categoryViews?.median ?? null;
  const pageMedianViews = pageViews?.median ?? null;
  const enoughPerformanceEvidence =
    categoryViews !== undefined &&
    categoryViews.sampleCount >= CATEGORY_SATURATION_MIN_CATEGORY_SAMPLES &&
    categoryMedianViews !== null &&
    pageViews !== undefined &&
    pageViews.sampleCount >= CATEGORY_SATURATION_MIN_PAGE_SAMPLES &&
    pageMedianViews !== null &&
    pageMedianViews > 0;
  const enoughProductionEvidence = input.productionShare !== null;
  const status =
    !enoughPerformanceEvidence || !enoughProductionEvidence
      ? "unknown"
      : input.productionPostCount >= CATEGORY_SATURATION_MIN_POSTS &&
          input.productionShare! >= CATEGORY_SATURATION_MIN_SHARE &&
          categoryMedianViews! <
            pageMedianViews! * CATEGORY_SATURATION_WEAK_PERFORMANCE_RATIO
        ? "saturated"
        : "not_saturated";

  return {
    status,
    productionPostCount: input.productionPostCount,
    productionShare: input.productionShare,
    targetAgeDays: 7,
    categoryMedianViews,
    pageMedianViews,
    categoryViewSampleCount: categoryViews?.sampleCount ?? 0,
    pageViewSampleCount: pageViews?.sampleCount ?? 0,
  };
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function timestampIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function safePostUrl(value: unknown): string | null {
  const candidate = textValue(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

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
  if (!expected.length) return "unknown" as const;
  if (expected.includes(normalized)) return "strong_match" as const;
  if (
    expected.some(
      value => value.includes(normalized) || normalized.includes(value)
    )
  ) {
    return "possible_match" as const;
  }
  return "unknown" as const;
}

const PAGE_TERM_ALIASES: Record<string, string[]> = {
  ตกแต่งบ้าน: [
    "ของแต่งบ้าน",
    "home decor",
    "home decoration",
    "decoration",
    "decor",
  ],
  ของแต่งบ้าน: [
    "ตกแต่งบ้าน",
    "home decor",
    "home decoration",
    "decoration",
    "decor",
  ],
  "home decoration": ["ตกแต่งบ้าน", "ของแต่งบ้าน", "home decor"],
  "christmas decor": ["คริสต์มาส", "christmas", "home decor", "decoration"],
  คริสต์มาส: ["christmas"],
  ไฟคริสต์มาส: ["christmas lights", "christmas lighting"],
  ต้นคริสต์มาส: ["christmas tree"],
  ไฟโซล่า: ["solar light", "solar garden"],
  ไฟประดับ: ["string light", "decorative light"],
};

function normalizeMatchText(value: string) {
  return value
    .replace(/^#+/u, "")
    .normalize("NFKC")
    .replace(/([a-z])([A-Z])/gu, "$1 $2")
    .toLocaleLowerCase()
    .replace(/[._-]+/gu, " ")
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function termMatchesProduct(term: string, productText: string) {
  const normalizedTerm = normalizeMatchText(term);
  const normalizedProduct = normalizeMatchText(productText);
  if (!normalizedTerm || !normalizedProduct) return false;
  const aliases = PAGE_TERM_ALIASES[normalizedTerm] ?? [];
  return [normalizedTerm, ...aliases].some(alias => {
    const normalizedAlias = normalizeMatchText(alias);
    if (normalizedProduct.includes(normalizedAlias)) return true;
    const words = normalizedAlias.split(" ").filter(word => word.length > 2);
    return (
      words.length > 1 && words.every(word => normalizedProduct.includes(word))
    );
  });
}

function pageTermMatchesProduct(input: {
  terms: string[];
  product: ProductRow;
  trackedKeywords: string[];
}) {
  const productText = [
    input.product.productName,
    input.product.brand ?? "",
    input.product.productCategory ?? "",
  ].join(" ");
  const matched = new Map<string, string>();
  for (const term of input.terms) {
    if (termMatchesProduct(term, productText)) {
      matched.set(normalizeMatchText(term), term.replace(/^#+/u, "").trim());
    }
  }
  const normalizedTracked = new Set(
    input.trackedKeywords.map(normalizeMatchText)
  );
  for (const term of input.terms) {
    const aliases = PAGE_TERM_ALIASES[normalizeMatchText(term)] ?? [];
    if (
      [term, ...aliases].some(alias =>
        normalizedTracked.has(normalizeMatchText(alias))
      )
    ) {
      matched.set(normalizeMatchText(term), term.replace(/^#+/u, "").trim());
    }
  }
  return [...matched.values()];
}

export function classifySocialGrowthProductOpportunity(input: {
  product: ProductRow;
  inventoryState: SocialGrowthProductOpportunity["pageState"];
  failedProductionRunCount: number;
  lastActivityAt: string | null;
  control: SocialGrowthProductOpportunity["control"];
  suitability: SocialGrowthProductOpportunity["suitability"];
  matchingPageTerms?: string[];
  productionSignal?: SocialGrowthProductOpportunity["productionSignal"];
  audiencePerformance?: SocialGrowthProductOpportunity["audiencePerformance"];
  categorySaturation?: SocialGrowthProductOpportunity["categorySaturation"];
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
  } else if (input.categorySaturation?.status === "saturated") {
    recommendation = "reduce_category_output";
    rationale.push("category_overproduced_low_performance");
  } else if (
    input.inventoryState === "new_to_page" &&
    input.suitability === "strong_match"
  ) {
    recommendation = "try_new_product";
    rationale.push("no_linked_page_history");
  } else if (input.suitability !== "strong_match") {
    recommendation = "review_product_match";
    rationale.push("no_verified_content_topic_match");
  } else {
    recommendation = "rotate_content_angle";
    rationale.push("reuse_with_new_angle");
  }
  if (input.suitability === "strong_match") {
    rationale.push(
      input.matchingPageTerms?.length
        ? "matches_page_keywords"
        : "category_matches_strategy"
    );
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
    additionalRecommendation:
      input.categorySaturation?.status === "saturated"
        ? "create_non_commerce_content"
        : null,
    suitability: input.suitability,
    matchingPageTerms: input.matchingPageTerms ?? [],
    productionSignal: input.productionSignal ?? {
      matchedTermPostOccurrences: 0,
      terms: [],
    },
    audienceInterest: { status: "unknown", source: null },
    audiencePerformance: input.audiencePerformance ?? {
      status: "unavailable",
      cohorts: [],
    },
    categorySaturation: input.categorySaturation ?? {
      status: "unknown",
      productionPostCount: 0,
      productionShare: null,
      targetAgeDays: 7,
      categoryMedianViews: null,
      pageMedianViews: null,
      categoryViewSampleCount: 0,
      pageViewSampleCount: 0,
    },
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
  const accessibleGroupProduct = sql`EXISTS (
    SELECT 1
    FROM ${marketplaceProductGroupShares}
    INNER JOIN ${groupMembers}
      ON ${groupMembers.groupId} = ${marketplaceProductGroupShares.groupId}
    INNER JOIN ${userGroups}
      ON ${userGroups.id} = ${groupMembers.groupId}
    WHERE ${marketplaceProductGroupShares.productId} = ${marketplaceProducts.id}
      AND ${marketplaceProductGroupShares.tenantId} = ${input.tenantId}
      AND ${marketplaceOwnerTenantScope(marketplaceProducts.tenantId, input.tenantId)}
      AND ${groupMembers.userId} = ${input.userId}
      AND ${groupMembers.status} = 'active'
      AND ${userGroups.tenantId} = ${input.tenantId}
      AND ${userGroups.deletedAt} IS NULL
      AND ${marketplaceProductGroupShares.permission} IN ('read', 'read_update')
  )`;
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
        and(
          eq(marketplaceProducts.userId, input.userId),
          marketplaceOwnerTenantScope(marketplaceProducts.tenantId, input.tenantId),
        ),
        accessibleGroupProduct,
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
    page.productInventory.items.map(item => [item.productId, item])
  );
  const strategy = page.growthStrategy.strategy;
  const preferences = [
    ...strategy.productCategoryPreferences,
    ...strategy.primaryContentCategories,
    ...strategy.expansionCategories,
  ];
  const pageTerms = page.pageKeywords.terms.filter(
    term =>
      (term.termType === "content_topic" &&
        term.source === "verified_content_keyword") ||
      (term.termType === "publishing_hashtag" &&
        term.source === "caption_hashtag" &&
        term.postCount > 0)
  );
  const trackedRows = products.length
    ? await db
        .select({
          productId: socialGrowthTrackedProductKeywords.productId,
          keyword: socialGrowthTrackedProductKeywords.keyword,
        })
        .from(socialGrowthTrackedProductKeywords)
        .where(
          and(
            eq(socialGrowthTrackedProductKeywords.tenantId, input.tenantId),
            eq(socialGrowthTrackedProductKeywords.pageId, input.pageId),
            eq(socialGrowthTrackedProductKeywords.status, "active")
          )
        )
    : [];
  const trackedByProduct = new Map<string, string[]>();
  for (const row of trackedRows) {
    const keywords = trackedByProduct.get(row.productId) ?? [];
    keywords.push(row.keyword);
    trackedByProduct.set(row.productId, keywords);
  }
  return products.map(product => {
    const inventory = inventoryByProduct.get(product.id);
    const productControls = controlsByProduct.get(product.id) ?? [];
    const trackedKeywords = trackedByProduct.get(product.id) ?? [];
    const matchingPageTerms = pageTermMatchesProduct({
      terms: pageTerms.map(term => term.keyword),
      product,
      trackedKeywords,
    });
    const matchingTermRows = pageTerms.filter(term =>
      matchingPageTerms.some(
        matched =>
          normalizeMatchText(matched) === normalizeMatchText(term.keyword)
      )
    );
    const categorySuitability = isCategoryMatch(
      product.productCategory,
      preferences,
      []
    );
    const suitability = matchingPageTerms.length
      ? "strong_match"
      : categorySuitability;
    const categoryCohorts = page.dna.observed.performanceCohorts.filter(
      (cohort: SocialGrowthPerformanceCohort) =>
        cohort.dimension === "productCategory" &&
        normalizeMatchText(cohort.value) ===
          normalizeMatchText(product.productCategory ?? "")
    );
    const categoryProduction = (
      page.dna.observed.content.productCategoryProduction ?? []
    ).find(
      item =>
        normalizeMatchText(item.category) ===
        normalizeMatchText(product.productCategory ?? "")
    );
    const categorySaturation = evaluateSocialGrowthCategorySaturation({
      productionPostCount: categoryProduction?.postCount ?? 0,
      productionShare: categoryProduction?.productionShare ?? null,
      categoryPerformance:
        categoryCohorts.find(
          cohort =>
            cohort.targetAgeDays === 7 && cohort.provenance === "source_fact"
        ) ?? null,
      pagePerformance:
        page.dna.observed.audiencePerformanceWindows?.find(
          window => window.targetAgeDays === 7
        ) ?? null,
    });
    const agePerformanceCohorts = [
      ...matchingTermRows.flatMap(term => term.agePerformance),
      ...categoryCohorts,
    ].filter(
      (cohort, index, cohorts) =>
        cohorts.findIndex(
          item =>
            item.dimension === cohort.dimension &&
            item.value === cohort.value &&
            item.provenance === cohort.provenance &&
            item.targetAgeDays === cohort.targetAgeDays
        ) === index
    );
    const audiencePerformanceStatus = agePerformanceCohorts.some(
      cohort => cohort.metrics.views.sampleCount > 0
    )
      ? agePerformanceCohorts.some(
          cohort =>
            cohort.coverage !== 1 && cohort.metrics.views.sampleCount > 0
        )
        ? "partial"
        : "available"
      : "unavailable";
    return classifySocialGrowthProductOpportunity({
      product,
      inventoryState: inventory?.pageState ?? "new_to_page",
      failedProductionRunCount: inventory?.failedRunCount ?? 0,
      lastActivityAt: inventory?.lastActivityAt ?? null,
      control: resolveSocialGrowthEffectiveProductControl(productControls),
      suitability,
      matchingPageTerms,
      productionSignal: {
        matchedTermPostOccurrences: matchingTermRows.reduce(
          (sum, term) => sum + term.postCount,
          0
        ),
        terms: matchingTermRows.map(term => ({
          term: term.keyword,
          postCount: term.postCount,
        })),
      },
      audiencePerformance: {
        status: audiencePerformanceStatus,
        cohorts: agePerformanceCohorts,
      },
      categorySaturation,
    });
  });
}

async function writeKeywordEvidence(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string | null;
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

export async function startSocialGrowthPageKeywordResearch(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  requestId: string;
  locale: "th-TH" | "en-US";
}) {
  await requirePageAccess(input);
  const page = await getSocialGrowthPage(input);
  const seedHashtags = page.pageKeywords.topHashtags.map(term => ({
    hashtag: term.keyword,
    postCount: term.postCount,
  }));
  const seedContentTopics = page.pageKeywords.terms
    .filter(
      term =>
        term.termType === "content_topic" &&
        term.source === "verified_content_keyword"
    )
    .slice(0, 10)
    .map(term => ({ topic: term.keyword, postCount: term.postCount }));
  const strategy = page.growthStrategy.strategy;
  const performanceEvidence = page.pageKeywords.terms
    .filter(
      term =>
        term.termType === "publishing_hashtag" ||
        (term.termType === "content_topic" &&
          term.source === "verified_content_keyword")
    )
    .flatMap(term => [
      ...term.agePerformance.map(cohort => ({
        termType: term.termType,
        term: term.keyword,
        contentType: null,
        ageDays: cohort.targetAgeDays,
        eligiblePosts: cohort.eligiblePosts,
        snapshotPosts: cohort.snapshotPosts,
        coverage: cohort.coverage,
        medianViews: cohort.metrics.views.median,
        viewSampleCount: cohort.metrics.views.sampleCount,
      })),
      ...term.agePerformanceByContentType.map(cohort => ({
        termType: term.termType,
        term: term.keyword,
        contentType: cohort.contentType,
        ageDays: cohort.targetAgeDays,
        eligiblePosts: cohort.eligiblePosts,
        snapshotPosts: cohort.snapshotPosts,
        coverage: cohort.coverage,
        medianViews: cohort.metrics.views.median,
        viewSampleCount: cohort.metrics.views.sampleCount,
      })),
    ])
    .slice(0, 50);
  const csvHashtagPerformance = page.pageKeywords.terms
    .flatMap(term => {
      const csv = term.csvPerformance;
      if (!csv) return [];
      return [
        ...(csv.metrics.views ?? []).map(views => ({
          termType: term.termType,
          term: term.keyword,
          contentType: null,
          source: "meta_csv",
          metric: "median_views_per_post",
          period: views.period,
          median: views.median,
          sampleCount: views.sampleCount,
          eligibleCount: views.eligibleCount,
        })),
        ...csv.contentTypeCohorts.flatMap(cohort =>
          (cohort.metrics.views ?? []).map(views => ({
            termType: term.termType,
            term: term.keyword,
            contentType: cohort.contentType,
            source: "meta_csv",
            metric: "median_views_per_post",
            period: views.period,
            median: views.median,
            sampleCount: views.sampleCount,
            eligibleCount: views.eligibleCount,
          }))
        ),
        ...csv.followsPer1000Views.map(rate => ({
          termType: term.termType,
          term: term.keyword,
          contentType: null,
          source: "meta_csv",
          metric: "median_follows_per_1000_views",
          period: rate.period,
          median: rate.median,
          sampleCount: rate.sampleCount,
          eligibleCount: rate.eligibleCount,
        })),
      ];
    })
    .slice(0, 80);

  const syncResult = await syncSingleSkillIfChanged(
    PAGE_KEYWORD_RESEARCH_SKILL_ID
  );
  if (syncResult.error) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "Page keyword research is unavailable because its AI Skill could not be loaded.",
    });
  }
  const skill = await getSkillByIdAsync(PAGE_KEYWORD_RESEARCH_SKILL_ID);
  if (!skill || skill.executionMode !== "llm-only") {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "Page keyword research is unavailable because its registered AI Skill is not ready.",
    });
  }

  const pageCategory = page.page.readiness?.pageCategory ?? null;
  const pagePositioning = page.growthStrategy.strategy.positioning;
  const researchRunId = stableKey([
    input.tenantId,
    input.userId,
    input.pageId,
    input.requestId,
  ]);
  const prompt = [
    `Research new product-search keywords and hashtags for this social Page. Respond in ${input.locale === "th-TH" ? "Thai" : "English"}.`,
    "Use the owner-declared Page strategy and verified content topics as identity signals. Treat hashtag counts only as production frequency, never as audience demand or interest.",
    `Observed Page evidence (may be incomplete): ${JSON.stringify({
      pageCategory,
      pagePositioning,
      primaryContentCategories: strategy.primaryContentCategories,
      expansionCategories: strategy.expansionCategories,
      contentObjectives: strategy.contentObjectives,
      verifiedContentTopics: seedContentTopics,
      publishingHashtagFrequency: seedHashtags,
      ageMatchedPerformance: performanceEvidence,
      csvHashtagPerformance,
    })}`,
    "Use age-matched performance only with its age window and sample/eligible counts. Use CSV performance only with its source, metric period, sample/eligible counts, and compatible post type. Never pool mismatched periods or label lifetime totals as historical age snapshots. Treat performance as an observed association, not a cause or proof of audience demand. Do not infer audience interest, demand, external trends, search volume, sales, or popularity from hashtag frequency or from this LLM task. All recommendations are hypotheses.",
    "Do not require an existing product. Do not repeat any seed hashtag or verified content topic. Return at most 12 useful, distinct product-search keywords or publishing hashtags. Hashtags must be a single token beginning with #; keywords may contain spaces.",
    'Return only one JSON object with this exact shape: {"recommendations":[{"term":"...","kind":"keyword|hashtag","rationale":"..."}]}',
  ].join("\n");
  const { taskId, created } = await startSkillTask(
    skill,
    {
      prompt,
      runId: researchRunId,
      extraParams: {
        pageId: input.pageId,
        requestId: input.requestId,
        locale: input.locale,
        pageName: page.page.pageName,
        pageCategory,
        pagePositioning,
        topHashtags: seedHashtags,
        seedContentTopics,
        ageMatchedPerformance: performanceEvidence,
        csvHashtagPerformance,
        analyzedPublishedPostCount:
          page.pageKeywords.analyzedPublishedPostCount,
        historyCapped: page.pageKeywords.historyCapped,
      },
    },
    input.userId,
    input.tenantId,
    "",
    {
      idempotencyKey: `growth-page-keywords:${researchRunId}`,
      activeDedupeKey: `growth-page-keywords:${input.userId}:${input.pageId}`,
    }
  );
  const [job] = await requireDb()
    .select({ inputJson: workerJobs.inputJson })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.id, taskId),
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId)
      )
    )
    .limit(1);
  if (!job) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "The analysis job could not be reconciled. Refresh the Page and check its task status before retrying.",
    });
  }
  const jobInput = jsonRecord(job?.inputJson);
  const params = jsonRecord(jobInput.params);
  const extraParams = jsonRecord(params.extraParams);
  if (
    jobInput.skillId !== PAGE_KEYWORD_RESEARCH_SKILL_ID ||
    Number(extraParams.pageId) !== input.pageId ||
    typeof extraParams.requestId !== "string"
  ) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "The analysis job could not be reconciled with this Page.",
    });
  }
  const actualSeedHashtags = Array.isArray(extraParams.topHashtags)
    ? extraParams.topHashtags
        .map(entry => jsonRecord(entry))
        .filter(
          entry =>
            typeof entry.hashtag === "string" &&
            typeof entry.postCount === "number"
        )
        .map(entry => ({
          hashtag: String(entry.hashtag),
          postCount: Number(entry.postCount),
        }))
    : seedHashtags;
  const actualSeedContentTopics = Array.isArray(extraParams.seedContentTopics)
    ? extraParams.seedContentTopics
        .map(entry => jsonRecord(entry))
        .filter(
          entry =>
            typeof entry.topic === "string" &&
            typeof entry.postCount === "number"
        )
        .map(entry => ({
          topic: String(entry.topic),
          postCount: Number(entry.postCount),
        }))
    : seedContentTopics;
  return {
    taskId,
    requestId: extraParams.requestId,
    seedHashtags: actualSeedHashtags,
    seedContentTopics: actualSeedContentTopics,
    reused: !created,
  };
}

function normalizePageKeywordRecommendation(
  rawTerm: string,
  kind: "keyword" | "hashtag"
) {
  const trimmed = rawTerm.normalize("NFKC").replace(/\s+/gu, " ").trim();
  const withoutPrefix = trimmed.replace(/^#+\s*/u, "");
  if (!withoutPrefix || (kind === "hashtag" && /\s/u.test(withoutPrefix))) {
    return null;
  }
  const term = kind === "hashtag" ? `#${withoutPrefix}` : withoutPrefix;
  return {
    term: term.slice(0, 160),
    normalized: withoutPrefix.toLocaleLowerCase(),
  };
}

function parsePageKeywordSkillResult(value: unknown) {
  const result = jsonRecord(value);
  const message = textValue(result.message) ?? textValue(result.content);
  if (!message) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message:
        "The AI Skill returned no recommendations. Please run the analysis again.",
    });
  }
  const unfenced = message
    .trim()
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    const objectText = unfenced.match(/\{[\s\S]*\}/u)?.[0];
    try {
      parsed = objectText ? JSON.parse(objectText) : null;
    } catch {
      parsed = null;
    }
  }
  const validated =
    socialGrowthPageKeywordResearchResultSchema.safeParse(parsed);
  if (!validated.success) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message:
        "The AI Skill response could not be read. Please run the analysis again.",
    });
  }
  return validated.data;
}

export async function completeSocialGrowthPageKeywordResearch(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  taskId: string;
  requestId: string;
}) {
  await requirePageAccess(input);
  const db = requireDb();
  const [job] = await db
    .select({
      status: workerJobs.status,
      inputJson: workerJobs.inputJson,
      outputJson: workerJobs.outputJson,
    })
    .from(workerJobs)
    .where(
      and(
        eq(workerJobs.id, input.taskId),
        eq(workerJobs.tenantId, input.tenantId),
        eq(workerJobs.requestedByUserId, input.userId),
        eq(workerJobs.jobType, "skill.execute")
      )
    )
    .limit(1);
  if (!job) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "The keyword research task is not available for this Page.",
    });
  }
  const jobInput = jsonRecord(job.inputJson);
  const params = jsonRecord(jobInput.params);
  const extraParams = jsonRecord(params.extraParams);
  if (
    jobInput.skillId !== PAGE_KEYWORD_RESEARCH_SKILL_ID ||
    Number(extraParams.pageId) !== input.pageId ||
    extraParams.requestId !== input.requestId
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "The keyword research task does not match this Page request.",
    });
  }
  if (job.status !== "succeeded" && job.status !== "completed") {
    if (["failed", "cancelled", "canceled", "expired"].includes(job.status)) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "The AI Skill could not complete this analysis. Check the AI provider and available credits, then retry.",
      });
    }
    return { status: "running" as const, recommendations: [] };
  }

  const output = jsonRecord(job.outputJson);
  const skillResult = jsonRecord(output.skillExecutionResult);
  if (skillResult.success !== true) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "The AI Skill could not complete this analysis. Check the AI provider and available credits, then retry.",
    });
  }
  const parsed = parsePageKeywordSkillResult(skillResult);
  const seedHashtags = Array.isArray(extraParams.topHashtags)
    ? extraParams.topHashtags
        .map(entry => jsonRecord(entry))
        .filter(
          entry =>
            typeof entry.hashtag === "string" &&
            typeof entry.postCount === "number"
        )
        .map(entry => ({
          hashtag: String(entry.hashtag),
          postCount: Number(entry.postCount),
        }))
    : [];
  const seedTerms = new Set(
    seedHashtags.map(seed =>
      seed.hashtag.replace(/^#+/u, "").normalize("NFKC").toLocaleLowerCase()
    )
  );
  const deduped = new Map<
    string,
    { term: string; kind: "keyword" | "hashtag"; rationale: string | null }
  >();
  for (const recommendation of parsed.recommendations) {
    const normalized = normalizePageKeywordRecommendation(
      recommendation.term,
      recommendation.kind
    );
    if (
      !normalized ||
      seedTerms.has(normalized.normalized) ||
      deduped.has(`${recommendation.kind}:${normalized.normalized}`)
    ) {
      continue;
    }
    deduped.set(`${recommendation.kind}:${normalized.normalized}`, {
      term: normalized.term,
      kind: recommendation.kind,
      rationale: recommendation.rationale?.trim().slice(0, 300) || null,
    });
  }
  if (!deduped.size) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message:
        "The AI Skill did not suggest any new keywords. Please retry the analysis.",
    });
  }

  const saved: SocialGrowthKeywordEvidenceItem[] = [];
  for (const [normalizedKind, recommendation] of deduped) {
    saved.push(
      await writeKeywordEvidence({
        tenantId: input.tenantId,
        userId: input.userId,
        pageId: input.pageId,
        productId: null,
        keyword: recommendation.term,
        sourceKind: "llm_hypothesis",
        provider: PAGE_KEYWORD_RESEARCH_SKILL_ID,
        locale:
          typeof extraParams.locale === "string" ? extraParams.locale : null,
        evidenceRef: {
          generator: PAGE_KEYWORD_RESEARCH_SKILL_ID,
          taskId: input.taskId,
          requestId: input.requestId,
          recommendationKind: recommendation.kind,
          rationale: recommendation.rationale,
          seedHashtags,
          popularityStatus: "not_measured",
        },
        observedMetrics: null,
        idempotencyKey: `growth-page-keyword:${stableKey([
          input.tenantId,
          input.userId,
          input.pageId,
          input.taskId,
          normalizedKind,
        ])}`,
      })
    );
  }
  return { status: "completed" as const, recommendations: saved };
}

export async function listSocialGrowthPageKeywordHypotheses(input: {
  tenantId: string;
  userId: number;
  pageId: number;
}) {
  await requirePageAccess(input);
  const db = requireDb();
  const rows = await db
    .select()
    .from(socialGrowthKeywordEvidence)
    .where(
      and(
        eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
        eq(socialGrowthKeywordEvidence.userId, input.userId),
        eq(socialGrowthKeywordEvidence.pageId, input.pageId),
        isNull(socialGrowthKeywordEvidence.productId),
        eq(socialGrowthKeywordEvidence.sourceKind, "llm_hypothesis")
      )
    )
    .orderBy(desc(socialGrowthKeywordEvidence.createdAt))
    .limit(100);
  return rows.map(keywordEvidenceReadModel);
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

export async function listSocialGrowthTrackedProductKeywords(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
}) {
  await requirePageAccess(input);
  await requireProductAccess(input);
  const db = requireDb();

  const keywordRows = await db
    .select()
    .from(socialGrowthTrackedProductKeywords)
    .where(
      and(
        eq(socialGrowthTrackedProductKeywords.tenantId, input.tenantId),
        eq(socialGrowthTrackedProductKeywords.pageId, input.pageId),
        eq(socialGrowthTrackedProductKeywords.productId, input.productId)
      )
    )
    .orderBy(desc(socialGrowthTrackedProductKeywords.updatedAt));
  const keywords: TrackedProductKeyword[] = keywordRows.map(row => ({
    id: row.id,
    keyword: row.keyword,
    normalizedKeyword: row.normalizedKeyword,
    kind: row.kind as TrackedProductKeyword["kind"],
    source: row.source as TrackedProductKeyword["source"],
    status: row.status as TrackedProductKeyword["status"],
    createdAt: row.createdAt.toISOString(),
  }));

  const publishedRows = await db
    .select({
      id: socialPosts.id,
      providerPostId: socialPosts.providerPostId,
      status: socialPosts.status,
      contentText: socialPosts.contentText,
      contentLink: socialPosts.contentLink,
      publishedAt: socialPosts.publishedAt,
      metadata: socialPosts.metadata,
    })
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.tenantId, input.tenantId),
        eq(socialPosts.pageId, input.pageId),
        eq(socialPosts.status, "published")
      )
    )
    .orderBy(desc(socialPosts.publishedAt), desc(socialPosts.id))
    .limit(5_001);
  const historyCapped = publishedRows.length > 5_000;
  const boundedPosts = publishedRows
    .slice(0, 5_000)
    .filter(post => post.status === "published");
  const runIds = Array.from(
    new Set(
      boundedPosts
        .map(post => textValue(jsonRecord(post.metadata).autoReviewRunId))
        .filter((runId): runId is string => Boolean(runId))
    )
  );
  const runs = runIds.length
    ? await db
        .select({
          id: marketplaceAutoReviewRuns.id,
          productId: marketplaceAutoReviewRuns.productId,
        })
        .from(marketplaceAutoReviewRuns)
        .where(
          and(
            eq(marketplaceAutoReviewRuns.tenantId, input.tenantId),
            eq(marketplaceAutoReviewRuns.userId, input.userId),
            inArray(marketplaceAutoReviewRuns.id, runIds)
          )
        )
    : [];
  const productByRunId = new Map(runs.map(run => [run.id, run.productId]));
  const productPosts = boundedPosts
    .filter(post => {
      const runId = textValue(jsonRecord(post.metadata).autoReviewRunId);
      return (
        Boolean(post.providerPostId) &&
        Boolean(runId && productByRunId.get(runId) === input.productId)
      );
    })
    .map(post => ({
      ...post,
      productId: input.productId,
    }));
  const providerPostIds = Array.from(
    new Set(
      productPosts
        .map(post => post.providerPostId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const snapshotRows = providerPostIds.length
    ? await db
        .select({
          providerPostId: socialPostAnalyticsSnapshots.providerPostId,
          contentText: socialPostAnalyticsSnapshots.contentText,
          permalinkUrl: socialPostAnalyticsSnapshots.permalinkUrl,
          views: socialPostAnalyticsSnapshots.views,
          likes: socialPostAnalyticsSnapshots.likes,
          snapshotDate: socialPostAnalyticsSnapshots.snapshotDate,
          capturedAt: socialPostAnalyticsSnapshots.capturedAt,
        })
        .from(socialPostAnalyticsSnapshots)
        .where(
          and(
            eq(socialPostAnalyticsSnapshots.tenantId, input.tenantId),
            eq(socialPostAnalyticsSnapshots.pageId, input.pageId),
            inArray(
              socialPostAnalyticsSnapshots.providerPostId,
              providerPostIds
            )
          )
        )
        .orderBy(
          desc(socialPostAnalyticsSnapshots.snapshotDate),
          desc(socialPostAnalyticsSnapshots.capturedAt)
        )
        .limit(2_000)
    : [];
  const snapshotByPostId = new Map<string, (typeof snapshotRows)[number]>();
  for (const snapshot of snapshotRows) {
    if (!snapshotByPostId.has(snapshot.providerPostId)) {
      snapshotByPostId.set(snapshot.providerPostId, snapshot);
    }
  }
  const matcherPosts: ProductContentKeywordPost[] = productPosts.map(post => {
    const snapshot = post.providerPostId
      ? snapshotByPostId.get(post.providerPostId)
      : undefined;
    return {
      socialPostId: post.id,
      productId: post.productId,
      providerPostId: post.providerPostId ?? "",
      publishedAt: timestampIso(post.publishedAt),
      caption: post.contentText ?? snapshot?.contentText ?? null,
      contentKeywords: [],
      contentKeywordsVerified: false,
      permalinkUrl:
        safePostUrl(snapshot?.permalinkUrl) ?? safePostUrl(post.contentLink),
      views: snapshot?.views ?? null,
      likes: snapshot?.likes ?? null,
    };
  });
  const keywordMatches = matchTrackedProductKeywords(
    input.productId,
    keywords,
    matcherPosts
  );

  return {
    keywords: keywordMatches.map(({ posts, ...keyword }) => ({
      ...keyword,
      posts: posts.map(post => ({
        socialPostId: post.socialPostId,
        providerPostId: post.providerPostId,
        publishedAt: post.publishedAt,
        caption: post.caption,
        permalinkUrl: post.permalinkUrl,
        views: post.views,
        likes: post.likes,
      })),
    })),
    analyzedPublishedPostCount: productPosts.length,
    historyCapped,
    attributionNote:
      "Counts include only published posts with a tenant- and user-verified Auto Review product link.",
  };
}

export async function saveSocialGrowthTrackedProductKeywords(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
  terms: Array<{
    value: string;
    kind: "keyword" | "hashtag";
    sourceEvidenceId?: string | null;
  }>;
}) {
  await requirePageAccess(input);
  await requireProductAccess(input);
  const db = requireDb();
  const normalizedTerms = new Map<
    string,
    {
      keyword: string;
      normalizedKeyword: string;
      kind: "keyword" | "hashtag";
      sourceEvidenceId: string | null;
      source: "user_entered" | "selected_evidence";
    }
  >();
  for (const term of input.terms) {
    const normalizedKeyword = normalizeTrackedProductKeyword(
      term.value,
      term.kind
    );
    const keyword =
      term.kind === "hashtag"
        ? `#${term.value
            .normalize("NFKC")
            .trim()
            .replace(/^#+\s*/u, "")}`
        : term.value.normalize("NFKC").trim();
    if (
      !normalizedKeyword ||
      normalizedKeyword.length > 160 ||
      keyword.length > 160
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Keyword or hashtag must contain 1–160 characters",
      });
    }
    const dedupeKey = `${term.kind}:${normalizedKeyword}`;
    if (!normalizedTerms.has(dedupeKey)) {
      normalizedTerms.set(dedupeKey, {
        keyword,
        normalizedKeyword,
        kind: term.kind,
        sourceEvidenceId: term.sourceEvidenceId ?? null,
        source: term.sourceEvidenceId ? "selected_evidence" : "user_entered",
      });
    }
  }
  if (!normalizedTerms.size) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "At least one keyword or hashtag is required",
    });
  }

  const terms = [...normalizedTerms.values()];
  const evidenceIds = Array.from(
    new Set(
      terms
        .map(term => term.sourceEvidenceId)
        .filter((id): id is string => Boolean(id))
    )
  );
  if (evidenceIds.length) {
    const evidenceRows = await db
      .select({
        id: socialGrowthKeywordEvidence.id,
        keyword: socialGrowthKeywordEvidence.keyword,
      })
      .from(socialGrowthKeywordEvidence)
      .where(
        and(
          eq(socialGrowthKeywordEvidence.tenantId, input.tenantId),
          eq(socialGrowthKeywordEvidence.userId, input.userId),
          eq(socialGrowthKeywordEvidence.pageId, input.pageId),
          eq(socialGrowthKeywordEvidence.productId, input.productId),
          inArray(socialGrowthKeywordEvidence.id, evidenceIds)
        )
      );
    const evidenceById = new Map(
      evidenceRows.map(row => [row.id, row.keyword])
    );
    if (
      evidenceIds.some(id => {
        const evidenceKeyword = evidenceById.get(id);
        const selected = terms.find(term => term.sourceEvidenceId === id);
        return (
          !evidenceKeyword ||
          !selected ||
          normalizeTrackedProductKeyword(evidenceKeyword, selected.kind) !==
            selected.normalizedKeyword
        );
      })
    ) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message:
          "Selected keyword evidence is unavailable in this Page and product",
      });
    }
  }

  const now = new Date();
  const saved = await db.transaction(async tx => {
    const rows = await tx
      .insert(socialGrowthTrackedProductKeywords)
      .values(
        terms.map(term => ({
          tenantId: input.tenantId,
          userId: input.userId,
          pageId: input.pageId,
          productId: input.productId,
          ...term,
          status: "active",
          updatedAt: now,
        }))
      )
      .onConflictDoUpdate({
        target: [
          socialGrowthTrackedProductKeywords.tenantId,
          socialGrowthTrackedProductKeywords.pageId,
          socialGrowthTrackedProductKeywords.productId,
          socialGrowthTrackedProductKeywords.kind,
          socialGrowthTrackedProductKeywords.normalizedKeyword,
        ],
        set: {
          keyword: sql`excluded."keyword"`,
          userId: input.userId,
          source: sql`excluded."source"`,
          sourceEvidenceId: sql`excluded."sourceEvidenceId"`,
          status: "active",
          updatedAt: now,
        },
      })
      .returning({ id: socialGrowthTrackedProductKeywords.id });
    await tx.insert(apiAuditEvents).values({
      traceId: randomUUID().replace(/-/gu, "").slice(0, 32),
      eventType: "social_growth_keywords_saved",
      userId: input.userId,
      endpoint: "socialGrowth.saveTrackedProductKeywords",
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        productId: input.productId,
        keywordCount: terms.length,
        keywordIds: rows.map(row => row.id),
      },
    });
    return rows;
  });
  return { savedCount: saved.length };
}

export async function setSocialGrowthTrackedProductKeywordState(input: {
  tenantId: string;
  userId: number;
  pageId: number;
  productId: string;
  keywordId: string;
  status: "active" | "paused";
}) {
  await requirePageAccess(input);
  await requireProductAccess(input);
  const db = requireDb();
  const updated = await db.transaction(async tx => {
    const [row] = await tx
      .update(socialGrowthTrackedProductKeywords)
      .set({ status: input.status, updatedAt: new Date() })
      .where(
        and(
          eq(socialGrowthTrackedProductKeywords.id, input.keywordId),
          eq(socialGrowthTrackedProductKeywords.tenantId, input.tenantId),
          eq(socialGrowthTrackedProductKeywords.pageId, input.pageId),
          eq(socialGrowthTrackedProductKeywords.productId, input.productId)
        )
      )
      .returning({ id: socialGrowthTrackedProductKeywords.id });
    if (!row) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Tracked product keyword not found",
      });
    }
    await tx.insert(apiAuditEvents).values({
      traceId: randomUUID().replace(/-/gu, "").slice(0, 32),
      eventType: "social_growth_keyword_state_changed",
      userId: input.userId,
      endpoint: "socialGrowth.setTrackedProductKeywordState",
      metadata: {
        tenantId: input.tenantId,
        pageId: input.pageId,
        productId: input.productId,
        keywordId: row.id,
        status: input.status,
      },
    });
    return row;
  });
  return { keywordId: updated.id, status: input.status };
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
