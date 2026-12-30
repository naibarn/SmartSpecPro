import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";

import { mediaModels } from "../../drizzle/schema";
import { createInternalTokenFromAuth } from "../_core/tokens";
import { db } from "../db";
import { storagePut, storageStreamFile } from "../storage";
import {
  deductCredits,
  hasEnoughCredits,
  refundCredits,
} from "./creditService";
import { resolveEnabledMediaModelSelection } from "./enabledMediaModelSelection";
import { getStaticModelById } from "./modelRegistry";
import { ensureMarketplaceAutoReviewTaskResultDurable } from "./marketplaceAutoReviewMediaAssetService";
import {
  MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
  MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
  MARKETPLACE_SOCIAL_VIDEO_IMAGE_BRAND_FIDELITY_DIRECTIVE,
  MARKETPLACE_SOCIAL_VIDEO_IMAGE_LAYOUT_GUARD,
  generateMarketplaceSocialImagePrompt,
  reviewMarketplaceSocialPostImageBrandMarks,
  type MarketplaceSocialImageReferenceRole,
  type MarketplaceSocialImagePromptResult,
  type MarketplaceSocialImageVariant,
  marketplaceSocialImageBaseVariant,
} from "./marketplaceAutoReviewSocialImagePromptSkillRunner";
import {
  mediaGenerationService,
  type MediaTask,
} from "./mediaGenerationService";
import { resolveAdBannerImageModelPricing } from "./verticalDramaAdBanner";
import { prepareMarketplaceAutoReviewVideoOverlayPng } from "./marketplaceAutoReviewVideoOverlayImage";
import { resolveTransparentBackgroundCapability } from "../../shared/mediaModelCapabilities";

// Providers can take longer than 15 minutes for image-to-image jobs. Keep the
// wait below the worker's 60 minute hard timeout so a timed-out attempt can
// hand the same provider task to a follow-up worker.
const IMAGE_TASK_TIMEOUT_MS = 45 * 60_000;
const IMAGE_TASK_INITIAL_POLL_INTERVAL_MS = 2_500;
const IMAGE_TASK_MAX_POLL_INTERVAL_MS = 30_000;
const IMAGE_TASK_MAX_CONSECUTIVE_POLL_FAILURES = 10;
const PRODUCT_BRAND_NEGATIVE_PROMPT =
  "altered product labels, invented or misspelled label text, changed packaging graphics, extra text or decorative marks, badges, seals, watermarks";

const SOCIAL_IMAGE_PORTFOLIO_DIRECTIONS = {
  caption_source: {
    label: "ATTRACTION / STORY-LED",
    th: "เล่าโมเมนต์ใช้งานที่สัมพันธ์กับภาพต้นทาง ให้สินค้าอยู่ในฉากอย่างเป็นธรรมชาติและเว้นพื้นที่ด้านซ้ายบนสำหรับข้อความ",
    en: "Tell a natural use moment connected to the source image, keep the product present in the scene, and leave breathing room at the upper left for copy.",
    videoOverlay: {
      en: "Open with a familiar situation and use a story-led composition.",
      headline: { th: "เติมเรื่องราวให้ทุกวัน", en: "A moment worth sharing" },
      support: {
        th: "มุมใหม่ที่เข้ากับชีวิตประจำวัน",
        en: "A fresh everyday perspective",
      },
    },
  },
  character_reference: {
    label: "DESIRE / LIFESTYLE-LED",
    th: "เน้นตัวละครและการใช้สินค้าในชีวิตประจำวันด้วยอารมณ์ภาพที่เป็นธรรมชาติ ให้สินค้าเห็นชัดและเว้นพื้นที่ด้านขวาบนสำหรับข้อความ",
    en: "Show the referenced character in a natural everyday moment with the product clearly in the same scene; leave breathing room at the upper right for copy.",
    videoOverlay: {
      en: "Lead with the character's natural expression and the exact product package.",
      headline: { th: "เห็นภาพก่อนเลือก", en: "See it in context" },
      support: {
        th: "จัดวางตัวละครและสินค้าในฉากเดียวกัน",
        en: "Character and product, together in one scene",
      },
    },
  },
  product_reference: {
    label: "CONVERSION / PRODUCT-DETAIL-LED",
    th: "เน้นสินค้าจริงจากภาพอ้างอิงในฉากแคมเปญที่เข้ากับสินค้า ใช้มุมภาพต่างจากอีกสองแบบและเว้นพื้นที่ด้านซ้ายล่างสำหรับข้อความ",
    en: "Make the referenced product the visual focus in a campaign scene suited to the item, use a distinct view from the other variants, and leave breathing room at the lower left for copy.",
    videoOverlay: {
      en: "Give the exact product package the strongest visual emphasis.",
      headline: { th: "ดูรายละเอียดให้ชัด", en: "A closer look" },
      support: {
        th: "อ่านข้อมูลจากสินค้าอ้างอิงเท่านั้น",
        en: "Details grounded in the product reference",
      },
    },
  },
} as const;

export type MarketplaceSocialPostAspectRatio = "1:1" | "3:4" | "4:5" | "9:16";

export type GenerateMarketplaceSocialPostImageInput = {
  userId: number;
  tenantId: string;
  publicUrl?: string | null;
  runId: string;
  batchId: string;
  requestIdempotencyKey: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  transparentOverlay?: boolean;
  variant: MarketplaceSocialImageVariant;
  carouselTotal?: number;
  language: "th" | "en";
  caption: string;
  product: {
    productName: string;
    description?: string | null;
    specs?: Record<string, unknown>;
  };
  productBrand?: string | null;
  contentContext?: MarketplaceSocialPostContentContext;
  reusablePrompt?: MarketplaceSocialImagePromptResult | null;
  resumeProviderTask?: {
    taskId: string;
    requestIdempotencyKey: string;
  };
  onProviderTaskCreated?: (taskId: string) => Promise<void>;
  repairInstruction?: string;
  adCopyOverride?: MarketplaceSocialPostAdCopy;
  sources: Array<{
    label: string;
    imageUrl: string;
    context?: string;
    roles: MarketplaceSocialImageReferenceRole[];
  }>;
  onProgress?: (progress: {
    progress: number;
    stage: string;
    message: string;
  }) => Promise<void>;
};

export type MarketplaceSocialPostImageResult = {
  imageStorageKey: string;
  transparencyVerified?: boolean;
  transparencyErrorCode?: string;
  taskId: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageCreditsUsed: number;
  promptCreditsUsed: number;
  imagePrompt: string;
  negativePrompt: string;
  promptModel: string;
  promptProvider: string;
  adCopy: MarketplaceSocialPostAdCopy;
  brandReview: { status: "not_run" | "pass"; reason: string };
};

export type MarketplaceSocialPostAdCopy = {
  headline: string;
  supporting: string;
  points: string[];
  cta: string;
};

export type MarketplaceSocialPostContentContext = {
  contentMode?: string;
  productLinked?: boolean;
  storyTitle?: string;
  storySummary?: string;
  storyAngle?: string;
  storyDraft?: string;
  selectedTopicTitle?: string;
  selectedTopicSummary?: string;
  knowledgeTopic?: string;
  keyFacts?: string[];
  visualEvents?: string[];
  storyBeats?: string[];
  characters?: string[];
  narrativeDynamics?: string[];
};

function isStoryOnlyImageCopy(
  context?: MarketplaceSocialPostContentContext
) {
  return Boolean(
    context &&
      context.contentMode &&
      context.contentMode !== "product_review" &&
      context.productLinked === false
  );
}

