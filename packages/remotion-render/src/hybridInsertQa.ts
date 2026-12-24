import type { FfmpegRunner } from "./ffmpegUtil";
import type { RemotionTemplateConfig } from "./layerTemplateSchemas";

// The worker owns the rendered bytes. Never fetch private assets from a public URL for QA.
export async function checkHybridOutput(input: {
  template: RemotionTemplateConfig;
  path: string;
  durationSec?: number;
  keptDurationSec?: number;
  ffmpeg: FfmpegRunner;
  hasAudio: (path: string) => Promise<boolean | undefined>;
}) {
  const { template, durationSec, path } = input;
  if (template.id !== "staged-hybrid-inserts-v2") return;
  const expected = input.keptDurationSec ?? template.durationInFrames / template.fps;
  const tolerance = Math.max(0.15, 2 / template.fps);
  if (
    !durationSec ||
    durationSec > expected + tolerance ||
    durationSec < expected - tolerance
  ) {
    throw new Error("hybrid_duration_mismatch");
  }
  const expectsSpeech = template.layers.some(
    (layer) =>
      layer.type === "audio" ||
      (layer.type === "video" && !layer.muted && layer.volume > 0),
  );
  if (expectsSpeech && !(await input.hasAudio(path)))
    throw new Error("hybrid_audio_missing");
  const { code, stderr } = await input.ffmpeg([
    "-nostdin",
    "-hide_banner",
    "-nostats",
    "-v",
    "info",
    "-xerror",
    "-i",
    path,
    "-map",
    "0:v:0",
    "-an",
    "-vf",
    "fps=8,scale=320:-2,blackdetect=d=0.5:pic_th=0.97,freezedetect=n=-55dB:d=2",
    "-f",
    "null",
    "-",
  ]);
  if (code !== 0) throw new Error("hybrid_video_decode_failed");
  if (/black_start:/.test(stderr)) throw new Error("hybrid_black_frames");
  // Intentional still fallbacks are allowed in basic drafts.
  if (
    !template.layers.some((layer) => layer.id.startsWith("fallback-image-")) &&
    /lavfi\.freezedetect\.freeze_start/.test(stderr)
  )
    throw new Error("hybrid_frozen_frames");
  return { status: "passed", durationSec, expectedDurationSec: expected, expectsSpeech };
}
