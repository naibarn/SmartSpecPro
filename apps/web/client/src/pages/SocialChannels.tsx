import { useEffect, useState } from "react";
import {
  Facebook,
  Instagram,
  PlugZap,
  RefreshCcw,
  ShieldCheck,
  Sparkles,
  Settings2,
  Trash2,
  Megaphone,
  MessageCircle,
  Zap,
  Workflow,
} from "lucide-react";

import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/dashboard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { SocialPageShell } from "@/components/social/SocialPageShell";
import { MetaAppPicker, type MetaAppProfile } from "@/components/social/MetaAppProfiles";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { Heading } from "@astryxdesign/core/Heading";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

type MetaPage = {
  pageId: number;
  providerPageId: string;
  pageName: string | null;
  pageCategory: string | null;
  status: string;
  selectedForInbox: boolean;
  selectedForPublishing: boolean;
  selectedForModeration: boolean;
  aiActionMode: "off" | "draft_only" | "approval_required" | "auto_send";
  autoSendConfidenceThreshold: number;
  tokenExpiresAt: string | null;
  canCreateContent?: boolean;
  pageTasks?: string[];
  pageTokenValidity?: "valid" | "invalid" | "unknown";
  instagramBusinessAccount?: { id?: string; username?: string } | null;
  missingInstagramScopes?: string[];
};

type MetaConfigurationDiagnostics = {
  appIdConfigured: boolean;
  appSecretConfigured: boolean;
  callbackConfigured: boolean;
  graphApiVersion?: string | null;
};

type AutoReviewSeries = { id: number; title: string; pageId: number | null };
type PageSettings = Pick<MetaPage, "aiActionMode" | "autoSendConfidenceThreshold" |
  "selectedForInbox" | "selectedForPublishing" | "selectedForModeration"> & {
  autoReviewSeriesIds?: number[];
  expectedAutoReviewSeriesIds?: number[];
};

type ConnectionResponse =
  | {
      status: "not_connected";
      configuration?: MetaConfigurationDiagnostics;
    }
  | {
      status: "connected";
      connection: {
        id: number;
        providerUserId: string | null;
        connectionStatus: string;
        tokenMasked: string;
        tokenExpiresAt: string | null;
        tokenValidity?: "valid" | "invalid" | "unknown";
        grantedScopes?: string[];
        missingReelsScopes?: string[];
        requiredReelsScopes?: string[];
        configuration?: MetaConfigurationDiagnostics;
        pages: MetaPage[];
      };
    };

const AI_MODES: Array<MetaPage["aiActionMode"]> = [
  "off",
  "draft_only",
  "approval_required",
  "auto_send",
];

function modeLabel(
  mode: MetaPage["aiActionMode"],
  t: (key: string) => string,
): string {
  switch (mode) {
    case "off":
      return t("channels.page.mode.offLabel");
    case "draft_only":
      return t("channels.page.mode.draftOnlyLabel");
    case "approval_required":
      return t("channels.page.mode.approvalRequiredLabel");
    case "auto_send":
      return t("channels.page.mode.autoSendLabel");
  }
}

function connectionStatusLabel(
  status: string,
  t: (key: string) => string,
): string {
  switch (status) {
    case "connected":
      return t("channels.connected");
    case "not_connected":
      return t("channels.notConnected");
    default:
      return status;
  }
}

