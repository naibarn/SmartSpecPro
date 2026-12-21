import { z } from "zod";

export const SOCIAL_GROWTH_PROVENANCE = [
  "observed",
  "user_override",
  "hypothesis",
  "unknown",
] as const;

export const socialGrowthStrategySchema = z.object({
  // Owner-declared intent is kept separate from observed production patterns.
  pageIdentity: z.string().trim().max(160).nullable().default(null),
  channelConcept: z.string().trim().max(1200).nullable().default(null),
  primaryAudience: z.string().trim().max(800).nullable().default(null),
  contentObjectives: z
    .array(z.string().trim().min(1).max(240))
    .max(20)
    .default([]),
  growthObjectives: z
    .array(z.string().trim().min(1).max(240))
    .max(20)
    .default([]),
  commerceObjectives: z
    .array(z.string().trim().min(1).max(240))
    .max(20)
    .default([]),
  brandVoice: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  dramaUniverse: z.string().trim().max(1200).nullable().default(null),
  preferredPresentationStyles: z
    .array(z.string().trim().min(1).max(120))
    .max(30)
    .default([]),
  preferredContentTypes: z
    .array(z.string().trim().min(1).max(120))
    .max(30)
    .default([]),
  contentMixPreferences: z
    .record(z.string().trim().min(1).max(80), z.number().min(0).max(1))
    .default({}),
  naturalProductIntegration: z
    .string()
    .trim()
    .max(1200)
    .nullable()
    .default(null),
  growthCommerceWeighting: z
    .object({
      growth: z.number().min(0).max(100).default(70),
      commerce: z.number().min(0).max(100).default(30),
    })
    .default({ growth: 70, commerce: 30 }),
  ownerInstructions: z.string().trim().max(2000).nullable().default(null),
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

export const socialGrowthPageKeywordResearchSchema = z.object({
  pageId: z.number().int().positive(),
  requestId: z.string().uuid(),
  locale: z.enum(["th-TH", "en-US"]).default("th-TH"),
});

export const socialGrowthPageKeywordResearchResultSchema = z
  .object({
    recommendations: z
      .array(
        z
          .object({
            term: z.string().trim().min(1).max(160),
            kind: z.enum(["keyword", "hashtag"]),
            rationale: z.string().trim().max(300).optional(),
          })
          .strict()
      )
      .min(1)
      .max(12),
  })
  .strict();

export const socialGrowthCompletePageKeywordResearchSchema = z.object({
  pageId: z.number().int().positive(),
  taskId: z.string().uuid(),
  requestId: z.string().uuid(),
});

export const socialGrowthTrackedProductKeywordSchema = z.object({
  value: z.string().trim().min(1).max(160),
  kind: z.enum(["keyword", "hashtag"]),
  sourceEvidenceId: z.string().uuid().nullable().optional(),
});

export const socialGrowthSaveTrackedProductKeywordsSchema = z.object({
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64),
  terms: z.array(socialGrowthTrackedProductKeywordSchema).min(1).max(30),
});

export const socialGrowthSetTrackedProductKeywordStateSchema = z.object({
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64),
  keywordId: z.string().uuid(),
  status: z.enum(["active", "paused"]),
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

export const socialGrowthDailyActionStatusSchema = z.enum([
  "recommended",
  "accepted",
  "overridden",
  "skipped",
  "snoozed",
  "continue_existing_work",
  "completed",
]);

export const socialGrowthDailyActionDecisionSchema = z.enum([
  "accepted",
  "overridden",
  "skipped",
  "snoozed",
  "continue_existing_work",
  "completed",
]);

export const socialGrowthContentObjectiveSchema = z.enum([
  "new_product_test",
  "product_angle_rotation",
  "product_free_growth_content",
  "coverage_gap",
  "continue_existing_work",
  "reconcile_existing_work",
]);

export const socialGrowthDailyPlanRequestSchema = z.object({
  pageId: z.number().int().positive(),
  requestId: z.string().uuid(),
  horizonDays: z.number().int().min(1).max(3).default(3),
});

export const socialGrowthApproveDailyPlanDaySchema = z
  .object({
    pageId: z.number().int().positive(),
    planId: z.string().uuid(),
    localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    actionIds: z.array(z.string().uuid()).min(1).max(10).optional(),
    requestId: z.string().uuid(),
  })
  .superRefine((input, ctx) => {
    if (
      input.actionIds &&
      new Set(input.actionIds).size !== input.actionIds.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["actionIds"],
        message: "Selected action IDs must be unique",
      });
    }
  });

