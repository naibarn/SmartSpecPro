import { z } from "zod";

export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE =
  "social.facebook.reels.compose";
export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v5";
export const MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_V4_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v4";
export const MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v2";
export const MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_SPLIT_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v3";
export const MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE =
  "marketplace_reels_split_screen_mp4";
export const MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v7";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_V6_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v6";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_V5_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v5";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_V4_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v4";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v3";
export const MARKETPLACE_REELS_V2_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v2";
export const MARKETPLACE_REELS_LEGACY_COMMERCE_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v1";
export const MARKETPLACE_REELS_LEGACY_SPLIT_IMAGE_FIT_POLICY =
  "contain-safe-area-v1";
export type MarketplaceSocialPostAspectRatio = "1:1" | "3:4" | "4:5" | "9:16";
export const MARKETPLACE_REELS_IMAGE_VARIANTS = [
  "caption_source", "character_reference", "product_reference",
  "carousel_1", "carousel_2", "carousel_3", "carousel_4", "carousel_5", "carousel_6",
] as const;
export type MarketplaceReelsImageVariant = (typeof MARKETPLACE_REELS_IMAGE_VARIANTS)[number];
export const MARKETPLACE_REELS_OVERLAY_POSITIONS = [
  "bottom_center",
  "bottom_left",
  "bottom_right",
  "top_left",
  "top_center",
  "top_right",
] as const;
export const MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION = "bottom_center" as const;
export const MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT = 100;
export const MARKETPLACE_REELS_OVERLAY_VISIBLE_HEIGHT_PERCENT = 30;
const MARKETPLACE_REELS_SPLIT_MIN_HEADER_HEIGHT_PERCENT = 14;
const MARKETPLACE_REELS_SPLIT_HEADLINE_Y = 64;
const MARKETPLACE_REELS_SPLIT_HEADLINE_LINE_HEIGHT = 26;
const MARKETPLACE_REELS_SPLIT_DETAIL_GAP = 7;

export type MarketplaceReelsOverlayPosition = (typeof MARKETPLACE_REELS_OVERLAY_POSITIONS)[number];

const SPLIT_SCREEN_COMMERCE_PALETTES = {
  caption_source: { start: "#29483f", end: "#152b29", text: "#fff6e7", accent: "#e8c987" },
  character_reference: { start: "#754a3a", end: "#3e2b2c", text: "#fff4e8", accent: "#f0c998" },
  product_reference: { start: "#344765", end: "#1b263c", text: "#f6f0df", accent: "#bed0ee" },
} as const;

export function marketplaceReelsSplitPanelLayout(
  _imageAspectRatio: MarketplaceSocialPostAspectRatio,
  requestedHeaderHeightPercent = MARKETPLACE_REELS_SPLIT_MIN_HEADER_HEIGHT_PERCENT,
) {
  const headerHeightPercent = Math.min(60, Math.max(MARKETPLACE_REELS_SPLIT_MIN_HEADER_HEIGHT_PERCENT, requestedHeaderHeightPercent));
  return {
    imageHeightPercent: 100 - headerHeightPercent,
    imageYPercent: headerHeightPercent,
    headerHeightPercent,
    footerYPercent: 100,
    footerHeightPercent: 0,
  };
}

export function marketplaceReelsSplitImageLayerGeometry(
  imageAspectRatio: MarketplaceSocialPostAspectRatio,
  headerHeightPercent = MARKETPLACE_REELS_SPLIT_MIN_HEADER_HEIGHT_PERCENT,
) {
  const layout = marketplaceReelsSplitPanelLayout(imageAspectRatio, headerHeightPercent);
  const sourceAspectRatio = imageAspectRatio === "1:1"
    ? 1
    : imageAspectRatio === "4:5"
      ? 0.8
      : 9 / 16;
  const imagePanelAspectRatio = 50 / layout.imageHeightPercent;
  // Fill narrow portrait side gutters without cropping the source left/right edges.
  return {
    x: 50,
    y: layout.imageYPercent,
    width: 50,
    height: layout.imageHeightPercent,
    fit: sourceAspectRatio < imagePanelAspectRatio ? "cover" as const : "contain" as const,
  };
}

