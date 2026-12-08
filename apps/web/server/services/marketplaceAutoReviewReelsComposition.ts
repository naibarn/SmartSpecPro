import { z } from "zod";

export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_JOB_TYPE =
  "social.facebook.reels.compose";
export const MARKETPLACE_AUTO_REVIEW_REELS_COMPOSITION_CONTRACT =
  "marketplace-reels-split-v2";
export const MARKETPLACE_REELS_COMPOSITION_ARTIFACT_TYPE =
  "marketplace_reels_split_screen_mp4";

export const marketplaceAutoReviewReelsCompositionInputSchema = z
  .object({
    runId: z.string().trim().min(1).max(64),
    imageVariant: z.enum([
      "caption_source",
      "character_reference",
      "product_reference",
    ]),
    compositionMode: z.enum(["split_screen", "video_ad_overlay"]).default("split_screen"),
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
}): string[] {
  const duration = input.durationSeconds.toFixed(3);
  if (input.compositionMode === "video_ad_overlay") {
    const filter = [
      "[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1[base]",
      "[1:v]scale=1080:1920:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,setsar=1[ad]",
      "[base][ad]overlay=0:0:shortest=1,format=yuv420p[outv]",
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