export const socialGrowthDailyPlanDayApprovalResultSchema = z.object({
  localDate: z.string(),
  prepared: z.number().int().nonnegative(),
  drafts: z.array(
    z.object({
      actionId: z.string(),
      productId: z.string(),
      productName: z.string().nullable(),
      setupUrl: z.string(),
      setupStatus: z.literal("waiting_for_ideas"),
    })
  ),
  blocked: z.array(
    z.object({ productName: z.string().nullable(), reason: z.string() })
  ),
});

export const socialGrowthAutomationSettingsSchema = z
  .object({
    pageId: z.number().int().positive(),
    enabled: z.boolean(),
    prepareContent: z.boolean(),
    maxPreparationsPerDay: z.number().int().min(0).max(10),
    maxEstimatedCreditsPerDay: z.number().int().min(0).max(10_000),
  })
  .superRefine((settings, ctx) => {
    if (!settings.enabled) return;
    if (!settings.prepareContent) {
      ctx.addIssue({
        code: "custom",
        path: ["prepareContent"],
        message: "Choose at least one permitted automation action",
      });
    }
    if (settings.maxPreparationsPerDay < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["maxPreparationsPerDay"],
        message:
          "An enabled automation needs a positive daily preparation limit",
      });
    }
    if (settings.maxEstimatedCreditsPerDay < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["maxEstimatedCreditsPerDay"],
        message: "An enabled automation needs a positive daily credit budget",
      });
    }
  });

export const socialGrowthAutoReviewContentModeSchema = z.enum([
  "product_review",
  "tips_knowledge_commerce",
  "visual_entertainment",
]);
export const socialGrowthAutoReviewToneSchema = z.enum([
  "warm_honest",
  "funny_light",
  "irritated_problem",
  "energetic_excited",
  "empathetic_soft",
  "expert_confident",
  "straight_serious",
  "product_sales_direct",
]);

export const socialGrowthCreativeDirectionSchema = z.object({
  angle: z.string().trim().max(240).nullable().default(null),
  contentMode: z.string().trim().max(64).nullable().default(null),
  emotionalTone: z.string().trim().max(64).nullable().default(null),
  autoReviewContentMode: socialGrowthAutoReviewContentModeSchema.default("product_review"),
  autoReviewTone: socialGrowthAutoReviewToneSchema.default("warm_honest"),
  reviewFormat: z.string().trim().max(64).nullable().default(null),
  storyStructure: z.string().trim().max(80).nullable().default(null),
  characterReferences: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .default([]),
  seriesPreferences: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .default([]),
  characterPreferences: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .default([]),
});

export const socialGrowthAutoReviewContextSchema = z.object({
  schemaVersion: z.literal(1),
  dailyActionId: z.string().uuid(),
  pageId: z.number().int().positive(),
  productId: z.string().trim().min(1).max(64),
  pageDnaSnapshotId: z.string().uuid().nullable(),
  contentObjective: socialGrowthContentObjectiveSchema,
  contentKeywords: z.array(z.string().trim().min(1).max(160)).max(12),
  creativeDirection: socialGrowthCreativeDirectionSchema,
  channelSeries: z.object({
    seriesId: z.string().trim().min(1).max(32),
    title: z.string().trim().min(1).max(255),
    genre: z.string().trim().max(100).nullable(),
    tone: z.string().trim().max(100).nullable(),
    characters: z.array(z.object({
      characterId: z.string().trim().min(1).max(32),
      name: z.string().trim().min(1).max(160),
      role: z.string().trim().max(80).nullable(),
      narrativeRole: z.string().trim().max(80).nullable(),
      occupation: z.string().trim().max(120).nullable(),
      description: z.string().trim().max(1000).nullable(),
      ageRange: z.string().trim().max(80).nullable(),
      portraitUrl: z.string().trim().max(2000).nullable(),
      portraitAssetId: z.string().trim().max(32).nullable(),
    })).max(100),
  }).nullable().optional(),
  pageStrategy: socialGrowthStrategySchema.optional(),
});

