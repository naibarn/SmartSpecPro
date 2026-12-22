import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, FileText, Megaphone, RefreshCcw, Send, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { Banner as AstryxBanner } from "@astryxdesign/core/Banner";
import { Card as AstryxCard } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";

import { trpc } from "@/lib/trpc";
import { SocialContentPlanner } from "@/components/social/SocialContentPlanner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/dashboard";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { uploadMedia, validateMediaFile } from "@/components/editor/uploadMedia";
import { SocialPageShell } from "@/components/social/SocialPageShell";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import {
  formatPublishingStatus,
  formatRelativeTime,
  formatPublishingReadiness,
  getPublishingStatusTone,
  getPublishingReadinessTone,
  mapPublishingFilterToBackendStatus,
  type SocialPublishingFilterStatus,
  type SocialPublishingPageOption,
  type SocialPublishingPostSummary,
  truncateText,
} from "@/types/social";
import type { UploadPostComposerDraft, UploadPostPlatform } from "@shared/uploadPost";

const POST_LIMIT = 50;
const DRAFT_CHARACTER_LIMIT = 2000;

type ComplianceProductOption = {
  id: string;
  productName: string;
  brand: string | null;
  affiliateUrl: string | null;
  platform: string;
  classificationStatus: string;
  productAuthorizationStatus: string;
  advertisingAuthorizationStatus: string;
};

function localDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function defaultHistoryDateRange(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now);
  from.setDate(from.getDate() - 29);
  return { from: localDateValue(from), to: localDateValue(now) };
}

function toDatetimeLocalValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function isScheduleInRange(value: string): boolean {
  const scheduledDate = new Date(value);
  if (Number.isNaN(scheduledDate.getTime())) return false;

  const now = Date.now();
  const minimum = now + 10 * 60 * 1000;
  const maximum = now + 30 * 24 * 60 * 60 * 1000;
  const timestamp = scheduledDate.getTime();
  return timestamp >= minimum && timestamp <= maximum;
}

function PublishingStatusBadge({ status }: { status: SocialPublishingPostSummary["status"] }) {
  return <Badge className={`rounded-full border px-2.5 py-1 text-xs font-medium ${getPublishingStatusTone(status)}`}>{formatPublishingStatus(status)}</Badge>;
}

