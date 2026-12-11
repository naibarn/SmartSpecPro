import { createHash } from "node:crypto";

type CoverageInput = {
  date: string;
  planned: number;
  production: number;
  scheduledVerified: number;
  scheduledUnverified: number;
  readyToPublish: number;
  videoReady: number;
  published: number;
  missing: number;
  unknown: number;
};

type ProductInput = {
  productId: string;
  productName: string;
  pageState: string;
  recommendation: string;
  suitability: string;
  matchingPageTerms?: string[];
  control?: { state?: string };
  catalogStatus?: string | null;
  lastActivityAt?: string | null;
};

type ExistingWorkInput = {
  localDate: string | null;
  sourceType: string;
  sourceId: string;
  workerJobId?: string | null;
  productId?: string | null;
  status: string;
};

type ExistingPlanActionInput = {
  localDate: string;
  productId: string;
};

type RecentContentInput = {
  productId?: string | null;
  contentAngle?: string | null;
  emotionalTone?: string | null;
  reviewFormat?: string | null;
  storyStructure?: string | null;
  characterReferences?: string[];
  contentMode?: string | null;
};

type DailyActionDraft = {
  actionKey: string;
  pageId: number;
  localDate: string;
  timezone: string;
  actionType: "create_content" | "continue_existing_work";
  status: "recommended";
  productId: string | null;
  productName: string | null;
  contentObjective:
    | "new_product_test"
    | "product_angle_rotation"
    | "coverage_gap"
    | "continue_existing_work"
    | "reconcile_existing_work";
  contentKeywords: string[];
  contentAngle: string | null;
  contentMode: string | null;
  emotionalTone: string | null;
  reviewFormat: string | null;
  storyStructure: string | null;
  characterReferences: string[];
  seriesPreferences: string[];
  characterPreferences: string[];
  sourceRefs: Array<{
    sourceType: string;
    sourceId: string;
    workerJobId: string | null;
    productId: string | null;
    status: string;
  }>;
  evidence: Array<Record<string, unknown>>;
  confidence: "high" | "medium" | "low";
  estimatedCost: {
    amount: number | null;
    currency: string | null;
    availability: "known" | "unknown";
  };
  nextSteps: string[];
};

const ANGLE_ROTATION = [
  "problem_solution",
  "hands_on_demo",
  "comparison",
  "objection_answer",
  "daily_routine",
  "benefit_proof",
];

const ACTION_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  recommended: new Set([
    "accepted",
    "overridden",
    "skipped",
    "snoozed",
    "continue_existing_work",
  ]),
  accepted: new Set([
    "overridden",
    "skipped",
    "snoozed",
    "continue_existing_work",
    "completed",
  ]),
  overridden: new Set([
    "accepted",
    "skipped",
    "snoozed",
    "continue_existing_work",
    "completed",
  ]),
  snoozed: new Set([
    "accepted",
    "overridden",
    "skipped",
    "continue_existing_work",
    "completed",
  ]),
  continue_existing_work: new Set([
    "accepted",
    "overridden",
    "skipped",
    "snoozed",
    "completed",
  ]),
  skipped: new Set(),
  completed: new Set(),
};

export function canTransitionSocialGrowthAction(from: string, to: string) {
  return ACTION_TRANSITIONS[from]?.has(to) ?? false;
}

export function isSocialGrowthActionOpen(
  state: string,
  snoozedUntil: string | Date | null,
  now = new Date()
) {
  if (state === "snoozed") {
    if (!snoozedUntil) return false;
    const until =
      snoozedUntil instanceof Date ? snoozedUntil : new Date(snoozedUntil);
    return !Number.isNaN(until.getTime()) && until.getTime() > now.getTime();
  }
  return [
    "recommended",
    "accepted",
    "overridden",
    "continue_existing_work",
  ].includes(state);
}

export function nextSocialGrowthActionUpdatedAt(previous: Date, now: Date) {
  return new Date(Math.max(now.getTime(), previous.getTime() + 1));
}