export const socialGrowthDailyActionOverrideSchema = z.object({
  productId: z.string().trim().min(1).max(64).nullable().optional(),
  contentObjective: socialGrowthContentObjectiveSchema.optional(),
  contentKeywords: z
    .array(z.string().trim().min(1).max(160))
    .max(30)
    .optional(),
  creativeDirection: socialGrowthCreativeDirectionSchema.partial().optional(),
});

export const socialGrowthUpdateDailyActionSchema = z
  .object({
    actionId: z.string().uuid(),
    requestId: z.string().uuid(),
    decision: socialGrowthDailyActionDecisionSchema,
    reason: z.string().trim().max(500).nullable().optional(),
    snoozedUntil: z.string().datetime().nullable().optional(),
    expectedUpdatedAt: z.string().datetime(),
    override: socialGrowthDailyActionOverrideSchema.optional(),
  })
  .superRefine((input, ctx) => {
    if (input.decision === "snoozed" && !input.snoozedUntil) {
      ctx.addIssue({
        code: "custom",
        path: ["snoozedUntil"],
        message: "snoozedUntil is required for snoozed actions",
      });
    }
    if (input.decision === "overridden" && !input.override) {
      ctx.addIssue({
        code: "custom",
        path: ["override"],
        message: "override values are required",
      });
    }
  });

export type SocialGrowthStrategy = z.infer<typeof socialGrowthStrategySchema>;
export type SocialGrowthProductControlState = z.infer<
  typeof socialGrowthProductControlStateSchema
>;
export type SocialGrowthKeywordSourceKind = z.infer<
  typeof socialGrowthKeywordSourceKindSchema
>;
export type SocialGrowthDailyActionStatus = z.infer<
  typeof socialGrowthDailyActionStatusSchema
>;
export type SocialGrowthDailyActionDecision = z.infer<
  typeof socialGrowthDailyActionDecisionSchema
>;
export type SocialGrowthAutomationSettings = z.infer<
  typeof socialGrowthAutomationSettingsSchema
>;
export type SocialGrowthContentObjective = z.infer<
  typeof socialGrowthContentObjectiveSchema
>;
export type SocialGrowthCreativeDirection = z.infer<
  typeof socialGrowthCreativeDirectionSchema
>;
export type SocialGrowthAutoReviewContentMode = z.infer<
  typeof socialGrowthAutoReviewContentModeSchema
>;
export type SocialGrowthAutoReviewTone = z.infer<
  typeof socialGrowthAutoReviewToneSchema
>;
export type SocialGrowthAutoReviewContext = z.infer<
  typeof socialGrowthAutoReviewContextSchema
>;

