import { z } from "zod";

export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE =
  "social.facebook.reels.compose";
export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v3";
export const MARKETPLACE_AUTO_REVIEW_REELS_PREVIOUS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v2";
export const MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE =
  "marketplace_reels_split_screen_mp4";
export const MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v3";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v2";
export const MARKETPLACE_REELS_LEGACY_COMMERCE_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v1";
export const MARKETPLACE_REELS_LEGACY_SPLIT_IMAGE_FIT_POLICY =
  "contain-safe-area-v1";
export type MarketplaceSocialPostAspectRatio = "1:1" | "4:5" | "9:16";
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
const MARKETPLACE_REELS_SPLIT_HEADER_HEIGHT_PERCENT = 16;
const MARKETPLACE_REELS_SPLIT_FOOTER_HEIGHT_PERCENT = 20;

export type MarketplaceReelsOverlayPosition = (typeof MARKETPLACE_REELS_OVERLAY_POSITIONS)[number];

const SPLIT_SCREEN_COMMERCE_PALETTES = {
  caption_source: { start: "#29483f", end: "#152b29", text: "#fff6e7" },
  character_reference: { start: "#754a3a", end: "#3e2b2c", text: "#fff4e8" },
  product_reference: { start: "#344765", end: "#1b263c", text: "#f6f0df" },
} as const;

export function marketplaceReelsSplitPanelLayout(_imageAspectRatio: MarketplaceSocialPostAspectRatio) {
  const imageViewportHeightPercent = Math.max(
    0,
    100 - MARKETPLACE_REELS_SPLIT_HEADER_HEIGHT_PERCENT - MARKETPLACE_REELS_SPLIT_FOOTER_HEIGHT_PERCENT,
  );
  const imageHeightPercent = imageViewportHeightPercent;
  const headerHeightPercent = MARKETPLACE_REELS_SPLIT_HEADER_HEIGHT_PERCENT;
  const footerYPercent = 100 - MARKETPLACE_REELS_SPLIT_FOOTER_HEIGHT_PERCENT;
  return {
    imageHeightPercent,
    imageYPercent: headerHeightPercent,
    headerHeightPercent,
    footerYPercent,
    footerHeightPercent: MARKETPLACE_REELS_SPLIT_FOOTER_HEIGHT_PERCENT,
  };
}

