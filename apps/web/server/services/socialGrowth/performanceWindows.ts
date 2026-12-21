import type {
  SocialGrowthAgeWindowPerformance,
  SocialGrowthCsvHashtagCohort,
  SocialGrowthCsvMetricName,
  SocialGrowthCsvPerformanceCohort,
  SocialGrowthCsvPerformanceReport,
  SocialGrowthCsvPostPerformance,
  SocialGrowthDiagnostics,
  SocialGrowthMetric,
  SocialGrowthMetricDistribution,
  SocialGrowthPerformanceCohort,
  SocialPageDnaObserved,
} from "../../../shared/socialGrowth";

export type SocialGrowthAgeCheckpointObservation = {
  providerPostId: string;
  publishedAt: Date | string | null;
  capturedAt: Date | string;
  ageCheckpoint: string | null;
  metrics: Record<string, unknown>;
};

export type SocialGrowthCsvMetricObservation = {
  providerPostId: string | null;
  importedAt: Date | string | null;
  metrics: Record<string, unknown>;
};

export type SocialGrowthCsvReportObservation = {
  providerPostId: string | null;
  importedAt: Date | string | null;
  sourceFileName: string | null;
  sourceFileDigest: string | null;
  sourceDefinition: Record<string, unknown>;
  metrics: Record<string, unknown>;
};

export type SocialGrowthCohortPost = {
  providerPostId: string | null;
  publishedAt: Date | string | null;
  dimensions: Array<{
    dimension: string;
    value: string;
    provenance: "source_fact" | "user_override" | "hypothesis";
  }>;
};

function formatDiagnosticNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatCoverage(value: number | null): string {
  return value === null ? "unknown" : `${formatDiagnosticNumber(value * 100)}%`;
}

function ageWindowLabel(targetAgeDays: number) {
  return targetAgeDays === 3 ? "72h" : `${targetAgeDays}d`;
}

function cohortFactId(cohort: SocialGrowthPerformanceCohort, metric: string) {
  return [
    "cohort",
    cohort.targetAgeDays,
    cohort.dimension,
    cohort.provenance,
    cohort.value,
    metric,
  ]
    .map(value => encodeURIComponent(value))
    .join(":");
}

