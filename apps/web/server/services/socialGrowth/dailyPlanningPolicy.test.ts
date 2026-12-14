import { describe, expect, it } from "vitest";
import * as policyModule from "./dailyPlanningPolicy";
import * as planningServiceModule from "./dailyPlanning";

const policy = policyModule as unknown as {
  buildSocialGrowthDailyActionDrafts?: (
    input: Record<string, unknown>
  ) => Array<Record<string, unknown>>;
  limitProductTargetActionRows?: (
    rows: Array<Record<string, unknown>>,
    targetPostsPerDay: number | null
  ) => Array<Record<string, unknown>>;
  canTransitionSocialGrowthAction?: (from: string, to: string) => boolean;
  isSocialGrowthActionOpen?: (
    state: string,
    snoozedUntil: string | null,
    now?: Date
  ) => boolean;
  nextSocialGrowthActionUpdatedAt?: (previous: Date, now: Date) => Date;
};

describe("social growth daily planning policy", () => {
  it("exposes tenant-scoped plan and action service operations", () => {
    expect(typeof planningServiceModule.generateSocialGrowthDailyPlan).toBe(
      "function"
    );
    expect(typeof planningServiceModule.getLatestSocialGrowthDailyPlan).toBe(
      "function"
    );
    expect(typeof planningServiceModule.updateSocialGrowthDailyAction).toBe(
      "function"
    );
  });

  it("recommends a new action only for an uncovered day and never selects an excluded product", () => {
    expect(typeof policy.buildSocialGrowthDailyActionDrafts).toBe("function");
    if (!policy.buildSocialGrowthDailyActionDrafts) return;

    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [
        {
          date: "2026-12-10",
          planned: 0,
          production: 0,
          scheduledVerified: 0,
          scheduledUnverified: 0,
          readyToPublish: 0,
          videoReady: 0,
          published: 0,
          missing: 1,
          unknown: 0,
        },
      ],
      products: [
        {
          productId: "excluded-product",
          productName: "Excluded product",
          pageState: "new_to_page",
          recommendation: "excluded",
          suitability: "strong_match",
          control: { state: "excluded" },
          catalogStatus: "active",
          lastActivityAt: null,
        },
        {
          productId: "reduce-output-product",
          productName: "Reduce output product",
          pageState: "previously_produced",
          recommendation: "reduce_category_output",
          suitability: "strong_match",
          matchingPageTerms: ["travel mug review"],
          control: { state: "active" },
          catalogStatus: "active",
          lastActivityAt: null,
        },
        {
          productId: "eligible-product",
          productName: "Eligible product",
          pageState: "previously_produced",
          recommendation: "rotate_content_angle",
          suitability: "strong_match",
          matchingPageTerms: ["travel mug review"],
          control: { state: "active" },
          catalogStatus: "active",
          lastActivityAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      existingWork: [],
      modeDistribution: { product_inspired: 0.8, tips_knowledge: 0.2 },
      recentContent: [
        {
          productId: "eligible-product",
          contentAngle: "hands_on_demo",
          emotionalTone: "warm",
          reviewFormat: "drama_tie_in",
          storyStructure: "problem_solution",
          characterReferences: ["character-123", "reference-456"],
          contentMode: "product_inspired",
        },
      ],
      keywordsByProduct: { "eligible-product": ["travel mug review"] },
      keywordEvidenceByProduct: {
        "eligible-product": [
          {
            id: "evidence-1",
            keyword: "travel mug review",
            sourceKind: "capture_observation",
            observedMetrics: { resultCount: 24 },
          },
        ],
      },
      analyticsFreshness: "fresh",
      targetPostsPerDay: 1,
    });

    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      localDate: "2026-12-10",
      actionType: "create_content",
      productId: "eligible-product",
      contentObjective: "product_angle_rotation",
      contentKeywords: ["travel mug review"],
      contentMode: "product_inspired",
      emotionalTone: "warm",
      reviewFormat: "drama_tie_in",
      storyStructure: "problem_solution",
      characterReferences: ["character-123", "reference-456"],
      estimatedCost: { amount: null, availability: "unknown" },
    });
    expect(actions[0].evidence).toContainEqual({
      source: "keyword_evidence",
      items: [
        {
          id: "evidence-1",
          keyword: "travel mug review",
          sourceKind: "capture_observation",
          observedMetrics: { resultCount: 24 },
        },
      ],
    });
    expect(actions[0].contentAngle).not.toBe("hands_on_demo");
    expect(actions[0].productId).not.toBe("excluded-product");
    expect(actions[0].productId).not.toBe("reduce-output-product");
  });

  it("fills the configured five daily posts with product-linked items even when only one product qualifies", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-10",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [{
        productId: "only-eligible-product",
        productName: "Only eligible product",
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["Page A"],
        catalogStatus: "active",
        control: { state: "active" },
      }],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(5);
    expect(actions.every(action =>
      action.actionType === "create_content" &&
      action.productId === "only-eligible-product"
    )).toBe(true);
    expect(new Set(actions.map(action => action.contentAngle)).size).toBe(5);
  });

  it("prioritizes products supported by stronger observed Page production signals", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-14",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [
        {
          productId: "a-weak-signal",
          productName: "Weakly matched item",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "strong_match",
          matchingPageTerms: ["เด็ก"],
          productionSignal: {
            matchedTermPostOccurrences: 2,
            terms: [{ term: "เด็ก", postCount: 2 }],
          },
        },
        {
          productId: "z-strong-signal",
          productName: "Frequently covered item",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "strong_match",
          matchingPageTerms: ["แชมพูเด็ก", "สบู่เหลวเด็ก"],
          productionSignal: {
            matchedTermPostOccurrences: 49,
            terms: [
              { term: "แชมพูเด็ก", postCount: 37 },
              { term: "สบู่เหลวเด็ก", postCount: 12 },
            ],
          },
        },
      ],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 1,
    });

    expect(actions).toHaveLength(1);
    expect(actions[0]?.productId).toBe("z-strong-signal");
  });

  it("links existing production work instead of proposing a duplicate", () => {
    expect(typeof policy.buildSocialGrowthDailyActionDrafts).toBe("function");
    if (!policy.buildSocialGrowthDailyActionDrafts) return;

    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [
        {
          date: "2026-12-10",
          planned: 0,
          production: 1,
          scheduledVerified: 0,
          scheduledUnverified: 0,
          readyToPublish: 0,
          videoReady: 0,
          published: 0,
          missing: 0,
          unknown: 0,
        },
      ],
      products: [],
      existingWork: [
        {
          localDate: "2026-12-10",
          sourceType: "auto_review_run",
          sourceId: "run-1",
          workerJobId: "job-1",
          productId: "product-1",
          status: "running",
        },
        {
          localDate: "2026-12-10",
          sourceType: "auto_review_run",
          sourceId: "run-1",
          workerJobId: "job-1",
          productId: "product-1",
          status: "running",
        },
      ],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "unknown",
    });

    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      actionType: "continue_existing_work",
      sourceRefs: [{ sourceType: "auto_review_run", sourceId: "run-1" }],
    });
    expect(actions[0].sourceRefs).toHaveLength(1);
  });

  it("keeps a five item daily target when linked production work is included", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-10",
        planned: 1,
        production: 1,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 0,
        unknown: 0,
      }],
      products: Array.from({ length: 6 }, (_, index) => ({
        productId: `product-${index + 1}`,
        productName: `Product ${index + 1}`,
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["Page A"],
        catalogStatus: "active",
      })),
      existingWork: [{
        localDate: "2026-12-10",
        sourceType: "auto_review_run",
        sourceId: "run-1",
        productId: "product-1",
        status: "running",
      }],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(5);
    expect(actions.filter(action => action.actionType === "create_content")).toHaveLength(4);
    expect(actions.filter(action => action.actionType === "continue_existing_work")).toHaveLength(1);
    expect(actions.every(action => Boolean(action.productId))).toBe(true);
  });

  it("does not add a sixth row when five product recommendations already coexist with linked production work", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-10",
        planned: 1,
        production: 1,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 0,
        unknown: 0,
      }],
      products: [{
        productId: "product-1",
        productName: "Product 1",
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["Page A"],
        catalogStatus: "active",
      }],
      existingPlanActions: [
        ...Array.from({ length: 5 }, (_, index) => ({
          localDate: "2026-12-10",
          productId: `product-${index + 1}`,
          actionType: "create_content",
          contentObjective: "product_angle_rotation",
        })),
        {
          localDate: "2026-12-10",
          productId: "product-1",
          actionType: "continue_existing_work",
          contentObjective: "continue_existing_work",
        },
      ],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(0);
  });

  it("counts each draft, Auto Review run, worker, scheduled post, and published post once", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const repeatedWork = [
      { sourceType: "social_post", sourceId: "draft-1", status: "draft" },
      { sourceType: "social_post", sourceId: "draft-1", status: "draft" },
      { sourceType: "auto_review_run", sourceId: "run-1", status: "running" },
      { sourceType: "auto_review_run", sourceId: "run-1", status: "running" },
      { sourceType: "worker_job", sourceId: "worker-1", status: "running" },
      { sourceType: "worker_job", sourceId: "worker-1", status: "running" },
      {
        sourceType: "social_post",
        sourceId: "scheduled-1",
        status: "scheduled",
      },
      {
        sourceType: "published_post",
        sourceId: "published-1",
        status: "published",
      },
      {
        sourceType: "published_post",
        sourceId: "published-1",
        status: "published",
      },
    ].map(item => ({ localDate: "2026-12-10", productId: "product-1", ...item }));

    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [
        {
          date: "2026-12-10",
          planned: 0,
          production: 0,
          scheduledVerified: 0,
          scheduledUnverified: 0,
          readyToPublish: 0,
          videoReady: 0,
          published: 0,
          missing: 0,
          unknown: 0,
        },
      ],
      products: [],
      existingWork: repeatedWork,
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
    });

    expect(actions).toHaveLength(1);
    expect(actions[0].sourceRefs).toHaveLength(5);
    expect(
      new Set(
        actions[0].sourceRefs.map(ref => `${ref.sourceType}:${ref.sourceId}`)
      ).size
    ).toBe(5);
  });

  it("does not add non-product work items to the product post plan", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const scheduled = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [
        {
          date: "2026-12-10",
          planned: 0,
          production: 0,
          scheduledVerified: 1,
          scheduledUnverified: 0,
          readyToPublish: 0,
          videoReady: 0,
          published: 0,
          missing: 0,
          unknown: 0,
        },
      ],
      products: [],
      existingWork: [
        {
          localDate: "2026-12-10",
          sourceType: "social_post",
          sourceId: "post-1",
          status: "scheduled",
        },
      ],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
    });
    expect(scheduled).toEqual([]);

    const unlinked = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: [
        {
          date: "2026-12-10",
          planned: 0,
          production: 0,
          scheduledVerified: 0,
          scheduledUnverified: 0,
          readyToPublish: 0,
          videoReady: 0,
          published: 0,
          missing: 0,
          unknown: 1,
        },
      ],
      products: [],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "unknown",
    });
    expect(unlinked).toEqual([]);
  });

  it("rotates products and content angles across uncovered days", () => {
    expect(typeof policy.buildSocialGrowthDailyActionDrafts).toBe("function");
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: ["2026-12-10", "2026-12-11", "2026-12-12"].map(date => ({
        date,
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      })),
      products: [
        {
          productId: "new-product",
          productName: "New product",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "strong_match",
          matchingPageTerms: ["new-product-keyword"],
          catalogStatus: "active",
        },
        {
          productId: "existing-product",
          productName: "Existing product",
          pageState: "previously_produced",
          recommendation: "rotate_content_angle",
          suitability: "strong_match",
          matchingPageTerms: ["existing-product-keyword"],
          catalogStatus: "active",
          lastActivityAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "unknown",
      targetPostsPerDay: 1,
    });

    expect(actions.map(action => action.productId)).toEqual([
      "new-product",
      "existing-product",
      "new-product",
    ]);
    expect(actions[0].contentAngle).not.toBe(actions[2].contentAngle);
  });

  it("generates the configured daily quantity from strong Page matches only", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-11",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [
        ...Array.from({ length: 5 }, (_, index) => ({
          productId: `decor-${index + 1}`,
          productName: `Decor product ${index + 1}`,
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "strong_match",
          matchingPageTerms: ["ตกแต่งบ้าน"],
          catalogStatus: "active",
        })),
        {
          productId: "unrelated-1",
          productName: "Coffee Machine",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "unknown",
          catalogStatus: "active",
        },
      ],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      pageHashtags: ["#ตกแต่งบ้าน", "#คริสต์มาส", "#ไฟคริสต์มาส"],
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(5);
    expect(actions.map(action => action.productId)).toEqual([
      "decor-1",
      "decor-2",
      "decor-3",
      "decor-4",
      "decor-5",
    ]);
    expect(actions.every(action => action.actionType === "create_content")).toBe(true);
    expect(actions[0].contentKeywords).toEqual(["ตกแต่งบ้าน"]);
    expect(actions[1].contentKeywords).toEqual(["ตกแต่งบ้าน"]);
  });

  it("fills five daily slots from one eligible product with distinct product angles", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-11",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [{
        productId: "matched-product",
        productName: "Matched product",
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["ดูแลบ้าน"],
        catalogStatus: "active",
      }],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: { "matched-product": ["ดูแลบ้าน"] },
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(5);
    expect(actions.every(action =>
      action.actionType === "create_content" && action.productId === "matched-product"
    )).toBe(true);
    expect(new Set(actions.map(action => action.contentAngle)).size).toBe(5);
    expect(actions.map(action => action.contentObjective)).toEqual([
      "product_angle_rotation",
      "product_angle_rotation",
      "product_angle_rotation",
      "product_angle_rotation",
      "product_angle_rotation",
    ]);
    expect(actions.every(action =>
      action.autoReviewContentMode === "product_review" &&
      action.autoReviewTone === "warm_honest"
    )).toBe(true);
  });

  it("does not let legacy product-free content consume the configured product slots", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-11",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [{
        productId: "matched-product",
        productName: "Matched product",
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["ดูแลบ้าน"],
        catalogStatus: "active",
      }],
      existingPlanActions: Array.from({ length: 4 }, () => ({
        localDate: "2026-12-11",
        productId: null,
        actionType: "create_content" as const,
      })),
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(5);
    expect(actions.every(action => action.productId === "matched-product")).toBe(true);
  });

  it("does not exceed the daily target when multiple linked work items already occupy slots", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-14",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 0,
        unknown: 0,
      }],
      products: Array.from({ length: 6 }, (_, index) => ({
        productId: `product-${index + 1}`,
        productName: `Product ${index + 1}`,
        pageState: "previously_produced",
        recommendation: "rotate_content_angle",
        suitability: "strong_match",
        matchingPageTerms: ["Page theme"],
        catalogStatus: "active",
      })),
      existingPlanActions: [
        ...[1, 2].map(index => ({
          localDate: "2026-12-14",
          productId: `product-${index}`,
          actionType: "continue_existing_work" as const,
          contentObjective: "continue_existing_work",
        })),
        ...[1, 2, 3].map(index => ({
          localDate: "2026-12-14",
          productId: `product-${index}`,
          actionType: "create_content" as const,
          contentObjective: "product_angle_rotation",
        })),
      ],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      analyticsFreshness: "fresh",
      targetPostsPerDay: 5,
    });

    expect(actions).toHaveLength(0);
  });

  it("shows only product-linked rows up to the target, including linked work rows", () => {
    expect(typeof policy.limitProductTargetActionRows).toBe("function");
    if (!policy.limitProductTargetActionRows) return;
    const actions = policy.limitProductTargetActionRows([
      ...[1, 2].map(index => ({
        id: `work-${index}`,
        localDate: "2026-12-14",
        actionType: "continue_existing_work",
        state: "recommended",
        productId: `product-${index}`,
        contentObjective: "continue_existing_work",
        createdAt: new Date(`2026-12-14T0${index}:00:00.000Z`),
      })),
      ...[1, 2, 3, 4].map(index => ({
        id: `product-${index}`,
        localDate: "2026-12-14",
        actionType: "create_content",
        state: "recommended",
        productId: `product-${index}`,
        contentObjective: "product_angle_rotation",
        createdAt: new Date(`2026-12-14T1${index}:00:00.000Z`),
      })),
      {
        id: "unlinked",
        localDate: "2026-12-14",
        actionType: "create_content",
        state: "recommended",
        productId: null,
        contentObjective: "product_free_growth_content",
        createdAt: new Date("2026-12-14T20:00:00.000Z"),
      },
    ], 5);

    expect(actions.map(action => action.id)).toEqual([
      "work-1",
      "work-2",
      "product-1",
      "product-2",
      "product-3",
    ]);
  });

  it("keeps the visible daily plan at its target when accepted and skipped rows overlap recommendations", () => {
    if (!policy.limitProductTargetActionRows) return;
    const actions = policy.limitProductTargetActionRows([
      {
        id: "accepted-work",
        localDate: "2026-12-14",
        actionType: "continue_existing_work",
        state: "accepted",
        productId: "product-work",
        contentObjective: "continue_existing_work",
        createdAt: new Date("2026-12-14T08:00:00.000Z"),
      },
      ...[1, 2, 3, 4, 5].map(index => ({
        id: `product-${index}`,
        localDate: "2026-12-14",
        actionType: "create_content",
        state: "recommended",
        productId: `product-${index}`,
        contentObjective: "product_angle_rotation",
        createdAt: new Date(`2026-12-14T0${index}:00:00.000Z`),
      })),
      {
        id: "skipped",
        localDate: "2026-12-14",
        actionType: "create_content",
        state: "skipped",
        productId: "product-skipped",
        contentObjective: "new_product_test",
        createdAt: new Date("2026-12-14T09:00:00.000Z"),
      },
    ], 5);

    expect(actions.map(action => action.id)).toEqual([
      "accepted-work",
      "product-1",
      "product-2",
      "product-3",
      "product-4",
    ]);
  });

  it("tops up a day to the configured product count without subtracting post history", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const products = Array.from({ length: 10 }, (_, index) => ({
      productId: `decor-${index + 1}`,
      productName: `Decor product ${index + 1}`,
      pageState: index === 0 ? "previously_produced" : "new_to_page",
      recommendation: index === 0 ? "rotate_content_angle" : "try_new_product",
      suitability: "strong_match",
      matchingPageTerms: ["ตกแต่งบ้าน"],
      catalogStatus: "active",
    }));
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-11",
        planned: 9,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 0,
        unknown: 0,
      }],
      products,
      existingPlanActions: [{
        localDate: "2026-12-11",
        productId: "decor-1",
        actionType: "create_content",
        contentObjective: "new_product_test",
      }],
      existingWork: [{
        localDate: "2026-12-11",
        sourceType: "social_post",
        sourceId: "post-decor-1",
        productId: "decor-1",
        status: "published",
      }],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      pageHashtags: ["#ตกแต่งบ้าน"],
      targetPostsPerDay: 10,
      analyticsFreshness: "fresh",
    });

    const productActions = actions.filter(action => action.actionType === "create_content");
    expect(productActions).toHaveLength(9);
    expect(productActions.every(action => action.localDate === "2026-12-11")).toBe(true);
    expect(productActions.map(action => action.productId)).not.toContain("decor-1");
    expect(new Set(productActions.map(action => action.productId)).size).toBe(9);
  });

  it("does not create product-free recommendations when no product matches", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Home Decor",
      timezone: "Asia/Bangkok",
      coverage: [{
        date: "2026-12-11",
        planned: 0,
        production: 0,
        scheduledVerified: 0,
        scheduledUnverified: 0,
        readyToPublish: 0,
        videoReady: 0,
        published: 0,
        missing: 1,
        unknown: 0,
      }],
      products: [{
        productId: "unrelated-1",
        productName: "Coffee Machine",
        pageState: "new_to_page",
        recommendation: "try_new_product",
        suitability: "unknown",
        catalogStatus: "active",
      }],
      existingWork: [],
      modeDistribution: {},
      recentContent: [],
      keywordsByProduct: {},
      pageHashtags: ["#ตกแต่งบ้าน", "#คริสต์มาส"],
      analyticsFreshness: "fresh",
      targetPostsPerDay: 2,
    });

    expect(actions).toEqual([]);
  });

  it("keeps each configured product slot and applies declared creative strategy", () => {
    if (!policy.buildSocialGrowthDailyActionDrafts) return;
    const days = ["2026-12-11", "2026-12-12", "2026-12-13"].map(date => ({
      date,
      planned: 0,
      production: 0,
      scheduledVerified: 0,
      scheduledUnverified: 0,
      readyToPublish: 0,
      videoReady: 0,
      published: 0,
      missing: 1,
      unknown: 0,
    }));
    const actions = policy.buildSocialGrowthDailyActionDrafts({
      pageId: 10,
      pageName: "Page A",
      timezone: "Asia/Bangkok",
      coverage: days,
      products: [{
        productId: "verified-product",
        productName: "Verified product",
        pageState: "new_to_page",
        recommendation: "try_new_product",
        suitability: "strong_match",
        matchingPageTerms: ["Verified product"],
        control: { state: "active" },
        catalogStatus: "active",
      }],
      existingWork: [],
      modeDistribution: { product_inspired: 0.6, tips_knowledge: 0.4 },
      recentContent: [],
      strategy: {
        origin: "user_edited",
        growthCommerceWeighting: { growth: 70, commerce: 30 },
        contentObjectives: ["general_knowledge"],
        contentMixPreferences: { general_knowledge: 0.7, product_tie_in: 0.3 },
        preferredPresentationStyles: ["mini drama", "host-led explainer"],
        preferredContentTypes: ["short story", "practical lesson"],
        dramaUniverse: "River Town Stories",
        primaryContentCategories: ["daily wellness"],
        experimentalContentAllocationPercent: 20,
      },
      verifiedContentTopics: ["sleep routines"],
      verifiedContentTopicEvidence: [{ topic: "sleep routines", provenance: "source_fact", sourceId: 42 }],
      performanceCohorts: [
        {
          dimension: "contentMode",
          value: "tips_knowledge",
          provenance: "source_fact",
          targetAgeDays: 1,
          eligiblePosts: 4,
          coverage: 0.75,
          metrics: { views: { median: 60, sampleCount: 3 } },
        },
        {
          dimension: "contentMode",
          value: "tips_knowledge",
          provenance: "source_fact",
          targetAgeDays: 3,
          eligiblePosts: 4,
          coverage: 0.75,
          metrics: { views: { median: 120, sampleCount: 3 } },
        },
        {
          dimension: "contentMode",
          value: "tips_knowledge",
          provenance: "source_fact",
          targetAgeDays: 7,
          eligiblePosts: 4,
          coverage: 0.75,
          metrics: { views: { median: 180, sampleCount: 3 } },
        },
      ],
      keywordsByProduct: {},
      targetPostsPerDay: 1,
      analyticsFreshness: "unknown",
    });

    expect(actions).toHaveLength(3);
    expect(actions.every(action => action.productId === "verified-product")).toBe(true);
    expect(actions.every(action => action.contentObjective === "new_product_test")).toBe(true);
    expect(actions[0]).toMatchObject({
      confidence: "low",
      creativePlan: {
        topic: "Verified product",
        presentationStyle: "mini drama",
        narrativeApproach: "short story",
        dramaUniverse: "River Town Stories",
        experiment: {
          allocationPercent: 20,
          checkpoints: ["24h", "72h", "7d"],
        },
      },
    });
    expect(actions.flatMap(action => action.evidence as Array<Record<string, unknown>>)).toContainEqual(expect.objectContaining({
      source: "age_matched_page_performance",
      checkpoint: "72h",
      sampleCount: 3,
      medianViews: 120,
      interpretation: "observational; does not establish causation",
    }));
  });

  it("allows only valid action lifecycle transitions and keeps completed actions terminal", () => {
    expect(typeof policy.canTransitionSocialGrowthAction).toBe("function");
    if (!policy.canTransitionSocialGrowthAction) return;
    expect(
      policy.canTransitionSocialGrowthAction("recommended", "accepted")
    ).toBe(true);
    expect(
      policy.canTransitionSocialGrowthAction("recommended", "overridden")
    ).toBe(true);
    expect(policy.canTransitionSocialGrowthAction("accepted", "snoozed")).toBe(
      true
    );
    expect(
      policy.canTransitionSocialGrowthAction("accepted", "completed")
    ).toBe(true);
    expect(
      policy.canTransitionSocialGrowthAction("completed", "accepted")
    ).toBe(false);
    expect(policy.canTransitionSocialGrowthAction("excluded", "accepted")).toBe(
      false
    );
  });

  it("expires snoozed actions without treating them as permanently open", () => {
    expect(typeof policy.isSocialGrowthActionOpen).toBe("function");
    if (!policy.isSocialGrowthActionOpen) return;
    const now = new Date("2026-12-10T12:00:00.000Z");
    expect(
      policy.isSocialGrowthActionOpen(
        "snoozed",
        "2026-12-11T12:00:00.000Z",
        now
      )
    ).toBe(true);
    expect(
      policy.isSocialGrowthActionOpen(
        "snoozed",
        "2026-12-10T11:59:59.000Z",
        now
      )
    ).toBe(false);
    expect(policy.isSocialGrowthActionOpen("snoozed", null, now)).toBe(false);
    expect(policy.isSocialGrowthActionOpen("completed", null, now)).toBe(false);
    expect(policy.isSocialGrowthActionOpen("accepted", null, now)).toBe(true);
  });

  it("advances optimistic action timestamps even when the database timestamp is sub-millisecond", () => {
    expect(typeof policy.nextSocialGrowthActionUpdatedAt).toBe("function");
    if (!policy.nextSocialGrowthActionUpdatedAt) return;
    const previous = new Date("2026-12-10T12:00:00.000Z");
    expect(
      policy.nextSocialGrowthActionUpdatedAt(previous, previous).getTime()
    ).toBe(previous.getTime() + 1);
    expect(
      policy
        .nextSocialGrowthActionUpdatedAt(
          previous,
          new Date(previous.getTime() + 20)
        )
        .getTime()
    ).toBe(previous.getTime() + 20);
  });
});
