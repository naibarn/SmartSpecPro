import { useEffect, useMemo, useState } from "react";
import { Copy, RefreshCw, TrendingUp } from "lucide-react";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";

import { SocialPageShell } from "@/components/social/SocialPageShell";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";
import {
  socialGrowthStrategySchema,
  type SocialGrowthProductOpportunity,
  type SocialGrowthStrategy,
} from "@shared/socialGrowth";

const SOCIAL_GROWTH_HANDOFF_MESSAGE = "SMARTAIHUB_SOCIAL_GROWTH_HANDOFF";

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
  const { t } = useScopedTranslation("social");
  const utils = trpc.useUtils();
  const overviewQuery = trpc.socialGrowth.overview.useQuery();
  const pages = overviewQuery.data?.pages ?? [];
  const [selectedPageId, setSelectedPageId] = useState("");
  const pageId = pages.some(page => String(page.pageId) === selectedPageId)
    ? Number(selectedPageId)
    : (pages[0]?.pageId ?? 0);
  const pageQuery = trpc.socialGrowth.page.useQuery(
    { pageId },
    { enabled: pageId > 0 }
  );
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SocialGrowthStrategy>(emptyStrategy());
  const [modeDistributionText, setModeDistributionText] = useState("{}");
  const [userOverridesText, setUserOverridesText] = useState("{}");
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [controlScope, setControlScope] = useState<"page" | "product">("page");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedKeywordIds, setSelectedKeywordIds] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedDiscoveryId, setSelectedDiscoveryId] = useState("");
  const [productActionMessage, setProductActionMessage] = useState("");

  useEffect(() => {
    if (!selectedPageId && pages.length)
      setSelectedPageId(String(pages[0].pageId));
  }, [pages, selectedPageId]);

  useEffect(() => {
    const strategy = pageQuery.data?.growthStrategy.strategy;
    if (!strategy) return;
    setDraft(strategy);
    setModeDistributionText(
      JSON.stringify(strategy.contentModeDistribution, null, 2)
    );
    setUserOverridesText(JSON.stringify(strategy.userOverrides, null, 2));
  }, [pageQuery.data?.growthStrategy]);

  useEffect(() => {
    setSelectedProductId("");
    setSelectedKeywordIds(new Set());
    setSelectedDiscoveryId("");
  }, [pageId]);

  const pageData = pageQuery.data;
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

  const productOpportunitiesQuery =
    trpc.socialGrowth.productOpportunities.useQuery(
      { pageId },
      { enabled: pageId > 0 }
    );
  const keywordEvidenceQuery = trpc.socialGrowth.keywordEvidence.useQuery(
    { pageId, productId: selectedProductId || undefined },
    { enabled: pageId > 0 && Boolean(selectedProductId) }
  );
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
      | "creativePreferences",
    value: string
  ) => setDraft(current => ({ ...current, [key]: splitValues(value) }));

  function saveStrategy() {
    if (!pageData) return;
    setFormError("");
    let contentModeDistribution: Record<string, number>;
    let userOverrides: Record<string, unknown>;
    try {
      const modes: unknown = JSON.parse(modeDistributionText || "{}");
      const overrides: unknown = JSON.parse(userOverridesText || "{}");
      if (!modes || Array.isArray(modes) || typeof modes !== "object")
        throw new Error("Content mode distribution must be a JSON object");
      if (
        !overrides ||
        Array.isArray(overrides) ||
        typeof overrides !== "object"
      )
        throw new Error("User overrides must be a JSON object");
      contentModeDistribution = modes as Record<string, number>;
      userOverrides = overrides as Record<string, unknown>;
    } catch {
      setFormError("Check the JSON fields and try again.");
      return;
    }
    const parsed = socialGrowthStrategySchema.safeParse({
      ...draft,
      contentModeDistribution,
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

  async function copySelectedKeywords() {
    const selected = (keywordEvidenceQuery.data ?? [])
      .filter(item => selectedKeywordIds.has(item.id))
      .map(item => item.keyword);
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

  const title = t("growth.title");
  const selectedPageLabel = selectedPage?.pageName ?? "";
  const dna = pageData?.dna;
  const inventory = pageData?.productInventory;
  const memory = pageData?.contentMemory;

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
            <VStack gap={3}>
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
                  { key: "analytics", header: t("growth.overview.analytics") },
                  { key: "freshness", header: t("growth.overview.freshness") },
                  { key: "today", header: t("growth.overview.today") },
                  { key: "attention", header: t("growth.overview.attention") },
                ]}
              />
              {overviewQuery.data?.unattributedPublishing ? (
                <Text type="supporting">
                  {t("growth.unattributedPublishing", {
                    count:
                      overviewQuery.data.unattributedPublishing.uploadPostJobs,
                    active:
                      overviewQuery.data.unattributedPublishing
                        .activeUploadWorkerJobs,
                  })}
                </Text>
              ) : null}
            </VStack>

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

            {pageData ? (
              <VStack gap={6}>
                <VStack gap={3}>
                  <HStack gap={3} wrap="wrap" vAlign="center">
                    <Heading level={2}>{t("growth.readiness.title")}</Heading>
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
                      count: pageData.page.readiness?.pageAnalyticsDays ?? 0,
                    })}
                    {" · "}
                    {t("growth.readiness.postSnapshots", {
                      count: pageData.page.readiness?.postAnalyticsPosts ?? 0,
                    })}
                    {" · "}
                    {t("growth.readiness.firstData", {
                      date: formatDate(
                        pageData.page.readiness?.firstAnalyticsDate
                      ),
                    })}
                  </Text>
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
                        pageData.unattributedPublishing.activeUploadWorkerJobs,
                    })}
                  </Text>
                </VStack>

                {refreshMutation.isError ? (
                  <Text type="supporting">{t("growth.dna.refreshFailed")}</Text>
                ) : null}
                {refreshMutation.data ? (
                  <Text type="supporting">
                    {t("growth.dna.refreshSuccess", {
                      version: refreshMutation.data.version,
                    })}
                  </Text>
                ) : null}

                <VStack gap={3}>
                  <Heading level={2}>{t("growth.dna.title")}</Heading>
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
                    {dna?.observed.content.topProductCategories.join(", ") ||
                      t("growth.valueUnknown")}
                  </Text>
                  <Text type="supporting">{t("growth.dna.hypotheses")}</Text>
                </VStack>

                <VStack gap={3}>
                  <HStack gap={3} wrap="wrap" vAlign="center">
                    <Heading level={2}>{t("growth.strategy.title")}</Heading>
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
                    <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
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
                            {draft.productCategoryPreferences.join(", ") ||
                              t("growth.valueNotSet")}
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
                    </Grid>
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
                          value={listValues(draft.productCategoryPreferences)}
                          onChange={value =>
                            setArrayField("productCategoryPreferences", value)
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
                        <TextInput
                          label={t("growth.strategy.experimentalAllocation")}
                          value={
                            draft.experimentalContentAllocationPercent === null
                              ? ""
                              : String(
                                  draft.experimentalContentAllocationPercent
                                )
                          }
                          onChange={value =>
                            setDraft(current => ({
                              ...current,
                              experimentalContentAllocationPercent: value.trim()
                                ? Number(value)
                                : null,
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
                            const current = pageData.growthStrategy.strategy;
                            setDraft(current);
                            setModeDistributionText(
                              JSON.stringify(
                                current.contentModeDistribution,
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

                <VStack gap={3}>
                  <Heading level={2}>{t("growth.coverage.title")}</Heading>
                  <Table
                    data={pageData.coverage.map(day => ({
                      date: formatDate(day.date),
                      planned: formatNumber(day.planned),
                      production: formatNumber(day.production),
                      scheduledVerified: formatNumber(day.scheduledVerified),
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
                      { key: "planned", header: t("growth.coverage.planned") },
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

                <VStack gap={3}>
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
                        { key: "state", header: t("growth.inventory.state") },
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
                    <Text type="supporting">{t("growth.inventory.empty")}</Text>
                  )}
                </VStack>

                <VStack gap={3}>
                  <Heading level={2}>{t("growth.product.title")}</Heading>
                  <Text type="supporting">
                    {t("growth.product.description")}
                  </Text>
                  <Selector
                    label={t("growth.product.controlScope")}
                    value={controlScope}
                    options={[
                      { value: "page", label: t("growth.product.scopePage") },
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
                    <Text type="supporting">
                      {t("growth.product.loadFailed")}
                    </Text>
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
                              {row.source.rationale.map(reason => (
                                <Text key={reason} type="supporting">
                                  {t(`growth.product.rationale.${reason}`)}
                                </Text>
                              ))}
                              {row.source.failedProductionRunCount > 0 ? (
                                <Text type="supporting">
                                  {t("growth.product.productionErrors", {
                                    count: row.source.failedProductionRunCount,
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
                    <Text type="supporting">{t("growth.product.empty")}</Text>
                  ) : null}

                  {selectedProductId ? (
                    <VStack gap={3}>
                      <Heading level={3}>{t("growth.keyword.title")}</Heading>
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
                              marketplaceDiscoveriesQuery.data?.discoveries ??
                              []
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
                                  onClick={() => toggleKeywordSelection(row.id)}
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
                            label={
                              createCompanionHandoffMutation.isPending
                                ? t("growth.keyword.sending")
                                : t("growth.keyword.sendCompanion")
                            }
                            variant="primary"
                            isLoading={createCompanionHandoffMutation.isPending}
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
                        date: formatDate(item.publishedAt ?? item.scheduledAt),
                        status: item.status,
                        providerPostId:
                          item.providerPostId ?? t("growth.memory.unknown"),
                        product: item.productName ?? t("growth.memory.unknown"),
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
                        mode: item.contentMode ?? t("growth.memory.unknown"),
                        format: item.reviewFormat ?? t("growth.memory.unknown"),
                        tone: item.emotionalTone ?? t("growth.memory.unknown"),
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
                                    : formatNumber(item.performance.comments),
                                shares:
                                  item.performance.shares === null
                                    ? t("growth.memory.unknown")
                                    : formatNumber(item.performance.shares),
                                date: formatDate(item.performance.snapshotDate),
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
                        { key: "status", header: t("growth.memory.status") },
                        {
                          key: "providerPostId",
                          header: t("growth.memory.receipt"),
                        },
                        { key: "product", header: t("growth.memory.product") },
                        { key: "topic", header: t("growth.memory.topic") },
                        {
                          key: "keywords",
                          header: t("growth.memory.keywords"),
                        },
                        { key: "angle", header: t("growth.memory.angle") },
                        { key: "mode", header: t("growth.memory.mode") },
                        { key: "format", header: t("growth.memory.format") },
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
                    <Text type="supporting">{t("growth.memory.empty")}</Text>
                  )}
                </VStack>
              </VStack>
            ) : null}
          </>
        ) : null}
      </VStack>
    </SocialPageShell>
  );
}
