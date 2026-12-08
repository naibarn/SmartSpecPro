import { z } from "zod";

export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE =
  "social.facebook.reels.compose";
export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v2";
export const MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE =
  "marketplace_reels_split_screen_mp4";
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
