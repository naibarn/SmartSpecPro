// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SocialAnalytics from "../SocialAnalytics";

const apiState = vi.hoisted(() => ({
  pagesQuery: vi.fn(),
  dashboardQuery: vi.fn(),
  creativePerformanceQuery: vi.fn(),
  syncQuery: vi.fn(),
  syncMutation: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    socialAnalytics: {
      listPages: { useQuery: apiState.pagesQuery },
      dashboard: { useQuery: apiState.dashboardQuery },
      creativePerformance: { useQuery: apiState.creativePerformanceQuery },
      syncStatus: { useQuery: apiState.syncQuery },
      requestSync: { useMutation: apiState.syncMutation },
    },
  },
}));

vi.mock("@/i18n/useScopedTranslation", () => ({
  useScopedTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      key === "analytics.trend.pointValue" && params
        ? `${params.metric} • ${params.date}: ${params.value}`
        : key,
  }),
}));

vi.mock("@/components/social/SocialPageShell", () => ({
  SocialPageShell: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

describe("Social Analytics trend chart", () => {
  beforeEach(() => {
    apiState.pagesQuery.mockReturnValue({
      data: [
        { id: 1, label: "Test Page", canAnalyze: true, missingScopes: [] },
      ],
      isLoading: false,
      isError: false,
    });
    apiState.dashboardQuery.mockReturnValue({
      data: {
        current: {
          views: 25,
          likes: 9,
          comments: 0,
          shares: 0,
          engagements: 14,
          follows: 0,
        },
        growth: Object.fromEntries(
          [
            "views",
            "likes",
            "comments",
            "shares",
            "engagements",
            "follows",
          ].map(key => [key, { changePercent: null }])
        ),
        metricCoverage: {
          viewsDays: 2,
          likesDays: 2,
          commentPosts: 0,
          engagementDays: 2,
          followDays: 0,
          expectedDays: 2,
          posts: 0,
        },
        topPosts: [],
        daily: [
          { date: "2026-11-30", views: 20, likes: 7, engagements: 12 },
          { date: "2026-12-01", views: 5, likes: 2, engagements: 2 },
        ],
        hasData: true,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    apiState.creativePerformanceQuery.mockReturnValue({
      data: {
        dataSource: {
          scope: "published Auto Review receipts matched to Meta post IDs",
          unavailableMetrics: ["reach", "ctr"],
        },
        attribution: [
          {
            socialPostId: 8,
            runId: "run-8",
            variant: "lifestyle",
            format: "facebook_photo_post",
            hook: "problem_solution",
            metrics: { views: 40, likes: 4, comments: null, shares: 1 },
            metricCoverage: {
              available: ["views", "likes", "shares"],
              unavailable: ["comments", "reach", "ctr"],
            },
            violationFeedback: {
              platformCount: 0,
              userEvidenceCount: 1,
            },
          },
        ],
      },
      isLoading: false,
      isError: false,
    });
    apiState.syncQuery.mockReturnValue({ data: undefined });
    apiState.syncMutation.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    });
  });

  it("shows numeric scale values on the chart axis", () => {
    const { container } = render(<SocialAnalytics />);
    const chart = container.querySelector("svg[role='group']");
    expect(chart).not.toBeNull();

    const axisLabels = Array.from(chart!.querySelectorAll("text"), node =>
      node.textContent?.trim()
    );
    expect(axisLabels).toContain("20");
    expect(axisLabels).toContain("10");
    expect(axisLabels).toContain("0");
  });

  it("shows the exact date and value when a data point is hovered or focused", () => {
    const { container } = render(<SocialAnalytics />);
    const firstPoint = container.querySelector("svg[role='group'] circle");
    expect(firstPoint).not.toBeNull();

    fireEvent.mouseEnter(firstPoint!);

    expect(screen.getByRole("status")).toHaveTextContent(
      "analytics.metrics.views • 2026-11-30: 20"
    );

    const secondPoint = container.querySelectorAll(
      "svg[role='group'] circle"
    )[1];
    fireEvent.focus(secondPoint);
    expect(screen.getByRole("status")).toHaveTextContent(
      "analytics.metrics.views • 2026-12-01: 5"
    );
  });

  it("lets touch users select a chart row without hitting a small marker", () => {
    const { container } = render(<SocialAnalytics />);
    const chart = container.querySelector("svg[role='group']");
    expect(chart).not.toBeNull();
    vi.spyOn(chart!, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 720,
      bottom: 312,
      width: 720,
      height: 312,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.pointerUp(chart!, {
      clientX: 520,
      clientY: 70,
      pointerType: "touch",
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "analytics.metrics.views • 2026-12-01: 5"
    );

    fireEvent.click(chart!, { clientX: 520, clientY: 174 });
    expect(screen.getByRole("status")).toHaveTextContent(
      "analytics.metrics.likes • 2026-12-01: 2"
    );

    const firstPoint = chart!.querySelector("circle");
    fireEvent.mouseEnter(firstPoint!);
    fireEvent.mouseLeave(firstPoint!);
    expect(screen.getByRole("status")).toHaveTextContent(
      "analytics.metrics.likes • 2026-12-01: 2"
    );
  });

  it("keeps creative performance opt-in until the analyst requests it", () => {
    render(<SocialAnalytics />);

    expect(
      screen.getByRole("switch", { name: "Show creative performance" })
    ).not.toBeChecked();
    expect(apiState.creativePerformanceQuery).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ enabled: false })
    );

    fireEvent.click(
      screen.getByRole("switch", { name: "Show creative performance" })
    );
    expect(
      screen.getByRole("heading", { name: "Creative performance" })
    ).toBeInTheDocument();
    expect(screen.getByText(/User evidence reports: 1\./)).toBeInTheDocument();
    expect(apiState.creativePerformanceQuery).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({ enabled: true })
    );
  });
});
