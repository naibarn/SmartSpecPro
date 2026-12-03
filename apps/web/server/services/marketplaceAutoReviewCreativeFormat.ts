/**
 * Bounded, evidence-aware creative direction for Marketplace Auto Review.
 * This module deliberately does not generate copy or claims. It selects from
 * a small registry using only facts that the story planner already receives.
 */

export type MarketplaceCreativeMode =
  | "standard"
  | "creative"
  | "high_creative"
  | "experimental"
  | "auto";

export type MarketplaceCreativeFormatId =
  | "product_cinematic"
  | "product_detail_reveal"
  | "product_faq"
  | "motion_graphics_product_breakdown";

export type MarketplaceCreativeHookId =
  | "visual_reveal"
  | "product_question"
  | "decision_guide";

export type MarketplaceCreativeDirectionRequest = {
  /** Explicit opt-in. Omitted/false preserves the legacy planner exactly. */
  enabled?: boolean;
  mode?: MarketplaceCreativeMode;
  format?: MarketplaceCreativeFormatId;
  hook?: MarketplaceCreativeHookId;
  audience?: string;
  /** Capability facts, not aspirational rendering requests. */
  capabilities?: {
    motionGraphics?: boolean;
    presenter?: boolean;
  };
};

export type MarketplaceCreativeProductEvidence = {
  productName: string;
  description?: string | null;
  specs?: Record<string, unknown>;
  imageUrls: string[];
};

export type MarketplaceCreativeDirection = {
  mode: MarketplaceCreativeMode;
  format: MarketplaceCreativeFormatId;
  hook: MarketplaceCreativeHookId;
  audience?: string;
  score: number;
  scoreCoverage: Array<{
    criterion: string;
    weight: number;
    supported: boolean;
  }>;
  evidence: Array<"product_name" | "description" | "specifications" | "reference_images">;
  promptDirection: string;
  warnings: string[];
};

const FORMAT_DIRECTION: Record<MarketplaceCreativeFormatId, string> = {
  product_cinematic:
    "Use a product-led cinematic sequence with the supplied reference product visibly anchored in every product shot. Camera and lighting may add pacing but must not invent features or product use.",
  product_detail_reveal:
    "Build the narrative around a clear visual reveal of only visible product details, then connect each detail to a supplied product fact when one exists.",
  product_faq:
    "Frame the review around a buyer question that is answerable from supplied product facts. If the answer is not evidenced, leave it unanswered rather than guessing.",
  motion_graphics_product_breakdown:
    "Use restrained motion graphics only to organize supplied product facts and reference visuals. Do not create labels, comparisons, measurements, or claims absent from the evidence.",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hasSpecs(specs: Record<string, unknown> | undefined): boolean {
  return Boolean(specs && Object.values(specs).some(value => text(value)));
}

function normalizedAudience(value: string | undefined): string | undefined {
  const audience = text(value).replace(/\s+/g, " ");
  return audience ? Array.from(audience).slice(0, 120).join("") : undefined;
}

export function resolveMarketplaceCreativeDirection(input: {
  request?: MarketplaceCreativeDirectionRequest | null;
  product: MarketplaceCreativeProductEvidence;
}): MarketplaceCreativeDirection | undefined {
  if (input.request?.enabled !== true) return undefined;

  const hasImages = input.product.imageUrls.some(url => text(url));
  const hasDescription = Boolean(text(input.product.description));
  const hasProductName = Boolean(text(input.product.productName));
  const hasProductSpecs = hasSpecs(input.product.specs);
  const capabilities = input.request.capabilities ?? {};
  const requestedFormat = input.request.format;
  const requestedHook = input.request.hook;
  const warnings: string[] = [];

  const supportedFormat = (format: MarketplaceCreativeFormatId) => {
    if (format === "motion_graphics_product_breakdown") {
      return capabilities.motionGraphics === true && (hasDescription || hasProductSpecs);
    }
    if (format === "product_faq") return hasDescription || hasProductSpecs;
    return hasImages;
  };
  const defaultFormats: MarketplaceCreativeFormatId[] = [
    "product_detail_reveal",
    "product_faq",
    "product_cinematic",
    "motion_graphics_product_breakdown",
  ];
  const scoreCoverageFor = (format: MarketplaceCreativeFormatId) => [
    { criterion: "scroll_stopping", weight: 20, supported: hasImages },
    {
      criterion: "originality",
      weight: 20,
      supported: format === "motion_graphics_product_breakdown"
        ? capabilities.motionGraphics === true && (hasDescription || hasProductSpecs)
        : format === "product_faq"
          ? hasDescription || hasProductSpecs
          : hasImages && (hasDescription || hasProductSpecs),
    },
    { criterion: "curiosity_retention", weight: 15, supported: hasDescription || hasProductSpecs || hasImages },
    { criterion: "emotional_impact", weight: 10, supported: hasDescription },
    { criterion: "shareability", weight: 10, supported: hasDescription || hasProductSpecs },
    {
      criterion: "product_presentation",
      weight: 10,
      supported: format === "product_faq" ? hasDescription || hasProductSpecs : hasImages,
    },
    { criterion: "purchase_interest", weight: 10, supported: hasDescription || hasProductSpecs },
    { criterion: "memorability", weight: 5, supported: hasImages && (hasDescription || hasProductSpecs) },
  ];
  const scoreFor = (format: MarketplaceCreativeFormatId) => scoreCoverageFor(format)
    .reduce((total, item) => total + (item.supported ? item.weight : 0), 0);
  const format = requestedFormat && supportedFormat(requestedFormat)
    ? requestedFormat
    : defaultFormats
      .filter(supportedFormat)
      .sort((left, right) => scoreFor(right) - scoreFor(left))[0];
  if (!format) {
    // No safe creative enrichment: callers retain their existing plan.
    return undefined;
  }
  if (requestedFormat && requestedFormat !== format) {
    warnings.push("requested_creative_format_not_supported_by_evidence_or_capability");
  }

  const supportedHook = (hook: MarketplaceCreativeHookId) => {
    if (hook === "visual_reveal") return hasImages;
    if (hook === "product_question") return hasDescription || hasProductSpecs;
    return hasProductSpecs;
  };
  const hook = requestedHook && supportedHook(requestedHook)
    ? requestedHook
    : (["product_question", "decision_guide", "visual_reveal"] as const).find(supportedHook)!;
  if (requestedHook && requestedHook !== hook) {
    warnings.push("requested_creative_hook_not_supported_by_product_evidence");
  }

  const evidence: MarketplaceCreativeDirection["evidence"] = [];
  if (hasProductName) evidence.push("product_name");
  if (hasDescription) evidence.push("description");
  if (hasProductSpecs) evidence.push("specifications");
  if (hasImages) evidence.push("reference_images");
  const scoreCoverage = scoreCoverageFor(format);
  const score = scoreFor(format);
  if (!hasDescription && !hasProductSpecs) {
    warnings.push("creative_direction_limited_to_visible_product_evidence");
  }

  return {
    mode: input.request.mode ?? "auto",
    format,
    hook,
    ...(normalizedAudience(input.request.audience)
      ? { audience: normalizedAudience(input.request.audience) }
      : {}),
    score,
    scoreCoverage,
    evidence,
    promptDirection: FORMAT_DIRECTION[format],
    warnings,
  };
}