function stableActionKey(parts: Array<string | number | null>) {
  return createHash("sha256")
    .update(parts.map(value => String(value ?? "")).join("\u001f"))
    .digest("hex");
}

function recommendMode(distribution: Record<string, number>) {
  return (
    Object.entries(distribution)
      .filter(
        ([mode, weight]) => mode.trim() && Number.isFinite(weight) && weight > 0
      )
      .sort(
        ([leftMode, leftWeight], [rightMode, rightWeight]) =>
          rightWeight - leftWeight || leftMode.localeCompare(rightMode)
      )[0]?.[0] ?? null
  );
}

function eligibleProducts(products: ProductInput[]) {
  return products
    .filter(
      product =>
        product.suitability === "strong_match" &&
        Boolean(product.matchingPageTerms?.length) &&
        product.control?.state !== "excluded" &&
        product.control?.state !== "paused" &&
        product.recommendation !== "excluded" &&
        product.recommendation !== "paused" &&
        product.recommendation !== "continue_existing_work" &&
        product.recommendation !== "continue_prepared_content" &&
        product.recommendation !== "review_product_match" &&
        !["active_production", "video_ready", "ready_to_publish"].includes(
          product.pageState
        ) &&
        (product.catalogStatus === null ||
          product.catalogStatus === undefined ||
          product.catalogStatus === "active")
    )
    .sort((left, right) => {
      const suitability = (value: string) =>
        value === "strong_match" ? 0 : value === "possible_match" ? 1 : 2;
      const freshness = (value: string | null | undefined) =>
        value ? Date.parse(value) : 0;
      return (
        suitability(left.suitability) - suitability(right.suitability) ||
        freshness(left.lastActivityAt) - freshness(right.lastActivityAt) ||
        left.productId.localeCompare(right.productId)
      );
    });
}

function mostRecentKnown(
  entries: RecentContentInput[],
  productId: string | null,
  field: "emotionalTone" | "reviewFormat" | "storyStructure" | "contentMode"
): string | null {
  return (
    entries.find(
      entry =>
        (!productId || entry.productId === productId) &&
        typeof entry[field] === "string" &&
        Boolean(entry[field]?.trim())
    )?.[field] ?? null
  );
}

function mostRecentCharacterReferences(
  entries: RecentContentInput[],
  productId: string | null
) {
  const references =
    entries.find(
      entry =>
        (!productId || entry.productId === productId) &&
        Array.isArray(entry.characterReferences) &&
        entry.characterReferences.length > 0
    )?.characterReferences ?? [];
  return Array.from(
    new Set(references.map(value => value.trim()).filter(Boolean))
  ).slice(0, 30);
}

function nextAngle(entries: RecentContentInput[], productId: string | null) {
  const recentAngles = entries
    .filter(entry => !productId || entry.productId === productId)
    .map(entry => entry.contentAngle)
    .filter(
      (value): value is string =>
        typeof value === "string" && Boolean(value.trim())
    )
    .slice(-ANGLE_ROTATION.length);
  const used = new Set(recentAngles);
  return (
    ANGLE_ROTATION.find(angle => !used.has(angle)) ??
    ANGLE_ROTATION[recentAngles.length % ANGLE_ROTATION.length]
  );
}