export function isMarketplaceSocialPostAdCopySafe(
  copy: MarketplaceSocialPostAdCopy
): boolean {
  const values = [copy.headline, copy.supporting, ...copy.points, copy.cta];
  return (
    copy.headline.length <= 240 &&
    copy.supporting.length <= 500 &&
    copy.points.length <= 3 &&
    copy.points.every(point => point.length <= 300) &&
    copy.cta.length <= 180 &&
    values.every(value => value.trim() && !UNSUITABLE_AD_COPY.test(value))
  );
}

export type BuildMarketplaceSocialPostAdCopyInput = Pick<
  GenerateMarketplaceSocialPostImageInput,
  "variant" | "language" | "caption" | "product" | "productBrand"
> & Pick<GenerateMarketplaceSocialPostImageInput, "contentContext">;

export type MarketplaceSocialPostImageGeneratedArtifact = {
  imageStorageKey: string;
  transparencyVerified?: boolean;
  transparencyErrorCode?: string;
  taskId: string;
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  imageCreditsUsed: number;
  promptCreditsUsed: number;
  imagePrompt: string;
  negativePrompt: string;
  promptModel: string;
  promptProvider: string;
  adCopy: MarketplaceSocialPostAdCopy;
  brandReviewStatus: "not_run" | "pass" | "reject" | "uncertain" | "unavailable";
};

export type MarketplaceSocialPostImageFailureStage =
  | "prompt_generation"
  | "provider_submission"
  | "provider_polling"
  | "brand_review"
  | "output_persistence"
  | "unknown";

export class MarketplaceSocialPostImageFailure extends Error {
  constructor(
    message: string,
    readonly promptCreditsUsed: number,
    readonly imageCreditsUsed: number,
    readonly reusablePrompt: MarketplaceSocialImagePromptResult | null = null,
    readonly generatedArtifact: MarketplaceSocialPostImageGeneratedArtifact | null = null,
    readonly providerTaskId: string | null = null,
    readonly failureStage: MarketplaceSocialPostImageFailureStage = "unknown"
  ) {
    super(message);
    this.name = "MarketplaceSocialPostImageFailure";
  }
}

