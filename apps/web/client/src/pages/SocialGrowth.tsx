import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RefreshCw, Square, TrendingUp } from "lucide-react";
import { useLocation } from "wouter";
import { useConfirm } from "@/components/ui/confirm/ConfirmProvider";

import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import {
  Table,
  useTableSortable,
  useTableSortableState,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Section } from "@astryxdesign/core/Section";
import { Tab, TabList } from "@astryxdesign/core/TabList";

import { SocialPageShell } from "@/components/social/SocialPageShell";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";
import {
  socialGrowthStrategySchema,
  type SocialGrowthCsvMetricName,
  type SocialGrowthDiagnosticEvidence,
  type SocialGrowthAutoReviewContentMode,
  type SocialGrowthAutoReviewTone,
  type SocialGrowthDailyPlanDayApprovalResult,
  type SocialGrowthProductOpportunity,
  type SocialGrowthStrategy,
} from "@shared/socialGrowth";

type PageKeywordFilter =
  "all" | "content_topic" | "publishing_hashtag" | "knowledge_topic";

const SOCIAL_GROWTH_HANDOFF_MESSAGE = "SMARTAIHUB_SOCIAL_GROWTH_HANDOFF";
const PAGE_KEYWORD_RESEARCH_SKILL_ID = "social-growth-keyword-researcher";
const PAGE_DATA_TABS = [
  "page",
  "performance",
  "products",
  "plan",
  "automation",
  "history",
] as const;
const ANALYTICS_SOURCE_LABEL_KEYS: Record<string, string> = {
  social_page_analytics_daily: "growth.readiness.source.pageAnalytics",
  social_post_analytics_snapshots: "growth.readiness.source.postSnapshots",
};
const SOCIAL_GROWTH_DNA_SOURCE_LABEL_KEYS: Record<string, string> = {
  social_page_analytics_daily: "growth.dna.source.pageAnalytics",
  social_post_analytics_snapshots: "growth.dna.source.postSnapshots",
  social_posts: "growth.dna.source.publishedPosts",
  social_post_metric_observations: "growth.dna.source.performanceObservations",
  owner_declared_social_page_growth_strategy: "growth.dna.source.pageStrategy",
  "social_posts.metadata_and_post_analytics_media_type":
    "growth.dna.source.postMetadata",
  "social_post_metric_observations.meta_api_age_checkpoint":
    "growth.dna.source.ageCheckpoints",
  "social_post_metric_observations.meta_csv_import.revenue":
    "growth.dna.source.csvCommerce",
  "social_post_metric_observations.meta_csv_import":
    "growth.performance.csvSource",
};
const SOCIAL_GROWTH_DNA_FIELD_LABEL_KEYS: Record<string, string> = {
  views: "growth.dna.field.views",
  likes: "growth.dna.field.likes",
  engagements: "growth.dna.field.engagements",
  follows: "growth.dna.field.follows",
  comments: "growth.dna.field.comments",
  shares: "growth.dna.field.shares",
  publishedAt: "growth.dna.field.publishedAt",
  publicationFormat: "growth.dna.field.publicationFormat",
  snapshotMediaType: "growth.dna.field.snapshotMediaType",
  linkedProductCategory: "growth.dna.field.linkedProductCategory",
  status: "growth.dna.field.status",
  providerPostId: "growth.dna.field.providerPostId",
  mediaRefs: "growth.dna.field.mediaRefs",
  sourceType: "growth.dna.field.sourceType",
  captureKind: "growth.dna.field.captureKind",
  ageCheckpoint: "growth.dna.field.ageCheckpoint",
  metrics: "growth.dna.field.metrics",
  revenue: "growth.dna.field.revenue",
  content_monetization_revenue:
    "growth.dna.field.content_monetization_revenue",
};
const SOCIAL_GROWTH_DIAGNOSTIC_DIMENSION_LABEL_KEYS: Record<string, string> = {
  contentKeyword: "growth.diagnostics.dimension.contentKeyword",
  format: "growth.diagnostics.dimension.format",
  publishingHashtag: "growth.diagnostics.dimension.publishingHashtag",
  publishingHashtagFormat:
    "growth.diagnostics.dimension.publishingHashtagFormat",
  contentMode: "growth.diagnostics.dimension.contentMode",
  reviewFormat: "growth.diagnostics.dimension.reviewFormat",
  productId: "growth.diagnostics.dimension.product",
  productCategory: "growth.diagnostics.dimension.productCategory",
  emotionalTone: "growth.diagnostics.dimension.emotionalTone",
  storyStructure: "growth.diagnostics.dimension.storyStructure",
  seriesId: "growth.diagnostics.dimension.series",
  characterId: "growth.diagnostics.dimension.character",
  presentationStyle: "growth.diagnostics.dimension.presentationStyle",
  narrativeApproach: "growth.diagnostics.dimension.narrativeApproach",
  knowledgeTopic: "growth.diagnostics.dimension.knowledgeTopic",
  productIntegrationStrategy:
    "growth.diagnostics.dimension.productIntegrationStrategy",
  productExposureLevel: "growth.diagnostics.dimension.productExposureLevel",
  visualEntertainmentFormat:
    "growth.diagnostics.dimension.visualEntertainmentFormat",
};
const PRIVATE_COHORT_DIMENSIONS = new Set([
  "productId",
  "seriesId",
  "characterId",
]);
const SOCIAL_POST_STATUS_LABEL_KEYS: Record<string, string> = {
  draft: "growth.memory.statusValue.draft",
  scheduled: "growth.memory.statusValue.scheduled",
  publishing: "growth.memory.statusValue.publishing",
  reconciling: "growth.memory.statusValue.reconciling",
  needs_action: "growth.memory.statusValue.needs_action",
  manual_handoff: "growth.memory.statusValue.manual_handoff",
  published: "growth.memory.statusValue.published",
  failed: "growth.memory.statusValue.failed",
  cancelled: "growth.memory.statusValue.cancelled",
  canceled: "growth.memory.statusValue.canceled",
};

function normalizeKeywordForClipboard(keyword: string): string {
  return keyword
    .trim()
    .replace(/^#+\s*/u, "")
    .trim();
}

function formatNumber(value: number | null | undefined, digits = 0): string {
  return value === null || value === undefined
    ? "—"
    : new Intl.NumberFormat(undefined, {
        maximumFractionDigits: digits,
      }).format(value);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      }).format(date);
}

function localDateString(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function shiftLocalDate(date: Date, offsetDays: number): string {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + offsetDays);
  return localDateString(shifted);
}

function splitValues(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map(part => part.trim())
    .filter(Boolean);
}

function listValues(values: string[]): string {
  return values.join(", ");
}

function contentValue(
  value: string | null | undefined,
  provenance: string | undefined,
  t: (key: string, options?: Record<string, unknown>) => string
): string {
  if (!value) return t("growth.memory.unknown");
  return provenance === "user_override"
    ? t("growth.memory.userProvidedValue", { value })
    : value;
}

function metricLabel(
  value: { value: number | null; sampleCount: number; availability: string },
  t: (key: string, options?: Record<string, unknown>) => string
) {
  return `${formatNumber(value.value, 1)} · ${t("growth.metric.samples", {
    count: value.sampleCount,
    availability: t(`growth.overview.${value.availability}`),
  })}`;
}

function emptyStrategy(): SocialGrowthStrategy {
  return {
    pageIdentity: null,
    channelConcept: null,
    primaryAudience: null,
    contentObjectives: [],
    growthObjectives: [],
    commerceObjectives: [],
    brandVoice: [],
    dramaUniverse: null,
    preferredPresentationStyles: [],
    preferredContentTypes: [],
    contentMixPreferences: {},
    naturalProductIntegration: null,
    growthCommerceWeighting: { growth: 70, commerce: 30 },
    ownerInstructions: null,
    positioning: null,
    primaryContentCategories: [],
    expansionCategories: [],
    productCategoryPreferences: [],
    publishingFrequencyPerWeek: null,
    contentModeDistribution: {},
    mediaFormatPreferences: [],
    characterPreferences: [],
    seriesPreferences: [],
    creativePreferences: [],
    experimentalContentAllocationPercent: null,
    userOverrides: {},
  };
}

