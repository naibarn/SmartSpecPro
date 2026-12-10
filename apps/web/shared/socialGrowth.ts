import { z } from "zod";

export const SOCIAL_GROWTH_PROVENANCE = [
  "observed",
  "user_override",
  "hypothesis",
  "unknown",
] as const;

export const socialGrowthStrategySchema = z.object({
  pageIdentity: z.string().trim().max(160).nullable().default(null),
  positioning: z.string().trim().max(1200).nullable().default(null),
  primaryContentCategories: z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .default([]),
  expansionCategories: z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .default([]),
  productCategoryPreferences: z
    .array(z.string().trim().min(1).max(100))
    .max(30)
    .default([]),
  publishingFrequencyPerWeek: z
    .number()
    .min(0)
    .max(70)
    .nullable()
    .default(null),
  contentModeDistribution: z
    .record(z.string().trim().min(1).max(64), z.number().min(0).max(1))
    .default({}),
  mediaFormatPreferences: z
    .array(z.string().trim().min(1).max(64))
    .max(20)
    .default([]),
  characterPreferences: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .default([]),
  seriesPreferences: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .default([]),
  creativePreferences: z
    .array(z.string().trim().min(1).max(500))
    .max(30)
    .default([]),
  experimentalContentAllocationPercent: z
    .number()
    .min(0)
    .max(100)
    .nullable()
    .default(null),
  userOverrides: z
    .record(z.string().trim().min(1).max(80), z.unknown())
    .default({}),
});

export type SocialGrowthStrategy = z.infer<typeof socialGrowthStrategySchema>;

export type SocialGrowthMetric = {
  value: number | null;
  availability: "available" | "partial" | "unavailable";
  sampleCount: number;
  source: string;
};

export type SocialPageDnaObserved = {
  pageIdentity: {
    name: string | null;
    category: string | null;
  };
  window: {
    from: string | null;
    to: string | null;
    days: number;
  };
  metrics: {
    views: SocialGrowthMetric;
    likes: SocialGrowthMetric;
    engagements: SocialGrowthMetric;
    follows: SocialGrowthMetric;
    averageViewsPerPost: SocialGrowthMetric;
    averageLikesPerPost: SocialGrowthMetric;
    ageNormalizedViewsPerPostDay: SocialGrowthMetric;
  };
  content: {
    publishedPosts: number;
    snapshotPosts: number;
    formatMix: Record<string, number>;
    topProductCategories: string[];
    unknownAttributionPosts: number;
  };
  evidence: Array<{
    source: string;
    sampleCount: number;
    from: string | null;
    to: string | null;
    fields: string[];
  }>;
};

export type SocialPageDnaReadModel = {
  version: number | null;
  generatedAt: string | null;
  sourceDigest: string | null;
  confidence: "high" | "medium" | "low" | "unavailable";
  observed: SocialPageDnaObserved;
  hypotheses: null;
  hypothesisStatus: "not_requested" | "not_available";
  userOverrides: Record<string, unknown>;
};

export type SocialGrowthAvailability = "available" | "partial" | "unavailable";
export type SocialGrowthFreshness = "fresh" | "stale" | "unknown";

export type SocialGrowthPageReadiness = {
  pageId: number;
  pageName: string;
  pageCategory: string | null;
  pageStatus: string;
  canAnalyze: boolean;
  missingScopes: string[];
  analyticsAvailability: SocialGrowthAvailability;
  analyticsFreshness: SocialGrowthFreshness;
  lastAnalyticsAt: string | null;
  pageAnalyticsDays: number;
  postAnalyticsPosts: number;
  firstAnalyticsDate: string | null;
};

export type SocialGrowthCoverageDay = {
  date: string;
  planned: number;
  production: number;
  scheduledVerified: number;
  scheduledUnverified: number;
  readyToPublish: number;
  videoReady: number;
  published: number;
  missing: number;
  unknown: number;
};

export type SocialGrowthProductInventoryItem = {
  productId: string;
  productName: string;
  category: string | null;
  brand: string | null;
  catalogStatus: string | null;
  pageState:
    | "new_to_page"
    | "active_production"
    | "video_ready"
    | "ready_to_publish"
    | "published"
    | "previously_produced";
  linkedRunCount: number;
  lastActivityAt: string | null;
  attribution: "page_linked" | "catalog_only";
};

export type SocialGrowthContentMemoryEntry = {
  socialPostId: number;
  runId: string | null;
  productId: string | null;
  productName: string | null;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  providerPostId: string | null;
  contentMode: string | null;
  reviewFormat: string | null;
  contentTopic: string | null;
  contentKeywords: string[];
  contentAngle: string | null;
  emotionalTone: string | null;
  storyStructure: string | null;
  characterReferences: string[];
  artifactCount: number;
  performance: {
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    snapshotDate: string | null;
    ageDays: number | null;
  };
  provenance: Record<string, "source_fact" | "user_override" | "unknown">;
};