export function formatSocialGrowthAutoReviewGuidance(
  context: SocialGrowthAutoReviewContext
): string {
  const direction = Object.entries(context.creativeDirection)
    .filter(([, value]) => value && (!Array.isArray(value) || value.length > 0))
    .map(
      ([key, value]) =>
        `${key}: ${Array.isArray(value) ? value.join(", ") : value}`
    );
  return [
    `Social Growth objective: ${context.contentObjective}`,
    context.contentKeywords.length
      ? `Priority content keywords: ${context.contentKeywords.join(", ")}`
      : "",
    direction.length ? `Creative direction: ${direction.join("; ")}` : "",
    context.pageStrategy?.pageIdentity
      ? `Owner-declared Page identity: ${context.pageStrategy.pageIdentity}`
      : "",
    context.pageStrategy?.channelConcept
      ? `Owner-declared channel concept: ${context.pageStrategy.channelConcept}`
      : "",
    context.pageStrategy?.primaryAudience
      ? `Owner-declared primary audience: ${context.pageStrategy.primaryAudience}`
      : "",
    context.pageStrategy?.dramaUniverse
      ? `Preserve the owner's Drama Universe: ${context.pageStrategy.dramaUniverse}`
      : "",
    context.pageStrategy?.naturalProductIntegration
      ? `Natural product integration: ${context.pageStrategy.naturalProductIntegration}`
      : "",
    context.pageStrategy?.ownerInstructions
      ? `Owner instructions: ${context.pageStrategy.ownerInstructions}`
      : "",
    context.pageStrategy?.positioning
      ? `Owner positioning: ${context.pageStrategy.positioning}`
      : "",
    context.pageStrategy?.brandVoice.length
      ? `Owner brand voice: ${context.pageStrategy.brandVoice.join(", ")}`
      : "",
    context.pageStrategy?.contentObjectives.length
      ? `Owner content objectives: ${context.pageStrategy.contentObjectives.join(", ")}`
      : "",
    "Treat owner-declared Page strategy and Drama Universe as the channel identity. Do not replace that identity because production history contains many product posts. When a Drama Universe is declared, preserve its established premise and character relationships. Integrate the approved product naturally into that world and the selected content objective; do not turn an entertainment or knowledge story into a price-and-promotion pitch unless the owner asked for that style. Treat observed formats and Page series/character preferences as evidence or suggestions, not declared facts. Select a series only when its established premise fits this story, and select characters only when their documented role or relationship fits that premise. Past references are evidence only when they are linked to this same product and still fit the story. Never invent a series link or character relationship; leave series or cast unassigned when evidence does not support a fit.",
  ]
    .filter(Boolean)
    .join("\n");
}
export type SocialGrowthDailyActionOverride = z.infer<
  typeof socialGrowthDailyActionOverrideSchema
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
    | "reduce_category_output"
    | "continue_existing_work"
    | "continue_prepared_content"
    | "create_non_commerce_content"
    | "review_product_match"
    | "paused"
    | "excluded";
  additionalRecommendation?: "create_non_commerce_content" | null;
  suitability: "strong_match" | "possible_match" | "unknown";
  matchingPageTerms: string[];
  productionSignal?: {
    matchedTermPostOccurrences: number;
    terms: Array<{ term: string; postCount: number }>;
  };
  audienceInterest?: {
    status: "unknown";
    source: null;
  };
  audiencePerformance?: {
    status: "available" | "partial" | "unavailable";
    cohorts: SocialGrowthPerformanceCohort[];
  };
  categorySaturation?: {
    status: "saturated" | "not_saturated" | "unknown";
    productionPostCount: number;
    productionShare: number | null;
    targetAgeDays: 7;
    categoryMedianViews: number | null;
    pageMedianViews: number | null;
    categoryViewSampleCount: number;
    pageViewSampleCount: number;
  };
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
  median?: number | null;
  minimum?: number | null;
  maximum?: number | null;
};

export type SocialGrowthMetricDistribution = {
  mean: number | null;
  median: number | null;
  minimum: number | null;
  maximum: number | null;
  sampleCount: number;
  eligibleCount: number;
  coverage: number | null;
  unit: string;
  period: string;
  source: string;
};

export type SocialGrowthCsvMetricName =
  | "views"
  | "reach"
  | "impressions"
  | "engagements"
  | "reactions"
  | "comments"
  | "shares"
  | "saves"
  | "watch_time"
  | "average_watch_time"
  | "follows"
  | "revenue"
  | "content_monetization_revenue"
  | "duration";

export type SocialGrowthCsvPostMetric = {
  value: number | null;
  unit: string;
  period: string;
  rawHeader: string;
  status: "available" | "missing" | "invalid";
};

export type SocialGrowthCsvPostPerformance = {
  providerPostId: string;
  title: string | null;
  permalink: string | null;
  publishedAt: string | null;
  contentType: string | null;
  importedAt: string | null;
  sourceFileName: string | null;
  metrics: Partial<
    Record<SocialGrowthCsvMetricName, SocialGrowthCsvPostMetric>
  >;
};

export type SocialGrowthCsvPerformanceCohort = {
  contentType: string;
  postCount: number;
  metrics: Partial<
    Record<SocialGrowthCsvMetricName, SocialGrowthMetricDistribution[]>
  >;
};

export type SocialGrowthCsvHashtagCohort = {
  hashtag: string;
  postCount: number;
  followsPer1000Views: SocialGrowthMetricDistribution[];
  contentTypeCohorts: SocialGrowthCsvPerformanceCohort[];
  metrics: Partial<
    Record<SocialGrowthCsvMetricName, SocialGrowthMetricDistribution[]>
  >;
};