function PageSettingsCard({
  t,
  page,
  pages,
  series,
  seriesLoadError,
  onSave,
  onSync,
  onDisconnect,
  syncing,
  disconnecting,
  saving,
}: {
  t: (key: string, params?: Record<string, string | number>) => string;
  page: MetaPage;
  pages: MetaPage[];
  series?: AutoReviewSeries[];
  seriesLoadError: boolean;
  onSave: (next: PageSettings) => Promise<void>;
  onSync: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  syncing: boolean;
  disconnecting: boolean;
  saving: boolean;
}) {
  const [draft, setDraft] = useState({
    aiActionMode: page.aiActionMode,
    autoSendConfidenceThreshold: page.autoSendConfidenceThreshold,
    selectedForInbox: page.selectedForInbox,
    selectedForPublishing: page.selectedForPublishing,
    selectedForModeration: page.selectedForModeration,
  });
  const [seriesDraft, setSeriesDraft] = useState<{ ids: string[]; expected: string[] } | null>(null);
  const linkedSeriesIds = (series ?? []).filter(item => item.pageId === page.pageId).map(item => String(item.id));
  const hasSeriesChanges = Boolean(seriesDraft && (
    seriesDraft.ids.length !== seriesDraft.expected.length ||
    seriesDraft.ids.some(id => !seriesDraft.expected.includes(id))
  ));

  useEffect(() => {
    setDraft({
      aiActionMode: page.aiActionMode,
      autoSendConfidenceThreshold: page.autoSendConfidenceThreshold,
      selectedForInbox: page.selectedForInbox,
      selectedForPublishing: page.selectedForPublishing,
      selectedForModeration: page.selectedForModeration,
    });
  }, [page.aiActionMode, page.autoSendConfidenceThreshold, page.selectedForInbox, page.selectedForModeration, page.selectedForPublishing, page.pageId]);

  const hasChanges =
    draft.aiActionMode !== page.aiActionMode ||
    draft.autoSendConfidenceThreshold !== page.autoSendConfidenceThreshold ||
    draft.selectedForInbox !== page.selectedForInbox ||
    draft.selectedForPublishing !== page.selectedForPublishing ||
    draft.selectedForModeration !== page.selectedForModeration ||
    hasSeriesChanges;

  const save = async () => {
    try {
      await onSave({
        ...draft,
        ...(hasSeriesChanges && seriesDraft ? {
          autoReviewSeriesIds: seriesDraft.ids.map(Number),
          expectedAutoReviewSeriesIds: seriesDraft.expected.map(Number),
        } : {}),
      });
      setSeriesDraft(null);
    } catch (error) {
      if (error instanceof Error && ["AUTO_REVIEW_PAGE_SERIES_CHANGED", "AUTO_REVIEW_SERIES_ALREADY_LINKED"].includes(error.message)) {
        setSeriesDraft(null);
      }
    }
  };

  return (
    <DashboardCard className="border-slate-200/80 bg-white/80 shadow-lg shadow-slate-200/60 backdrop-blur">
      <div className="pb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg text-slate-900">
                {page.pageName || t("channels.page.untitled")}
              </h3>
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                {page.status}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {page.pageCategory || t("channels.page.uncategorized")} · ID {page.providerPageId}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Publishing access: {page.pageTokenValidity ?? "unknown"} · CREATE_CONTENT: {page.canCreateContent ? "yes" : "not verified"}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {t("channels.page.instagramAccount")}: {page.instagramBusinessAccount?.id
                ? `${page.instagramBusinessAccount.username ? `@${page.instagramBusinessAccount.username}` : page.instagramBusinessAccount.id} · ${t("channels.page.instagramLinked")}`
                : t("channels.page.instagramNotLinked")}
            </p>
            {page.missingInstagramScopes?.length ? (
              <p className="mt-1 text-sm text-amber-700">
                {t("channels.page.instagramMissingScopes", { scopes: page.missingInstagramScopes.join(", ") })}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="border-slate-200 bg-white"
              onClick={() => void onSync()}
              disabled={syncing}
              >
                <PlugZap className="mr-2 h-4 w-4" />
              {t("channels.page.syncWebhooks")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-slate-200 bg-white text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              onClick={() => void onDisconnect()}
              disabled={disconnecting}
              >
                <Trash2 className="mr-2 h-4 w-4" />
              {t("channels.page.disconnect")}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-5 border-t border-slate-100 pt-5 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          <div>
            <Label className="text-xs uppercase tracking-[0.18em] text-slate-500">
              {t("channels.page.aiActionMode")}
            </Label>
            <select
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-400"
              value={draft.aiActionMode}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  aiActionMode: event.target.value as MetaPage["aiActionMode"],
                }))
              }
            >
              {AI_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {modeLabel(mode, t)}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-slate-500">
              {draft.aiActionMode === "auto_send"
                ? t("channels.page.mode.autoSend")
                : draft.aiActionMode === "approval_required"
                  ? t("channels.page.mode.approvalRequired")
                  : draft.aiActionMode === "off"
                    ? t("channels.page.mode.off")
                    : t("channels.page.mode.draftOnly")}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <Label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {t("channels.page.autoSendConfidence")}
              </Label>
              <span className="text-sm font-semibold text-slate-900">
                {Math.round(draft.autoSendConfidenceThreshold * 100)}%
              </span>
            </div>
            <Input
              type="number"
              min={0}
              max={1}
              step={0.01}
              className="mt-2 h-11 rounded-xl border-slate-200 bg-white"
              value={draft.autoSendConfidenceThreshold}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  autoSendConfidenceThreshold: Number(event.target.value) || 0,
                }))
              }
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Settings2 className="h-4 w-4 text-slate-500" />
            {t("channels.page.routing.title")}
          </p>

          <div className="space-y-3">
            {[
              {
                key: "selectedForInbox" as const,
                label: t("channels.page.routing.inbox.label"),
                description: t("channels.page.routing.inbox.description"),
              },
              {
                key: "selectedForPublishing" as const,
                label: t("channels.page.routing.publishing.label"),
                description: t("channels.page.routing.publishing.description"),
              },
              {
                key: "selectedForModeration" as const,
                label: t("channels.page.routing.moderation.label"),
                description: t("channels.page.routing.moderation.description"),
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-slate-300"
              >
                <input
                  type="checkbox"
                  checked={draft[item.key]}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      [item.key]: event.target.checked,
                    }))
                  }
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-400"
                />
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-slate-900">
                    {item.label}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {item.description}
                  </span>
                </span>
              </label>
            ))}
            <MultiSelector
              label={t("channels.page.routing.autoReviewSeries.label")}
              description={t(seriesLoadError
                ? "channels.page.routing.autoReviewSeries.loadError"
                : "channels.page.routing.autoReviewSeries.description")}
              placeholder={t("channels.page.routing.autoReviewSeries.placeholder")}
              options={(series ?? []).map(item => {
                const otherPage = item.pageId !== null && item.pageId !== page.pageId;
                const otherPageName = pages.find(candidate => candidate.pageId === item.pageId)?.pageName;
                return {
                  value: String(item.id),
                  label: otherPage ? t("channels.page.routing.autoReviewSeries.linkedElsewhere", {
                    series: item.title,
                    page: otherPageName ?? t("channels.page.routing.autoReviewSeries.otherPage"),
                  }) : item.title,
                  disabled: otherPage || (item.pageId === null && (!draft.selectedForPublishing || page.status !== "active")),
                };
              })}
              value={seriesDraft?.ids ?? linkedSeriesIds}
              onChange={ids => setSeriesDraft(current => ({ ids, expected: current?.expected ?? linkedSeriesIds }))}
              isLoading={!series && !seriesLoadError}
              isDisabled={!series?.length || saving}
              hasSearch
              width="100%"
            />
          </div>

          <Button
            type="button"
            className="mt-4 w-full bg-slate-900 text-white hover:bg-slate-800"
            onClick={() => void save()}
            disabled={!hasChanges || saving}
          >
            <ShieldCheck className="mr-2 h-4 w-4" />
            {t("channels.page.saveSettings")}
          </Button>
        </div>
      </div>
    </DashboardCard>
  );
}

