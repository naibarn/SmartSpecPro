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
  productId: string | null;
};

type RecentContentInput = {
  productId?: string | null;
  contentType?: string | null;
  contentTopic?: string | null;
  contentAngle?: string | null;
  emotionalTone?: string | null;
  reviewFormat?: string | null;
  storyStructure?: string | null;
  characterReferences?: string[];
  contentMode?: string | null;
  presentationStyle?: string | null;
  narrativeApproach?: string | null;
  durationSeconds?: number | null;
  publishHourLocal?: number | null;
};

type PerformanceCohortInput = {
  dimension: string;
  value: string;
  provenance: string;
  targetAgeDays: number;
  eligiblePosts: number;
  coverage: number | null;
  metrics?: { views?: { median?: number | null; sampleCount?: number } };
};

type PageStrategyInput = {
  origin?: string;
  pageIdentity?: string | null;
  channelConcept?: string | null;
  positioning?: string | null;
  contentObjectives?: string[];
  contentMixPreferences?: Record<string, number>;
  growthCommerceWeighting?: { growth?: number; commerce?: number };
  preferredContentTypes?: string[];
  preferredPresentationStyles?: string[];
  dramaUniverse?: string | null;
  primaryContentCategories?: string[];
  expansionCategories?: string[];
  experimentalContentAllocationPercent?: number | null;
};

