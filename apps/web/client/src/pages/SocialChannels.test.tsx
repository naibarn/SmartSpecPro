import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SocialChannels from "./SocialChannels";

const {
  mockGetConnectionStatusQuery,
  mockGetAuthUrlQuery,
  mockUseUtils,
  mockUseMutation,
  mockListAutoReviewSeries,
} = vi.hoisted(() => ({
  mockGetConnectionStatusQuery: vi.fn(),
  mockGetAuthUrlQuery: vi.fn(),
  mockUseUtils: vi.fn(),
  mockUseMutation: vi.fn(),
  mockListAutoReviewSeries: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mockUseUtils,
    metaChannels: {
      getConnectionStatus: {
        useQuery: mockGetConnectionStatusQuery,
      },
      getAuthUrl: {
        useQuery: mockGetAuthUrlQuery,
      },
      updatePageSettings: {
        useMutation: mockUseMutation,
      },
      listAutoReviewSeries: { useQuery: mockListAutoReviewSeries },
      connectPage: {
        useMutation: mockUseMutation,
      },
      disconnectPage: {
        useMutation: mockUseMutation,
      },
    },
  },
}));

vi.mock("@astryxdesign/core/MultiSelector", () => ({
  MultiSelector: ({ label, options, value, onChange }: {
    label: string;
    options: Array<{ label: string; value: string; disabled: boolean }>;
    value: string[];
    onChange: (values: string[]) => void;
  }) => <fieldset aria-label={label}>{options.map(option => (
    <label key={option.value}>
      <input
        type="checkbox"
        disabled={option.disabled}
        checked={value.includes(option.value)}
        onChange={event => onChange(event.target.checked
          ? [...value, option.value]
          : value.filter(id => id !== option.value))}
      />
      {option.label}
    </label>
  ))}</fieldset>,
}));

describe("SocialChannels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUtils.mockReturnValue({
      metaChannels: {
        getConnectionStatus: {
          invalidate: vi.fn(),
        },
        listAutoReviewSeries: { invalidate: vi.fn() },
      },
      marketplaceAutoReviewPhotoPosts: { pagePreference: { invalidate: vi.fn() } },
    });
    mockGetAuthUrlQuery.mockReturnValue({
      refetch: vi.fn().mockResolvedValue({
        data: {
          authorization_url: "https://www.facebook.com/v25.0/dialog/oauth?client_id=test",
        },
      }),
      isFetching: false,
    });
    mockUseMutation.mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
      variables: undefined,
    });
    mockListAutoReviewSeries.mockReturnValue({
      data: [
        { id: 1, title: "Campus stories", pageId: 77 },
        { id: 2, title: "Home stories", pageId: null },
        { id: 3, title: "Cafe stories", pageId: 80 },
      ],
      isError: false,
      refetch: vi.fn(),
    });
  });

  it("saves several series on a Page and prevents taking a series from another Page", async () => {
    mockGetConnectionStatusQuery.mockReturnValue({
      data: {
        status: "connected",
        connection: {
          id: 1,
          providerUserId: "meta-user-1",
          connectionStatus: "active",
          tokenMasked: "***",
          tokenExpiresAt: null,
          pages: [
            {
              pageId: 77,
              providerPageId: "page_77",
              pageName: "Demo Page",
              pageCategory: "Business",
              status: "active",
              selectedForInbox: true,
              selectedForPublishing: true,
              selectedForModeration: false,
              aiActionMode: "draft_only",
              autoSendConfidenceThreshold: 0.95,
              tokenExpiresAt: null,
            },
          ],
        },
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
      isFetching: false,
    });

    render(<SocialChannels />);

    expect(await screen.findByText("Social Channels")).toBeInTheDocument();
    expect(screen.getByText("Connected pages")).toBeInTheDocument();
    expect(screen.getByText("Demo Page")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /connect meta/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sync webhooks/i })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Campus stories" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Cafe stories/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Home stories" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save settings" })));
    expect(mockUseMutation.mock.results[0].value.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      pageId: 77,
      autoReviewSeriesIds: [1, 2],
      expectedAutoReviewSeriesIds: [1],
    }));
  });
});