export default function SocialChannels() {
  const { t } = useScopedTranslation("social");
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedMetaAppId, setSelectedMetaAppId] = useState<string | null>();
  const utils = trpc.useUtils();

  const metaAppsQuery = trpc.metaChannels.listMetaApps.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const metaAppsResponse = metaAppsQuery.data as
    | { apps: MetaAppProfile[]; canConnectWithPlatformApp: boolean }
    | undefined;
  const metaApps = metaAppsResponse?.apps ?? [];
  const canConnectWithPlatformApp = metaAppsResponse?.canConnectWithPlatformApp ?? false;
  const activeMetaAppConfigId = selectedMetaAppId && selectedMetaAppId !== "new"
    ? selectedMetaAppId
    : undefined;

  const platformConnectionQuery = trpc.metaChannels.getConnectionStatus.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const selectedConnectionQuery = trpc.metaChannels.getConnectionStatus.useQuery(
    activeMetaAppConfigId ? { metaAppConfigId: activeMetaAppConfigId } : undefined,
    {
      enabled: Boolean(activeMetaAppConfigId),
    refetchOnWindowFocus: false,
    },
  );
  const connectionQuery = activeMetaAppConfigId ? selectedConnectionQuery : platformConnectionQuery;
  const authUrlQuery = trpc.metaChannels.getAuthUrl.useQuery(
    activeMetaAppConfigId ? { metaAppConfigId: activeMetaAppConfigId } : undefined,
    {
    enabled: false,
    retry: false,
    },
  );
  const threadsStatusQuery = trpc.metaChannels.getThreadsConnectionStatus.useQuery(
    activeMetaAppConfigId ? { metaAppConfigId: activeMetaAppConfigId } : undefined,
    { enabled: Boolean(activeMetaAppConfigId || canConnectWithPlatformApp), refetchOnWindowFocus: false },
  );
  const threadsAuthUrlQuery = trpc.metaChannels.getThreadsAuthUrl.useQuery(
    activeMetaAppConfigId ? { metaAppConfigId: activeMetaAppConfigId } : undefined,
    { enabled: false, retry: false },
  );
  const connection = connectionQuery.data as ConnectionResponse | undefined;
  const platformIsConnected = platformConnectionQuery.data?.status === "connected";
  useEffect(() => {
    if (!metaAppsResponse || platformConnectionQuery.isLoading || selectedMetaAppId !== undefined) return;
    const savedId = sessionStorage.getItem("socialChannels.metaAppConfigId");
    if (savedId && metaApps.some((app) => app.id === savedId)) {
      setSelectedMetaAppId(savedId);
      return;
    }
    setSelectedMetaAppId(!canConnectWithPlatformApp && !platformIsConnected ? metaApps[0]?.id ?? null : null);
  }, [canConnectWithPlatformApp, metaApps, metaAppsResponse, platformConnectionQuery.isLoading, platformIsConnected, selectedMetaAppId]);

  useEffect(() => {
    if (metaAppsResponse && activeMetaAppConfigId && !metaApps.some(app => app.id === activeMetaAppConfigId)) {
      setSelectedMetaAppId(undefined);
    }
  }, [activeMetaAppConfigId, metaApps, metaAppsResponse]);

  const selectMetaApp = (id: string | null) => {
    setSelectedMetaAppId(id);
    if (id && id !== "new") sessionStorage.setItem("socialChannels.metaAppConfigId", id);
    else sessionStorage.removeItem("socialChannels.metaAppConfigId");
  };
  const seriesQuery = trpc.metaChannels.listAutoReviewSeries.useQuery(undefined, {
    enabled: connection?.status === "connected",
  });

  const saveSettingsMutation = trpc.metaChannels.updatePageSettings.useMutation({
    onSuccess: async () => {
      setNotice(t("channels.notice.settingsSaved"));
      await Promise.all([
        utils.metaChannels.getConnectionStatus.invalidate(),
        utils.metaChannels.listAutoReviewSeries.invalidate(),
        utils.marketplaceAutoReviewPhotoPosts.pagePreference.invalidate(),
      ]);
    },
    onError: (error) => {
      switch (error.message) {
        case "AUTO_REVIEW_PAGE_SERIES_CHANGED":
        case "AUTO_REVIEW_SERIES_ALREADY_LINKED":
          setNotice(t("channels.page.routing.autoReviewSeries.conflict"));
          void seriesQuery.refetch();
          break;
        case "AUTO_REVIEW_SERIES_PAGE_UNAVAILABLE":
          setNotice(t("channels.page.routing.autoReviewSeries.unavailable"));
          break;
        default:
          setNotice(error.message);
      }
    },
  });
  const syncPageMutation = trpc.metaChannels.connectPage.useMutation({
    onSuccess: async () => {
      setNotice(t("channels.notice.webhooksSynced"));
      await utils.metaChannels.getConnectionStatus.invalidate();
    },
    onError: (error) => setNotice(error.message),
  });
  const disconnectPageMutation = trpc.metaChannels.disconnectPage.useMutation({
    onSuccess: async () => {
      setNotice(t("channels.notice.pageDisconnected"));
      await utils.metaChannels.getConnectionStatus.invalidate();
    },
    onError: (error) => setNotice(error.message),
  });
  const syncPagesMutation = trpc.metaChannels.syncPages.useMutation({
    onSuccess: async (result) => {
      setNotice(t("channels.notice.pagesSynced", { count: result.pageCount }));
      await utils.metaChannels.getConnectionStatus.invalidate();
    },
    onError: (error) => setNotice(error.message),
  });

  const pages: MetaPage[] = connection?.status === "connected"
    ? connection.connection.pages
    : [];
  const connectedPagesCount = pages.length;
  const instagramAccounts = Array.from(
    new Map(
      pages
        .filter((page) => page.instagramBusinessAccount?.id)
        .map((page) => [page.instagramBusinessAccount!.id!, page.instagramBusinessAccount!] as const),
    ).values(),
  );
  const inboxPagesCount = pages.filter((page) => page.selectedForInbox).length;
  const publishingPagesCount = pages.filter((page) => page.selectedForPublishing).length;
  const moderationPagesCount = pages.filter((page) => page.selectedForModeration).length;
  const automationPagesCount = pages.filter((page) => page.aiActionMode !== "off").length;
  const routingStats = [
    {
      label: t("channels.stats.inbox"),
      value: inboxPagesCount,
      color: "bg-sky-500",
    },
    {
      label: t("channels.stats.publishing"),
      value: publishingPagesCount,
      color: "bg-fuchsia-500",
    },
    {
      label: t("channels.stats.moderation"),
      value: moderationPagesCount,
      color: "bg-emerald-500",
    },
    {
      label: t("channels.stats.automation"),
      value: automationPagesCount,
      color: "bg-violet-500",
    },
  ];
  const routingMax = Math.max(...routingStats.map((stat) => stat.value), 1);
  const hero = connection?.status === "connected" ? (
    <div className="grid gap-3 xl:grid-cols-[1.2fr_0.9fr_0.9fr_0.9fr_0.9fr]">
      <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-4 xl:col-span-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/90 text-sky-600 shadow-sm shadow-sky-200/60">
                <Facebook className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">
                  {t("channels.hero.connectionOverview")}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {t("channels.hero.readyForRouting")}
                </p>
              </div>
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {t("channels.hero.connectedPages", { count: connectedPagesCount })}
            </p>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              {t("channels.hero.description")}
            </p>
          </div>
              <Badge className="rounded-full bg-white/80 text-slate-700 hover:bg-white/80">
                {connectionStatusLabel(connection.connection.connectionStatus, t)}
              </Badge>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span className="rounded-full bg-white/80 px-3 py-1 font-medium text-slate-700">
            {t("channels.hero.token", { token: connection.connection.tokenMasked })}
          </span>
          <span className="rounded-full bg-white/80 px-3 py-1">
            {t("channels.hero.expiry")}
            {" "}
            {connection.connection.tokenExpiresAt
              ? new Date(connection.connection.tokenExpiresAt).toLocaleString()
              : t("channels.hero.notAvailable")}
          </span>
        </div>
        <div className="mt-4 space-y-2">
          {routingStats.map((stat) => (
            <div key={stat.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{stat.label}</span>
                <span>{stat.value}</span>
              </div>
              <div className="h-2 rounded-full bg-white/90">
                <div
                  className={`h-2 rounded-full ${stat.color}`}
                  style={{ width: `${Math.max((stat.value / routingMax) * 100, stat.value > 0 ? 24 : 8)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.metrics.inboxReady")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{inboxPagesCount}</p>
        <p className="mt-2 text-sm text-slate-500">{t("channels.metrics.inboxDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-sky-700">
          <MessageCircle className="h-4 w-4" />
          {t("channels.metrics.liveSupportLane")}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.metrics.publishingReady")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{publishingPagesCount}</p>
        <p className="mt-2 text-sm text-slate-500">{t("channels.metrics.publishingDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-fuchsia-700">
          <Megaphone className="h-4 w-4" />
          {t("channels.metrics.contentLane")}
        </div>
      </div>

      <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.metrics.automationReady")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{automationPagesCount}</p>
        <p className="mt-2 text-sm text-slate-500">{t("channels.metrics.automationDescription")}</p>
        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-violet-700">
          <Workflow className="h-4 w-4" />
          {t("channels.metrics.policyLane")}
        </div>
      </div>

      <div className="rounded-2xl border border-fuchsia-100 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.instagram.title")}</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">{instagramAccounts.length}</p>
        <p className="mt-2 text-sm text-slate-500">{t("channels.instagram.description")}</p>
        <div className="mt-4 flex items-start gap-2 text-xs font-medium text-fuchsia-700">
          <Instagram className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {instagramAccounts.length
              ? t("channels.instagram.accounts", {
                  accounts: instagramAccounts
                    .map((account) => account.username ? `@${account.username}` : account.id)
                    .join(", "),
                })
              : t("channels.instagram.none")}
          </span>
        </div>
      </div>
    </div>
  ) : (
    <div className="grid gap-3 lg:grid-cols-[1.1fr_0.95fr]">
      <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/90 text-sky-600 shadow-sm shadow-sky-200/60">
            <Facebook className="h-5 w-5" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">
            {t("channels.empty.startHere")}
          </p>
        </div>
        <p className="mt-2 text-2xl font-semibold text-slate-900">
          {t("channels.empty.title")}
        </p>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          {t("channels.empty.description")}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.empty.pagesConnected")}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">0</p>
          <div className="mt-4 h-2 rounded-full bg-slate-100">
            <div className="h-2 w-[12%] rounded-full bg-sky-500" />
          </div>
        </div>
        <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.empty.inboxLane")}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">0</p>
          <div className="mt-4 flex items-center gap-2 text-xs font-medium text-slate-400">
            <MessageCircle className="h-4 w-4" />
            {t("channels.empty.waitingToRoute")}
          </div>
        </div>
        <div className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm shadow-slate-200/60">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{t("channels.empty.automation")}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">0</p>
          <div className="mt-4 flex items-center gap-2 text-xs font-medium text-slate-400">
            <Workflow className="h-4 w-4" />
            {t("channels.empty.rulesAppearHere")}
          </div>
        </div>
      </div>
    </div>
  );

  const handleConnectMeta = async () => {
    if (!activeMetaAppConfigId && !canConnectWithPlatformApp) {
      setNotice(t("channels.metaApps.choosePersonalApp"));
      return;
    }
    setNotice(null);
    if (activeMetaAppConfigId) sessionStorage.setItem("socialChannels.metaAppConfigId", activeMetaAppConfigId);
    else sessionStorage.removeItem("socialChannels.metaAppConfigId");
    const result = await authUrlQuery.refetch();
    if (result.error) {
      setNotice(t("channels.connectUrlFailed"));
      return;
    }
    const authorizationUrl = result.data?.authorization_url;
    if (!authorizationUrl) {
      setNotice(t("channels.connectUrlFailed"));
      return;
    }
    window.location.assign(authorizationUrl);
  };

  const handleConnectThreads = async () => {
    if (!activeMetaAppConfigId && !canConnectWithPlatformApp) {
      setNotice(t("channels.metaApps.choosePersonalApp"));
      return;
    }
    setNotice(null);
    if (activeMetaAppConfigId) sessionStorage.setItem("socialChannels.metaAppConfigId", activeMetaAppConfigId);
    else sessionStorage.removeItem("socialChannels.metaAppConfigId");
    const result = await threadsAuthUrlQuery.refetch();
    if (!result.data?.authorization_url) {
      setNotice(threadsAuthUrlQuery.error?.message || "ไม่สามารถเริ่มเชื่อมต่อ Threads ได้");
      return;
    }
    sessionStorage.setItem("oauth_state", result.data.state);
    window.location.assign(result.data.authorization_url);
  };

  const canStartOAuth = selectedMetaAppId !== "new" && (Boolean(activeMetaAppConfigId) || canConnectWithPlatformApp);

  const handleSavePage = async (
    pageId: number,
    next: PageSettings,
  ) => {
    setNotice(null);
    await saveSettingsMutation.mutateAsync({ pageId, ...next });
  };

  const handleSyncPage = async (pageId: number) => {
    setNotice(null);
    await syncPageMutation.mutateAsync({ pageId });
  };

  const handleDisconnectPage = async (pageId: number) => {
    setNotice(null);
    await disconnectPageMutation.mutateAsync({ pageId });
  };

  return (
    <SocialPageShell
      icon={Facebook}
      title={t("channels.title")}
      eyebrow={t("channels.eyebrow")}
      description={t("channels.description")}
      tone="channels"
      badge={
        <Badge className="rounded-full bg-slate-100 text-slate-700 hover:bg-slate-100">
          {connection?.status === "connected" ? t("channels.connected") : t("channels.notConnected")}
        </Badge>
      }
      actions={
        <>
          {canStartOAuth ? <Button
            type="button"
            onClick={() => void handleConnectMeta()}
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={authUrlQuery.isFetching}
          >
            <Facebook className="mr-2 h-4 w-4" />
            {authUrlQuery.isFetching ? t("channels.connecting") : t("channels.connectMeta")}
          </Button> : null}
          <Button
            type="button"
            variant="outline"
            className="gap-2 rounded-xl border-slate-200 bg-white"
            onClick={() => {
              if (connection?.status === "connected") {
                syncPagesMutation.mutate(
                  activeMetaAppConfigId ? { metaAppConfigId: activeMetaAppConfigId } : undefined,
                );
              } else {
                void connectionQuery.refetch();
              }
            }}
            disabled={connectionQuery.isFetching || syncPagesMutation.isPending}
          >
            <RefreshCcw className={`h-4 w-4 ${connectionQuery.isFetching || syncPagesMutation.isPending ? "animate-spin" : ""}`} />
            {connection?.status === "connected"
              ? (syncPagesMutation.isPending ? t("channels.syncingPages") : t("channels.syncPages"))
              : t("channels.refresh")}
          </Button>
        </>
      }
      hero={hero}
    >
        {notice ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
            {notice}
          </div>
        ) : null}

        <MetaAppPicker
          apps={metaApps}
          selectedId={selectedMetaAppId ?? null}
          showPlatformProfile={canConnectWithPlatformApp || platformIsConnected}
          onSelect={selectMetaApp}
          t={t}
        />

        {connectionQuery.isLoading ? (
          <DashboardCard className="border-slate-200 bg-white/90 shadow-sm">
            <div className="p-6 text-sm text-slate-600">
              {t("channels.loadingConnection")}
            </div>
          </DashboardCard>
        ) : connectionQuery.error ? (
          <DashboardCard className="border-rose-200 bg-rose-50/70 shadow-sm">
            <div className="p-6 text-sm text-rose-700">
              {connectionQuery.error.message}
            </div>
          </DashboardCard>
        ) : connection?.status !== "connected" ? (
          <>
          {connection?.configuration && canConnectWithPlatformApp && !activeMetaAppConfigId ? (
            <DashboardCard>
              <VStack gap={1}>
                <Heading level={5}>{t("channels.platformSetup.title")}</Heading>
                <Text>{t("channels.platformSetup.description")}</Text>
                <Text>App ID: {connection.configuration.appIdConfigured ? "พร้อม" : "ยังไม่ได้ตั้งค่า"} · App Secret: {connection.configuration.appSecretConfigured ? "พร้อม" : "ยังไม่ได้ตั้งค่า"} · Callback HTTPS: {connection.configuration.callbackConfigured ? "พร้อม" : "ยังไม่ได้ตั้งค่า"} · Graph API {connection.configuration.graphApiVersion || "ไม่ทราบเวอร์ชัน"}</Text>
              </VStack>
            </DashboardCard>
          ) : null}
          <DashboardCard className="border-slate-200/80 bg-white/80 shadow-lg shadow-slate-200/60 backdrop-blur">
            <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                  <PlugZap className="h-5 w-5 text-slate-500" />
                  {t("channels.empty.noMetaAccountConnected")}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {t("channels.empty.connectMetaApp")}
                </p>
              </div>
              {canStartOAuth ? <Button type="button" onClick={() => void handleConnectMeta()} className="bg-slate-900 text-white hover:bg-slate-800">
                <Facebook className="mr-2 h-4 w-4" />
                {t("channels.connectMeta")}
              </Button> : null}
            </div>
          </DashboardCard>
          </>
        ) : (
          <>
            <div className="grid gap-4">
              {pages.map((page: MetaPage) => (
                <PageSettingsCard
                  key={page.pageId}
                  t={t}
                  page={page}
                  pages={pages}
                  series={seriesQuery.data}
                  seriesLoadError={seriesQuery.isError}
                  saving={saveSettingsMutation.isPending && saveSettingsMutation.variables?.pageId === page.pageId}
                  syncing={syncPageMutation.isPending && syncPageMutation.variables?.pageId === page.pageId}
                  disconnecting={disconnectPageMutation.isPending && disconnectPageMutation.variables?.pageId === page.pageId}
                  onSave={(next) => handleSavePage(page.pageId, next)}
                  onSync={() => handleSyncPage(page.pageId)}
                  onDisconnect={() => handleDisconnectPage(page.pageId)}
                />
              ))}
            </div>
            {connection.connection.configuration ? (
              <DashboardCard>
                <VStack gap={1}>
                  <Heading level={5}>Meta connection diagnostics</Heading>
                  <Text>Token: {connection.connection.tokenValidity ?? "unknown"} · Granted permissions: {(connection.connection.grantedScopes ?? []).join(", ") || "none"} · Graph API {connection.connection.configuration.graphApiVersion || "unknown"}</Text>
                  {(connection.connection.missingReelsScopes ?? []).length ? <Text>Reels needs these permissions: {connection.connection.missingReelsScopes?.join(", ")}. Reconnect Meta to grant them.</Text> : null}
                  {connection.connection.tokenValidity === "invalid" ? <Text>Meta rejected the stored token. Reconnect before publishing.</Text> : null}
                </VStack>
              </DashboardCard>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <DashboardCard className="border-slate-200/80 bg-white/80 shadow-sm backdrop-blur">
                <div className="p-5">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                    {t("channels.connectedPages")}
                  </p>
                  <p className="mt-2 text-3xl font-semibold text-slate-900">
                    {pages.length}
                  </p>
                </div>
              </DashboardCard>
              <DashboardCard className="border-slate-200/80 bg-white/80 shadow-sm backdrop-blur">
                <div className="p-5">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                    {t("channels.connectionStatus")}
                  </p>
                  <p className="mt-2 text-3xl font-semibold text-slate-900">
                    {connection.connection.connectionStatus}
                  </p>
                </div>
              </DashboardCard>
              <DashboardCard className="border-slate-200/80 bg-white/80 shadow-sm backdrop-blur">
                <div className="p-5">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                    {t("channels.token")}
                  </p>
                  <p className="mt-2 text-3xl font-semibold text-slate-900">
                    {connection.connection.tokenMasked}
                  </p>
                </div>
              </DashboardCard>
              <DashboardCard className="border-slate-200/80 bg-white/80 shadow-sm backdrop-blur">
                <div className="p-5">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                    {t("channels.expiry")}
                  </p>
                  <p className="mt-2 text-sm font-semibold text-slate-900">
                    {connection.connection.tokenExpiresAt
                      ? new Date(connection.connection.tokenExpiresAt).toLocaleString()
                      : t("channels.notAvailable")}
                  </p>
                </div>
              </DashboardCard>
            </div>

          </>
        )}

        <DashboardCard className="border-slate-200/80 bg-white/90 shadow-sm">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Heading level={5}>Threads</Heading>
              <Text type="supporting">
                {threadsStatusQuery.data?.status === "connected"
                  ? (threadsStatusQuery.data.accounts ?? []).map(account => `@${account.username}`).join(", ")
                  : "ใช้ Meta App ที่เลือก โดยเปิด Threads API use case และสิทธิ์ threads_basic กับ threads_content_publish ก่อนเชื่อมบัญชี"}
              </Text>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleConnectThreads()}
              disabled={(!activeMetaAppConfigId && !canConnectWithPlatformApp) || threadsAuthUrlQuery.isFetching}
            >
              <MessageCircle className="mr-2 h-4 w-4" />
              {threadsStatusQuery.data?.status === "connected" ? "เชื่อม Threads เพิ่ม" : "เชื่อม Threads"}
            </Button>
          </div>
        </DashboardCard>

        <Separator className="bg-slate-200/80" />

        <DashboardCard className="border-slate-200/80 bg-white/80 shadow-sm backdrop-blur">
          <div className="grid gap-4 p-6 md:grid-cols-3">
            <div className="rounded-2xl bg-slate-950 p-4 text-white">
              <MessageCircle className="h-5 w-5 text-sky-300" />
              <p className="mt-3 text-sm font-semibold">
                {t("channels.more.inboxRouting")}
              </p>
              <p className="mt-1 text-sm text-slate-300">
                {t("channels.more.inboxRoutingDesc")}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-950 p-4 text-white">
              <Megaphone className="h-5 w-5 text-fuchsia-300" />
              <p className="mt-3 text-sm font-semibold">
                {t("channels.more.publishingWorkflows")}
              </p>
              <p className="mt-1 text-sm text-slate-300">
                {t("channels.more.publishingWorkflowsDesc")}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-950 p-4 text-white">
              <Zap className="h-5 w-5 text-amber-300" />
              <p className="mt-3 text-sm font-semibold">
                {t("channels.more.automationGuardrails")}
              </p>
              <p className="mt-1 text-sm text-slate-300">
                {t("channels.more.automationGuardrailsDesc")}
              </p>
            </div>
          </div>
        </DashboardCard>
    </SocialPageShell>
  );
}