export default function SocialPublishing() {
  const { t } = useScopedTranslation("social");
  const utils = trpc.useUtils();
  const [publishingTab, setPublishingTab] = useState<"composer" | "history" | "statistics" | "planner">("composer");
  const [publishGateway, setPublishGateway] = useState<"native" | "upload_post">("native");
  const [selectedPageId, setSelectedPageId] = useState<number | undefined>(undefined);
  const [targetPlatform, setTargetPlatform] = useState<"facebook" | "instagram" | "threads">("facebook");
  const [historyPageId, setHistoryPageId] = useState<number | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<SocialPublishingFilterStatus>("all");
  const [historyDateRange, setHistoryDateRange] = useState(defaultHistoryDateRange);
  const [historyTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Bangkok";
    } catch {
      return "Asia/Bangkok";
    }
  });
  const [contentText, setContentText] = useState("");
  const [contentLink, setContentLink] = useState("");
  const [complianceProductRef, setComplianceProductRef] = useState("");
  const [selectedComplianceProduct, setSelectedComplianceProduct] = useState<ComplianceProductOption | null>(null);
  const [complianceProductSearch, setComplianceProductSearch] = useState("");
  const [debouncedComplianceProductSearch, setDebouncedComplianceProductSearch] = useState("");
  const [mediaRefsText, setMediaRefsText] = useState("");
  const [mediaUploadPending, setMediaUploadPending] = useState(false);
  const [mediaScanConsentAccepted, setMediaScanConsentAccepted] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() => toDatetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)));
  const [selectedUploadPostProfileId, setSelectedUploadPostProfileId] = useState<number | undefined>(undefined);
  const [uploadPostPlatform, setUploadPostPlatform] = useState<UploadPostPlatform>("facebook");
  const [uploadPostDraftId, setUploadPostDraftId] = useState<number | undefined>(undefined);
  const [uploadPostDraftUpdatedAt, setUploadPostDraftUpdatedAt] = useState<string | undefined>(undefined);

  const pagesQuery = trpc.socialPublishing.listPages.useQuery();
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedComplianceProductSearch(complianceProductSearch.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [complianceProductSearch]);
  const complianceProductsQuery = trpc.marketplaceCapture.searchComplianceProductOptions.useInfiniteQuery(
    {
      limit: 20,
      cursor: null,
      query: debouncedComplianceProductSearch || undefined,
    },
    {
      enabled: true,
      initialCursor: null,
      getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  );
  const historyPagesQuery = trpc.socialPublishing.listHistoryPages.useQuery();
  const backendStatus = mapPublishingFilterToBackendStatus(statusFilter);
  const historyDateRangeValid = historyDateRange.from <= historyDateRange.to;

  const historySummaryQuery = trpc.socialPublishing.historySummary.useQuery({
    pageId: historyPageId,
    dateFrom: historyDateRange.from,
    dateTo: historyDateRange.to,
    timezone: historyTimezone,
  }, {
    enabled: historyDateRangeValid,
    refetchInterval: 60_000,
  });

  const scheduledStatsWindow = (() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dayAfterTomorrow = new Date(tomorrow);
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 1);
    return {
      today: localDateValue(today),
      tomorrow: localDateValue(tomorrow),
      from: today.toISOString(),
      to: dayAfterTomorrow.toISOString(),
    };
  })();
  const scheduledStatsQuery = trpc.socialPublishing.listCalendarPosts.useQuery({
    pageId: historyPageId,
    from: scheduledStatsWindow.from,
    to: scheduledStatsWindow.to,
  }, {
    enabled: publishingTab === "statistics",
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const postsQuery = trpc.socialPublishing.listPosts.useInfiniteQuery(
    {
      pageId: historyPageId,
      status: backendStatus,
      limit: POST_LIMIT,
    },
    {
      initialCursor: null,
      refetchInterval: 15_000,
      refetchIntervalInBackground: false,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );

  const createDraftMutation = trpc.socialPublishing.createDraft.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.socialPublishing.listPosts.invalidate(),
        utils.socialPublishing.historySummary.invalidate(),
      ]);
    },
    onError: (error) => {
      toast.error(error.message || t("publishing.toasts.createDraftFailed"));
    },
  });

  const publishNowMutation = trpc.socialPublishing.publishNow.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.socialPublishing.listPages.invalidate(),
        utils.socialPublishing.listHistoryPages.invalidate(),
        utils.socialPublishing.listPosts.invalidate(),
        utils.socialPublishing.historySummary.invalidate(),
      ]);
    },
    onError: (error) => {
      toast.error(error.message || t("publishing.toasts.publishFailed"));
    },
  });

  const schedulePostMutation = trpc.socialPublishing.schedulePost.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.socialPublishing.listPages.invalidate(),
        utils.socialPublishing.listHistoryPages.invalidate(),
        utils.socialPublishing.listPosts.invalidate(),
        utils.socialPublishing.historySummary.invalidate(),
      ]);
    },
    onError: (error) => {
      toast.error(error.message || t("publishing.toasts.scheduleFailed"));
    },
  });

  const cancelScheduledPostMutation = trpc.socialPublishing.cancelScheduledPost.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.socialPublishing.listPages.invalidate(),
        utils.socialPublishing.listPosts.invalidate(),
        utils.socialPublishing.historySummary.invalidate(),
      ]);
    },
    onError: (error) => {
      toast.error(error.message || t("publishing.toasts.cancelScheduledFailed"));
    },
  });

  const uploadPostConnectionQuery = trpc.uploadPost.getConnection.useQuery(undefined, {
    enabled: publishGateway === "upload_post",
    refetchInterval: publishGateway === "upload_post" ? 15_000 : false,
  });
  const uploadPostDraftsQuery = trpc.uploadPost.listDrafts.useQuery(undefined, {
    enabled: publishGateway === "upload_post",
    refetchOnWindowFocus: false,
  });
  const uploadPostSaveDraftMutation = trpc.uploadPost.saveDraft.useMutation({
    onSuccess: async (draft) => {
      setUploadPostDraftId(draft.id);
      setUploadPostDraftUpdatedAt(draft.updatedAt);
      await utils.uploadPost.listDrafts.invalidate();
      toast.success(t("publishing.uploadPost.draftSaved"));
    },
    onError: (error) => toast.error(error.message || t("publishing.uploadPost.draftSaveFailed")),
  });
  const uploadPostDeleteDraftMutation = trpc.uploadPost.deleteDraft.useMutation({
    onSuccess: async (_result, variables) => {
      if (uploadPostDraftId === variables.draftId) {
        setUploadPostDraftId(undefined);
        setUploadPostDraftUpdatedAt(undefined);
      }
      await utils.uploadPost.listDrafts.invalidate();
      toast.success(t("publishing.uploadPost.draftDeleted"));
    },
    onError: (error) => toast.error(error.message || t("publishing.uploadPost.draftDeleteFailed")),
  });
  const uploadPostPublishNowMutation = trpc.uploadPost.publishNow.useMutation({
    onSuccess: async () => {
      await uploadPostConnectionQuery.refetch();
      toast.success(t("publishing.toasts.uploadPostPublished"));
    },
    onError: (error) => toast.error(error.message || t("publishing.toasts.uploadPostPublishFailed")),
  });
  const uploadPostScheduleMutation = trpc.uploadPost.schedulePost.useMutation({
    onSuccess: async () => {
      await uploadPostConnectionQuery.refetch();
      toast.success(t("publishing.toasts.uploadPostScheduled"));
    },
    onError: (error) => toast.error(error.message || t("publishing.toasts.uploadPostScheduleFailed")),
  });

  const pages = useMemo<SocialPublishingPageOption[]>(() => pagesQuery.data ?? [], [pagesQuery.data]);
  const historyPages = historyPagesQuery.data ?? [];
  const dailyStatsDays = useMemo(() => {
    type DailyPage = {
      pageId: number;
      pageName: string;
      videoCount: number;
      imageCount: number;
      total: number;
      scheduledCount: number;
    };
    type DailyStatsDay = {
      date: string;
      videoCount: number;
      imageCount: number;
      total: number;
      scheduledCount: number;
      byPage: Map<number, DailyPage>;
    };

    const days = new Map<string, DailyStatsDay>();
    for (const day of historySummaryQuery.data?.daily ?? []) {
      days.set(day.date, {
        date: day.date,
        videoCount: day.videoCount,
        imageCount: day.imageCount,
        total: day.total,
        scheduledCount: 0,
        byPage: new Map(day.byPage.map(page => [page.pageId, { ...page, scheduledCount: 0 }] as const)),
      });
    }
    for (const date of [scheduledStatsWindow.today, scheduledStatsWindow.tomorrow]) {
      if (!days.has(date)) {
        days.set(date, { date, videoCount: 0, imageCount: 0, total: 0, scheduledCount: 0, byPage: new Map() });
      }
    }

    for (const post of scheduledStatsQuery.data ?? []) {
      if (post.gateway !== "native" || post.provider !== "meta" || !post.channelId.startsWith("page:")) continue;
      const pageId = Number(post.channelId.slice("page:".length));
      if (!Number.isInteger(pageId) || pageId <= 0) continue;
      const date = localDateValue(new Date(post.scheduledAt));
      const day = days.get(date);
      if (!day) continue;
      const page = day.byPage.get(pageId) ?? {
        pageId,
        pageName: post.channelName,
        videoCount: 0,
        imageCount: 0,
        total: 0,
        scheduledCount: 0,
      };
      page.scheduledCount += 1;
      day.scheduledCount += 1;
      day.byPage.set(pageId, page);
    }

    return Array.from(days.values())
      .sort((left, right) => right.date.localeCompare(left.date))
      .map(day => ({ ...day, byPage: Array.from(day.byPage.values()).sort((left, right) => left.pageName.localeCompare(right.pageName)) }));
  }, [historySummaryQuery.data?.daily, scheduledStatsQuery.data, scheduledStatsWindow.today, scheduledStatsWindow.tomorrow]);

  useEffect(() => {
    if (selectedPageId !== undefined) return;
    if (pages.length === 0) return;
    setSelectedPageId(pages[0]?.id);
  }, [pages, selectedPageId]);

  useEffect(() => {
    if (selectedPageId === undefined) return;
    if (pages.some((page) => page.id === selectedPageId)) return;
    setSelectedPageId(pages[0]?.id);
  }, [pages, selectedPageId]);

  useEffect(() => {
    if (publishGateway !== "upload_post") return;
    const profiles = uploadPostConnectionQuery.data?.profiles ?? [];
    if (profiles.length === 0) {
      setSelectedUploadPostProfileId(undefined);
      return;
    }
    if (!selectedUploadPostProfileId || !profiles.some((profile) => profile.id === selectedUploadPostProfileId)) {
      setSelectedUploadPostProfileId(profiles[0]?.id);
    }
  }, [publishGateway, selectedUploadPostProfileId, uploadPostConnectionQuery.data?.profiles]);

  const posts = useMemo(
    () => postsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [postsQuery.data?.pages],
  );
  const complianceProducts = useMemo(
    () => complianceProductsQuery.data?.pages.flatMap(page => page.items) ?? [],
    [complianceProductsQuery.data?.pages],
  );
  const savedComplianceProductQuery = trpc.marketplaceCapture.getProductComplianceProfile.useQuery(
    { productId: complianceProductRef },
    {
      enabled: Boolean(complianceProductRef) && complianceProductsQuery.isSuccess &&
        !complianceProducts.some(product => product.id === complianceProductRef),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  );
  useEffect(() => {
    const product = savedComplianceProductQuery.data;
    if (!product || product.product.id !== complianceProductRef) return;
    setSelectedComplianceProduct({
      id: product.product.id,
      productName: product.product.productName,
      brand: product.product.brand,
      affiliateUrl: product.product.affiliateUrl ?? null,
      platform: product.product.sourceMarketplace,
      classificationStatus: product.profile.classificationStatus,
      productAuthorizationStatus: product.profile.productAuthorizationStatus,
      advertisingAuthorizationStatus: product.profile.advertisingAuthorizationStatus,
    });
  }, [complianceProductRef, savedComplianceProductQuery.data]);
  const selectedComplianceProductOption = complianceProducts.find(product => product.id === complianceProductRef)
    ?? (selectedComplianceProduct?.id === complianceProductRef ? selectedComplianceProduct : null);
  const complianceProductOptions = selectedComplianceProductOption && !complianceProducts.some(product => product.id === selectedComplianceProductOption.id)
    ? [selectedComplianceProductOption, ...complianceProducts]
    : complianceProducts;
  const selectedPage = pages.find((page) => page.id === selectedPageId) ?? null;
  const selectedHistoryPage = historyPages.find((page) => page.id === historyPageId) ?? null;
  const mediaRefs = useMemo(
    () => mediaRefsText
      .split(/[\n,]/)
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
    [mediaRefsText],
  );
  useEffect(() => {
    if (targetPlatform === "instagram" && !selectedPage?.instagramBusinessAccountId) {
      setTargetPlatform("facebook");
    }
  }, [selectedPage?.instagramBusinessAccountId, targetPlatform]);
  const mediaRefLimitExceeded = mediaRefs.length > 10 || mediaRefs.some(ref => ref.length > 2048);
  const complianceMediaScansQuery = trpc.marketplaceCapture.listComplianceMediaScans.useQuery({ mediaRefs }, {
    enabled: mediaRefs.length > 0 && !mediaRefLimitExceeded,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => query.state.data?.scans.some(scan => scan.status === "QUEUED" || scan.status === "RUNNING") ? 3_000 : false,
  });
  const requestComplianceMediaScansMutation = trpc.marketplaceCapture.requestComplianceMediaScans.useMutation({
    onSuccess: async () => {
      setMediaScanConsentAccepted(false);
      await utils.marketplaceCapture.listComplianceMediaScans.invalidate();
      toast.success(t("publishing.compliance.scanStarted"));
    },
    onError: (error) => toast.error(error.message || t("publishing.compliance.scanFailed")),
  });
  useEffect(() => {
    setMediaScanConsentAccepted(false);
  }, [mediaRefsText]);
  const mediaScanRows = complianceMediaScansQuery.data?.scans ?? [];
  const mediaScanActive = mediaScanRows.some(scan => scan.status === "QUEUED" || scan.status === "RUNNING");
  const mediaScanIncomplete = mediaScanRows.some(scan => scan.status === "INCOMPLETE" || scan.status === "FAILED");
  const mediaScanComplete = mediaScanRows.length > 0 && mediaScanRows.every(scan => scan.status === "COMPLETE");
  const mediaScanUnresolvedCount = complianceMediaScansQuery.data?.unresolvedRefCount ?? 0;
  const mediaScanBanner = !mediaRefs.length
    ? { status: "info" as const, title: t("publishing.compliance.noMediaTitle"), description: t("publishing.compliance.noMediaDescription") }
    : mediaRefLimitExceeded
      ? { status: "warning" as const, title: t("publishing.compliance.tooManyMediaTitle"), description: t("publishing.compliance.tooManyMediaDescription") }
    : requestComplianceMediaScansMutation.error
      ? { status: "warning" as const, title: t("publishing.compliance.scanFailed"), description: requestComplianceMediaScansMutation.error.message }
      : complianceMediaScansQuery.error
        ? { status: "warning" as const, title: t("publishing.compliance.statusUnavailable"), description: t("publishing.compliance.statusUnavailableDescription") }
        : complianceMediaScansQuery.isLoading
          ? { status: "info" as const, title: t("publishing.compliance.statusLoading"), description: t("publishing.compliance.statusLoadingDescription") }
          : mediaScanUnresolvedCount > 0
            ? { status: "warning" as const, title: t("publishing.compliance.unownedMediaTitle"), description: t("publishing.compliance.unownedMediaDescription", { count: mediaScanUnresolvedCount }) }
            : mediaScanActive
              ? { status: "info" as const, title: t("publishing.compliance.scanRunningTitle"), description: t("publishing.compliance.scanRunningDescription") }
              : mediaScanIncomplete
                ? { status: "warning" as const, title: t("publishing.compliance.scanIncompleteTitle"), description: t("publishing.compliance.scanIncompleteDescription") }
                : mediaScanComplete
                  ? { status: "info" as const, title: t("publishing.compliance.scanCompleteTitle"), description: t("publishing.compliance.scanCompleteDescription", { count: mediaScanRows.reduce((sum, scan) => sum + scan.candidates.length, 0) }) }
                  : { status: "info" as const, title: t("publishing.compliance.scanNeededTitle"), description: t("publishing.compliance.scanNeededDescription") };
  const requiresMediaRefs = publishGateway === "native" && (selectedPage?.provider === "tiktok" || selectedPage?.provider === "youtube" || (selectedPage?.provider === "meta" && targetPlatform === "instagram"));
  const selectedPageReady = selectedPage ? selectedPage.publishingReady !== false : false;
  const selectedPageReadyLabel = selectedPageReady ? t("publishing.readyToPublish") : t("publishing.actionRequired");
  const selectedPageIssue = selectedPage?.publishingIssue ?? null;
  const selectedPageIssueTitle = selectedPage?.publishingIssueCode === "missing_page_access"
    ? t("publishing.issues.missingPageAccess")
    : selectedPage?.publishingIssueCode === "expired_page_access"
      ? t("publishing.issues.expiredPageAccess")
      : selectedPage?.publishingIssueCode === "missing_provider_access"
        ? t("publishing.issues.missingProviderAccess")
        : selectedPage?.publishingIssueCode === "expired_provider_access"
          ? t("publishing.issues.expiredProviderAccess")
          : selectedPage?.publishingIssueCode === "publishing_disabled"
            ? t("publishing.issues.publishingDisabled")
            : selectedPage?.publishingIssueCode === "page_inactive"
              ? t("publishing.issues.pageInactive")
              : t("publishing.issues.notReady");

  const statusCounts = historySummaryQuery.data?.statusCounts;
  const draftCount = statusCounts?.draft ?? 0;
  const scheduledCount = statusCounts?.scheduled ?? 0;
  const publishedCount = statusCounts?.published ?? 0;
  const failedCount = statusCounts?.failed ?? 0;
  const publishingStats = [
    { label: t("publishing.status.draft"), value: draftCount, color: "bg-slate-500" },
    { label: t("publishing.status.scheduled"), value: scheduledCount, color: "bg-amber-500" },
    { label: t("publishing.status.publishing"), value: statusCounts?.publishing ?? 0, color: "bg-cyan-500" },
    { label: t("publishing.status.reconciling"), value: statusCounts?.reconciling ?? 0, color: "bg-indigo-500" },
    { label: t("publishing.status.needsAction"), value: statusCounts?.needs_action ?? 0, color: "bg-orange-500" },
    { label: t("publishing.status.manualHandoff"), value: statusCounts?.manual_handoff ?? 0, color: "bg-violet-500" },
    { label: t("publishing.status.published"), value: publishedCount, color: "bg-emerald-500" },
    { label: t("publishing.status.failed"), value: failedCount, color: "bg-rose-500" },
  ];
  const publishingMax = Math.max(...publishingStats.map((stat) => stat.value), 1);
  const hero = (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl border border-cyan-200 bg-cyan-50/80 p-4 xl:col-span-2">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/90 text-cyan-600 shadow-sm shadow-cyan-200/60">
            <Megaphone className="h-5 w-5" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700">
            {t("publishing.eyebrow")}
          </p>
        </div>
        <p className="mt-2 text-2xl font-semibold text-slate-900">
          {t("publishing.postsInHistory", { count: historySummaryQuery.data?.historyTotalCount ?? 0 })}
        </p>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          {t("publishing.heroDescription")}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge className="rounded-full bg-white/80 text-slate-700 hover:bg-white/80">
            {selectedHistoryPage?.label ?? t("publishing.history.allPages")}
          </Badge>
          <Badge className="rounded-full bg-white/80 text-slate-700 hover:bg-white/80">
            {t("publishing.draftLimit", { count: DRAFT_CHARACTER_LIMIT })}
          </Badge>
        </div>
        <div className="mt-4 flex items-center gap-2">
          {[
            { label: t("publishing.flow.draft"), icon: FileText, tone: "text-slate-600" },
            { label: t("publishing.flow.publish"), icon: Send, tone: "text-cyan-700" },
            { label: t("publishing.flow.schedule"), icon: CalendarDays, tone: "text-amber-700" },
          ].map((step, index) => (
            <div
              key={step.label}
              className="flex flex-1 items-center gap-2 rounded-2xl bg-white/80 px-3 py-2 text-xs font-medium text-slate-600"
            >
              <step.icon className={`h-4 w-4 ${step.tone}`} />
              <span>{index + 1}</span>
              <span>{step.label}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-2">
          {publishingStats.map((stat) => (
            <div key={stat.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{stat.label}</span>
                <span>{stat.value}</span>
              </div>
              <div className="h-2 rounded-full bg-white/90">
                <div
                  className={`h-2 rounded-full ${stat.color}`}
                  style={{ width: `${Math.max((stat.value / publishingMax) * 100, stat.value > 0 ? 22 : 8)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("publishing.metrics.drafts")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{draftCount}</p>
        <p className="mt-2 text-sm text-slate-500">{t("publishing.metrics.draftsDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-slate-700">
          <FileText className="h-4 w-4" />
          {t("publishing.metrics.composerQueue")}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("publishing.metrics.scheduled")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{scheduledCount}</p>
        <p className="mt-2 text-sm text-slate-500">{t("publishing.metrics.scheduledDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-amber-700">
          <CalendarDays className="h-4 w-4" />
          {t("publishing.metrics.calendarLane")}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("publishing.metrics.publishedFailed")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">
          {publishedCount}
          <span className="text-slate-400"> / {failedCount}</span>
        </p>
        <p className="mt-2 text-sm text-slate-500">{t("publishing.metrics.publishedFailedDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-emerald-700">
          <Send className="h-4 w-4" />
          {t("publishing.metrics.liveFeed")}
        </div>
      </div>
    </div>
  );
  const contentLength = contentText.trim().length;
  const facebookMediaOnlyPost = publishGateway === "native" && selectedPage?.provider === "meta" && targetPlatform === "facebook" && mediaRefs.length > 0;
  const hasRequiredComposerContent = requiresMediaRefs ? mediaRefs.length > 0 : contentLength > 0 || facebookMediaOnlyPost;
  const isPublishing = publishNowMutation.isPending || createDraftMutation.isPending;
  const isScheduling = schedulePostMutation.isPending || createDraftMutation.isPending;
  const isBusy = isPublishing || isScheduling || cancelScheduledPostMutation.isPending || mediaUploadPending;
  const canAutoPublish = hasRequiredComposerContent && selectedPageReady;

  const resetComposer = () => {
    setContentText("");
    setTargetPlatform("facebook");
    setContentLink("");
    setComplianceProductRef("");
    setSelectedComplianceProduct(null);
    setComplianceProductSearch("");
    setMediaRefsText("");
    setScheduledAt(toDatetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)));
    setUploadPostDraftId(undefined);
    setUploadPostDraftUpdatedAt(undefined);
  };

  const handleMediaFiles = async (files: FileList | File[]) => {
    const selectedFiles = Array.from(files);
    if (selectedFiles.length === 0) return;
    setMediaUploadPending(true);
    let uploadedCount = 0;
    try {
      for (const file of selectedFiles) {
        if (mediaRefs.length + uploadedCount >= 10) {
          toast.error(t("publishing.composer.mediaLimitReached"));
          break;
        }
        const fileKind = file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name) ? "video" : "image";
        const validationError = validateMediaFile(file, fileKind);
        if (validationError || file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
          toast.error(t("publishing.composer.mediaUploadInvalid", { fileName: file.name }));
          continue;
        }
        try {
          const uploaded = await uploadMedia(file, {
            visibility: "private",
            metadata: { source: "social_publishing_post" },
          });
          setMediaRefsText(current => {
            const refs = current.split(/[\n,]/).map(value => value.trim()).filter(Boolean);
            return [...refs, uploaded.sourceUrl].join("\n");
          });
          uploadedCount += 1;
        } catch (error) {
          toast.error(error instanceof Error ? error.message : t("publishing.composer.mediaUploadFailed", { fileName: file.name }));
        }
      }
      if (uploadedCount > 0) {
        toast.success(t("publishing.composer.mediaUploadComplete", { count: uploadedCount }));
      }
    } finally {
      setMediaUploadPending(false);
    }
  };

  const createDraft = async () => {
    if (!selectedPageId) {
      throw new Error(t("publishing.errors.choosePageFirst"));
    }
    return createDraftMutation.mutateAsync({
      pageId: selectedPageId,
      targetPlatform: publishGateway === "native" ? targetPlatform : "facebook",
      contentText: contentText.trim() || null,
      contentLink: contentLink.trim() ? contentLink.trim() : null,
      mediaRefs: mediaRefs.length > 0 ? mediaRefs : undefined,
      ...(complianceProductRef ? { complianceProductRef } : {}),
    });
  };

  const handlePublishNow = async () => {
    const facebookVideoRefs = mediaRefs.filter(reference => {
      try {
        return /\.(mp4|mov|m4v|webm)$/i.test(new URL(reference).pathname);
      } catch {
        return false;
      }
    });
    if (publishGateway === "native" && selectedPage?.provider === "meta" && targetPlatform === "facebook" && facebookVideoRefs.length > 0 && mediaRefs.length > 1) {
      toast.error(t("publishing.composer.facebookMediaMixUnsupported"));
      return;
    }
    if (!hasRequiredComposerContent) {
      toast.error(requiresMediaRefs ? t("publishing.errors.addMediaFirst") : t("publishing.errors.addContentFirst"));
      return;
    }
    try {
      const draft = await createDraft();
      await publishNowMutation.mutateAsync({ postId: draft.id });
      resetComposer();
      toast.success(t("publishing.toasts.postPublished"));
    } catch {
      // handled by individual mutations
    }
  };

  const handleSaveUnpublishedDraft = async () => {
    if (!hasRequiredComposerContent) {
      toast.error(requiresMediaRefs ? t("publishing.errors.addMediaFirst") : t("publishing.errors.addContentFirst"));
      return;
    }
    if (!selectedPageId) {
      toast.error(t("publishing.errors.choosePageFirst"));
      return;
    }
    try {
      await createDraft();
      toast.success(t("publishing.toasts.draftSaved"));
    } catch {
      // Keep the content in the composer so the user can retry.
    }
  };

  const handleSchedule = async () => {
    const facebookVideoRefs = mediaRefs.filter(reference => {
      try {
        return /\.(mp4|mov|m4v|webm)$/i.test(new URL(reference).pathname);
      } catch {
        return false;
      }
    });
    if (publishGateway === "native" && selectedPage?.provider === "meta" && targetPlatform === "facebook" && facebookVideoRefs.length > 0 && mediaRefs.length > 1) {
      toast.error(t("publishing.composer.facebookMediaMixUnsupported"));
      return;
    }
    if (selectedPage?.provider === "tiktok") {
      toast.error(t("publishing.errors.tiktokNoSchedule"));
      return;
    }
    if (!hasRequiredComposerContent) {
      toast.error(requiresMediaRefs ? t("publishing.errors.addMediaFirst") : t("publishing.errors.addContentFirst"));
      return;
    }
    if (!isScheduleInRange(scheduledAt)) {
      toast.error(t("publishing.errors.scheduleRange"));
      return;
    }

    try {
      const draft = await createDraft();
      await schedulePostMutation.mutateAsync({
        postId: draft.id,
        scheduledAt: new Date(scheduledAt).toISOString(),
      });
      resetComposer();
      toast.success(t("publishing.toasts.postScheduled"));
    } catch {
      // handled by individual mutations
    }
  };

  const handleCancel = async (postId: number) => {
    await cancelScheduledPostMutation.mutateAsync({ postId });
  };

  const uploadPostProfiles = uploadPostConnectionQuery.data?.profiles ?? [];
  const uploadPostJobs = uploadPostConnectionQuery.data?.jobs ?? [];
  const uploadPostDrafts = uploadPostDraftsQuery.data ?? [];
  const uploadPostSelectedProfile = uploadPostProfiles.find((profile) => profile.id === selectedUploadPostProfileId) ?? uploadPostProfiles[0] ?? null;
  const uploadPostHasContent = contentText.trim().length > 0 || contentLink.trim().length > 0 || mediaRefs.length > 0;
  const uploadPostCanSchedule = isScheduleInRange(scheduledAt);
  const uploadPostBusy = mediaUploadPending || uploadPostSaveDraftMutation.isPending || uploadPostPublishNowMutation.isPending || uploadPostScheduleMutation.isPending;

  const handleUploadPostSaveDraft = async () => {
    if (!uploadPostHasContent) {
      toast.error(t("publishing.errors.addContentOrMediaFirst"));
      return;
    }
    try {
      await uploadPostSaveDraftMutation.mutateAsync({
        draftId: uploadPostDraftId,
        expectedUpdatedAt: uploadPostDraftUpdatedAt,
        profileId: uploadPostSelectedProfile?.id ?? null,
        platform: uploadPostPlatform,
        contentText: contentText.trim() || null,
        contentLink: contentLink.trim() || null,
        mediaRefs: mediaRefs.length > 0 ? mediaRefs : null,
        complianceProductRef: complianceProductRef || null,
      });
    } catch {
      // Preserve the current editor contents so the user can retry.
    }
  };

  const handleLoadUploadPostDraft = (draft: UploadPostComposerDraft) => {
    setUploadPostDraftId(draft.id);
    setUploadPostDraftUpdatedAt(draft.updatedAt);
    setSelectedUploadPostProfileId(draft.profileId ?? undefined);
    setUploadPostPlatform(draft.platform);
    setContentText(draft.contentText ?? "");
    setContentLink(draft.contentLink ?? "");
    setMediaRefsText((draft.mediaRefs ?? []).join("\n"));
    setComplianceProductRef(draft.complianceProductRef ?? "");
    setSelectedComplianceProduct(complianceProducts.find(product => product.id === draft.complianceProductRef) ?? null);
    toast.success(t("publishing.uploadPost.draftLoaded"));
  };

  const handleDeleteUploadPostDraft = async (draftId: number) => {
    if (!window.confirm(t("publishing.uploadPost.confirmDeleteDraft"))) return;
    try {
      await uploadPostDeleteDraftMutation.mutateAsync({ draftId });
    } catch {
      // The list remains intact if the delete does not complete.
    }
  };

  const handleStartNewUploadPostDraft = () => {
    setUploadPostDraftId(undefined);
    setUploadPostDraftUpdatedAt(undefined);
    setComplianceProductRef("");
    setSelectedComplianceProduct(null);
  };

  const handleUploadPostPublishNow = async () => {
    if (!uploadPostSelectedProfile) {
      toast.error(t("publishing.errors.selectUploadPostProfile"));
      return;
    }
    if (!uploadPostHasContent) {
      toast.error(t("publishing.errors.addContentOrMediaFirst"));
      return;
    }

    try {
      await uploadPostPublishNowMutation.mutateAsync({
        profileId: uploadPostSelectedProfile.id,
        platform: uploadPostPlatform,
        contentText: contentText.trim() || null,
        contentLink: contentLink.trim() ? contentLink.trim() : null,
        mediaRefs: mediaRefs.length > 0 ? mediaRefs : null,
        metadata: {
          source: "manual",
          ...(complianceProductRef ? { complianceProductRef, isCommercial: true } : {}),
        },
      });
      resetComposer();
    } catch {
      // handled by mutation
    }
  };

  const handleUploadPostSchedule = async () => {
    if (!uploadPostSelectedProfile) {
      toast.error(t("publishing.errors.selectUploadPostProfile"));
      return;
    }
    if (!uploadPostHasContent) {
      toast.error(t("publishing.errors.addContentOrMediaFirst"));
      return;
    }
    if (!uploadPostCanSchedule) {
      toast.error(t("publishing.errors.scheduleRange"));
      return;
    }

    try {
      await uploadPostScheduleMutation.mutateAsync({
        profileId: uploadPostSelectedProfile.id,
        platform: uploadPostPlatform,
        contentText: contentText.trim() || null,
        contentLink: contentLink.trim() ? contentLink.trim() : null,
        mediaRefs: mediaRefs.length > 0 ? mediaRefs : null,
        scheduledAt: new Date(scheduledAt).toISOString(),
        metadata: {
          source: "manual",
          ...(complianceProductRef ? { complianceProductRef, isCommercial: true } : {}),
        },
      });
      resetComposer();
    } catch {
      // handled by mutation
    }
  };

  return (
    <SocialPageShell
      icon={Megaphone}
      title={t("publishing.title")}
      eyebrow={t("publishing.eyebrow")}
      description={t("publishing.description")}
      tone="publishing"
      badge={
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="rounded-full bg-slate-100 text-slate-700 hover:bg-slate-100">
            {publishGateway === "native"
              ? selectedPage ? `${selectedPage.label} · ${selectedPage.provider}` : t("publishing.noPageSelected")
              : uploadPostSelectedProfile?.displayName || uploadPostSelectedProfile?.platformPageId || t("publishing.uploadPost.noProfileSelected")}
          </Badge>
          <Badge className="rounded-full bg-white/80 text-slate-700 hover:bg-white/80">
            {publishGateway === "native"
              ? selectedPageReadyLabel
              : uploadPostSelectedProfile?.status === "active" ? t("publishing.readyToPublish") : t("publishing.actionRequired")}
          </Badge>
        </div>
      }
      actions={
        <Button
          type="button"
          variant="outline"
          className="gap-2 rounded-xl border-slate-200 bg-white"
          onClick={() => {
            void pagesQuery.refetch();
            void historyPagesQuery.refetch();
            void postsQuery.refetch();
            void historySummaryQuery.refetch();
          }}
        >
          <RefreshCcw className="h-4 w-4" />
          {t("publishing.refresh")}
        </Button>
      }
      hero={hero}
    >
        {pagesQuery.error || historyPagesQuery.error || postsQuery.error || historySummaryQuery.error ? (
          <DashboardCard className="border-rose-200 bg-rose-50/90 text-rose-900 shadow-sm">
            <div className="flex items-start gap-3 p-4">
              <AlertCircle className="mt-0.5 h-5 w-5" />
              <div>
                <p className="font-semibold">{t("publishing.errors.loadDataTitle")}</p>
                <p className="text-sm">
                  {(pagesQuery.error || historyPagesQuery.error || postsQuery.error || historySummaryQuery.error)?.message || t("publishing.errors.loadDataMessage")}
                </p>
              </div>
            </div>
          </DashboardCard>
        ) : null}

        <HStack as="nav" gap={1} wrap="wrap" role="tablist" aria-label={t("publishing.tabs.label")}>
          {(["composer", "history", "statistics", "planner"] as const).map((tab) => (
            <AstryxButton
              key={tab}
              label={t(`publishing.tabs.${tab}`)}
              type="button"
              size="sm"
              variant={publishingTab === tab ? "primary" : "secondary"}
              role="tab"
              aria-selected={publishingTab === tab}
              onClick={() => setPublishingTab(tab)}
            />
          ))}
        </HStack>

        {publishingTab === "statistics" ? (
        <>
        <DashboardCard className="border-slate-200/80 bg-white/85 shadow-lg shadow-slate-200/60 backdrop-blur">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg text-slate-900">{t("publishing.gateway.title")}</h3>
                <p className="mt-1 text-sm text-slate-500">{t("publishing.gateway.description")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["native", "upload_post"] as const).map((gateway) => (
                  <Button
                    key={gateway}
                    type="button"
                    variant={publishGateway === gateway ? "default" : "outline"}
                    className={`rounded-full px-3 text-xs uppercase tracking-[0.18em] ${
                      publishGateway === gateway
                        ? "bg-slate-900 text-white hover:bg-slate-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                    onClick={() => {
                      setPublishGateway(gateway);
                    }}
                  >
                    {gateway === "native" ? t("publishing.gateway.native") : t("publishing.gateway.uploadPost")}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <div className="space-y-4 border-t border-slate-100 pt-5">
            {publishGateway === "upload_post" ? (
              <div className="space-y-4">
                {uploadPostConnectionQuery.error ? (
                  <Alert className="border-amber-200 bg-amber-50/90 text-amber-900">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>{t("publishing.uploadPost.unavailableTitle")}</AlertTitle>
                    <AlertDescription>
                      {uploadPostConnectionQuery.error.message}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {uploadPostConnectionQuery.isLoading ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                    {t("publishing.uploadPost.loadingConnection")}
                  </div>
                ) : uploadPostConnectionQuery.data ? (
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.uploadPost.selectedProfile")}</div>
                      <div className="mt-1 text-sm font-medium text-slate-900">
                        {uploadPostSelectedProfile?.displayName || uploadPostSelectedProfile?.platformPageId || t("publishing.uploadPost.noProfileSelected")}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {uploadPostSelectedProfile ? `${uploadPostSelectedProfile.platform} · ${uploadPostSelectedProfile.status}` : t("publishing.uploadPost.createOneInSettings")}
                      </div>
                    </div>
                    <label className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
                      <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.uploadPost.profile")}</span>
                      <select
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                        value={selectedUploadPostProfileId ?? ""}
                        onChange={(event) => setSelectedUploadPostProfileId(event.target.value ? Number(event.target.value) : undefined)}
                      >
                        <option value="" disabled>
                          {uploadPostProfiles.length === 0 ? t("publishing.uploadPost.noProfiles") : t("publishing.uploadPost.chooseProfile")}
                        </option>
                        {uploadPostProfiles.map((profile) => (
                          <option key={profile.id} value={profile.id}>
                            {profile.displayName || profile.platformPageId} · {profile.platform}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
                      <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.uploadPost.platform")}</span>
                      <select
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                        value={uploadPostPlatform}
                        onChange={(event) => setUploadPostPlatform(event.target.value as UploadPostPlatform)}
                      >
                        {(["facebook", "instagram", "threads", "tiktok", "youtube", "linkedin", "x", "pinterest", "other"] as UploadPostPlatform[]).map((value) => (
                          <option key={value} value={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : null}

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
                  {t("publishing.uploadPost.laneDescription")}
                </div>

                <p className="text-sm text-slate-500">
                  {t("publishing.uploadPost.jobsInHistory", { count: uploadPostJobs.length })}
                </p>

                <VStack as="section" gap={3} aria-label={t("publishing.uploadPost.draftsTitle")}>
                  <header>
                    <Heading level={3}>{t("publishing.uploadPost.draftsTitle")}</Heading>
                    <Text type="supporting">{t("publishing.uploadPost.draftsDescription")}</Text>
                  </header>
                  {uploadPostDraftsQuery.isLoading ? <Text type="supporting">{t("publishing.uploadPost.draftsLoading")}</Text> : null}
                  {uploadPostDraftsQuery.error ? <Text role="alert">{t("publishing.uploadPost.draftsUnavailable")}</Text> : null}
                  {!uploadPostDraftsQuery.isLoading && !uploadPostDraftsQuery.error && uploadPostDrafts.length === 0
                    ? <Text type="supporting">{t("publishing.uploadPost.draftsEmpty")}</Text>
                    : null}
                  {uploadPostDrafts.map((draft) => (
                    <HStack key={draft.id} as="article" gap={2} wrap="wrap" vAlign="center">
                      <Text weight="semibold">{draft.contentText || draft.contentLink || t("publishing.uploadPost.untitledDraft")}</Text>
                      <Text type="supporting">{draft.platform} · {formatRelativeTime(draft.updatedAt)}</Text>
                      <AstryxButton
                        label={t("publishing.uploadPost.loadDraft")}
                        variant="secondary"
                        onClick={() => handleLoadUploadPostDraft(draft)}
                      />
                      <AstryxButton
                        label={t("publishing.uploadPost.deleteDraft")}
                        variant="destructive"
                        icon={<Trash2 className="h-4 w-4" />}
                        isLoading={uploadPostDeleteDraftMutation.isPending}
                        onClick={() => void handleDeleteUploadPostDraft(draft.id)}
                      />
                    </HStack>
                  ))}
                  {uploadPostDraftId ? (
                    <HStack gap={2} wrap="wrap" vAlign="center">
                      <Text type="supporting">{t("publishing.uploadPost.editingDraft")}</Text>
                      <AstryxButton
                        label={t("publishing.uploadPost.startNewDraft")}
                        variant="ghost"
                        onClick={handleStartNewUploadPostDraft}
                      />
                    </HStack>
                  ) : null}
                </VStack>

                {uploadPostJobs.length > 0 ? (
                  <div className="rounded-2xl border border-emerald-100 bg-white/90 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
                        {t("publishing.uploadPost.history")}
                      </p>
                      <Badge className="rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-50">
                        {uploadPostJobs.length}
                      </Badge>
                    </div>
                    <div className="space-y-2">
                      {uploadPostJobs.slice(0, 3).map((job) => (
                        <div key={job.id} className="flex items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-sm">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-emerald-950">{job.contentText || job.contentLink || t("publishing.uploadPost.untitledJob")}</p>
                            <p className="text-xs text-emerald-700">
                              {job.platform} · {job.status} · {formatRelativeTime(job.createdAt)}
                            </p>
                          </div>
                          <Badge className="rounded-full bg-white text-emerald-700 hover:bg-white">
                            {job.providerJobId ? t("publishing.uploadPost.synced") : t("publishing.uploadPost.local")}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-600">
                {t("publishing.nativeDescription")}
              </div>
            )}
          </div>
        </DashboardCard>

        <DashboardCard className="border-cyan-100 bg-cyan-50/40 shadow-lg shadow-slate-200/60 backdrop-blur">
            <section className="space-y-4 border border-cyan-100 rounded-2xl bg-cyan-50/50 p-4 sm:p-5" aria-label={t("publishing.history.autoReviewTotals")}>
              <header>
                <h3 className="text-lg font-semibold text-slate-900">{t("publishing.history.autoReviewTotals")}</h3>
                <p className="mt-1 text-sm text-slate-600">
                  {t("publishing.history.metricsDescription")} · {t("publishing.history.timezone")}: {historyTimezone}
                </p>
              </header>
              <form className="grid gap-3 sm:grid-cols-3" onSubmit={(event) => event.preventDefault()}>
                <label className="space-y-1 text-xs font-medium text-slate-600">
                  <span>{t("publishing.history.pageFilter")}</span>
                  <select
                    aria-label={t("publishing.history.pageFilter")}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    value={historyPageId ?? "all"}
                    onChange={(event) => setHistoryPageId(event.target.value === "all" ? undefined : Number(event.target.value))}
                  >
                    <option value="all">{t("publishing.history.allPages")}</option>
                    {historyPages.map((page) => (
                      <option key={page.id} value={page.id}>{page.label}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600">
                  <span>{t("publishing.history.fromDate")}</span>
                  <Input
                    aria-label={t("publishing.history.fromDate")}
                    type="date"
                    value={historyDateRange.from}
                    onChange={(event) => setHistoryDateRange((current) => ({ ...current, from: event.target.value }))}
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600">
                  <span>{t("publishing.history.toDate")}</span>
                  <Input
                    aria-label={t("publishing.history.toDate")}
                    type="date"
                    value={historyDateRange.to}
                    onChange={(event) => setHistoryDateRange((current) => ({ ...current, to: event.target.value }))}
                  />
                </label>
              </form>
              {!historyDateRangeValid ? (
                <p role="alert" className="text-sm text-rose-700">{t("publishing.history.invalidDateRange")}</p>
              ) : null}
              <section className="grid gap-3 sm:grid-cols-2">
                {[
                  { label: t("publishing.history.allTime"), counts: historySummaryQuery.data?.allTime },
                  { label: t("publishing.history.selectedPeriod"), counts: historySummaryQuery.data?.period },
                ].map((item) => (
                  <article key={item.label} className="rounded-xl border border-white bg-white/90 p-3 shadow-sm">
                    <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</h5>
                    <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-slate-700">
                      <span>{t("publishing.history.videoCount")}: <strong>{item.counts?.videoCount ?? 0}</strong></span>
                      <span>{t("publishing.history.imageCount")}: <strong>{item.counts?.imageCount ?? 0}</strong></span>
                      <span>{t("publishing.history.totalCount")}: <strong>{item.counts?.total ?? 0}</strong></span>
                    </p>
                  </article>
                ))}
              </section>

              {historySummaryQuery.data?.allTimeByPage.length ? (
                <details open className="rounded-xl border border-cyan-100 bg-white/80 px-3 py-2">
                  <summary className="cursor-pointer text-sm font-medium text-slate-700">{t("publishing.history.allTimePageBreakdown")}</summary>
                  <table className="mt-2 w-full text-left text-sm">
                    <thead className="text-xs text-slate-500">
                      <tr>
                        <th className="py-2">{t("publishing.history.columns.page")}</th>
                        <th className="py-2">{t("publishing.history.videoCount")}</th>
                        <th className="py-2">{t("publishing.history.imageCount")}</th>
                        <th className="py-2">{t("publishing.history.totalCount")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historySummaryQuery.data.allTimeByPage.map((page) => (
                        <tr key={page.pageId}>
                          <th scope="row" className="py-2 font-medium text-slate-800">{page.pageName}</th>
                          <td className="py-2">{page.videoCount}</td>
                          <td className="py-2">{page.imageCount}</td>
                          <td className="py-2 font-semibold">{page.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              ) : null}

              <section className="space-y-2" aria-label={t("publishing.history.dailyBreakdown")}>
                <h4 className="text-sm font-semibold text-slate-800">{t("publishing.history.dailyBreakdown")}</h4>
                {historySummaryQuery.isLoading || scheduledStatsQuery.isLoading ? (
                  <p className="text-sm text-slate-500">{t("publishing.history.loading")}</p>
                ) : historySummaryQuery.error || scheduledStatsQuery.error ? (
                  <p role="alert" className="text-sm text-rose-700">{scheduledStatsQuery.error ? t("publishing.history.scheduledStatsUnavailable") : t("publishing.history.dailyUnavailable")}</p>
                ) : dailyStatsDays.length ? (
                  <ol className="space-y-2">
                    {dailyStatsDays.map((day) => (
                      <li key={day.date}>
                        <details open className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                          <summary className="cursor-pointer text-sm text-slate-700">
                            <time dateTime={day.date} className="font-semibold text-slate-900">{day.date}</time>
                            {day.date === scheduledStatsWindow.today ? <span className="ml-2">· {t("publishing.history.today")}</span> : null}
                            {day.date === scheduledStatsWindow.tomorrow ? <span className="ml-2">· {t("publishing.history.tomorrow")}</span> : null}
                            <span className="ml-3">{t("publishing.history.videoCount")}: <strong>{day.videoCount}</strong></span>
                            <span className="ml-3">{t("publishing.history.imageCount")}: <strong>{day.imageCount}</strong></span>
                            <span className="ml-3">{t("publishing.history.totalCount")}: <strong>{day.total}</strong></span>
                            {(day.date === scheduledStatsWindow.today || day.date === scheduledStatsWindow.tomorrow) ? <span className="ml-3">{t("publishing.history.scheduledPostCount")}: <strong>{day.scheduledCount}</strong></span> : null}
                          </summary>
                          <table className="mt-2 w-full text-left text-sm">
                            <thead className="text-xs text-slate-500">
                              <tr>
                                <th className="py-2">{t("publishing.history.columns.page")}</th>
                                <th className="py-2">{t("publishing.history.videoCount")}</th>
                                <th className="py-2">{t("publishing.history.imageCount")}</th>
                                <th className="py-2">{t("publishing.history.totalCount")}</th>
                                {(day.date === scheduledStatsWindow.today || day.date === scheduledStatsWindow.tomorrow) ? <th className="py-2">{t("publishing.history.scheduledPostCount")}</th> : null}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {day.byPage.map((page) => (
                                <tr key={page.pageId}>
                                  <th scope="row" className="py-2 font-medium text-slate-800">{page.pageName}</th>
                                  <td className="py-2">{page.videoCount}</td>
                                  <td className="py-2">{page.imageCount}</td>
                                  <td className="py-2 font-semibold">{page.total}</td>
                                  {(day.date === scheduledStatsWindow.today || day.date === scheduledStatsWindow.tomorrow) ? <td className="py-2 font-semibold">{page.scheduledCount}</td> : null}
                                </tr>
                              ))}
                              {day.byPage.length === 0 && (day.date === scheduledStatsWindow.today || day.date === scheduledStatsWindow.tomorrow) ? (
                                <tr><td colSpan={5} className="py-2 text-slate-500">{t("publishing.history.scheduledPagesEmpty")}</td></tr>
                              ) : null}
                            </tbody>
                          </table>
                        </details>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-4 text-sm text-slate-500">
                    {t("publishing.history.dailyEmpty")}
                  </p>
                )}
              </section>
            </section>
        </DashboardCard>
        </>
        ) : null}

        {publishingTab === "planner" ? <SocialContentPlanner /> : null}

        {publishingTab === "composer" ? (
        <>
        <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
          <DashboardCard className="border-slate-200/80 bg-white/85 shadow-lg shadow-slate-200/60 backdrop-blur">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg text-slate-900">{t("publishing.composer.title")}</h3>
                  <p className="mt-1 text-sm text-slate-500">{t("publishing.composer.description")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-slate-500" />
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                    {t("publishing.composer.characterCount", { count: contentLength, limit: DRAFT_CHARACTER_LIMIT })}
                  </span>
                </div>
              </div>

              {publishGateway === "native" ? (
                <>
              <div className="grid gap-3 md:grid-cols-[1.2fr_0.8fr]">
                <label className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.page")}</span>
                  <select
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-400"
                    value={selectedPageId ?? ""}
                    onChange={(event) => setSelectedPageId(event.target.value ? Number(event.target.value) : undefined)}
                    disabled={pages.length === 0}
                    aria-label={t("publishing.composer.page")}
                  >
                    <option value="" disabled>
                      {pages.length === 0 ? t("publishing.composer.noPublishingPages") : t("publishing.composer.choosePage")}
                    </option>
                    {pages.map((page) => (
                      <option key={page.id} value={page.id}>
                        {page.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.pageStatus")}</span>
                  <div className="flex h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-3">
                    {selectedPage ? (
                      <div className="flex items-center gap-2">
                        <Badge className="rounded-full bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50">
                          {selectedPage.status}
                        </Badge>
                        <Badge className="rounded-full bg-slate-100 text-slate-600 hover:bg-slate-100">
                          {selectedPage.provider}
                        </Badge>
                        <Badge
                          className={`rounded-full hover:bg-transparent ${selectedPageReady
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {selectedPageReady ? t("publishing.readyToPublish") : t("publishing.actionRequired")}
                        </Badge>
                      </div>
                    ) : (
                      <span className="text-sm text-slate-500">{t("publishing.composer.selectConnectedPage")}</span>
                    )}
                  </div>
                </div>
              </div>

              {publishGateway === "native" && selectedPage?.provider === "meta" ? (
                <label className="block max-w-sm space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.targetPlatform")}</span>
                  <select
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-400"
                    value={targetPlatform}
                    onChange={(event) => setTargetPlatform(event.target.value as "facebook" | "instagram" | "threads")}
                    aria-label={t("publishing.composer.targetPlatform")}
                  >
                    <option value="facebook">Facebook Page</option>
                    {selectedPage.instagramBusinessAccountId ? (
                      <option value="instagram">Instagram {selectedPage.instagramUsername ? `@${selectedPage.instagramUsername}` : "Professional Account"}</option>
                    ) : null}
                  </select>
                </label>
              ) : null}

              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    {t("publishing.composer.connectedPages")}
                  </p>
                  <Badge className="rounded-full bg-white/90 text-slate-600 hover:bg-white/90">
                    {t("publishing.composer.connectedCount", { count: pages.length })}
                  </Badge>
                </div>
                <div className="mt-3 max-h-36 space-y-2 overflow-y-auto pr-1">
                  {pages.map((page) => {
                    const ready = page.publishingReady !== false;
                    return (
                      <div
                        key={page.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${
                          page.id === selectedPageId ? "border-slate-300 bg-white shadow-sm" : "border-slate-200 bg-white/80"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{page.pageName || page.label}</p>
                          <p className="text-xs text-slate-500">
                            {page.provider} · {page.pageCategory || t("publishing.composer.noCategory")}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                          <Badge className="rounded-full bg-slate-100 text-slate-600 hover:bg-slate-100">
                            {page.status}
                          </Badge>
                          <Badge className={`rounded-full hover:bg-transparent ${getPublishingReadinessTone(page.publishingIssueCode)}`}>
                            {formatPublishingReadiness(page.publishingIssueCode)}
                          </Badge>
                          <Badge className={`rounded-full hover:bg-transparent ${
                            ready ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}>
                            {ready ? t("publishing.composer.ready") : t("publishing.composer.needsAccess")}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {selectedPage && !selectedPageReady ? (
                <Alert className="border-amber-200 bg-amber-50/90 text-amber-900">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>{selectedPageIssueTitle}</AlertTitle>
                  <AlertDescription>
                    {selectedPageIssue}
                    <span className="mt-1 block">
                      {t("publishing.composer.reconnectHint")}
                    </span>
                  </AlertDescription>
                </Alert>
              ) : null}
                </>
              ) : null}
            </div>

            <div className="space-y-4 border-t border-slate-100 pt-5">
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.postContent")}</label>
                <Textarea
                  value={contentText}
                  onChange={(event) => setContentText(event.target.value.slice(0, DRAFT_CHARACTER_LIMIT))}
                  placeholder={t("publishing.composer.contentPlaceholder")}
                  className="min-h-44 rounded-2xl border-slate-200 bg-white text-slate-900 shadow-sm"
                />
                <p className="text-xs text-slate-500">
                  {t("publishing.composer.contentHint")}
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-[1fr_280px]">
                <label className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.link")}</span>
                  <Input
                    type="url"
                    value={contentLink}
                    onChange={(event) => setContentLink(event.target.value)}
                    placeholder={t("publishing.composer.linkPlaceholder")}
                    aria-label={t("publishing.composer.link")}
                    className="h-11 rounded-xl border-slate-200 bg-white"
                  />
                </label>

                <label className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{t("publishing.composer.scheduleTime")}</span>
                  <Input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(event) => setScheduledAt(event.target.value)}
                    aria-label={t("publishing.composer.scheduleTime")}
                    className="h-11 rounded-xl border-slate-200 bg-white"
                  />
                </label>
              </div>

              <VStack as="section" gap={2}>
                  <TextInput
                    type="search"
                    label={t("publishing.compliance.productSearchLabel")}
                    value={complianceProductSearch}
                    onChange={value => setComplianceProductSearch(value)}
                    placeholder={t("publishing.compliance.productSearch")}
                    hasClear
                    enterKeyHint="search"
                    width="100%"
                  />
                  {complianceProductsQuery.error && complianceProducts.length === 0 ? (
                    <AstryxBanner
                      status="warning"
                      title={t("publishing.compliance.productUnavailableTitle")}
                      description={t("publishing.compliance.productUnavailable")}
                      collapsible={false}
                    />
                  ) : null}
                  <Selector
                    label={t("publishing.compliance.productLabel")}
                    description={selectedComplianceProductOption
                      ? t("publishing.compliance.productSelectedDescription", {
                        productName: selectedComplianceProductOption.productName,
                      })
                      : t("publishing.compliance.productDescription")}
                    options={complianceProductOptions.map((product) => ({
                      value: product.id,
                      label: `${product.productName} · ${product.brand ? `${product.brand} · ` : ""}${product.platform}`,
                      description: [
                        t(`publishing.compliance.productStatus.${product.classificationStatus.toLowerCase()}`),
                        t(`publishing.compliance.authorizationStatus.${product.productAuthorizationStatus.toLowerCase()}`),
                        t(`publishing.compliance.advertisingLicenseStatus.${product.advertisingAuthorizationStatus.toLowerCase()}`),
                      ].join(" · "),
                    }))}
                    value={complianceProductRef}
                    onChange={(value) => {
                      const nextValue = value ?? "";
                      setComplianceProductRef(nextValue);
                      const nextProduct = nextValue
                        ? complianceProductOptions.find(product => product.id === nextValue) ?? null
                        : null;
                      setSelectedComplianceProduct(nextProduct);
                      if (nextProduct?.affiliateUrl) setContentLink(nextProduct.affiliateUrl);
                    }}
                    hasClear
                    isLoading={complianceProductsQuery.isLoading}
                    isDisabled={Boolean(complianceProductsQuery.error && complianceProducts.length === 0)}
                    disabledMessage={t("publishing.compliance.productUnavailable")}
                    placeholder={t("publishing.compliance.productPlaceholder")}
                    emptyText={complianceProductSearch.trim()
                      ? t("publishing.compliance.productNoMatch")
                      : t("publishing.compliance.productEmpty")}
                    presentation="adaptive"
                  />
                  <HStack gap={2} hAlign="center" vAlign="between">
                    <Text type="supporting">
                      {t("publishing.compliance.productCount", { count: complianceProducts.length })}
                    </Text>
                    {complianceProductsQuery.hasNextPage ? (
                      <AstryxButton
                        label={complianceProductsQuery.isFetchingNextPage
                          ? t("publishing.compliance.productLoadingMore")
                          : t("publishing.compliance.productLoadMore")}
                        variant="secondary"
                        size="sm"
                        isDisabled={complianceProductsQuery.isFetchingNextPage}
                        onClick={() => { void complianceProductsQuery.fetchNextPage(); }}
                      />
                    ) : null}
                  </HStack>
              </VStack>

              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
                  {t("publishing.composer.mediaUrls")}
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">
                  <FileText className="h-4 w-4" />
                  {mediaUploadPending ? t("publishing.composer.mediaUploading") : t("publishing.composer.uploadMedia")}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime"
                    multiple
                    className="sr-only"
                    disabled={mediaUploadPending || mediaRefs.length >= 10}
                    onChange={event => {
                      const files = event.target.files;
                      event.target.value = "";
                      if (files) void handleMediaFiles(files);
                    }}
                  />
                </label>
                <p className="text-xs text-slate-500">{t("publishing.composer.mediaUploadVisibility")}</p>
                <Textarea
                  value={mediaRefsText}
                  onChange={(event) => setMediaRefsText(event.target.value)}
                  placeholder={t("publishing.composer.mediaPlaceholder")}
                  className="min-h-24 rounded-2xl border-slate-200 bg-white text-slate-900 shadow-sm"
                />
                {mediaRefs.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {mediaRefs.map((reference, index) => (
                      <div key={`${reference}-${index}`} className="flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600">
                        <span className="max-w-64 truncate">{reference.split("?")[0].split("/").pop() || t("publishing.composer.mediaItem", { count: index + 1 })}</span>
                        <button
                          type="button"
                          className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-rose-600"
                          aria-label={t("publishing.composer.removeMedia", { count: index + 1 })}
                          onClick={() => setMediaRefsText(current => current.split(/[\n,]/).map(value => value.trim()).filter(Boolean).filter((value, itemIndex) => !(value === reference && itemIndex === index)).join("\n"))}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <p className="text-xs text-slate-500">
                  {requiresMediaRefs
                    ? t("publishing.composer.mediaRequired")
                    : t("publishing.composer.mediaOptional")}
                </p>
              </div>

              <AstryxCard variant="muted">
                <VStack as="section" gap={3}>
                  <Heading level={4}>{t("publishing.compliance.title")}</Heading>
                  <Text type="supporting">{t("publishing.compliance.description")}</Text>
                  <AstryxBanner
                    status={mediaScanBanner.status}
                    title={mediaScanBanner.title}
                    description={mediaScanBanner.description}
                    collapsible={false}
                  />
                  {mediaRefs.length > 0 && mediaScanRows.length > 0 ? (
                    <Text type="supporting">
                      {t("publishing.compliance.scanSummary", {
                        count: mediaScanRows.length,
                        completed: mediaScanRows.filter(scan => scan.status === "COMPLETE").length,
                        candidates: mediaScanRows.reduce((sum, scan) => sum + scan.candidates.length, 0),
                      })}
                    </Text>
                  ) : null}
                  <CheckboxInput
                    label={t("publishing.compliance.consentLabel")}
                    description={t("publishing.compliance.consentDescription")}
                    value={mediaScanConsentAccepted}
                    onChange={setMediaScanConsentAccepted}
                    isDisabled={mediaRefs.length === 0}
                    isRequired
                  />
                  <AstryxButton
                    label={t("publishing.compliance.scanButton")}
                    variant="secondary"
                    isLoading={requestComplianceMediaScansMutation.isPending}
                    isDisabled={mediaRefs.length === 0 || mediaRefLimitExceeded || !mediaScanConsentAccepted || mediaScanActive || mediaScanComplete}
                    clickAction={async () => {
                      try {
                        await requestComplianceMediaScansMutation.mutateAsync({
                          mediaRefs,
                          processingConsentAccepted: true,
                        });
                      } catch {
                        // The mutation presents the error and keeps the composer content intact.
                      }
                    }}
                  />
                </VStack>
              </AstryxCard>

              {publishGateway === "native" ? (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="gap-2 rounded-xl border-slate-200 bg-white"
                    onClick={() => void handleSaveUnpublishedDraft()}
                    disabled={isBusy || pages.length === 0 || !hasRequiredComposerContent}
                  >
                    <FileText className="h-4 w-4" />
                    {t("publishing.composer.saveDraft")}
                  </Button>
                <Button
                  type="button"
                  className="gap-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800"
                  onClick={() => void handlePublishNow()}
                  disabled={isBusy || pages.length === 0 || !canAutoPublish}
                >
                  <Send className="h-4 w-4" />
                  {t("publishing.composer.publishNow")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2 rounded-xl border-slate-200 bg-white"
                  onClick={() => void handleSchedule()}
                  disabled={isBusy || pages.length === 0 || selectedPage?.provider === "tiktok" || !canAutoPublish}
                >
                  <CalendarDays className="h-4 w-4" />
                  {t("publishing.composer.schedule")}
                </Button>
                {selectedPage ? (
                  <p className="text-sm text-slate-500">
                    {selectedPageReady
                      ? t("publishing.composer.pageReady", { name: selectedPage.pageName || selectedPage.label })
                      : t("publishing.composer.pageNeedsAccess", { name: selectedPage.pageName || selectedPage.label })}
                  </p>
                ) : (
                  <p className="text-sm text-slate-500">{t("publishing.composer.noConnectedPageSelected")}</p>
                )}
                </div>
              ) : (
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <AstryxButton
                    label={t("publishing.uploadPost.saveDraft")}
                    variant="secondary"
                    isLoading={uploadPostSaveDraftMutation.isPending}
                    isDisabled={!uploadPostHasContent || uploadPostSaveDraftMutation.isPending}
                    icon={<FileText className="h-4 w-4" />}
                    onClick={() => void handleUploadPostSaveDraft()}
                  />
                  <AstryxButton
                    label={t("publishing.uploadPost.now")}
                    variant="primary"
                    isLoading={uploadPostPublishNowMutation.isPending}
                    isDisabled={!uploadPostSelectedProfile || !uploadPostHasContent || uploadPostBusy}
                    icon={<Send className="h-4 w-4" />}
                    onClick={() => void handleUploadPostPublishNow()}
                  />
                  <AstryxButton
                    label={t("publishing.uploadPost.schedule")}
                    variant="secondary"
                    isLoading={uploadPostScheduleMutation.isPending}
                    isDisabled={!uploadPostSelectedProfile || !uploadPostHasContent || !uploadPostCanSchedule || uploadPostBusy}
                    icon={<CalendarDays className="h-4 w-4" />}
                    onClick={() => void handleUploadPostSchedule()}
                  />
                </HStack>
              )}

              {publishGateway === "native" && selectedPageId ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-600">
                  <div className="flex items-start gap-3">
                    <FileText className="mt-0.5 h-4 w-4 text-slate-500" />
                    <div className="space-y-1">
                      <p className="font-medium text-slate-900">{t("publishing.composer.publishingWindow")}</p>
                      <p>{t("publishing.composer.publishingWindowDescription")}</p>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </DashboardCard>
        </div>

        </>
        ) : null}

        {publishingTab === "history" ? (
          <DashboardCard className="border-slate-200/80 bg-white/85 shadow-lg shadow-slate-200/60 backdrop-blur">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg text-slate-900">{t("publishing.history.title")}</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {t("publishing.history.description")} · {selectedHistoryPage?.label ?? t("publishing.history.allPages")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["all", "draft", "scheduled", "publishing", "reconciling", "needs_action", "manual_handoff", "published", "failed"] as const).map((status) => (
                    <Button
                      key={status}
                      type="button"
                      variant={statusFilter === status ? "default" : "outline"}
                      className={`rounded-full px-3 text-xs uppercase tracking-[0.18em] ${
                        statusFilter === status
                          ? "bg-slate-900 text-white hover:bg-slate-800"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                      onClick={() => setStatusFilter(status)}
                    >
                      {t(`publishing.history.filter.${status}`)}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 p-0">
              <div className="overflow-hidden rounded-b-3xl">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-xs uppercase tracking-[0.18em] text-slate-500">
                    <tr>
                      <th className="px-4 py-3">{t("publishing.history.columns.status")}</th>
                      <th className="px-4 py-3">{t("publishing.history.mediaType")}</th>
                      <th className="px-4 py-3">{t("publishing.history.columns.content")}</th>
                      <th className="px-4 py-3">{t("publishing.history.columns.page")}</th>
                      <th className="px-4 py-3">{t("publishing.history.columns.provider")}</th>
                      <th className="px-4 py-3">{t("publishing.history.columns.created")}</th>
                      <th className="px-4 py-3">{t("publishing.history.columns.publishedScheduled")}</th>
                      <th className="px-4 py-3 text-right">{t("publishing.history.columns.actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {posts.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                          {postsQuery.isLoading ? t("publishing.history.loading") : t("publishing.history.empty")}
                        </td>
                      </tr>
                    ) : null}
                    {posts.map((post) => (
                      <tr key={post.id} className="align-top">
                        <td className="px-4 py-4">
                          <PublishingStatusBadge status={post.status} />
                          {post.errorMessage ? (
                            <p className="mt-2 max-w-[220px] text-xs text-rose-600">
                              {truncateText(post.errorMessage, 80)}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-4">
                          <Badge className="rounded-full bg-cyan-50 text-cyan-800 hover:bg-cyan-50">
                            {post.mediaType === "video" ? t("publishing.history.videoCount") : post.mediaType === "image" ? t("publishing.history.imageCount") : t("publishing.history.otherSource")}
                          </Badge>
                        </td>
                        <td className="px-4 py-4">
                          <div className="max-w-[320px] space-y-1">
                            {post.mediaPreviewUrl ? (
                              <img
                                src={post.mediaPreviewUrl}
                                alt={t("publishing.history.photoPreviewAlt")}
                                loading="lazy"
                                className="mb-2 max-h-32 max-w-28 rounded-lg border border-slate-200 object-cover"
                              />
                            ) : null}
                            <p className="text-sm font-medium text-slate-900">
                              {truncateText(post.contentText || post.contentLink || t("publishing.history.untitledPost"), 90)}
                            </p>
                            {post.contentLink ? (
                              <p className="text-xs text-slate-500">{truncateText(post.contentLink, 70)}</p>
                            ) : null}
                            <p className="text-xs text-slate-500">
                              {post.mediaType !== "other" ? t("publishing.history.autoReview") : t("publishing.history.otherSource")}
                              {post.autoReviewRunId ? ` · ${t("publishing.history.runId")}: ${post.autoReviewRunId}` : ""}
                            </p>
                            {post.permalink ? (
                              <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 underline">
                                {t("publishing.history.openPost")}
                              </a>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm text-slate-700">{post.pageName || t("publishing.history.pageFallback", { pageId: post.pageId })}</td>
                        <td className="px-4 py-4 text-sm text-slate-700">
                          <Badge className="rounded-full bg-slate-100 text-slate-600 hover:bg-slate-100">
                            {post.provider === "meta"
                              ? `Meta · ${post.targetPlatform === "instagram" ? "Instagram" : "Facebook"}`
                              : post.provider}
                          </Badge>
                        </td>
                        <td className="px-4 py-4 text-sm text-slate-500">{formatRelativeTime(post.createdAt)}</td>
                        <td className="px-4 py-4 text-sm text-slate-500">
                          {formatRelativeTime(post.publishedAt || post.scheduledAt)}
                        </td>
                        <td className="px-4 py-4 text-right">
                          {post.status === "scheduled" ? (
                            <Button
                              type="button"
                              variant="outline"
                              className="rounded-xl border-slate-200 bg-white text-xs"
                              onClick={() => void handleCancel(post.id)}
                              disabled={isBusy}
                            >
                              <X className="mr-2 h-3.5 w-3.5" />
                              {t("publishing.history.cancel")}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-4">
                <p className="text-sm text-slate-500">
                  {t("publishing.history.visiblePosts", { count: posts.length })}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-slate-200 bg-white"
                  onClick={() => void postsQuery.fetchNextPage()}
                  disabled={!postsQuery.hasNextPage || postsQuery.isFetchingNextPage}
                >
                  {postsQuery.isFetchingNextPage ? t("publishing.history.loadingMore") : postsQuery.hasNextPage ? t("publishing.history.loadMore") : t("publishing.history.noMore")}
                </Button>
              </div>
            </div>
          </DashboardCard>
        ) : null}
    </SocialPageShell>
  );
}
