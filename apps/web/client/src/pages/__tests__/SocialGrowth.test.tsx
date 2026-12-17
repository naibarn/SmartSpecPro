// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SocialGrowth from "../SocialGrowth";

const apiState = vi.hoisted(() => ({
  overviewQuery: vi.fn(),
  pageQuery: vi.fn(),
  pageKeywordHypothesesQuery: vi.fn(),
  generatePageKeywordRecommendationsMutation: vi.fn(),
  completePageKeywordRecommendationsMutation: vi.fn(),
  refreshMutation: vi.fn(),
  saveMutation: vi.fn(),
  productOpportunitiesQuery: vi.fn(),
  keywordEvidenceQuery: vi.fn(),
  trackedProductKeywordsQuery: vi.fn(),
  discoveriesQuery: vi.fn(),
  setProductControlMutation: vi.fn(),
  researchKeywordsMutation: vi.fn(),
  linkDiscoveryMutation: vi.fn(),
  companionHandoffMutation: vi.fn(),
  saveTrackedProductKeywordsMutation: vi.fn(),
  setTrackedProductKeywordStateMutation: vi.fn(),
  dailyPlanQuery: vi.fn(),
  autoReviewContextQuery: vi.fn(),
  autoReviewContextFetch: vi.fn(),
  automationSettingsQuery: vi.fn(),
  saveAutomationSettingsMutation: vi.fn(),
  generateDailyPlanMutation: vi.fn(),
  updateDailyActionMutation: vi.fn(),
  approveDailyPlanDayMutation: vi.fn(),
  skillTaskResultQuery: vi.fn(),
  csvPreviewMutation: vi.fn(),
  csvImportMutation: vi.fn(),
  analyticsSyncMutation: vi.fn(),
  analyticsSyncStatusQuery: vi.fn(),
  planAction: {} as any,
  setLocation: vi.fn(),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/social/growth", apiState.setLocation],
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      socialGrowth: {
        autoReviewContext: { fetch: apiState.autoReviewContextFetch },
      },
    }),
    socialGrowth: {
      overview: { useQuery: apiState.overviewQuery },
      page: { useQuery: apiState.pageQuery },
      pageKeywordHypotheses: { useQuery: apiState.pageKeywordHypothesesQuery },
      generatePageKeywordRecommendations: {
        useMutation: apiState.generatePageKeywordRecommendationsMutation,
      },
      completePageKeywordRecommendations: {
        useMutation: apiState.completePageKeywordRecommendationsMutation,
      },
      refreshDna: { useMutation: apiState.refreshMutation },
      saveStrategy: { useMutation: apiState.saveMutation },
      productOpportunities: { useQuery: apiState.productOpportunitiesQuery },
      dailyPlan: { useQuery: apiState.dailyPlanQuery },
      autoReviewContext: { useQuery: apiState.autoReviewContextQuery },
      automationSettings: { useQuery: apiState.automationSettingsQuery },
      saveAutomationSettings: {
        useMutation: apiState.saveAutomationSettingsMutation,
      },
      generateDailyPlan: { useMutation: apiState.generateDailyPlanMutation },
      updateDailyAction: { useMutation: apiState.updateDailyActionMutation },
      approveDailyPlanDay: {
        useMutation: apiState.approveDailyPlanDayMutation,
      },
      keywordEvidence: { useQuery: apiState.keywordEvidenceQuery },
      trackedProductKeywords: {
        useQuery: apiState.trackedProductKeywordsQuery,
      },
      saveTrackedProductKeywords: {
        useMutation: apiState.saveTrackedProductKeywordsMutation,
      },
      setTrackedProductKeywordState: {
        useMutation: apiState.setTrackedProductKeywordStateMutation,
      },
      setProductControl: { useMutation: apiState.setProductControlMutation },
      researchProductKeywords: {
        useMutation: apiState.researchKeywordsMutation,
      },
      linkMarketplaceKeywordDiscovery: {
        useMutation: apiState.linkDiscoveryMutation,
      },
      createCompanionHandoff: {
        useMutation: apiState.companionHandoffMutation,
      },
    },
    socialAnalytics: {
      previewCsvImport: { useMutation: apiState.csvPreviewMutation },
      importCsv: { useMutation: apiState.csvImportMutation },
      requestSync: { useMutation: apiState.analyticsSyncMutation },
      syncStatus: { useQuery: apiState.analyticsSyncStatusQuery },
    },
    marketplaceIntelligence: {
      listKeywordDiscoveries: { useQuery: apiState.discoveriesQuery },
    },
    chat: {
      getSkillTaskResult: { useQuery: apiState.skillTaskResultQuery },
    },
  },
}));

vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      const template =
        key === "growth.readiness.optionalSourcesUnavailable"
          ? "growth.readiness.optionalSourcesUnavailable: {{sources}}"
          : key;
      return params
        ? Object.entries(params).reduce(
            (value, [name, replacement]) =>
              value.replace(`{{${name}}}`, String(replacement)),
            template
          )
        : template;
    },
  }),
}));