export type SocialGrowthCsvPerformanceReport = {
  importedPosts: number;
  sourceFiles: Array<{
    name: string | null;
    importedAt: string | null;
    digest: string | null;
    rows: number;
  }>;
  publishedAt: { from: string | null; to: string | null };
  captionPosts: number;
  posts: SocialGrowthCsvPostPerformance[];
  contentTypeCohorts: SocialGrowthCsvPerformanceCohort[];
  postingTimeCohorts: Array<{
    startHour: number;
    endHour: number;
    postCount: number;
    views: SocialGrowthMetricDistribution;
  }>;
  hashtagCohorts: SocialGrowthCsvHashtagCohort[];
};

export type SocialPageDnaDimension = {
  status: "available" | "partial" | "unknown" | "unavailable";
  confidence: "high" | "medium" | "low" | "unavailable";
  evidence: Array<{
    source: string;
    sampleCount: number;
    fields: string[];
  }>;
  window: { from: string | null; to: string | null; days: number | null };
  coverage: {
    sampleCount: number;
    eligibleCount: number;
    ratio: number | null;
  };
  freshness: "fresh" | "stale" | "unknown";
  lastObservedAt: string | null;
};

export type SocialPageDnaDimensions = {
  identity: SocialPageDnaDimension;
  content: SocialPageDnaDimension;
  audience: SocialPageDnaDimension;
  performance: SocialPageDnaDimension;
  commerce: SocialPageDnaDimension;
};

export type SocialGrowthPerformanceCohort = {
  dimension: string;
  value: string;
  provenance: "source_fact" | "user_override" | "hypothesis";
  targetAgeDays: 1 | 3 | 7 | 30;
  eligiblePosts: number;
  snapshotPosts: number;
  coverage: number | null;
  metrics: Record<
    "views" | "likes" | "comments" | "shares",
    SocialGrowthMetric
  >;
};

export type SocialGrowthAgeWindowPerformance = {
  targetAgeDays: 1 | 3 | 7 | 30;
  commentAttribution: "provider_aggregate_unattributed";
  minAgeHours: number;
  maxAgeHours: number;
  eligiblePosts: number;
  snapshotPosts: number;
  capturedAt: { from: string | null; to: string | null };
  metrics: Record<
    "views" | "likes" | "comments" | "shares",
    SocialGrowthMetric
  >;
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
  audiencePerformanceWindows: SocialGrowthAgeWindowPerformance[];
  performanceCohorts: SocialGrowthPerformanceCohort[];
  supplementalPerformance: {
    metrics: Partial<
      Record<SocialGrowthCsvMetricName, SocialGrowthMetricDistribution[]>
    >;
    clicks: SocialGrowthMetric;
    conversions: SocialGrowthMetric;
    watchTimeToDurationRatio: SocialGrowthMetric;
    followsPer1000Views: SocialGrowthMetric;
    nonFollowerShare: SocialGrowthMetric;
  };
  csvPerformance?: SocialGrowthCsvPerformanceReport;
  content: {
    publishedPosts: number;
    snapshotPosts: number;
    formatMix: Record<string, number>;
    topProductCategories: string[];
    productCategoryProduction?: Array<{
      category: string;
      postCount: number;
      attributedPostCount: number;
      productionShare: number;
    }>;
    unknownAttributionPosts: number;
    metadataCoverage: Record<
      string,
      {
        verified: number;
        hypothesis: number;
        unknown: number;
        eligible: number;
      }
    >;
  };
  evidence: Array<{
    source: string;
    sourceStatus?: "available" | "missing_optional_source";
    sampleCount: number;
    from: string | null;
    to: string | null;
    fields: string[];
  }>;
};

export type SocialGrowthDiagnosticEvidence = {
  source: string;
  metric: string;
  targetAgeDays: 1 | 3 | 7 | 30;
  dimension?: string;
  cohortValue?: string;
  provenance?: "source_fact" | "user_override" | "hypothesis";
  value: number | null;
  sampleCount: number;
  eligibleCount: number;
  coverage: number | null;
};

export type SocialGrowthDiagnosticFact = {
  id: string;
  kind: "observed_fact";
  statement: string;
  evidence: SocialGrowthDiagnosticEvidence;
};

