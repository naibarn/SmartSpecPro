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
  const mascotLayers = template.layers.filter(
    layer => layer.id.startsWith("mascot-shot-")
  );
  const mascotFrameCount = mascotLayers.reduce(
    (total, layer) => total + layer.durationFrames,
    0
  );
  for (const layer of mascotLayers) {
    const valid =
      layer.type === "svg" &&
      layer.animation === "pulse" &&
      layer.x >= 0 &&
      layer.y >= 0 &&
      layer.width <= 16 &&
      layer.height <= 16 &&
      layer.x + layer.width <= 100 &&
      layer.y + layer.height <= 100 &&
      !/mouth|lip[-_ ]?sync|voice|audio/i.test(layer.markup);
    if (!valid) throw new Error("hybrid_mascot_layout_invalid");
    const footage = template.layers.find(
      candidate =>
        candidate.type === "video" &&
        layer.startFrame >= candidate.startFrame &&
        layer.startFrame + layer.durationFrames <=
          candidate.startFrame + candidate.durationFrames
    );
    if (
      !footage ||
      layer.startFrame < footage.startFrame ||
      layer.startFrame + layer.durationFrames >
        footage.startFrame + footage.durationFrames
    ) {
      throw new Error("hybrid_mascot_timing_invalid");
    }
  }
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
  return {
    status: "passed",
    durationSec,
    expectedDurationSec: expected,
    expectsSpeech,
    mascotQa: {
      status: "passed",
      layerCount: mascotLayers.length,
      frameCount: mascotFrameCount,
      durationSec: mascotFrameCount / template.fps,
      voiceLayersAdded: 0,
      lipSyncEnabled: false,
    },
  };
}