export function buildSocialGrowthDiagnostics(
  observed: Pick<
    SocialPageDnaObserved,
    "audiencePerformanceWindows" | "performanceCohorts"
  >
): SocialGrowthDiagnostics {
  const observedFacts: SocialGrowthDiagnostics["observedFacts"] = [];
  const factIds = new Map<string, string>();

  for (const window of observed.audiencePerformanceWindows) {
    if (window.eligiblePosts < 1) continue;
    const coverage = window.snapshotPosts / window.eligiblePosts;
    observedFacts.push({
      id: `checkpoint:${ageWindowLabel(window.targetAgeDays)}:coverage`,
      kind: "observed_fact",
      statement: `The ${ageWindowLabel(window.targetAgeDays)} age checkpoint has source observations for ${window.snapshotPosts} of ${window.eligiblePosts} eligible posts (${formatCoverage(coverage)} coverage).`,
      evidence: {
        source: "social_post_metric_observations.meta_api_age_checkpoint",
        metric: "checkpoint_observation_coverage",
        targetAgeDays: window.targetAgeDays,
        value: coverage,
        sampleCount: window.snapshotPosts,
        eligibleCount: window.eligiblePosts,
        coverage,
      },
    });
  }

  for (const cohort of observed.performanceCohorts) {
    for (const metricName of [
      "views",
      "likes",
      "comments",
      "shares",
    ] as const) {
      const metric = cohort.metrics[metricName];
      if (metric.median === null || metric.median === undefined) continue;
      const coverage = cohort.eligiblePosts
        ? Math.min(1, metric.sampleCount / cohort.eligiblePosts)
        : null;
      const id = cohortFactId(cohort, metricName);
      factIds.set(id, id);
      observedFacts.push({
        id,
        kind: "observed_fact",
        statement: `Observed median ${metricName} for ${cohort.dimension}="${cohort.value}" (${cohort.provenance}) at ${ageWindowLabel(cohort.targetAgeDays)}: ${formatDiagnosticNumber(metric.median)} (${metric.sampleCount}/${cohort.eligiblePosts}; ${formatCoverage(coverage)} metric coverage).`,
        evidence: {
          source: metric.source,
          metric: `median_${metricName}`,
          targetAgeDays: cohort.targetAgeDays,
          dimension: cohort.dimension,
          cohortValue: cohort.value,
          provenance: cohort.provenance,
          value: metric.median,
          sampleCount: metric.sampleCount,
          eligibleCount: cohort.eligiblePosts,
          coverage,
        },
      });
    }
  }

  const hypotheses: SocialGrowthDiagnostics["hypotheses"] = [];
  for (const cohort of observed.performanceCohorts) {
    if (cohort.provenance !== "hypothesis") continue;
    const views = cohort.metrics.views;
    if (views.median === null || views.median === undefined) continue;
    const basisFactId = cohortFactId(cohort, "views");
    if (!factIds.has(basisFactId)) continue;
    hypotheses.push({
      id: `hypothesis:${basisFactId}`,
      kind: "hypothesis",
      statement: `The unverified ${cohort.dimension}="${cohort.value}" label may be a candidate to test. Its observed median views at ${ageWindowLabel(cohort.targetAgeDays)} are descriptive and do not show that the label caused performance.`,
      basisFactIds: [basisFactId],
      confidence: "low",
    });
  }

  const recommendations: SocialGrowthDiagnostics["recommendations"] = [];
  const incompleteOlderWindows = observedFacts.filter(
    fact =>
      fact.evidence.metric === "checkpoint_observation_coverage" &&
      fact.evidence.targetAgeDays >= 7 &&
      fact.evidence.coverage !== null &&
      fact.evidence.coverage < 1
  );
  if (incompleteOlderWindows.length) {
    recommendations.push({
      id: "recommendation:improve-age-checkpoint-coverage",
      kind: "recommendation",
      statement:
        "Treat older-post cohort comparisons as provisional and improve future age-checkpoint collection before changing the content mix.",
      evidenceFactIds: incompleteOlderWindows.map(fact => fact.id),
      confidence: "low",
    });
  }

  const viewCohorts = observed.performanceCohorts.filter(cohort => {
    const metricCoverage = cohort.eligiblePosts
      ? cohort.metrics.views.sampleCount / cohort.eligiblePosts
      : null;
    return (
      cohort.metrics.views.median !== null &&
      cohort.metrics.views.median !== undefined &&
      cohort.metrics.views.sampleCount >= 3 &&
      metricCoverage !== null &&
      metricCoverage >= 0.6
    );
  });
  const cohortsByDimensionAndAge = new Map<
    string,
    SocialGrowthPerformanceCohort[]
  >();
  for (const cohort of viewCohorts) {
    const key = `${cohort.dimension}:${cohort.targetAgeDays}`;
    const group = cohortsByDimensionAndAge.get(key) ?? [];
    group.push(cohort);
    cohortsByDimensionAndAge.set(key, group);
  }
  for (const [key, cohorts] of cohortsByDimensionAndAge) {
    const distinct = cohorts.filter(
      (cohort, index) =>
        cohorts.findIndex(
          item =>
            item.value === cohort.value && item.provenance === cohort.provenance
        ) === index
    );
    if (distinct.length < 2) continue;
    const ordered = [...distinct].sort(
      (left, right) =>
        (left.metrics.views.median ?? 0) - (right.metrics.views.median ?? 0) ||
        left.value.localeCompare(right.value)
    );
    const low = ordered[0];
    const high = ordered.at(-1);
    if (!low || !high || low === high) continue;
    const lowFactId = cohortFactId(low, "views");
    const highFactId = cohortFactId(high, "views");
    if (!factIds.has(lowFactId) || !factIds.has(highFactId)) continue;
    recommendations.push({
      id: `recommendation:compare:${encodeURIComponent(key)}`,
      kind: "recommendation",
      statement: `Run a follow-up comparison for ${low.dimension} at ${ageWindowLabel(low.targetAgeDays)} using both "${low.value}" and "${high.value}". Their observed median views are ${formatDiagnosticNumber(low.metrics.views.median ?? 0)} and ${formatDiagnosticNumber(high.metrics.views.median ?? 0)}; this is observational and does not establish causation.`,
      evidenceFactIds: [lowFactId, highFactId],
      confidence: "low",
    });
  }

  const hasPartialCoverage = observedFacts.some(
    fact => fact.evidence.coverage !== null && fact.evidence.coverage < 1
  );
  return {
    availability:
      observedFacts.length === 0
        ? "unavailable"
        : hasPartialCoverage
          ? "partial"
          : "available",
    observedFacts,
    hypotheses,
    recommendations: recommendations.slice(0, 10),
  };
}