function buildFallbackSocialImagePrompt(
  input: GenerateMarketplaceSocialPostImageInput,
  creditsUsed: number,
): MarketplaceSocialImagePromptResult {
  const storyBasedCopy = isStoryOnlyImageCopy(input.contentContext);
  const baseVariant = marketplaceSocialImageBaseVariant(input.variant);
  const direction = SOCIAL_IMAGE_PORTFOLIO_DIRECTIONS[baseVariant];
  const references = input.sources.map((source, index) => ({
    index: index + 1,
    roles: source.roles,
  }));
  const productIndexes = references
    .filter(source => source.roles.includes("product_reference"))
    .map(source => source.index)
    .join(", ");
  const characterIndexes = references
    .filter(source => source.roles.includes("character_reference"))
    .map(source => source.index)
    .join(", ");
  const storyIndexes = references
    .filter(source => source.roles.includes("caption_context"))
    .map(source => source.index)
    .join(", ");
  const characterInstruction = characterIndexes
    ? "Include every referenced character exactly once in the same scene, preserving their identity and apparent age."
    : "Do not invent a specific character identity.";
  const carouselDirection = input.variant.startsWith("carousel_")
    ? `Carousel slide ${input.variant.slice("carousel_".length)} of ${input.carouselTotal ?? 6}. Use a different camera angle, crop, scene moment, and visual hierarchy from the other slides while preserving the ${storyBasedCopy ? "approved story identity" : "exact product and campaign identity"}.`
    : "";
  const composition = storyBasedCopy
    ? `${input.language === "th" ? "ใช้เหตุการณ์และบรรยากาศจากเรื่องที่อนุมัติในงานนี้ ให้ตัวละครและฉากสอดคล้องกับเรื่อง และเว้นพื้นที่ให้ข้อความเรื่องราวที่อนุมัติ" : "Use an approved event and atmosphere from this job, preserve the story's characters and setting, and leave room for the approved story copy."} ${carouselDirection}`
    : `${input.language === "th" ? direction.th : direction.en} ${carouselDirection}`;
  const imagePrompt = input.transparentOverlay
    ? storyBasedCopy
      ? `Create one ${input.aspectRatio} transparent story-text overlay for an existing full-screen video. Use only the approved story context and exact copy. Keep every visible element within the bottom 30% of the canvas and all other pixels genuinely transparent. No product cutout, people, room, scenery, surface, background, panel, banner, or unsupported story event.`
      : `Create one ${input.aspectRatio} transparent social commerce video overlay. Use product reference image${productIndexes ? ` ${productIndexes}` : "s"} as the only source for the exact product and packaging. ${direction.label}: ${direction.videoOverlay.en} Show an isolated product cutout with the exact generic copy "${direction.videoOverlay.headline[input.language]} — ${direction.videoOverlay.support[input.language]}". Keep every visible element within the bottom 30% of the canvas and all other pixels genuinely transparent. No people, room, scenery, surface, background, panel, banner, or unsupported product claim.`
    : storyBasedCopy
      ? `Create one polished ${input.aspectRatio} portrait story image. Use approved story references only for character and scene continuity. ${composition} ${characterInstruction} Do not use product details, brand names, sales language, or events absent from the approved story.`
      : `Create one polished ${input.aspectRatio} portrait Facebook advertising photograph. Use product reference image${productIndexes ? ` ${productIndexes}` : "s"} for the product${characterIndexes ? ` and character reference image${characterIndexes} for the people` : ""}${storyIndexes ? `; use caption-context image${storyIndexes} as scene context` : ""}. ${direction.label}: ${composition} ${characterInstruction} Show the product naturally in a campaign scene with a clear focal point and a composition distinct from the other variants. Let the image model choose the art direction; do not invent product claims, prices, promotions, or guarantees.`;

  return {
    imagePrompt,
    negativePrompt:
      "altered or misspelled product label text, changed product graphics, unsupported claims, price, reviews, guarantees, watermark, unrelated extra text, collage, separated character and product, distorted product or identity",
    model: "social-image-prompt-fallback-v1",
    provider: "deterministic-fallback",
    creditsUsed,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const UNSUITABLE_AD_COPY =
  /https?:\/\/|www\.|[$€£¥฿]|#|(?:บาท|ราคา|ลดราคา|ส่วนลด|โปรโมชัน|โปรโมชั่น|ถูกที่สุด|ซื้อเลย|สั่งซื้อ|ด่วน|รับประกัน|การันตี|รักษา|หายขาด|เห็นผล|ทันที|ลิงก์|คอมมิชชัน|ปลูกผม|เร่งผม(?:ยาว|ขึ้น)|ลด(?:ผมร่วง|สิว|ริ้วรอย)|ขาวใส|ผิวขาว|ขจัดสิว|\d+\s*%|ก่อน\s*[-–—]\s*หลัง)|\b(?:prices?|discounts?|sales?|promotions?|cheapest|buy now|guaranteed|cure|cures|treat(?:s|ment)?|prevent(?:s|ed)?|instant results?|hair loss|hair growth|acne|wrinkles?|anti[- ]aging|whitening|skin lightening|before\s*(?:and|&|\/)\s*after|affiliate|link|qr code|usd|eur|thb|dollars?|baht)\b/iu;

type MarketplaceSocialPostFactKind =
  "use" | "suitability" | "benefit" | "ingredient" | "detail";
type MarketplaceSocialPostProductFact = {
  kind: MarketplaceSocialPostFactKind;
  text: string;
};

const SOCIAL_POST_FACT_LABELS: Record<
  MarketplaceSocialPostFactKind,
  { th: string; en: string }
> = {
  use: { th: "วิธีใช้", en: "How to use" },
  suitability: { th: "เหมาะกับ", en: "Suitable for" },
  benefit: { th: "จุดเด่น", en: "Feature" },
  ingredient: { th: "ส่วนประกอบ", en: "Ingredients" },
  detail: { th: "รายละเอียด", en: "Detail" },
};

function classifyProductFactKey(
  key: string
): MarketplaceSocialPostFactKind | null {
  const normalized = key.toLocaleLowerCase("en").replace(/[\s_-]+/gu, "");
  if (
    /^(?:price|saleprice|listprice|discount|promotion|promo|affiliate|url|link|category|categoryid|categoryname|categorypath|producttype|type|brand|manufacturer|seller|shop|store|platform|commission|commissionrate|sku|externalid|captureid|sourceurl|producturl)$/iu.test(
      normalized
    )
  )
    return null;
  if (
    /(?:howtouse|direction|instruction|usage|application|วิธีใช้|วิธีการใช้|การใช้งาน|ขั้นตอน)/iu.test(
      normalized
    )
  )
    return "use";
  if (
    /(?:suitablefor|recommendedfor|skintype|hairtype|targetaudience|เหมาะสำหรับ|เหมาะกับ|เหมาะสมกับ|สภาพผิว|สภาพผม)/iu.test(
      normalized
    )
  )
    return "suitability";
  if (
    /(?:benefit|advantage|keyfeature|feature|highlight|claim|property|คุณสมบัติ|จุดเด่น|ประโยชน์|สรรพคุณ)/iu.test(
      normalized
    )
  )
    return "benefit";
  if (
    /(?:ingredient|activeingredient|ส่วนผสม|ส่วนประกอบ|สารสกัด)/iu.test(
      normalized
    )
  )
    return "ingredient";
  if (
    /(?:specification|specs?|size|volume|capacity|weight|material|scent|fragrance|texture|color|colour|model|dimensions?|ขนาด|ปริมาณ|น้ำหนัก|วัสดุ|กลิ่น|เนื้อสัมผัส|สี|รุ่น|รายละเอียด)/iu.test(
      normalized
    )
  )
    return "detail";
  return null;
}

function cleanProductFact(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value)
    .replace(/<[^>]*>/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (
    !text ||
    text.length > 180 ||
    /^[\d.,\s]+$/u.test(text) ||
    UNSUITABLE_AD_COPY.test(text)
  )
    return null;
  return text;
}

function collectProductFacts(
  value: unknown,
  input: BuildMarketplaceSocialPostAdCopyInput
): MarketplaceSocialPostProductFact[] {
  const facts: MarketplaceSocialPostProductFact[] = [];
  const identities = [input.product.productName, input.productBrand].filter(
    (item): item is string => Boolean(item?.trim())
  );
  const addFact = (kind: MarketplaceSocialPostFactKind, raw: unknown) => {
    const text = cleanProductFact(raw);
    if (
      !text ||
      identities.some(identity =>
        new RegExp(escapeRegExp(identity.trim()), "iu").test(text)
      )
    )
      return;
    if (!facts.some(fact => fact.kind === kind && fact.text === text))
      facts.push({ kind, text });
  };
  const visit = (
    item: unknown,
    inheritedKind: MarketplaceSocialPostFactKind | null = null,
    depth = 0
  ) => {
    if (depth > 4 || facts.length >= 18 || item === null || item === undefined)
      return;
    if (typeof item === "string" || typeof item === "number") {
      if (inheritedKind) addFact(inheritedKind, item);
      return;
    }
    if (Array.isArray(item)) {
      for (const valueItem of item) visit(valueItem, inheritedKind, depth + 1);
      return;
    }
    if (typeof item !== "object") return;
    const record = item as Record<string, unknown>;
    const fieldName = [
      record.key,
      record.name,
      record.label,
      record.attribute,
    ].find(value => typeof value === "string");
    const fieldValue = record.value ?? record.description ?? record.text;
    const namedKind =
      typeof fieldName === "string" ? classifyProductFactKey(fieldName) : null;
    if (namedKind && fieldValue !== undefined)
      visit(fieldValue, namedKind, depth + 1);
    for (const [key, nested] of Object.entries(record)) {
      if (/^(?:key|name|label|attribute)$/iu.test(key)) continue;
      if (/^(?:value|description|text)$/iu.test(key) && namedKind) continue;
      if (
        /price|discount|promo|affiliate|url|link|category|brand|seller|shop|platform|commission|sku|external.?id/iu.test(
          key
        )
      )
        continue;
      const kind = classifyProductFactKey(key);
      if (kind) visit(nested, kind, depth + 1);
      else if (/^specs?$/iu.test(key)) visit(nested, null, depth + 1);
      else if (inheritedKind) visit(nested, inheritedKind, depth + 1);
    }
  };
  visit(value);
  return facts;
}

function formatProductFact(
  fact: MarketplaceSocialPostProductFact,
  language: "th" | "en"
) {
  const label = SOCIAL_POST_FACT_LABELS[fact.kind][language];
  return `${label}: ${truncateCopy(fact.text, 60, language)}`;
}

function truncateCopy(
  value: string,
  maxGraphemes: number,
  language: "th" | "en"
) {
  const graphemes = Array.from(
    new Intl.Segmenter(language, { granularity: "grapheme" }).segment(value),
    item => item.segment
  );
  if (graphemes.length <= maxGraphemes) return value;
  const words = Array.from(
    new Intl.Segmenter(language, { granularity: "word" }).segment(value),
    item => item.segment
  );
  let result = "";
  for (const word of words) {
    if (
      Array.from(
        new Intl.Segmenter(language, { granularity: "grapheme" }).segment(
          result + word
        )
      ).length >
      maxGraphemes - 1
    )
      break;
    result += word;
  }
  if (!result.trim()) result = graphemes.slice(0, maxGraphemes - 1).join("");
  return `${result.trimEnd()}…`;
}

function firstDescriptionFacts(
  input: BuildMarketplaceSocialPostAdCopyInput
): MarketplaceSocialPostProductFact[] {
  const description = input.product.description?.trim();
  if (!description) return [];
  const identities = [input.product.productName, input.productBrand].filter(
    (item): item is string => Boolean(item?.trim())
  );
  return description
    .split(/[\n.!?。！？]+/u)
    .map(cleanProductFact)
    .filter((text): text is string =>
      Boolean(
        text &&
        text.split(/\s+/u).length >= 2 &&
        !identities.some(identity =>
          new RegExp(escapeRegExp(identity.trim()), "iu").test(text)
        )
      )
    )
    .slice(0, 4)
    .map(text => ({ kind: "detail" as const, text }));
}

export function buildMarketplaceSocialPostAdCopy(
  input: BuildMarketplaceSocialPostAdCopyInput
): MarketplaceSocialPostAdCopy {
  if (isStoryOnlyImageCopy(input.contentContext)) {
    const context = input.contentContext!;
    const variant = marketplaceSocialImageBaseVariant(input.variant);
    const cleanStoryText = (value: unknown) => {
      if (typeof value !== "string") return null;
      const text = value.replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim();
      return text && !UNSUITABLE_AD_COPY.test(text) ? text : null;
    };
    const storyLines = [
      context.storyTitle,
      context.selectedTopicTitle,
      context.storySummary,
      context.selectedTopicSummary,
      context.storyAngle,
      context.knowledgeTopic,
      context.storyDraft,
      ...(context.storyBeats ?? []),
      ...(context.visualEvents ?? []),
      ...(context.keyFacts ?? []),
      ...(context.narrativeDynamics ?? []),
      input.caption,
    ]
      .map(cleanStoryText)
      .filter((value): value is string => Boolean(value))
      .filter((value, index, values) => values.indexOf(value) === index);
    const title =
      (variant === "character_reference"
        ? storyLines.find(line =>
            context.characters?.some(character => line.includes(character))
          )
        : variant === "product_reference"
          ? cleanStoryText(context.visualEvents?.[0]) ??
            cleanStoryText(context.storyAngle)
          : null) ??
      cleanStoryText(context.storyTitle) ??
      cleanStoryText(context.selectedTopicTitle) ??
      storyLines[0] ??
      (input.language === "th" ? "เรื่องราวจากงานนี้" : "A story from this project");
    const summary =
      (variant === "character_reference"
        ? cleanStoryText(context.storyBeats?.[0])
        : variant === "product_reference"
          ? cleanStoryText(context.selectedTopicSummary) ??
            cleanStoryText(context.storySummary)
          : null) ??
      cleanStoryText(context.storySummary) ??
      cleanStoryText(context.selectedTopicSummary) ??
      cleanStoryText(context.storyDraft) ??
      storyLines.find(line => line !== title) ??
      input.caption.trim();
    const detailLines = storyLines
      .filter(line => line !== title && line !== summary)
      .slice(0, 2);
    return {
      headline: truncateCopy(title, 28, input.language),
      supporting: truncateCopy(summary || title, 70, input.language),
      points: detailLines.map(line => truncateCopy(line, 60, input.language)),
      cta:
        context.contentMode === "visual_entertainment"
          ? input.language === "th"
            ? "ติดตามเรื่องราวต่อไป"
            : "Follow the story"
          : input.language === "th"
            ? "ติดตามประเด็นนี้ต่อ"
            : "Keep exploring this topic",
    };
  }
  const variant = marketplaceSocialImageBaseVariant(input.variant);
  const facts = collectProductFacts(input.product.specs, input);
  const descriptionFacts = firstDescriptionFacts(input).filter(
    item => !facts.some(fact => fact.text === item.text)
  );
  const allFacts = [...facts, ...descriptionFacts].slice(0, 18);
  const factFor = (...kinds: MarketplaceSocialPostFactKind[]) =>
    allFacts.find(fact => kinds.includes(fact.kind));
  const chosen =
    variant === "caption_source"
      ? factFor("use", "suitability", "detail", "ingredient", "benefit")
      : variant === "character_reference"
        ? factFor("benefit", "ingredient", "suitability", "detail", "use")
        : factFor("use", "detail", "ingredient", "suitability", "benefit");
  const additionalFacts = allFacts.filter(fact => fact !== chosen);
  const supportingFact = additionalFacts[0];
  const points = additionalFacts
    .filter(fact => fact !== supportingFact)
    .slice(0, 1);
  const language = input.language;
  const headline = chosen
    ? truncateCopy(chosen.text, 28, language)
    : variant === "caption_source"
      ? language === "th" ? "เลือกให้ตรงกับการใช้งาน" : "Choose for your needs"
      : variant === "character_reference"
        ? language === "th" ? "รายละเอียดที่ควรดู" : "Details worth a look"
        : language === "th" ? "มองรายละเอียดก่อนเลือก" : "A closer look before choosing";
  const supporting = supportingFact
    ? truncateCopy(supportingFact.text, 70, language)
    : language === "th"
      ? variant === "caption_source"
        ? "ดูข้อมูลสินค้าในบริบทการใช้งาน"
        : variant === "character_reference"
          ? "พิจารณาจากรายละเอียดสินค้าที่มี"
          : "ตรวจข้อมูลสินค้าให้ตรงกับความต้องการ"
      : variant === "caption_source"
        ? "See the product in an everyday context"
        : variant === "character_reference"
          ? "Consider the product details provided"
          : "Compare the product details with your needs";
  const formattedPoints = points.map(fact => formatProductFact(fact, language));
  return {
    headline,
    supporting,
    points: formattedPoints,
    cta: language === "th" ? "อ่านรายละเอียดเพิ่มเติมเกี่ยวกับสินค้า" : "Explore the product details",
  };
}

const SOCIAL_IMAGE_AD_COPY_MARKER = "SOCIAL AD TYPOGRAPHY:";

function socialImageAdTypographyPrompt(
  copy: MarketplaceSocialPostAdCopy,
  language: "th" | "en",
  storyBasedCopy = false
) {
  const lines = [
    `Headline: ${JSON.stringify(copy.headline)}`,
    `Supporting line: ${JSON.stringify(copy.supporting)}`,
    ...copy.points.slice(0, 3).map(point =>
      `${storyBasedCopy ? "Story detail" : "Product detail"}: ${JSON.stringify(point)}`
    ),
    `Call to action: ${JSON.stringify(copy.cta)}`,
  ];
  return `${SOCIAL_IMAGE_AD_COPY_MARKER} Render only the following exact ${language === "th" ? "Thai" : "English"} copy as part of the ${storyBasedCopy ? "story artwork" : "campaign artwork"}. Keep the headline large and clear, then style the remaining lines naturally to fit the scene. Do not use a text box or banner, ${storyBasedCopy ? "add product details or sales language" : "cover the product"}, or add extra words, claims, prices, promotions, URLs, or QR codes.\n${lines.join("\n")}`;
}

export async function resolveMarketplaceSocialPostImageModel(input: {
  modelId: string;
  aspectRatio: MarketplaceSocialPostAspectRatio;
  tenantId?: string;
  userId?: number;
  transparentOverlay?: boolean;
}) {
  const selection = await resolveEnabledMediaModelSelection({
    mediaType: "image",
    requestedModel: input.modelId,
    requireConfiguredProvider: true,
    allowSubstitution: false,
    tenantId: input.tenantId,
    userId: input.userId,
  });
  if (!selection.ok || selection.modelId !== input.modelId) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_UNAVAILABLE");
  }

  const pricing = await resolveAdBannerImageModelPricing(input.modelId);
  if (pricing.modelId !== input.modelId) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_PRICING_INVALID");
  }
  const [row] = await db
    .select({
      aspectRatios: mediaModels.aspectRatios,
      configJson: mediaModels.configJson,
    })
    .from(mediaModels)
    .where(eq(mediaModels.modelId, input.modelId))
    .limit(1);
  const staticConfig = asRecord(getStaticModelById(input.modelId)?.configJson);
  const rowConfig = asRecord(row?.configJson);
  const configJson = { ...staticConfig, ...rowConfig };
  const supportedAspectRatios = Array.isArray(row?.aspectRatios)
    ? row.aspectRatios.filter(
        (ratio): ratio is MarketplaceSocialPostAspectRatio =>
          ratio === "1:1" || ratio === "3:4" || ratio === "4:5" || ratio === "9:16"
      )
    : [];
  const aspectRatio = supportedAspectRatios.includes(input.aspectRatio)
    ? input.aspectRatio
    : supportedAspectRatios.length > 0
      ? supportedAspectRatios.reduce((closest, candidate) => {
          const requestedRatio = aspectRatioValue(input.aspectRatio);
          return Math.abs(Math.log(aspectRatioValue(candidate) / requestedRatio)) <
            Math.abs(Math.log(aspectRatioValue(closest) / requestedRatio))
            ? candidate
            : closest;
        })
      : input.aspectRatio;
  if (!Number.isFinite(pricing.creditCost) || pricing.creditCost < 0) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_MODEL_PRICING_INVALID");
  }
  const transparentBackground = input.transparentOverlay
    ? resolveTransparentBackgroundCapability(configJson)
    : null;
  return {
    modelId: input.modelId,
    creditCost: pricing.creditCost,
    aspectRatio,
    transparentBackground,
  };
}

