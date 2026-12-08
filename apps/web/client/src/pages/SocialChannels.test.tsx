import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SocialChannels from "./SocialChannels";

const {
  mockGetConnectionStatusQuery,
  mockGetAuthUrlQuery,
  mockGetThreadsAuthUrlQuery,
  mockGetThreadsConnectionStatusQuery,
  mockListMetaAppsQuery,
  mockUseUtils,
  mockUseMutation,
  mockSaveMetaAppMutation,
  mockListAutoReviewSeries,
} = vi.hoisted(() => ({
  mockGetConnectionStatusQuery: vi.fn(),
  mockGetAuthUrlQuery: vi.fn(),
  mockGetThreadsAuthUrlQuery: vi.fn(),
  mockGetThreadsConnectionStatusQuery: vi.fn(),
  mockListMetaAppsQuery: vi.fn(),
  mockUseUtils: vi.fn(),
  mockUseMutation: vi.fn(),
  mockSaveMetaAppMutation: vi.fn(),
  mockListAutoReviewSeries: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mockUseUtils,
    metaChannels: {
      listMetaApps: { useQuery: mockListMetaAppsQuery },
      saveMetaApp: { useMutation: mockSaveMetaAppMutation },
      getConnectionStatus: {
        useQuery: mockGetConnectionStatusQuery,
      },
      getAuthUrl: {
        useQuery: mockGetAuthUrlQuery,
      },
      getThreadsAuthUrl: {
        useQuery: mockGetThreadsAuthUrlQuery,
      },
      getThreadsConnectionStatus: {
        useQuery: mockGetThreadsConnectionStatusQuery,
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
    sessionStorage.clear();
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
    mockGetThreadsAuthUrlQuery.mockReturnValue({
      refetch: vi.fn().mockResolvedValue({ data: { authorization_url: "https://www.threads.net/oauth" } }),
      isFetching: false,
    });
    mockGetThreadsConnectionStatusQuery.mockReturnValue({
      data: { status: "not_connected", accounts: [] },
      isLoading: false,
    });
    mockListMetaAppsQuery.mockReturnValue({
      data: { apps: [{
        id: "meta-app-1",
        label: "Brand A",
        appId: "123456",
        loginConfigId: "login-config-a",
        graphApiVersion: "v25.0",
        redirectUri: "https://app.example.test/auth/callback/meta",
        webhookCallbackUrl: "https://app.example.test/api/webhooks/meta/meta-app-1",
      }], canConnectWithPlatformApp: true },
      isLoading: false,
    });
    mockSaveMetaAppMutation.mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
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

  it("keeps the selected Meta App separate and starts OAuth with that profile", async () => {
    const refetch = vi.fn().mockResolvedValue({
      data: { authorization_url: "https://www.facebook.com/v25.0/dialog/oauth?client_id=123456" },
    });
    mockGetAuthUrlQuery.mockReturnValue({ refetch, isFetching: false });
    mockListMetaAppsQuery.mockReturnValue({
      data: { apps: [{
        id: "meta-app-1",
        label: "Brand A",
        appId: "123456",
        loginConfigId: "login-config-a",
        graphApiVersion: "v25.0",
        redirectUri: "https://app.example.test/auth/callback/meta",
        webhookCallbackUrl: "https://app.example.test/api/webhooks/meta/meta-app-1",
      }], canConnectWithPlatformApp: false },
      isLoading: false,
    });
    mockGetConnectionStatusQuery.mockReturnValue({
      data: { status: "not_connected" },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
      isFetching: false,
    });

    render(<SocialChannels />);

    expect(await screen.findByText("Choose a Meta App for Pages")).toBeInTheDocument();
    expect(mockGetConnectionStatusQuery).toHaveBeenLastCalledWith(
      { metaAppConfigId: "meta-app-1" },
      expect.any(Object),
    );
    fireEvent.click(screen.getAllByRole("button", { name: /connect meta/i })[0]);
    await screen.findByText("Choose a Meta App for Pages");
    expect(mockGetAuthUrlQuery).toHaveBeenCalledWith(
      { metaAppConfigId: "meta-app-1" },
      expect.objectContaining({ enabled: false }),
    );
    expect(sessionStorage.getItem("socialChannels.metaAppConfigId")).toBe("meta-app-1");
  });

  it("shows the Meta authorization error when the authorization URL cannot be loaded", async () => {
    const refetch = vi.fn().mockResolvedValue({
      data: undefined,
      error: new Error("Meta app credentials are unavailable"),
    });
    mockGetAuthUrlQuery.mockReturnValue({ refetch, isFetching: false });
    mockListMetaAppsQuery.mockReturnValue({
      data: { apps: [{
        id: "meta-app-1",
        label: "Brand A",
        appId: "123456",
        loginConfigId: "",
        graphApiVersion: "v25.0",
        redirectUri: "https://app.example.test/auth/callback/meta",
        webhookCallbackUrl: "https://app.example.test/api/webhooks/meta/meta-app-1",
      }], canConnectWithPlatformApp: false },
      isLoading: false,
    });
    mockGetConnectionStatusQuery.mockReturnValue({
      data: { status: "not_connected" },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
      isFetching: false,
    });

    render(<SocialChannels />);

    fireEvent.click((await screen.findAllByRole("button", { name: /connect meta/i }))[0]);

    expect(await screen.findByText("Could not load the Meta authorization URL.")).toBeInTheDocument();
  });

  it("does not offer the platform Meta connection to a non-admin without an existing connection", async () => {
    mockListMetaAppsQuery.mockReturnValue({
      data: { apps: [], canConnectWithPlatformApp: false },
      isLoading: false,
    });
    mockGetConnectionStatusQuery.mockReturnValue({
      data: { status: "not_connected" },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
      isFetching: false,
    });

    render(<SocialChannels />);

    expect(await screen.findByText(/add one in Settings → Integrations before connecting/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^connect meta$/i })).not.toBeInTheDocument();
  });
});