type VerifiedContentTopicInput = {
  topic: string;
  provenance: "source_fact" | "user_override";
  sourceId: number;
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
    | "product_free_growth_content"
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
  creativePlan: {
    contentType: string | null;
    topic: string | null;
    presentationStyle: string | null;
    narrativeApproach: string | null;
    hook: string | null;
    dramaUniverse: string | null;
    durationSeconds: number | null;
    publishHourLocal: number | null;
    experiment: {
      id: string;
      hypothesis: string;
      allocationPercent: number;
      checkpoints: Array<"24h" | "72h" | "7d">;
    } | null;
  };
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

function recommendMode(
  distribution: Record<string, number>,
  recentContent: RecentContentInput[]
) {
  const modes = Object.entries(distribution)
      .filter(
        ([mode, weight]) => mode.trim() && Number.isFinite(weight) && weight > 0
      )
      .map(([mode, weight]) => ({ mode, weight }));
  if (!modes.length) return null;
  const recent = recentContent
    .slice(-Math.max(12, modes.length * 4))
    .map(item => item.contentMode)
    .filter((value): value is string => Boolean(value));
  const totalWeight = modes.reduce((sum, item) => sum + item.weight, 0);
  return modes
    .sort((left, right) => {
      const leftCount = recent.filter(value => value === left.mode).length;
      const rightCount = recent.filter(value => value === right.mode).length;
      const leftScore = (left.weight / totalWeight) * (recent.length + 1) - leftCount;
      const rightScore = (right.weight / totalWeight) * (recent.length + 1) - rightCount;
      return rightScore - leftScore || right.weight - left.weight || left.mode.localeCompare(right.mode);
    })[0]?.mode ?? null;
}

function nextPreferred(values: string[], usedValues: Array<string | null | undefined>) {
  const candidates = Array.from(new Set(values.map(value => value.trim()).filter(Boolean)));
  if (!candidates.length) return null;
  const used = new Set(usedValues.filter((value): value is string => typeof value === "string"));
  const usedCandidateCount = usedValues.filter(value => typeof value === "string" && candidates.includes(value)).length;
  return candidates.find(value => !used.has(value)) ?? candidates[usedCandidateCount % candidates.length] ?? candidates[0] ?? null;
}

function medianKnown(values: Array<number | null | undefined>, allowZero = false) {
  const sorted = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && (value > 0 || (allowZero && value === 0))).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

function nonCommerceShare(strategy: PageStrategyInput | undefined) {
  if (strategy?.origin !== "user_edited") return 0;
  const mix = Object.entries(strategy.contentMixPreferences ?? {}).filter(([, weight]) => Number.isFinite(weight) && weight > 0);
  const growthTypes = /knowledge|education|drama|story|lifestyle|community|general|character|companion|entertainment/iu;
  const commerceTypes = /product_tie|direct_review|commerce|product_inspired/iu;
  const growthMix = mix.filter(([key]) => growthTypes.test(key) && !commerceTypes.test(key));
  const mixTotal = mix.reduce((sum, [, weight]) => sum + weight, 0);
  if (growthMix.length && mixTotal > 0) {
    return Math.min(1, growthMix.reduce((sum, [, weight]) => sum + weight, 0) / mixTotal);
  }
  const growth = strategy.growthCommerceWeighting?.growth;
  const commerce = strategy.growthCommerceWeighting?.commerce;
  return typeof growth === "number" && typeof commerce === "number" && growth + commerce > 0
    ? Math.min(1, Math.max(0, growth / (growth + commerce)))
    : 0;
}

function matchingPerformanceEvidence(mode: string | null, cohorts: PerformanceCohortInput[]) {
  if (!mode) return [];
  return cohorts
    .filter(cohort =>
      cohort.dimension === "contentMode" &&
      cohort.value === mode &&
      [1, 3, 7].includes(cohort.targetAgeDays) &&
      ["source_fact", "user_override"].includes(cohort.provenance) &&
      cohort.metrics?.views?.median != null &&
      (cohort.metrics.views.sampleCount ?? 0) >= 3 &&
      (cohort.coverage ?? 0) >= 0.6
    )
    .sort((left, right) => right.targetAgeDays - left.targetAgeDays)
    .slice(0, 3)
    .map(cohort => ({
      source: "age_matched_page_performance",
      dimension: cohort.dimension,
      value: cohort.value,
      checkpoint: cohort.targetAgeDays === 1 ? "24h" : cohort.targetAgeDays === 3 ? "72h" : "7d",
      targetAgeDays: cohort.targetAgeDays,
      medianViews: cohort.metrics?.views?.median ?? null,
      sampleCount: cohort.metrics?.views?.sampleCount ?? 0,
      eligiblePosts: cohort.eligiblePosts,
      coverage: cohort.coverage,
      provenance: cohort.provenance,
      interpretation: "observational; does not establish causation",
    }));
}

function productFreeShareByMixSlot(slotIndex: number, share: number) {
  return Math.floor((slotIndex + 1) * share) - Math.floor(slotIndex * share);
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
    [...entries].reverse().find(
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
    [...entries].reverse().find(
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
  strategy?: PageStrategyInput;
  verifiedContentTopics?: string[];
  verifiedContentTopicEvidence?: VerifiedContentTopicInput[];
  performanceCohorts?: PerformanceCohortInput[];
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
  // The Page read model returns recent posts first; keep planning history chronological.
  const plannedContent: RecentContentInput[] = [...input.recentContent].reverse();
  let rotationCursor = 0;
  const growthShare = nonCommerceShare(input.strategy);
  const declaredTopics = [
    ...(input.strategy?.primaryContentCategories ?? []),
    ...(input.strategy?.expansionCategories ?? []),
    ...(input.strategy?.contentObjectives ?? []),
  ].map(value => value.trim()).filter(Boolean);
  const freeTopics = Array.from(new Set([...(input.verifiedContentTopics ?? []), ...declaredTopics]));

  for (const [dayIndex, day] of input.coverage.entries()) {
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
        creativePlan: { contentType: null, topic: null, presentationStyle: null, narrativeApproach: null, hook: null, dramaUniverse: null, durationSeconds: null, publishHourLocal: null, experiment: null },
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
    const existingPlanActions = (input.existingPlanActions ?? []).filter(
      action => action.localDate === day.date
    );
    const existingPlanProductIds = new Set(
      existingPlanActions.map(action => action.productId).filter((value): value is string => Boolean(value))
    );
    const linkedWorkSlots = new Set(sourceRefs
      .filter(ref => !ref.productId || !existingPlanProductIds.has(ref.productId))
      .map(ref => ref.productId
        ? `product:${ref.productId}`
        : `${ref.sourceType}:${ref.sourceId}`
      )).size;
    const remainingSlots = Math.max(
      0,
      targetPostsPerDay - existingPlanActions.length - linkedWorkSlots
    );
    if (remainingSlots === 0) continue;

    const usedProductIds = new Set(
      [
        ...sourceRefs.map(ref => ref.productId),
        ...existingPlanActions.map(action => action.productId),
      ].filter((productId): productId is string => Boolean(productId))
    );
    const analyticsKnown =
      input.analyticsFreshness === "fresh" ||
      input.analyticsFreshness === "stale";
    let created = 0;
    const mixSlotStart = dayIndex * targetPostsPerDay + existingPlanActions.length + linkedWorkSlots;
    const requestedGrowthSlots = candidates.length
      ? Array.from({ length: remainingSlots }, (_, index) =>
          productFreeShareByMixSlot(mixSlotStart + index, growthShare)
        ).filter(Boolean).length
      : remainingSlots;
    const productCapacity = candidates.filter(candidate => !usedProductIds.has(candidate.productId)).length;
    const plannedFreeActions = Math.min(
      remainingSlots,
      Math.max(requestedGrowthSlots, remainingSlots - productCapacity)
    );
    for (let index = 0; index < plannedFreeActions; index += 1) {
      const mode = recommendMode(input.modeDistribution, plannedContent);
      const topic = nextPreferred(
        freeTopics,
        plannedContent.map(item => item.contentTopic)
      ) ?? input.strategy?.positioning ?? input.strategy?.channelConcept ?? null;
      const contentType = nextPreferred(
        Object.entries(input.strategy?.contentMixPreferences ?? {})
          .filter(([, weight]) => Number.isFinite(weight) && weight > 0)
        .filter(([key]) => /knowledge|education|drama|story|lifestyle|community|general|growth|character|companion|entertainment/iu.test(key) && !/product_tie|direct_review|commerce|product_inspired/iu.test(key))
          .sort((left, right) => right[1] - left[1])
          .map(([key]) => key),
        plannedContent.map(item => item.contentType)
      ) ?? null;
      const presentationStyle = nextPreferred(
        input.strategy?.preferredPresentationStyles ?? [],
        plannedContent.map(item => item.presentationStyle)
      );
      const narrativeApproach = nextPreferred(
        input.strategy?.preferredContentTypes ?? [],
        plannedContent.map(item => item.narrativeApproach)
      );
      const viewsEvidence = matchingPerformanceEvidence(mode, input.performanceCohorts ?? []);
      const experimentPercent = input.strategy?.origin === "user_edited"
        ? input.strategy.experimentalContentAllocationPercent
        : null;
      const experiment = typeof experimentPercent === "number" && experimentPercent > 0
        ? {
            id: stableActionKey([input.pageId, "experiment", topic, mode]),
            hypothesis: `Test whether ${presentationStyle ?? mode ?? "this format"} can grow reach while preserving the Page's declared identity.`,
            allocationPercent: experimentPercent,
            checkpoints: ["24h", "72h", "7d"] as Array<"24h" | "72h" | "7d">,
          }
        : null;
      const durationSeconds = medianKnown(plannedContent.slice(-12).map(item => item.durationSeconds));
      const publishHourLocal = medianKnown(plannedContent.slice(-12).map(item => item.publishHourLocal), true);
      const actionKey = stableActionKey([input.pageId, day.date, "product_free_growth_content", topic, mode, index]);
      const creativePlan = {
        contentType,
        topic,
        presentationStyle,
        narrativeApproach,
        hook: topic ? `Open with a question about ${topic}.` : null,
        dramaUniverse: input.strategy?.dramaUniverse ?? null,
        durationSeconds,
        publishHourLocal,
        experiment,
      };
      actions.push({
        actionKey,
        pageId: input.pageId,
        localDate: day.date,
        timezone: input.timezone,
        actionType: "create_content",
        status: "recommended",
        productId: null,
        productName: null,
        contentObjective: "product_free_growth_content",
        contentKeywords: topic ? [topic] : [],
        contentAngle: "Create an identity-aligned growth post without requiring a product.",
        contentMode: mode,
        emotionalTone: mostRecentKnown(plannedContent, null, "emotionalTone"),
        reviewFormat: null,
        storyStructure: null,
        characterReferences: [],
        seriesPreferences: (input.seriesPreferences ?? []).slice(0, 30),
        characterPreferences: (input.characterPreferences ?? []).slice(0, 30),
        creativePlan,
        sourceRefs: [],
        evidence: [
          { source: "social_growth_coverage", coverage: day },
          ...(input.strategy?.origin === "user_edited" ? [{ source: "page_growth_strategy", origin: input.strategy.origin, pageIdentity: input.strategy.pageIdentity ?? null, channelConcept: input.strategy.channelConcept ?? null, positioning: input.strategy.positioning ?? null, growthCommerceWeighting: input.strategy.growthCommerceWeighting ?? null, contentObjectives: input.strategy.contentObjectives ?? [], preferredContentTypes: input.strategy.preferredContentTypes ?? [], preferredPresentationStyles: input.strategy.preferredPresentationStyles ?? [], dramaUniverse: input.strategy.dramaUniverse ?? null, topic, contentType }] : []),
          ...(topic && input.verifiedContentTopics?.includes(topic) && (input.verifiedContentTopicEvidence ?? []).some(item => item.topic === topic)
            ? [{ source: "verified_page_content_topic", topic, ...(input.verifiedContentTopicEvidence ?? []).find(item => item.topic === topic)! }]
            : []),
          { source: "page_analytics", freshness: input.analyticsFreshness, ageCheckpoints: ["24h", "72h", "7d"] },
          ...viewsEvidence,
          { source: "content_experiment", status: experiment ? "hypothesis" : "not_configured", allocationPercent: experimentPercent ?? null, checkpoints: experiment?.checkpoints ?? [] },
        ],
        confidence: viewsEvidence.length ? "medium" : "low",
        estimatedCost: { amount: null, currency: null, availability: "unknown" },
        nextSteps: ["review_recommendation", "create_content_manually"],
      });
      plannedContent.push({ productId: null, contentType, contentTopic: topic, contentMode: mode, presentationStyle, narrativeApproach, durationSeconds, publishHourLocal });
      created += 1;
    }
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
      const mode = recommendMode(input.modeDistribution, recentContent);
      const objective = selectedProduct.pageState === "new_to_page"
        ? "new_product_test"
        : "product_angle_rotation";
      const contentKeywords = Array.from(new Set([
        ...(selectedProduct.matchingPageTerms ?? []),
        ...(input.keywordsByProduct[productId] ?? []),
      ])).slice(0, 12);
      const viewsEvidence = matchingPerformanceEvidence(mode, input.performanceCohorts ?? []);
      const experimentPercent = input.strategy?.origin === "user_edited"
        ? input.strategy.experimentalContentAllocationPercent
        : null;
      const topic = contentKeywords[0] ?? null;
      const presentationStyle = nextPreferred(input.strategy?.preferredPresentationStyles ?? [], recentContent.map(item => item.presentationStyle));
      const narrativeApproach = nextPreferred(input.strategy?.preferredContentTypes ?? [], recentContent.map(item => item.narrativeApproach));
      const experiment = typeof experimentPercent === "number" && experimentPercent > 0
        ? {
            id: stableActionKey([input.pageId, "experiment", topic, mode]),
            hypothesis: `Test whether ${presentationStyle ?? mode ?? "this format"} can grow reach while preserving the Page's declared identity.`,
            allocationPercent: experimentPercent,
            checkpoints: ["24h", "72h", "7d"] as Array<"24h" | "72h" | "7d">,
          }
        : null;
      const creativePlan = {
        contentType: nextPreferred(input.strategy?.contentObjectives ?? [], plannedContent.map(item => item.contentType)),
        topic,
        presentationStyle,
        narrativeApproach,
        hook: topic ? `Open with a question about ${topic}.` : null,
        dramaUniverse: input.strategy?.dramaUniverse ?? null,
        durationSeconds: medianKnown(recentContent.slice(-12).map(item => item.durationSeconds)),
        publishHourLocal: medianKnown(recentContent.slice(-12).map(item => item.publishHourLocal), true),
        experiment,
      };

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
        creativePlan,
        sourceRefs: [],
        evidence: [
          { source: "social_growth_coverage", coverage: day },
          { source: "marketplace_product_opportunities", selectedProductId: productId, suitability: selectedProduct.suitability, matchingPageTerms: selectedProduct.matchingPageTerms ?? [], freshness: selectedProduct.lastActivityAt ?? null },
          { source: "keyword_evidence", items: input.keywordEvidenceByProduct?.[productId] ?? [] },
          { source: "page_analytics", freshness: input.analyticsFreshness },
          ...viewsEvidence,
          { source: "content_experiment", status: experiment ? "hypothesis" : "not_configured", allocationPercent: experimentPercent ?? null, checkpoints: experiment?.checkpoints ?? [] },
        ],
        confidence: analyticsKnown ? "medium" : "low",
        estimatedCost: { amount: null, currency: null, availability: "unknown" },
        nextSteps: ["review_recommendation", "prepare_with_auto_review"],
      });
      plannedContent.push({
        productId,
        contentType: creativePlan.contentType,
        contentAngle,
        emotionalTone: mostRecentKnown(recentContent, productId, "emotionalTone"),
        reviewFormat: mostRecentKnown(recentContent, productId, "reviewFormat"),
        storyStructure: mostRecentKnown(recentContent, productId, "storyStructure"),
        characterReferences: mostRecentCharacterReferences(recentContent, productId),
        contentMode: mode,
        contentTopic: topic,
        presentationStyle,
        narrativeApproach,
        durationSeconds: creativePlan.durationSeconds,
        publishHourLocal: creativePlan.publishHourLocal,
      });
      created += 1;
    }

    const missingPosts = remainingSlots - created;
    if (missingPosts > 0 && candidates.length > 0) {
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
        creativePlan: { contentType: null, topic: null, presentationStyle: null, narrativeApproach: null, hook: null, dramaUniverse: input.strategy?.dramaUniverse ?? null, durationSeconds: null, publishHourLocal: null, experiment: null },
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