function aspectRatioValue(value: MarketplaceSocialPostAspectRatio): number {
  if (value === "9:16") return 9 / 16;
  if (value === "4:5") return 4 / 5;
  if (value === "3:4") return 3 / 4;
  return 1;
}

function reservationKey(input: GenerateMarketplaceSocialPostImageInput) {
  const digest = createHash("sha256")
    .update(
      `${input.tenantId}\n${input.runId}\n${input.batchId}\n${input.requestIdempotencyKey}\n${input.variant}`
    )
    .digest("hex");
  return `marketplace-social-post-image:${digest}`;
}

function mediaAuditContext(input: GenerateMarketplaceSocialPostImageInput) {
  return {
    userId: input.userId,
    tenantId: input.tenantId,
    traceId: randomUUID(),
    source: "marketplace_auto_review.social_post_image",
    stage: "submission" as const,
  };
}

function reportVariantProgress(input: {
  request: GenerateMarketplaceSocialPostImageInput;
  progress: number;
  message: string;
}) {
  return input.request.onProgress?.({
    progress: input.progress,
    stage: `social_post_image:${input.request.variant}`,
    message: input.message,
  });
}

async function readSocialImage(key: string, pngOnly: boolean) {
  const source = await storageStreamFile(key);
  if (
    !source ||
    source.isPartial ||
    (pngOnly ? source.contentType !== "image/png" : !source.contentType.startsWith("image/")) ||
    (source.totalLength !== undefined && source.totalLength > 10 * 1024 * 1024)
  ) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
  }
  const stream = source.stream instanceof Readable
    ? source.stream
    : Readable.fromWeb(source.stream as ReadableStream<Uint8Array>);
  const chunks: Buffer[] = [];
  let byteCount = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteCount += bytes.length;
    if (byteCount > 10 * 1024 * 1024) {
      throw new Error("VIDEO_AD_OVERLAY_IMAGE_SIZE_INVALID");
    }
    chunks.push(bytes);
  }
  if (!byteCount || (source.totalLength !== undefined && byteCount !== source.totalLength)) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
  }
  return Buffer.concat(chunks);
}