export type SocialGrowthDiagnosticHypothesis = {
  id: string;
  kind: "hypothesis";
  statement: string;
  basisFactIds: string[];
  confidence: "low";
};

export type SocialGrowthDiagnosticRecommendation = {
  id: string;
  kind: "recommendation";
  statement: string;
  evidenceFactIds: string[];
  confidence: "low";
};

export type SocialGrowthDiagnostics = {
  availability: "available" | "partial" | "unavailable";
  observedFacts: SocialGrowthDiagnosticFact[];
  hypotheses: SocialGrowthDiagnosticHypothesis[];
  recommendations: SocialGrowthDiagnosticRecommendation[];
};

export type SocialPageDnaReadModel = {
  version: number | null;
  generatedAt: string | null;
  sourceDigest: string | null;
  confidence: "high" | "medium" | "low" | "unavailable";
  dimensions: SocialPageDnaDimensions;
  observed: SocialPageDnaObserved;
  diagnostics: SocialGrowthDiagnostics;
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
  missingSources?: string[];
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

export type SocialGrowthActionSourceRef = {
  sourceType: string;
  sourceId: string;
  workerJobId: string | null;
  productId: string | null;
  status: string;
};

export type SocialGrowthDailyActionDraft = {
  actionKey: string;
  pageId: number;
  localDate: string;
  timezone: string;
  actionType: "create_content" | "continue_existing_work";
  status: "recommended";
  productId: string | null;
  productName: string | null;
  contentObjective: SocialGrowthContentObjective;
  contentKeywords: string[];
  contentAngle: string | null;
  contentMode: string | null;
  emotionalTone: string | null;
  autoReviewContentMode: SocialGrowthAutoReviewContentMode;
  autoReviewTone: SocialGrowthAutoReviewTone;
  reviewFormat: string | null;
  storyStructure: string | null;
  characterReferences: string[];
  seriesPreferences: string[];
  characterPreferences: string[];
  creativePlan: {
    contentType: string | null;
    topic: string | null;
    presentationStyle: string | null;
    narrativeApproach: string | null;
    hook: string | null;
    dramaUniverse: string | null;
    durationSeconds: number | null;
    publishHourLocal: number | null;
    experiment: {
      id: string;
      hypothesis: string;
      allocationPercent: number;
      checkpoints: Array<"24h" | "72h" | "7d">;
    } | null;
  };
  sourceRefs: SocialGrowthActionSourceRef[];
  evidence: Array<Record<string, unknown>>;
  confidence: "high" | "medium" | "low";
  estimatedCost: {
    amount: number | null;
    currency: string | null;
    availability: "known" | "unknown";
  };
  nextSteps: string[];
};

export type SocialGrowthDailyAction = SocialGrowthDailyActionDraft & {
  id: string;
  planId: string;
  state: SocialGrowthDailyActionStatus;
  reason: string | null;
  snoozedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  autoReviewSetupPrepared: boolean;
};

export type SocialGrowthDailyPlan = {
  id: string;
  pageId: number;
  pageName: string;
  startDate: string;
  horizonDays: number;
  timezone: string;
  timezoneSource: "page_metadata" | "default";
  generatedAt: string;
  sourceFreshness: {
    analytics: SocialGrowthFreshness;
    catalog: SocialGrowthFreshness;
    capturedAt: string;
    targetPostsPerDay?: number;
  };
  coverage: Array<SocialGrowthCoverageDay & { acceptedPlanActions: number }>;
  actions: SocialGrowthDailyAction[];
};

export type SocialGrowthDailyPlanDayApprovalResult = z.infer<
  typeof socialGrowthDailyPlanDayApprovalResultSchema
>;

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
  creativeMetadata: {
    presentationStyle: string | null;
    narrativeApproach: string | null;
    knowledgeTopic: string | null;
    productIntegrationStrategy: string | null;
    productExposureLevel: string | null;
    visualEntertainmentFormat: string | null;
    visualEventTypes: string[];
    durationSeconds: number | null;
    publishHourLocal: number | null;
    videoModel: string | null;
    seriesIds: string[];
  };
  artifactCount: number;
  performance: {
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    snapshotDate: string | null;
    ageDays: number | null;
  };
  provenance: Record<
    string,
    "source_fact" | "user_override" | "hypothesis" | "unknown"
  >;
};