function escapeSvgText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function svgTextFitAttributes(
  value: string,
  fontSizePx: number,
  maxWidthPx: number,
  language: "th" | "en",
) {
  const graphemeCount = Array.from(
    new Intl.Segmenter(language, { granularity: "grapheme" }).segment(value),
  ).length;
  return graphemeCount * fontSizePx * 0.75 > maxWidthPx
    ? ` textLength="${maxWidthPx}" lengthAdjust="spacingAndGlyphs"`
    : "";
}

function wrapCommerceCopyLines(
  value: string,
  language: "th" | "en",
  maxCharacters: number,
) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const wordSegmenter = new Intl.Segmenter(language, { granularity: "word" });
  const graphemeSegmenter = new Intl.Segmenter(language, { granularity: "grapheme" });
  const graphemeCount = (text: string) => Array.from(graphemeSegmenter.segment(text)).length;
  const lines: string[] = [];
  let current = "";
  for (const { segment: token } of wordSegmenter.segment(normalized)) {
    if (/^[\p{P}\p{S}]+$/u.test(token) && current) {
      current += token;
      continue;
    }
    if (graphemeCount(`${current}${token}`) <= maxCharacters) {
      current += token;
      continue;
    }

    if (current.trim()) {
      lines.push(current.trim());
      current = "";
    }

    const tokenGraphemes = Array.from(graphemeSegmenter.segment(token), item => item.segment);
    for (const grapheme of tokenGraphemes) {
      if (graphemeCount(`${current}${grapheme}`) > maxCharacters && current.trim()) {
        lines.push(current.trim());
        current = "";
      }
      current += grapheme;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}

function firstCaptionSentence(caption: string) {
  const clean = caption
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/#[^\s#]+/gu, " ")
    .replace(/[\r\n]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return clean.split(/(?<=[.!?。！？])\s*/u).find(Boolean)?.trim() ?? "";
}

function truncateCommerceCopy(value: string, language: "th" | "en", maxGraphemes: number) {
  const segmenter = new Intl.Segmenter(language, { granularity: "grapheme" });
  const segments = Array.from(segmenter.segment(value.trim()), item => item.segment);
  if (segments.length <= maxGraphemes) return segments.join("");
  return `${segments.slice(0, maxGraphemes - 1).join("").trimEnd()}…`;
}

function resolveSplitCommerceCopy(input: {
  caption: string;
  language: "th" | "en";
  productName: string;
  productCategory?: string | null;
  reelOverlayCopy?: { headline: string; detail?: string | null } | null;
}) {
  const fallbackLines = input.caption
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/#[^\s#]+/gu, " ")
    .split(/(?<=[.!?。！？])\s*|[\r\n]+/u)
    .map(line => line.replace(/\s+/gu, " ").trim())
    .filter(Boolean);
  const fallbackHeadline = fallbackLines[0] || resolveSplitCommerceHook({
    caption: "",
    language: input.language,
    productName: input.productName,
    productCategory: input.productCategory,
  });
  const fallbackDetail = input.reelOverlayCopy
    ? input.reelOverlayCopy.detail ?? ""
    : fallbackLines[1] || "";
  return {
    headline: truncateCommerceCopy(
      input.reelOverlayCopy?.headline?.trim() || fallbackHeadline,
      input.language,
      48,
    ),
    detail: truncateCommerceCopy(
      fallbackDetail.trim(),
      input.language,
      42,
    ),
  };
}

const MARKETPLACE_SPLIT_CATEGORY_LABELS: Record<string, { th: string; en: string }> = {
  auto: { th: "สินค้าแนะนำ", en: "Featured product" },
  household_product: { th: "ของใช้ในบ้าน", en: "Home & Living" },
  computer_laptop: { th: "คอมพิวเตอร์", en: "Computers" },
  electrical_appliance: { th: "เครื่องใช้ไฟฟ้า", en: "Home Appliances" },
  food_beverage: { th: "อาหารและเครื่องดื่ม", en: "Food & Drink" },
  electronics: { th: "อุปกรณ์อิเล็กทรอนิกส์", en: "Electronics" },
  fashion_clothing: { th: "แฟชั่นและเสื้อผ้า", en: "Fashion & Clothing" },
  shoes: { th: "รองเท้า", en: "Footwear" },
  watch_eyewear: { th: "นาฬิกาและแว่นตา", en: "Watches & Eyewear" },
  mobile_tablet: { th: "มือถือและแท็บเล็ต", en: "Mobile & Tablets" },
  jewelry: { th: "เครื่องประดับ", en: "Jewelry" },
  mother_baby: { th: "แม่และเด็ก", en: "Mother & Baby" },
  pet_supplies: { th: "สินค้าสัตว์เลี้ยง", en: "Pet Supplies" },
  sports_equipment: { th: "กีฬาและฟิตเนส", en: "Sports & Fitness" },
  camera_photography: { th: "กล้องและอุปกรณ์ถ่ายภาพ", en: "Cameras & Photography" },
  gaming_accessories: { th: "อุปกรณ์เกมมิ่ง", en: "Gaming" },
  stationery: { th: "เครื่องเขียน", en: "Stationery" },
  books: { th: "หนังสือ", en: "Books" },
  furniture: { th: "เฟอร์นิเจอร์", en: "Furniture" },
  cosmetics: { th: "ความงามและเครื่องสำอาง", en: "Beauty & Cosmetics" },
};

function readableProductCategory(value: string | null | undefined, language: "th" | "en") {
  const raw = value?.trim();
  if (!raw) return "";
  const categoryKey = raw.toLowerCase().replace(/[\s-]+/gu, "_");
  if (categoryKey === "automotive" || categoryKey.startsWith("automotive_")) return "";
  const knownLabel = MARKETPLACE_SPLIT_CATEGORY_LABELS[categoryKey];
  if (knownLabel) return knownLabel[language];
  if (/[\u0e00-\u0e7f]/u.test(raw)) return raw;
  const words = raw.replace(/[_-]+/gu, " ").trim();
  return language === "en" ? words.replace(/\b\p{L}/gu, letter => letter.toUpperCase()) : words;
}

function resolveSplitCommerceHook(input: {
  caption: string;
  language: "th" | "en";
  productName: string;
  productCategory?: string | null;
}) {
  const captionSentence = firstCaptionSentence(input.caption);
  const captionLength = Array.from(
    new Intl.Segmenter(input.language, { granularity: "grapheme" }).segment(captionSentence),
  ).length;
  if (captionSentence && captionLength <= 96) return captionSentence;

  const category = readableProductCategory(input.productCategory, input.language);
  if (category) {
    return input.language === "th"
      ? `เลือก${category}ที่ใช่สำหรับคุณ`
      : `Find the right ${category} for you`;
  }
  const productName = input.productName.trim();
  const productNameLength = Array.from(
    new Intl.Segmenter(input.language, { granularity: "grapheme" }).segment(productName),
  ).length;
  return productNameLength <= 96
    ? productName || (input.language === "th" ? "สินค้าแนะนำ" : "Featured product")
    : input.language === "th" ? "สินค้าแนะนำ" : "Featured product";
}

export function marketplaceReelsSplitHeaderHeightPercent(input: {
  caption: string;
  language: "th" | "en";
  productName: string;
  productCategory?: string | null;
  reelOverlayCopy?: { headline: string; detail?: string | null } | null;
}) {
  const copy = resolveSplitCommerceCopy(input);
  const headlineLines = wrapCommerceCopyLines(copy.headline, input.language, 24);
  const detailY = MARKETPLACE_REELS_SPLIT_HEADLINE_Y +
    headlineLines.length * MARKETPLACE_REELS_SPLIT_HEADLINE_LINE_HEIGHT +
    MARKETPLACE_REELS_SPLIT_DETAIL_GAP;
  const headerHeightPx = Math.max(
    MARKETPLACE_REELS_SPLIT_MIN_HEADER_HEIGHT_PERCENT * 10.8,
    copy.detail
      ? detailY + 21
      : MARKETPLACE_REELS_SPLIT_HEADLINE_Y +
        headlineLines.length * MARKETPLACE_REELS_SPLIT_HEADLINE_LINE_HEIGHT + 24,
  );
  return Math.ceil(headerHeightPx / 10.8);
}

export function buildMarketplaceReelsSplitScreenVisualLayers(input: {
  durationInFrames: number;
  imageAspectRatio: MarketplaceSocialPostAspectRatio;
  imageVariant: MarketplaceReelsImageVariant;
  language: "th" | "en";
  caption: string;
  productName: string;
  brand?: string | null;
  productCategory?: string | null;
  reelOverlayCopy?: { headline: string; detail?: string | null } | null;
  headerHeightPercent?: number;
}) {
  const copy = resolveSplitCommerceCopy(input);
  const headlineLines = wrapCommerceCopyLines(copy.headline, input.language, 24);
  const headerHeightPercent = input.headerHeightPercent ?? marketplaceReelsSplitHeaderHeightPercent(input);
  const layout = marketplaceReelsSplitPanelLayout(input.imageAspectRatio, headerHeightPercent);
  const baseImageVariant = input.imageVariant.startsWith("carousel_")
    ? (["caption_source", "character_reference", "product_reference"] as const)[(Number(input.imageVariant.slice("carousel_".length)) - 1) % 3] ?? "caption_source"
    : input.imageVariant;
  const palette = SPLIT_SCREEN_COMMERCE_PALETTES[baseImageVariant];
  const categoryLabel = readableProductCategory(input.productCategory, input.language);
  const brandLine = input.brand?.trim() || categoryLabel || (input.language === "th" ? "สินค้าแนะนำ" : "FEATURED PRODUCT");
  const headerHeightPx = layout.headerHeightPercent * 10.8;
  const escaped = (value: string) => escapeSvgText(value);
  const headlineLineMarkup = headlineLines.map((line, index) => {
    const lineOffset = index === 0 ? "" : ` dy="${MARKETPLACE_REELS_SPLIT_HEADLINE_LINE_HEIGHT}"`;
    return `<tspan x="32"${lineOffset}${svgTextFitAttributes(line, 22, 468, input.language)}>${escaped(line)}</tspan>`;
  }).join("");
  const gradientId = `split-commerce-${input.imageVariant}`;
  const panelMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 ${headerHeightPx}" preserveAspectRatio="none">`,
    `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs>`,
    `<rect width="540" height="${headerHeightPx}" fill="url(#${gradientId})"/>`,
    `<text x="32" y="30" fill="${palette.accent}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="15" font-weight="600"${svgTextFitAttributes(brandLine, 15, 468, input.language)}>${escaped(brandLine)}</text>`,
    `<text x="32" y="${MARKETPLACE_REELS_SPLIT_HEADLINE_Y}" fill="${palette.text}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="22" font-weight="700">${headlineLineMarkup}</text>`,
    ...(copy.detail ? [`<text x="32" y="${MARKETPLACE_REELS_SPLIT_HEADLINE_Y + headlineLines.length * MARKETPLACE_REELS_SPLIT_HEADLINE_LINE_HEIGHT + MARKETPLACE_REELS_SPLIT_DETAIL_GAP}" fill="${palette.text}" fill-opacity="0.84" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="16" font-weight="500"${svgTextFitAttributes(copy.detail, 16, 468, input.language)}>${escaped(copy.detail)}</text>`] : []),
    "</svg>",
  ].join("");

  return [
    {
      id: "split-commerce-color-panel",
      type: "svg" as const,
      startFrame: 0,
      durationFrames: input.durationInFrames,
      x: 50,
      y: 0,
      width: 50,
      height: layout.headerHeightPercent,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 1,
      markup: panelMarkup,
    },
  ];
}

export function marketplaceReelsOverlayLayerGeometry(input: {
  position: MarketplaceReelsOverlayPosition;
  scalePercent: number;
}) {
  const width = Math.min(100, Math.max(25, Math.round(input.scalePercent)));
  const height = width * MARKETPLACE_REELS_OVERLAY_VISIBLE_HEIGHT_PERCENT / 100;
  const isLeft = input.position.endsWith("left");
  const isRight = input.position.endsWith("right");
  const isTop = input.position.startsWith("top_");
  return {
    x: isLeft ? 0 : isRight ? 100 - width : (100 - width) / 2,
    y: isTop ? 0 : 100 - height,
    width,
    height,
  };
}

export const marketplaceAutoReviewReelsCompositionInputSchema = z
  .object({
    runId: z.string().trim().min(1).max(64),
    imageVariant: z.enum(MARKETPLACE_REELS_IMAGE_VARIANTS),
    compositionMode: z.enum(["split_screen", "video_ad_overlay"]).default("split_screen"),
    overlayPosition: z.enum(MARKETPLACE_REELS_OVERLAY_POSITIONS).default(MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION),
    overlayScalePercent: z.number().int().min(25).max(100).multipleOf(5).default(MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT),
    sourceVideoArtifactId: z.string().uuid(),
    sourceVideoChecksum: z.string().regex(/^[a-f0-9]{64}$/),
    imageStorageIdentity: z.string().regex(/^[a-f0-9]{64}$/),
    inputFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    attempt: z.number().int().positive().max(10),
  })
  .strict();

export type MarketplaceAutoReviewReelsCompositionInput = z.infer<
  typeof marketplaceAutoReviewReelsCompositionInputSchema
>;

export function buildMarketplaceAutoReviewReelsCompositionFfmpegArgs(input: {
  videoPath: string;
  imagePath: string;
  outputPath: string;
  durationSeconds: number;
  compositionMode?: "split_screen" | "video_ad_overlay";
  overlayPosition?: MarketplaceReelsOverlayPosition;
  overlayScalePercent?: number;
}): string[] {
  const duration = input.durationSeconds.toFixed(3);
  if (input.compositionMode === "video_ad_overlay") {
    const geometry = marketplaceReelsOverlayLayerGeometry({
      position: input.overlayPosition ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_POSITION,
      scalePercent: input.overlayScalePercent ?? MARKETPLACE_REELS_DEFAULT_OVERLAY_SCALE_PERCENT,
    });
    const overlayWidth = Math.round((1080 * geometry.width / 100) / 2) * 2;
    const overlayHeight = Math.round((1920 * geometry.height / 100) / 2) * 2;
    const overlayX = geometry.x === 0
      ? "0"
      : geometry.x + geometry.width === 100
        ? "main_w-overlay_w"
        : "(main_w-overlay_w)/2";
    const overlayY = geometry.y === 0 ? "0" : "main_h-overlay_h";
    const filter = [
      "[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1[base]",
      `[1:v]crop=iw:ih*0.3:0:ih*0.7,scale=${overlayWidth}:${overlayHeight}:flags=lanczos,format=rgba,setsar=1[ad]`,
      `[base][ad]overlay=${overlayX}:${overlayY}:shortest=1,format=yuv420p[outv]`,
    ].join(";");

    return [
      "-hide_banner",
      "-y",
      "-i",
      input.videoPath,
      "-loop",
      "1",
      "-framerate",
      "30",
      "-i",
      input.imagePath,
      "-filter_complex",
      filter,
      "-map",
      "[outv]",
      "-map",
      "0:a?",
      "-t",
      duration,
      "-r",
      "30",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-movflags",
      "+faststart",
      input.outputPath,
    ];
  }

  const filter = [
    "[0:v]fps=30,scale=540:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=540:1080,setsar=1[left]",
    "[1:v]split=2[posterbgsrc][postersrc]",
    "[posterbgsrc]scale=540:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=540:1080,gblur=sigma=18,eq=brightness=-0.22:saturation=0.78[posterbg]",
    "[postersrc]scale=540:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,setsar=1[poster]",
    "[posterbg][poster]overlay=(W-w)/2:(H-h)/2:shortest=1[right]",
    "[left][right]hstack=inputs=2:shortest=1,format=yuv420p[outv]",
  ].join(";");

  return [
    "-hide_banner",
    "-y",
    "-i",
    input.videoPath,
    "-loop",
    "1",
    "-framerate",
    "30",
    "-i",
    input.imagePath,
    "-filter_complex",
    filter,
    "-map",
    "[outv]",
    "-map",
    "0:a?",
    "-t",
    duration,
    "-r",
    "30",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "22",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    input.outputPath,
  ];
}