// Fill only small isolated marks on smooth backgrounds. Never touch the product.
async function clearExternalMarks(key: string, marks: number[][], products: number[][]) {
  if (!marks.length || !products.length) return null;
  const { data, info: { width, height } } = await sharp(await readSocialImage(key, false), {
    limitInputPixels: 20_000_000,
  }).rotate().toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const [l, t, r, b] of [...products, ...marks]) {
    if (l >= r || t >= b) return null;
  }
  for (const [l, t, r, b] of marks) {
    if (products.some(([x, y, u, v]) => l < u + 20 && r > x - 20 && t < v + 20 && b > y - 20)) return null;
    const left = Math.floor((l - 4) * width / 1000);
    const right = Math.ceil((r + 4) * width / 1000);
    const top = Math.floor((t - 4) * height / 1000);
    const bottom = Math.ceil((b + 4) * height / 1000);
    if (left < 0 || right >= width || top < 1 || bottom >= height - 1 || b - t > 120) return null;
    for (let x = left; x <= right; x++) {
      for (let c = 0; c < 3; c++) {
        const above = data[((top - 1) * width + x) * 3 + c];
        const below = data[((bottom + 1) * width + x) * 3 + c];
        if (Math.abs(above - below) > 45) return null;
        for (let y = top; y <= bottom; y++) {
          data[(y * width + x) * 3 + c] = Math.round(above + (below - above) * (y - top + 1) / (bottom - top + 2));
        }
      }
    }
  }
  const png = await sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const digest = createHash("sha256").update(png).digest("hex");
  const stored = await storagePut(key.replace(/\.[^/.]+$/, "") + "-clean-" + digest + ".png", png, "image/png");
  return { storageKey: stored.key, durableUrl: "/api/storage/files/" + stored.key.split("/").map(encodeURIComponent).join("/") };
}

