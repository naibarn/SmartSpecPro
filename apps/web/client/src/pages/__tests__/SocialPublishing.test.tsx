/**
 * @vitest-environment jsdom
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  mockUseUtils: vi.fn(),
  mockListPagesQuery: vi.fn(),
  mockListHistoryPagesQuery: vi.fn(),
  mockHistorySummaryQuery: vi.fn(),
  mockListCalendarPostsQuery: vi.fn(),
  mockListCalendarPagesQuery: vi.fn(),
  mockListPostsQuery: vi.fn(),
  mockCreateDraftMutation: vi.fn(),
  mockPublishNowMutation: vi.fn(),
  mockSchedulePostMutation: vi.fn(),
  mockCancelScheduledPostMutation: vi.fn(),
  mockUploadPostGetConnectionQuery: vi.fn(),
  mockUploadPostListDraftsQuery: vi.fn(),
  mockUploadPostSaveDraftMutation: vi.fn(),
  mockUploadPostDeleteDraftMutation: vi.fn(),
  mockUploadPostPublishNowMutation: vi.fn(),
  mockUploadPostScheduleMutation: vi.fn(),
  mockListComplianceMediaScansQuery: vi.fn(),
  mockRequestComplianceMediaScansMutation: vi.fn(),
  mockListComplianceProductsQuery: vi.fn(),
  mockGetComplianceProductProfileQuery: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: mocks.mockUseUtils,
    socialPublishing: {
      listPages: { useQuery: mocks.mockListPagesQuery },
      listHistoryPages: { useQuery: mocks.mockListHistoryPagesQuery },
      historySummary: { useQuery: mocks.mockHistorySummaryQuery },
      listPosts: { useInfiniteQuery: mocks.mockListPostsQuery },
      listCalendarPosts: { useQuery: mocks.mockListCalendarPostsQuery },
      listCalendarPages: { useQuery: mocks.mockListCalendarPagesQuery },
      createDraft: { useMutation: mocks.mockCreateDraftMutation },
      publishNow: { useMutation: mocks.mockPublishNowMutation },
      schedulePost: { useMutation: mocks.mockSchedulePostMutation },
      cancelScheduledPost: { useMutation: mocks.mockCancelScheduledPostMutation },
    },
    uploadPost: {
      getConnection: { useQuery: mocks.mockUploadPostGetConnectionQuery },
      listDrafts: { useQuery: mocks.mockUploadPostListDraftsQuery },
      saveDraft: { useMutation: mocks.mockUploadPostSaveDraftMutation },
      deleteDraft: { useMutation: mocks.mockUploadPostDeleteDraftMutation },
      publishNow: { useMutation: mocks.mockUploadPostPublishNowMutation },
      schedulePost: { useMutation: mocks.mockUploadPostScheduleMutation },
    },
    marketplaceCapture: {
      searchComplianceProductOptions: { useInfiniteQuery: mocks.mockListComplianceProductsQuery },
      getProductComplianceProfile: { useQuery: mocks.mockGetComplianceProductProfileQuery },
      listComplianceMediaScans: { useQuery: mocks.mockListComplianceMediaScansQuery },
      requestComplianceMediaScans: { useMutation: mocks.mockRequestComplianceMediaScansMutation },
    },
  },
}));

vi.mock("@astryxdesign/core/AspectRatio", () => ({
  AspectRatio: ({ children, fit, ratio }: any) => <div data-testid="calendar-preview-aspect-ratio" data-fit={fit} data-ratio={ratio}>{children}</div>,
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

import SocialPublishing from "../SocialPublishing";
import { resolvePreviewAspectRatio } from "@/components/social/SocialContentPlanner";

const pages = [
  { id: 7, label: "Main Page", status: "active", provider: "meta", pageName: "Main Page", pageCategory: "Business", providerPageId: "page-7", publishingReady: true, publishingIssueCode: "ready", publishingIssue: null },
  { id: 8, label: "Support Page", status: "active", provider: "meta", pageName: "Support Page", pageCategory: "Support", providerPageId: "page-8", publishingReady: true, publishingIssueCode: "ready", publishingIssue: null },
];

const calendarPages = [
  ...pages,
  { id: 9, label: "Quiet Page", status: "inactive", provider: "meta", pageName: "Quiet Page", pageCategory: null, providerPageId: "page-9", publishingReady: false, publishingIssueCode: "inactive", publishingIssue: null },
];

const posts = [
  {
    id: 44,
    pageId: 7,
    pageName: "Main Page",
    provider: "meta",
    status: "scheduled",
    mediaType: "other",
    source: null,
    autoReviewRunId: null,
    permalink: null,
    mediaPreviewUrl: null,
    contentText: "A scheduled announcement",
    contentLink: "https://example.com",
    mediaRefs: null,
    providerPostId: null,
    scheduledAt: "2026-03-24T12:15:00.000Z",
    publishedAt: null,
    errorMessage: null,
    createdAt: "2026-03-24T12:00:00.000Z",
    updatedAt: "2026-03-24T12:00:00.000Z",
  },
  {
    id: 45,
    pageId: 8,
    pageName: "Support Page",
    provider: "meta",
    status: "published",
    mediaType: "video",
    source: "marketplace_auto_review_reels",
    autoReviewRunId: "run-abc",
    permalink: "https://www.facebook.com/watch/123",
    mediaPreviewUrl: null,
    contentText: "Auto Review reel caption",
    contentLink: null,
    mediaRefs: null,
    providerPostId: "reel-post-123",
    scheduledAt: null,
    publishedAt: "2026-03-24T12:00:00.000Z",
    errorMessage: null,
    createdAt: "2026-03-24T12:00:00.000Z",
    updatedAt: "2026-03-24T12:00:00.000Z",
  },
];

function setup() {
  const invalidate = vi.fn();
  const refetchPages = vi.fn();
  const refetchPosts = vi.fn();
  const fetchNextPage = vi.fn();
  const fetchComplianceProductsNextPage = vi.fn();

  const createDraft = vi.fn().mockResolvedValue({ id: 91, status: "draft" });
  const publishNow = vi.fn().mockResolvedValue({ id: 91, status: "published" });
  const schedulePost = vi.fn().mockResolvedValue({ id: 91, status: "scheduled" });
  const cancelScheduledPost = vi.fn().mockResolvedValue({ id: 44, status: "draft" });
  const uploadPostPublishNow = vi.fn().mockResolvedValue({ id: 101, status: "published" });
  const uploadPostSchedule = vi.fn().mockResolvedValue({ id: 102, status: "scheduled" });
  const uploadPostSaveDraft = vi.fn().mockResolvedValue({ id: 201, platform: "facebook", updatedAt: "2026-11-30T10:05:00.000Z" });
  const uploadPostDeleteDraft = vi.fn().mockResolvedValue({ id: 8, deleted: true });
  const requestComplianceMediaScans = vi.fn().mockResolvedValue({
    scans: [{ assessmentId: "scan-1", assetId: 21, workerJobId: "job-1", status: "QUEUED", reused: false }],
    unresolvedRefCount: 0,
  });

  mocks.mockUseUtils.mockReturnValue({
    socialPublishing: {
      listPages: { invalidate },
      listPosts: { invalidate },
      historySummary: { invalidate },
    },
    uploadPost: { listDrafts: { invalidate } },
    marketplaceCapture: { listComplianceMediaScans: { invalidate } },
  });
  mocks.mockListPagesQuery.mockReturnValue({
    data: pages,
    isLoading: false,
    error: null,
    refetch: refetchPages,
  });
  mocks.mockListHistoryPagesQuery.mockReturnValue({
    data: [
      { id: 7, label: "Main Page", pageName: "Main Page" },
      { id: 8, label: "Support Page", pageName: "Support Page" },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.mockHistorySummaryQuery.mockReturnValue({
    data: {
      historyTotalCount: 12,
      statusCounts: { draft: 3, scheduled: 2, published: 6, failed: 1 },
      allTime: { videoCount: 3, imageCount: 2, total: 5 },
      allTimeByPage: [
        { pageId: 7, pageName: "Main Page", videoCount: 2, imageCount: 1, total: 3 },
        { pageId: 8, pageName: "Support Page", videoCount: 1, imageCount: 1, total: 2 },
      ],
      period: { videoCount: 2, imageCount: 1, total: 3 },
      daily: [
        {
          date: "2026-11-29",
          videoCount: 2,
          imageCount: 1,
          total: 3,
          byPage: [
            { pageId: 7, pageName: "Main Page", videoCount: 1, imageCount: 1, total: 2 },
            { pageId: 8, pageName: "Support Page", videoCount: 1, imageCount: 0, total: 1 },
          ],
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.mockListCalendarPostsQuery.mockReturnValue({
    data: [],
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.mockListCalendarPagesQuery.mockReturnValue({
    data: calendarPages,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.mockListPostsQuery.mockReturnValue({
      data: { pages: [{ items: posts, nextCursor: null, hasMore: false }] },
      isLoading: false,
      error: null,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage,
      refetch: refetchPosts,
    });
  mocks.mockCreateDraftMutation.mockReturnValue({
    mutateAsync: createDraft,
    isPending: false,
  });
  mocks.mockPublishNowMutation.mockReturnValue({
    mutateAsync: publishNow,
    isPending: false,
  });
  mocks.mockSchedulePostMutation.mockReturnValue({
    mutateAsync: schedulePost,
    isPending: false,
  });
    mocks.mockCancelScheduledPostMutation.mockReturnValue({
      mutateAsync: cancelScheduledPost,
      isPending: false,
    });
    mocks.mockUploadPostGetConnectionQuery.mockReturnValue({
      data: null,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.mockUploadPostListDraftsQuery.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });
    mocks.mockUploadPostSaveDraftMutation.mockReturnValue({
      mutateAsync: uploadPostSaveDraft,
      isPending: false,
    });
    mocks.mockUploadPostDeleteDraftMutation.mockReturnValue({
      mutateAsync: uploadPostDeleteDraft,
      isPending: false,
    });
    mocks.mockUploadPostPublishNowMutation.mockReturnValue({
      mutateAsync: uploadPostPublishNow,
      isPending: false,
    });
    mocks.mockUploadPostScheduleMutation.mockReturnValue({
      mutateAsync: uploadPostSchedule,
      isPending: false,
    });
    mocks.mockListComplianceMediaScansQuery.mockReturnValue({
      data: { scans: [], unresolvedRefCount: 0 },
      isLoading: false,
      error: null,
    });
    mocks.mockListComplianceProductsQuery.mockReturnValue({
      data: { pages: [{ items: [{ id: "product-1", productName: "Smart Bottle", brand: null, platform: "shopee", classificationStatus: "CLASSIFICATION_REQUIRED", productAuthorizationStatus: "UNVERIFIED", advertisingAuthorizationStatus: "UNVERIFIED" }], nextCursor: null }] },
      isLoading: false,
      error: null,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: fetchComplianceProductsNextPage,
    });
  mocks.mockGetComplianceProductProfileQuery.mockReturnValue({ data: undefined, isLoading: false, error: null });
    mocks.mockRequestComplianceMediaScansMutation.mockReturnValue({
      mutateAsync: requestComplianceMediaScans,
      isPending: false,
      error: null,
    });

  return {
    invalidate,
    refetchPages,
    refetchPosts,
    fetchNextPage,
    createDraft,
    publishNow,
    schedulePost,
    cancelScheduledPost,
    uploadPostPublishNow,
    uploadPostSchedule,
    uploadPostSaveDraft,
    uploadPostDeleteDraft,
    requestComplianceMediaScans,
    fetchComplianceProductsNextPage,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("SocialPublishing", () => {
  it.each([
    [1080, 1920, 9 / 16],
    [1080, 1350, 4 / 5],
    [1920, 1080, 16 / 9],
    [1080, 1080, 1],
  ])("maps %sx%s media metadata to its supported preview aspect ratio", (width, height, expected) => {
    expect(resolvePreviewAspectRatio(width, height)).toBe(expected);
  });

  it("renders the composer and selects the first page", async () => {
    render(<SocialPublishing />);

    expect(await screen.findByDisplayValue("Main Page")).toBeTruthy();
    expect(screen.getByText("Post Composer")).toBeTruthy();
    expect(screen.getByText("Post History")).toBeTruthy();
    expect(screen.getByText("Connected pages")).toBeTruthy();
  });

  it("shows scheduled image and video posts in the content planner", async () => {
    const user = userEvent.setup();
    const now = new Date();
    const scheduledAt = new Date(now);
    scheduledAt.setMinutes(0, 0, 0);
    const scheduledPosts = [
      {
        id: 301,
        gateway: "native" as const,
        channelId: "page:7",
        channelName: "Main Page",
        provider: "meta",
        status: "scheduled",
        mediaType: "image" as const,
        contentType: null,
        mediaFormat: "image" as const,
        productName: "Smart Bottle",
        mediaPreviewUrl: "https://example.com/scheduled-image.jpg",
        contentText: "Scheduled image campaign",
        contentLink: null,
        scheduledAt: scheduledAt.toISOString(),
      },
      {
        id: 302,
        gateway: "native" as const,
        channelId: "page:7",
        channelName: "Main Page",
        provider: "meta",
        status: "scheduled",
        mediaType: "video" as const,
        contentType: "product_review" as const,
        mediaFormat: "video" as const,
        productName: "Smart Bottle",
        mediaPreviewUrl: "https://example.com/scheduled-video.mp4",
        contentText: "Scheduled video review",
        contentLink: null,
        scheduledAt: new Date(scheduledAt.getTime() + 30 * 60 * 1000).toISOString(),
      },
    ];
    mocks.mockListCalendarPostsQuery.mockReturnValue({
      data: scheduledPosts,
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<SocialPublishing />);
    await user.click(screen.getByRole("tab", { name: "Content Planner" }));

    expect(screen.getByRole("button", { name: "Previous 7 days" })).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("Scheduled image campaign")).toBeTruthy();
    expect(screen.getByText("Scheduled video review")).toBeTruthy();
    const image = screen.getByRole("img", { name: "Post image preview" }) as HTMLImageElement;
    expect(image).toBeTruthy();
    const imagePreview = screen.getAllByTestId("calendar-preview-aspect-ratio")[0];
    expect(imagePreview).toHaveAttribute("data-fit", "contain");
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1080 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 1350 });
    fireEvent.load(image);
    expect(imagePreview).toHaveAttribute("data-ratio", String(4 / 5));
    expect(screen.getByText("Product review")).toBeTruthy();
    expect(screen.getAllByText("Smart Bottle")).toHaveLength(2);
    await user.click(screen.getAllByText("All pages and channels")[0]);
    expect(await screen.findByRole("option", { name: "Quiet Page" })).toBeTruthy();
    expect(screen.getAllByText("Video")).toHaveLength(2);

    await user.click(screen.getByText("Open video preview"));
    const video = await screen.findByLabelText("Scheduled video preview") as HTMLVideoElement;
    expect(video.preload).toBe("metadata");
    expect(video.autoplay).toBe(true);
    Object.defineProperty(video, "videoWidth", { configurable: true, value: 1080 });
    Object.defineProperty(video, "videoHeight", { configurable: true, value: 1920 });
    fireEvent.loadedMetadata(video);
    expect(resolvePreviewAspectRatio(video.videoWidth, video.videoHeight)).toBe(9 / 16);
    expect(mocks.mockListCalendarPostsQuery).toHaveBeenCalledWith(
      expect.objectContaining({ from: expect.any(String), to: expect.any(String) }),
      expect.objectContaining({ staleTime: 30_000 }),
    );
    const dateRange = mocks.mockListCalendarPostsQuery.mock.calls.at(-1)?.[0];
    const rangeStart = new Date(dateRange.from);
    const rangeEnd = new Date(dateRange.to);
    expect(rangeStart.getDate()).toBe(new Date().getDate());
    expect(rangeStart.getHours()).toBe(0);
    expect(rangeEnd.getTime() - rangeStart.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("shows all-time and daily Auto Review totals with per-page breakdowns", async () => {
    render(<SocialPublishing />);

    expect(await screen.findByText("Confirmed Auto Review posts")).toBeTruthy();
    expect(screen.getByText("All-time totals by page")).toBeTruthy();
    expect(screen.getByText("Daily totals by page")).toBeTruthy();
    expect(screen.getByText("2026-11-29")).toBeTruthy();
    expect(screen.getByRole("option", { name: "All pages" })).toBeTruthy();
    expect(screen.getByText(/12 post in history/)).toBeTruthy();
    expect(screen.getByText(/run-abc/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open post" }).getAttribute("href")).toBe("https://www.facebook.com/watch/123");
  });

  it("filters history and totals by page without changing the composer page", async () => {
    const user = userEvent.setup();
    render(<SocialPublishing />);

    const historyPageSelect = await screen.findByRole("combobox", { name: "History page" });
    await user.selectOptions(historyPageSelect, "8");

    expect(mocks.mockHistorySummaryQuery).toHaveBeenLastCalledWith(expect.objectContaining({ pageId: 8 }), expect.anything());
    expect(mocks.mockListPostsQuery).toHaveBeenLastCalledWith(expect.objectContaining({ pageId: 8 }), expect.anything());
    expect(screen.getByRole("combobox", { name: "Page" })).toHaveValue("7");
  });

  it("shows a readiness warning when page access is missing", async () => {
    const setupState = setup();
    mocks.mockListPagesQuery.mockReturnValue({
      data: [
        {
          id: 7,
          label: "Main Page",
          status: "active",
          provider: "meta",
          pageName: "Main Page",
          pageCategory: "Business",
          providerPageId: "page-7",
          publishingReady: false,
          publishingIssueCode: "missing_page_access",
          publishingIssue: "Facebook Page access is missing. Reconnect the Page before auto-posting.",
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<SocialPublishing />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/facebook page access is missing/i);
    expect(alert).toHaveTextContent(/reconnect the page or refresh the account access before using auto-post/i);
    expect(screen.getAllByText("Facebook Page access is missing").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /publish now/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Schedule$/i })).toBeDisabled();
    expect(setupState.publishNow).toHaveBeenCalledTimes(0);
  });

  it("publishes by creating a draft first and then sending it", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    expect(await screen.findByDisplayValue("Main Page")).toBeTruthy();
    await user.type(screen.getByPlaceholderText(/write something thoughtful/i), "Launch day update");
    await user.click(screen.getByRole("button", { name: /publish now/i }));

    expect(setupState.createDraft).toHaveBeenCalledWith({
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Launch day update",
      contentLink: null,
      mediaRefs: undefined,
    });
    expect(setupState.publishNow).toHaveBeenCalledWith({ postId: 91 });
  });

  it("saves an unpublished draft without starting a publish or schedule", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    const composer = await screen.findByPlaceholderText(/write something thoughtful/i);
    await user.type(composer, "Keep this as a draft");
    await user.click(screen.getByRole("button", { name: /save unpublished draft/i }));

    expect(setupState.createDraft).toHaveBeenCalledWith({
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Keep this as a draft",
      contentLink: null,
      mediaRefs: undefined,
    });
    expect(setupState.publishNow).not.toHaveBeenCalled();
    expect(setupState.schedulePost).not.toHaveBeenCalled();
    expect(composer).toHaveValue("Keep this as a draft");
  });

  it("attaches a selected workspace product to the social publishing draft", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    await user.type(await screen.findByPlaceholderText(/write something thoughtful/i), "Product introduction");
    await user.click(screen.getByRole("combobox", { name: "Product mentioned in this post" }));
    await user.click(await screen.findByRole("option", { name: /Smart Bottle · shopee/i }));
    await user.click(screen.getByRole("button", { name: /save unpublished draft/i }));

    expect(setupState.createDraft).toHaveBeenCalledWith({
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Product introduction",
      contentLink: null,
      mediaRefs: undefined,
      complianceProductRef: "product-1",
    });
    expect(setupState.publishNow).not.toHaveBeenCalled();
  });

  it("loads additional compliance products from the server when requested", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    mocks.mockListComplianceProductsQuery.mockReturnValue({
      data: { pages: [{ items: [{ id: "product-1", productName: "Smart Bottle", brand: null, platform: "shopee", classificationStatus: "CLASSIFICATION_REQUIRED", productAuthorizationStatus: "UNVERIFIED", advertisingAuthorizationStatus: "UNVERIFIED" }], nextCursor: "cursor-20" }] },
      isLoading: false,
      error: null,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: setupState.fetchComplianceProductsNextPage,
    });
    render(<SocialPublishing />);

    expect(await screen.findByRole("searchbox", { name: /find a saved product/i })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /load more products/i }));

    expect(setupState.fetchComplianceProductsNextPage).toHaveBeenCalledOnce();
  });

  it("searches the full saved product set on the server", async () => {
    const user = userEvent.setup();
    setup();
    render(<SocialPublishing />);

    await user.type(await screen.findByRole("searchbox", { name: /find a saved product/i }), "Bottle");

    await waitFor(() => {
      expect(mocks.mockListComplianceProductsQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ query: "Bottle", limit: 20, cursor: null }),
        expect.anything(),
      );
    });
  });

  it("requires explicit consent before requesting a media scan", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    await user.type(screen.getByPlaceholderText(/write something thoughtful/i), "Sponsored product demo");
    await user.type(screen.getByPlaceholderText(/video-1\.mp4/i), "https://cdn.example.com/owned-clip.mp4");
    const scanButton = screen.getByRole("button", { name: "Scan media" });
    expect(scanButton).toHaveAttribute("aria-disabled", "true");

    await user.click(screen.getByRole("checkbox", { name: /i consent to media analysis/i }));
    expect(scanButton).not.toHaveAttribute("aria-disabled", "true");
    await user.click(scanButton);

    expect(setupState.requestComplianceMediaScans).toHaveBeenCalledWith({
      mediaRefs: ["https://cdn.example.com/owned-clip.mp4"],
      processingConsentAccepted: true,
    });
  });

  it("keeps commercial media available as an unpublished draft while compliance is pending", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    await user.type(screen.getByPlaceholderText(/write something thoughtful/i), "Product story draft");
    await user.type(screen.getByPlaceholderText(/video-1\.mp4/i), "https://cdn.example.com/owned-clip.mp4");
    await user.click(screen.getByRole("button", { name: /save unpublished draft/i }));

    expect(setupState.createDraft).toHaveBeenCalledWith({
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Product story draft",
      contentLink: null,
      mediaRefs: ["https://cdn.example.com/owned-clip.mp4"],
    });
    expect(setupState.publishNow).not.toHaveBeenCalled();
    expect(setupState.requestComplianceMediaScans).not.toHaveBeenCalled();
  });

  it("schedules posts from the composer", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    expect(await screen.findByDisplayValue("Main Page")).toBeTruthy();
    await user.type(screen.getByPlaceholderText(/write something thoughtful/i), "Tomorrow's update");
    await user.click(screen.getByRole("button", { name: /^Schedule$/i }));

    expect(setupState.createDraft).toHaveBeenCalledWith({
      pageId: 7,
      targetPlatform: "facebook",
      contentText: "Tomorrow's update",
      contentLink: null,
      mediaRefs: undefined,
    });
    expect(setupState.schedulePost).toHaveBeenCalledWith({
      postId: 91,
      scheduledAt: expect.any(String),
    });
  });

  it("switches into the Upload-Post gateway lane", async () => {
    const user = userEvent.setup();
    setup();
    render(<SocialPublishing />);

    expect(await screen.findByDisplayValue("Main Page")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Upload-Post$/i }));

    expect(screen.getByRole("button", { name: /^Upload-Post now$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Upload-Post schedule$/i })).toBeTruthy();
    expect(screen.getByText(/choose the upload-post destination here, then save or send the content from the composer below/i)).toBeTruthy();
  });

  it("loads and updates a tenant-persisted Upload-Post draft without scheduling or publishing", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    mocks.mockUploadPostGetConnectionQuery.mockReturnValue({
      data: {
        profiles: [{ id: 55, platform: "facebook", displayName: "Brand Page", platformPageId: "page-55", status: "active" }],
        jobs: [],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.mockUploadPostListDraftsQuery.mockReturnValue({
      data: [{
        id: 8,
        profileId: 55,
        platform: "tiktok",
        contentText: "Pending compliance review",
        contentLink: "https://example.com/product",
        mediaRefs: ["https://cdn.example.com/clip.mp4"],
        complianceProductRef: "product-1",
        updatedAt: "2026-11-30T10:00:00.000Z",
      }],
      isLoading: false,
      error: null,
    });
    render(<SocialPublishing />);

    await user.click(await screen.findByRole("button", { name: /^Upload-Post$/i }));
    await user.click(screen.getByRole("button", { name: /load draft/i }));

    expect(screen.queryByRole("combobox", { name: /^Page$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Publish now$/i })).toBeNull();
    expect(screen.getByPlaceholderText(/write something thoughtful/i)).toHaveValue("Pending compliance review");
    expect(screen.getByRole("textbox", { name: /link/i })).toHaveValue("https://example.com/product");
    expect(screen.getByPlaceholderText(/video-1\.mp4/i)).toHaveValue("https://cdn.example.com/clip.mp4");
    expect(screen.getByRole("combobox", { name: /platform/i })).toHaveValue("tiktok");

    await user.click(screen.getByRole("button", { name: /save upload-post draft/i }));

    expect(setupState.uploadPostSaveDraft).toHaveBeenCalledWith({
      draftId: 8,
      expectedUpdatedAt: "2026-11-30T10:00:00.000Z",
      profileId: 55,
      platform: "tiktok",
      contentText: "Pending compliance review",
      contentLink: "https://example.com/product",
      mediaRefs: ["https://cdn.example.com/clip.mp4"],
      complianceProductRef: "product-1",
    });
    expect(setupState.uploadPostPublishNow).not.toHaveBeenCalled();
    expect(setupState.uploadPostSchedule).not.toHaveBeenCalled();
  });

  it("keeps the selected compliance product through Upload-Post publish validation", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    mocks.mockUploadPostGetConnectionQuery.mockReturnValue({
      data: {
        profiles: [{ id: 55, platform: "facebook", displayName: "Brand Page", platformPageId: "page-55", status: "active" }],
        jobs: [],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<SocialPublishing />);

    await user.click(await screen.findByRole("button", { name: /^Upload-Post$/i }));
    await user.type(await screen.findByPlaceholderText(/write something thoughtful/i), "Sponsored product update");
    await user.click(screen.getByRole("combobox", { name: "Product mentioned in this post" }));
    await user.click(await screen.findByRole("option", { name: /Smart Bottle · shopee/i }));
    await user.click(screen.getByRole("button", { name: /^Upload-Post now$/i }));

    expect(setupState.uploadPostPublishNow).toHaveBeenCalledWith(expect.objectContaining({
      metadata: { source: "manual", complianceProductRef: "product-1", isCommercial: true },
    }));
  });

  it("cancels scheduled posts from the history table", async () => {
    const user = userEvent.setup();
    const setupState = setup();
    render(<SocialPublishing />);

    await screen.findByText("A scheduled announcement");
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(setupState.cancelScheduledPost).toHaveBeenCalledWith({ postId: 44 });
  });
});
