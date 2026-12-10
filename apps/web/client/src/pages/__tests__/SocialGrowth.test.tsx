// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SocialGrowth from "../SocialGrowth";

const apiState = vi.hoisted(() => ({
  overviewQuery: vi.fn(),
  pageQuery: vi.fn(),
  refreshMutation: vi.fn(),
  saveMutation: vi.fn(),
  productOpportunitiesQuery: vi.fn(),
  keywordEvidenceQuery: vi.fn(),
  discoveriesQuery: vi.fn(),
  setProductControlMutation: vi.fn(),
  researchKeywordsMutation: vi.fn(),
  linkDiscoveryMutation: vi.fn(),
  companionHandoffMutation: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    socialGrowth: {
      overview: { useQuery: apiState.overviewQuery },
      page: { useQuery: apiState.pageQuery },
      refreshDna: { useMutation: apiState.refreshMutation },
      saveStrategy: { useMutation: apiState.saveMutation },
      productOpportunities: { useQuery: apiState.productOpportunitiesQuery },
      keywordEvidence: { useQuery: apiState.keywordEvidenceQuery },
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
    marketplaceIntelligence: {
      listKeywordDiscoveries: { useQuery: apiState.discoveriesQuery },
    },
  },
}));

vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params
        ? Object.entries(params).reduce(
            (value, [name, replacement]) =>
              value.replace(`{{${name}}}`, String(replacement)),
            key
          )
        : key,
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

describe("Social Growth page", () => {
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
          },
        },
        dna: {
          version: null,
          generatedAt: null,
          sourceDigest: "digest",
          confidence: "low",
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
            content: {
              publishedPosts: 0,
              snapshotPosts: 0,
              formatMix: {},
              topProductCategories: [],
              unknownAttributionPosts: 0,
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
    apiState.refreshMutation.mockReturnValue({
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
    apiState.keywordEvidenceQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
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
  });

  it("shows Page DNA from runtime data without turning unavailable metrics into zero", () => {
    render(<SocialGrowth />);

    expect(screen.getAllByText("Demo Page").length).toBeGreaterThan(0);
    expect(screen.getByText("growth.dna.title")).toBeTruthy();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
  });

  it("lets the user request a Page DNA refresh", () => {
    const mutate = vi.fn();
    apiState.refreshMutation.mockReturnValue({
      mutate,
      isPending: false,
      isError: false,
    });
    render(<SocialGrowth />);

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
});
