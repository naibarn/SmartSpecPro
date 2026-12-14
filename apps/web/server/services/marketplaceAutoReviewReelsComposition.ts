import { z } from "zod";

export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE =
  "social.facebook.reels.compose";
export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v2";
export const MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE =
  "marketplace_reels_split_screen_mp4";
export const MARKETPLACE_REELS_SPLIT_IMAGE_FIT_POLICY =
  "remotion-commerce-bands-v2";
export const MARKETPLACE_REELS_PREVIOUS_SPLIT_IMAGE_FIT_POLICY =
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

export type MarketplaceReelsOverlayPosition = (typeof MARKETPLACE_REELS_OVERLAY_POSITIONS)[number];

const SPLIT_SCREEN_COMMERCE_PALETTES = {
  caption_source: { start: "#29483f", end: "#152b29", text: "#fff6e7" },
  character_reference: { start: "#754a3a", end: "#3e2b2c", text: "#fff4e8" },
  product_reference: { start: "#344765", end: "#1b263c", text: "#f6f0df" },
} as const;

export function marketplaceReelsSplitPanelLayout(imageAspectRatio: MarketplaceSocialPostAspectRatio) {
  const aspectRatio = imageAspectRatio === "1:1"
    ? 1
    : imageAspectRatio === "4:5"
      ? 4 / 5
      : 9 / 16;
  const imageHeightPercent = Math.min(100, 50 / aspectRatio);
  const headerHeightPercent = Math.max(0, 100 - imageHeightPercent);
  return {
    imageHeightPercent,
    imageYPercent: headerHeightPercent,
    headerHeightPercent,
    footerYPercent: 100,
    footerHeightPercent: 0,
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
    fit: "contain" as const,
  };
}

export function buildMarketplaceReelsSplitScreenVisualLayers(input: {
  durationInFrames: number;
  imageAspectRatio: MarketplaceSocialPostAspectRatio;
  imageVariant: "caption_source" | "character_reference" | "product_reference";
  language: "th" | "en";
  productName: string;
  brand?: string | null;
  productCategory?: string | null;
}) {
  const layout = marketplaceReelsSplitPanelLayout(input.imageAspectRatio);
  const palette = SPLIT_SCREEN_COMMERCE_PALETTES[input.imageVariant];
  const headerHeightPx = 1080 * layout.headerHeightPercent / 100;
  const eyebrow = [input.brand, input.productCategory]
    .map(value => value?.trim())
    .filter((value): value is string => Boolean(value))
    .join(" · ") || (input.language === "th" ? "นำเสนอสินค้า" : "PRODUCT FEATURE");
  const titleAreaHeightPx = headerHeightPx * 0.74;
  const eyebrowFontSizePx = Math.min(24, Math.max(14, Math.floor(headerHeightPx * 0.09)));
  const titleFontSizePx = Math.min(42, Math.max(18, Math.floor(headerHeightPx * 0.22)));
  const titleCharacterLimit = Math.min(96, Math.max(32, Math.floor((titleAreaHeightPx / titleFontSizePx) * 20)));
  const rawProductName = input.productName.trim() || (input.language === "th" ? "สินค้าแนะนำ" : "Featured product");
  const productName = rawProductName.length > titleCharacterLimit
    ? `${rawProductName.slice(0, titleCharacterLimit - 1).trimEnd()}…`
    : rawProductName;
  const gradientId = `split-commerce-${input.imageVariant}`;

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
      markup: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 1080" preserveAspectRatio="none"><defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs><rect width="540" height="1080" fill="url(#${gradientId})"/></svg>`,
    },
    {
      id: "split-commerce-product-eyebrow",
      type: "text" as const,
      startFrame: 0,
      durationFrames: input.durationInFrames,
      x: 50,
      y: layout.headerHeightPercent * 0.04,
      width: 50,
      height: layout.headerHeightPercent * 0.2,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 20,
      content: eyebrow,
      fontFamily: "Sarabun",
      fontSizePx: eyebrowFontSizePx,
      color: palette.text,
      textAlign: "center" as const,
      fontWeight: "bold" as const,
    },
    {
      id: "split-commerce-product-title",
      type: "text" as const,
      startFrame: 0,
      durationFrames: input.durationInFrames,
      x: 50,
      y: layout.headerHeightPercent * 0.23,
      width: 50,
      height: layout.headerHeightPercent * 0.74,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 20,
      content: productName,
      fontFamily: "Sarabun",
      fontSizePx: titleFontSizePx,
      color: palette.text,
      textAlign: "center" as const,
      fontWeight: "normal" as const,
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