export function marketplaceReelsSplitImageLayerGeometry(
  imageAspectRatio: MarketplaceSocialPostAspectRatio,
) {
  const layout = marketplaceReelsSplitPanelLayout(imageAspectRatio);
  return {
    x: 50,
    y: layout.imageYPercent,
    width: 50,
    height: layout.imageHeightPercent,
    fit: "cover" as const,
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

function splitCommerceCopyLines(
  value: string,
  language: "th" | "en",
  maxCharacters: number,
  maxLines: number,
) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const segmenter = new Intl.Segmenter(language, { granularity: "grapheme" });
  const graphemes = Array.from(segmenter.segment(normalized), item => item.segment);
  const maxTotal = maxCharacters * maxLines;
  const truncated = graphemes.length > maxTotal;
  const limited = graphemes.slice(0, truncated ? maxTotal - 1 : maxTotal);
  if (truncated) limited.push("…");

  const lines: string[] = [];
  let current = "";
  for (const token of limited.join("").split(/(\s+)/u).filter(Boolean)) {
    if (/^\s+$/u.test(token)) {
      if (current && !current.endsWith(" ")) current += " ";
      continue;
    }
    const tokenGraphemes = Array.from(segmenter.segment(token), item => item.segment);
    for (const grapheme of tokenGraphemes) {
      const next = `${current}${grapheme}`;
      if (Array.from(segmenter.segment(next)).length > maxCharacters && current.trim()) {
        lines.push(current.trim());
        current = grapheme;
      } else {
        current = next;
      }
      if (lines.length >= maxLines) break;
    }
    if (lines.length >= maxLines) break;
  }
  if (current.trim() && lines.length < maxLines) lines.push(current.trim());
  if (truncated && lines.length > 0 && !lines[lines.length - 1].endsWith("…")) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/\s+$/u, "")}…`;
  }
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

export function buildMarketplaceReelsSplitScreenVisualLayers(input: {
  durationInFrames: number;
  imageAspectRatio: MarketplaceSocialPostAspectRatio;
  imageVariant: "caption_source" | "character_reference" | "product_reference";
  language: "th" | "en";
  caption: string;
  productName: string;
  brand?: string | null;
  productCategory?: string | null;
}) {
  const layout = marketplaceReelsSplitPanelLayout(input.imageAspectRatio);
  const palette = SPLIT_SCREEN_COMMERCE_PALETTES[input.imageVariant];
  const eyebrow = [input.brand, input.productCategory]
    .map(value => value?.trim())
    .filter((value): value is string => Boolean(value))
    .join(" · ") || (input.language === "th" ? "นำเสนอสินค้า" : "PRODUCT FEATURE");
  const footerY = layout.footerYPercent * 10.8;
  const rawProductName = input.productName.trim() || (input.language === "th" ? "สินค้าแนะนำ" : "Featured product");
  const hook = firstCaptionSentence(input.caption) || (
    input.productCategory
      ? input.language === "th"
        ? `เลือก${input.productCategory}แบบไหนดี?`
        : `Which ${input.productCategory} is right for you?`
      : rawProductName
  );
  const supportingCopy = input.language === "th"
    ? "เลือกให้เหมาะกับการใช้งานของคุณ"
    : "Find the option that fits your needs";
  const actionCopy = input.language === "th"
    ? "ดูรายละเอียดสินค้าในตะกร้า"
    : "VIEW PRODUCT DETAILS";
  const hookLines = splitCommerceCopyLines(hook, input.language, 22, 2);
  const brandLine = splitCommerceCopyLines(eyebrow, input.language, 40, 1)[0] ?? "";
  const productLines = splitCommerceCopyLines(rawProductName, input.language, 28, 1);
  const supportLine = splitCommerceCopyLines(supportingCopy, input.language, 34, 1)[0] ?? "";
  const escaped = (value: string) => escapeSvgText(value);
  const headerLineMarkup = hookLines.map((line, index) =>
    `<tspan x="40"${index === 0 ? "" : " dy=\"42\""}${svgTextFitAttributes(line, 36, 460, input.language)}>${escaped(line)}</tspan>`,
  ).join("");
  const productNameMarkup = productLines.map((line, index) =>
    `<tspan x="40"${index === 0 ? "" : " dy=\"32\""}>${escaped(line)}</tspan>`,
  ).join("");
  const gradientId = `split-commerce-${input.imageVariant}`;
  const panelMarkup = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 1080" preserveAspectRatio="none">',
    `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs>`,
    `<rect width="540" height="1080" fill="url(#${gradientId})"/>`,
    `<text x="40" y="58" fill="${palette.text}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="22" font-weight="600"${svgTextFitAttributes(brandLine, 22, 460, input.language)}>${escaped(brandLine)}</text>`,
    `<text x="40" y="112" fill="${palette.text}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="36" font-weight="700">${headerLineMarkup}</text>`,
    `<path d="M40 ${footerY + 8}H500" stroke="${palette.text}" stroke-opacity="0.36" stroke-width="2"/>`,
    `<text x="40" y="${footerY + 52}" fill="${palette.text}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="30" font-weight="700"${svgTextFitAttributes(productLines.join(" "), 30, 460, input.language)}>${productNameMarkup}</text>`,
    `<text x="40" y="${footerY + 88}" fill="${palette.text}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="19" font-weight="500"${svgTextFitAttributes(supportLine, 19, 460, input.language)}>${escaped(supportLine)}</text>`,
    `<rect x="40" y="${footerY + 112}" width="460" height="68" rx="18" fill="${palette.text}"/>`,
    `<text x="270" y="${footerY + 156}" fill="${palette.end}" font-family="Sarabun, Noto Sans Thai, sans-serif" font-size="23" font-weight="700" text-anchor="middle"${svgTextFitAttributes(actionCopy, 23, 420, input.language)}>${escaped(actionCopy)}</text>`,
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
      height: 100,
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
    imageVariant: z.enum([
      "caption_source",
      "character_reference",
      "product_reference",
    ]),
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