type PerformanceCohortGroup = {
  dimension: string;
  value: string;
  provenance: SocialGrowthCohortPost["dimensions"][number]["provenance"];
  posts: SocialGrowthCohortPost[];
  postKeys: Set<string>;
};

const WINDOWS = [
  { targetAgeDays: 1 as const, checkpoint: "24h", toleranceHours: 12 },
  { targetAgeDays: 3 as const, checkpoint: "72h", toleranceHours: 1 },
  { targetAgeDays: 7 as const, checkpoint: "7d", toleranceHours: 24 },
  { targetAgeDays: 30 as const, checkpoint: "30d", toleranceHours: 48 },
];

const CSV_METRIC_NAMES = [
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
  "duration",
] as const;

type CsvMetricName = (typeof CSV_METRIC_NAMES)[number];

function parseDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readMetricValue(value: unknown): number | null {
  const metric = record(value);
  if (metric.status && metric.status !== "available") return null;
  const candidate = metric.value;
  return typeof candidate === "number" && Number.isFinite(candidate)
    ? candidate
    : null;
}

function percentile(values: number[], fraction: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower] ?? null;
  return sorted[lower]! * (upper - index) + sorted[upper]! * (index - lower);
}

function distribution(
  values: number[],
  eligibleCount: number,
  unit: string,
  period: string,
  source: string
): SocialGrowthMetricDistribution {
  const sorted = [...values].sort((left, right) => left - right);
  return {
    mean: values.length
      ? values.reduce((sum, value) => sum + value, 0) / values.length
      : null,
    median: percentile(sorted, 0.5),
    minimum: sorted[0] ?? null,
    maximum: sorted.at(-1) ?? null,
    sampleCount: values.length,
    eligibleCount,
    coverage: eligibleCount ? values.length / eligibleCount : null,
    unit,
    period,
    source,
  };
}

function metricSummary(
  values: Array<number | null>,
  denominator: number,
  source: string
): SocialGrowthMetric {
  const known = values.filter((value): value is number => value !== null);
  return {
    value: known.length
      ? known.reduce((sum, value) => sum + value, 0) / known.length
      : null,
    median: percentile(known, 0.5),
    minimum: known.length ? Math.min(...known) : null,
    maximum: known.length ? Math.max(...known) : null,
    availability:
      known.length === 0
        ? "unavailable"
        : known.length < denominator
          ? "partial"
          : "available",
    sampleCount: known.length,
    source,
  };
}

function metricForCheckpoint(
  observation: SocialGrowthAgeCheckpointObservation,
  key: "views" | "likes" | "comments" | "shares"
): number | null {
  const aliases: Record<typeof key, string[]> = {
    views: ["post_media_view", "fb_reels_total_plays", "blue_reels_play_count"],
    likes: ["post_reactions_like_total", "post_media_like"],
    comments: ["comments_count", "post_comments"],
    shares: ["shares_count", "post_shares"],
  };
  for (const alias of aliases[key]) {
    const value = readMetricValue(observation.metrics[alias]);
    if (value !== null) return value;
  }
  return null;
}