vi.mock("@/components/social/SocialPageShell", () => ({
  SocialPageShell: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const strategy = {
  pageIdentity: "Demo Page",
  positioning: "Helpful reviews for home cooks",
  primaryContentCategories: ["Kitchen"],
  expansionCategories: [],
  productCategoryPreferences: ["Kitchenware"],
  publishingFrequencyPerWeek: 3,
  contentModeDistribution: {},
  mediaFormatPreferences: ["reel"],
  characterPreferences: [],
  seriesPreferences: [],
  creativePreferences: [],
  experimentalContentAllocationPercent: null,
  userOverrides: {},
};

function selectGrowthTab(label: string) {
  fireEvent.click(screen.getByRole("tab", { name: label }));
}

function selectProductTab(label: string) {
  fireEvent.click(screen.getByRole("tab", { name: label }));
}

function allowProductForGrowth(productId = "product-1") {
  apiState.productOpportunitiesQuery.mockReturnValue({
    data: [
      {
        productId,
        productName: "Tea maker",
        suitability: "strong_match",
        matchingPageTerms: ["tea maker"],
        recommendation: "try_new_product",
        rationale: [],
        failedProductionRunCount: 0,
        control: { state: "active" },
      },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
}

describe("Social Growth page", () => {
  afterEach(() => vi.restoreAllMocks());

  beforeEach(() => {
    apiState.overviewQuery.mockReturnValue({
      data: {
        unattributedPublishing: {
          uploadPostJobs: 0,
          activeUploadWorkerJobs: 0,
        },
        pages: [
          {
            pageId: 10,
            pageName: "Demo Page",
            pageCategory: "Food",
            canAnalyze: true,
            missingScopes: [],
            analyticsAvailability: "available",
            analyticsFreshness: "fresh",
            coverageNeedsAttention: false,
            coverage: [
              {
                date: "2026-12-10",
                planned: 1,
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
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.pageQuery.mockReturnValue({
      data: {
        page: {
          pageId: 10,
          pageName: "Demo Page",
          canAnalyze: true,
          missingScopes: [],
          readiness: {
            lastAnalyticsAt: null,
            pageAnalyticsDays: 0,
            postAnalyticsPosts: 0,
            firstAnalyticsDate: null,
            missingSources: ["social_page_analytics_daily"],
          },
        },
        dna: {
          version: null,
          generatedAt: null,
          sourceDigest: "digest",
          confidence: "low",
          diagnostics: {
            availability: "partial",
            observedFacts: [
              {
                id: "fact:video-views",
                kind: "observed_fact",
                statement: "Observed median views for format=video at 7d.",
                evidence: {
                  source: "social_post_metric_observations",
                  metric: "median_views",
                  targetAgeDays: 7,
                  dimension: "format",
                  cohortValue: "video",
                  provenance: "source_fact",
                  value: 120,
                  sampleCount: 3,
                  eligibleCount: 4,
                  coverage: 0.75,
                },
              },
              {
                id: "fact:photo-views",
                kind: "observed_fact",
                statement: "Observed median views for format=photo at 7d.",
                evidence: {
                  source: "social_post_metric_observations",
                  metric: "median_views",
                  targetAgeDays: 7,
                  dimension: "format",
                  cohortValue: "photo",
                  provenance: "source_fact",
                  value: 30,
                  sampleCount: 3,
                  eligibleCount: 4,
                  coverage: 0.75,
                },
              },
            ],
            hypotheses: [
              {
                id: "hypothesis:video-format",
                kind: "hypothesis",
                statement: "The video format may be a candidate to test.",
                basisFactIds: ["fact:video-views"],
                confidence: "low",
              },
            ],
            recommendations: [
              {
                id: "recommendation:compare:format:7",
                kind: "recommendation",
                statement: "Compare both formats in a follow-up test.",
                evidenceFactIds: ["fact:photo-views", "fact:video-views"],
                confidence: "low",
              },
            ],
          },
          dimensions: {
            identity: {
              status: "unknown",
              confidence: "unavailable",
              evidence: [],
              window: { from: null, to: null, days: null },
              coverage: { sampleCount: 0, eligibleCount: 12, ratio: 0 },
              freshness: "unknown",
              lastObservedAt: null,
            },
            content: {
              status: "unavailable",
              confidence: "unavailable",
              evidence: [],
              window: { from: null, to: null, days: 30 },
              coverage: { sampleCount: 0, eligibleCount: 0, ratio: null },
              freshness: "unknown",
              lastObservedAt: null,
            },
            audience: {
              status: "unavailable",
              confidence: "unavailable",
              evidence: [],
              window: { from: null, to: null, days: 30 },
              coverage: { sampleCount: 0, eligibleCount: 30, ratio: 0 },
              freshness: "unknown",
              lastObservedAt: null,
            },
            performance: {
              status: "unavailable",
              confidence: "unavailable",
              evidence: [],
              window: { from: null, to: null, days: 30 },
              coverage: { sampleCount: 0, eligibleCount: 0, ratio: null },
              freshness: "unknown",
              lastObservedAt: null,
            },
            commerce: {
              status: "unknown",
              confidence: "unavailable",
              evidence: [],
              window: { from: null, to: null, days: 30 },
              coverage: { sampleCount: 0, eligibleCount: 0, ratio: null },
              freshness: "unknown",
              lastObservedAt: null,
            },
          },
          hypotheses: null,
          hypothesisStatus: "not_requested",
          userOverrides: {},
          observed: {
            pageIdentity: { name: "Demo Page", category: "Food" },
            window: { from: "2026-11-11", to: "2026-12-10", days: 30 },
            metrics: {
              views: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "analytics",
              },
              likes: {
                value: 0,
                availability: "available",
                sampleCount: 1,
                source: "analytics",
              },
              engagements: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "analytics",
              },
              follows: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "analytics",
              },
              averageViewsPerPost: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "snapshots",
              },
              averageLikesPerPost: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "snapshots",
              },
              ageNormalizedViewsPerPostDay: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "snapshots",
              },
            },
            audiencePerformanceWindows: [],
            performanceCohorts: [],
            supplementalPerformance: {
              metrics: {},
              clicks: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "missing",
              },
              conversions: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "missing",
              },
              watchTimeToDurationRatio: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "csv",
              },
              followsPer1000Views: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "csv",
              },
              nonFollowerShare: {
                value: null,
                availability: "unavailable",
                sampleCount: 0,
                source: "missing",
              },
            },
            content: {
              publishedPosts: 0,
              snapshotPosts: 0,
              formatMix: {},
              topProductCategories: [],
              unknownAttributionPosts: 0,
              metadataCoverage: {},
            },
            evidence: [],
          },
        },
        growthStrategy: {
          version: 2,
          basedOnDnaVersion: 1,
          origin: "user_edited",
          generatedAt: "2026-12-10T00:00:00Z",
          strategy,
        },
        coverage: [
          {
            date: "2026-12-10",
            planned: 1,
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
        productInventory: {
          summary: { pageLinkedProducts: 0, newToPage: 0, catalogProducts: 0 },
          items: [],
        },
        contentMemory: { items: [], unknownAttributionCount: 0 },
        unattributedPublishing: {
          uploadPostJobs: 0,
          activeUploadWorkerJobs: 0,
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.csvPreviewMutation.mockReturnValue({
      mutate: vi.fn(),
      reset: vi.fn(),
      data: null,
      isPending: false,
      isError: false,
    });
    apiState.csvImportMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.analyticsSyncMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.analyticsSyncStatusQuery.mockReturnValue({ data: null });
    apiState.pageKeywordHypothesesQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.skillTaskResultQuery.mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.refreshMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.generatePageKeywordRecommendationsMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.completePageKeywordRecommendationsMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.saveMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.autoReviewContextQuery.mockReturnValue({
      data: {
        schemaVersion: 1,
        dailyActionId: "00000000-0000-4000-8000-000000000001",
        pageId: 10,
        productId: "product-1",
        pageDnaSnapshotId: null,
        contentObjective: "product_angle_rotation",
        contentKeywords: ["tea maker"],
        creativeDirection: {
          angle: "problem_solution",
          contentMode: "product_inspired",
          emotionalTone: null,
          autoReviewContentMode: "product_review",
          autoReviewTone: "warm_honest",
          reviewFormat: "drama_tie_in",
          storyStructure: "problem_solution",
          characterReferences: ["character-123", "reference-456"],
          seriesPreferences: [],
          characterPreferences: [],
        },
        channelSeries: null,
        pageStrategy: undefined,
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.keywordEvidenceQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.trackedProductKeywordsQuery.mockReturnValue({
      data: {
        keywords: [],
        analyzedPublishedPostCount: 0,
        historyCapped: false,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.saveTrackedProductKeywordsMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.setTrackedProductKeywordStateMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.discoveriesQuery.mockReturnValue({ data: { discoveries: [] } });
    apiState.setProductControlMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.researchKeywordsMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.linkDiscoveryMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.companionHandoffMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.planAction = {
      id: "00000000-0000-4000-8000-000000000001",
      planId: "plan-1",
      pageId: 10,
      localDate: "2026-12-10",
      timezone: "Asia/Bangkok",
      actionKey: "stable-key",
      actionType: "create_content",
      status: "recommended",
      state: "recommended",
      productId: "product-1",
      productName: "Tea maker",
      contentObjective: "new_product_test",
      contentKeywords: ["tea maker"],
      contentAngle: "problem_solution",
      contentMode: "product_inspired",
      emotionalTone: null,
      reviewFormat: "drama_tie_in",
      storyStructure: "problem_solution",
      characterReferences: ["character-123", "reference-456"],
      sourceRefs: [],
      evidence: [],
      confidence: "low",
      estimatedCost: { amount: null, currency: null, availability: "unknown" },
      nextSteps: ["review_recommendation"],
      reason: null,
      snoozedUntil: null,
      createdAt: "2026-12-10T05:00:00.000Z",
      updatedAt: "2026-12-10T05:00:00.000Z",
      acceptedAt: null,
      completedAt: null,
      autoReviewSetupPrepared: false,
    };
    apiState.setLocation.mockClear();
    apiState.dailyPlanQuery.mockReturnValue({
      data: {
        id: "plan-1",
        pageId: 10,
        pageName: "Demo Page",
        startDate: "2026-12-10",
        horizonDays: 3,
        timezone: "Asia/Bangkok",
        timezoneSource: "default",
        generatedAt: "2026-12-10T05:00:00.000Z",
        sourceFreshness: {
          analytics: "fresh",
          catalog: "unknown",
          capturedAt: "2026-12-10T05:00:00.000Z",
        },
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
            acceptedPlanActions: 0,
          },
        ],
        actions: [apiState.planAction],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.automationSettingsQuery.mockReturnValue({
      data: {
        pageId: 10,
        enabled: false,
        prepareContent: false,
        maxPreparationsPerDay: 0,
        maxEstimatedCreditsPerDay: 0,
        lastOutcome: "idle",
        lastOutcomeCode: null,
        lastOutcomeAt: null,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.saveAutomationSettingsMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    });
    apiState.generateDailyPlanMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.autoReviewContextFetch.mockResolvedValue({});
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.approveDailyPlanDayMutation.mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: vi.fn().mockResolvedValue({
        localDate: "2026-12-10",
        prepared: 0,
        drafts: [],
        blocked: [],
      }),
      isPending: false,
      isError: false,
    });
  });

  it("organizes Page Growth work into navigable topic tabs", () => {
    render(<SocialGrowth />);

    expect(
      screen.getByRole("tablist", { name: "growth.tabs.label" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "growth.tabs.overview" })
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.overview" })
    ).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: "growth.tabs.page" }));
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.page" })
    ).toBeVisible();
    expect(screen.getByText("growth.dna.title")).toBeVisible();
    expect(
      document.getElementById("social-growth-panel-overview")
    ).toHaveAttribute("hidden");
    expect(screen.getByText("growth.overview.title")).not.toBeVisible();

    fireEvent.click(
      screen.getByRole("button", {
        name: "growth.dna.viewPostPerformance",
      })
    );
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.performance" })
    ).toBeVisible();

    selectGrowthTab("growth.tabs.performance");
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.performance" })
    ).toBeVisible();
    expect(screen.getByText("growth.performance.csvTitle")).toBeVisible();
    expect(screen.getByText("growth.performance.csvFile")).toBeVisible();
    expect(screen.getByText("growth.performance.metaSyncTitle")).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: "growth.tabs.products" }));
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.products" })
    ).toBeVisible();
    expect(screen.getByText("growth.pageKeywords.title")).toBeVisible();
    expect(
      screen.getByRole("tabpanel", { name: "growth.productTabs.keywords" })
    ).toBeVisible();
    selectProductTab("growth.productTabs.inventory");
    expect(screen.getByText("growth.inventory.title")).toBeVisible();
    selectProductTab("growth.productTabs.opportunities");
    expect(screen.getByText("growth.product.title")).toBeVisible();

    selectGrowthTab("growth.tabs.plan");
    expect(screen.getByText("growth.dailyPlan.title")).toBeVisible();
    selectGrowthTab("growth.tabs.automation");
    expect(screen.getByText("growth.automation.title")).toBeVisible();
    selectGrowthTab("growth.tabs.history");
    expect(screen.getByText("growth.memory.title")).toBeVisible();
  });

  it("explains that a Meta export belongs to another selected Page", () => {
    apiState.csvPreviewMutation.mockReturnValue({
      mutate: vi.fn(),
      reset: vi.fn(),
      data: null,
      error: { message: "SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH" },
      isPending: false,
      isError: true,
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.performance");

    expect(
      screen.getByText("growth.performance.csvPageMismatch")
    ).toBeVisible();
  });

  it("shows a visual Page signal summary and filters verified terms from hashtags", () => {
    const pageResponse = apiState.pageQuery();
    pageResponse.data.pageKeywords = {
      analyzedPublishedPostCount: 10,
      analyzedCaptionPostCount: 8,
      postsWithoutCaptionCount: 2,
      historyCapped: false,
      termsCapped: false,
      availableTermCount: 3,
      topHashtags: [
        {
          id: "publishing_hashtag:homedecor",
          keyword: "#homedecor",
          postCount: 4,
        },
      ],
      terms: [
        {
          id: "content_topic:family-recipes",
          keyword: "family recipes",
          normalizedKeyword: "family recipes",
          kind: "keyword",
          termType: "content_topic",
          source: "verified_content_keyword",
          postCount: 3,
          products: [],
          posts: [],
          postsCapped: false,
          agePerformance: [],
          agePerformanceByContentType: [],
        },
        {
          id: "publishing_hashtag:homedecor",
          keyword: "#homedecor",
          normalizedKeyword: "homedecor",
          kind: "hashtag",
          termType: "publishing_hashtag",
          source: "caption_hashtag",
          postCount: 4,
          products: [],
          posts: [],
          postsCapped: false,
          agePerformance: [],
          agePerformanceByContentType: [],
        },
        {
          id: "knowledge_topic:budget-meals",
          keyword: "budget meals",
          normalizedKeyword: "budget meals",
          kind: "keyword",
          termType: "knowledge_topic",
          source: "hypothesis_knowledge_topic",
          postCount: 1,
          products: [],
          posts: [],
          postsCapped: false,
          agePerformance: [],
          agePerformanceByContentType: [],
        },
      ],
    };

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.products");

    expect(screen.getByText("growth.pageKeywords.snapshotTitle")).toBeVisible();
    expect(screen.getByText("8 / 10")).toBeVisible();
    expect(
      screen.getByRole("progressbar", {
        name: "growth.pageKeywords.captionCoverageMetric",
      })
    ).toBeVisible();

    fireEvent.click(
      screen.getByRole("radio", {
        name: "growth.pageKeywords.filter.hashtags",
      })
    );
    const termTable = screen.getAllByRole("table").at(-1)!;
    expect(within(termTable).getByText("#homedecor")).toBeVisible();
    expect(
      within(termTable).queryByText("family recipes")
    ).not.toBeInTheDocument();
    expect(
      within(termTable).queryByText("budget meals")
    ).not.toBeInTheDocument();
  });

  it("offers a retry when a Page-specific tab cannot load its data", () => {
    const refetch = vi.fn();
    apiState.pageQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    const pagePanel = screen.getByRole("tabpanel", {
      name: "growth.tabs.page",
    });
    expect(
      within(pagePanel).getByText("growth.tabs.pageDataUnavailable")
    ).toBeVisible();
    fireEvent.click(
      within(pagePanel).getByRole("button", {
        name: "growth.tabs.retryPageData",
      })
    );

    expect(refetch).toHaveBeenCalledOnce();
  });

  it("shows Page DNA from runtime data without turning unavailable metrics into zero", () => {
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    expect(screen.getAllByText("Demo Page").length).toBeGreaterThan(0);
    expect(screen.getByText("growth.dna.title")).toBeTruthy();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
  });

  it("shows which optional analytics source is unavailable and what to do next", () => {
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    expect(
      screen.getByText("growth.readiness.optionalSourcesTitle")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "growth.readiness.optionalSourcesUnavailable: growth.readiness.source.pageAnalytics"
      )
    ).toBeTruthy();
  });

  it("shows independent DNA dimension health, coverage, and freshness", () => {
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    expect(screen.getByText("growth.dna.dimensions.title")).toBeTruthy();
    expect(screen.getByText("growth.dna.dimensions.audience")).toBeTruthy();
    expect(
      screen.getAllByText("growth.dna.dimensionStatus.unavailable").length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText("growth.dna.dimensions.coverageValue").length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText("growth.dna.dimensionFreshness.unknown").length
    ).toBeGreaterThan(0);
  });

  it("separates diagnostic facts from hypotheses and opens the daily plan from recommendations", () => {
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    expect(screen.getByText("growth.diagnostics.title")).toBeTruthy();
    expect(
      screen.getAllByText("growth.diagnostics.performanceFact").length
    ).toBeGreaterThan(0);
    expect(screen.getByText("growth.diagnostics.hypothesisFact")).toBeTruthy();
    expect(screen.getByText("growth.diagnostics.compareCohorts")).toBeTruthy();
    expect(
      screen.getAllByText(/growth\.dna\.source\.performanceObservations/u)
        .length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/growth\.diagnostics\.dimension\.format/u).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/growth\.diagnostics\.provenance\.source_fact/u)
        .length
    ).toBeGreaterThan(0);
    expect(screen.queryByText("social_post_metric_observations")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "growth.diagnostics.openPlan" })
    );
    expect(
      screen.getByRole("tabpanel", { name: "growth.tabs.plan" })
    ).toBeVisible();
  });

  it("shows Page automation as off until the user explicitly enables it", () => {
    const { container } = render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.automation");

    expect(container.textContent).toContain("growth.automation.outcome.idle");
    expect(
      screen.getByText("growth.automation.enabledDescription")
    ).toBeTruthy();
    expect(
      screen.queryByText("growth.automation.code.preparation_failed")
    ).toBeNull();
  });

  it("saves a daily preparation limit of ten without reducing it", () => {
    const mutate = vi.fn();
    apiState.saveAutomationSettingsMutation.mockReturnValue({
      mutate,
      reset: vi.fn(),
      isPending: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.automation");

    const dailyLimit = screen.getByLabelText("growth.automation.dailyLimit");
    fireEvent.change(dailyLimit, { target: { value: "10" } });
    expect((dailyLimit as HTMLInputElement).value).toBe("10");
    fireEvent.blur(dailyLimit);
    fireEvent.click(
      screen.getByRole("button", { name: "growth.automation.save" })
    );

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        pageId: 10,
        maxPreparationsPerDay: 10,
      })
    );
  });

  it("shows an actionable instruction when automated preparation fails", () => {
    apiState.automationSettingsQuery.mockReturnValue({
      data: {
        pageId: 10,
        enabled: true,
        prepareContent: true,
        maxPreparationsPerDay: 1,
        maxEstimatedCreditsPerDay: 80,
        lastOutcome: "attention",
        lastOutcomeCode: "preparation_failed",
        lastOutcomeAt: "2026-12-10T09:00:00.000Z",
        lastAutoReviewRunId: "run-failed",
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const { container } = render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.automation");

    expect(container.textContent).toContain(
      "growth.automation.outcome.attention"
    );
    expect(
      screen.getByText("growth.automation.code.preparation_failed")
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "growth.automation.openAutoReview" })
    );
    expect(apiState.setLocation).toHaveBeenCalledWith(
      "/marketplace/auto-review/run-failed"
    );
  });

  it("lets the user request a Page DNA refresh", () => {
    const mutate = vi.fn();
    apiState.refreshMutation.mockReturnValue({
      mutate,
      isPending: false,
      isError: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.page");

    fireEvent.click(screen.getByRole("button", { name: "growth.dna.refresh" }));

    expect(mutate).toHaveBeenCalledWith({ pageId: 10 });
  });

  it("shows product recommendations with user-controlled pause and exclusion actions", () => {
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: [
        {
          productId: "product-1",
          productName: "Tea maker",
          category: "Kitchen",
          brand: "Demo",
          catalogStatus: "active",
          catalogUpdatedAt: "2026-12-09T00:00:00.000Z",
          pageState: "new_to_page",
          failedProductionRunCount: 0,
          control: {
            state: "active",
            scope: "default",
            reason: null,
            snoozedUntil: null,
          },
          recommendation: "try_new_product",
          suitability: "strong_match",
          rationale: ["Category matches the Page strategy"],
          lastActivityAt: null,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const mutate = vi.fn();
    apiState.setProductControlMutation.mockReturnValue({
      mutate,
      isPending: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.products");
    selectProductTab("growth.productTabs.opportunities");

    expect(
      screen.getByText("growth.product.recommendation.try_new_product")
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "growth.product.exclude" })
    );

    expect(mutate).toHaveBeenCalledWith({
      pageId: 10,
      productId: "product-1",
      scope: "page",
      state: "excluded",
    });
  });

  it("tracks product terms and opens the matching published-post group", () => {
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: [
        {
          productId: "product-1",
          productName: "Tea maker",
          category: "Kitchen",
          brand: "Demo",
          catalogStatus: "active",
          catalogUpdatedAt: "2026-12-09T00:00:00.000Z",
          pageState: "new_to_page",
          failedProductionRunCount: 0,
          control: {
            state: "active",
            scope: "default",
            reason: null,
            snoozedUntil: null,
          },
          recommendation: "try_new_product",
          suitability: "strong_match",
          rationale: [],
          lastActivityAt: null,
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.trackedProductKeywordsQuery.mockReturnValue({
      data: {
        analyzedPublishedPostCount: 1,
        historyCapped: false,
        keywords: [
          {
            id: "tracked-1",
            keyword: "#teatime",
            normalizedKeyword: "teatime",
            kind: "hashtag",
            source: "user_entered",
            status: "active",
            createdAt: "2026-12-10T00:00:00.000Z",
            postCount: 1,
            posts: [
              {
                socialPostId: 15,
                productId: "product-1",
                providerPostId: "fb-15",
                publishedAt: "2026-12-10T00:00:00.000Z",
                caption: "Tea time with the new maker #teatime",
                contentKeywords: [],
                contentKeywordsVerified: false,
                permalinkUrl: "https://facebook.com/posts/fb-15",
                views: 120,
                likes: 4,
              },
            ],
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const save = vi.fn();
    apiState.saveTrackedProductKeywordsMutation.mockReturnValue({
      mutate: save,
      isPending: false,
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.products");
    selectProductTab("growth.productTabs.opportunities");
    fireEvent.click(
      screen.getByRole("button", { name: "growth.tracked.manage" })
    );

    expect(screen.getByText("growth.tracked.title")).toBeVisible();
    fireEvent.change(screen.getByLabelText("growth.tracked.inputLabel"), {
      target: { value: "#teatime, tea maker review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "growth.tracked.add" }));
    expect(save).toHaveBeenCalledWith({
      pageId: 10,
      productId: "product-1",
      terms: [
        { value: "#teatime", kind: "hashtag" },
        { value: "tea maker review", kind: "keyword" },
      ],
    });

    fireEvent.click(
      screen.getByRole("button", { name: "growth.tracked.viewPosts" })
    );
    expect(
      screen.getByText("Tea time with the new maker #teatime")
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "growth.tracked.openPost" })
    ).toHaveAttribute("href", "https://facebook.com/posts/fb-15");
  });

  it("shows page-wide hashtags and post counts without choosing a product", () => {
    const pageQuery = apiState.pageQuery();
    apiState.pageQuery.mockClear();
    apiState.pageQuery.mockReturnValue({
      ...pageQuery,
      data: {
        ...pageQuery.data,
        pageKeywords: {
          analyzedPublishedPostCount: 3,
          analyzedCaptionPostCount: 3,
          availableTermCount: 2,
          postsWithoutCaptionCount: 0,
          historyCapped: false,
          topHashtags: [
            { id: "hashtag:ครีมกันแดด", keyword: "#ครีมกันแดด", postCount: 2 },
          ],
          terms: [
            {
              id: "hashtag:ครีมกันแดด",
              keyword: "#ครีมกันแดด",
              normalizedKeyword: "ครีมกันแดด",
              kind: "hashtag",
              source: "caption_hashtag",
              postCount: 2,
              products: [],
              posts: [
                {
                  providerPostId: "fb-1",
                  publishedAt: "2026-12-10T00:00:00.000Z",
                  caption: "โพสต์แรก #ครีมกันแดด",
                  permalinkUrl: "https://facebook.com/posts/fb-1",
                },
              ],
              postsCapped: false,
              agePerformance: [],
              agePerformanceByContentType: [],
              csvPerformance: {
                hashtag: "ครีมกันแดด",
                postCount: 2,
                metrics: {
                  views: [
                    {
                      mean: 160,
                      median: 120,
                      minimum: 80,
                      maximum: 240,
                      sampleCount: 2,
                      eligibleCount: 2,
                      coverage: 1,
                      unit: "views",
                      period: "lifetime",
                      source: "meta_csv:Views",
                    },
                  ],
                },
                followsPer1000Views: [],
                contentTypeCohorts: [],
              },
            },
            {
              id: "keyword:ผิวแพ้ง่าย",
              keyword: "ผิวแพ้ง่าย",
              normalizedKeyword: "ผิวแพ้ง่าย",
              kind: "keyword",
              source: "verified_content_keyword",
              postCount: 1,
              products: [
                {
                  productId: "product-1",
                  productName: "Sunscreen",
                  postCount: 1,
                },
              ],
              posts: [],
              postsCapped: false,
            },
          ],
        },
      },
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.products");

    expect(screen.getByText("growth.pageKeywords.title")).toBeVisible();
    expect(screen.getAllByText("#ครีมกันแดด").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("growth.pageKeywords.csvPerformancePoint").length
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("growth.pageKeywords.posts").length).toBeGreaterThan(0);
    expect(screen.getByText("ผิวแพ้ง่าย")).toBeVisible();
    expect(screen.getByText(/Sunscreen · 1/)).toBeVisible();
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "growth.pageKeywords.viewPosts",
      })[0]!
    );
    expect(screen.getByText("โพสต์แรก #ครีมกันแดด")).toBeVisible();
    expect(apiState.trackedProductKeywordsQuery).toHaveBeenLastCalledWith(
      { pageId: 10, productId: "" },
      { enabled: false }
    );
  });

  it("shows daily actions with separate planned and ready-to-publish coverage", () => {
    const currentPlan = apiState.dailyPlanQuery();
    apiState.dailyPlanQuery.mockReturnValue({
      ...currentPlan,
      data: {
        ...currentPlan.data,
        actions: [
          apiState.planAction,
          {
            ...apiState.planAction,
            id: "legacy-filler",
            productId: null,
            productName: "Legacy filler",
            contentObjective: "product_free_growth_content",
            contentKeywords: [],
          },
        ],
      },
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    expect(screen.getByText("growth.dailyPlan.title")).toBeTruthy();
    expect(
      screen.getAllByText("growth.dailyPlan.objective.new_product_test").length
    ).toBeGreaterThan(0);
    expect(screen.getByText("growth.dailyPlan.costUnknown")).toBeTruthy();
    expect(
      screen.getByText("growth.dailyPlan.actionState.recommended")
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Legacy filler" })).toBeNull();
  });

  it("selects an Auto Review action by clicking its product in the plan row", () => {
    const secondAction = {
      ...apiState.planAction,
      id: "00000000-0000-4000-8000-000000000002",
      productId: "product-2",
      productName: "Tea kettle",
    };
    const currentPlan = apiState.dailyPlanQuery();
    apiState.dailyPlanQuery.mockReturnValue({
      ...currentPlan,
      data: {
        ...currentPlan.data,
        actions: [apiState.planAction, secondAction],
      },
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");
    fireEvent.click(screen.getByRole("button", { name: "Tea kettle" }));

    expect(apiState.autoReviewContextQuery).toHaveBeenLastCalledWith(
      {
        dailyActionId: secondAction.id,
        productId: "product-2",
      },
      { enabled: true, retry: false, staleTime: 0 }
    );
  });

  it("approves a plan day and submits only current Page keyword matches", () => {
    const mutate = vi.fn();
    apiState.approveDailyPlanDayMutation.mockReturnValue({
      mutate,
      isPending: false,
      isError: false,
    });
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: [
        {
          productId: "product-1",
          productName: "Decor lights",
          pageState: "new_to_page",
          recommendation: "try_new_product",
          suitability: "strong_match",
          matchingPageTerms: ["ตกแต่งบ้าน"],
          rationale: ["matches_page_keywords"],
          control: { state: "active" },
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");
    fireEvent.click(
      screen.getByRole("button", {
        name: /growth.dailyPlan.approveAllEligible/u,
      })
    );

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        pageId: 10,
        planId: "plan-1",
        localDate: "2026-12-10",
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      })
    );
    expect(mutate.mock.calls[0]?.[0]).not.toHaveProperty("actionIds");
  });

  it("submits multiple selected product rows for day approval", () => {
    const mutate = vi.fn();
    apiState.approveDailyPlanDayMutation.mockReturnValue({
      mutate,
      isPending: false,
      isError: false,
    });
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: ["product-1", "product-2"].map((productId, index) => ({
        productId,
        productName: index === 0 ? "Tea maker" : "Tea kettle",
        pageState: "new_to_page",
        recommendation: "try_new_product",
        suitability: "strong_match",
        matchingPageTerms: ["ชา"],
        rationale: ["matches_page_keywords"],
        control: { state: "active" },
      })),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const secondAction = {
      ...apiState.planAction,
      id: "00000000-0000-4000-8000-000000000002",
      productId: "product-2",
      productName: "Tea kettle",
    };
    apiState.dailyPlanQuery.mockReturnValue({
      data: {
        id: "plan-1",
        pageId: 10,
        pageName: "Demo Page",
        startDate: "2026-12-10",
        horizonDays: 3,
        timezone: "Asia/Bangkok",
        timezoneSource: "default",
        generatedAt: "2026-12-10T05:00:00.000Z",
        sourceFreshness: {
          analytics: "fresh",
          catalog: "unknown",
          capturedAt: "2026-12-10T05:00:00.000Z",
        },
        coverage: [],
        actions: [apiState.planAction, secondAction],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");
    const checkboxes = screen.getAllByRole("checkbox", {
      name: "growth.dailyPlan.selectForApproval",
    });
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(
      screen.getByRole("button", { name: /growth.dailyPlan.approveSelected/u })
    );
    fireEvent.click(checkboxes[1]!);
    fireEvent.click(
      screen.getByRole("button", { name: /growth.dailyPlan.approveSelected/u })
    );

    expect(mutate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        actionIds: ["00000000-0000-4000-8000-000000000001"],
      })
    );
    expect(mutate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        pageId: 10,
        planId: "plan-1",
        localDate: "2026-12-10",
        actionIds: [
          "00000000-0000-4000-8000-000000000001",
          "00000000-0000-4000-8000-000000000002",
        ],
      })
    );
  });

  it("records acceptance with the current action version", () => {
    const mutate = vi.fn();
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate,
      isPending: false,
      isError: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    fireEvent.click(
      screen.getByRole("button", { name: "growth.dailyPlan.accept" })
    );

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: "00000000-0000-4000-8000-000000000001",
        decision: "accepted",
        expectedUpdatedAt: "2026-12-10T05:00:00.000Z",
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      })
    );
  });

  it("preserves the recommended review format and character references when overriding an action", () => {
    const mutate = vi.fn();
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate,
      isPending: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    fireEvent.click(
      screen.getByRole("button", { name: "growth.dailyPlan.override" })
    );

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        decision: "overridden",
        override: expect.objectContaining({
          creativeDirection: expect.objectContaining({
            reviewFormat: "drama_tie_in",
            storyStructure: "problem_solution",
            characterReferences: ["character-123", "reference-456"],
            autoReviewContentMode: "product_review",
            autoReviewTone: "warm_honest",
          }),
        }),
      })
    );
  });

  it("prepares an editable Auto Review setup and waits for the user to create ideas", async () => {
    const openSpy = vi.spyOn(window, "open");
    const approveMutateAsync = vi.fn().mockResolvedValue({
      localDate: "2026-12-10",
      prepared: 1,
      drafts: [
        {
          actionId: "00000000-0000-4000-8000-000000000001",
          productId: "product-1",
          productName: "Tea maker",
          setupUrl:
            "/marketplace/auto-review/new/product-1?socialGrowthActionId=00000000-0000-4000-8000-000000000001",
          setupStatus: "waiting_for_ideas",
        },
      ],
      blocked: [],
    });
    allowProductForGrowth();
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
    apiState.approveDailyPlanDayMutation.mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: approveMutateAsync,
      isPending: false,
      isError: false,
    });
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    const prepareButton = screen.getByRole("button", {
      name: "growth.dailyPlan.createSelectedAutoReviewJobs",
    });
    expect(prepareButton).toHaveAttribute("aria-disabled", "true");
    expect(approveMutateAsync).not.toHaveBeenCalled();

    const itemCheckbox = screen.getByRole("checkbox", {
      name: "growth.dailyPlan.selectForApproval",
    });
    fireEvent.click(itemCheckbox);
    expect(
      screen.getByRole("button", {
        name: "growth.dailyPlan.createSelectedAutoReviewJobs",
      })
    ).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(
      screen.getByRole("button", {
        name: "growth.dailyPlan.createSelectedAutoReviewJobs",
      })
    );

    await waitFor(() => {
      expect(approveMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          pageId: 10,
          planId: "plan-1",
          localDate: "2026-12-10",
          actionIds: ["00000000-0000-4000-8000-000000000001"],
        })
      );
      expect(
        screen.getByRole("link", { name: "growth.dailyPlan.openSetup" })
      ).toHaveAttribute(
        "href",
        "/marketplace/auto-review/new/product-1?socialGrowthActionId=00000000-0000-4000-8000-000000000001"
      );
      expect(screen.getByText("growth.dailyPlan.waitingForIdeas")).toBeVisible();
    });
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("prepares a setup link for every selected item without opening tabs", async () => {
    const openSpy = vi.spyOn(window, "open");
    const actions = Array.from({ length: 5 }, (_, index) => ({
      ...apiState.planAction,
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      productId: `product-${index + 1}`,
      productName: `Tea product ${index + 1}`,
    }));
    const approveMutateAsync = vi.fn().mockResolvedValue({
      localDate: "2026-12-10",
      prepared: 5,
      drafts: actions.map(action => ({
        actionId: action.id,
        productId: action.productId,
        productName: action.productName,
        setupUrl: `/marketplace/auto-review/new/${action.productId}?socialGrowthActionId=${action.id}`,
        setupStatus: "waiting_for_ideas",
      })),
      blocked: [],
    });
    apiState.productOpportunitiesQuery.mockReturnValue({
      data: actions.map(action => ({
        productId: action.productId,
        productName: action.productName,
        pageState: "new_to_page",
        suitability: "strong_match",
        matchingPageTerms: ["tea"],
        recommendation: "try_new_product",
        rationale: ["matches_page_keywords"],
        failedProductionRunCount: 0,
        control: { state: "active" },
      })),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const dailyPlanRefetch = vi.fn(() => new Promise<never>(() => {}));
    apiState.dailyPlanQuery.mockReturnValue({
      data: {
        id: "plan-1",
        pageId: 10,
        pageName: "Demo Page",
        startDate: "2026-12-10",
        horizonDays: 3,
        timezone: "Asia/Bangkok",
        timezoneSource: "default",
        generatedAt: "2026-12-10T05:00:00.000Z",
        sourceFreshness: {
          analytics: "fresh",
          catalog: "unknown",
          capturedAt: "2026-12-10T05:00:00.000Z",
        },
        coverage: [],
        actions,
      },
      isLoading: false,
      isError: false,
      refetch: dailyPlanRefetch,
    });
    const currentPageQuery = apiState.pageQuery();
    const pageRefetch = vi.fn(() => new Promise<never>(() => {}));
    apiState.pageQuery.mockReturnValue({ ...currentPageQuery, refetch: pageRefetch });
    const updateMutateAsync = vi.fn().mockRejectedValue(
      new Error("preparation should not update action state")
    );
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: updateMutateAsync,
      // A pending edit elsewhere in the plan must not disable the independent
      // setup-preparation action. Recommended actions are valid server inputs.
      isPending: true,
      isError: false,
    });
    apiState.approveDailyPlanDayMutation.mockImplementation((options: any) => ({
      mutate: vi.fn(),
      mutateAsync: async (input: unknown) => {
        const result = await approveMutateAsync(input);
        await options.onSuccess?.(result);
        return result;
      },
      // Selection and job preparation are independent from this mutation's
      // pending state. A slow day approval must not disable the row controls.
      isPending: true,
      isError: false,
    }));
    // Context is only a preview. A failed preview must not block the server's
    // authoritative preparation request or prevent creating setup links.
    apiState.autoReviewContextQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: vi.fn(),
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");
    const checkboxes = screen.getAllByRole("checkbox", {
      name: "growth.dailyPlan.selectForApproval",
    });
    expect(checkboxes).toHaveLength(5);
    expect(checkboxes.every(checkbox => checkbox.tagName === "BUTTON")).toBe(
      true
    );
    checkboxes.forEach(checkbox =>
      expect(checkbox).toHaveAttribute("aria-checked", "false")
    );
    const firstProduct = screen.getByRole("button", {
      name: "Tea product 1",
    });
    fireEvent.click(firstProduct);
    expect(checkboxes[0]).toBeChecked();
    fireEvent.click(firstProduct);
    expect(checkboxes[0]).not.toBeChecked();
    checkboxes.forEach(checkbox => fireEvent.click(checkbox));
    checkboxes.forEach(checkbox => expect(checkbox).toBeChecked());
    const prepareButton = screen.getByRole("button", {
      name: /growth\.dailyPlan\.createSelectedAutoReviewJobs/u,
    });
    expect(prepareButton).toBeEnabled();
    fireEvent.click(prepareButton);

    await waitFor(() => {
      expect(approveMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ actionIds: actions.map(action => action.id) })
      );
      expect(
        screen.getAllByRole("link", { name: "growth.dailyPlan.openSetup" })
      ).toHaveLength(5);
    });
    expect(dailyPlanRefetch).toHaveBeenCalledOnce();
    expect(pageRefetch).toHaveBeenCalledOnce();
    expect(prepareButton).toBeEnabled();
    expect(updateMutateAsync).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("reports a failed setup preparation request without opening a tab", async () => {
    const openSpy = vi.spyOn(window, "open");
    const approveMutateAsync = vi
      .fn()
      .mockRejectedValue(new Error("request failed"));
    allowProductForGrowth();
    apiState.updateDailyActionMutation.mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: vi.fn().mockResolvedValue({}),
      isPending: false,
      isError: false,
    });
    apiState.approveDailyPlanDayMutation.mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: approveMutateAsync,
      isPending: false,
      isError: false,
    });

    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");
    const checkbox = screen.getByRole("checkbox", {
      name: "growth.dailyPlan.selectForApproval",
    });
    fireEvent.click(checkbox);
    const prepareButton = screen.getByRole("button", {
      name: /growth\.dailyPlan\.createSelectedAutoReviewJobs/u,
    });
    expect(prepareButton).toBeEnabled();
    fireEvent.click(prepareButton);

    await waitFor(() => {
      expect(approveMutateAsync).toHaveBeenCalledTimes(1);
      expect(prepareButton).toBeEnabled();
    });
    expect(checkbox).toBeChecked();
    expect(
      screen.queryByRole("link", { name: "growth.dailyPlan.openSetup" })
    ).not.toBeInTheDocument();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("shows the prepared setup link from persisted action state after reload", () => {
    apiState.planAction.autoReviewSetupPrepared = true;
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    expect(
      screen.getByRole("link", { name: "growth.dailyPlan.openSetup" })
    ).toHaveAttribute(
      "href",
      "/marketplace/auto-review/new/product-1?socialGrowthActionId=00000000-0000-4000-8000-000000000001"
    );
    expect(screen.getByText("growth.dailyPlan.waitingForIdeas")).toBeVisible();
  });

  it("opens linked Auto Review jobs and Social Publishing from an existing action", () => {
    apiState.planAction.state = "accepted";
    apiState.planAction.sourceRefs = [
      {
        sourceType: "auto_review_run",
        sourceId: "run-linked-1",
        workerJobId: "worker-1",
      },
      { sourceType: "social_post", sourceId: "post-linked-1" },
    ];
    render(<SocialGrowth />);
    selectGrowthTab("growth.tabs.plan");

    fireEvent.click(
      screen.getByRole("button", {
        name: "growth.dailyPlan.openExistingAutoReview",
      })
    );
    expect(apiState.setLocation).toHaveBeenCalledWith(
      "/marketplace/auto-review/run-linked-1"
    );

    const publishingLink = screen.getByRole("link", {
      name: "growth.dailyPlan.openPublishing",
    });
    expect(publishingLink).toHaveAttribute("href", "/social/publishing");
  });
});