function sourceRefsForDate(work: ExistingWorkInput[], localDate: string) {
  const seen = new Set<string>();
  return work
    .filter(item => item.localDate === localDate || item.localDate === null)
    .filter(item => {
      const key = `${item.sourceType}\u001f${item.sourceId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(item => ({
      sourceType: item.sourceType,
      sourceId: item.sourceId,
      workerJobId: item.workerJobId ?? null,
      productId: item.productId ?? null,
      status: item.status,
    }));
}

export function buildSocialGrowthDailyActionDrafts(input: {
  pageId: number;
  pageName: string;
  timezone: string;
  coverage: CoverageInput[];
  products: ProductInput[];
  existingPlanActions?: ExistingPlanActionInput[];
  existingWork: ExistingWorkInput[];
  modeDistribution: Record<string, number>;
  recentContent: RecentContentInput[];
  seriesPreferences?: string[];
  characterPreferences?: string[];
  keywordsByProduct: Record<string, string[]>;
  pageHashtags?: string[];
  targetPostsPerDay?: number;
  keywordEvidenceByProduct?: Record<string, Array<Record<string, unknown>>>;
  analyticsFreshness: string;
}): DailyActionDraft[] {
  const candidates = eligibleProducts(input.products);
  const targetPostsPerDay = Math.max(1, Math.min(10, Math.floor(input.targetPostsPerDay ?? 1)));
  const actions: DailyActionDraft[] = [];
  const plannedContent: RecentContentInput[] = [...input.recentContent];
  let rotationCursor = 0;

  for (const day of input.coverage) {
    const sourceRefs = sourceRefsForDate(input.existingWork, day.date);
    const knownWorkCount = day.planned + day.production + day.scheduledVerified +
      day.readyToPublish + day.videoReady + day.published;
    const hasUnverifiedWork = day.scheduledUnverified > 0 || day.unknown > 0;
    const hasExistingWork = knownWorkCount > 0 || hasUnverifiedWork || sourceRefs.length > 0;
    if (hasExistingWork) {
      const hasUnknownWork = day.unknown > 0 || day.scheduledUnverified > 0;
      const linkedProductId = sourceRefs[0]?.productId ?? null;
      actions.push({
        actionKey: stableActionKey([
          input.pageId,
          day.date,
          hasUnknownWork ? "reconcile_existing_work" : "continue_existing_work",
          sourceRefs
            .map(ref => `${ref.sourceType}:${ref.sourceId}`)
            .sort()
            .join(","),
        ]),
        pageId: input.pageId,
        localDate: day.date,
        timezone: input.timezone,
        actionType: "continue_existing_work",
        status: "recommended",
        productId: linkedProductId,
        productName:
          input.products.find(product => product.productId === linkedProductId)?.productName ?? null,
        contentObjective: hasUnknownWork
          ? "reconcile_existing_work"
          : "continue_existing_work",
        contentKeywords: [],
        contentAngle: null,
        contentMode: null,
        emotionalTone: null,
        reviewFormat: null,
        storyStructure: null,
        characterReferences: [],
        seriesPreferences: [],
        characterPreferences: [],
        sourceRefs,
        evidence: [{ source: "social_growth_coverage", coverage: day }],
        confidence: sourceRefs.length ? "high" : "low",
        estimatedCost: {
          amount: null,
          currency: null,
          availability: "unknown",
        },
        nextSteps: [
          hasUnknownWork ? "reconcile_source_status" : "continue_linked_work",
        ],
      });
      if (hasUnverifiedWork) continue;
    }
    // The configured target counts product actions. Historical and scheduled
    // Page posts remain coverage context; active plan items and linked current
    // work are the only items that consume recommendation slots.
    const existingProductActions = (input.existingPlanActions ?? []).filter(
      action => action.localDate === day.date
    );
    const existingPlanProductIds = new Set(
      existingProductActions.map(action => action.productId)
    );
    const linkedWorkSlots = new Set(sourceRefs
      .filter(ref => !ref.productId || !existingPlanProductIds.has(ref.productId))
      .map(ref => ref.productId
        ? `product:${ref.productId}`
        : `${ref.sourceType}:${ref.sourceId}`
      )).size;
    const remainingSlots = Math.max(
      0,
      targetPostsPerDay - existingProductActions.length - linkedWorkSlots
    );
    if (remainingSlots === 0) continue;

    const usedProductIds = new Set(
      [
        ...sourceRefs.map(ref => ref.productId),
        ...existingProductActions.map(action => action.productId),
      ].filter((productId): productId is string => Boolean(productId))
    );
    const mode = recommendMode(input.modeDistribution);
    const analyticsKnown =
      input.analyticsFreshness === "fresh" ||
      input.analyticsFreshness === "stale";
    let created = 0;
    const candidateOrder = candidates.length
      ? candidates.map((_, index) => candidates[(rotationCursor + index) % candidates.length]!)
      : [];
    for (const selectedProduct of candidateOrder) {
      if (created >= remainingSlots) break;
      if (usedProductIds.has(selectedProduct.productId)) continue;
      usedProductIds.add(selectedProduct.productId);
      rotationCursor = (candidates.findIndex(product => product.productId === selectedProduct.productId) + 1) % candidates.length;
      const productId = selectedProduct.productId;
      const recentContent = plannedContent;
      const contentAngle = nextAngle(recentContent, productId);
      const objective = selectedProduct.pageState === "new_to_page"
        ? "new_product_test"
        : "product_angle_rotation";
      const contentKeywords = Array.from(new Set([
        ...(selectedProduct.matchingPageTerms ?? []),
        ...(input.keywordsByProduct[productId] ?? []),
      ])).slice(0, 12);

      actions.push({
        actionKey: stableActionKey([input.pageId, day.date, objective, productId, contentAngle, mode]),
        pageId: input.pageId,
        localDate: day.date,
        timezone: input.timezone,
        actionType: "create_content",
        status: "recommended",
        productId,
        productName: selectedProduct.productName,
        contentObjective: objective,
        contentKeywords,
        contentAngle,
        contentMode: mode,
        emotionalTone: mostRecentKnown(recentContent, productId, "emotionalTone"),
        reviewFormat: mostRecentKnown(recentContent, productId, "reviewFormat"),
        storyStructure: mostRecentKnown(recentContent, productId, "storyStructure"),
        characterReferences: mostRecentCharacterReferences(recentContent, productId),
        seriesPreferences: (input.seriesPreferences ?? []).slice(0, 30),
        characterPreferences: (input.characterPreferences ?? []).slice(0, 30),
        sourceRefs: [],
        evidence: [
          { source: "social_growth_coverage", coverage: day },
          { source: "marketplace_product_opportunities", selectedProductId: productId, suitability: selectedProduct.suitability, matchingPageTerms: selectedProduct.matchingPageTerms ?? [], freshness: selectedProduct.lastActivityAt ?? null },
          { source: "keyword_evidence", items: input.keywordEvidenceByProduct?.[productId] ?? [] },
          { source: "page_analytics", freshness: input.analyticsFreshness },
        ],
        confidence: analyticsKnown ? "medium" : "low",
        estimatedCost: { amount: null, currency: null, availability: "unknown" },
        nextSteps: ["review_recommendation", "prepare_with_auto_review"],
      });
      plannedContent.push({
        productId,
        contentAngle,
        emotionalTone: mostRecentKnown(recentContent, productId, "emotionalTone"),
        reviewFormat: mostRecentKnown(recentContent, productId, "reviewFormat"),
        storyStructure: mostRecentKnown(recentContent, productId, "storyStructure"),
        characterReferences: mostRecentCharacterReferences(recentContent, productId),
        contentMode: mode,
      });
      created += 1;
    }

    const missingPosts = remainingSlots - created;
    if (missingPosts > 0) {
      const pageTerms = (input.pageHashtags ?? []).map(term => term.replace(/^#+/u, "").trim()).filter(Boolean).slice(0, 10);
      actions.push({
        actionKey: stableActionKey([input.pageId, day.date, "coverage_gap", missingPosts, pageTerms.join(",")]),
        pageId: input.pageId,
        localDate: day.date,
        timezone: input.timezone,
        actionType: "create_content",
        status: "recommended",
        productId: null,
        productName: null,
        contentObjective: "coverage_gap",
        contentKeywords: pageTerms,
        contentAngle: null,
        contentMode: mode,
        emotionalTone: null,
        reviewFormat: null,
        storyStructure: null,
        characterReferences: [],
        seriesPreferences: [],
        characterPreferences: [],
        sourceRefs: [],
        evidence: [{ source: "social_growth_coverage", coverage: day }, { source: "page_keyword_coverage_gap", missingPosts, targetPostsPerDay, matchedProducts: created, pageHashtags: pageTerms }],
        confidence: "low",
        estimatedCost: { amount: null, currency: null, availability: "unknown" },
        nextSteps: ["search_matching_products"],
      });
    }
  }
  return actions;
}