export function buildSocialGrowthAgeWindowPerformance(
  eligiblePosts: Array<{
    providerPostId: string | null;
    publishedAt: Date | string | null;
  }>,
  observations: SocialGrowthAgeCheckpointObservation[],
  asOf = new Date()
): SocialGrowthAgeWindowPerformance[] {
  const publishedById = new Map<string, Date>();
  for (const post of eligiblePosts) {
    if (!post.providerPostId) continue;
    const publishedAt = parseDate(post.publishedAt);
    if (publishedAt) publishedById.set(post.providerPostId, publishedAt);
  }

  return WINDOWS.map(window => {
    const targetHours = window.targetAgeDays * 24;
    const minAgeHours = targetHours - window.toleranceHours;
    const maxAgeHours = targetHours + window.toleranceHours;
    const eligiblePostIds = new Set(
      Array.from(publishedById.entries())
        .filter(
          ([, publishedAt]) =>
            (asOf.getTime() - publishedAt.getTime()) / 3_600_000 >= minAgeHours
        )
        .map(([providerPostId]) => providerPostId)
    );
    const selectedByPost = new Map<
      string,
      SocialGrowthAgeCheckpointObservation
    >();

    for (const observation of observations) {
      if (
        observation.ageCheckpoint !== window.checkpoint ||
        !eligiblePostIds.has(observation.providerPostId)
      ) {
        continue;
      }
      const publishedAt = publishedById.get(observation.providerPostId);
      const capturedAt = parseDate(observation.capturedAt);
      if (!publishedAt || !capturedAt || capturedAt < publishedAt) continue;
      const ageHours =
        (capturedAt.getTime() - publishedAt.getTime()) / 3_600_000;
      if (ageHours < minAgeHours || ageHours > maxAgeHours) continue;
      const existing = selectedByPost.get(observation.providerPostId);
      if (
        !existing ||
        capturedAt > (parseDate(existing.capturedAt) ?? new Date(0))
      ) {
        selectedByPost.set(observation.providerPostId, observation);
      }
    }

    const selected = [...selectedByPost.values()];
    const captureDates = selected
      .map(item => parseDate(item.capturedAt)!)
      .sort((left, right) => left.getTime() - right.getTime());
    const metrics = Object.fromEntries(
      (["views", "likes", "comments", "shares"] as const).map(key => {
        const values = selected.map(item => metricForCheckpoint(item, key));
        const summary = metricSummary(
          values,
          eligiblePostIds.size,
          `social_post_metric_observations.meta_api_age_checkpoint_${window.checkpoint}`
        );
        return [key, summary];
      })
    ) as SocialGrowthAgeWindowPerformance["metrics"];

    return {
      targetAgeDays: window.targetAgeDays,
      commentAttribution: "provider_aggregate_unattributed",
      minAgeHours,
      maxAgeHours,
      eligiblePosts: eligiblePostIds.size,
      snapshotPosts: selected.length,
      capturedAt: {
        from: captureDates[0]?.toISOString() ?? null,
        to: captureDates.at(-1)?.toISOString() ?? null,
      },
      metrics,
    };
  });
}

export function buildSocialGrowthPerformanceCohorts(
  posts: SocialGrowthCohortPost[],
  observations: SocialGrowthAgeCheckpointObservation[],
  asOf = new Date()
): SocialGrowthPerformanceCohort[] {
  const groups = new Map<string, PerformanceCohortGroup>();
  for (const [postIndex, post] of posts.entries()) {
    for (const dimension of post.dimensions) {
      const dimensionName = dimension.dimension.trim().slice(0, 64);
      const value = dimension.value.trim().slice(0, 160);
      if (!dimensionName || !value) continue;
      const key = [dimensionName, dimension.provenance, value].join("\u001f");
      const postKey = post.providerPostId ?? `post:${postIndex}`;
      const group = groups.get(key) ?? {
        dimension: dimensionName,
        value,
        provenance: dimension.provenance,
        posts: [],
        postKeys: new Set<string>(),
      };
      if (!group.postKeys.has(postKey)) {
        group.posts.push(post);
        group.postKeys.add(postKey);
      }
      groups.set(key, group);
    }
  }

  const groupsByDimension = new Map<string, PerformanceCohortGroup[]>();
  for (const group of groups.values()) {
    const dimensionGroups = groupsByDimension.get(group.dimension) ?? [];
    dimensionGroups.push(group);
    groupsByDimension.set(group.dimension, dimensionGroups);
  }
  const selectedGroups = [...groupsByDimension.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([, dimensionGroups]) =>
      dimensionGroups
        .sort(
          (left, right) =>
            right.posts.length - left.posts.length ||
            left.value.localeCompare(right.value) ||
            left.provenance.localeCompare(right.provenance)
        )
        .slice(0, 6)
    );
  return selectedGroups.flatMap(group =>
    buildSocialGrowthAgeWindowPerformance(
      group.posts.map(post => ({
        providerPostId: post.providerPostId,
        publishedAt: post.publishedAt,
      })),
      observations,
      asOf
    )
      .filter(window => window.eligiblePosts > 0)
      .map(window => ({
        dimension: group.dimension,
        value: group.value,
        provenance: group.provenance,
        targetAgeDays: window.targetAgeDays,
        eligiblePosts: window.eligiblePosts,
        snapshotPosts: window.snapshotPosts,
        coverage: window.eligiblePosts
          ? window.snapshotPosts / window.eligiblePosts
          : null,
        metrics: window.metrics,
      }))
  );
}

