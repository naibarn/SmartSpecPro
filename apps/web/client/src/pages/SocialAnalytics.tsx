import {
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BarChart3,
  Eye,
  Heart,
  MessageCircle,
  RefreshCw,
  Users,
  Zap,
} from "lucide-react";

import { SocialPageShell } from "@/components/social/SocialPageShell";
import { useScopedTranslation } from "@/i18n/useScopedTranslation";
import { trpc } from "@/lib/trpc";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Table } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

type MetricKey =
  "views" | "likes" | "comments" | "shares" | "engagements" | "follows";

function localDateString(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function subtractDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00`);
  result.setDate(result.getDate() - days);
  return localDateString(result);
}

function numberLabel(value: number | null | undefined): string {
  return value === null || value === undefined
    ? "—"
    : new Intl.NumberFormat().format(value);
}

type TrendPointSelection = {
  key: "views" | "likes" | "engagements";
  date: string;
  value: number;
};

function TrendChart({
  daily,
  labels,
  pointHint,
  formatPointValue,
}: {
  daily: Array<Record<string, string | number | null>>;
  labels: Record<"views" | "likes" | "engagements", string>;
  pointHint: string;
  formatPointValue: (
    metric: "views" | "likes" | "engagements",
    date: string,
    value: number
  ) => string;
}) {
  const [hoveredPoint, setHoveredPoint] = useState<TrendPointSelection | null>(
    null
  );
  const [selectedPoint, setSelectedPoint] =
    useState<TrendPointSelection | null>(null);
  const series: Array<{
    key: "views" | "likes" | "engagements";
    dash: string;
  }> = [
    { key: "views", dash: "0" },
    { key: "likes", dash: "7 4" },
    { key: "engagements", dash: "2 4" },
  ];
  const width = 720;
  const rowHeight = 104;
  const left = 52;
  const right = width - 16;
  const plotHeight = 50;
  const activePoint = hoveredPoint ?? selectedPoint;

  useEffect(() => {
    setHoveredPoint(null);
    setSelectedPoint(null);
  }, [daily]);

  const selectPoint = (point: TrendPointSelection) => {
    setHoveredPoint(null);
    setSelectedPoint(point);
  };

  const selectPointAtChartPosition = (
    event: ReactMouseEvent<SVGSVGElement> | ReactPointerEvent<SVGSVGElement>
  ) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height || daily.length === 0) return;

    const x = ((event.clientX - bounds.left) / bounds.width) * width;
    const y =
      ((event.clientY - bounds.top) / bounds.height) *
      (rowHeight * series.length);
    const rowIndex = Math.floor(y / rowHeight);
    const rowTop = rowIndex * rowHeight;
    if (
      rowIndex < 0 ||
      rowIndex >= series.length ||
      x < left ||
      x > right ||
      y < rowTop + 24 ||
      y > rowTop + 92
    ) {
      return;
    }

    const metric = series[rowIndex].key;
    let closestPoint: TrendPointSelection | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const [index, day] of daily.entries()) {
      const value = day[metric];
      if (typeof value !== "number") continue;
      const pointX =
        daily.length <= 1
          ? (left + right) / 2
          : left + ((right - left) * index) / (daily.length - 1);
      const distance = Math.abs(pointX - x);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestPoint = { key: metric, date: String(day.date ?? ""), value };
      }
    }
    if (closestPoint) selectPoint(closestPoint);
  };

  return (
    <VStack gap={3}>
      <HStack gap={4} wrap="wrap">
        {series.map(item => (
          <Text key={item.key} type="supporting">
            {labels[item.key]}
          </Text>
        ))}
      </HStack>
      <Text type="supporting" role="status" aria-live="polite">
        {activePoint
          ? formatPointValue(
              activePoint.key,
              activePoint.date,
              activePoint.value
            )
          : pointHint}
      </Text>
      {daily.some(point =>
        series.some(item => typeof point[item.key] === "number")
      ) ? (
        <svg
          role="group"
          aria-label={`${labels.views}, ${labels.likes}, ${labels.engagements}`}
          viewBox={`0 0 ${width} ${rowHeight * series.length}`}
          width="100%"
          preserveAspectRatio="none"
          onPointerUp={selectPointAtChartPosition}
          onClick={selectPointAtChartPosition}
        >
          {series.map((item, rowIndex) => {
            const values = daily.map(point =>
              typeof point[item.key] === "number"
                ? (point[item.key] as number)
                : null
            );
            const available = values.filter(
              (value): value is number => value !== null
            );
            const max = Math.max(1, ...available);
            const yBase = rowIndex * rowHeight + 82;
            const ticks = [...new Set([max, Math.floor(max / 2), 0])];
            const points = values.map((value, index) =>
              value === null
                ? null
                : {
                    x:
                      daily.length <= 1
                        ? (left + right) / 2
                        : left + ((right - left) * index) / (daily.length - 1),
                    y: yBase - (value / max) * plotHeight,
                    value,
                    date: String(daily[index]?.date ?? ""),
                  }
            );
            const runs: Array<
              Array<{ x: number; y: number; value: number; date: string }>
            > = [];
            for (const point of points) {
              if (!point) {
                if (runs.at(-1)?.length) runs.push([]);
                continue;
              }
              if (!runs.length) runs.push([]);
              runs.at(-1)?.push(point);
            }
            return (
              <g key={item.key}>
                {ticks.map(tick => (
                  <text
                    key={`${item.key}-tick-${tick}`}
                    x={left - 8}
                    y={yBase - (tick / max) * plotHeight}
                    textAnchor="end"
                    dominantBaseline="middle"
                    fill="currentColor"
                    opacity="0.72"
                    fontSize="10"
                  >
                    {numberLabel(tick)}
                  </text>
                ))}
                <line
                  x1={left}
                  y1={yBase}
                  x2={right}
                  y2={yBase}
                  stroke="currentColor"
                  opacity="0.18"
                />
                {runs
                  .filter(run => run.length > 1)
                  .map((run, runIndex) => (
                    <polyline
                      key={`${item.key}-line-${runIndex}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeDasharray={
                        item.dash === "0" ? undefined : item.dash
                      }
                      points={run
                        .map(point => `${point.x},${point.y}`)
                        .join(" ")}
                    />
                  ))}
                {points
                  .filter(
                    (point): point is NonNullable<typeof point> =>
                      point !== null
                  )
                  .map(point => (
                    <circle
                      key={`${item.key}-${point.date}`}
                      cx={point.x}
                      cy={point.y}
                      r={
                        selectedPoint?.key === item.key &&
                        selectedPoint.date === point.date
                          ? "5.5"
                          : "3.5"
                      }
                      fill="currentColor"
                      tabIndex={0}
                      role="button"
                      aria-pressed={
                        selectedPoint?.key === item.key &&
                        selectedPoint.date === point.date
                      }
                      aria-label={formatPointValue(
                        item.key,
                        point.date,
                        point.value
                      )}
                      onMouseEnter={() =>
                        setHoveredPoint({
                          key: item.key,
                          date: point.date,
                          value: point.value,
                        })
                      }
                      onMouseLeave={() => setHoveredPoint(null)}
                      onClick={() =>
                        selectPoint({
                          key: item.key,
                          date: point.date,
                          value: point.value,
                        })
                      }
                      onFocus={() =>
                        selectPoint({
                          key: item.key,
                          date: point.date,
                          value: point.value,
                        })
                      }
                      onKeyDown={event => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectPoint({
                            key: item.key,
                            date: point.date,
                            value: point.value,
                          });
                        }
                      }}
                    >
                      <title>
                        {formatPointValue(item.key, point.date, point.value)}
                      </title>
                    </circle>
                  ))}
                <text
                  x={left}
                  y={rowIndex * rowHeight + 17}
                  fill="currentColor"
                  fontSize="12"
                >
                  {labels[item.key]}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <Text type="supporting">—</Text>
      )}
    </VStack>
  );
}