async function storePreparedVideoOverlay(input: {
  tenantId: string;
  runId: string;
  batchId: string;
  variant: MarketplaceSocialImageVariant;
  sourceStorageKey: string;
}) {
  const sourcePng = await readSocialImage(input.sourceStorageKey, true);
  let png = sourcePng;
  let transparencyVerified = false;
  let transparencyErrorCode: string | undefined;
  try {
    png = await prepareMarketplaceAutoReviewVideoOverlayPng(sourcePng);
    transparencyVerified = true;
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (
      code !== "VIDEO_AD_OVERLAY_ALPHA_MISSING" &&
      code !== "VIDEO_AD_OVERLAY_BACKGROUND_NOT_TRANSPARENT" &&
      code !== "VIDEO_AD_OVERLAY_ARTWORK_EMPTY"
    ) {
      throw error;
    }
    // Keep a provider-completed image available for user review. The render
    // UI warns that its alpha channel was not verified, but the user decides
    // whether to proceed or regenerate this image.
    transparencyErrorCode = code;
  }
  const checksum = createHash("sha256").update(png).digest("hex");
  const safePart = (value: string) =>
    value.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 100) || "unknown";
  const key = `marketplace-auto-review/${safePart(input.tenantId)}/${safePart(input.runId)}/media/image/social-post-${safePart(input.batchId)}-${input.variant}-${checksum}.png`;
  const stored = await storagePut(key, png, "image/png");
  return {
    storageKey: stored.key,
    durableUrl: `/api/storage/files/${stored.key.split("/").map(encodeURIComponent).join("/")}`,
    transparencyVerified,
    transparencyErrorCode,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceExactPhrase(text: string, phrase: string, replacement: string) {
  return text.replace(
    new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}])`,
      "giu"
    ),
    replacement
  );
}

function stripKnownProductIdentity(
  text: string,
  productBrand?: string | null,
  productName?: string | null
) {
  let cleaned = text;
  const brand = productBrand?.trim();
  const name = productName?.trim();
  if (brand) cleaned = replaceExactPhrase(cleaned, brand, " ");
  if (name) {
    cleaned = replaceExactPhrase(cleaned, name, " the referenced product ");
  }
  return cleaned;
}

function promptBody(prompt: string) {
  const cleanPrompt = prompt
    .replace(MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE, "")
    .replace(MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD, "")
    .replace(
      /SOCIAL POST BACKGROUND:\s*Do not render any new text[^.]*\.\s*/iu,
      ""
    )
    .replace(/\n\s*SOCIAL IMAGE LAYOUT GUARD:[\s\S]*$/iu, "")
    .replace(
      "SOCIAL IMAGE BACKGROUND: Do not render unrelated text, price, promotion, or QR codes. The app adds short verified copy directly over the photo; avoid text panels and banners.",
      ""
    )
    .replace(
      "Facebook post background only. The app adds short verified copy; do not add text, prices, promotions, or QR codes.",
      ""
    )
    .replace(MARKETPLACE_SOCIAL_VIDEO_IMAGE_BRAND_FIDELITY_DIRECTIVE, "")
    .replace(MARKETPLACE_SOCIAL_VIDEO_IMAGE_LAYOUT_GUARD, "")
    .split(new RegExp(`\\n\\s*${SOCIAL_IMAGE_AD_COPY_MARKER}`, "u"), 1)[0]
    .split(/\n\s*PRODUCT REFERENCE LOCK:/u, 1)[0]
    .trim();
  const legacyCopyInstruction =
    /\b(?:on[- ]image text|on[- ]image copy|headline that translates|supporting description reading|information cards|text is simple)\b/iu;
  return cleanPrompt
    .split(/\n\s*\n/u)
    .map(paragraph =>
      paragraph
        .split(/(?<=[.!?])\s+/u)
        .filter(sentence => !legacyCopyInstruction.test(sentence))
        .join(" ")
    )
    .filter(Boolean)
    .join("\n\n");
}

function stripConflictingExternalBrandingInstructions(prompt: string) {
  const brandingTerm =
    /\b(?:logo|logos|brand(?:ed)? mark|brand name|wordmark|trademark|store identity|badge|seal|watermark|signage)\b/iu;
  const externalPlacement =
    /\b(?:outside(?: the)? (?:product|item|package|packaging)|header|masthead|top[- ](?:left|right|center)|bottom[- ](?:left|right|center)|corner|floating|standalone|background|signage|badge|seal|watermark)\b/iu;
  const addMark =
    /\b(?:add|create|place|put|render|include|display|show)\b[\s\S]{0,100}\b(?:logo|brand(?:ed)? mark|brand name|wordmark|trademark|store identity|badge|seal|watermark)\b/iu;
  const clearlyProhibitsNewMark =
    /\b(?:no|never|do not|don't|without|avoid|prohibit|must not)\b[\s\S]{0,100}\b(?:logo|brand(?:ed)? mark|brand name|wordmark|trademark|store identity|badge|seal|watermark)\b/iu;

  return prompt
    .split(/(?<=[.!?])\s+|\n+/u)
    .filter(sentence => {
      if (!brandingTerm.test(sentence)) return true;
      if (clearlyProhibitsNewMark.test(sentence)) return true;
      if (externalPlacement.test(sentence)) return false;
      if (addMark.test(sentence)) return false;
      return true;
    })
    .join(" ")
    .trim();
}

function ensureProductBrandFidelity(
  prompt: string,
  sources: GenerateMarketplaceSocialPostImageInput["sources"],
  transparentOverlay = false,
  trailingInstruction = ""
): string {
  const cleaned = stripConflictingExternalBrandingInstructions(promptBody(prompt));
  const productReferenceIndices = sources.flatMap((source, index) =>
    source.roles?.includes("product_reference") ? [index + 1] : []
  );
  if (productReferenceIndices.length === 0) {
    return `${cleaned}\n\n${trailingInstruction}`.trim();
  }
  const referenceLabel =
    productReferenceIndices.length === 1
      ? `Reference image ${productReferenceIndices[0]}`
      : `Reference images ${productReferenceIndices.join(", ")}`;
  const productReferenceLock = `PRODUCT REFERENCE LOCK: ${referenceLabel} ${productReferenceIndices.length === 1 ? "is" : "are"} the only source of truth for the exact physical product and any packaging shown. Preserve the item's silhouette, proportions, color, material, components, printed label text, and printed graphics exactly as shown. Do not rewrite, replace, remove, invent, redraw, or reposition anything on the product or its packaging. Do not substitute the product with a related prop, redesign it, or create a lookalike. Caption-context images guide the story only; character references identify people only.`;
  const cleanBody = cleaned;
  const fixedInstructions = [
    transparentOverlay ? "" : "PRODUCT LABEL LOCK: Keep all printed product and packaging labels exactly as shown in the reference image. Do not rewrite, replace, remove, invent, or change any label text, graphics, colors, or placement.",
    productReferenceLock,
    "Treat every reference as a photo cutout of the physical subject only. Discard the surrounding poster, store header, campaign art, badges, symbols and promotional text. Never duplicate printed details outside their original label. Render every approved line exactly once in ordinary typography. Keep product names inline in the same font as the sentence. Do not extract them as standalone marks.",
    transparentOverlay
      ? MARKETPLACE_SOCIAL_VIDEO_IMAGE_BRAND_FIDELITY_DIRECTIVE
      : MARKETPLACE_SOCIAL_IMAGE_BRAND_FIDELITY_DIRECTIVE,
    transparentOverlay
      ? MARKETPLACE_SOCIAL_VIDEO_IMAGE_LAYOUT_GUARD
      : MARKETPLACE_SOCIAL_IMAGE_LAYOUT_GUARD,
    trailingInstruction,
  ].filter(Boolean).join("\n\n");
  const availablePromptLength = Math.max(
    0,
    6000 - fixedInstructions.length - 2
  );
  const boundedPrompt = cleanBody.slice(0, availablePromptLength).trimEnd();
  return `${boundedPrompt}\n\n${fixedInstructions}`;
}

function ensureProductBrandFidelityNegativePrompt(
  prompt: string,
  productBrand?: string | null,
  productName?: string | null
): string {
  const withoutLegacyTextBlock = prompt.replace(
    /,\s*text,\s*typography,\s*letters,\s*numbers,\s*price,\s*discount,\s*promotion,\s*QR code,\s*watermark\s*$/iu,
    ""
  );
  const generated = stripKnownProductIdentity(
    withoutLegacyTextBlock,
    productBrand,
    productName
  )
    .split(",")
    .filter(part => !/\b(?:logo|brand(?:ed)? mark|wordmark|trademark|store identity)\b/iu.test(part))
    .join(",")
    .trim();
  const availableGeneratedLength = Math.max(
    0,
    2000 - PRODUCT_BRAND_NEGATIVE_PROMPT.length - 2
  );
  const boundedGenerated = generated.slice(0, availableGeneratedLength);
  return boundedGenerated
    ? `${PRODUCT_BRAND_NEGATIVE_PROMPT}, ${boundedGenerated}`
    : PRODUCT_BRAND_NEGATIVE_PROMPT;
}

function isRetryableImageTaskPollError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /\b(?:408|429|5\d\d)\b|timeout|timed out|failed to fetch|upstream|connection reset|networkerror|econnreset|econnrefused/i.test(
    message
  );
}

async function waitForImageTask(input: {
  request: GenerateMarketplaceSocialPostImageInput;
  task: MediaTask;
  userToken: string;
}): Promise<MediaTask> {
  const deadline = Date.now() + IMAGE_TASK_TIMEOUT_MS;
  let task = input.task;
  let pollIntervalMs = IMAGE_TASK_INITIAL_POLL_INTERVAL_MS;
  let consecutivePollFailures = 0;
  while (["pending", "processing"].includes(task.status)) {
    if (Date.now() > deadline) {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT");
    }
    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
    try {
      task = await mediaGenerationService.getTask(
        task.id,
        input.userToken,
        mediaAuditContext(input.request)
      );
      consecutivePollFailures = 0;
      pollIntervalMs = Math.min(
        pollIntervalMs * 2,
        IMAGE_TASK_MAX_POLL_INTERVAL_MS
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isRetryableImageTaskPollError(error)) {
        throw error;
      }
      if (
        ++consecutivePollFailures >= IMAGE_TASK_MAX_CONSECUTIVE_POLL_FAILURES
      ) {
        throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT");
      }
      const backoffMs = /\b429\b|rate.?limit/i.test(message)
        ? 15_000
        : Math.min(15_000, 1_000 * 2 ** consecutivePollFailures);
      pollIntervalMs = Math.max(pollIntervalMs, backoffMs);
    }
  }
  if (task.status !== "completed") {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED");
  }
  return task;
}