function metricEntries(metrics: Record<string, unknown>) {
  return Object.entries(metrics).flatMap(([key, raw]) => {
    const value = record(raw);
    if (!CSV_METRIC_NAMES.includes(value.canonicalName as CsvMetricName))
      return [];
    return [
      {
        key,
        canonicalName: value.canonicalName as CsvMetricName,
        rawHeader: typeof value.rawHeader === "string" ? value.rawHeader : key,
        value:
          typeof value.value === "number" &&
          Number.isFinite(value.value) &&
          value.status === "available"
            ? value.value
            : null,
        unit: typeof value.unit === "string" ? value.unit : "unknown",
        period: typeof value.period === "string" ? value.period : "unspecified",
      },
    ];
  });
}

function timeToSeconds(value: number, unit: string): number {
  if (unit === "minutes") return value * 60;
  if (unit === "milliseconds") return value / 1_000;
  return value;
}

export function summarizeSocialGrowthCsvPerformance(
  observations: SocialGrowthCsvMetricObservation[],
  eligiblePosts: number
) {
  const latestByPost = new Map<string, SocialGrowthCsvMetricObservation>();
  for (const observation of observations) {
    if (!observation.providerPostId) continue;
    const existing = latestByPost.get(observation.providerPostId);
    const importedAt = parseDate(observation.importedAt) ?? new Date(0);
    const existingImportedAt = parseDate(existing?.importedAt) ?? new Date(0);
    if (!existing || importedAt > existingImportedAt) {
      latestByPost.set(observation.providerPostId, observation);
    }
  }

  const latestRows = [...latestByPost.entries()];
  const grouped = new Map<
    string,
    {
      name: CsvMetricName;
      unit: string;
      period: string;
      source: string;
      values: number[];
    }
  >();
  const ratios: number[] = [];
  const followRates: number[] = [];

  for (const [, observation] of latestRows) {
    const entries = metricEntries(observation.metrics);
    for (const entry of entries) {
      const groupKey = [
        entry.canonicalName,
        entry.rawHeader,
        entry.unit,
        entry.period,
      ].join("|");
      let group = grouped.get(groupKey);
      if (!group) {
        group = {
          name: entry.canonicalName,
          unit: entry.unit,
          period: entry.period,
          source: `meta_csv:${entry.rawHeader}`,
          values: [],
        };
        grouped.set(groupKey, group);
      }
      if (entry.value !== null) group.values.push(entry.value);
    }

    const firstAvailable = (name: CsvMetricName) =>
      entries.find(item => item.canonicalName === name && item.value !== null);
    const averageWatchTime = firstAvailable("average_watch_time");
    const duration = firstAvailable("duration");
    if (
      averageWatchTime &&
      duration &&
      (averageWatchTime.period === duration.period ||
        averageWatchTime.period === "unspecified" ||
        duration.period === "unspecified") &&
      duration.value! > 0
    ) {
      ratios.push(
        timeToSeconds(averageWatchTime.value!, averageWatchTime.unit) /
          timeToSeconds(duration.value!, duration.unit)
      );
    }

    const follows = firstAvailable("follows");
    const views = firstAvailable("views");
    if (
      follows &&
      views &&
      views.value! > 0 &&
      (follows.period === views.period ||
        follows.period === "unspecified" ||
        views.period === "unspecified")
    ) {
      followRates.push((follows.value! / views.value!) * 1_000);
    }
  }

  const metrics: Partial<
    Record<CsvMetricName, SocialGrowthMetricDistribution[]>
  > = {};
  for (const group of grouped.values()) {
    metrics[group.name] ??= [];
    metrics[group.name]!.push(
      distribution(
        group.values,
        eligiblePosts,
        group.unit,
        group.period,
        group.source
      )
    );
  }

  return {
    metrics,
    clicks: {
      value: null,
      availability: "unavailable",
      sampleCount: 0,
      source: "unavailable: no supported click metric in imported observations",
    } satisfies SocialGrowthMetric,
    conversions: {
      value: null,
      availability: "unavailable",
      sampleCount: 0,
      source:
        "unavailable: no linked conversion metric in imported observations",
    } satisfies SocialGrowthMetric,
    watchTimeToDurationRatio: metricSummary(
      ratios,
      eligiblePosts,
      "meta_csv:average_watch_time/duration; watch-time ratio, not completion rate"
    ),
    followsPer1000Views: metricSummary(
      followRates,
      eligiblePosts,
      "meta_csv:follows per 1,000 matched views"
    ),
    nonFollowerShare: {
      value: null,
      availability: "unavailable" as const,
      sampleCount: 0,
      source:
        "unavailable: no matched follower/non-follower breakdown in imported observations",
    } satisfies SocialGrowthMetric,
  };
}