export default function SocialAnalytics() {
  const { t } = useScopedTranslation("social");
  const [pageId, setPageId] = useState("");
  const [days, setDays] = useState("30");
  const [activeJobId, setActiveJobId] = useState("");
  const [showCreativePerformance, setShowCreativePerformance] = useState(false);
  const dateTo = localDateString();
  const dateFrom = subtractDays(dateTo, Number(days) - 1);

  const pagesQuery = trpc.socialAnalytics.listPages.useQuery();
  const pages = pagesQuery.data ?? [];
  useEffect(() => {
    if (!pageId && pages.length) setPageId(String(pages[0].id));
  }, [pageId, pages]);

  const selectedPage = pages.find(page => String(page.id) === pageId);
  const dashboardQuery = trpc.socialAnalytics.dashboard.useQuery(
    {
      pageId: Number(pageId),
      dateFrom,
      dateTo,
    },
    { enabled: Boolean(pageId) }
  );
  const creativePerformanceQuery =
    trpc.socialAnalytics.creativePerformance.useQuery(
      {
        pageId: Number(pageId),
        dateFrom,
        dateTo,
      },
      { enabled: Boolean(pageId) && showCreativePerformance }
    );

  const syncMutation = trpc.socialAnalytics.requestSync.useMutation({
    onSuccess: result => setActiveJobId(result.jobId),
  });
  const syncStatusQuery = trpc.socialAnalytics.syncStatus.useQuery(
    { jobId: activeJobId },
    { enabled: Boolean(activeJobId), refetchInterval: 3_000 }
  );
  useEffect(() => {
    if (!activeJobId) return;
    const status = syncStatusQuery.data?.status;
    if (status === "completed" || status === "succeeded") {
      setActiveJobId("");
      void dashboardQuery.refetch();
    } else if (
      status === "failed" ||
      status === "cancelled" ||
      status === "canceled" ||
      status === "expired"
    ) {
      setActiveJobId("");
    }
  }, [syncStatusQuery.data?.status, activeJobId]);

  const data = dashboardQuery.data;
  const formatDate = (date: string | null | undefined) => {
    if (!date) return "—";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
      new Date(`${date.slice(0, 10)}T00:00:00`)
    );
  };
  const metricCards: Array<{
    key: MetricKey;
    label: string;
    icon: typeof Eye;
    coverageKey:
      | "viewsDays"
      | "likesDays"
      | "commentPosts"
      | "engagementDays"
      | "followDays";
    coverageType: "days" | "posts";
  }> = [
    {
      key: "views",
      label: t("analytics.metrics.views"),
      icon: Eye,
      coverageKey: "viewsDays",
      coverageType: "days",
    },
    {
      key: "likes",
      label: t("analytics.metrics.likes"),
      icon: Heart,
      coverageKey: "likesDays",
      coverageType: "days",
    },
    {
      key: "comments",
      label: t("analytics.metrics.comments"),
      icon: MessageCircle,
      coverageKey: "commentPosts",
      coverageType: "posts",
    },
    {
      key: "engagements",
      label: t("analytics.metrics.engagements"),
      icon: Zap,
      coverageKey: "engagementDays",
      coverageType: "days",
    },
    {
      key: "follows",
      label: t("analytics.metrics.follows"),
      icon: Users,
      coverageKey: "followDays",
      coverageType: "days",
    },
  ];

  const postRows = (data?.topPosts ?? []).map(post => ({
    providerPostId: post.providerPostId,
    content: post.contentText || t("analytics.post.untitled"),
    published: formatDate(post.publishedAt),
    views: numberLabel(post.views),
    likes: numberLabel(post.likes),
    comments: numberLabel(post.comments),
    shares: numberLabel(post.shares),
    engagementRate:
      post.engagementRate === null ? "—" : `${post.engagementRate.toFixed(1)}%`,
  }));
  const trendLabels = {
    views: t("analytics.metrics.views"),
    likes: t("analytics.metrics.likes"),
    engagements: t("analytics.metrics.engagements"),
  };

  const title = t("analytics.title");
  const isSyncing = Boolean(activeJobId) || syncMutation.isPending;

  return (
    <SocialPageShell
      icon={BarChart3}
      tone="channels"
      title={title}
      eyebrow={t("analytics.eyebrow")}
      description={t("analytics.description")}
      actions={
        <Button
          label={isSyncing ? t("analytics.syncing") : t("analytics.syncNow")}
          variant="primary"
          icon={<RefreshCw />}
          isLoading={isSyncing}
          isDisabled={!selectedPage?.canAnalyze}
          onClick={() => {
            if (!selectedPage) return;
            syncMutation.mutate({ pageId: selectedPage.id, dateFrom, dateTo });
          }}
        />
      }
    >
      <VStack gap={5}>
        <HStack gap={3} wrap="wrap" vAlign="end">
          <Selector
            label={t("analytics.page")}
            value={pageId}
            isDisabled={!pages.length}
            isLoading={pagesQuery.isLoading}
            options={pages.map(page => ({
              value: String(page.id),
              label: page.label,
            }))}
            onChange={setPageId}
          />
          <Selector
            label={t("analytics.period")}
            value={days}
            options={[7, 30, 90].map(value => ({
              value: String(value),
              label: t("analytics.days", { count: value }),
            }))}
            onChange={setDays}
          />
          <Text type="supporting">
            {t("analytics.range", { from: dateFrom, to: dateTo })}
          </Text>
        </HStack>

        {pagesQuery.isError ? (
          <Text type="supporting">{t("analytics.loadFailed")}</Text>
        ) : null}

        {!pagesQuery.isLoading && pages.length === 0 ? (
          <Card>
            <VStack gap={3}>
              <Heading level={2}>{t("analytics.empty.title")}</Heading>
              <Text>{t("analytics.empty.description")}</Text>
              <Button
                label={t("analytics.empty.openChannels")}
                href="/social/channels"
                variant="secondary"
              />
            </VStack>
          </Card>
        ) : null}

        {selectedPage && !selectedPage.canAnalyze ? (
          <Card variant="yellow">
            <VStack gap={3}>
              <Heading level={3}>{t("analytics.permission.title")}</Heading>
              <Text>
                {selectedPage.missingScopes.length
                  ? t("analytics.permission.missingScopes", {
                      scopes: selectedPage.missingScopes.join(", "),
                    })
                  : t("analytics.permission.analyzeTask")}
              </Text>
              <Button
                label={t("analytics.permission.reconnect")}
                href="/social/channels"
                variant="secondary"
              />
            </VStack>
          </Card>
        ) : null}

        {syncMutation.isError || syncStatusQuery.data?.status === "failed" ? (
          <Card variant="red">
            <Text>{t("analytics.syncFailed")}</Text>
          </Card>
        ) : null}
        {syncStatusQuery.data && activeJobId ? (
          <Text type="supporting">
            {t("analytics.jobStatus", {
              status: String(syncStatusQuery.data.status),
            })}
          </Text>
        ) : null}

        {dashboardQuery.isLoading && pageId ? (
          <Text type="supporting">{t("analytics.loading")}</Text>
        ) : null}
        {dashboardQuery.isError ? (
          <Text type="supporting">{t("analytics.loadFailed")}</Text>
        ) : null}

        {data ? (
          <VStack gap={5}>
            {data.lastSyncedAt ? (
              <Text type="supporting">
                {t("analytics.lastSynced", {
                  date: formatDate(data.lastSyncedAt),
                })}
              </Text>
            ) : null}
            <Grid columns={{ minWidth: 190, max: 5 }} gap={3}>
              {metricCards.map(metric => {
                const Icon = metric.icon;
                const current = data.current[metric.key];
                const growth = data.growth[metric.key].changePercent;
                const coverageCount = data.metricCoverage[metric.coverageKey];
                return (
                  <Card key={metric.key}>
                    <VStack gap={2}>
                      <HStack gap={2} vAlign="center">
                        <Icon aria-hidden="true" size={18} />
                        <Text type="label">{metric.label}</Text>
                      </HStack>
                      <Heading level={2} type="display-3">
                        {numberLabel(current)}
                      </Heading>
                      <Text type="supporting">
                        {growth === null
                          ? t("analytics.noComparison")
                          : t("analytics.growth", {
                              percent: `${growth > 0 ? "+" : ""}${growth.toFixed(1)}%`,
                            })}
                      </Text>
                      <Text type="supporting">
                        {metric.coverageType === "days"
                          ? t("analytics.coverage.days", {
                              count: coverageCount,
                              total: data.metricCoverage.expectedDays,
                            })
                          : t("analytics.coverage.posts", {
                              count: coverageCount,
                              total: data.metricCoverage.posts,
                            })}
                      </Text>
                    </VStack>
                  </Card>
                );
              })}
            </Grid>
            <Text type="supporting">{t("analytics.metricsCohortNote")}</Text>

            <Card>
              <VStack gap={3}>
                <Switch
                  label="Show creative performance"
                  description="Optional: match published Auto Review receipts to available Meta post metrics."
                  value={showCreativePerformance}
                  onChange={setShowCreativePerformance}
                />
                {showCreativePerformance ? (
                  <VStack gap={3}>
                    <Heading level={2}>Creative performance</Heading>
                    <Text type="supporting">
                      {creativePerformanceQuery.data?.dataSource.scope ??
                        "Only published Auto Review receipts matched to Meta post IDs are shown."}
                    </Text>
                    <Text type="supporting">
                      {creativePerformanceQuery.data
                        ? `Unavailable from this source: ${creativePerformanceQuery.data.dataSource.unavailableMetrics.join(", ")}.`
                        : "Metrics and coverage load only after you opt in."}
                    </Text>
                    <Text type="supporting">
                      For a 3-second rate, import a CSV with Post ID, Report Date (observation time),
                      eligible_starts and starts_reached_3_seconds. For grouped results,
                      include metric_version=1, observation_window=24h or 7d, and
                      traffic_type=paid or organic, and content_category. Published
                      duration is required for grouping. Both counts must cover the same
                      lifetime starts. Results are observational, not causal.
                    </Text>
                    {creativePerformanceQuery.isLoading ? (
                      <Text type="supporting">
                        Loading creative performance…
                      </Text>
                    ) : null}
                    {creativePerformanceQuery.isError ? (
                      <Text type="supporting">
                        Creative performance could not be loaded.
                      </Text>
                    ) : null}
                    {creativePerformanceQuery.data?.hookPerformance?.length ? (
                      <Table
                        data={creativePerformanceQuery.data.hookPerformance.map((group, index) => ({
                          id: index,
                          window: group.window,
                          traffic: group.traffic,
                          format: group.format,
                          mechanism: group.mechanism,
                          intensity: group.intensity,
                          category: group.category,
                          duration: group.durationBand,
                          posts: group.posts,
                          starts: group.starts,
                          rate: `${group.rate.toFixed(1)}%`,
                        }))}
                        idKey="id"
                        density="compact"
                        columns={[
                          { key: "window", header: "Post age" },
                          { key: "traffic", header: "Traffic" },
                          { key: "format", header: "Format" },
                          { key: "mechanism", header: "Opening mechanism" },
                          { key: "intensity", header: "Intensity" },
                          { key: "category", header: "Category" },
                          { key: "duration", header: "Duration" },
                          { key: "posts", header: "Posts" },
                          { key: "starts", header: "Eligible starts" },
                          { key: "rate", header: "Weighted 3-second rate" },
                        ]}
                      />
                    ) : <Text type="supporting">No comparable grouped observations available.</Text>}
                    {creativePerformanceQuery.data ? (
                      creativePerformanceQuery.data.attribution.length ? (
                        <Table
                          data={creativePerformanceQuery.data.attribution.map(
                            row => ({
                              socialPostId: row.socialPostId,
                              run: row.runId ?? "—",
                              variant: row.variant ?? "—",
                              format: row.format ?? "—",
                              hook: row.hook ?? "—",
                              mechanism: row.openingHookMechanism ?? "N/A",
                              intensity: row.openingHookIntensity ?? "N/A",
                              rate: row.threeSecondRate == null ? "N/A" : `${row.threeSecondRate.toFixed(1)}%`,
                              observed: row.observationTime ? `${new Date(row.observationTime).toLocaleString()} (age ${Math.round((row.postAgeSeconds ?? 0) / 3600)}h)` : "N/A",
                              views: numberLabel(row.metrics.views),
                              engagement: numberLabel(
                                (row.metrics.likes ?? 0) +
                                  (row.metrics.comments ?? 0) +
                                  (row.metrics.shares ?? 0)
                              ),
                              coverage: `Available: ${row.metricCoverage.available.join(", ") || "—"}. Unavailable: ${row.metricCoverage.unavailable.join(", ")}.`,
                              feedback: `Unverified platform notices: ${row.violationFeedback.platformCount}. User evidence reports: ${row.violationFeedback.userEvidenceCount}.`,
                            })
                          )}
                          idKey="socialPostId"
                          density="compact"
                          textOverflow="truncate"
                          columns={[
                            { key: "run", header: "Run" },
                            { key: "variant", header: "Variant" },
                            { key: "format", header: "Format" },
                            { key: "hook", header: "Hook" },
                            { key: "mechanism", header: "Opening mechanism" },
                            { key: "intensity", header: "Intensity" },
                            { key: "rate", header: "3-second rate" },
                            { key: "observed", header: "Observed (post age)" },
                            { key: "views", header: "Views" },
                            { key: "engagement", header: "Engagement" },
                            { key: "coverage", header: "Metric coverage" },
                            { key: "feedback", header: "Violation feedback" },
                          ]}
                        />
                      ) : (
                        <Text type="supporting">
                          No published Auto Review receipts matched this page
                          and period.
                        </Text>
                      )
                    ) : null}
                  </VStack>
                ) : null}
              </VStack>
            </Card>

            <VStack gap={3}>
              <Heading level={2}>{t("analytics.trend.title")}</Heading>
              <Text type="supporting">{t("analytics.trend.description")}</Text>
              <Text type="supporting">{t("analytics.trend.scaleNote")}</Text>
              {data.hasData ? (
                <TrendChart
                  daily={data.daily}
                  labels={trendLabels}
                  pointHint={t("analytics.trend.pointHint")}
                  formatPointValue={(metric, date, value) =>
                    t("analytics.trend.pointValue", {
                      metric: trendLabels[metric],
                      date,
                      value: numberLabel(value),
                    })
                  }
                />
              ) : (
                <Text type="supporting">{t("analytics.noData")}</Text>
              )}
            </VStack>

            <VStack gap={3}>
              <Heading level={2}>{t("analytics.allPagesTrend.title")}</Heading>
              <Text type="supporting">
                {t("analytics.allPagesTrend.description", {
                  count: pages.length,
                })}
              </Text>
              <Text type="supporting">
                {t("analytics.trend.scaleNote")}
              </Text>
              {data.allPagesHasData ? (
                <TrendChart
                  daily={data.allPagesDaily}
                  labels={trendLabels}
                  pointHint={t("analytics.trend.pointHint")}
                  formatPointValue={(metric, date, value) =>
                    t("analytics.trend.pointValue", {
                      metric: trendLabels[metric],
                      date,
                      value: numberLabel(value),
                    })
                  }
                />
              ) : (
                <Text type="supporting">{t("analytics.noData")}</Text>
              )}
            </VStack>

            <VStack gap={3}>
              <Heading level={2}>{t("analytics.posts.title")}</Heading>
              <Text type="supporting">{t("analytics.posts.description")}</Text>
              {postRows.length ? (
                <Table
                  data={postRows}
                  idKey="providerPostId"
                  density="compact"
                  textOverflow="truncate"
                  columns={[
                    { key: "content", header: t("analytics.posts.content") },
                    {
                      key: "published",
                      header: t("analytics.posts.published"),
                    },
                    { key: "views", header: t("analytics.metrics.views") },
                    { key: "likes", header: t("analytics.metrics.likes") },
                    {
                      key: "comments",
                      header: t("analytics.metrics.comments"),
                    },
                    { key: "shares", header: t("analytics.posts.shares") },
                    {
                      key: "engagementRate",
                      header: t("analytics.posts.engagementRate"),
                    },
                  ]}
                />
              ) : (
                <Text type="supporting">{t("analytics.posts.empty")}</Text>
              )}
            </VStack>
          </VStack>
        ) : null}
      </VStack>
    </SocialPageShell>
  );
}
