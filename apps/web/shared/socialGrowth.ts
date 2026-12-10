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

export const socialGrowthProductControlStateSchema = z.enum([
  "active",
  "paused",
  "excluded",
]);

export const socialGrowthKeywordSourceKindSchema = z.enum([
  "connector_observation",
  "capture_observation",
  "llm_hypothesis",
  "user_entered",
  "deterministic_suggestion",
]);

export const socialGrowthSetProductControlSchema = z.object({
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64),
  scope: z.enum(["product", "page"]).default("page"),
  state: socialGrowthProductControlStateSchema,
  reason: z.string().trim().max(500).nullable().optional(),
  snoozedUntil: z.string().datetime().nullable().optional(),
});

export const socialGrowthResearchKeywordsSchema = z.object({
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64),
  locale: z.enum(["th-TH", "en-US"]).default("th-TH"),
});

export const socialGrowthCreateCompanionHandoffSchema = z.object({
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64).nullable().optional(),
  keywordEvidenceIds: z.array(z.string().uuid()).min(1).max(12),
  requestId: z.string().trim().min(8).max(80),
});

export const socialGrowthAcceptCompanionHandoffSchema = z.object({
  handoffId: z.string().uuid(),
});

export type SocialGrowthStrategy = z.infer<typeof socialGrowthStrategySchema>;
export type SocialGrowthProductControlState = z.infer<
  typeof socialGrowthProductControlStateSchema
>;
export type SocialGrowthKeywordSourceKind = z.infer<
  typeof socialGrowthKeywordSourceKindSchema
>;

export type SocialGrowthProductOpportunity = {
  productId: string;
  productName: string;
  category: string | null;
  brand: string | null;
  catalogStatus: string | null;
  catalogUpdatedAt: string | null;
  pageState: SocialGrowthProductInventoryItem["pageState"];
  failedProductionRunCount: number;
  control: {
    state: SocialGrowthProductControlState;
    scope: "product" | "page" | "default";
    reason: string | null;
    snoozedUntil: string | null;
  };
  recommendation:
    | "try_new_product"
    | "rotate_content_angle"
    | "continue_existing_work"
    | "continue_prepared_content"
    | "review_product_match"
    | "paused"
    | "excluded";
  suitability: "strong_match" | "possible_match" | "unknown";
  rationale: string[];
  lastActivityAt: string | null;
};

export type SocialGrowthKeywordEvidenceItem = {
  id: string;
  keyword: string;
  sourceKind: SocialGrowthKeywordSourceKind;
  provider: string | null;
  locale: string | null;
  evidenceRef: Record<string, unknown>;
  observedMetrics: {
    rank?: number | null;
    monthlySoldCount?: number | null;
    historicalSoldCount?: number | null;
    rating?: number | null;
    reviewCount?: number | null;
    resultCount?: number | null;
    capturedAt?: string | null;
  } | null;
  confidence: number | null;
  createdAt: string;
};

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
  failedRunCount: number;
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