export function buildSocialGrowthCsvPerformanceReport(
  observations: SocialGrowthCsvReportObservation[],
  timezone = "Asia/Bangkok"
): SocialGrowthCsvPerformanceReport {
  const latestByPost = new Map<string, SocialGrowthCsvReportObservation>();
  for (const observation of observations) {
    if (!observation.providerPostId) continue;
    const existing = latestByPost.get(observation.providerPostId);
    if (
      !existing ||
      (parseDate(observation.importedAt)?.getTime() ?? 0) >=
        (parseDate(existing.importedAt)?.getTime() ?? 0)
    ) {
      latestByPost.set(observation.providerPostId, observation);
    }
  }

  const posts: SocialGrowthCsvPostPerformance[] = Array.from(
    latestByPost.entries(),
    ([providerPostId, observation]) => {
      const definition = record(observation.sourceDefinition);
      const metrics: SocialGrowthCsvPostPerformance["metrics"] = {};
      for (const entry of metricEntries(observation.metrics)) {
        const current = metrics[entry.canonicalName];
        if (current?.status === "available" || current?.status === "missing")
          continue;
        const rawMetric = record(observation.metrics[entry.key]);
        metrics[entry.canonicalName] = {
          value: entry.value,
          unit: entry.unit,
          period: entry.period,
          rawHeader: entry.rawHeader,
          status:
            rawMetric.status === "missing" || rawMetric.status === "invalid"
              ? rawMetric.status
              : entry.value === null
                ? "missing"
                : "available",
        };
      }
      const publishedAt = parseDate(
        typeof definition.publishedAt === "string"
          ? definition.publishedAt
          : null
      );
      let permalink: string | null = null;
      if (typeof definition.permalink === "string") {
        try {
          const url = new URL(definition.permalink);
          if (
            url.protocol === "https:" &&
            (url.hostname === "facebook.com" ||
              url.hostname.endsWith(".facebook.com") ||
              url.hostname === "fb.watch")
          ) {
            permalink = url.toString();
          }
        } catch {
          permalink = null;
        }
      }
      return {
        providerPostId,
        title:
          typeof definition.contentText === "string"
            ? definition.contentText.slice(0, 1000)
            : null,
        permalink,
        publishedAt: publishedAt?.toISOString() ?? null,
        contentType:
          typeof definition.contentType === "string" &&
          definition.contentType.trim()
            ? definition.contentType.trim()
            : null,
        importedAt: parseDate(observation.importedAt)?.toISOString() ?? null,
        sourceFileName: observation.sourceFileName,
        metrics,
      };
    }
  );

  const fileRows = new Map<
    string,
    SocialGrowthCsvPerformanceReport["sourceFiles"][number]
  >();
  for (const observation of observations) {
    const digest = observation.sourceFileDigest;
    const key =
      digest ??
      `${observation.sourceFileName ?? "unknown"}:${observation.importedAt ?? ""}`;
    const existing = fileRows.get(key);
    if (existing) existing.rows += 1;
    else {
      fileRows.set(key, {
        name: observation.sourceFileName,
        importedAt: parseDate(observation.importedAt)?.toISOString() ?? null,
        digest,
        rows: 1,
      });
    }
  }

  const cohorts = new Map<
    string,
    SocialGrowthCsvPerformanceReport["contentTypeCohorts"][number]
  >();
  const valuesByCohort = new Map<
    string,
    Map<
      string,
      { values: number[]; unit: string; period: string; source: string }
    >
  >();
  for (const post of posts) {
    const contentType = post.contentType ?? "unknown";
    const cohort = cohorts.get(contentType) ?? {
      contentType,
      postCount: 0,
      metrics: {},
    };
    cohort.postCount += 1;
    cohorts.set(contentType, cohort);
    const groups = valuesByCohort.get(contentType) ?? new Map();
    for (const [name, metric] of Object.entries(post.metrics) as Array<
      [
        SocialGrowthCsvMetricName,
        NonNullable<
          SocialGrowthCsvPostPerformance["metrics"][SocialGrowthCsvMetricName]
        >,
      ]
    >) {
      if (metric.status !== "available" || metric.value === null) continue;
      const key = [name, metric.rawHeader, metric.unit, metric.period].join(
        "|"
      );
      const group = groups.get(key) ?? {
        values: [],
        unit: metric.unit,
        period: metric.period,
        source: `meta_csv:${metric.rawHeader}`,
      };
      group.values.push(metric.value);
      groups.set(key, group);
    }
    valuesByCohort.set(contentType, groups);
  }
  for (const [contentType, groups] of valuesByCohort) {
    const cohort = cohorts.get(contentType)!;
    for (const [key, group] of groups) {
      const metricName = key.split("|")[0] as SocialGrowthCsvMetricName;
      cohort.metrics[metricName] ??= [];
      cohort.metrics[metricName]!.push(
        distribution(
          group.values,
          cohort.postCount,
          group.unit,
          group.period,
          group.source
        )
      );
    }
  }

  const hashtagCohorts = new Map<
    string,
    {
      postCount: number;
      followsPer1000Views: Map<string, number[]>;
      metrics: Map<
        string,
        { values: number[]; unit: string; period: string; source: string }
      >;
      contentTypes: Map<
        string,
        {
          postCount: number;
          metrics: Map<
            string,
            { values: number[]; unit: string; period: string; source: string }
          >;
        }
      >;
    }
  >();
  for (const post of posts) {
    const hashtags = new Set(
      (post.title?.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [])
        .map(value =>
          value.slice(1).normalize("NFKC").toLowerCase().slice(0, 80)
        )
        .filter(Boolean)
    );
    for (const hashtag of hashtags) {
      const cohort = hashtagCohorts.get(hashtag) ?? {
        postCount: 0,
        followsPer1000Views: new Map(),
        metrics: new Map(),
        contentTypes: new Map(),
      };
      cohort.postCount += 1;
      const contentType = post.contentType ?? "unknown";
      const contentTypeCohort = cohort.contentTypes.get(contentType) ?? {
        postCount: 0,
        metrics: new Map(),
      };
      contentTypeCohort.postCount += 1;
      const views = post.metrics.views;
      const follows = post.metrics.follows;
      if (
        views?.status === "available" &&
        views.value !== null &&
        views.value > 0 &&
        follows?.status === "available" &&
        follows.value !== null &&
        follows.period === views.period &&
        views.period !== "unspecified"
      ) {
        const rates = cohort.followsPer1000Views.get(views.period) ?? [];
        rates.push((follows.value / views.value) * 1_000);
        cohort.followsPer1000Views.set(views.period, rates);
      }
      for (const [name, metric] of Object.entries(post.metrics) as Array<
        [
          SocialGrowthCsvMetricName,
          NonNullable<
            SocialGrowthCsvPostPerformance["metrics"][SocialGrowthCsvMetricName]
          >,
        ]
      >) {
        if (metric.status !== "available" || metric.value === null) continue;
        const key = [name, metric.rawHeader, metric.unit, metric.period].join(
          "|"
        );
        const group = cohort.metrics.get(key) ?? {
          values: [],
          unit: metric.unit,
          period: metric.period,
          source: `meta_csv:${metric.rawHeader}`,
        };
        group.values.push(metric.value);
        cohort.metrics.set(key, group);
        const contentTypeGroup = contentTypeCohort.metrics.get(key) ?? {
          values: [],
          unit: metric.unit,
          period: metric.period,
          source: `meta_csv:${metric.rawHeader}`,
        };
        contentTypeGroup.values.push(metric.value);
        contentTypeCohort.metrics.set(key, contentTypeGroup);
      }
      cohort.contentTypes.set(contentType, contentTypeCohort);
      hashtagCohorts.set(hashtag, cohort);
    }
  }
  const hashtagReport: SocialGrowthCsvPerformanceReport["hashtagCohorts"] = [
    ...hashtagCohorts.entries(),
  ]
    .map(([hashtag, cohort]) => {
      const metrics: SocialGrowthCsvHashtagCohort["metrics"] = {};
      const contentTypeCohorts: SocialGrowthCsvHashtagCohort["contentTypeCohorts"] =
        [...cohort.contentTypes.entries()]
          .map(([contentType, contentTypeCohort]) => {
            const metrics: SocialGrowthCsvPerformanceCohort["metrics"] = {};
            for (const [key, group] of contentTypeCohort.metrics) {
              const metricName = key.split("|")[0] as SocialGrowthCsvMetricName;
              metrics[metricName] ??= [];
              metrics[metricName]!.push(
                distribution(
                  group.values,
                  contentTypeCohort.postCount,
                  group.unit,
                  group.period,
                  group.source
                )
              );
            }
            return {
              contentType,
              postCount: contentTypeCohort.postCount,
              metrics,
            };
          })
          .sort((left, right) => right.postCount - left.postCount);
      for (const [key, group] of cohort.metrics) {
        const metricName = key.split("|")[0] as SocialGrowthCsvMetricName;
        metrics[metricName] ??= [];
        metrics[metricName]!.push(
          distribution(
            group.values,
            cohort.postCount,
            group.unit,
            group.period,
            group.source
          )
        );
      }
      return {
        hashtag,
        postCount: cohort.postCount,
        followsPer1000Views: [...cohort.followsPer1000Views].map(
          ([period, values]) =>
            distribution(
              values,
              cohort.postCount,
              "follows/1,000 views",
              period,
              "meta_csv:follows/views; matching period"
            )
        ),
        contentTypeCohorts,
        metrics,
      };
    })
    .sort(
      (left, right) =>
        right.postCount - left.postCount ||
        left.hashtag.localeCompare(right.hashtag)
    )
    .slice(0, 50);

  const dates = posts
    .map(post => post.publishedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  const postingTimeGroups = Array.from({ length: 6 }, (_, index) => ({
    startHour: index * 4,
    endHour: index * 4 + 3,
    postCount: 0,
    views: [] as number[],
  }));
  for (const post of posts) {
    if (!post.publishedAt) continue;
    const hourText = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(post.publishedAt));
    const hour = Number(hourText);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    const group = postingTimeGroups[Math.floor(hour / 4)];
    if (!group) continue;
    group.postCount += 1;
    const views = post.metrics.views;
    if (views?.status === "available" && views.value !== null) {
      group.views.push(views.value);
    }
  }
  const viewMetric = (post: SocialGrowthCsvPostPerformance) =>
    post.metrics.views?.value ?? null;
  return {
    importedPosts: posts.length,
    sourceFiles: [...fileRows.values()].sort((left, right) =>
      (right.importedAt ?? "").localeCompare(left.importedAt ?? "")
    ),
    publishedAt: { from: dates[0] ?? null, to: dates.at(-1) ?? null },
    captionPosts: posts.filter(post => Boolean(post.title?.trim())).length,
    posts: posts.sort(
      (left, right) =>
        (viewMetric(right) ?? -1) - (viewMetric(left) ?? -1) ||
        (right.publishedAt ?? "").localeCompare(left.publishedAt ?? "")
    ),
    contentTypeCohorts: [...cohorts.values()].sort(
      (left, right) => right.postCount - left.postCount
    ),
    postingTimeCohorts: postingTimeGroups.map(group => ({
      startHour: group.startHour,
      endHour: group.endHour,
      postCount: group.postCount,
      views: distribution(
        group.views,
        group.postCount,
        "views",
        "per_post",
        "meta_csv:published_at_local_time"
      ),
    })),
    hashtagCohorts: hashtagReport,
  };
}
