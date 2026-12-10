export type SocialGrowthAgeWindowSnapshot = {
  providerPostId: string;
  publishedAt: Date | string | null;
  capturedAt: Date | string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

export type SocialGrowthAgeWindow = {
  targetAgeDays: 1 | 7 | 30;
  commentAttribution: "provider_aggregate_unattributed";
  minAgeHours: number;
  maxAgeHours: number;
  eligiblePosts: number;
  snapshotPosts: number;
  capturedAt: { from: string | null; to: string | null };
  metrics: Record<
    "views" | "likes" | "comments" | "shares",
    {
      value: number | null;
      availability: "available" | "partial" | "unavailable";
      sampleCount: number;
      source: string;
    }
  >;
};

const WINDOWS = [
  { targetAgeDays: 1 as const, toleranceHours: 12 },
  { targetAgeDays: 7 as const, toleranceHours: 24 },
  { targetAgeDays: 30 as const, toleranceHours: 48 },
];

function parseDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function buildSocialGrowthAgeWindowPerformance(
  eligiblePosts: Array<{
    providerPostId: string | null;
    publishedAt: Date | string | null;
  }>,
  snapshots: SocialGrowthAgeWindowSnapshot[],
  asOf = new Date()
): SocialGrowthAgeWindow[] {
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
    const bestByPost = new Map<
      string,
      { snapshot: SocialGrowthAgeWindowSnapshot; distance: number }
    >();
    for (const snapshot of snapshots) {
      if (!eligiblePostIds.has(snapshot.providerPostId)) continue;
      const publishedAt =
        publishedById.get(snapshot.providerPostId) ??
        parseDate(snapshot.publishedAt);
      const capturedAt = parseDate(snapshot.capturedAt);
      if (!publishedAt || !capturedAt || capturedAt < publishedAt) continue;
      const ageHours =
        (capturedAt.getTime() - publishedAt.getTime()) / 3_600_000;
      if (ageHours < minAgeHours || ageHours > maxAgeHours) continue;
      const distance = Math.abs(ageHours - targetHours);
      const existing = bestByPost.get(snapshot.providerPostId);
      if (
        !existing ||
        distance < existing.distance ||
        (distance === existing.distance &&
          capturedAt > (parseDate(existing.snapshot.capturedAt) ?? new Date(0)))
      ) {
        bestByPost.set(snapshot.providerPostId, { snapshot, distance });
      }
    }
    const selected = Array.from(bestByPost.values(), item => item.snapshot);
    const captureDates = selected
      .map(snapshot => parseDate(snapshot.capturedAt)!)
      .sort((a, b) => a.getTime() - b.getTime());
    const metrics = Object.fromEntries(
      (
        [
          ["views", "views"],
          ["likes", "likes"],
          ["comments", "comments"],
          ["shares", "shares"],
        ] as const
      ).map(([key, field]) => {
        const values = selected
          .map(snapshot => snapshot[field])
          .filter(
            (value): value is number =>
              typeof value === "number" && Number.isFinite(value)
          );
        return [
          key,
          {
            value: values.length
              ? values.reduce((sum, value) => sum + value, 0) / values.length
              : null,
            availability:
              values.length === 0
                ? "unavailable"
                : values.length < eligiblePostIds.size
                  ? "partial"
                  : "available",
            sampleCount: values.length,
            source: `social_post_analytics_snapshots_at_${window.targetAgeDays}d_post_age`,
          },
        ];
      })
    ) as SocialGrowthAgeWindow["metrics"];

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