export async function generateMarketplaceSocialPostImage(
  input: GenerateMarketplaceSocialPostImageInput
): Promise<MarketplaceSocialPostImageResult> {
  const storyBasedCopy = isStoryOnlyImageCopy(input.contentContext);
  if (
    !storyBasedCopy &&
    !input.sources.some(source => source.roles?.includes("product_reference"))
  ) {
    throw new Error("MARKETPLACE_SOCIAL_IMAGE_PRODUCT_REFERENCE_REQUIRED");
  }
  const model = await resolveMarketplaceSocialPostImageModel({
    modelId: input.modelId,
    aspectRatio: input.aspectRatio,
    tenantId: input.tenantId,
    userId: input.userId,
    transparentOverlay: input.transparentOverlay,
  });
  const modelPromptInput =
    model.aspectRatio === input.aspectRatio
      ? input
      : { ...input, aspectRatio: model.aspectRatio };
  const isResumingProviderTask = Boolean(
    input.resumeProviderTask?.taskId.trim() &&
      input.resumeProviderTask.requestIdempotencyKey.trim()
  );
  if (
    !isResumingProviderTask &&
    model.creditCost > 0 &&
    !(await hasEnoughCredits(input.userId, model.creditCost))
  ) {
    throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_INSUFFICIENT_CREDITS");
  }

  const reservationRequest = input.resumeProviderTask
    ? {
        ...input,
        requestIdempotencyKey:
          input.resumeProviderTask.requestIdempotencyKey,
      }
    : input;
  const key = reservationKey(reservationRequest);
  let imageReservationCreated = false;
  let providerCompleted = false;
  let taskId: string | null = null;
  let generatedArtifact: MarketplaceSocialPostImageGeneratedArtifact | null = null;
  let failureStage: MarketplaceSocialPostImageFailureStage =
    "prompt_generation";
  let reusablePrompt = input.transparentOverlay ? null : input.reusablePrompt ?? null;
  let promptCreditsUsed = reusablePrompt?.creditsUsed ?? 0;
  if (model.creditCost > 0) {
    await deductCredits({
      userId: input.userId,
      tenantId: input.tenantId,
      amount: model.creditCost,
      idempotencyKey: `${key}:reserve`,
      description: `Marketplace social post image · ${input.variant} (reserved)`,
      sourceType: "media_image",
      metadata: {
        feature: "marketplace_social_post_images",
        runId: input.runId,
        batchId: input.batchId,
        variant: input.variant,
        carouselTotal: input.carouselTotal,
        modelId: model.modelId,
        aspectRatio: model.aspectRatio,
        type: "reservation",
      },
    });
    imageReservationCreated = true;
  }

  try {
    const adCopy =
      (!storyBasedCopy ? input.adCopyOverride : undefined) ??
      buildMarketplaceSocialPostAdCopy(input);
    if (!isMarketplaceSocialPostAdCopySafe(adCopy)) {
      throw new Error("SOCIAL_POST_AD_COPY_UNSAFE");
    }
    await reportVariantProgress({
      request: input,
      progress: 10,
      message: "กำลังสร้าง prompt ภาพโฆษณาจาก Caption และภาพอ้างอิง",
    });
    const promptSources = input.transparentOverlay && !storyBasedCopy
      ? input.sources.filter(source => source.roles?.includes("product_reference"))
      : input.sources;
    let basePrompt = reusablePrompt;
    if (!basePrompt) {
      try {
        basePrompt = await generateMarketplaceSocialImagePrompt({
        userId: input.userId,
        tenantId: input.tenantId,
        publicUrl: input.publicUrl,
        runId: input.runId,
        requestIdempotencyKey: input.requestIdempotencyKey,
        variant: input.variant,
        carouselTotal: input.carouselTotal,
        language: input.language,
        caption: input.caption,
        product: input.product,
        storyBasedCopy,
        storyContext: [
          input.contentContext?.storyTitle,
          input.contentContext?.selectedTopicTitle,
          input.contentContext?.storySummary,
          input.contentContext?.selectedTopicSummary,
          input.contentContext?.storyDraft,
          ...(input.contentContext?.storyBeats ?? []),
          ...(input.contentContext?.visualEvents ?? []),
          ...(input.contentContext?.characters ?? []),
          ...(input.contentContext?.narrativeDynamics ?? []),
          ...(input.contentContext?.keyFacts ?? []),
          input.caption,
        ].filter((value): value is string => Boolean(value?.trim())),
        sources: promptSources,
        aspectRatio: model.aspectRatio,
        transparentOverlay: input.transparentOverlay,
        });
      } catch (error) {
        const reportedCredits = error && typeof error === "object" && "creditsUsed" in error
          ? Number(error.creditsUsed)
          : 0;
        promptCreditsUsed = Number.isFinite(reportedCredits) && reportedCredits >= 0
          ? reportedCredits
          : 0;
        basePrompt = buildFallbackSocialImagePrompt(modelPromptInput, promptCreditsUsed);
      }
    }
    const repairInstruction = input.repairInstruction?.trim().slice(0, 500);
    const prompt = repairInstruction
      ? {
          ...basePrompt,
          imagePrompt: `${basePrompt.imagePrompt}\n\nSpecific revision request: ${repairInstruction}`,
        }
      : basePrompt;
    const imagePromptWithBrandLock = ensureProductBrandFidelity(
      prompt.imagePrompt,
      promptSources,
      input.transparentOverlay,
      input.transparentOverlay && !storyBasedCopy
        ? ""
        : socialImageAdTypographyPrompt(adCopy, input.language, storyBasedCopy)
    );
    const imagePrompt = input.transparentOverlay
      ? storyBasedCopy
        ? `${imagePromptWithBrandLock}\n\nSTORY OVERLAY: Return a 9:16 PNG with a genuine transparent alpha channel. Keep the exact approved story copy within the bottom 30% of the canvas and every other pixel transparent. Do not add a product cutout, product detail, brand, scenery, panel, banner, or gradient.`
        : `${imagePromptWithBrandLock}\n\nVIDEO AD OVERLAY: Return a 9:16 PNG with a genuine transparent alpha channel. The artwork is only a compact bottom overlay, no taller than 30% of the full canvas, aligned to the bottom edge. Every pixel outside the isolated product/package, generic copy, and small decorative accents must remain transparent. Do not include people, a room, scenery, table, full-width backdrop, opaque panel/banner, gradient, or frame. Keep the product and its printed label exactly as shown in the reference.`
      : imagePromptWithBrandLock;
    const negativePrompt = ensureProductBrandFidelityNegativePrompt(
      prompt.negativePrompt,
      input.productBrand,
      input.product.productName
    ) + (input.transparentOverlay ? "" : ", price, discount, promotion, affiliate links, URL, QR code, watermark, unsupported claims");
    reusablePrompt = { ...prompt, imagePrompt, negativePrompt };
    promptCreditsUsed = prompt.creditsUsed;
    const userToken = createInternalTokenFromAuth(
      { userId: input.userId, tenantId: input.tenantId },
      ["media:generate"]
    );
    const unitId = `social-post-${input.batchId}-${input.variant}`;
    const mediaRequestKey = `${key}:render`;
    const auditContext = mediaAuditContext(input);
    await reportVariantProgress({
      request: input,
      progress: 25,
      message: "กำลังส่งภาพไปสร้างและรอผลจากโมเดลภาพ",
    });
    let submittedTask: MediaTask;
    if (isResumingProviderTask && input.resumeProviderTask) {
      failureStage = "provider_polling";
      taskId = input.resumeProviderTask.taskId;
      try {
        submittedTask = await mediaGenerationService.getTask(
          input.resumeProviderTask.taskId,
          userToken,
          auditContext
        );
      } catch (error) {
        if (isRetryableImageTaskPollError(error)) {
          throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_TIMEOUT");
        }
        throw error;
      }
    } else {
      failureStage = "provider_submission";
      submittedTask = await mediaGenerationService.generateImageAsync(
        {
          // Product brand fidelity belongs in the main prompt because the
          // selected media provider may ignore the separate negativePrompt.
          prompt: imagePrompt,
          negativePrompt,
          model: model.modelId,
          strictModelSelection: true,
          numImages: 1,
          aspectRatio: model.aspectRatio,
          outputFormat: "png",
          referenceImageUrls: promptSources.map(source => source.imageUrl),
          preserveReferenceOrder: true,
          publicUrl: input.publicUrl ?? undefined,
          controlPlaneOperationKey: mediaRequestKey,
          extraParams: {
            ...(input.transparentOverlay && model.transparentBackground
              ? { [model.transparentBackground.inputKey]: model.transparentBackground.enabledValue }
              : {}),
            __auto_review_run_id: input.runId,
            __unit_id: unitId,
          },
          auditContext,
        },
        userToken
      );
      taskId = submittedTask.id;
    }
    failureStage = "provider_polling";
    if (taskId) {
      await input.onProviderTaskCreated?.(taskId);
    }
    const completedTask = await waitForImageTask({
      request: input,
      task: submittedTask,
      userToken,
    });
    providerCompleted = true;
    failureStage = "output_persistence";
    let durable: Awaited<
      ReturnType<typeof ensureMarketplaceAutoReviewTaskResultDurable>
    >;
    try {
      durable = await ensureMarketplaceAutoReviewTaskResultDurable({
        tenantId: input.tenantId,
        userId: input.userId,
        task: completedTask,
      });
    } catch {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
    }
    if (!durable?.durableUrl?.trim()) {
      throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_OUTPUT_UNAVAILABLE");
    }
    const finalImage = input.transparentOverlay
      ? await storePreparedVideoOverlay({
          tenantId: input.tenantId,
          runId: input.runId,
          batchId: input.batchId,
          variant: input.variant,
          sourceStorageKey: durable.storageKey,
        })
      : {
          storageKey: durable.storageKey,
          durableUrl: durable.durableUrl,
          transparencyVerified: undefined,
          transparencyErrorCode: undefined,
        };
    let brandReview: MarketplaceSocialPostImageResult["brandReview"] = {
      status: "not_run",
      reason: "Video overlay",
    };
    if (!input.transparentOverlay) {
      failureStage = "brand_review";
      let review;
      try {
        const reviewInput = {
          userId: input.userId,
          tenantId: input.tenantId,
          publicUrl: input.publicUrl,
          runId: input.runId,
          requestIdempotencyKey: input.requestIdempotencyKey,
          variant: input.variant,
          generatedImageUrl: finalImage.durableUrl,
          approvedCopy: [adCopy.headline, adCopy.supporting, ...adCopy.points, adCopy.cta],
          productReferenceUrls: promptSources
            .filter(source => source.roles?.includes("product_reference"))
            .map(source => source.imageUrl),
          productBrand: input.productBrand,
        };
        review = await reviewMarketplaceSocialPostImageBrandMarks(reviewInput);
        if (review.status === "reject" && review.externalMarks?.length && review.protectedProducts?.length) {
          promptCreditsUsed += review.creditsUsed;
          const cleaned = await clearExternalMarks(finalImage.storageKey, review.externalMarks, review.protectedProducts);
          if (cleaned) {
            review = await reviewMarketplaceSocialPostImageBrandMarks({
              ...reviewInput,
              requestIdempotencyKey: input.requestIdempotencyKey + ":clean",
              generatedImageUrl: cleaned.durableUrl,
            });
            if (review.status === "pass") Object.assign(finalImage, cleaned);
          } else {
            review = { ...review, creditsUsed: 0 };
          }
        }
      } catch (error) {
        const used = Number((error as { creditsUsed?: number } | null)?.creditsUsed);
        if (Number.isFinite(used) && used > 0) promptCreditsUsed += used;
        generatedArtifact = {
          imageStorageKey: finalImage.storageKey,
          transparencyVerified: finalImage.transparencyVerified,
          transparencyErrorCode: finalImage.transparencyErrorCode,
          taskId: completedTask.id,
          modelId: model.modelId,
          aspectRatio: model.aspectRatio,
          imageCreditsUsed: model.creditCost,
          promptCreditsUsed,
          imagePrompt,
          negativePrompt,
          promptModel: prompt.model,
          promptProvider: prompt.provider,
          adCopy,
          brandReviewStatus: "unavailable",
        };
        throw new Error("MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNAVAILABLE");
      }
      promptCreditsUsed += review.creditsUsed;
      if (review.status !== "pass") {
        throw new Error(review.status === "reject"
          ? "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_REJECTED"
          : "MARKETPLACE_SOCIAL_POST_IMAGE_BRAND_REVIEW_UNCERTAIN");
      }
      brandReview = { status: "pass", reason: review.reason };
    }
    generatedArtifact = {
      imageStorageKey: finalImage.storageKey,
      transparencyVerified: finalImage.transparencyVerified,
      transparencyErrorCode: finalImage.transparencyErrorCode,
      taskId: completedTask.id,
      modelId: model.modelId,
      aspectRatio: model.aspectRatio,
      imageCreditsUsed: model.creditCost,
      promptCreditsUsed,
      imagePrompt,
      negativePrompt,
      promptModel: prompt.model,
      promptProvider: prompt.provider,
      adCopy,
      brandReviewStatus: brandReview.status,
    };
    await reportVariantProgress({
      request: input,
      progress: 95,
      message: "บันทึกภาพสำหรับโพสต์เรียบร้อยแล้ว",
    });
    return {
      imageStorageKey: finalImage.storageKey,
      transparencyVerified: finalImage.transparencyVerified,
      transparencyErrorCode: finalImage.transparencyErrorCode,
      taskId: completedTask.id,
      modelId: model.modelId,
      aspectRatio: model.aspectRatio,
      imageCreditsUsed: model.creditCost,
      promptCreditsUsed,
      imagePrompt,
      negativePrompt,
      promptModel: prompt.model,
      promptProvider: prompt.provider,
      adCopy,
      brandReview,
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "MarketplaceSocialImagePromptFailure" &&
      "creditsUsed" in error &&
      Number.isFinite(Number(error.creditsUsed)) &&
      Number(error.creditsUsed) >= 0
    ) {
      promptCreditsUsed += Number(error.creditsUsed);
    }
    if (generatedArtifact) {
      generatedArtifact = { ...generatedArtifact, promptCreditsUsed };
    }
    const providerTaskMayStillComplete = Boolean(
      taskId &&
        failureStage === "provider_polling" &&
        (!(error instanceof Error) ||
          error.message !== "MARKETPLACE_SOCIAL_POST_IMAGE_PROVIDER_FAILED")
    );
    if (
      imageReservationCreated &&
      !providerCompleted &&
      !providerTaskMayStillComplete
    ) {
      await refundCredits({
        userId: input.userId,
        tenantId: input.tenantId,
        idempotencyKey: `${key}:refund`,
        amount: model.creditCost,
        description: `Marketplace social post image refund · ${input.variant}`,
        sourceType: "media_image",
        metadata: {
          feature: "marketplace_social_post_images",
          runId: input.runId,
          batchId: input.batchId,
          variant: input.variant,
          modelId: model.modelId,
          taskId,
          type: "reservation_refund",
        },
      });
    }
    throw new MarketplaceSocialPostImageFailure(
      error instanceof Error
        ? error.message
        : "MARKETPLACE_SOCIAL_POST_IMAGE_GENERATION_FAILED",
      promptCreditsUsed,
      providerCompleted ? model.creditCost : 0,
      reusablePrompt,
      generatedArtifact,
      taskId,
      failureStage
    );
  }
}

export async function reviewMarketplaceSocialPostImageArtifact(
  input: Parameters<typeof reviewMarketplaceSocialPostImageBrandMarks>[0]
) {
  return reviewMarketplaceSocialPostImageBrandMarks(input);
}