export default function SocialGrowth() {
  const { confirm } = useConfirm();
  const { t, locale } = useScopedTranslation("social");
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const overviewQuery = trpc.socialGrowth.overview.useQuery();
  const pages = overviewQuery.data?.pages ?? [];
  const [selectedPageId, setSelectedPageId] = useState("");
  const [activeGrowthTab, setActiveGrowthTab] = useState("overview");
  const pageId = pages.some(page => String(page.pageId) === selectedPageId)
    ? Number(selectedPageId)
    : (pages[0]?.pageId ?? 0);
  const pageQuery = trpc.socialGrowth.page.useQuery(
    { pageId },
    { enabled: pageId > 0 }
  );
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SocialGrowthStrategy>(emptyStrategy());
  const [activeProductTab, setActiveProductTab] = useState("keywords");
  const [pageKeywordFilter, setPageKeywordFilter] =
    useState<PageKeywordFilter>("all");
  const [pageKeywordSearch, setPageKeywordSearch] = useState("");
  const [showAllPageKeywords, setShowAllPageKeywords] = useState(false);
  const [expandedPageKeywordId, setExpandedPageKeywordId] = useState("");
  const [modeDistributionText, setModeDistributionText] = useState("{}");
  const [contentMixText, setContentMixText] = useState("{}");
  const [userOverridesText, setUserOverridesText] = useState("{}");
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [csvTimezone, setCsvTimezone] = useState("Asia/Bangkok");
  const [csvMessage, setCsvMessage] = useState("");
  const [analyticsDays, setAnalyticsDays] = useState("90");
  const [activeAnalyticsJobId, setActiveAnalyticsJobId] = useState("");
  const [analyticsSyncMessage, setAnalyticsSyncMessage] = useState("");
  const [controlScope, setControlScope] = useState<"page" | "product">("page");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [trackedKeywordsText, setTrackedKeywordsText] = useState("");
  const [expandedTrackedKeywordId, setExpandedTrackedKeywordId] = useState("");
  const [selectedKeywordIds, setSelectedKeywordIds] = useState<Set<string>>(
    () => new Set()
  );
  const [copiedPageHypothesisId, setCopiedPageHypothesisId] = useState("");
  const [pageKeywordResearchTask, setPageKeywordResearchTask] = useState<{
    pageId: number;
    requestId: string;
    taskId: string;
  } | null>(null);
  const [pageKeywordResearchMessage, setPageKeywordResearchMessage] =
    useState("");
  const [pageKeywordResearchFailed, setPageKeywordResearchFailed] =
    useState(false);
  const [pageKeywordActionMessage, setPageKeywordActionMessage] = useState("");
  const [selectedDiscoveryId, setSelectedDiscoveryId] = useState("");
  const [productActionMessage, setProductActionMessage] = useState("");
  const [selectedPlanActionId, setSelectedPlanActionId] = useState("");
  const [overrideObjective, setOverrideObjective] = useState("coverage_gap");
  const [overrideKeywordsText, setOverrideKeywordsText] = useState("");
  const [overrideAngle, setOverrideAngle] = useState("");
  const [overrideMode, setOverrideMode] = useState("");
  const [overrideTone, setOverrideTone] =
    useState<SocialGrowthAutoReviewTone>("warm_honest");
  const [overrideAutoReviewContentMode, setOverrideAutoReviewContentMode] =
    useState<SocialGrowthAutoReviewContentMode>("product_review");
  const [overrideReviewFormat, setOverrideReviewFormat] = useState("");
  const [overrideStoryStructure, setOverrideStoryStructure] = useState("");
  const [overrideCharacterReferencesText, setOverrideCharacterReferencesText] =
    useState("");
  const [dailyPlanMessage, setDailyPlanMessage] = useState("");
  const [selectedDailyPlanActionIds, setSelectedDailyPlanActionIds] = useState<
    Set<string>
  >(() => new Set());
  const [isPreparingAutoReview, setIsPreparingAutoReview] = useState(false);
  const [dailyPlanApprovalDrafts, setDailyPlanApprovalDrafts] = useState<
    SocialGrowthDailyPlanDayApprovalResult["drafts"]
  >([]);
  const [automationEnabled, setAutomationEnabled] = useState(false);
  const [automationPrepareContent, setAutomationPrepareContent] =
    useState(false);
  const [automationDailyLimit, setAutomationDailyLimit] = useState(0);
  const [automationDailyBudget, setAutomationDailyBudget] = useState(0);
  const [automationMessage, setAutomationMessage] = useState("");
  const [automationMessageStatus, setAutomationMessageStatus] = useState<
    "error" | "success" | "info"
  >("info");
  const pendingPlanRequestId = useRef<string | null>(null);
  const completedPageKeywordTaskId = useRef("");

  useEffect(() => {
    if (!selectedPageId && pages.length)
      setSelectedPageId(String(pages[0].pageId));
  }, [pages, selectedPageId]);

  useEffect(() => {
    setPageKeywordSearch("");
    setPageKeywordFilter("all");
    setShowAllPageKeywords(false);
    setExpandedPageKeywordId("");
    setActiveProductTab("keywords");
    setCopiedPageHypothesisId("");
    setPageKeywordResearchMessage("");
    setPageKeywordResearchFailed(false);
    setPageKeywordActionMessage("");
  }, [pageId]);

  useEffect(() => {
    const strategy = pageQuery.data?.growthStrategy.strategy;
    if (!strategy) return;
    setDraft(strategy);
    setModeDistributionText(
      JSON.stringify(strategy.contentModeDistribution, null, 2)
    );
    setContentMixText(
      JSON.stringify(strategy.contentMixPreferences ?? {}, null, 2)
    );
    setUserOverridesText(JSON.stringify(strategy.userOverrides, null, 2));
  }, [pageQuery.data?.growthStrategy]);

  useEffect(() => {
    setSelectedProductId("");
    setTrackedKeywordsText("");
    setExpandedTrackedKeywordId("");
    setSelectedKeywordIds(new Set());
    setSelectedDiscoveryId("");
    setSelectedDailyPlanActionIds(new Set());
  }, [pageId]);

  const pageData = pageQuery.data;
  const missingAnalyticsSources = (
    pageData?.page.readiness?.missingSources ?? []
  ).map(source =>
    ANALYTICS_SOURCE_LABEL_KEYS[source]
      ? t(ANALYTICS_SOURCE_LABEL_KEYS[source])
      : source
  );
  const selectedPage = pages.find(page => page.pageId === pageId);
  const refreshMutation = trpc.socialGrowth.refreshDna.useMutation({
    onSuccess: async () => {
      setSavedMessage("");
      await Promise.all([pageQuery.refetch(), overviewQuery.refetch()]);
    },
  });
  const saveMutation = trpc.socialGrowth.saveStrategy.useMutation({
    onSuccess: async () => {
      setFormError("");
      setEditing(false);
      setSavedMessage(t("growth.saved"));
      await Promise.all([pageQuery.refetch(), overviewQuery.refetch()]);
    },
    onError: error =>
      setFormError(
        error.data?.code === "CONFLICT"
          ? t("growth.strategy.stale")
          : t("growth.strategy.saveFailed")
      ),
  });

  const csvPreviewMutation =
    trpc.socialAnalytics.previewCsvImport.useMutation();
  const csvImportMutation = trpc.socialAnalytics.importCsv.useMutation({
    onSuccess: async result => {
      setCsvMessage(
        t("growth.performance.importSuccess", {
          imported: result.importedRows,
          alreadyImported: result.alreadyImportedRows,
        })
      );
      await Promise.all([pageQuery.refetch(), overviewQuery.refetch()]);
    },
    onError: error =>
      setCsvMessage(
        error.message.includes("SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH")
          ? t("growth.performance.csvPageMismatch")
          : t("growth.performance.importFailed")
      ),
  });
  const analyticsSyncMutation = trpc.socialAnalytics.requestSync.useMutation({
    onSuccess: result => {
      setActiveAnalyticsJobId(result.jobId);
      setAnalyticsSyncMessage(t("growth.performance.syncStarted"));
    },
    onError: () => setAnalyticsSyncMessage(t("growth.performance.syncFailed")),
  });
  const analyticsSyncStatusQuery = trpc.socialAnalytics.syncStatus.useQuery(
    { jobId: activeAnalyticsJobId },
    { enabled: Boolean(activeAnalyticsJobId), refetchInterval: 3000 }
  );

  useEffect(() => {
    if (!activeAnalyticsJobId) return;
    const status = analyticsSyncStatusQuery.data?.status;
    if (status === "completed" || status === "succeeded") {
      setActiveAnalyticsJobId("");
      setAnalyticsSyncMessage(t("growth.performance.syncComplete"));
      void (async () => {
        await Promise.all([pageQuery.refetch(), overviewQuery.refetch()]);
        refreshMutation.mutate({ pageId });
      })();
    } else if (
      status === "failed" ||
      status === "cancelled" ||
      status === "canceled" ||
      status === "expired"
    ) {
      setActiveAnalyticsJobId("");
      setAnalyticsSyncMessage(t("growth.performance.syncFailed"));
    }
  }, [activeAnalyticsJobId, analyticsSyncStatusQuery.data?.status, pageId]);

  const productOpportunitiesQuery =
    trpc.socialGrowth.productOpportunities.useQuery(
      { pageId },
      { enabled: pageId > 0 }
    );
  const dailyPlanQuery = trpc.socialGrowth.dailyPlan.useQuery(
    { pageId },
    { enabled: pageId > 0 }
  );
  const automationSettingsQuery = trpc.socialGrowth.automationSettings.useQuery(
    { pageId },
    { enabled: pageId > 0 }
  );
  const automationSettingsReady =
    automationSettingsQuery.data?.pageId === pageId;
  const saveAutomationSettingsMutation =
    trpc.socialGrowth.saveAutomationSettings.useMutation({
      onSuccess: async settings => {
        setAutomationEnabled(settings.enabled);
        setAutomationPrepareContent(settings.prepareContent);
        setAutomationDailyLimit(settings.maxPreparationsPerDay);
        setAutomationDailyBudget(settings.maxEstimatedCreditsPerDay);
        setAutomationMessage(t("growth.automation.saved"));
        setAutomationMessageStatus("success");
        await automationSettingsQuery.refetch();
      },
      onError: () => {
        setAutomationMessage(t("growth.automation.saveFailed"));
        setAutomationMessageStatus("error");
      },
    });
  useEffect(() => {
    const settings = automationSettingsQuery.data;
    if (!settings || settings.pageId !== pageId) return;
    setAutomationEnabled(settings.enabled);
    setAutomationPrepareContent(settings.prepareContent);
    setAutomationDailyLimit(settings.maxPreparationsPerDay);
    setAutomationDailyBudget(settings.maxEstimatedCreditsPerDay);
  }, [automationSettingsQuery.data, pageId]);
  useEffect(() => {
    setAutomationMessage("");
    setAutomationMessageStatus("info");
  }, [pageId]);
  const generateDailyPlanMutation =
    trpc.socialGrowth.generateDailyPlan.useMutation({
      onSuccess: async () => {
        pendingPlanRequestId.current = null;
        setDailyPlanMessage(t("growth.dailyPlan.generated"));
        await dailyPlanQuery.refetch();
      },
      onError: () => setDailyPlanMessage(t("growth.dailyPlan.generateFailed")),
    });
  const updateDailyActionMutation =
    trpc.socialGrowth.updateDailyAction.useMutation({
      onSuccess: async () => {
        setDailyPlanMessage(t("growth.dailyPlan.actionUpdated"));
        await Promise.all([
          dailyPlanQuery.refetch(),
          pageQuery.refetch(),
          overviewQuery.refetch(),
        ]);
      },
      onError: error =>
        setDailyPlanMessage(
          error.data?.code === "CONFLICT"
            ? t("growth.dailyPlan.actionStale")
            : t("growth.dailyPlan.actionUpdateFailed")
        ),
    });
  const approveDailyPlanDayMutation =
    trpc.socialGrowth.approveDailyPlanDay.useMutation({
      onSuccess: result => {
        const submittedActionIds = new Set(
          result.drafts.map(draft => draft.actionId)
        );
        setDailyPlanApprovalDrafts(result.drafts);
        setSelectedDailyPlanActionIds(current => {
          const next = new Set(current);
          submittedActionIds.forEach(actionId => next.delete(actionId));
          return next;
        });
        const reasonSummary = result.blocked
          .map(
            item =>
              `${item.productName ?? t("growth.dailyPlan.noMatchingProduct")}: ${t(`growth.dailyPlan.blockReason.${item.reason}`)}`
          )
          .join(" · ");
        setDailyPlanMessage(
          t("growth.dailyPlan.dayApprovalResult", {
            prepared: result.prepared,
            blocked: result.blocked.length,
            reasons: reasonSummary,
          })
        );
        // Refresh is only for the surrounding dashboard. Do not keep the
        // preparation mutation pending while those independent queries load;
        // the user needs the returned setup links immediately.
        void Promise.allSettled([
          dailyPlanQuery.refetch(),
          pageQuery.refetch(),
        ]);
      },
      onError: error =>
        setDailyPlanMessage(
          t("growth.dailyPlan.dayApprovalFailed")
        ),
    });
  const startDailyPlanAutoReviewsMutation =
    trpc.socialGrowth.startDailyPlanAutoReviews.useMutation();
  const keywordEvidenceQuery = trpc.socialGrowth.keywordEvidence.useQuery(
    { pageId, productId: selectedProductId || undefined },
    { enabled: pageId > 0 && Boolean(selectedProductId) }
  );
  const pageKeywordHypothesesQuery =
    trpc.socialGrowth.pageKeywordHypotheses.useQuery(
      { pageId },
      { enabled: pageId > 0 }
    );
  const pageKeywordResearchTaskResultQuery =
    trpc.chat.getSkillTaskResult.useQuery(
      { taskId: pageKeywordResearchTask?.taskId ?? "" },
      {
        enabled: Boolean(pageKeywordResearchTask),
        refetchInterval: pageKeywordResearchTask ? 2000 : false,
        retry: false,
      }
    );
  const trackedProductKeywordsQuery =
    trpc.socialGrowth.trackedProductKeywords.useQuery(
      { pageId, productId: selectedProductId },
      { enabled: pageId > 0 && Boolean(selectedProductId) }
    );
  const saveTrackedProductKeywordsMutation =
    trpc.socialGrowth.saveTrackedProductKeywords.useMutation({
      onSuccess: async result => {
        setProductActionMessage(
          t("growth.tracked.saved", { count: result.savedCount })
        );
        setTrackedKeywordsText("");
        setSelectedKeywordIds(new Set());
        await trackedProductKeywordsQuery.refetch();
      },
      onError: () => setProductActionMessage(t("growth.tracked.saveFailed")),
    });
  const setTrackedProductKeywordStateMutation =
    trpc.socialGrowth.setTrackedProductKeywordState.useMutation({
      onSuccess: async () => {
        setProductActionMessage(t("growth.tracked.stateSaved"));
        await trackedProductKeywordsQuery.refetch();
      },
      onError: () => setProductActionMessage(t("growth.tracked.stateFailed")),
    });
  const marketplaceDiscoveriesQuery =
    trpc.marketplaceIntelligence.listKeywordDiscoveries.useQuery();
  const setProductControlMutation =
    trpc.socialGrowth.setProductControl.useMutation({
      onSuccess: async () => {
        setProductActionMessage(t("growth.product.controlSaved"));
        await productOpportunitiesQuery.refetch();
      },
      onError: () => setProductActionMessage(t("growth.product.controlFailed")),
    });
  const researchKeywordsMutation =
    trpc.socialGrowth.researchProductKeywords.useMutation({
      onSuccess: async rows => {
        setProductActionMessage(
          t("growth.keyword.researchReady", { count: rows.length })
        );
        setSelectedKeywordIds(new Set(rows.map(row => row.id)));
        await keywordEvidenceQuery.refetch();
      },
      onError: () =>
        setProductActionMessage(t("growth.keyword.researchFailed")),
    });
  const generatePageKeywordRecommendationsMutation =
    trpc.socialGrowth.generatePageKeywordRecommendations.useMutation({
      onSuccess: (result, variables) => {
        setPageKeywordResearchTask({
          pageId: variables.pageId,
          requestId: result.requestId,
          taskId: result.taskId,
        });
        if (variables.pageId === pageId) {
          setPageKeywordResearchMessage(
            t(
              result.reused
                ? "growth.pageKeywordResearch.reconciled"
                : "growth.pageKeywordResearch.running"
            )
          );
          setPageKeywordResearchFailed(false);
          setCopiedPageHypothesisId("");
        }
      },
      onError: (_error, variables) => {
        if (variables.pageId === pageId) {
          setPageKeywordResearchMessage(
            t("growth.pageKeywordResearch.startFailed")
          );
          setPageKeywordResearchFailed(true);
        }
      },
    });
  const completePageKeywordRecommendationsMutation =
    trpc.socialGrowth.completePageKeywordRecommendations.useMutation({
      onSuccess: async (result, variables) => {
        if (result.status !== "completed") return;
        if (variables.pageId === pageId) {
          setCopiedPageHypothesisId("");
          setPageKeywordResearchMessage(
            t("growth.pageKeywordResearch.completed", {
              count: result.recommendations.length,
            })
          );
          setPageKeywordResearchFailed(false);
        }
        setPageKeywordResearchTask(current =>
          current?.taskId === variables.taskId ? null : current
        );
        await utils.socialGrowth.pageKeywordHypotheses.invalidate({
          pageId: variables.pageId,
        });
      },
      onError: (error, variables) => {
        if (variables.pageId === pageId) {
          setPageKeywordResearchMessage(
            error.data?.code === "BAD_GATEWAY"
              ? t("growth.pageKeywordResearch.invalidResult")
              : t("growth.pageKeywordResearch.failed")
          );
          setPageKeywordResearchFailed(true);
        }
        setPageKeywordResearchTask(null);
      },
    });
  const linkDiscoveryMutation =
    trpc.socialGrowth.linkMarketplaceKeywordDiscovery.useMutation({
      onSuccess: async row => {
        setProductActionMessage(
          t("growth.keyword.discoveryLinked", { keyword: row.keyword })
        );
        setSelectedKeywordIds(current => new Set(current).add(row.id));
        await keywordEvidenceQuery.refetch();
      },
      onError: () =>
        setProductActionMessage(t("growth.keyword.discoveryFailed")),
    });
  const createCompanionHandoffMutation =
    trpc.socialGrowth.createCompanionHandoff.useMutation({
      onSuccess: ({ handoffId }) => {
        window.postMessage(
          { type: SOCIAL_GROWTH_HANDOFF_MESSAGE, handoffId },
          window.location.origin
        );
        setProductActionMessage(t("growth.keyword.handoffSent"));
      },
      onError: () => setProductActionMessage(t("growth.keyword.handoffFailed")),
    });

  const dailyPlan = dailyPlanQuery.data;
  const rawPlanActions = dailyPlan?.actions ?? [];
  const isDailyPlanProductTarget = (
    action: (typeof rawPlanActions)[number]
  ) => Boolean(action.productId) && (
    (action.actionType === "continue_existing_work" &&
      ["continue_existing_work", "reconcile_existing_work"].includes(action.contentObjective)) ||
    (action.actionType === "create_content" &&
      ["new_product_test", "product_angle_rotation"].includes(action.contentObjective))
  );
  // Cached plans created before product-only planning may still contain filler
  // rows. Never present those as slots in the current daily target.
  const planActions = rawPlanActions.filter(isDailyPlanProductTarget);
  // Selection should be based on the plan row itself. Product opportunity data
  // is fetched independently and can be delayed or stale; using it to decide
  // whether to render the checkbox made selectable rows disappear entirely.
  // The server revalidates product match/control state before preparing setup.
  const isDailyPlanActionSelectable = (
    action: (typeof planActions)[number]
  ) => {
    if (
      action.actionType !== "create_content" ||
      !action.productId ||
      (action.contentObjective !== "new_product_test" &&
        action.contentObjective !== "product_angle_rotation") ||
      action.sourceRefs.some(
        source => source.sourceType === "auto_review_run"
      ) ||
      !["recommended", "accepted", "overridden"].includes(action.state)
    )
      return false;
    return true;
  };

  function setDailyPlanActionSelected(actionId: string, selected: boolean) {
    setSelectedDailyPlanActionIds(current => {
      const next = new Set(current);
      if (selected) next.add(actionId);
      else next.delete(actionId);
      return next;
    });
  }

  useEffect(() => {
    const task = pageKeywordResearchTask;
    const result = pageKeywordResearchTaskResultQuery.data;
    if (!task) return;
    if (pageKeywordResearchTaskResultQuery.isError) {
      if (task.pageId === pageId) {
        setPageKeywordResearchMessage(
          t("growth.pageKeywordResearch.taskUnavailable")
        );
        setPageKeywordResearchFailed(true);
      }
      setPageKeywordResearchTask(null);
      return;
    }
    if (!result) return;
    if (result.status === "not_found") {
      if (task.pageId === pageId) {
        setPageKeywordResearchMessage(
          t("growth.pageKeywordResearch.taskUnavailable")
        );
        setPageKeywordResearchFailed(true);
      }
      setPageKeywordResearchTask(null);
      return;
    }
    if (result.status !== "done") return;
    if (
      result.skillId !== PAGE_KEYWORD_RESEARCH_SKILL_ID ||
      result.result?.success !== true
    ) {
      if (task.pageId === pageId) {
        setPageKeywordResearchMessage(t("growth.pageKeywordResearch.failed"));
        setPageKeywordResearchFailed(true);
      }
      setPageKeywordResearchTask(null);
      return;
    }
    if (completedPageKeywordTaskId.current === task.taskId) return;
    completedPageKeywordTaskId.current = task.taskId;
    completePageKeywordRecommendationsMutation.mutate({
      pageId: task.pageId,
      taskId: task.taskId,
      requestId: task.requestId,
    });
  }, [
    pageKeywordResearchTask,
    pageId,
    pageKeywordResearchTaskResultQuery.data,
    pageKeywordResearchTaskResultQuery.isError,
    completePageKeywordRecommendationsMutation.mutate,
    t,
  ]);
  const selectedPlanAction =
    planActions.find(action => action.id === selectedPlanActionId) ??
    planActions.find(action => action.actionType === "create_content") ??
    planActions[0];
  // Preparing jobs is an explicit bulk action. Never infer a selection from
  // the currently focused row: doing so makes the button appear actionable
  // while silently preparing an item the user did not select.
  const autoReviewTargetActions = planActions.filter(
    action =>
      selectedDailyPlanActionIds.has(action.id) &&
      isDailyPlanActionSelectable(action)
  );
  const selectedAutoReviewContextQuery =
    trpc.socialGrowth.autoReviewContext.useQuery(
      {
        dailyActionId: selectedPlanAction?.id ?? "",
        productId: selectedPlanAction?.productId ?? "",
      },
      {
        enabled: Boolean(
          selectedPlanAction?.actionType === "create_content" &&
          selectedPlanAction.productId
        ),
        retry: false,
        staleTime: 0,
      }
    );

  useEffect(() => {
    if (!planActions.length) {
      setSelectedPlanActionId("");
      return;
    }
    if (!planActions.some(action => action.id === selectedPlanActionId)) {
      setSelectedPlanActionId(
        (planActions.find(action => action.actionType === "create_content") ??
          planActions[0]).id
      );
    }
  }, [planActions, selectedPlanActionId]);

  useEffect(() => {
    if (!selectedPlanAction) return;
    setOverrideObjective(
      ["new_product_test", "product_angle_rotation"].includes(selectedPlanAction.contentObjective)
        ? selectedPlanAction.contentObjective
        : "product_angle_rotation"
    );
    setOverrideKeywordsText(selectedPlanAction.contentKeywords.join(", "));
    setOverrideAngle(selectedPlanAction.contentAngle ?? "");
    setOverrideMode(selectedPlanAction.contentMode ?? "");
    setOverrideTone(selectedPlanAction.autoReviewTone ?? "warm_honest");
    setOverrideAutoReviewContentMode(
      selectedPlanAction.autoReviewContentMode ?? "product_review"
    );
    setOverrideReviewFormat(selectedPlanAction.reviewFormat ?? "");
    setOverrideStoryStructure(selectedPlanAction.storyStructure ?? "");
    setOverrideCharacterReferencesText(
      selectedPlanAction.characterReferences.join(", ")
    );
  }, [selectedPlanAction?.id]);

  useEffect(() => {
    const context = selectedAutoReviewContextQuery.data;
    const series = context?.channelSeries;
    if (
      !selectedPlanAction ||
      context?.dailyActionId !== selectedPlanAction.id ||
      !series?.characters.length
    ) return;
    const preferred = new Set(
      splitValues(overrideCharacterReferencesText).map(value => value.toLocaleLowerCase())
    );
    const matchingIds = series.characters
      .filter(character =>
        preferred.has(character.characterId.toLocaleLowerCase()) ||
        preferred.has(character.name.toLocaleLowerCase())
      )
      .map(character => character.characterId);
    const defaultIds = matchingIds.length
      ? matchingIds
      : series.characters.slice(0, 2).map(character => character.characterId);
    setOverrideCharacterReferencesText(defaultIds.join(", "));
  }, [
    selectedPlanAction?.id,
    selectedAutoReviewContextQuery.data?.dailyActionId,
    selectedAutoReviewContextQuery.data?.channelSeries?.seriesId,
  ]);

  const overviewRows = useMemo(
    () =>
      pages.map(page => {
        const today = page.coverage[0];
        return {
          pageId: page.pageId,
          page: page.pageName,
          analytics: t(`growth.overview.${page.analyticsAvailability}`),
          freshness: t(`growth.overview.${page.analyticsFreshness}`),
          today: today
            ? [
                `${t("growth.coverage.planned")} ${today.planned}`,
                `${t("growth.coverage.production")} ${today.production}`,
                `${t("growth.coverage.videoReady")} ${today.videoReady}`,
                `${t("growth.coverage.ready")} ${today.readyToPublish}`,
                `${t("growth.coverage.published")} ${today.published}`,
              ].join(" · ")
            : "—",
          attention: page.needsAttention
            ? t("growth.overview.attention")
            : t("growth.overview.ok"),
        };
      }),
    [pages, t]
  );

  const setArrayField = (
    key:
      | "primaryContentCategories"
      | "expansionCategories"
      | "productCategoryPreferences"
      | "mediaFormatPreferences"
      | "characterPreferences"
      | "seriesPreferences"
      | "creativePreferences"
      | "contentObjectives"
      | "growthObjectives"
      | "commerceObjectives"
      | "brandVoice"
      | "preferredPresentationStyles"
      | "preferredContentTypes",
    value: string
  ) => setDraft(current => ({ ...current, [key]: splitValues(value) }));

  function saveStrategy() {
    if (!pageData) return;
    setFormError("");
    let contentModeDistribution: Record<string, number>;
    let contentMixPreferences: Record<string, number>;
    let userOverrides: Record<string, unknown>;
    try {
      const modes: unknown = JSON.parse(modeDistributionText || "{}");
      const mix: unknown = JSON.parse(contentMixText || "{}");
      const overrides: unknown = JSON.parse(userOverridesText || "{}");
      if (!modes || Array.isArray(modes) || typeof modes !== "object")
        throw new Error("Content mode distribution must be a JSON object");
      if (!mix || Array.isArray(mix) || typeof mix !== "object")
        throw new Error("Content mix preferences must be a JSON object");
      if (
        !overrides ||
        Array.isArray(overrides) ||
        typeof overrides !== "object"
      )
        throw new Error("User overrides must be a JSON object");
      contentModeDistribution = modes as Record<string, number>;
      contentMixPreferences = mix as Record<string, number>;
      userOverrides = overrides as Record<string, unknown>;
    } catch {
      setFormError("Check the JSON fields and try again.");
      return;
    }
    const parsed = socialGrowthStrategySchema.safeParse({
      ...draft,
      contentModeDistribution,
      contentMixPreferences,
      userOverrides,
    });
    if (!parsed.success) {
      setFormError(t("growth.strategy.invalid"));
      return;
    }
    saveMutation.mutate({
      pageId,
      expectedVersion: pageData.growthStrategy.version,
      strategy: parsed.data,
    });
  }

  function handleCsvFileChange(value: File | File[] | null) {
    const nextFile = Array.isArray(value) ? (value[0] ?? null) : value;
    setCsvFile(nextFile);
    setCsvText("");
    setCsvMessage("");
    csvPreviewMutation.reset();
    if (!nextFile) return;
    if (nextFile.size > 5 * 1024 * 1024) {
      setCsvMessage(t("growth.performance.fileTooLarge"));
      return;
    }
    void nextFile
      .text()
      .then(setCsvText)
      .catch(() => setCsvMessage(t("growth.performance.fileReadFailed")));
  }

  function previewCsv() {
    if (!csvFile || !csvText || !pageId) return;
    setCsvMessage("");
    csvPreviewMutation.mutate({
      pageId,
      csvText,
      sourceFileName: csvFile.name,
      originalTimezone: csvTimezone,
    });
  }

  function importCsv() {
    if (
      !csvFile ||
      !csvText ||
      !pageId ||
      !csvPreviewMutation.data?.matchedRows
    )
      return;
    setCsvMessage("");
    csvImportMutation.mutate({
      pageId,
      csvText,
      sourceFileName: csvFile.name,
      originalTimezone: csvTimezone,
    });
  }

  function syncPageAnalytics() {
    if (!pageId || analyticsSyncMutation.isPending || activeAnalyticsJobId)
      return;
    const dateTo = localDateString(new Date());
    const dateFrom = shiftLocalDate(
      new Date(`${dateTo}T12:00:00`),
      1 - Number(analyticsDays)
    );
    setAnalyticsSyncMessage("");
    analyticsSyncMutation.mutate({ pageId, dateFrom, dateTo });
  }

  function updateProductControl(
    productId: string,
    state: "active" | "paused" | "excluded",
    scope = controlScope
  ) {
    setProductActionMessage("");
    setProductControlMutation.mutate({ pageId, productId, scope, state });
  }

  function researchProductKeywords(productId: string) {
    setSelectedProductId(productId);
    setSelectedKeywordIds(new Set());
    setProductActionMessage("");
    researchKeywordsMutation.mutate({ pageId, productId, locale: "th-TH" });
  }

  function toggleKeywordSelection(id: string) {
    setSelectedKeywordIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 12) next.add(id);
      return next;
    });
  }

  function generatePageKeywordRecommendations() {
    const requestId = window.crypto.randomUUID();
    completedPageKeywordTaskId.current = "";
    setPageKeywordResearchMessage(t("growth.pageKeywordResearch.starting"));
    setPageKeywordResearchFailed(false);
    setPageKeywordActionMessage("");
    generatePageKeywordRecommendationsMutation.reset();
    generatePageKeywordRecommendationsMutation.mutate({
      pageId,
      requestId,
      locale: locale === "th" ? "th-TH" : "en-US",
    });
  }

  async function copyPageHypothesis(id: string, keyword: string) {
    const normalizedKeyword = normalizeKeywordForClipboard(keyword);
    if (!normalizedKeyword) return;
    try {
      await navigator.clipboard.writeText(normalizedKeyword);
      setCopiedPageHypothesisId(id);
      setPageKeywordActionMessage("");
    } catch {
      setPageKeywordActionMessage(t("growth.pageKeywordResearch.copyFailed"));
    }
  }

  async function copySelectedKeywords() {
    const selected = (keywordEvidenceQuery.data ?? [])
      .filter(item => selectedKeywordIds.has(item.id))
      .map(item => normalizeKeywordForClipboard(item.keyword))
      .filter(Boolean);
    if (!selected.length) return;
    try {
      await navigator.clipboard.writeText(selected.join("\n"));
      setProductActionMessage(
        t("growth.keyword.copied", { count: selected.length })
      );
    } catch {
      setProductActionMessage(t("growth.keyword.copyFailed"));
    }
  }

  function sendKeywordsToCompanion() {
    const selected = (keywordEvidenceQuery.data ?? []).filter(item =>
      selectedKeywordIds.has(item.id)
    );
    if (!selected.length) return;
    const requestId = window.crypto.randomUUID();
    setProductActionMessage("");
    createCompanionHandoffMutation.mutate({
      pageId,
      productId: selectedProductId || null,
      keywordEvidenceIds: selected.map(item => item.id),
      requestId,
    });
  }

  function linkSelectedMarketplaceDiscovery() {
    if (!selectedProductId || !selectedDiscoveryId) return;
    linkDiscoveryMutation.mutate({
      pageId,
      productId: selectedProductId,
      discoveryId: selectedDiscoveryId,
    });
  }

  function saveTrackedKeywords(
    values: Array<{
    value: string;
    sourceEvidenceId?: string;
    }>
  ) {
    if (!selectedProductId || !values.length) return;
    saveTrackedProductKeywordsMutation.mutate({
      pageId,
      productId: selectedProductId,
      terms: values.map(item => ({
        value: item.value,
        kind: item.value.trim().startsWith("#") ? "hashtag" : "keyword",
        ...(item.sourceEvidenceId
          ? { sourceEvidenceId: item.sourceEvidenceId }
          : {}),
      })),
    });
  }

  function saveManualTrackedKeywords() {
    const values = splitValues(trackedKeywordsText).map(value => ({ value }));
    if (
      values.length > 30 ||
      values.some(
        item =>
          item.value.length > 160 || !item.value.replace(/^#+\s*/u, "").trim()
      )
    ) {
      setProductActionMessage(t("growth.tracked.inputInvalid"));
      return;
    }
    saveTrackedKeywords(values);
  }

  function trackSelectedKeywordEvidence() {
    const selected = (keywordEvidenceQuery.data ?? [])
      .filter(item => selectedKeywordIds.has(item.id))
      .map(item => ({ value: item.keyword, sourceEvidenceId: item.id }));
    saveTrackedKeywords(selected);
  }

  function toggleTrackedKeyword(row: {
    id: string;
    status: "active" | "paused";
  }) {
    setTrackedProductKeywordStateMutation.mutate({
      pageId,
      productId: selectedProductId,
      keywordId: row.id,
      status: row.status === "active" ? "paused" : "active",
    });
  }

  function requestDailyPlan() {
    if (!pageId) return;
    pendingPlanRequestId.current ??= window.crypto.randomUUID();
    setDailyPlanMessage("");
    generateDailyPlanMutation.reset();
    generateDailyPlanMutation.mutate({
      pageId,
      requestId: pendingPlanRequestId.current,
      horizonDays: 3,
    });
  }

  function reloadDailyPlanData() {
    generateDailyPlanMutation.reset();
    updateDailyActionMutation.reset();
    setDailyPlanMessage("");
    void Promise.all([
      pageQuery.refetch(),
      overviewQuery.refetch(),
      dailyPlanQuery.refetch(),
      productOpportunitiesQuery.refetch(),
    ]);
  }

  function reloadProductData() {
    void Promise.all([
      pageQuery.refetch(),
      productOpportunitiesQuery.refetch(),
    ]);
  }

  function saveAutomationSettings() {
    setAutomationMessage("");
    setAutomationMessageStatus("info");
    saveAutomationSettingsMutation.reset();
    if (
      automationEnabled &&
      (!automationPrepareContent ||
        automationDailyLimit < 1 ||
        automationDailyBudget < 1)
    ) {
      setAutomationMessage(t("growth.automation.enableRequirements"));
      setAutomationMessageStatus("error");
      return;
    }
    saveAutomationSettingsMutation.mutate({
      pageId,
      enabled: automationEnabled,
      prepareContent: automationPrepareContent,
      maxPreparationsPerDay: automationDailyLimit,
      maxEstimatedCreditsPerDay: automationDailyBudget,
    });
  }

  function buildDailyActionUpdateInput(
    decision:
      | "accepted"
      | "overridden"
      | "skipped"
      | "snoozed"
      | "continue_existing_work"
      | "completed",
    action = selectedPlanAction,
    options: { preserveRecommendation?: boolean } = {}
  ): Parameters<typeof updateDailyActionMutation.mutate>[0] | null {
    if (!action) return null;
    const includeCreativeOverride =
      ["accepted", "overridden"].includes(decision) &&
      !options.preserveRecommendation;
    return {
      actionId: action.id,
      requestId: window.crypto.randomUUID(),
      decision,
      expectedUpdatedAt: action.updatedAt,
      ...(decision === "snoozed"
        ? { snoozedUntil: new Date(Date.now() + 86_400_000).toISOString() }
        : {}),
      ...(includeCreativeOverride
        ? {
            override: {
              ...(decision === "overridden"
                ? {
                    contentObjective: overrideObjective as
                      | "new_product_test"
                      | "product_angle_rotation"
                      | "product_free_growth_content"
                      | "coverage_gap"
                      | "continue_existing_work"
                      | "reconcile_existing_work",
                    contentKeywords: splitValues(overrideKeywordsText),
                  }
                : {}),
              creativeDirection: {
                angle: overrideAngle.trim() || null,
                contentMode: overrideMode.trim() || null,
                emotionalTone: overrideTone.trim() || null,
                autoReviewContentMode: overrideAutoReviewContentMode,
                autoReviewTone: overrideTone,
                reviewFormat: overrideReviewFormat.trim() || null,
                storyStructure: overrideStoryStructure.trim() || null,
                characterReferences: splitValues(
                  overrideCharacterReferencesText
                ),
                seriesPreferences:
                  action.id === selectedPlanAction?.id &&
                  selectedAutoReviewContextQuery.data?.channelSeries
                    ? [selectedAutoReviewContextQuery.data.channelSeries.title]
                    : action.seriesPreferences,
              },
            },
          }
        : {}),
    };
  }

  function updateDailyAction(
    decision:
      | "accepted"
      | "overridden"
      | "skipped"
      | "snoozed"
      | "continue_existing_work"
      | "completed"
  ) {
    const input = buildDailyActionUpdateInput(decision);
    if (input) updateDailyActionMutation.mutate(input);
  }

  async function saveAndPrepareAutoReview() {
    if (
      !dailyPlan ||
      !autoReviewTargetActions.length ||
      isPreparingAutoReview
    ) return;

    // Results belong to the latest submission only. Clear stale links before
    // creating this batch so a failed request cannot look like a new job.
    setDailyPlanApprovalDrafts([]);
    setIsPreparingAutoReview(true);

    try {
      // Approval accepts recommended actions directly. Do not first update
      // every row: that mutation refetches the full plan and can leave this
      // button disabled while the user is only trying to prepare setup links.
      // Creative edits remain available through the explicit save action.
      const targetsByDate = new Map<string, typeof autoReviewTargetActions>();
      for (const action of autoReviewTargetActions) {
        const dateTargets = targetsByDate.get(action.localDate) ?? [];
        dateTargets.push(action);
        targetsByDate.set(action.localDate, dateTargets);
      }

      const results: SocialGrowthDailyPlanDayApprovalResult[] = [];
      let failedRequests = 0;
      for (const [localDate, dateActions] of targetsByDate) {
        try {
          results.push(
            await approveDailyPlanDayMutation.mutateAsync({
              pageId,
              planId: dailyPlan.id,
              localDate,
              actionIds: dateActions.map(action => action.id),
              requestId: window.crypto.randomUUID(),
            })
          );
        } catch {
          failedRequests += dateActions.length;
        }
      }

      const drafts = results.flatMap(result => result.drafts);
      const completedActionIds = new Set(drafts.map(draft => draft.actionId));
      setDailyPlanApprovalDrafts(drafts);
      setSelectedDailyPlanActionIds(current => {
        const next = new Set(current);
        completedActionIds.forEach(actionId => next.delete(actionId));
        return next;
      });
      const blocked = results.flatMap(result => result.blocked);
      const reasonSummary = blocked
        .map(
          item =>
            `${item.productName ?? t("growth.dailyPlan.noMatchingProduct")}: ${t(`growth.dailyPlan.blockReason.${item.reason}`)}`
        )
        .join(" · ");
      setDailyPlanMessage(
        `${t("growth.dailyPlan.dayApprovalResult", {
          prepared: results.reduce((sum, result) => sum + result.prepared, 0),
          blocked: blocked.length + failedRequests,
          reasons: reasonSummary,
        })}${failedRequests ? ` · ${t("growth.dailyPlan.creationRequestFailed", { count: failedRequests })}` : ""}`
      );
    } finally {
      setIsPreparingAutoReview(false);
    }
  }

  async function startSelectedAutoReviewsAutomatically() {
    if (!dailyPlan || !autoReviewTargetActions.length || isPreparingAutoReview) {
      return;
    }
    const confirmed = await confirm({
      title: t("growth.dailyPlan.confirmAutomaticTitle"),
      description: t("growth.dailyPlan.confirmAutomaticDescription", {
        count: autoReviewTargetActions.length,
      }),
    });
    if (!confirmed) return;

    setIsPreparingAutoReview(true);
    setDailyPlanApprovalDrafts([]);
    try {
      const result = await startDailyPlanAutoReviewsMutation.mutateAsync({
        pageId,
        planId: dailyPlan.id,
        actionIds: autoReviewTargetActions.map(action => action.id),
      });
      const startedActionIds = new Set(
        result.results
          .filter(item => item.state === "started")
          .map(item => item.actionId)
      );
      setSelectedDailyPlanActionIds(current => {
        const next = new Set(current);
        startedActionIds.forEach(actionId => next.delete(actionId));
        return next;
      });
      const blockedCount = result.results.filter(
        item => item.state === "blocked"
      ).length;
      setDailyPlanMessage(
        t("growth.dailyPlan.automaticStarted", {
          started: startedActionIds.size,
          blocked: blockedCount,
        })
      );
      void Promise.allSettled([dailyPlanQuery.refetch(), pageQuery.refetch()]);
    } catch {
      setDailyPlanMessage(t("growth.dailyPlan.automaticStartFailed"));
    } finally {
      setIsPreparingAutoReview(false);
    }
  }

  const title = t("growth.title");
  const selectedPageLabel = selectedPage?.pageName ?? "";
  const dna = pageData?.dna;
  const csvReport = dna?.observed.csvPerformance;
  const importedCsvPosts = csvReport?.posts ?? [];
  const csvFollowRate =
    dna?.observed.supplementalPerformance.followsPer1000Views;
  const csvMetricKeys: SocialGrowthCsvMetricName[] = [
    "views",
    "reach",
    "impressions",
    "engagements",
    "reactions",
    "comments",
    "shares",
    "saves",
    "watch_time",
    "average_watch_time",
    "follows",
    "revenue",
    "content_monetization_revenue",
  ];
  const csvMetricSummaryRows = csvMetricKeys.flatMap(name =>
    (dna?.observed.supplementalPerformance.metrics[name] ?? []).map(
      (distribution, index) => {
        const sourceHeader = distribution.source.replace(/^meta_csv:/, "");
        const total =
          distribution.mean === null
            ? null
            : distribution.mean * distribution.sampleCount;
        return {
          id: `${name}:${distribution.source}:${distribution.period}:${index}`,
          metric: t(`growth.performance.metric.${name}`),
          total: formatNumber(
            total,
            distribution.unit === "views" || distribution.unit === "count"
              ? 0
              : 1
          ),
          mean: formatNumber(distribution.mean, 1),
          median: formatNumber(distribution.median, 1),
          coverage: t("growth.performance.metricCoverage", {
            samples: distribution.sampleCount,
            eligible: distribution.eligibleCount,
          }),
          scope: t("growth.performance.metricScope", {
            period:
              distribution.period === "lifetime"
                ? t("growth.performance.metricPeriod.lifetime")
                : distribution.period === "unspecified"
                  ? t("growth.performance.metricPeriod.unspecified")
                  : distribution.period,
            unit: distribution.unit,
            source: sourceHeader,
          }),
        };
      }
    )
  );
  const csvCohortRows = (csvReport?.contentTypeCohorts ?? []).map(cohort => {
    const describe = (name: SocialGrowthCsvMetricName) => {
      const groups = cohort.metrics[name] ?? [];
      return groups.length
        ? groups
            .map(
              group =>
                `${formatNumber(group.median, 1)} · ${group.period} · ${group.sampleCount}/${group.eligibleCount}`
            )
            .join(" / ")
        : t("growth.performance.noMetric");
    };
    return {
      contentType: cohort.contentType,
      posts: formatNumber(cohort.postCount),
      views: describe("views"),
      follows: describe("follows"),
      watchTime: describe("average_watch_time"),
    };
  });
  const recentCsvDays = (() => {
    const groups = new Map<
      string,
      { posts: number; views: number[]; follows: number[] }
    >();
    for (const post of importedCsvPosts) {
      if (!post.publishedAt) continue;
      const date = post.publishedAt.slice(0, 10);
      const group = groups.get(date) ?? { posts: 0, views: [], follows: [] };
      group.posts += 1;
      const views = post.metrics.views;
      const follows = post.metrics.follows;
      if (views?.status === "available" && views.value !== null)
        group.views.push(views.value);
      if (follows?.status === "available" && follows.value !== null)
        group.follows.push(follows.value);
      groups.set(date, group);
    }
    return [...groups.entries()]
      .sort(([left], [right]) => right.localeCompare(left))
      .slice(0, 14)
      .map(([date, group]) => ({
        date: formatDate(date),
        posts: formatNumber(group.posts),
        views: group.views.length
          ? formatNumber(group.views.reduce((sum, value) => sum + value, 0))
          : t("growth.performance.noMetric"),
        viewSamples: t("growth.performance.metricCoverage", {
          samples: group.views.length,
          eligible: group.posts,
        }),
        medianViews: group.views.length
          ? formatNumber(
              [...group.views].sort((left, right) => left - right)[
                Math.floor((group.views.length - 1) / 2)
              ],
              1
            )
          : t("growth.performance.noMetric"),
        follows: group.follows.length
          ? formatNumber(group.follows.reduce((sum, value) => sum + value, 0))
          : t("growth.performance.noMetric"),
      }));
  })();
  const csvTopPostRows = importedCsvPosts.map(post => ({
    postId: post.providerPostId,
    title: post.title || post.permalink || post.providerPostId,
    titleSortValue: post.title || post.permalink || post.providerPostId,
    contentType: post.contentType || t("growth.performance.unknown"),
    contentTypeSortValue: post.contentType || "",
    published: formatDate(post.publishedAt),
    publishedSortValue: post.publishedAt ?? "",
    viewsSortValue: post.metrics.views?.value ?? null,
    reachSortValue: post.metrics.reach?.value ?? null,
    impressionsSortValue: post.metrics.impressions?.value ?? null,
    engagementsSortValue: post.metrics.engagements?.value ?? null,
    likesSortValue: post.metrics.reactions?.value ?? null,
    commentsSortValue: post.metrics.comments?.value ?? null,
    sharesSortValue: post.metrics.shares?.value ?? null,
    savesSortValue: post.metrics.saves?.value ?? null,
    followsSortValue: post.metrics.follows?.value ?? null,
    averageWatchTimeSortValue: post.metrics.average_watch_time?.value ?? null,
    watchTimeSortValue: post.metrics.watch_time?.value ?? null,
    revenueSortValue: post.metrics.revenue?.value ?? null,
    contentMonetizationRevenueSortValue:
      post.metrics.content_monetization_revenue?.value ?? null,
    views:
      post.metrics.views?.value === null || !post.metrics.views
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.views.value),
    reach:
      post.metrics.reach?.value === null || !post.metrics.reach
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.reach.value),
    impressions:
      post.metrics.impressions?.value === null || !post.metrics.impressions
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.impressions.value),
    engagements:
      post.metrics.engagements?.value === null || !post.metrics.engagements
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.engagements.value),
    likes:
      post.metrics.reactions?.value === null || !post.metrics.reactions
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.reactions.value),
    comments:
      post.metrics.comments?.value === null || !post.metrics.comments
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.comments.value),
    shares:
      post.metrics.shares?.value === null || !post.metrics.shares
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.shares.value),
    saves:
      post.metrics.saves?.value === null || !post.metrics.saves
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.saves.value),
    follows:
      post.metrics.follows?.value === null || !post.metrics.follows
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.follows.value),
    averageWatchTime:
      post.metrics.average_watch_time?.value === null ||
      !post.metrics.average_watch_time
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.average_watch_time.value, 2),
    watchTime:
      post.metrics.watch_time?.value === null || !post.metrics.watch_time
        ? t("growth.performance.noMetric")
        : formatNumber(post.metrics.watch_time.value, 2),
    revenue:
      post.metrics.revenue?.value === null || !post.metrics.revenue
        ? t("growth.performance.noMetric")
        : `${formatNumber(post.metrics.revenue.value, 2)} ${post.metrics.revenue.unit}`,
    contentMonetizationRevenue:
      post.metrics.content_monetization_revenue?.value === null ||
      !post.metrics.content_monetization_revenue
        ? t("growth.performance.noMetric")
        : `${formatNumber(post.metrics.content_monetization_revenue.value, 2)} ${post.metrics.content_monetization_revenue.unit}`,
    source: post.sourceFileName || t("growth.performance.csvSource"),
  }));
  const csvHashtagRows = (csvReport?.hashtagCohorts ?? []).map(cohort => {
    const describe = (
      groups: Array<{
        median: number | null;
        period: string;
        sampleCount: number;
        eligibleCount: number;
      }>
    ) =>
      groups.length
        ? groups
            .map(
              group =>
                `${formatNumber(group.median, 1)} · ${group.period} · ${group.sampleCount}/${group.eligibleCount}`
            )
            .join(" / ")
        : t("growth.performance.noMetric");
    const metricSortValue = (
      groups: Array<{
        median: number | null;
        period: string;
        sampleCount: number;
        coverage: number | null;
      }>
    ) => {
      const available = groups.filter(group => group.median !== null);
      return (
        available.find(group => group.period.toLowerCase() === "lifetime")
          ?.median ??
        [...available].sort(
          (left, right) =>
            right.sampleCount - left.sampleCount ||
            (right.coverage ?? 0) - (left.coverage ?? 0)
        )[0]?.median ??
        null
      );
    };
    return {
      hashtag: `#${cohort.hashtag}`,
      posts: cohort.postCount,
      views: describe(cohort.metrics.views ?? []),
      viewsSortValue: metricSortValue(cohort.metrics.views ?? []),
      follows: describe(cohort.metrics.follows ?? []),
      followsSortValue: metricSortValue(cohort.metrics.follows ?? []),
      followRate: describe(cohort.followsPer1000Views),
      followRateSortValue: metricSortValue(cohort.followsPer1000Views),
      contentTypes:
        cohort.contentTypeCohorts
          .map(
            contentType =>
              `${contentType.contentType} · ${describe(contentType.metrics.views ?? [])}`
          )
          .join(" / ") || t("growth.performance.noMetric"),
    };
  });
  const csvPostingTimeRows = (csvReport?.postingTimeCohorts ?? []).map(
    cohort => ({
      time: `${String(cohort.startHour).padStart(2, "0")}:00–${String(cohort.endHour).padStart(2, "0")}:59`,
      posts: formatNumber(cohort.postCount),
      views: `${formatNumber(cohort.views.median, 1)} · ${cohort.views.sampleCount}/${cohort.postCount}`,
      viewsSortValue: cohort.views.median ?? -1,
    })
  );
  const bestCsvPostingWindow = (csvReport?.postingTimeCohorts ?? [])
    .filter(
      cohort =>
        cohort.views.median !== null &&
        cohort.views.sampleCount >= 3 &&
        cohort.views.coverage !== null &&
        cohort.views.coverage >= 0.6
    )
    .sort((left, right) => (right.views.median ?? 0) - (left.views.median ?? 0))[0];
  const {
    sortedData: sortedCsvHashtagRows,
    sortConfig: csvHashtagSortConfig,
  } = useTableSortableState({
    data: csvHashtagRows,
    defaultSort: [{ sortKey: "posts", direction: "descending" }],
  });
  const csvHashtagSortPlugin = useTableSortable(csvHashtagSortConfig);
  const {
    sortedData: sortedCsvTopPosts,
    sortConfig: csvTopPostsSortConfig,
  } = useTableSortableState({
    data: csvTopPostRows,
    defaultSort: [{ sortKey: "viewsSortValue", direction: "descending" }],
  });
  const csvTopPostsSortPlugin = useTableSortable(csvTopPostsSortConfig);
  const inventory = pageData?.productInventory;
  const pageKeywords = pageData?.pageKeywords;
  const pageKeywordTerms = pageKeywords?.terms ?? [];
  const topPageHashtags = pageKeywords?.topHashtags ?? [];
  const pageKeywordTypeCounts: Record<
    Exclude<PageKeywordFilter, "all">,
    number
  > = {
    content_topic: pageKeywordTerms.filter(
      term => term.termType === "content_topic"
    ).length,
    publishing_hashtag: pageKeywordTerms.filter(
      term => term.termType === "publishing_hashtag"
    ).length,
    knowledge_topic: pageKeywordTerms.filter(
      term => term.termType === "knowledge_topic"
    ).length,
  };
  const analyzedPostCount = pageKeywords?.analyzedPublishedPostCount ?? 0;
  const analyzedCaptionPostCount = pageKeywords?.analyzedCaptionPostCount ?? 0;
  const captionCoveragePercent =
    analyzedPostCount > 0
    ? Math.round((analyzedCaptionPostCount / analyzedPostCount) * 100)
    : null;
  const verifiedPageTopics = (pageKeywords?.terms ?? []).filter(
    item =>
      item.termType === "content_topic" &&
      item.source === "verified_content_keyword"
  );
  const pageKeywordResearchSeeds = [
    ...topPageHashtags.map(item => {
      const term = pageKeywords?.terms.find(
        candidate => candidate.id === item.id
      );
      return {
      ...item,
      termType: "publishing_hashtag" as const,
        agePerformance: term?.agePerformance ?? [],
        agePerformanceByContentType: term?.agePerformanceByContentType ?? [],
        csvPerformance: term?.csvPerformance ?? null,
      };
    }),
    ...verifiedPageTopics.slice(0, 10).map(term => ({
      ...term,
      csvPerformance: null,
    })),
  ].map(item => ({
    ...item,
    termTypeText: t(`growth.pageKeywords.termType.${item.termType}`),
    performanceText:
      [
        ...(item.agePerformance ?? []).flatMap(cohort => {
          const views = cohort.metrics.views;
          if (views.sampleCount <= 0) return [];
          return [
            t("growth.pageKeywords.performancePoint", {
              age: cohort.targetAgeDays,
              median:
                views.median == null
                  ? t("growth.valueUnknown")
                  : formatNumber(views.median),
              sample: views.sampleCount,
              eligible: cohort.eligiblePosts,
            }),
          ];
        }),
        ...(item.agePerformanceByContentType ?? []).flatMap(cohort => {
          const views = cohort.metrics.views;
          if (views.sampleCount <= 0) return [];
          return [
            t("growth.pageKeywords.performanceByContentTypePoint", {
              contentType: cohort.contentType,
              age: cohort.targetAgeDays,
              median:
                views.median == null
                  ? t("growth.valueUnknown")
                  : formatNumber(views.median),
              sample: views.sampleCount,
              eligible: cohort.eligiblePosts,
            }),
          ];
        }),
        ...(item.csvPerformance?.metrics.views ?? []).flatMap(views => {
          if (views.sampleCount <= 0) return [];
          return [
            t("growth.pageKeywords.csvPerformancePoint", {
              median:
                views.median == null
                  ? t("growth.valueUnknown")
                  : formatNumber(views.median),
              period: views.period,
              sample: views.sampleCount,
              eligible: views.eligibleCount,
            }),
          ];
        }),
        ...(item.csvPerformance?.contentTypeCohorts ?? []).flatMap(cohort =>
          (cohort.metrics.views ?? [])
            .filter(views => views.sampleCount > 0)
            .map(views =>
              t("growth.pageKeywords.csvPerformanceByContentTypePoint", {
                contentType: cohort.contentType,
                median:
                  views.median == null
                    ? t("growth.valueUnknown")
                    : formatNumber(views.median),
                period: views.period,
                sample: views.sampleCount,
                eligible: views.eligibleCount,
              })
            )
        ),
        ...(item.csvPerformance?.followsPer1000Views ?? []).flatMap(rate => {
          if (rate.sampleCount <= 0) return [];
          return [
            t("growth.pageKeywords.csvFollowConversionPoint", {
              median:
                rate.median == null
                  ? t("growth.valueUnknown")
                  : formatNumber(rate.median, 2),
              period: rate.period,
              sample: rate.sampleCount,
              eligible: rate.eligibleCount,
            }),
          ];
        }),
      ].join(" · ") || t("growth.pageKeywords.performanceUnknown"),
  }));
  const normalizedPageKeywordSearch = pageKeywordSearch
    .normalize("NFKC")
    .trim()
    .toLowerCase();
  const matchingPageKeywords = pageKeywordTerms.filter(
    item =>
      item.keyword
        .normalize("NFKC")
        .toLowerCase()
        .includes(normalizedPageKeywordSearch) &&
      (pageKeywordFilter === "all" || item.termType === pageKeywordFilter)
  );
  const visiblePageKeywords =
    normalizedPageKeywordSearch || showAllPageKeywords
      ? matchingPageKeywords
      : matchingPageKeywords.slice(0, 30);
  const expandedPageKeyword = pageKeywords?.terms.find(
    item => item.id === expandedPageKeywordId
  );
  const memory = pageData?.contentMemory;
  const dnaSourceLabel = (source: string) => {
    const key = source.startsWith(
      "social_post_metric_observations.meta_api_age_checkpoint"
    )
      ? "growth.dna.source.ageCheckpoints"
      : source.startsWith("social_post_metric_observations.meta_csv_import")
        ? "growth.dna.source.csvCommerce"
        : (SOCIAL_GROWTH_DNA_SOURCE_LABEL_KEYS[source] ??
          "growth.dna.source.unknown");
    return t(key);
  };
  const diagnosticDimensionLabel = (dimension: string) =>
    t(
      SOCIAL_GROWTH_DIAGNOSTIC_DIMENSION_LABEL_KEYS[dimension] ??
        "growth.diagnostics.dimension.unknown"
    );
  const diagnosticCohortValue = (dimension: string, value: string) =>
    PRIVATE_COHORT_DIMENSIONS.has(dimension)
      ? t("growth.diagnostics.linkedEntity")
      : value;
  const dnaDimensionRows = (
    ["identity", "content", "audience", "performance", "commerce"] as const
  ).map(key => {
    const dimension = dna?.dimensions[key];
    const coverage = dimension?.coverage;
    const window = dimension?.window;
    return {
      key,
      dimension: t(`growth.dna.dimensions.${key}`),
      status: t(
        `growth.dna.dimensionStatus.${dimension?.status ?? "unavailable"}`
      ),
      confidence: t(
        `growth.dna.dimensionConfidence.${dimension?.confidence ?? "unavailable"}`
      ),
      coverage:
        coverage === undefined
          ? t("growth.valueUnknown")
          : t("growth.dna.dimensions.coverageValue", {
              samples: coverage.sampleCount,
              eligible: coverage.eligibleCount,
              ratio:
                coverage.ratio === null
                  ? t("growth.valueUnknown")
                  : `${formatNumber(coverage.ratio * 100)}%`,
            }),
      period:
        window?.from && window.to
          ? `${formatDate(window.from)} – ${formatDate(window.to)}`
          : window?.days !== null && window?.days !== undefined
            ? t("growth.dna.dimensions.windowDays", { count: window.days })
            : t("growth.valueUnknown"),
      freshness: t(
        `growth.dna.dimensionFreshness.${dimension?.freshness ?? "unknown"}`
      ),
      sources: dimension?.evidence.length
          ? dimension.evidence
              .map(item => {
                const fields = item.fields
                  .map(field =>
                    t(
                      SOCIAL_GROWTH_DNA_FIELD_LABEL_KEYS[field] ??
                        "growth.dna.field.unknown"
                    )
                  )
                  .join(", ");
                return fields
                  ? `${dnaSourceLabel(item.source)} · ${fields}`
                  : dnaSourceLabel(item.source);
              })
              .join(" / ")
          : t("growth.valueUnknown"),
    };
  });
  const diagnostics = dna?.diagnostics;
  const diagnosticFacts = diagnostics?.observedFacts ?? [];
  const diagnosticFactById = new Map(
    diagnosticFacts.map(fact => [fact.id, fact] as const)
  );
  const ageLabel = (days: number) =>
    t(
      days === 1
        ? "growth.diagnostics.age.24h"
        : days === 3
          ? "growth.diagnostics.age.72h"
          : days === 7
            ? "growth.diagnostics.age.7d"
            : "growth.diagnostics.age.30d"
    );
  const diagnosticRows = [
    ...diagnosticFacts.map(fact => {
      const evidence = fact.evidence;
      const isCoverage = evidence.metric === "checkpoint_observation_coverage";
      const metric = evidence.metric.replace(/^median_/, "");
      return {
        id: fact.id,
        kind: t("growth.diagnostics.observedFact"),
        finding: isCoverage
          ? t("growth.diagnostics.checkpointFact", {
              age: ageLabel(evidence.targetAgeDays),
              samples: evidence.sampleCount,
              eligible: evidence.eligibleCount,
              coverage:
                evidence.coverage === null
                  ? t("growth.valueUnknown")
                  : `${formatNumber(evidence.coverage * 100)}%`,
            })
          : t("growth.diagnostics.performanceFact", {
              metric: t(`growth.dna.${metric}`),
              dimension: evidence.dimension
                ? diagnosticDimensionLabel(evidence.dimension)
                : t("growth.valueUnknown"),
              value:
                evidence.value === null
                  ? t("growth.valueUnknown")
                  : formatNumber(evidence.value, 1),
              age: ageLabel(evidence.targetAgeDays),
              samples: evidence.sampleCount,
              eligible: evidence.eligibleCount,
              coverage:
                evidence.coverage === null
                  ? t("growth.valueUnknown")
                  : `${formatNumber(evidence.coverage * 100)}%`,
            }),
        evidence: isCoverage
          ? dnaSourceLabel(evidence.source)
          : [
              dnaSourceLabel(evidence.source),
              ...(evidence.dimension
                ? [diagnosticDimensionLabel(evidence.dimension)]
                : []),
              evidence.dimension && evidence.cohortValue
                ? diagnosticCohortValue(
                    evidence.dimension,
                    evidence.cohortValue
                  )
                : t("growth.valueUnknown"),
              evidence.provenance
                ? t(`growth.diagnostics.provenance.${evidence.provenance}`)
                : t("growth.valueUnknown"),
            ].join(" · "),
        actionable: false,
      };
    }),
    ...(diagnostics?.hypotheses ?? []).map(hypothesis => {
      const fact = hypothesis.basisFactIds
        .map(id => diagnosticFactById.get(id))
        .find(Boolean);
      const evidence = fact?.evidence;
      return {
        id: hypothesis.id,
        kind: t("growth.diagnostics.hypothesis"),
        finding: evidence?.dimension
            ? t("growth.diagnostics.hypothesisFact", {
                dimension: diagnosticDimensionLabel(evidence.dimension),
                value: evidence.cohortValue
                  ? diagnosticCohortValue(
                      evidence.dimension,
                      evidence.cohortValue
                    )
                  : t("growth.valueUnknown"),
                age: ageLabel(evidence.targetAgeDays),
              })
            : t("growth.diagnostics.hypothesisUnavailable"),
        evidence: t("growth.diagnostics.lowConfidence"),
        actionable: false,
      };
    }),
    ...(diagnostics?.recommendations ?? []).map(recommendation => {
      const evidence = recommendation.evidenceFactIds
        .map(id => diagnosticFactById.get(id)?.evidence)
        .filter(
          (item): item is SocialGrowthDiagnosticEvidence => item !== undefined
        );
      const first = evidence[0];
      const second = evidence[1];
      const canCompare = Boolean(
        first &&
          second &&
          first.dimension &&
          second.dimension &&
          first.dimension === second.dimension &&
          !PRIVATE_COHORT_DIMENSIONS.has(first.dimension) &&
          first.cohortValue &&
          second.cohortValue
      );
      return {
        id: recommendation.id,
        kind: t("growth.diagnostics.recommendation"),
        finding:
          recommendation.id === "recommendation:improve-age-checkpoint-coverage"
            ? t("growth.diagnostics.improveCoverage")
            : canCompare &&
                first &&
                second &&
                first.dimension &&
                second.dimension &&
                first.dimension === second.dimension &&
                first.cohortValue &&
                second.cohortValue
              ? t("growth.diagnostics.compareCohorts", {
                  dimension: diagnosticDimensionLabel(first.dimension),
                  age: ageLabel(first.targetAgeDays),
                  lower: diagnosticCohortValue(
                    first.dimension,
                    first.cohortValue
                  ),
                  higher: diagnosticCohortValue(
                    second.dimension,
                    second.cohortValue
                  ),
                })
              : t("growth.diagnostics.recommendationUnavailable"),
        evidence: t("growth.diagnostics.basedOnFacts", {
          count: recommendation.evidenceFactIds.length,
        }),
        actionable: canCompare,
      };
    }),
  ];
  const contentModeMix = Object.entries(draft.contentModeDistribution)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([mode, share]) =>
      t("growth.strategy.modeShare", {
        mode,
        share: formatNumber(share * 100),
      })
    )
    .join(" · ");

  return (
    <SocialPageShell
      icon={TrendingUp}
      tone="channels"
      title={title}
      eyebrow={t("growth.eyebrow")}
      description={t("growth.description")}
      actions={
        <HStack gap={2} wrap="wrap">
          <Button
            label={t("growth.actions.analytics")}
            href="/social/analytics"
            variant="secondary"
          />
          <Button
            label={t("growth.actions.publishing")}
            href="/social/publishing"
            variant="secondary"
          />
        </HStack>
      }
    >
      <VStack gap={5}>
        {overviewQuery.isError ? (
          <Text type="supporting">{t("growth.loadFailed")}</Text>
        ) : null}
        {overviewQuery.isLoading ? (
          <Text type="supporting">{t("growth.loading")}</Text>
        ) : null}

        {!overviewQuery.isLoading && pages.length === 0 ? (
          <Card>
            <VStack gap={3}>
              <Heading level={2}>{t("growth.noPages.title")}</Heading>
              <Text>{t("growth.noPages.description")}</Text>
              <Button
                label={t("growth.openChannels")}
                href="/social/channels"
                variant="secondary"
              />
            </VStack>
          </Card>
        ) : null}

        {pages.length > 0 ? (
          <>
            <HStack gap={3} wrap="wrap" vAlign="end">
              <Selector
                label={t("growth.page")}
                value={String(pageId)}
                options={pages.map(page => ({
                  value: String(page.pageId),
                  label: page.pageName,
                }))}
                onChange={setSelectedPageId}
              />
              <Text type="supporting">{selectedPageLabel}</Text>
            </HStack>

            {pageQuery.isLoading ? (
              <Text type="supporting">{t("growth.loading")}</Text>
            ) : null}
            {pageQuery.isError ? (
              <Text type="supporting">{t("growth.loadFailed")}</Text>
            ) : null}

            <TabList
              value={activeGrowthTab}
              onChange={setActiveGrowthTab}
              role="tablist"
              aria-label={t("growth.tabs.label")}
              size="sm"
              layout="hug"
              hasDivider
              overflow="auto"
            >
              <Tab
                id="social-growth-tab-overview"
                value="overview"
                label={t("growth.tabs.overview")}
                panelId="social-growth-panel-overview"
              />
              <Tab
                id="social-growth-tab-page"
                value="page"
                label={t("growth.tabs.page")}
                panelId="social-growth-panel-page"
              />
              <Tab
                id="social-growth-tab-performance"
                value="performance"
                label={t("growth.tabs.performance")}
                panelId="social-growth-panel-performance"
              />
              <Tab
                id="social-growth-tab-products"
                value="products"
                label={t("growth.tabs.products")}
                panelId="social-growth-panel-products"
              />
              <Tab
                id="social-growth-tab-plan"
                value="plan"
                label={t("growth.tabs.plan")}
                panelId="social-growth-panel-plan"
              />
              <Tab
                id="social-growth-tab-automation"
                value="automation"
                label={t("growth.tabs.automation")}
                panelId="social-growth-panel-automation"
              />
              <Tab
                id="social-growth-tab-history"
                value="history"
                label={t("growth.tabs.history")}
                panelId="social-growth-panel-history"
              />
            </TabList>

            <Section
              id="social-growth-panel-overview"
              role="tabpanel"
              aria-labelledby="social-growth-tab-overview"
              aria-label={t("growth.tabs.overview")}
              hidden={activeGrowthTab !== "overview"}
            >
              <VStack gap={3}>
                <Text type="supporting">
                  {t("growth.tabs.overviewDescription")}
                </Text>
                <Heading level={2}>{t("growth.overview.title")}</Heading>
                <Text type="supporting">
                  {t("growth.pageCount", { count: pages.length })}
                </Text>
                <Table
                  data={overviewRows}
                  idKey="pageId"
                  density="compact"
                  textOverflow="truncate"
                  columns={[
                    { key: "page", header: t("growth.overview.page") },
                    {
                      key: "analytics",
                      header: t("growth.overview.analytics"),
                    },
                    {
                      key: "freshness",
                      header: t("growth.overview.freshness"),
                    },
                    { key: "today", header: t("growth.overview.today") },
                    {
                      key: "attention",
                      header: t("growth.overview.attention"),
                    },
                  ]}
                />
                {overviewQuery.data?.unattributedPublishing ? (
                  <Text type="supporting">
                    {t("growth.unattributedPublishing", {
                      count:
                        overviewQuery.data.unattributedPublishing
                          .uploadPostJobs,
                      active:
                        overviewQuery.data.unattributedPublishing
                          .activeUploadWorkerJobs,
                    })}
                  </Text>
                ) : null}
              </VStack>
            </Section>

            {pageData ? (
              <>
                <Section
                  id="social-growth-panel-page"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-page"
                  aria-label={t("growth.tabs.page")}
                  hidden={activeGrowthTab !== "page"}
                >
                  <VStack gap={6}>
                    <Text type="supporting">
                      {t("growth.tabs.pageDescription")}
                    </Text>
                    <VStack gap={3}>
                      <HStack gap={3} wrap="wrap" vAlign="center">
                        <Heading level={2}>
                          {t("growth.readiness.title")}
                        </Heading>
                        <Button
                          label={
                            refreshMutation.isPending
                              ? t("growth.dna.refreshing")
                              : t("growth.dna.refresh")
                          }
                          variant="primary"
                          icon={<RefreshCw />}
                          isLoading={refreshMutation.isPending}
                          onClick={() => refreshMutation.mutate({ pageId })}
                        />
                      </HStack>
                      <Text type="supporting">
                        {pageData.page.readiness?.lastAnalyticsAt
                          ? t("growth.readiness.lastAnalytics", {
                              date: formatDate(
                                pageData.page.readiness.lastAnalyticsAt
                              ),
                            })
                          : t("growth.readiness.noAnalytics")}
                      </Text>
                      <Text type="supporting">
                        {t("growth.readiness.analyticsDays", {
                          count:
                            pageData.page.readiness?.pageAnalyticsDays ?? 0,
                        })}
                        {" · "}
                        {t("growth.readiness.postSnapshots", {
                          count:
                            pageData.page.readiness?.postAnalyticsPosts ?? 0,
                        })}
                        {" · "}
                        {t("growth.readiness.firstData", {
                          date: formatDate(
                            pageData.page.readiness?.firstAnalyticsDate
                          ),
                        })}
                      </Text>
                      {missingAnalyticsSources.length ? (
                        <Banner
                          status="warning"
                          title={t("growth.readiness.optionalSourcesTitle")}
                          description={t(
                            "growth.readiness.optionalSourcesUnavailable",
                            { sources: missingAnalyticsSources.join(", ") }
                          )}
                        />
                      ) : null}
                      {pageData.page.missingScopes.length ? (
                        <Text type="supporting">
                          {t("growth.readiness.missingScopes", {
                            scopes: pageData.page.missingScopes.join(", "),
                          })}
                        </Text>
                      ) : null}
                      <Text type="supporting">
                        {t("growth.unattributedPublishing", {
                          count: pageData.unattributedPublishing.uploadPostJobs,
                          active:
                            pageData.unattributedPublishing
                              .activeUploadWorkerJobs,
                        })}
                      </Text>
                    </VStack>

                    {refreshMutation.isError ? (
                      <Text type="supporting">
                        {t("growth.dna.refreshFailed")}
                      </Text>
                    ) : null}
                    {refreshMutation.data ? (
                      <Text type="supporting">
                        {t("growth.dna.refreshSuccess", {
                          version: refreshMutation.data.version,
                        })}
                      </Text>
                    ) : null}

                    <VStack gap={3}>
                      <HStack gap={3} wrap="wrap" vAlign="center">
                        <Heading level={2}>{t("growth.dna.title")}</Heading>
                        <Text type="supporting">
                          {t("growth.dna.csvPerformanceSummary", {
                            count: csvReport?.importedPosts ?? 0,
                          })}
                        </Text>
                        <Button
                          label={t("growth.dna.viewPostPerformance")}
                          variant="secondary"
                          onClick={() => setActiveGrowthTab("performance")}
                        />
                      </HStack>
                      <HStack gap={3} wrap="wrap">
                        <Text type="supporting">
                          {dna?.version
                            ? t("growth.dna.version", {
                                version: dna.version,
                                date: formatDate(dna.generatedAt),
                              })
                            : t("growth.dna.notSaved")}
                        </Text>
                        <Text type="supporting">
                          {t("growth.dna.confidence", {
                            value: dna?.confidence ?? "unavailable",
                          })}
                        </Text>
                        <Text type="supporting">
                          {t("growth.dna.window", {
                            from: formatDate(dna?.observed.window.from),
                            to: formatDate(dna?.observed.window.to),
                          })}
                        </Text>
                      </HStack>
                      <VStack gap={2}>
                        <Heading level={3}>
                          {t("growth.dna.dimensions.title")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.dna.dimensions.description")}
                        </Text>
                        <Table
                          data={dnaDimensionRows}
                          idKey="key"
                          density="compact"
                          textOverflow="truncate"
                          columns={[
                            {
                              key: "dimension",
                              header: t("growth.dna.dimensions.dimension"),
                            },
                            {
                              key: "status",
                              header: t("growth.dna.dimensions.status"),
                            },
                            {
                              key: "confidence",
                              header: t("growth.dna.dimensions.confidence"),
                            },
                            {
                              key: "coverage",
                              header: t("growth.dna.dimensions.coverage"),
                            },
                            {
                              key: "period",
                              header: t("growth.dna.dimensions.window"),
                            },
                            {
                              key: "freshness",
                              header: t("growth.dna.dimensions.freshness"),
                            },
                            {
                              key: "sources",
                              header: t("growth.dna.dimensions.sources"),
                            },
                          ]}
                        />
                      </VStack>
                      <Heading level={3}>
                        {t("growth.dna.performanceTitle")}
                      </Heading>
                      <Grid columns={{ minWidth: 190, max: 4 }} gap={3}>
                        {[
                          [
                            "views",
                            t("growth.dna.views"),
                            dna?.observed.metrics.views,
                          ],
                          [
                            "likes",
                            t("growth.dna.likes"),
                            dna?.observed.metrics.likes,
                          ],
                          [
                            "engagements",
                            t("growth.dna.engagements"),
                            dna?.observed.metrics.engagements,
                          ],
                          [
                            "follows",
                            t("growth.dna.follows"),
                            dna?.observed.metrics.follows,
                          ],
                          [
                            "averageViews",
                            t("growth.dna.averageViews"),
                            dna?.observed.metrics.averageViewsPerPost,
                          ],
                          [
                            "normalizedViews",
                            t("growth.dna.ageNormalizedViews"),
                            dna?.observed.metrics.ageNormalizedViewsPerPostDay,
                          ],
                        ].map(([key, label, value]) => (
                          <Card key={String(key)}>
                            <VStack gap={1}>
                              <Text type="label">{String(label)}</Text>
                              <Heading level={3}>
                                {value ? formatNumber(value.value, 1) : "—"}
                              </Heading>
                              {value ? (
                                <Text type="supporting">
                                  {metricLabel(value, t)}
                                </Text>
                              ) : null}
                            </VStack>
                          </Card>
                        ))}
                      </Grid>
                      <Heading level={3}>
                        {t("growth.dna.ageWindows.title")}
                      </Heading>
                      <Text type="supporting">
                        {t("growth.dna.ageWindows.description")}
                      </Text>
                      <Table
                        data={(
                          dna?.observed.audiencePerformanceWindows ?? []
                        ).map(window => ({
                          age: t("growth.dna.ageWindows.age", {
                            days: window.targetAgeDays,
                          }),
                          samples: t("growth.dna.ageWindows.samples", {
                            snapshots: window.snapshotPosts,
                            eligible: window.eligiblePosts,
                          }),
                          views:
                            window.metrics.views.value === null
                              ? t(
                                  `growth.overview.${window.metrics.views.availability}`
                                )
                              : `${formatNumber(window.metrics.views.value, 1)} · ${t(`growth.overview.${window.metrics.views.availability}`)}`,
                          likes:
                            window.metrics.likes.value === null
                              ? t(
                                  `growth.overview.${window.metrics.likes.availability}`
                                )
                              : `${formatNumber(window.metrics.likes.value, 1)} · ${t(`growth.overview.${window.metrics.likes.availability}`)}`,
                          capturedAt: window.capturedAt.to
                            ? formatTimestamp(window.capturedAt.to)
                            : t("growth.dna.ageWindows.unknown"),
                        }))}
                        idKey="age"
                        density="compact"
                        textOverflow="truncate"
                        columns={[
                          {
                            key: "age",
                            header: t("growth.dna.ageWindows.window"),
                          },
                          {
                            key: "samples",
                            header: t("growth.dna.ageWindows.samplesLabel"),
                          },
                          { key: "views", header: t("growth.dna.views") },
                          { key: "likes", header: t("growth.dna.likes") },
                          {
                            key: "capturedAt",
                            header: t("growth.dna.ageWindows.capturedAt"),
                          },
                        ]}
                      />
                      <VStack gap={2}>
                        <Heading level={3}>
                          {t("growth.diagnostics.title")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.diagnostics.description", {
                            status: t(
                              `growth.overview.${diagnostics?.availability ?? "unavailable"}`
                            ),
                          })}
                        </Text>
                        {diagnosticRows.length ? (
                          <Table
                            data={diagnosticRows}
                            idKey="id"
                            density="compact"
                            textOverflow="truncate"
                            columns={[
                              {
                                key: "kind",
                                header: t("growth.diagnostics.type"),
                              },
                              {
                                key: "finding",
                                header: t("growth.diagnostics.finding"),
                              },
                              {
                                key: "evidence",
                                header: t("growth.diagnostics.evidence"),
                              },
                              {
                                key: "action",
                                header: t("growth.diagnostics.nextStep"),
                                renderCell: row =>
                                  row.actionable ? (
                                    <Button
                                      label={t("growth.diagnostics.openPlan")}
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => setActiveGrowthTab("plan")}
                                    />
                                  ) : null,
                              },
                            ]}
                          />
                        ) : (
                          <Text type="supporting">
                            {t("growth.diagnostics.noEvidence")}
                          </Text>
                        )}
                      </VStack>
                      <Text type="supporting">
                        {t("growth.dna.identity")}:{" "}
                        {dna?.observed.pageIdentity.name ||
                          t("growth.valueUnknown")}
                      </Text>
                      <Text type="supporting">
                        {t("growth.dna.category")}:{" "}
                        {dna?.observed.pageIdentity.category ||
                          t("growth.valueUnknown")}
                      </Text>
                      <Text type="supporting">
                        {t("growth.dna.publishedPosts", {
                          count: dna?.observed.content.publishedPosts ?? 0,
                        })}
                        {" · "}
                        {t("growth.dna.snapshotPosts", {
                          count: dna?.observed.content.snapshotPosts ?? 0,
                        })}
                      </Text>
                      <Text type="supporting">
                        {t("growth.dna.formats")}:{" "}
                        {Object.entries(dna?.observed.content.formatMix ?? {})
                          .map(([format, count]) => `${format} (${count})`)
                          .join(", ") || t("growth.valueUnknown")}
                      </Text>
                      <Text type="supporting">
                        {t("growth.dna.categories")}:{" "}
                        {dna?.observed.content.topProductCategories.join(
                          ", "
                        ) || t("growth.valueUnknown")}
                      </Text>
                      <Text type="supporting">
                        {t("growth.dna.hypotheses")}
                      </Text>
                    </VStack>

                    <VStack gap={3}>
                      <HStack gap={3} wrap="wrap" vAlign="center">
                        <Heading level={2}>
                          {t("growth.strategy.title")}
                        </Heading>
                        {!editing ? (
                          <Button
                            label={t("growth.strategy.edit")}
                            variant="secondary"
                            onClick={() => setEditing(true)}
                          />
                        ) : null}
                      </HStack>
                      {pageData.growthStrategy.version === null ? (
                        <Text type="supporting">
                          {t("growth.strategy.suggested")}
                        </Text>
                      ) : (
                        <Text type="supporting">
                          {t("growth.strategy.version", {
                            version: pageData.growthStrategy.version,
                            origin: pageData.growthStrategy.origin,
                          })}
                        </Text>
                      )}
                      {!editing ? (
                        <VStack gap={3}>
                          <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.channelConcept")}
                                </Text>
                                <Text>
                                  {draft.channelConcept ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.primaryAudience")}
                                </Text>
                                <Text>
                                  {draft.primaryAudience ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.positioning")}
                                </Text>
                                <Text>
                                  {draft.positioning || t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.primaryCategories")}
                                </Text>
                                <Text>
                                  {draft.primaryContentCategories.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.productCategories")}
                                </Text>
                                <Text>
                                  {draft.productCategoryPreferences.join(
                                    ", "
                                  ) || t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.frequency")}
                                </Text>
                                <Text>
                                  {draft.publishingFrequencyPerWeek === null
                                    ? t("growth.valueNotSet")
                                    : formatNumber(
                                        draft.publishingFrequencyPerWeek,
                                        1
                                      )}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.contentObjectives")}
                                </Text>
                                <Text>
                                  {draft.contentObjectives?.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.growthObjectives")}
                                </Text>
                                <Text>
                                  {draft.growthObjectives?.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.commerceObjectives")}
                                </Text>
                                <Text>
                                  {draft.commerceObjectives?.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.brandVoice")}
                                </Text>
                                <Text>
                                  {draft.brandVoice?.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.growthCommerceWeighting")}
                                </Text>
                                <Text>
                                  {t("growth.strategy.weightingValue", {
                                    growth:
                                      draft.growthCommerceWeighting?.growth ??
                                      70,
                                    commerce:
                                      draft.growthCommerceWeighting?.commerce ??
                                      30,
                                  })}
                                </Text>
                              </VStack>
                            </Card>
                          </Grid>
                          <Heading level={3}>
                            {t("growth.strategy.dramaTitle")}
                          </Heading>
                          <Grid columns={{ minWidth: 240, max: 3 }} gap={3}>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.dramaUniverse")}
                                </Text>
                                <Text>
                                  {draft.dramaUniverse ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.characters")}
                                </Text>
                                <Text>
                                  {draft.characterPreferences.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.series")}
                                </Text>
                                <Text>
                                  {draft.seriesPreferences.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.creativePreferences")}
                                </Text>
                                <Text>
                                  {draft.creativePreferences.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t(
                                    "growth.strategy.naturalProductIntegration"
                                  )}
                                </Text>
                                <Text>
                                  {draft.naturalProductIntegration ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                          </Grid>
                          <Text type="supporting">
                            {t("growth.strategy.ownerInstructions")}:{" "}
                            {draft.ownerInstructions || t("growth.valueNotSet")}
                          </Text>
                          <Heading level={3}>
                            {t("growth.strategy.experimentsTitle")}
                          </Heading>
                          <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.expansionCategories")}
                                </Text>
                                <Text>
                                  {draft.expansionCategories.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.mediaFormats")}
                                </Text>
                                <Text>
                                  {draft.mediaFormatPreferences.join(", ") ||
                                    t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.modeDistribution")}
                                </Text>
                                <Text>
                                  {contentModeMix || t("growth.valueNotSet")}
                                </Text>
                              </VStack>
                            </Card>
                            <Card>
                              <VStack gap={2}>
                                <Text type="label">
                                  {t("growth.strategy.experimentalAllocation")}
                                </Text>
                                <Text>
                                  {draft.experimentalContentAllocationPercent ===
                                  null
                                    ? t("growth.valueNotSet")
                                    : `${formatNumber(draft.experimentalContentAllocationPercent)}%`}
                                </Text>
                              </VStack>
                            </Card>
                          </Grid>
                        </VStack>
                      ) : (
                        <VStack gap={3}>
                          <Grid columns={{ minWidth: 260, max: 2 }} gap={3}>
                            <TextInput
                              label={t("growth.strategy.pageIdentity")}
                              value={draft.pageIdentity ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  pageIdentity: value || null,
                                }))
                              }
                            />
                            <TextInput
                              label={t("growth.strategy.frequency")}
                              value={
                                draft.publishingFrequencyPerWeek === null
                                  ? ""
                                  : String(draft.publishingFrequencyPerWeek)
                              }
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  publishingFrequencyPerWeek: value.trim()
                                    ? Number(value)
                                    : null,
                                }))
                              }
                            />
                            <TextArea
                              label={t("growth.strategy.channelConcept")}
                              value={draft.channelConcept ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  channelConcept: value || null,
                                }))
                              }
                              rows={3}
                              maxLength={1200}
                            />
                            <TextArea
                              label={t("growth.strategy.primaryAudience")}
                              value={draft.primaryAudience ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  primaryAudience: value || null,
                                }))
                              }
                              rows={3}
                              maxLength={800}
                            />
                            <TextArea
                              label={t("growth.strategy.contentObjectives")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.contentObjectives ?? [])}
                              onChange={value =>
                                setArrayField("contentObjectives", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.growthObjectives")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.growthObjectives ?? [])}
                              onChange={value =>
                                setArrayField("growthObjectives", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.commerceObjectives")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.commerceObjectives ?? [])}
                              onChange={value =>
                                setArrayField("commerceObjectives", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.brandVoice")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.brandVoice ?? [])}
                              onChange={value =>
                                setArrayField("brandVoice", value)
                              }
                              rows={2}
                            />
                            <TextInput
                              label={t("growth.strategy.growthWeight")}
                              value={String(
                                draft.growthCommerceWeighting?.growth ?? 70
                              )}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  growthCommerceWeighting: {
                                    growth: value.trim() ? Number(value) : 70,
                                    commerce:
                                      current.growthCommerceWeighting
                                        ?.commerce ?? 30,
                                  },
                                }))
                              }
                            />
                            <TextInput
                              label={t("growth.strategy.commerceWeight")}
                              value={String(
                                draft.growthCommerceWeighting?.commerce ?? 30
                              )}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  growthCommerceWeighting: {
                                    growth:
                                      current.growthCommerceWeighting?.growth ??
                                      70,
                                    commerce: value.trim() ? Number(value) : 30,
                                  },
                                }))
                              }
                            />
                            <TextArea
                              label={t("growth.strategy.positioning")}
                              value={draft.positioning ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  positioning: value || null,
                                }))
                              }
                              rows={3}
                              maxLength={1200}
                            />
                            <TextArea
                              label={t("growth.strategy.primaryCategories")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.primaryContentCategories)}
                              onChange={value =>
                                setArrayField("primaryContentCategories", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.expansionCategories")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.expansionCategories)}
                              onChange={value =>
                                setArrayField("expansionCategories", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.productCategories")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(
                                draft.productCategoryPreferences
                              )}
                              onChange={value =>
                                setArrayField(
                                  "productCategoryPreferences",
                                  value
                                )
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.mediaFormats")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.mediaFormatPreferences)}
                              onChange={value =>
                                setArrayField("mediaFormatPreferences", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.characters")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.characterPreferences)}
                              onChange={value =>
                                setArrayField("characterPreferences", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.series")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.seriesPreferences)}
                              onChange={value =>
                                setArrayField("seriesPreferences", value)
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.creativePreferences")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(draft.creativePreferences)}
                              onChange={value =>
                                setArrayField("creativePreferences", value)
                              }
                              rows={3}
                            />
                            <TextArea
                              label={t("growth.strategy.dramaUniverse")}
                              value={draft.dramaUniverse ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  dramaUniverse: value || null,
                                }))
                              }
                              rows={3}
                              maxLength={1200}
                            />
                            <TextArea
                              label={t(
                                "growth.strategy.preferredPresentationStyles"
                              )}
                              description={t("growth.strategy.listHint")}
                              value={listValues(
                                draft.preferredPresentationStyles ?? []
                              )}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  preferredPresentationStyles:
                                    splitValues(value),
                                }))
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t("growth.strategy.preferredContentTypes")}
                              description={t("growth.strategy.listHint")}
                              value={listValues(
                                draft.preferredContentTypes ?? []
                              )}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  preferredContentTypes: splitValues(value),
                                }))
                              }
                              rows={2}
                            />
                            <TextArea
                              label={t(
                                "growth.strategy.naturalProductIntegration"
                              )}
                              value={draft.naturalProductIntegration ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  naturalProductIntegration: value || null,
                                }))
                              }
                              rows={3}
                              maxLength={1200}
                            />
                            <TextArea
                              label={t("growth.strategy.ownerInstructions")}
                              value={draft.ownerInstructions ?? ""}
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  ownerInstructions: value || null,
                                }))
                              }
                              rows={4}
                              maxLength={2000}
                            />
                            <TextInput
                              label={t(
                                "growth.strategy.experimentalAllocation"
                              )}
                              value={
                                draft.experimentalContentAllocationPercent ===
                                null
                                  ? ""
                                  : String(
                                      draft.experimentalContentAllocationPercent
                                    )
                              }
                              onChange={value =>
                                setDraft(current => ({
                                  ...current,
                                  experimentalContentAllocationPercent:
                                    value.trim() ? Number(value) : null,
                                }))
                              }
                            />
                            <TextArea
                              label={t("growth.strategy.modeDistribution")}
                              value={modeDistributionText}
                              onChange={setModeDistributionText}
                              rows={4}
                            />
                            <TextArea
                              label={t("growth.strategy.contentMixPreferences")}
                              description={t(
                                "growth.strategy.modeDistributionHint"
                              )}
                              value={contentMixText}
                              onChange={setContentMixText}
                              rows={4}
                            />
                            <TextArea
                              label={t("growth.strategy.userOverrides")}
                              value={userOverridesText}
                              onChange={setUserOverridesText}
                              rows={4}
                            />
                          </Grid>
                          {formError ? (
                            <Text type="supporting">{formError}</Text>
                          ) : null}
                          <HStack gap={2} wrap="wrap">
                            <Button
                              label={
                                saveMutation.isPending
                                  ? t("growth.strategy.saving")
                                  : t("growth.strategy.save")
                              }
                              variant="primary"
                              isLoading={saveMutation.isPending}
                              onClick={saveStrategy}
                            />
                            <Button
                              label={t("growth.strategy.cancel")}
                              variant="secondary"
                              isDisabled={saveMutation.isPending}
                              onClick={() => {
                                setEditing(false);
                                const current =
                                  pageData.growthStrategy.strategy;
                                setDraft(current);
                                setModeDistributionText(
                                  JSON.stringify(
                                    current.contentModeDistribution,
                                    null,
                                    2
                                  )
                                );
                                setContentMixText(
                                  JSON.stringify(
                                    current.contentMixPreferences ?? {},
                                    null,
                                    2
                                  )
                                );
                                setUserOverridesText(
                                  JSON.stringify(current.userOverrides, null, 2)
                                );
                                setFormError("");
                              }}
                            />
                          </HStack>
                        </VStack>
                      )}
                      {savedMessage ? (
                        <Text type="supporting">{savedMessage}</Text>
                      ) : null}
                    </VStack>
                  </VStack>
                </Section>

                <Section
                  id="social-growth-panel-performance"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-performance"
                  aria-label={t("growth.tabs.performance")}
                  hidden={activeGrowthTab !== "performance"}
                >
                  <VStack gap={6}>
                    <VStack gap={2}>
                      <Heading level={2}>
                        {t("growth.performance.title")}
                      </Heading>
                      <Text type="supporting">
                        {t("growth.performance.description")}
                      </Text>
                    </VStack>

                    <Card>
                      <VStack gap={3}>
                        <Heading level={3}>
                          {t("growth.performance.metaSyncTitle")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.performance.metaSyncDescription")}
                        </Text>
                        <HStack gap={3} wrap="wrap" vAlign="end">
                          <Selector
                            label={t("growth.performance.syncRange")}
                            value={analyticsDays}
                            options={[30, 60, 90].map(days => ({
                              value: String(days),
                              label: t("growth.performance.days", { days }),
                            }))}
                            onChange={setAnalyticsDays}
                          />
                          <Button
                            label={
                              activeAnalyticsJobId ||
                              analyticsSyncMutation.isPending
                                ? t("growth.performance.syncWorking")
                                : t("growth.performance.syncNow")
                            }
                            variant="primary"
                            isLoading={
                              Boolean(activeAnalyticsJobId) ||
                              analyticsSyncMutation.isPending
                            }
                            onClick={syncPageAnalytics}
                          />
                          <Button
                            label={t("growth.dna.refresh")}
                            variant="secondary"
                            isLoading={refreshMutation.isPending}
                            onClick={() => refreshMutation.mutate({ pageId })}
                          />
                        </HStack>
                        {analyticsSyncMessage ? (
                          <Text type="supporting">{analyticsSyncMessage}</Text>
                        ) : null}
                      </VStack>
                    </Card>

                    <Card>
                      <VStack gap={3}>
                        <Heading level={3}>
                          {t("growth.performance.csvTitle")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.performance.csvDescription")}
                        </Text>
                        <FileInput
                          label={t("growth.performance.csvFile")}
                          description={t(
                            "growth.performance.csvFileDescription"
                          )}
                          value={csvFile}
                          onChange={handleCsvFileChange}
                          accept=".csv,text/csv"
                          maxSize={5 * 1024 * 1024}
                          mode="dropzone"
                          status={
                            csvMessage && !csvPreviewMutation.data
                              ? {
                                  type: csvImportMutation.isError
                                    ? "error"
                                    : "warning",
                                  message: csvMessage,
                                }
                              : undefined
                          }
                          statusVariant="detached"
                        />
                        <HStack gap={3} wrap="wrap" vAlign="end">
                          <TextInput
                            label={t("growth.performance.timezone")}
                            value={csvTimezone}
                            onChange={setCsvTimezone}
                          />
                          <Button
                            label={
                              csvPreviewMutation.isPending
                                ? t("growth.performance.previewWorking")
                                : t("growth.performance.preview")
                            }
                            variant="secondary"
                            isLoading={csvPreviewMutation.isPending}
                            isDisabled={!csvFile || !csvText}
                            onClick={previewCsv}
                          />
                          {csvPreviewMutation.data?.matchedRows ? (
                            <Button
                              label={
                                csvImportMutation.isPending
                                  ? t("growth.performance.importWorking")
                                  : t("growth.performance.import")
                              }
                              variant="primary"
                              isLoading={csvImportMutation.isPending}
                              onClick={importCsv}
                            />
                          ) : null}
                        </HStack>
                        {csvMessage && csvPreviewMutation.data ? (
                          <Text type="supporting">{csvMessage}</Text>
                        ) : null}
                        {csvPreviewMutation.isError ? (
                          <Text type="supporting">
                            {csvPreviewMutation.error?.message.includes(
                              "SOCIAL_ANALYTICS_CSV_PAGE_ID_MISMATCH"
                            )
                              ? t("growth.performance.csvPageMismatch")
                              : t("growth.performance.previewFailed")}
                          </Text>
                        ) : null}
                        {csvPreviewMutation.data ? (
                          <VStack gap={3}>
                            <Text type="supporting">
                              {t("growth.performance.previewSummary", {
                                rows: csvPreviewMutation.data.rowCount,
                                matched: csvPreviewMutation.data.matchedRows,
                                unmatched:
                                  csvPreviewMutation.data.unmatchedRows,
                                ambiguous:
                                  csvPreviewMutation.data.ambiguousRows,
                                rejected:
                                  csvPreviewMutation.data.rejectedRows.length,
                              })}
                            </Text>
                            {csvPreviewMutation.data.pageIdentityMismatch ? (
                              <Text type="supporting">
                                {t(
                                  csvPreviewMutation.data.pageIdentityMismatch
                                    .identitySource === "csv_page_name"
                                    ? "growth.performance.csvPageMismatchVerifiedByName"
                                    : "growth.performance.csvPageMismatchVerified",
                                  {
                                    csvPageIds:
                                      csvPreviewMutation.data.pageIdentityMismatch.csvPageIds.join(
                                        ", "
                                      ),
                                    selectedPageId:
                                      csvPreviewMutation.data.pageIdentityMismatch
                                        .selectedProviderPageId,
                                    verified:
                                      csvPreviewMutation.data.pageIdentityMismatch
                                        .verifiedRows,
                                  }
                                )}
                              </Text>
                            ) : null}
                            <Text type="supporting">
                              {t("growth.performance.csvIdentityWarning")}
                            </Text>
                            <Table
                              data={csvPreviewMutation.data.previewRows.map(
                                row => {
                                  const metric = (name: string) =>
                                    row.metrics.find(
                                      item =>
                                        item.canonicalName === name &&
                                        item.status === "available"
                                    );
                                  return {
                                    row: formatNumber(row.rowNumber),
                                    status: t(
                                      `growth.performance.rowStatus.${row.status}`
                                    ),
                                    postId: row.providerPostId || "—",
                                    contentType:
                                      row.contentType ||
                                      t("growth.performance.unknown"),
                                    views: formatNumber(metric("views")?.value),
                                    reach: formatNumber(metric("reach")?.value),
                                    impressions: formatNumber(
                                      metric("impressions")?.value
                                    ),
                                    engagements: formatNumber(
                                      metric("engagements")?.value
                                    ),
                                    likes: formatNumber(
                                      metric("reactions")?.value
                                    ),
                                    comments: formatNumber(
                                      metric("comments")?.value
                                    ),
                                    shares: formatNumber(metric("shares")?.value),
                                    follows: formatNumber(
                                      metric("follows")?.value
                                    ),
                                    averageWatchTime: formatNumber(
                                      metric("average_watch_time")?.value,
                                      2
                                    ),
                                    watchTime: formatNumber(
                                      metric("watch_time")?.value,
                                      2
                                    ),
                                    revenue: formatNumber(
                                      metric("revenue")?.value,
                                      2
                                    ),
                                    contentMonetizationRevenue: formatNumber(
                                      metric("content_monetization_revenue")
                                        ?.value,
                                      2
                                    ),
                                  };
                                }
                              )}
                              idKey="row"
                              density="compact"
                              textOverflow="truncate"
                              columns={[
                                {
                                  key: "row",
                                  header: t("growth.performance.csvRow"),
                                },
                                {
                                  key: "status",
                                  header: t("growth.performance.csvStatus"),
                                },
                                {
                                  key: "postId",
                                  header: t("growth.performance.postId"),
                                },
                                {
                                  key: "contentType",
                                  header: t("growth.performance.contentType"),
                                },
                                {
                                  key: "views",
                                  header: t("growth.performance.metric.views"),
                                },
                                {
                                  key: "reach",
                                  header: t("growth.performance.metric.reach"),
                                },
                                {
                                  key: "impressions",
                                  header: t(
                                    "growth.performance.metric.impressions"
                                  ),
                                },
                                {
                                  key: "engagements",
                                  header: t(
                                    "growth.performance.metric.engagements"
                                  ),
                                },
                                {
                                  key: "likes",
                                  header: t(
                                    "growth.performance.metric.reactions"
                                  ),
                                },
                                {
                                  key: "comments",
                                  header: t(
                                    "growth.performance.metric.comments"
                                  ),
                                },
                                {
                                  key: "shares",
                                  header: t("growth.performance.metric.shares"),
                                },
                                {
                                  key: "follows",
                                  header: t(
                                    "growth.performance.metric.follows"
                                  ),
                                },
                                {
                                  key: "averageWatchTime",
                                  header: t(
                                    "growth.performance.metric.average_watch_time"
                                  ),
                                },
                                {
                                  key: "watchTime",
                                  header: t(
                                    "growth.performance.metric.watch_time"
                                  ),
                                },
                                {
                                  key: "revenue",
                                  header: t(
                                    "growth.performance.metric.revenue"
                                  ),
                                },
                                {
                                  key: "contentMonetizationRevenue",
                                  header: t(
                                    "growth.performance.metric.content_monetization_revenue"
                                  ),
                                },
                              ]}
                            />
                          </VStack>
                        ) : null}
                      </VStack>
                    </Card>

                    <VStack gap={3}>
                      <HStack gap={3} wrap="wrap" vAlign="center">
                        <Heading level={3}>
                          {t("growth.performance.importedTitle")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.performance.importedCount", {
                            count: csvReport?.importedPosts ?? 0,
                          })}
                        </Text>
                      </HStack>
                      {csvReport?.importedPosts ? (
                        <>
                          <Text type="supporting">
                            {t("growth.performance.importedRange", {
                              from: formatDate(csvReport.publishedAt.from),
                              to: formatDate(csvReport.publishedAt.to),
                            })}
                          </Text>
                          <Text type="supporting">
                            {t("growth.performance.sourceFiles", {
                              files: csvReport.sourceFiles
                                .map(
                                  file =>
                                    `${file.name || t("growth.performance.csvSource")} · ${formatNumber(file.rows)} · ${formatTimestamp(file.importedAt)}`
                                )
                                .join("; "),
                            })}
                          </Text>
                          <Grid columns={{ minWidth: 230, max: 3 }} gap={3}>
                            {csvMetricSummaryRows.map(row => (
                              <Card key={row.id}>
                                <VStack gap={1}>
                                  <Text type="label">{row.metric}</Text>
                                  <Heading level={3}>{row.total}</Heading>
                                  <Text type="supporting">
                                    {t("growth.performance.metricSummary", {
                                      mean: row.mean,
                                      median: row.median,
                                      coverage: row.coverage,
                                    })}
                                  </Text>
                                  <Text type="supporting">{row.scope}</Text>
                                </VStack>
                              </Card>
                            ))}
                            <Card>
                              <VStack gap={1}>
                                <Text type="label">
                                  {t("growth.performance.followsPer1000Views")}
                                </Text>
                                <Heading level={3}>
                                  {formatNumber(csvFollowRate?.value, 2)}
                                </Heading>
                                <Text type="supporting">
                                  {t("growth.performance.metricCoverage", {
                                    samples: csvFollowRate?.sampleCount ?? 0,
                                    eligible: csvReport.importedPosts,
                                  })}
                                </Text>
                                <Text type="supporting">
                                  {t("growth.performance.rateDefinition")}
                                </Text>
                              </VStack>
                            </Card>
                          </Grid>
                          <Heading level={3}>
                            {t("growth.performance.byFormatTitle")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.performance.cohortDescription")}
                          </Text>
                          <Table
                            data={csvCohortRows}
                            idKey="contentType"
                            density="compact"
                            textOverflow="truncate"
                            columns={[
                              {
                                key: "contentType",
                                header: t("growth.performance.contentType"),
                              },
                              {
                                key: "posts",
                                header: t("growth.performance.posts"),
                              },
                              {
                                key: "views",
                                header: t("growth.performance.metric.views"),
                              },
                              {
                                key: "follows",
                                header: t("growth.performance.metric.follows"),
                              },
                              {
                                key: "watchTime",
                                header: t(
                                  "growth.performance.metric.average_watch_time"
                                ),
                              },
                            ]}
                          />
                          <Heading level={3}>
                            {t("growth.performance.hashtagTitle")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.performance.hashtagDescription", {
                              captions: csvReport.captionPosts,
                              posts: csvReport.importedPosts,
                            })}
                          </Text>
                          {csvHashtagRows.length ? (
                            <Table
                              data={sortedCsvHashtagRows}
                              idKey="hashtag"
                              density="compact"
                              textOverflow="truncate"
                              plugins={{ sort: csvHashtagSortPlugin }}
                              columns={[
                                {
                                  key: "hashtag",
                                  header: t("growth.pageKeywords.hashtag"),
                                  sortable: true,
                                },
                                {
                                  key: "posts",
                                  header: t("growth.performance.posts"),
                                  sortable: true,
                                  renderCell: row => formatNumber(row.posts),
                                },
                                {
                                  key: "contentTypes",
                                  header: t("growth.performance.contentType"),
                                  sortable: true,
                                },
                                {
                                  key: "views",
                                  header: t("growth.performance.metric.views"),
                                  sortable: { sortKey: "viewsSortValue" },
                                },
                                {
                                  key: "follows",
                                  header: t(
                                    "growth.performance.metric.follows"
                                  ),
                                  sortable: { sortKey: "followsSortValue" },
                                },
                                {
                                  key: "followRate",
                                  header: t(
                                    "growth.performance.followsPer1000Views"
                                  ),
                                  sortable: { sortKey: "followRateSortValue" },
                                },
                              ]}
                            />
                          ) : (
                            <Text type="supporting">
                              {t("growth.performance.noHashtagData")}
                            </Text>
                          )}
                          <Heading level={3}>
                            {t("growth.performance.postingTimeTitle")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.performance.postingTimeDescription")}
                          </Text>
                          <Text type="supporting">
                            {bestCsvPostingWindow
                              ? t("growth.performance.postingTimeCandidate", {
                                  time: `${String(bestCsvPostingWindow.startHour).padStart(2, "0")}:00–${String(bestCsvPostingWindow.endHour).padStart(2, "0")}:59`,
                                  views: formatNumber(
                                    bestCsvPostingWindow.views.median,
                                    1
                                  ),
                                  samples:
                                    bestCsvPostingWindow.views.sampleCount,
                                })
                              : t("growth.performance.postingTimeInsufficient")}
                          </Text>
                          <Table
                            data={csvPostingTimeRows}
                            idKey="time"
                            density="compact"
                            textOverflow="truncate"
                            columns={[
                              {
                                key: "time",
                                header: t("growth.performance.postingTime"),
                              },
                              {
                                key: "posts",
                                header: t("growth.performance.posts"),
                              },
                              {
                                key: "views",
                                header: t("growth.performance.medianViews"),
                                sortable: { sortKey: "viewsSortValue" },
                              },
                            ]}
                          />
                          <Heading level={3}>
                            {t("growth.performance.dailyTitle")}
                          </Heading>
                          <Table
                            data={recentCsvDays}
                            idKey="date"
                            density="compact"
                            textOverflow="truncate"
                            columns={[
                              {
                                key: "date",
                                header: t("growth.performance.published"),
                              },
                              {
                                key: "posts",
                                header: t("growth.performance.posts"),
                              },
                              {
                                key: "views",
                                header: t("growth.performance.totalViews"),
                              },
                              {
                                key: "viewSamples",
                                header: t(
                                  "growth.performance.metricCoverageLabel"
                                ),
                              },
                              {
                                key: "medianViews",
                                header: t("growth.performance.medianViews"),
                              },
                              {
                                key: "follows",
                                header: t("growth.performance.metric.follows"),
                              },
                            ]}
                          />
                          <Heading level={3}>
                            {t("growth.performance.topPostsTitle")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.performance.topPostsDescription", {
                              shown: Math.min(30, csvTopPostRows.length),
                              total: csvReport.importedPosts,
                            })}
                          </Text>
                          <Table
                            data={sortedCsvTopPosts.slice(0, 30)}
                            idKey="postId"
                            density="compact"
                            textOverflow="truncate"
                            plugins={{ sort: csvTopPostsSortPlugin }}
                            columns={[
                              {
                                key: "title",
                                header: t("growth.performance.post"),
                                sortable: { sortKey: "titleSortValue" },
                              },
                              {
                                key: "published",
                                header: t("growth.performance.published"),
                                sortable: { sortKey: "publishedSortValue" },
                              },
                              {
                                key: "contentType",
                                header: t("growth.performance.contentType"),
                                sortable: { sortKey: "contentTypeSortValue" },
                              },
                              {
                                key: "views",
                                header: t("growth.performance.metric.views"),
                                sortable: { sortKey: "viewsSortValue" },
                              },
                              {
                                key: "reach",
                                header: t("growth.performance.metric.reach"),
                                sortable: { sortKey: "reachSortValue" },
                              },
                              {
                                key: "impressions",
                                header: t(
                                  "growth.performance.metric.impressions"
                                ),
                                sortable: { sortKey: "impressionsSortValue" },
                              },
                              {
                                key: "engagements",
                                header: t(
                                  "growth.performance.metric.engagements"
                                ),
                                sortable: { sortKey: "engagementsSortValue" },
                              },
                              {
                                key: "likes",
                                header: t(
                                  "growth.performance.metric.reactions"
                                ),
                                sortable: { sortKey: "likesSortValue" },
                              },
                              {
                                key: "comments",
                                header: t("growth.performance.metric.comments"),
                                sortable: { sortKey: "commentsSortValue" },
                              },
                              {
                                key: "shares",
                                header: t("growth.performance.metric.shares"),
                                sortable: { sortKey: "sharesSortValue" },
                              },
                              {
                                key: "saves",
                                header: t("growth.performance.metric.saves"),
                                sortable: { sortKey: "savesSortValue" },
                              },
                              {
                                key: "follows",
                                header: t("growth.performance.metric.follows"),
                                sortable: { sortKey: "followsSortValue" },
                              },
                              {
                                key: "averageWatchTime",
                                header: t(
                                  "growth.performance.metric.average_watch_time"
                                ),
                                sortable: { sortKey: "averageWatchTimeSortValue" },
                              },
                              {
                                key: "watchTime",
                                header: t("growth.performance.metric.watch_time"),
                                sortable: { sortKey: "watchTimeSortValue" },
                              },
                              {
                                key: "revenue",
                                header: t("growth.performance.metric.revenue"),
                                sortable: { sortKey: "revenueSortValue" },
                              },
                              {
                                key: "contentMonetizationRevenue",
                                header: t(
                                  "growth.performance.metric.content_monetization_revenue"
                                ),
                                sortable: {
                                  sortKey: "contentMonetizationRevenueSortValue",
                                },
                              },
                              {
                                key: "source",
                                header: t("growth.performance.csvSource"),
                              },
                            ]}
                          />
                        </>
                      ) : (
                        <Text type="supporting">
                          {t("growth.performance.noImportedData")}
                        </Text>
                      )}
                    </VStack>
                  </VStack>
                </Section>

                <Section
                  id="social-growth-panel-plan"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-plan"
                  aria-label={t("growth.tabs.plan")}
                  hidden={activeGrowthTab !== "plan"}
                >
                  <VStack gap={6}>
                    <Text type="supporting">
                      {t("growth.tabs.planDescription")}
                    </Text>
                    <VStack gap={3}>
                      <Heading level={2}>{t("growth.coverage.title")}</Heading>
                      <Table
                        data={pageData.coverage.map(day => ({
                          date: formatDate(day.date),
                          planned: formatNumber(day.planned),
                          production: formatNumber(day.production),
                          scheduledVerified: formatNumber(
                            day.scheduledVerified
                          ),
                          scheduledUnverified: formatNumber(
                            day.scheduledUnverified
                          ),
                          ready: formatNumber(day.readyToPublish),
                          videoReady: formatNumber(day.videoReady),
                          published: formatNumber(day.published),
                          missing: day.missing
                            ? t("growth.overview.missing")
                            : day.unknown
                              ? t("growth.coverage.unknown")
                              : t("growth.overview.ok"),
                        }))}
                        idKey="date"
                        density="compact"
                        textOverflow="truncate"
                        columns={[
                          { key: "date", header: t("growth.coverage.date") },
                          {
                            key: "planned",
                            header: t("growth.coverage.planned"),
                          },
                          {
                            key: "production",
                            header: t("growth.coverage.production"),
                          },
                          {
                            key: "scheduledVerified",
                            header: t("growth.coverage.scheduledVerified"),
                          },
                          {
                            key: "scheduledUnverified",
                            header: t("growth.coverage.scheduledUnverified"),
                          },
                          { key: "ready", header: t("growth.coverage.ready") },
                          {
                            key: "videoReady",
                            header: t("growth.coverage.videoReady"),
                          },
                          {
                            key: "published",
                            header: t("growth.coverage.published"),
                          },
                          { key: "missing", header: t("growth.coverage.gap") },
                        ]}
                      />
                      <Text type="supporting">{t("growth.coverage.note")}</Text>
                    </VStack>

                    <Card>
                      <VStack gap={4}>
                        <HStack gap={3} wrap="wrap" vAlign="center">
                          <Heading level={2}>
                            {t("growth.dailyPlan.title")}
                          </Heading>
                          <Button
                            label={
                              generateDailyPlanMutation.isPending
                                ? t("growth.dailyPlan.generating")
                                : t("growth.dailyPlan.generate")
                            }
                            variant="primary"
                            isLoading={generateDailyPlanMutation.isPending}
                            onClick={requestDailyPlan}
                          />
                        </HStack>
                        <Text type="supporting">
                          {t("growth.dailyPlan.description")}
                        </Text>
                        <Text type="supporting">
                          {t("growth.dailyPlan.howToUse")}
                        </Text>
                        {dailyPlanQuery.isLoading ? (
                          <Text type="supporting">
                            {t("growth.dailyPlan.loading")}
                          </Text>
                        ) : null}
                        {dailyPlanQuery.isError ? (
                          <Banner
                            status="error"
                            title={t("growth.dailyPlan.loadFailed")}
                            endContent={
                              <Button
                                label={t("growth.dailyPlan.retryData")}
                                variant="secondary"
                                onClick={reloadDailyPlanData}
                              />
                            }
                          />
                        ) : null}
                        {generateDailyPlanMutation.isError ? (
                          <Banner
                            status="error"
                            title={t("growth.dailyPlan.generateFailed")}
                            endContent={
                              <Button
                                label={t("growth.dailyPlan.retryData")}
                                variant="secondary"
                                onClick={reloadDailyPlanData}
                              />
                            }
                          />
                        ) : null}
                        {updateDailyActionMutation.isError ? (
                          <Banner
                            status="error"
                            title={t("growth.dailyPlan.actionUpdateFailed")}
                            endContent={
                              <Button
                                label={t("growth.dailyPlan.retryData")}
                                variant="secondary"
                                onClick={reloadDailyPlanData}
                              />
                            }
                          />
                        ) : null}
                        {approveDailyPlanDayMutation.isError ? (
                          <Banner
                            status="error"
                            title={t("growth.dailyPlan.dayApprovalFailed")}
                            endContent={
                              <Button
                                label={t("growth.dailyPlan.retryData")}
                                variant="secondary"
                                onClick={reloadDailyPlanData}
                              />
                            }
                          />
                        ) : null}
                        {dailyPlanMessage &&
                        !generateDailyPlanMutation.isError &&
                        !updateDailyActionMutation.isError &&
                        !approveDailyPlanDayMutation.isError ? (
                          <Text type="supporting">{dailyPlanMessage}</Text>
                        ) : null}
                        {dailyPlanApprovalDrafts.length ? (
                          <VStack gap={2}>
                            <Heading level={4}>
                              {t("growth.dailyPlan.jobsReady")}
                            </Heading>
                            <Table
                              data={dailyPlanApprovalDrafts.map(draft => ({
                                id: draft.actionId,
                                product:
                                  draft.productName ??
                                  t("growth.dailyPlan.noMatchingProduct"),
                                status: t("growth.dailyPlan.waitingForIdeas"),
                                setupUrl: draft.setupUrl,
                              }))}
                              idKey="id"
                              density="compact"
                              textOverflow="truncate"
                              columns={[
                                {
                                  key: "product",
                                  header: t("growth.inventory.product"),
                                },
                                {
                                  key: "status",
                                  header: t("growth.dailyPlan.jobStatus"),
                                },
                                {
                                  key: "open",
                                  header: t("growth.dailyPlan.openSetup"),
                                  renderCell: row => (
                                    <Button
                                      label={t("growth.dailyPlan.openSetup")}
                                      variant="secondary"
                                      href={row.setupUrl}
                                    />
                                  ),
                                },
                              ]}
                            />
                          </VStack>
                        ) : null}
                        {dailyPlan ? (
                          <>
                            <Text type="supporting">
                              {t("growth.dailyPlan.generatedAt", {
                                date: formatDate(dailyPlan.generatedAt),
                                timezone: dailyPlan.timezone,
                              })}
                            </Text>
                            <Text type="supporting">
                              {t("growth.dailyPlan.freshness", {
                                analytics: t(
                                  `growth.overview.${dailyPlan.sourceFreshness.analytics}`
                                ),
                                catalog: t(
                                  `growth.overview.${dailyPlan.sourceFreshness.catalog}`
                                ),
                              })}
                            </Text>
                            {dailyPlan.startDate !==
                            pageData.coverage[0]?.date ? (
                              <Text type="supporting">
                                {t("growth.dailyPlan.stale")}
                              </Text>
                            ) : null}
                            <Table
                              data={dailyPlan.coverage.map(day => {
                                const dayActions = planActions.filter(
                                  action => action.localDate === day.date
                                );
                                const productCount = dayActions.filter(
                                  isDailyPlanProductTarget
                                ).length;
                                const targetPostsPerDay =
                                  dailyPlan.sourceFreshness.targetPostsPerDay ??
                                  (automationSettingsQuery.data?.maxPreparationsPerDay || 0);
                                const missingProducts = Math.max(
                                  0,
                                  targetPostsPerDay - productCount
                                );
                                return {
                                  date: formatDate(day.date),
                                  productsOfTarget: t(
                                    "growth.dailyPlan.productsOfTarget",
                                    {
                                      products: formatNumber(productCount),
                                      target: formatNumber(targetPostsPerDay),
                                      missing: formatNumber(missingProducts),
                                    }
                                  ),
                                  planned: formatNumber(day.planned),
                                  acceptedPlan: formatNumber(
                                    day.acceptedPlanActions
                                  ),
                                  production: formatNumber(day.production),
                                  ready: formatNumber(day.readyToPublish),
                                  scheduled: formatNumber(
                                    day.scheduledVerified +
                                      day.scheduledUnverified
                                  ),
                                  videoReady: formatNumber(day.videoReady),
                                  missing: day.missing
                                    ? t("growth.overview.missing")
                                    : day.unknown
                                      ? t("growth.coverage.unknown")
                                      : t("growth.overview.ok"),
                                };
                              })}
                              idKey="date"
                              density="compact"
                              textOverflow="truncate"
                              columns={[
                                {
                                  key: "date",
                                  header: t("growth.coverage.date"),
                                },
                                {
                                  key: "productsOfTarget",
                                  header: t(
                                    "growth.dailyPlan.productsOfTargetHeader"
                                  ),
                                },
                                {
                                  key: "planned",
                                  header: t("growth.coverage.planned"),
                                },
                                {
                                  key: "acceptedPlan",
                                  header: t("growth.dailyPlan.acceptedPlan"),
                                },
                                {
                                  key: "production",
                                  header: t("growth.coverage.production"),
                                },
                                {
                                  key: "scheduled",
                                  header: t("growth.dailyPlan.scheduled"),
                                },
                                {
                                  key: "videoReady",
                                  header: t("growth.coverage.videoReady"),
                                },
                                {
                                  key: "ready",
                                  header: t("growth.coverage.ready"),
                                },
                                {
                                  key: "missing",
                                  header: t("growth.coverage.gap"),
                                },
                              ]}
                            />
                            {planActions.length ? (
                              <>
                                <Table
                                  data={Array.from(
                                    new Set(
                                      planActions
                                        .filter(
                                          isDailyPlanProductTarget
                                        )
                                        .map(action => action.localDate)
                                    )
                                  ).map(localDate => {
                                    const dayActions = planActions.filter(
                                      action =>
                                        action.localDate === localDate &&
                                        isDailyPlanProductTarget(action)
                                    );
                                    const linked = dayActions.filter(action =>
                                      action.sourceRefs.some(
                                        source =>
                                          source.sourceType ===
                                          "auto_review_run"
                                      )
                                    ).length;
                                    const selectableActionIds = dayActions
                                      .filter(isDailyPlanActionSelectable)
                                      .map(action => action.id);
                                    const selectedActionIds =
                                      selectableActionIds.filter(id =>
                                        selectedDailyPlanActionIds.has(id)
                                    );
                                    const ready = selectableActionIds.length;
                                    const needsReview =
                                      dayActions.filter(
                                        action =>
                                          action.actionType === "create_content" &&
                                          (action.productId ||
                                            action.contentObjective ===
                                              "product_free_growth_content") &&
                                          action.contentObjective !==
                                            "coverage_gap" &&
                                          !action.sourceRefs.some(
                                            source =>
                                              source.sourceType ===
                                              "auto_review_run"
                                          ) &&
                                          !["skipped", "completed"].includes(
                                            action.state
                                          )
                                    ).length - ready;
                                    const gap = dayActions
                                      .filter(
                                        action =>
                                          action.contentObjective ===
                                          "coverage_gap"
                                      )
                                      .reduce((total, action) => {
                                        const evidence = action.evidence.find(
                                          item =>
                                            item.source ===
                                            "page_keyword_coverage_gap"
                                        );
                                        const missingPosts =
                                          evidence?.missingPosts;
                                        return (
                                          total +
                                          (typeof missingPosts === "number"
                                            ? missingPosts
                                            : 1)
                                        );
                                      }, 0);
                                    return {
                                      localDate,
                                      products:
                                        dayActions
                                        .filter(action => action.productId)
                                          .map(
                                            action =>
                                              action.productName ??
                                              t("growth.valueUnknown")
                                          )
                                          .join(", ") ||
                                        (dayActions.some(
                                          action =>
                                            action.contentObjective ===
                                            "product_free_growth_content"
                                        )
                                          ? t("growth.dailyPlan.productFree")
                                          : t(
                                              "growth.dailyPlan.noMatchingProduct"
                                            )),
                                      coverage: t(
                                        "growth.dailyPlan.dayApprovalCounts",
                                        { ready, linked, gap, needsReview }
                                      ),
                                      readyCount: ready,
                                      canApprove: ready > 0,
                                      alreadySubmitted: linked > 0,
                                      selectedActionIds,
                                    };
                                  })}
                                  idKey="localDate"
                                  density="compact"
                                  textOverflow="truncate"
                                  columns={[
                                    {
                                      key: "localDate",
                                      header: t("growth.coverage.date"),
                                      renderCell: row =>
                                        formatDate(row.localDate),
                                    },
                                    {
                                      key: "products",
                                      header: t("growth.inventory.product"),
                                    },
                                    {
                                      key: "coverage",
                                      header: t(
                                        "growth.dailyPlan.dayApprovalStatus"
                                      ),
                                    },
                                    {
                                      key: "approve",
                                      header: t("growth.dailyPlan.dayApproval"),
                                      renderCell: row => (
                                        <HStack gap={2} wrap="wrap">
                                          <Button
                                            label={t(
                                              "growth.dailyPlan.approveSelected",
                                              {
                                                count:
                                                  row.selectedActionIds.length,
                                              }
                                            )}
                                            variant="secondary"
                                            isLoading={
                                              approveDailyPlanDayMutation.isPending
                                            }
                                            isDisabled={
                                              row.selectedActionIds.length ===
                                                0 ||
                                              approveDailyPlanDayMutation.isPending
                                            }
                                            onClick={() =>
                                              approveDailyPlanDayMutation.mutate(
                                                {
                                              pageId,
                                              planId: dailyPlan.id,
                                              localDate: row.localDate,
                                                  actionIds:
                                                    row.selectedActionIds,
                                                  requestId:
                                                    window.crypto.randomUUID(),
                                                }
                                              )
                                            }
                                          />
                                          <Button
                                            label={
                                              row.canApprove
                                                ? t(
                                                    "growth.dailyPlan.approveAllEligible",
                                                    { count: row.readyCount }
                                                  )
                                              : row.alreadySubmitted
                                                  ? t(
                                                      "growth.dailyPlan.dayApprovalDone"
                                                    )
                                                  : t(
                                                      "growth.dailyPlan.noMatchingProduct"
                                                    )
                                            }
                                            variant={
                                              row.canApprove
                                                ? "primary"
                                                : "secondary"
                                            }
                                            isLoading={
                                              approveDailyPlanDayMutation.isPending
                                            }
                                            isDisabled={
                                              !row.canApprove ||
                                              approveDailyPlanDayMutation.isPending
                                            }
                                            onClick={() =>
                                              approveDailyPlanDayMutation.mutate(
                                                {
                                              pageId,
                                              planId: dailyPlan.id,
                                              localDate: row.localDate,
                                                  requestId:
                                                    window.crypto.randomUUID(),
                                                }
                                              )
                                            }
                                          />
                                        </HStack>
                                      ),
                                    },
                                  ]}
                                />
                                <Table
                                  data={planActions.map(action => ({
                                    id: action.id,
                                    active: action.id === selectedPlanAction?.id,
                                    selectable:
                                      isDailyPlanActionSelectable(action),
                                    selected: selectedDailyPlanActionIds.has(
                                      action.id
                                    ),
                                    selectionLabel: t(
                                      "growth.dailyPlan.selectForApproval",
                                      {
                                        product:
                                          action.productName ??
                                          t("growth.valueUnknown"),
                                      }
                                    ),
                                    date: formatDate(action.localDate),
                                    product:
                                      action.productName ||
                                      (action.contentObjective ===
                                      "product_free_growth_content"
                                        ? t("growth.dailyPlan.productFree")
                                        : action.contentObjective ===
                                            "coverage_gap"
                                          ? t(
                                              "growth.dailyPlan.noMatchingProduct"
                                            )
                                          : action.contentObjective ===
                                                "continue_existing_work" ||
                                              action.contentObjective ===
                                                "reconcile_existing_work"
                                          ? t("growth.dailyPlan.existingWork")
                                          : t("growth.valueUnknown")),
                                    objective: t(
                                      `growth.dailyPlan.objective.${action.contentObjective}`
                                    ),
                                    keywords:
                                      action.contentKeywords.join(", ") ||
                                      t("growth.valueUnknown"),
                                    creative:
                                      [
                                        action.contentMode,
                                        action.emotionalTone,
                                        action.storyStructure,
                                        action.contentAngle,
                                        action.creativePlan?.contentType,
                                        action.creativePlan?.topic,
                                        action.creativePlan?.presentationStyle,
                                        action.creativePlan?.narrativeApproach,
                                        action.creativePlan?.hook,
                                        action.creativePlan?.dramaUniverse,
                                        action.creativePlan?.durationSeconds ==
                                        null
                                          ? null
                                          : `${action.creativePlan.durationSeconds}s`,
                                        action.creativePlan?.publishHourLocal ==
                                        null
                                          ? null
                                          : `${String(action.creativePlan.publishHourLocal).padStart(2, "0")}:00`,
                                        action.creativePlan?.experiment
                                          ? t(
                                              "growth.dailyPlan.experimentSummary",
                                              {
                                              allocation:
                                                action.creativePlan.experiment
                                                  .allocationPercent,
                                              checkpoints:
                                                action.creativePlan.experiment.checkpoints.join(
                                                  " / "
                                                ),
                                              }
                                            )
                                          : null,
                                        ...(action.seriesPreferences ?? []).map(
                                          series =>
                                            t(
                                              "growth.dailyPlan.seriesPreference",
                                              { series }
                                            )
                                        ),
                                        ...(
                                          action.characterPreferences ?? []
                                        ).map(character =>
                                          t(
                                            "growth.dailyPlan.characterPreference",
                                            { character }
                                          )
                                        ),
                                        ...(
                                          action.characterReferences ?? []
                                        ).map(character =>
                                          t(
                                            "growth.dailyPlan.characterReference",
                                            { character }
                                          )
                                        ),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ") ||
                                      t("growth.valueUnknown"),
                                    state: t(
                                      `growth.dailyPlan.actionState.${action.state}`
                                    ),
                                    confidence: t(
                                      `growth.dailyPlan.confidence.${action.confidence}`
                                    ),
                                    cost:
                                      action.estimatedCost.availability ===
                                        "known" &&
                                      action.estimatedCost.amount !== null
                                        ? `${formatNumber(action.estimatedCost.amount, 2)} ${action.estimatedCost.currency ?? ""}`
                                        : t("growth.dailyPlan.costUnknown"),
                                    sourceCount: action.sourceRefs.length,
                                    setupUrl:
                                      action.autoReviewSetupPrepared &&
                                      action.productId
                                        ? `/marketplace/auto-review/new/${encodeURIComponent(action.productId)}?socialGrowthActionId=${encodeURIComponent(action.id)}`
                                        : null,
                                    setupAvailable: Boolean(action.productId),
                                  }))}
                                  idKey="id"
                                  density="compact"
                                  textOverflow="truncate"
                                  columns={[
                                    {
                                      key: "selection",
                                      header: t("growth.dailyPlan.selectItems"),
                                      renderCell: row =>
                                        row.selectable ? (
                                          <Button
                                            label={row.selectionLabel}
                                            role="checkbox"
                                            aria-checked={row.selected}
                                            isIconOnly
                                            size="sm"
                                            variant={
                                              row.selected
                                                ? "primary"
                                                : "secondary"
                                            }
                                            icon={
                                              row.selected ? (
                                                <Check aria-hidden="true" />
                                              ) : (
                                                <Square aria-hidden="true" />
                                              )
                                            }
                                            onClick={() =>
                                              setDailyPlanActionSelected(
                                                row.id,
                                                !row.selected
                                              )
                                            }
                                          />
                                        ) : null,
                                    },
                                    {
                                      key: "date",
                                      header: t("growth.coverage.date"),
                                    },
                                    {
                                      key: "product",
                                      header: t("growth.inventory.product"),
                                      renderCell: row => (
                                        <Button
                                          label={
                                            row.selected
                                              ? `✓ ${row.product}`
                                              : row.product
                                          }
                                          aria-label={row.product}
                                          aria-pressed={row.selected}
                                          variant={
                                            row.active || row.selected
                                              ? "primary"
                                              : "secondary"
                                          }
                                          onClick={() => {
                                            setSelectedPlanActionId(row.id);
                                            if (row.selectable) {
                                              setDailyPlanActionSelected(
                                                row.id,
                                                !row.selected
                                              );
                                            }
                                          }}
                                        />
                                      ),
                                    },
                                    {
                                      key: "objective",
                                      header: t(
                                        "growth.dailyPlan.objectiveLabel"
                                      ),
                                    },
                                    {
                                      key: "keywords",
                                      header: t("growth.keyword.keyword"),
                                    },
                                    {
                                      key: "creative",
                                      header: t(
                                        "growth.dailyPlan.creativeDirection"
                                      ),
                                    },
                                    {
                                      key: "state",
                                      header: t("growth.dailyPlan.state"),
                                    },
                                    {
                                      key: "confidence",
                                      header: t(
                                        "growth.dailyPlan.confidenceLabel"
                                      ),
                                    },
                                    {
                                      key: "cost",
                                      header: t("growth.dailyPlan.cost"),
                                    },
                                    {
                                      key: "sourceCount",
                                      header: t(
                                        "growth.dailyPlan.linkedSources"
                                      ),
                                    },
                                    {
                                      key: "autoReviewSetup",
                                      header: t(
                                        "growth.dailyPlan.autoReviewSetup"
                                      ),
                                      renderCell: row =>
                                        row.setupUrl ? (
                                          <VStack gap={1}>
                                            <Button
                                              label={t(
                                                "growth.dailyPlan.openSetup"
                                              )}
                                              variant="secondary"
                                              href={row.setupUrl}
                                            />
                                            <Text type="supporting">
                                              {t(
                                                "growth.dailyPlan.waitingForIdeas"
                                              )}
                                            </Text>
                                          </VStack>
                                        ) : row.setupAvailable ? (
                                          <Text type="supporting">
                                            {t(
                                              "growth.dailyPlan.setupNotPrepared"
                                            )}
                                          </Text>
                                        ) : (
                                          <Text type="supporting">—</Text>
                                        ),
                                    },
                                  ]}
                                />
                                {selectedPlanAction ? (
                                  <VStack gap={3}>
                                    <Text type="supporting">
                                      {selectedPlanAction.sourceRefs.length
                                        ? t("growth.dailyPlan.linkedWork", {
                                            refs: selectedPlanAction.sourceRefs
                                              .map(
                                                ref =>
                                                  `${ref.sourceType}:${ref.sourceId}${ref.workerJobId ? ` / ${ref.workerJobId}` : ""}`
                                              )
                                              .join(", "),
                                          })
                                        : t("growth.dailyPlan.noLinkedWork")}
                                    </Text>
                                    {selectedPlanAction.productId ? (
                                      <VStack gap={2}>
                                        <Text type="supporting">
                                          {selectedAutoReviewContextQuery.isFetching
                                            ? t("growth.dailyPlan.loadingAutoReviewContext")
                                            : selectedAutoReviewContextQuery.isError
                                              ? t("growth.dailyPlan.autoReviewContextFailed")
                                              : selectedAutoReviewContextQuery.data?.channelSeries
                                                ? t("growth.dailyPlan.boundSeries", {
                                                    series: selectedAutoReviewContextQuery.data.channelSeries.title,
                                                  })
                                                : t("growth.dailyPlan.noBoundSeries")}
                                        </Text>
                                        {selectedAutoReviewContextQuery.data?.channelSeries?.characters.length ? (
                                          <VStack gap={1}>
                                            <Text type="supporting">
                                              {t("growth.dailyPlan.selectSeriesCharacters")}
                                            </Text>
                                            {selectedAutoReviewContextQuery.data.channelSeries.characters.map(character => {
                                              const selectedCharacterIds = splitValues(overrideCharacterReferencesText);
                                              return (
                                                <CheckboxInput
                                                  key={character.characterId}
                                                  label={character.name}
                                                  description={[character.role, character.narrativeRole, character.occupation]
                                                    .filter(Boolean)
                                                    .join(" · ") || undefined}
                                                  value={selectedCharacterIds.includes(character.characterId)}
                                                  size="sm"
                                                  onChange={checked => {
                                                    const next = new Set(selectedCharacterIds);
                                                    if (checked) next.add(character.characterId);
                                                    else next.delete(character.characterId);
                                                    setOverrideCharacterReferencesText(Array.from(next).join(", "));
                                                  }}
                                                />
                                              );
                                            })}
                                          </VStack>
                                        ) : null}
                                      </VStack>
                                    ) : null}
                                    {(() => {
                                      const linkedRun =
                                        selectedPlanAction.sourceRefs.find(
                                          ref =>
                                            ref.sourceType === "auto_review_run"
                                        );
                                      if (linkedRun) {
                                        return (
                                          <Button
                                            label={t(
                                              "growth.dailyPlan.openExistingAutoReview"
                                            )}
                                            variant="secondary"
                                            onClick={() =>
                                              setLocation(
                                                `/marketplace/auto-review/${encodeURIComponent(linkedRun.sourceId)}`
                                              )
                                            }
                                          />
                                        );
                                      }
                                      if (
                                        selectedPlanAction.actionType !==
                                          "create_content" ||
                                        !selectedPlanAction.productId
                                      )
                                        return null;
                                      return null;
                                    })()}
                                    {selectedPlanAction.sourceRefs.some(
                                      ref => ref.sourceType === "social_post"
                                    ) ? (
                                      <Button
                                        label={t(
                                          "growth.dailyPlan.openPublishing"
                                        )}
                                        variant="secondary"
                                        href="/social/publishing"
                                      />
                                    ) : null}
                                    {selectedPlanAction.nextSteps.includes(
                                      "reconcile_source_status"
                                    ) ? (
                                      <HStack gap={2} wrap="wrap">
                                        <Button
                                          label={t(
                                            "growth.dailyPlan.openAutoReviewJobs"
                                          )}
                                          variant="secondary"
                                          href="/marketplace/auto-review"
                                        />
                                        <Button
                                          label={t(
                                            "growth.dailyPlan.openPublishing"
                                          )}
                                          variant="secondary"
                                          href="/social/publishing"
                                        />
                                      </HStack>
                                    ) : null}
                                    <TextArea
                                      label={t(
                                        "growth.dailyPlan.overrideKeywords"
                                      )}
                                      value={overrideKeywordsText}
                                      onChange={setOverrideKeywordsText}
                                      rows={2}
                                      maxLength={1200}
                                    />
                                    <Grid
                                      columns={{ minWidth: 220, max: 2 }}
                                      gap={3}
                                    >
                                      <Selector
                                        label={t(
                                          "growth.dailyPlan.overrideObjective"
                                        )}
                                        value={overrideObjective}
                                        options={["new_product_test", "product_angle_rotation"].map(value => ({
                                          value,
                                          label: t(
                                            `growth.dailyPlan.objective.${value}`
                                          ),
                                        }))}
                                        onChange={setOverrideObjective}
                                      />
                                      <TextInput
                                        label={t(
                                          "growth.dailyPlan.overrideAngle"
                                        )}
                                        value={overrideAngle}
                                        onChange={setOverrideAngle}
                                      />
                                      <TextInput
                                        label={t(
                                          "growth.dailyPlan.overrideMode"
                                        )}
                                        value={overrideMode}
                                        onChange={setOverrideMode}
                                      />
                                      <Selector
                                        label={t(
                                          "growth.dailyPlan.autoReviewContentMode"
                                        )}
                                        value={overrideAutoReviewContentMode}
                                        options={[
                                          "product_review",
                                          "tips_knowledge_commerce",
                                          "visual_entertainment",
                                        ].map(value => ({
                                          value,
                                          label: t(`growth.dailyPlan.autoReviewMode.${value}`),
                                        }))}
                                        onChange={value =>
                                          {
                                            const nextMode = value as SocialGrowthAutoReviewContentMode;
                                            setOverrideAutoReviewContentMode(nextMode);
                                            if (
                                              nextMode === "visual_entertainment" &&
                                              overrideTone === "product_sales_direct"
                                            ) {
                                              setOverrideTone("warm_honest");
                                            }
                                          }
                                        }
                                      />
                                      <Selector
                                        label={t(
                                          "growth.dailyPlan.autoReviewTone"
                                        )}
                                        value={overrideTone}
                                        options={[
                                          "warm_honest",
                                          "funny_light",
                                          "irritated_problem",
                                          "energetic_excited",
                                          "empathetic_soft",
                                          "expert_confident",
                                          "straight_serious",
                                          ...(overrideAutoReviewContentMode === "visual_entertainment"
                                            ? []
                                            : ["product_sales_direct"]),
                                        ].map(value => ({
                                          value,
                                          label: t(`growth.dailyPlan.autoReviewToneOption.${value}`),
                                        }))}
                                        onChange={value =>
                                          setOverrideTone(value as SocialGrowthAutoReviewTone)
                                        }
                                      />
                                      <TextInput
                                        label={t(
                                          "growth.dailyPlan.overrideReviewFormat"
                                        )}
                                        value={overrideReviewFormat}
                                        onChange={setOverrideReviewFormat}
                                      />
                                      <TextInput
                                        label={t(
                                          "growth.dailyPlan.overrideStoryStructure"
                                        )}
                                        value={overrideStoryStructure}
                                        onChange={setOverrideStoryStructure}
                                      />
                                    </Grid>
                                    <HStack gap={2} wrap="wrap">
                                      <Button
                                        label={
                                          t(
                                            "growth.dailyPlan.createSelectedAutoReviewJobs",
                                            {
                                              count:
                                                autoReviewTargetActions.length,
                                            }
                                          )
                                        }
                                        variant="primary"
                                        isLoading={isPreparingAutoReview}
                                        isDisabled={
                                          !autoReviewTargetActions.length ||
                                          isPreparingAutoReview
                                        }
                                        onClick={() => {
                                          void saveAndPrepareAutoReview();
                                        }}
                                      />
                                      <Button
                                        label={t(
                                          "growth.dailyPlan.startAutomaticAutoReviews",
                                          { count: autoReviewTargetActions.length }
                                        )}
                                        variant="primary"
                                        isLoading={
                                          startDailyPlanAutoReviewsMutation.isPending
                                        }
                                        isDisabled={
                                          !autoReviewTargetActions.length ||
                                          isPreparingAutoReview ||
                                          startDailyPlanAutoReviewsMutation.isPending
                                        }
                                        onClick={() => {
                                          void startSelectedAutoReviewsAutomatically();
                                        }}
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.accept")}
                                        variant="primary"
                                        isDisabled={
                                          selectedPlanAction.state !==
                                            "recommended" ||
                                          selectedPlanAction.actionType !== "create_content" ||
                                          !selectedPlanAction.productId ||
                                          selectedAutoReviewContextQuery.isFetching ||
                                          selectedAutoReviewContextQuery.isError ||
                                          !selectedAutoReviewContextQuery.data ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction("accepted")
                                        }
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.override")}
                                        variant="secondary"
                                        isDisabled={
                                          ["completed", "skipped"].includes(
                                            selectedPlanAction.state
                                          ) ||
                                          selectedPlanAction.actionType !== "create_content" ||
                                          !selectedPlanAction.productId ||
                                          selectedAutoReviewContextQuery.isFetching ||
                                          selectedAutoReviewContextQuery.isError ||
                                          !selectedAutoReviewContextQuery.data ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction("overridden")
                                        }
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.continue")}
                                        variant="secondary"
                                        isDisabled={
                                          !selectedPlanAction.sourceRefs
                                            .length ||
                                          ["completed", "skipped"].includes(
                                            selectedPlanAction.state
                                          ) ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction(
                                            "continue_existing_work"
                                          )
                                        }
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.snooze")}
                                        variant="secondary"
                                        isDisabled={
                                          ["completed", "skipped"].includes(
                                            selectedPlanAction.state
                                          ) ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction("snoozed")
                                        }
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.skip")}
                                        variant="secondary"
                                        isDisabled={
                                          ["completed", "skipped"].includes(
                                            selectedPlanAction.state
                                          ) ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction("skipped")
                                        }
                                      />
                                      <Button
                                        label={t("growth.dailyPlan.complete")}
                                        variant="secondary"
                                        isDisabled={
                                          ![
                                            "accepted",
                                            "overridden",
                                            "snoozed",
                                            "continue_existing_work",
                                          ].includes(
                                            selectedPlanAction.state
                                          ) ||
                                          updateDailyActionMutation.isPending
                                        }
                                        onClick={() =>
                                          updateDailyAction("completed")
                                        }
                                      />
                                    </HStack>
                                  </VStack>
                                ) : null}
                              </>
                            ) : (
                              <Text type="supporting">
                                {t("growth.dailyPlan.noActions")}
                              </Text>
                            )}
                          </>
                        ) : !dailyPlanQuery.isLoading ? (
                          <Text type="supporting">
                            {t("growth.dailyPlan.notGenerated")}
                          </Text>
                        ) : null}
                      </VStack>
                    </Card>
                  </VStack>
                </Section>

                <Section
                  id="social-growth-panel-automation"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-automation"
                  aria-label={t("growth.tabs.automation")}
                  hidden={activeGrowthTab !== "automation"}
                >
                  <VStack gap={3}>
                    <Text type="supporting">
                      {t("growth.tabs.automationDescription")}
                    </Text>
                    <Card>
                      <VStack gap={3}>
                        <Heading level={2}>
                          {t("growth.automation.title")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.automation.description")}
                        </Text>
                        {!automationSettingsQuery.isError &&
                        (automationSettingsQuery.isLoading ||
                          !automationSettingsReady) ? (
                          <Text type="supporting">
                            {t("growth.automation.loading")}
                          </Text>
                        ) : null}
                        {automationSettingsQuery.isError ? (
                          <Banner
                            status="error"
                            title={t("growth.automation.loadFailed")}
                            endContent={
                              <Button
                                label={t("growth.automation.retryLoad")}
                                variant="secondary"
                                onClick={() =>
                                  void automationSettingsQuery.refetch()
                                }
                              />
                            }
                          />
                        ) : null}
                        {automationSettingsReady ? (
                          <>
                            <Banner
                              status={
                                automationSettingsQuery.data!.configured
                                  ? "success"
                                  : "info"
                              }
                              title={t(
                                automationSettingsQuery.data!.configured
                                  ? "growth.automation.savedSettings"
                                  : "growth.automation.defaultSettings"
                              )}
                            />
                        <CheckboxInput
                          label={t("growth.automation.enabled")}
                          value={automationEnabled}
                          onChange={setAutomationEnabled}
                          description={t(
                            "growth.automation.enabledDescription"
                          )}
                        />
                        <CheckboxInput
                          label={t("growth.automation.prepareContent")}
                          value={automationPrepareContent}
                          onChange={setAutomationPrepareContent}
                          description={t(
                            "growth.automation.prepareDescription"
                          )}
                        />
                        <HStack gap={3} wrap="wrap" vAlign="end">
                          <NumberInput
                            label={t("growth.automation.dailyLimit")}
                            value={automationDailyLimit}
                            onChange={setAutomationDailyLimit}
                            min={0}
                            max={10}
                            isIntegerOnly
                            isWheelEnabled={false}
                          />
                          <NumberInput
                            label={t("growth.automation.dailyBudget")}
                            value={automationDailyBudget}
                            onChange={setAutomationDailyBudget}
                            min={0}
                            max={10_000}
                            units={t("growth.automation.credits")}
                            isIntegerOnly
                            isWheelEnabled={false}
                          />
                          <Button
                            label={
                              saveAutomationSettingsMutation.isPending
                                ? t("growth.automation.saving")
                                : t("growth.automation.save")
                            }
                            variant="primary"
                                isLoading={
                                  saveAutomationSettingsMutation.isPending
                                }
                            onClick={saveAutomationSettings}
                          />
                        </HStack>
                        {automationMessage ? (
                          <Banner
                            status={automationMessageStatus}
                            title={automationMessage}
                          />
                        ) : null}
                        {automationSettingsQuery.data ? (
                          <VStack gap={1}>
                            <Text type="supporting">
                              {t("growth.automation.lastOutcome")}:{" "}
                              {t(
                                `growth.automation.outcome.${automationSettingsQuery.data.lastOutcome}`
                              )}{" "}
                              ·{" "}
                              {formatDate(
                                automationSettingsQuery.data.lastOutcomeAt
                              )}
                            </Text>
                                {automationSettingsQuery.data
                                  .lastOutcomeCode ? (
                              <Text type="supporting">
                                {t(
                                  `growth.automation.code.${automationSettingsQuery.data.lastOutcomeCode}`
                                )}
                              </Text>
                            ) : null}
                            {automationSettingsQuery.data
                              .lastAutoReviewRunId ? (
                              <Button
                                    label={t(
                                      "growth.automation.openAutoReview"
                                    )}
                                variant="secondary"
                                onClick={() =>
                                  setLocation(
                                    `/marketplace/auto-review/${encodeURIComponent(automationSettingsQuery.data!.lastAutoReviewRunId!)}`
                                  )
                                }
                              />
                            ) : null}
                          </VStack>
                        ) : null}
                          </>
                        ) : null}
                      </VStack>
                    </Card>
                  </VStack>
                </Section>

                <Section
                  id="social-growth-panel-products"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-products"
                  aria-label={t("growth.tabs.products")}
                  hidden={activeGrowthTab !== "products"}
                >
                  <VStack gap={6}>
                    <Text type="supporting">
                      {t("growth.tabs.productsDescription")}
                    </Text>
                    <TabList
                      value={activeProductTab}
                      onChange={setActiveProductTab}
                      role="tablist"
                      aria-label={t("growth.productTabs.label")}
                      size="sm"
                      layout="hug"
                      hasDivider
                      overflow="auto"
                    >
                      <Tab
                        id="social-growth-product-tab-keywords"
                        value="keywords"
                        label={t("growth.productTabs.keywords")}
                        panelId="social-growth-product-panel-keywords"
                      />
                      <Tab
                        id="social-growth-product-tab-inventory"
                        value="inventory"
                        label={t("growth.productTabs.inventory")}
                        panelId="social-growth-product-panel-inventory"
                      />
                      <Tab
                        id="social-growth-product-tab-opportunities"
                        value="opportunities"
                        label={t("growth.productTabs.opportunities")}
                        panelId="social-growth-product-panel-opportunities"
                      />
                    </TabList>

                    <Section
                      id="social-growth-product-panel-keywords"
                      role="tabpanel"
                      aria-labelledby="social-growth-product-tab-keywords"
                      aria-label={t("growth.productTabs.keywords")}
                      hidden={activeProductTab !== "keywords"}
                    >
                      <VStack gap={3}>
                        <Heading level={2}>
                          {t("growth.pageKeywords.title")}
                        </Heading>
                        <Text type="supporting">
                          {t("growth.pageKeywords.description")}
                        </Text>
                        <Card variant="blue" elevation="low" padding={4}>
                          <VStack gap={4}>
                            <HStack gap={4} wrap="wrap" vAlign="center">
                              <VStack gap={1}>
                                <Heading level={3}>
                                  {t("growth.pageKeywords.snapshotTitle")}
                                </Heading>
                                <Text type="supporting">
                                  {t("growth.pageKeywords.snapshotDescription")}
                                </Text>
                              </VStack>
                              <Text type="supporting">
                                {t("growth.pageKeywords.termCountContext", {
                                  count: pageKeywords?.terms.length ?? 0,
                                  total: pageKeywords?.availableTermCount ?? 0,
                                })}
                              </Text>
                            </HStack>
                            <Grid
                              columns={{ minWidth: 220, max: 4 }}
                              gap={4}
                              align="stretch"
                            >
                              <VStack gap={2}>
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywords.captionCoverageMetric"
                                  )}
                                </Text>
                                <Heading level={2}>
                                  {pageKeywords
                                    ? `${formatNumber(analyzedCaptionPostCount)} / ${formatNumber(analyzedPostCount)}`
                                    : t("growth.valueUnknown")}
                                </Heading>
                                {captionCoveragePercent === null ? (
                                  <Text type="supporting">
                                    {t("growth.pageKeywords.coverageUnknown")}
                                  </Text>
                                ) : (
                                  <ProgressBar
                                    label={t(
                                      "growth.pageKeywords.captionCoverageMetric"
                                    )}
                                    value={captionCoveragePercent}
                                    max={100}
                                    hasValueLabel
                                    isLabelHidden
                                    variant={
                                      captionCoveragePercent >= 80
                                        ? "success"
                                        : "warning"
                                    }
                                  />
                                )}
                              </VStack>
                              <VStack gap={2}>
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywords.termType.content_topic"
                                  )}
                                </Text>
                                <Heading level={2}>
                                  {formatNumber(
                                    pageKeywords
                                      ? pageKeywordTypeCounts.content_topic
                                      : null
                                  )}
                                </Heading>
                                <Text type="supporting">
                                  {t("growth.pageKeywords.verifiedTopicMetric")}
                                </Text>
                              </VStack>
                              <VStack gap={2}>
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywords.termType.publishing_hashtag"
                                  )}
                                </Text>
                                <Heading level={2}>
                                  {formatNumber(
                                    pageKeywords
                                      ? pageKeywordTypeCounts.publishing_hashtag
                                      : null
                                  )}
                                </Heading>
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywords.productionOnlyMetric"
                                  )}
                                </Text>
                              </VStack>
                              <VStack gap={2}>
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywords.termType.knowledge_topic"
                                  )}
                                </Text>
                                <Heading level={2}>
                                  {formatNumber(
                                    pageKeywords
                                      ? pageKeywordTypeCounts.knowledge_topic
                                      : null
                                  )}
                                </Heading>
                                <Text type="supporting">
                                  {t("growth.pageKeywords.hypothesisMetric")}
                                </Text>
                              </VStack>
                            </Grid>
                          </VStack>
                        </Card>
                        <Card>
                          <VStack gap={3}>
                            <Heading level={3}>
                              {t("growth.pageKeywordResearch.title")}
                            </Heading>
                            <Text type="supporting">
                              {t("growth.pageKeywordResearch.description")}
                            </Text>
                            {pageKeywordResearchSeeds.length ? (
                              <Table
                                data={pageKeywordResearchSeeds}
                                idKey="id"
                                density="compact"
                                textOverflow="truncate"
                                columns={[
                                  {
                                    key: "keyword",
                                    header: t(
                                      "growth.pageKeywordResearch.seeds"
                                    ),
                                    renderCell: row => (
                                      <VStack gap={1}>
                                        <Text>{row.keyword}</Text>
                                        <Text type="supporting">
                                          {row.termTypeText}
                                        </Text>
                                      </VStack>
                                    ),
                                  },
                                  {
                                    key: "postCount",
                                    header: t("growth.pageKeywords.posts"),
                                    renderCell: row =>
                                      formatNumber(row.postCount),
                                  },
                                  {
                                    key: "performanceText",
                                    header: t(
                                      "growth.pageKeywords.performance"
                                    ),
                                  },
                                ]}
                              />
                            ) : (
                              <Banner
                                status="info"
                                title={t(
                                  "growth.pageKeywordResearch.noObservedInputs"
                                )}
                              />
                            )}
                            <HStack gap={2} wrap="wrap" vAlign="center">
                              <Button
                                label={
                                  generatePageKeywordRecommendationsMutation.isPending
                                    ? t("growth.pageKeywordResearch.starting")
                                    : t("growth.pageKeywordResearch.generate")
                                }
                                variant="primary"
                                isDisabled={
                                  generatePageKeywordRecommendationsMutation.isPending ||
                                  Boolean(pageKeywordResearchTask)
                                }
                                isLoading={
                                  generatePageKeywordRecommendationsMutation.isPending ||
                                  (pageKeywordResearchTask?.pageId === pageId &&
                                    pageKeywordResearchTaskResultQuery.data
                                      ?.status === "running")
                                }
                                onClick={generatePageKeywordRecommendations}
                              />
                              {pageKeywordResearchTask?.pageId === pageId ? (
                                <Text type="supporting">
                                  {t("growth.pageKeywordResearch.running")}
                                </Text>
                              ) : pageKeywordResearchTask ? (
                                <Text type="supporting">
                                  {t(
                                    "growth.pageKeywordResearch.otherPageRunning",
                                    {
                                      page:
                                        pages.find(
                                          item =>
                                            item.pageId ===
                                            pageKeywordResearchTask.pageId
                                        )?.pageName ??
                                        String(pageKeywordResearchTask.pageId),
                                    }
                                  )}
                                </Text>
                              ) : null}
                            </HStack>
                            {pageKeywordResearchMessage ? (
                              <Banner
                                status={
                                  pageKeywordResearchFailed
                                    ? "error"
                                    : generatePageKeywordRecommendationsMutation.isPending ||
                                        pageKeywordResearchTask?.pageId ===
                                          pageId
                                      ? "info"
                                      : "success"
                                }
                                title={t(
                                  pageKeywordResearchFailed
                                    ? "growth.pageKeywordResearch.failed"
                                    : "growth.pageKeywordResearch.title"
                                )}
                                description={pageKeywordResearchMessage}
                                endContent={
                                  pageKeywordResearchFailed ? (
                                    <Button
                                      label={t(
                                        "growth.pageKeywordResearch.generate"
                                      )}
                                      variant="secondary"
                                      isDisabled={
                                        generatePageKeywordRecommendationsMutation.isPending
                                      }
                                      onClick={
                                        generatePageKeywordRecommendations
                                      }
                                    />
                                  ) : undefined
                                }
                              />
                            ) : null}
                            {pageKeywordHypothesesQuery.isError ? (
                              <Banner
                                status="error"
                                title={t("growth.keyword.loadFailed")}
                              />
                            ) : null}
                            {pageKeywordHypothesesQuery.data?.length ? (
                              <Table
                                data={pageKeywordHypothesesQuery.data.map(
                                  item => {
                                    const kind =
                                      item.evidenceRef.recommendationKind ===
                                      "hashtag"
                                        ? "hashtag"
                                        : "keyword";
                                    const rationale =
                                      typeof item.evidenceRef.rationale ===
                                      "string"
                                        ? item.evidenceRef.rationale
                                        : "";
                                    return {
                                      ...item,
                                      keyword: normalizeKeywordForClipboard(
                                        item.keyword
                                      ),
                                      kindText: t(
                                        `growth.pageKeywordResearch.kind.${kind}`
                                      ),
                                      rationaleText: rationale || "—",
                                      evidenceText: t(
                                        "growth.pageKeywordResearch.hypothesis"
                                      ),
                                      copyLabel: t(
                                        copiedPageHypothesisId === item.id
                                          ? "growth.pageKeywordResearch.copiedOne"
                                          : "growth.pageKeywordResearch.copyOne"
                                      ),
                                    };
                                  }
                                )}
                                idKey="id"
                                density="compact"
                                textOverflow="truncate"
                                columns={[
                                  {
                                    key: "keyword",
                                    header: t("growth.keyword.keyword"),
                                    renderCell: row => (
                                      <VStack gap={1}>
                                        <Text>{row.keyword}</Text>
                                        <Text type="supporting">
                                          {row.kindText} · {row.evidenceText}
                                        </Text>
                                      </VStack>
                                    ),
                                  },
                                  {
                                    key: "rationaleText",
                                    header: t(
                                      "growth.pageKeywordResearch.rationale"
                                    ),
                                  },
                                  {
                                    key: "id",
                                    header: t(
                                      "growth.pageKeywordResearch.copyOne"
                                    ),
                                    renderCell: row => (
                                      <Button
                                        label={row.copyLabel}
                                        variant="secondary"
                                        size="sm"
                                        icon={<Copy />}
                                        onClick={() =>
                                          void copyPageHypothesis(
                                            row.id,
                                            row.keyword
                                          )
                                        }
                                      />
                                    ),
                                  },
                                ]}
                              />
                            ) : !pageKeywordHypothesesQuery.isLoading &&
                              !pageKeywordResearchFailed &&
                              pageKeywordResearchTask?.pageId !== pageId ? (
                              <Text type="supporting">
                                {t(
                                  "growth.pageKeywordResearch.noRecommendations"
                                )}
                              </Text>
                            ) : null}
                            {pageKeywordActionMessage ? (
                              <Text type="supporting">
                                {pageKeywordActionMessage}
                              </Text>
                            ) : null}
                          </VStack>
                        </Card>
                        <Text type="supporting">
                          {t("growth.pageKeywords.analyzedPosts", {
                            count:
                              pageKeywords?.analyzedPublishedPostCount ?? 0,
                          })}
                        </Text>
                        {(pageKeywords?.postsWithoutCaptionCount ?? 0) > 0 ? (
                          <Banner
                            status="warning"
                            title={t(
                              "growth.pageKeywords.captionCoverageTitle"
                            )}
                            description={t(
                              "growth.pageKeywords.captionCoverage",
                              {
                                count:
                                  pageKeywords?.analyzedCaptionPostCount ?? 0,
                                total:
                                  pageKeywords?.analyzedPublishedPostCount ?? 0,
                              }
                            )}
                          />
                        ) : null}
                        {pageKeywords?.sourceStatus ===
                        "missing_optional_source" ? (
                          <Banner
                            status="warning"
                            title={t(
                              "growth.pageKeywords.snapshotSourceUnavailableTitle"
                            )}
                            description={t(
                              "growth.pageKeywords.snapshotSourceUnavailable"
                            )}
                          />
                        ) : null}
                        {pageKeywords?.historyCapped ? (
                          <Banner
                            status="warning"
                            title={t("growth.pageKeywords.historyCappedTitle")}
                            description={t("growth.pageKeywords.historyCapped")}
                          />
                        ) : null}
                        {pageKeywords?.termsCapped ? (
                          <Text type="supporting">
                            {t("growth.pageKeywords.termsCapped", {
                              count: pageKeywords.availableTermCount,
                            })}
                          </Text>
                        ) : null}
                        <Grid
                          columns={{ minWidth: 280, max: 2 }}
                          gap={3}
                          align="end"
                        >
                          <TextInput
                            label={t("growth.pageKeywords.search")}
                            value={pageKeywordSearch}
                            onChange={value => {
                              setPageKeywordSearch(value);
                              setShowAllPageKeywords(false);
                            }}
                          />
                          <SegmentedControl
                            label={t("growth.pageKeywords.filter.label")}
                            value={pageKeywordFilter}
                            onChange={value => {
                              setPageKeywordFilter(value as PageKeywordFilter);
                              setShowAllPageKeywords(false);
                            }}
                            size="sm"
                            layout="fill"
                          >
                            <SegmentedControlItem
                              value="all"
                              label={t("growth.pageKeywords.filter.all", {
                                count: pageKeywordTerms.length,
                              })}
                            />
                            <SegmentedControlItem
                              value="content_topic"
                              label={t(
                                "growth.pageKeywords.filter.contentTopics",
                                { count: pageKeywordTypeCounts.content_topic }
                              )}
                            />
                            <SegmentedControlItem
                              value="publishing_hashtag"
                              label={t("growth.pageKeywords.filter.hashtags", {
                                count: pageKeywordTypeCounts.publishing_hashtag,
                              })}
                            />
                            <SegmentedControlItem
                              value="knowledge_topic"
                              label={t("growth.pageKeywords.filter.knowledge", {
                                count: pageKeywordTypeCounts.knowledge_topic,
                              })}
                            />
                          </SegmentedControl>
                        </Grid>
                        {visiblePageKeywords.length ? (
                          <Table
                            data={visiblePageKeywords.map(item => ({
                              ...item,
                              termTypeText: t(
                                `growth.pageKeywords.termType.${item.termType ?? (item.kind === "hashtag" ? "publishing_hashtag" : "content_topic")}`
                              ),
                              sourceText: t(
                                `growth.pageKeywords.source.${item.source}`
                              ),
                              performanceText:
                                [
                                  ...(item.agePerformance ?? []).flatMap(
                                    cohort => {
                                    const views = cohort.metrics.views;
                                    if (views.sampleCount <= 0) return [];
                                    return [
                                        t(
                                          "growth.pageKeywords.performancePoint",
                                          {
                                        age: cohort.targetAgeDays,
                                        median:
                                          views.median == null
                                            ? t("growth.valueUnknown")
                                            : formatNumber(views.median),
                                        sample: views.sampleCount,
                                        eligible: cohort.eligiblePosts,
                                          }
                                        ),
                                    ];
                                    }
                                  ),
                                  ...(
                                    item.agePerformanceByContentType ?? []
                                  ).flatMap(cohort => {
                                    const views = cohort.metrics.views;
                                    if (views.sampleCount <= 0) return [];
                                    return [
                                      t(
                                        "growth.pageKeywords.performanceByContentTypePoint",
                                        {
                                        contentType: cohort.contentType,
                                        age: cohort.targetAgeDays,
                                        median:
                                          views.median == null
                                            ? t("growth.valueUnknown")
                                            : formatNumber(views.median),
                                        sample: views.sampleCount,
                                        eligible: cohort.eligiblePosts,
                                        }
                                      ),
                                    ];
                                  }),
                                  ...(
                                    item.csvPerformance?.metrics.views ?? []
                                  ).flatMap(views => {
                                    if (views.sampleCount <= 0) return [];
                                    return [
                                      t(
                                        "growth.pageKeywords.csvPerformancePoint",
                                        {
                                          median:
                                            views.median == null
                                              ? t("growth.valueUnknown")
                                              : formatNumber(views.median),
                                          period: views.period,
                                          sample: views.sampleCount,
                                          eligible: views.eligibleCount,
                                        }
                                      ),
                                    ];
                                      }),
                                  ...(
                                    item.csvPerformance?.contentTypeCohorts ??
                                    []
                                  ).flatMap(cohort =>
                                    (cohort.metrics.views ?? [])
                                      .filter(views => views.sampleCount > 0)
                                      .map(views =>
                                        t(
                                          "growth.pageKeywords.csvPerformanceByContentTypePoint",
                                          {
                                            contentType: cohort.contentType,
                                            median:
                                              views.median == null
                                                ? t("growth.valueUnknown")
                                                : formatNumber(views.median),
                                            period: views.period,
                                            sample: views.sampleCount,
                                            eligible: views.eligibleCount,
                                          }
                                        )
                                      )
                                  ),
                                  ...(
                                    item.csvPerformance?.followsPer1000Views ??
                                    []
                                  ).flatMap(rate => {
                                    if (rate.sampleCount <= 0) return [];
                                    return [
                                      t(
                                        "growth.pageKeywords.csvFollowConversionPoint",
                                        {
                                          median:
                                            rate.median == null
                                              ? t("growth.valueUnknown")
                                              : formatNumber(rate.median, 2),
                                          period: rate.period,
                                          sample: rate.sampleCount,
                                          eligible: rate.eligibleCount,
                                        }
                                      ),
                                    ];
                                  }),
                                ].join(" · ") ||
                                t("growth.pageKeywords.performanceUnknown"),
                              productsText: item.products.length
                                ? item.products
                                    .map(
                                      product =>
                                        `${product.productName} · ${formatNumber(product.postCount)}`
                                    )
                                    .join(", ")
                                : t("growth.pageKeywords.noLinkedProduct"),
                            }))}
                            idKey="id"
                            density="compact"
                            textOverflow="truncate"
                            columns={[
                              {
                                key: "keyword",
                                header: t("growth.pageKeywords.term"),
                                renderCell: row => (
                                  <VStack gap={1}>
                                    <Text>{row.keyword}</Text>
                                    <Text type="supporting">
                                      {row.termTypeText} · {row.sourceText}
                                    </Text>
                                  </VStack>
                                ),
                              },
                              {
                                key: "postCount",
                                header: t("growth.pageKeywords.posts"),
                                renderCell: row => (
                                  <Button
                                    label={t("growth.pageKeywords.viewPosts", {
                                      count: row.postCount,
                                    })}
                                    variant={
                                      expandedPageKeywordId === row.id
                                        ? "primary"
                                        : "secondary"
                                    }
                                    size="sm"
                                    isDisabled={row.posts.length === 0}
                                    onClick={() =>
                                      setExpandedPageKeywordId(current =>
                                        current === row.id ? "" : row.id
                                      )
                                    }
                                  />
                                ),
                              },
                              {
                                key: "performanceText",
                                header: t("growth.pageKeywords.performance"),
                              },
                              {
                                key: "productsText",
                                header: t("growth.pageKeywords.products"),
                              },
                            ]}
                          />
                        ) : pageKeywordSearch ? (
                          <Text type="supporting">
                            {t("growth.pageKeywords.noSearchResults")}
                          </Text>
                        ) : (
                          <Text type="supporting">
                            {t("growth.pageKeywords.empty")}
                          </Text>
                        )}
                        {!normalizedPageKeywordSearch &&
                        matchingPageKeywords.length > 30 ? (
                          <Button
                            label={t(
                              showAllPageKeywords
                                ? "growth.pageKeywords.showTop"
                                : "growth.pageKeywords.showAll",
                              { count: matchingPageKeywords.length }
                            )}
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setShowAllPageKeywords(current => !current)
                            }
                          />
                        ) : null}
                        {expandedPageKeyword ? (
                          <VStack gap={2}>
                            <Heading level={3}>
                              {t("growth.pageKeywords.matchingPosts", {
                                keyword: expandedPageKeyword.keyword,
                              })}
                            </Heading>
                            {expandedPageKeyword.postsCapped ? (
                              <Text type="supporting">
                                {t("growth.pageKeywords.postsCapped", {
                                  count: expandedPageKeyword.postCount,
                                })}
                              </Text>
                            ) : null}
                            {expandedPageKeyword.posts.length ? (
                              <Table
                                data={expandedPageKeyword.posts.map(post => ({
                                  ...post,
                                  date: formatTimestamp(post.publishedAt),
                                }))}
                                idKey="providerPostId"
                                density="compact"
                                textOverflow="truncate"
                                columns={[
                                  {
                                    key: "date",
                                    header: t("growth.pageKeywords.published"),
                                  },
                                  {
                                    key: "caption",
                                    header: t("growth.pageKeywords.caption"),
                                    renderCell: row =>
                                      row.caption ? (
                                        <Text>{row.caption}</Text>
                                      ) : (
                                        <Text type="supporting">
                                          {t(
                                            "growth.pageKeywords.captionMissing"
                                          )}
                                        </Text>
                                      ),
                                  },
                                  {
                                    key: "permalinkUrl",
                                    header: t("growth.pageKeywords.postLink"),
                                    renderCell: row =>
                                      row.permalinkUrl ? (
                                        <Button
                                          label={t(
                                            "growth.pageKeywords.openPost"
                                          )}
                                          href={row.permalinkUrl}
                                          variant="ghost"
                                          size="sm"
                                        />
                                      ) : (
                                        <Text type="supporting">—</Text>
                                      ),
                                  },
                                ]}
                              />
                            ) : (
                              <Text type="supporting">
                                {t("growth.pageKeywords.noPostExamples")}
                              </Text>
                            )}
                          </VStack>
                        ) : null}
                      </VStack>
                    </Section>

                    <VStack
                      id="social-growth-product-panel-inventory"
                      role="tabpanel"
                      aria-labelledby="social-growth-product-tab-inventory"
                      aria-label={t("growth.productTabs.inventory")}
                      hidden={activeProductTab !== "inventory"}
                      gap={3}
                    >
                      <Heading level={2}>{t("growth.inventory.title")}</Heading>
                      <Text type="supporting">
                        {t("growth.inventory.summary", {
                          linked: inventory?.summary.pageLinkedProducts ?? 0,
                          new: inventory?.summary.newToPage ?? 0,
                          catalog: inventory?.summary.catalogProducts ?? 0,
                        })}
                      </Text>
                      <Text type="supporting">
                        {t("growth.inventory.attribution")}
                      </Text>
                      {inventory?.items.length ? (
                        <Table
                          data={inventory.items.map(item => ({
                            productId: item.productId,
                            product: item.productName,
                            category: item.category || t("growth.valueUnknown"),
                            state: t(
                              `growth.inventory.${item.pageState === "new_to_page" ? "new" : item.pageState === "active_production" ? "production" : item.pageState === "video_ready" ? "videoReady" : item.pageState === "ready_to_publish" ? "readyToPublish" : item.pageState === "published" ? "published" : "previous"}`
                            ),
                            linkedRuns: formatNumber(item.linkedRunCount),
                            lastActivity: formatDate(item.lastActivityAt),
                          }))}
                          idKey="productId"
                          density="compact"
                          textOverflow="truncate"
                          columns={[
                            {
                              key: "product",
                              header: t("growth.inventory.product"),
                            },
                            {
                              key: "category",
                              header: t("growth.inventory.category"),
                            },
                            {
                              key: "state",
                              header: t("growth.inventory.state"),
                            },
                            {
                              key: "linkedRuns",
                              header: t("growth.inventory.runs"),
                            },
                            {
                              key: "lastActivity",
                              header: t("growth.inventory.updated"),
                            },
                          ]}
                        />
                      ) : (
                        <Text type="supporting">
                          {t("growth.inventory.empty")}
                        </Text>
                      )}
                    </VStack>

                    <VStack
                      id="social-growth-product-panel-opportunities"
                      role="tabpanel"
                      aria-labelledby="social-growth-product-tab-opportunities"
                      aria-label={t("growth.productTabs.opportunities")}
                      hidden={activeProductTab !== "opportunities"}
                      gap={3}
                    >
                      <Heading level={2}>{t("growth.product.title")}</Heading>
                      <Text type="supporting">
                        {t("growth.product.description")}
                      </Text>
                      <Selector
                        label={t("growth.product.controlScope")}
                        value={controlScope}
                        options={[
                          {
                            value: "page",
                            label: t("growth.product.scopePage"),
                          },
                          {
                            value: "product",
                            label: t("growth.product.scopeProduct"),
                          },
                        ]}
                        onChange={value =>
                          setControlScope(value as "page" | "product")
                        }
                      />
                      {productOpportunitiesQuery.isLoading ? (
                        <Text type="supporting">{t("growth.loading")}</Text>
                      ) : null}
                      {productOpportunitiesQuery.isError ? (
                        <Banner
                          status="error"
                          title={t("growth.product.loadFailed")}
                          description={t("growth.product.loadFailedHelp")}
                          endContent={
                            <Button
                              label={t("growth.product.retry")}
                              variant="secondary"
                              onClick={reloadProductData}
                            />
                          }
                        />
                      ) : null}
                      {productActionMessage ? (
                        <Text type="supporting">{productActionMessage}</Text>
                      ) : null}
                      {productOpportunitiesQuery.data?.length ? (
                        <Table
                          data={productOpportunitiesQuery.data.map(item => ({
                            ...item,
                            source: item,
                            suitabilityText: t(
                              `growth.product.suitability.${item.suitability}`
                            ),
                            recommendationText: t(
                              `growth.product.recommendation.${item.recommendation}`
                            ),
                            stateText: t(
                              `growth.product.state.${item.control.state}`
                            ),
                            updatedText: item.catalogUpdatedAt
                              ? formatDate(item.catalogUpdatedAt)
                              : t("growth.valueUnknown"),
                            productionText:
                              (item.productionSignal?.terms ?? [])
                                .map(
                                  term =>
                                  `${term.term} · ${t("growth.product.productionPostCount", { count: term.postCount })}`
                                )
                                .join(" · ") ||
                              t("growth.product.noProductionSignal"),
                            performanceText:
                              (item.audiencePerformance?.cohorts ?? [])
                                .flatMap(cohort => {
                                  const views = cohort.metrics.views;
                                  if (views.sampleCount <= 0) return [];
                                  return [
                                    t("growth.product.performancePoint", {
                                      age: cohort.targetAgeDays,
                                      median:
                                        views.median == null
                                          ? t("growth.valueUnknown")
                                          : formatNumber(views.median),
                                      sample: views.sampleCount,
                                      eligible: cohort.eligiblePosts,
                                    }),
                                  ];
                                })
                                .join(" · ") ||
                              t("growth.product.performanceUnknown"),
                            audienceInterestText: t(
                              `growth.product.audienceInterest.${item.audienceInterest?.status ?? "unknown"}`
                            ),
                            saturationText: t(
                              `growth.product.saturation.${item.categorySaturation?.status ?? "unknown"}`
                            ),
                            saturationEvidenceText: t(
                              "growth.product.saturationEvidence",
                              {
                                posts:
                                  item.categorySaturation
                                    ?.productionPostCount ?? 0,
                                share:
                                  item.categorySaturation?.productionShare ==
                                  null
                                    ? t("growth.valueUnknown")
                                    : `${formatNumber(item.categorySaturation.productionShare * 100)}%`,
                                categoryMedian:
                                  item.categorySaturation
                                    ?.categoryMedianViews == null
                                    ? t("growth.valueUnknown")
                                    : formatNumber(
                                        item.categorySaturation
                                          .categoryMedianViews
                                      ),
                                pageMedian:
                                  item.categorySaturation?.pageMedianViews ==
                                  null
                                    ? t("growth.valueUnknown")
                                    : formatNumber(
                                        item.categorySaturation.pageMedianViews
                                      ),
                                categorySample:
                                  item.categorySaturation
                                    ?.categoryViewSampleCount ?? 0,
                                pageSample:
                                  item.categorySaturation
                                    ?.pageViewSampleCount ?? 0,
                              }
                            ),
                            additionalRecommendationText:
                              item.additionalRecommendation
                                ? t(
                                    `growth.product.additionalRecommendation.${item.additionalRecommendation}`
                                  )
                                : null,
                          }))}
                          idKey="productId"
                          density="compact"
                          textOverflow="truncate"
                          columns={[
                            {
                              key: "productName",
                              header: t("growth.inventory.product"),
                            },
                            {
                              key: "category",
                              header: t("growth.inventory.category"),
                            },
                            {
                              key: "suitabilityText",
                              header: t("growth.product.fit"),
                              renderCell: row => (
                                <VStack gap={1}>
                                  <Text>{row.suitabilityText}</Text>
                                  {row.source.matchingPageTerms?.length ? (
                                    <Text type="supporting">
                                      {t("growth.product.verifiedTopics", {
                                        terms:
                                          row.source.matchingPageTerms.join(
                                            " · "
                                          ),
                                      })}
                                    </Text>
                                  ) : (
                                    <Text type="supporting">
                                      {t("growth.product.strategyFitEvidence")}
                                    </Text>
                                  )}
                                  <Text type="supporting">
                                    {t("growth.product.productionHistory", {
                                      details: row.productionText,
                                    })}
                                  </Text>
                                  <Text type="supporting">
                                    {t("growth.product.audienceInterestLabel", {
                                      value: row.audienceInterestText,
                                    })}
                                  </Text>
                                  <Text type="supporting">
                                    {row.performanceText}
                                  </Text>
                                  <Text type="supporting">
                                    {t("growth.product.catalogUpdated", {
                                      date: row.updatedText,
                                    })}
                                  </Text>
                                </VStack>
                              ),
                            },
                            {
                              key: "pageState",
                              header: t("growth.product.pageHistory"),
                              renderCell: row =>
                                t(
                                  `growth.inventory.${row.pageState === "new_to_page" ? "new" : row.pageState === "active_production" ? "production" : row.pageState === "video_ready" ? "videoReady" : row.pageState === "ready_to_publish" ? "readyToPublish" : row.pageState === "published" ? "published" : "previous"}`
                                ),
                            },
                            {
                              key: "recommendationText",
                              header: t("growth.product.recommendationLabel"),
                              renderCell: row => (
                                <VStack gap={1}>
                                  <Text>{row.recommendationText}</Text>
                                  {row.additionalRecommendationText ? (
                                    <Text type="supporting">
                                      {row.additionalRecommendationText}
                                    </Text>
                                  ) : null}
                                  <Text type="supporting">
                                    {row.saturationText}
                                  </Text>
                                  <Text type="supporting">
                                    {row.saturationEvidenceText}
                                  </Text>
                                  {row.source.rationale.map(reason => (
                                    <Text key={reason} type="supporting">
                                      {t(`growth.product.rationale.${reason}`)}
                                    </Text>
                                  ))}
                                  {row.source.failedProductionRunCount > 0 ? (
                                    <Text type="supporting">
                                      {t("growth.product.productionErrors", {
                                        count:
                                          row.source.failedProductionRunCount,
                                      })}
                                    </Text>
                                  ) : null}
                                  <Text type="supporting">
                                    {t("growth.product.controlSummary", {
                                      state: row.stateText,
                                      scope: t(
                                        `growth.product.scope${row.source.control.scope === "product" ? "Product" : row.source.control.scope === "page" ? "Page" : "Default"}`
                                      ),
                                    })}
                                  </Text>
                                </VStack>
                              ),
                            },
                            {
                              key: "productId",
                              header: t("growth.product.actions"),
                              renderCell: row => {
                                const item: SocialGrowthProductOpportunity =
                                  row.source;
                                const resumeScope =
                                  item.control.scope === "product" ||
                                  item.control.scope === "page"
                                    ? item.control.scope
                                    : controlScope;
                                return (
                                  <VStack gap={2}>
                                    <Button
                                      label={t("growth.tracked.manage")}
                                      variant={
                                        selectedProductId === item.productId
                                          ? "primary"
                                          : "secondary"
                                      }
                                      size="sm"
                                      onClick={() => {
                                        setSelectedProductId(item.productId);
                                        setSelectedKeywordIds(new Set());
                                        setExpandedTrackedKeywordId("");
                                      }}
                                    />
                                    <Button
                                      label={t("growth.keyword.research")}
                                      variant="secondary"
                                      size="sm"
                                      isLoading={
                                        researchKeywordsMutation.isPending &&
                                        selectedProductId === item.productId
                                      }
                                      onClick={() =>
                                        researchProductKeywords(item.productId)
                                      }
                                    />
                                    {item.control.state === "active" ? (
                                      <>
                                        <Button
                                          label={t("growth.product.pause")}
                                          variant="ghost"
                                          size="sm"
                                          isLoading={
                                            setProductControlMutation.isPending
                                          }
                                          onClick={() =>
                                            updateProductControl(
                                              item.productId,
                                              "paused"
                                            )
                                          }
                                        />
                                        <Button
                                          label={t("growth.product.exclude")}
                                          variant="ghost"
                                          size="sm"
                                          isLoading={
                                            setProductControlMutation.isPending
                                          }
                                          onClick={() =>
                                            updateProductControl(
                                              item.productId,
                                              "excluded"
                                            )
                                          }
                                        />
                                      </>
                                    ) : (
                                      <Button
                                        label={t("growth.product.resume", {
                                          scope: t(
                                            `growth.product.scope${resumeScope === "product" ? "Product" : "Page"}`
                                          ),
                                        })}
                                        variant="primary"
                                        size="sm"
                                        isLoading={
                                          setProductControlMutation.isPending
                                        }
                                        onClick={() =>
                                          updateProductControl(
                                            item.productId,
                                            "active",
                                            resumeScope
                                          )
                                        }
                                      />
                                    )}
                                  </VStack>
                                );
                              },
                            },
                          ]}
                        />
                      ) : !productOpportunitiesQuery.isLoading ? (
                        <Text type="supporting">
                          {t("growth.product.empty")}
                        </Text>
                      ) : null}

                      {selectedProductId ? (
                        <VStack gap={3}>
                          <Heading level={3}>
                            {t("growth.tracked.title")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.tracked.description")}
                          </Text>
                          <TextArea
                            label={t("growth.tracked.inputLabel")}
                            description={t("growth.tracked.inputHint")}
                            value={trackedKeywordsText}
                            onChange={setTrackedKeywordsText}
                            rows={3}
                            maxLength={4000}
                          />
                          <HStack gap={2} wrap="wrap">
                            <Button
                              label={t("growth.tracked.add")}
                              variant="primary"
                              isLoading={
                                saveTrackedProductKeywordsMutation.isPending
                              }
                              isDisabled={
                                !splitValues(trackedKeywordsText).length
                              }
                              onClick={saveManualTrackedKeywords}
                            />
                            <Text type="supporting">
                              {t("growth.tracked.analyzedPosts", {
                                count:
                                  trackedProductKeywordsQuery.data
                                    ?.analyzedPublishedPostCount ?? 0,
                              })}
                            </Text>
                          </HStack>
                          {trackedProductKeywordsQuery.data?.historyCapped ? (
                            <Text type="supporting">
                              {t("growth.tracked.historyCapped")}
                            </Text>
                          ) : null}
                          {trackedProductKeywordsQuery.isError ? (
                            <Text type="supporting">
                              {t("growth.tracked.loadFailed")}
                            </Text>
                          ) : null}
                          {trackedProductKeywordsQuery.isLoading ? (
                            <Text type="supporting">
                              {t("growth.tracked.loading")}
                            </Text>
                          ) : trackedProductKeywordsQuery.data?.keywords
                              .length ? (
                            <Table
                              data={trackedProductKeywordsQuery.data.keywords.map(
                                item => ({
                                  ...item,
                                  typeText: t(
                                    `growth.tracked.kind.${item.kind}`
                                  ),
                                  sourceText: t(
                                    `growth.tracked.source.${item.source}`
                                  ),
                                  stateText: t(
                                    `growth.tracked.state.${item.status}`
                                  ),
                                })
                              )}
                              idKey="id"
                              density="compact"
                              textOverflow="truncate"
                              columns={[
                                {
                                  key: "keyword",
                                  header: t("growth.tracked.term"),
                                  renderCell: row => (
                                    <VStack gap={1}>
                                      <Text>{row.keyword}</Text>
                                      <Text type="supporting">
                                        {row.typeText} · {row.sourceText} ·{" "}
                                        {row.stateText}
                                      </Text>
                                    </VStack>
                                  ),
                                },
                                {
                                  key: "postCount",
                                  header: t("growth.tracked.posts"),
                                  renderCell: row => (
                                    <Button
                                      label={t("growth.tracked.viewPosts", {
                                        count: row.postCount,
                                      })}
                                      variant={
                                        expandedTrackedKeywordId === row.id
                                          ? "primary"
                                          : "secondary"
                                      }
                                      size="sm"
                                      isDisabled={row.postCount === 0}
                                      onClick={() =>
                                        setExpandedTrackedKeywordId(current =>
                                          current === row.id ? "" : row.id
                                        )
                                      }
                                    />
                                  ),
                                },
                                {
                                  key: "id",
                                  header: t("growth.tracked.actions"),
                                  renderCell: row => (
                                    <Button
                                      label={t(
                                        `growth.tracked.${row.status === "active" ? "pause" : "resume"}`
                                      )}
                                      variant="ghost"
                                      size="sm"
                                      isLoading={
                                        setTrackedProductKeywordStateMutation.isPending
                                      }
                                      onClick={() =>
                                        toggleTrackedKeyword({
                                          id: row.id,
                                          status: row.status,
                                        })
                                      }
                                    />
                                  ),
                                },
                              ]}
                            />
                          ) : !trackedProductKeywordsQuery.isLoading ? (
                            <Text type="supporting">
                              {t("growth.tracked.empty")}
                            </Text>
                          ) : null}
                          {expandedTrackedKeywordId
                            ? (() => {
                            const selected =
                              trackedProductKeywordsQuery.data?.keywords.find(
                                item => item.id === expandedTrackedKeywordId
                              );
                            if (!selected) return null;
                            return (
                              <VStack gap={2}>
                                <Heading level={4}>
                                  {t("growth.tracked.matchingPosts", {
                                    keyword: selected.keyword,
                                  })}
                                </Heading>
                                {selected.postsCapped ? (
                                  <Text type="supporting">
                                    {t("growth.tracked.postsCapped", {
                                      count: selected.postCount,
                                    })}
                                  </Text>
                                ) : null}
                                {selected.posts.length ? (
                                  <Table
                                    data={selected.posts.map(post => ({
                                      ...post,
                                          date: formatTimestamp(
                                            post.publishedAt
                                          ),
                                          metrics: t(
                                            "growth.tracked.postMetrics",
                                            {
                                        views: formatNumber(post.views),
                                        likes: formatNumber(post.likes),
                                            }
                                          ),
                                    }))}
                                    idKey="socialPostId"
                                    density="compact"
                                    textOverflow="truncate"
                                    columns={[
                                      {
                                        key: "date",
                                            header: t(
                                              "growth.tracked.published"
                                            ),
                                      },
                                      {
                                        key: "caption",
                                        header: t("growth.tracked.caption"),
                                        renderCell: row =>
                                          row.caption ? (
                                            <Text>{row.caption}</Text>
                                          ) : (
                                            <Text type="supporting">
                                                  {t(
                                                    "growth.tracked.captionMissing"
                                                  )}
                                            </Text>
                                          ),
                                      },
                                      {
                                        key: "metrics",
                                        header: t("growth.tracked.metrics"),
                                      },
                                      {
                                        key: "permalinkUrl",
                                            header: t(
                                              "growth.tracked.postLink"
                                            ),
                                        renderCell: row =>
                                          row.permalinkUrl ? (
                                            <Button
                                              label={t(
                                                "growth.tracked.openPost"
                                              )}
                                              href={row.permalinkUrl}
                                              variant="ghost"
                                              size="sm"
                                            />
                                          ) : (
                                            <Text type="supporting">—</Text>
                                          ),
                                      },
                                    ]}
                                  />
                                ) : (
                                  <Text type="supporting">
                                    {t("growth.tracked.noMatchingPosts")}
                                  </Text>
                                )}
                              </VStack>
                            );
                              })()
                            : null}
                          <Heading level={3}>
                            {t("growth.keyword.title")}
                          </Heading>
                          <Text type="supporting">
                            {t("growth.keyword.description")}
                          </Text>
                          <HStack gap={2} wrap="wrap" vAlign="end">
                            <Selector
                              label={t("growth.keyword.marketplaceDiscovery")}
                              value={selectedDiscoveryId}
                              options={[
                                {
                                  value: "",
                                  label: t("growth.keyword.chooseDiscovery"),
                                },
                                ...(
                                  marketplaceDiscoveriesQuery.data
                                    ?.discoveries ?? []
                                ).map(discovery => ({
                                  value: discovery.id,
                                  label: `${discovery.keyword} · ${formatDate(discovery.capturedAt)}`,
                                })),
                              ]}
                              onChange={setSelectedDiscoveryId}
                            />
                            <Button
                              label={t("growth.keyword.linkDiscovery")}
                              variant="secondary"
                              isDisabled={
                                !selectedDiscoveryId ||
                                linkDiscoveryMutation.isPending
                              }
                              isLoading={linkDiscoveryMutation.isPending}
                              onClick={linkSelectedMarketplaceDiscovery}
                            />
                          </HStack>
                          {keywordEvidenceQuery.isError ? (
                            <Text type="supporting">
                              {t("growth.keyword.loadFailed")}
                            </Text>
                          ) : null}
                          {keywordEvidenceQuery.data?.length ? (
                            <Table
                              data={keywordEvidenceQuery.data.map(item => ({
                                ...item,
                                source: t(
                                  `growth.keyword.source.${item.sourceKind}`
                                ),
                                metrics:
                                  item.observedMetrics?.resultCount == null
                                    ? t("growth.keyword.noMeasuredMetric")
                                    : t("growth.keyword.resultCount", {
                                        count: item.observedMetrics.resultCount,
                                      }),
                                capturedAt: item.observedMetrics?.capturedAt
                                  ? formatDate(item.observedMetrics.capturedAt)
                                  : formatDate(item.createdAt),
                              }))}
                              idKey="id"
                              density="compact"
                              textOverflow="truncate"
                              columns={[
                                {
                                  key: "keyword",
                                  header: t("growth.keyword.keyword"),
                                  renderCell: row => (
                                    <VStack gap={1}>
                                      <Text>{row.keyword}</Text>
                                      <Text type="supporting">
                                        {row.source} · {row.capturedAt}
                                      </Text>
                                    </VStack>
                                  ),
                                },
                                {
                                  key: "metrics",
                                  header: t("growth.keyword.evidence"),
                                },
                                {
                                  key: "id",
                                  header: t("growth.keyword.select"),
                                  renderCell: row => (
                                    <Button
                                      label={
                                        selectedKeywordIds.has(row.id)
                                          ? t("growth.keyword.selected")
                                          : t("growth.keyword.select")
                                      }
                                      variant={
                                        selectedKeywordIds.has(row.id)
                                          ? "primary"
                                          : "secondary"
                                      }
                                      size="sm"
                                      onClick={() =>
                                        toggleKeywordSelection(row.id)
                                      }
                                    />
                                  ),
                                },
                              ]}
                            />
                          ) : (
                            <Text type="supporting">
                              {t("growth.keyword.empty")}
                            </Text>
                          )}
                          {selectedKeywordIds.size ? (
                            <HStack gap={2} wrap="wrap">
                              <Button
                                label={t("growth.keyword.copy", {
                                  count: selectedKeywordIds.size,
                                })}
                                variant="secondary"
                                icon={<Copy />}
                                onClick={() => void copySelectedKeywords()}
                              />
                              <Button
                                label={t("growth.tracked.trackSelected", {
                                  count: selectedKeywordIds.size,
                                })}
                                variant="secondary"
                                isLoading={
                                  saveTrackedProductKeywordsMutation.isPending
                                }
                                onClick={trackSelectedKeywordEvidence}
                              />
                              <Button
                                label={
                                  createCompanionHandoffMutation.isPending
                                    ? t("growth.keyword.sending")
                                    : t("growth.keyword.sendCompanion")
                                }
                                variant="primary"
                                isLoading={
                                  createCompanionHandoffMutation.isPending
                                }
                                onClick={sendKeywordsToCompanion}
                              />
                              {(() => {
                                const keyword = (
                                  keywordEvidenceQuery.data ?? []
                                ).find(item =>
                                  selectedKeywordIds.has(item.id)
                                )?.keyword;
                                if (!keyword) return null;
                                return (
                                  <>
                                    <Button
                                      label={t("growth.keyword.openShopee")}
                                      href={`https://shopee.co.th/search?keyword=${encodeURIComponent(keyword)}`}
                                      variant="ghost"
                                    />
                                    <Button
                                      label={t("growth.keyword.openTikTok")}
                                      href={`https://www.tiktok.com/shop/th/search?q=${encodeURIComponent(keyword)}`}
                                      variant="ghost"
                                    />
                                  </>
                                );
                              })()}
                            </HStack>
                          ) : null}
                        </VStack>
                      ) : null}
                    </VStack>
                  </VStack>
                </Section>

                <Section
                  id="social-growth-panel-history"
                  role="tabpanel"
                  aria-labelledby="social-growth-tab-history"
                  aria-label={t("growth.tabs.history")}
                  hidden={activeGrowthTab !== "history"}
                >
                  <VStack gap={3}>
                    <Text type="supporting">
                      {t("growth.tabs.historyDescription")}
                    </Text>
                    <VStack gap={3}>
                      <Heading level={2}>{t("growth.memory.title")}</Heading>
                      <Text type="supporting">
                        {t("growth.memory.description")}
                      </Text>
                      {memory?.unknownAttributionCount ? (
                        <Text type="supporting">
                          {t("growth.memory.unknownAttribution", {
                            count: memory.unknownAttributionCount,
                          })}
                        </Text>
                      ) : null}
                      {memory?.items.length ? (
                        <Table
                          data={memory.items.map(item => ({
                            socialPostId: item.socialPostId,
                            runId: item.runId,
                            productId: item.productId,
                            date: formatDate(
                              item.publishedAt ?? item.scheduledAt
                            ),
                            status: SOCIAL_POST_STATUS_LABEL_KEYS[item.status]
                              ? t(SOCIAL_POST_STATUS_LABEL_KEYS[item.status])
                              : item.status,
                            providerPostId:
                              item.providerPostId ?? t("growth.memory.unknown"),
                            product:
                              item.productName ?? t("growth.memory.unknown"),
                            topic: contentValue(
                              item.contentTopic,
                              item.provenance.contentTopic,
                              t
                            ),
                            keywords: contentValue(
                              item.contentKeywords.length
                                ? item.contentKeywords.join(", ")
                                : null,
                              item.provenance.contentKeywords,
                              t
                            ),
                            angle: contentValue(
                              item.contentAngle,
                              item.provenance.contentAngle,
                              t
                            ),
                            mode:
                              item.contentMode ?? t("growth.memory.unknown"),
                            format:
                              item.reviewFormat ?? t("growth.memory.unknown"),
                            tone:
                              item.emotionalTone ?? t("growth.memory.unknown"),
                            story:
                              item.storyStructure ?? t("growth.memory.unknown"),
                            characters: item.characterReferences.length
                              ? item.characterReferences.join(", ")
                              : t("growth.memory.unknown"),
                            performance:
                              item.performance.snapshotDate === null
                                ? t("growth.memory.unknown")
                                : t("growth.memory.metrics", {
                                    views:
                                      item.performance.views === null
                                        ? t("growth.memory.unknown")
                                        : formatNumber(item.performance.views),
                                    likes:
                                      item.performance.likes === null
                                        ? t("growth.memory.unknown")
                                        : formatNumber(item.performance.likes),
                                    comments:
                                      item.performance.comments === null
                                        ? t("growth.memory.unknown")
                                        : formatNumber(
                                            item.performance.comments
                                          ),
                                    shares:
                                      item.performance.shares === null
                                        ? t("growth.memory.unknown")
                                        : formatNumber(item.performance.shares),
                                    date: formatDate(
                                      item.performance.snapshotDate
                                    ),
                                    age:
                                      item.performance.ageDays === null
                                        ? t("growth.memory.unknown")
                                        : item.performance.ageDays,
                                  }),
                          }))}
                          idKey="socialPostId"
                          density="compact"
                          textOverflow="truncate"
                          columns={[
                            { key: "date", header: t("growth.memory.date") },
                            {
                              key: "status",
                              header: t("growth.memory.status"),
                            },
                            {
                              key: "providerPostId",
                              header: t("growth.memory.receipt"),
                            },
                            {
                              key: "product",
                              header: t("growth.memory.product"),
                            },
                            { key: "topic", header: t("growth.memory.topic") },
                            {
                              key: "keywords",
                              header: t("growth.memory.keywords"),
                            },
                            { key: "angle", header: t("growth.memory.angle") },
                            { key: "mode", header: t("growth.memory.mode") },
                            {
                              key: "format",
                              header: t("growth.memory.format"),
                            },
                            { key: "tone", header: t("growth.memory.tone") },
                            { key: "story", header: t("growth.memory.story") },
                            {
                              key: "characters",
                              header: t("growth.memory.characters"),
                            },
                            {
                              key: "performance",
                              header: t("growth.memory.performance"),
                            },
                            {
                              key: "runId",
                              header: t("growth.memory.link"),
                              renderCell: row => {
                                if (row.runId)
                                  return (
                                    <Button
                                      label={t("growth.memory.link")}
                                      href={`/marketplace/auto-review/${row.runId}`}
                                      variant="ghost"
                                      size="sm"
                                    />
                                  );
                                return row.productId ? (
                                  <Button
                                    label={t("growth.memory.productLink")}
                                    href={`/marketplace-capture/products/${row.productId}`}
                                    variant="ghost"
                                    size="sm"
                                  />
                                ) : (
                                  t("growth.memory.unknown")
                                );
                              },
                            },
                          ]}
                        />
                      ) : (
                        <Text type="supporting">
                          {t("growth.memory.empty")}
                        </Text>
                      )}
                    </VStack>
                  </VStack>
                </Section>
              </>
            ) : null}

            {!pageData
              ? PAGE_DATA_TABS.map(tab => (
                  <Section
                    key={tab}
                    id={`social-growth-panel-${tab}`}
                    role="tabpanel"
                    aria-labelledby={`social-growth-tab-${tab}`}
                    hidden={activeGrowthTab !== tab}
                  >
                    <VStack gap={2}>
                      <Text type="supporting">
                        {pageQuery.isError
                          ? t("growth.tabs.pageDataUnavailable")
                          : t("growth.tabs.pageDataLoading")}
                      </Text>
                      {pageQuery.isError ? (
                        <Button
                          label={t("growth.tabs.retryPageData")}
                          variant="secondary"
                          onClick={() => void pageQuery.refetch()}
                        />
                      ) : null}
                    </VStack>
                  </Section>
                ))
              : null}
          </>
        ) : null}
      </VStack>
    </SocialPageShell>
  );
}
