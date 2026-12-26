/**
 * Staged Marketplace Auto Review — final render via the Remotion render
 * queue (`planning/marketplace-staged-remotion-final-render/plan.md`).
 *
 * Replaces the legacy Python `ensureRender` path for `staged_two_skill_v2`
 * runs with `outputMode === "full_video"`: builds a
 * `RemotionRenderVideoWorkerInput` (one full-frame 9:16 video layer per
 * approved shot clip, cumulative `startFrame` from REAL ffprobe'd
 * durations, optional burned-in subtitles derived verbatim from the
 * approved dialogue) and enqueues it via the existing
 * `queueRemotionRenderVideoJob`.
 *
 * Lane A in-process dispatch (`dispatchLaneARemotionRenderJob`) is
 * DELIBERATELY NOT fired here (`planning/worker-app-remotion-render-video/plan.md`
 * §P3, user policy 2026-07-30: Remotion/Chromium must never render inside
 * `smartspec-web`'s cgroup — guaranteed OOM). The queued job sits in
 * `workerJobs` awaiting a Lane B (worker-app) claim; the caller
 * (`reconcileStagedRemotionFinalRender`) reports a queued-TTL timeout as an
 * error; it never switches to another renderer.
 *
 * Every text value burned into the video (subtitle text, dialogue) is a
 * FACT already approved by a human checkpoint upstream — this module never
 * calls an LLM and never rewrites/paraphrases anything (skill-first rule,
 * `memory/feedback_skill_first_authoring.md`: TS computes facts only).
 */
import { bRollEffectSchema, resolveBRollEffect, type BRollLayout } from "../../shared/marketplaceAutoReview/bRoll";
type RenderBRoll = Omit<BRollLayout, "videoId"> & { url: string; image?: boolean; durationSec?: number };
import { effectiveStoryAnimations } from "./marketplaceStoryOverlayPlanning";
import { planHybridShots } from "./marketplaceAutoReviewHybridShotPlanner";
import { createHash } from "crypto";
import { mkdtempSync } from "fs";
import fsp from "fs/promises";
import os from "os";
import path from "path";

import {
  downloadClipToFile,
  inferDownloadExtension,
  probeDurationSeconds,
} from "./verticalDramaEpisodeVideoAssembly";
import { resolveExternalMediaReferenceUrls } from "./mediaGenerationService";
import {
  queueRemotionRenderVideoJob,
  type QueueRemotionRenderVideoJobInput,
} from "./workerSchedulerService";
import {
  REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_SILENCE_TRIM_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_BROLL_EFFECT_CONTRACT_VERSION,
  REMOTION_RENDER_VIDEO_RENDERER_POLICY_VERSION,
  type RemotionRenderVideoWorkerInput,
} from "../../shared/workerRuntime";
import {
  RemotionTemplateConfigSchema,
  type RemotionLayer,
  type RemotionTemplateConfig,
} from "../../shared/remotion/layerTemplateSchemas";
import type { HyperframesFinalCompositeSubtitlePresetSchema } from "../../shared/hyperframes/runtimeApiSchemas";
import {
  normalizeStagedDialogueTranscript,
  normalizeStagedSpeakerLine,
} from "../../shared/marketplaceAutoReview/stagedDialogue";
import {
  marketplaceStoryAnimationSettingSchema,
  type MarketplaceStoryAnimationSettingData,
} from "../../shared/marketplaceAutoReview/storyAnimation";
import { z } from "zod";

export class StagedRemotionRenderError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "StagedRemotionRenderError";
    this.code = code;
  }
}

/** Frozen `RemotionTemplateConfigSchema` cap (`shared/remotion/layerTemplateSchemas.ts`,
 *  `MAX_LAYERS`). Staged runs cap at 30 shots, so this is a defensive guard,
 *  not a real limit any staged run should ever hit (one video layer per
 *  clip + at most one audio layer). */
const MAX_STAGED_REMOTION_LAYERS = 40;
const MAX_STAGED_PRODUCT_VIDEO_OVERLAY_SECONDS = 10;

const MIN_CUE_DURATION_SEC = 0.6;
const MAX_CUE_DURATION_SEC = 3.8;
const DEFAULT_MAX_SUBTITLE_CHARS = 48;

export type StagedSubtitlePresetId = z.infer<
  typeof HyperframesFinalCompositeSubtitlePresetSchema
>;

/* -------------------------------------------------------------------------- */
/* Caption chunking (adapted from shared/hyperframes/subtitleCues.ts)         */
/* -------------------------------------------------------------------------- */

function cleanCueText(value: unknown): string {
  return String(value ?? "")
    .replace(/\[[^\]]*(?:music|เสียง|silence|blank|noise)[^\]]*\]/gi, " ")
    .replace(/[♪♫]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function roundCueSecond(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Splits a single line of dialogue text into readable, chunked subtitle
 *  segments (max ~48 chars each) — same sentence-first, then word-wrap,
 *  then hard-char-wrap strategy as
 *  `splitSubtitleTextIntoReadableChunks` in `subtitleCues.ts` (not exported
 *  there, so mirrored here rather than imported). */
function splitIntoReadableChunks(
  text: string,
  maxChars = DEFAULT_MAX_SUBTITLE_CHARS,
): string[] {
  const clean = cleanCueText(text);
  if (!clean) return [];

  const sentenceParts = clean
    .split(/(?<=[.!?。！？])\s+|\s*[|/]\s*/g)
    .map(part => cleanCueText(part))
    .filter(Boolean);
  const sourceParts = sentenceParts.length > 0 ? sentenceParts : [clean];
  const chunks: string[] = [];

  for (const part of sourceParts) {
    if (Array.from(part).length <= maxChars) {
      chunks.push(part);
      continue;
    }
    const words = part.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      let current = "";
      for (const word of words) {
        const next = current ? `${current} ${word}` : word;
        if (Array.from(next).length > maxChars && current) {
          chunks.push(current);
          current = word;
        } else {
          current = next;
        }
      }
      if (current) chunks.push(current);
      continue;
    }
    const chars = Array.from(part);
    for (let index = 0; index < chars.length; index += maxChars) {
      chunks.push(chars.slice(index, index + maxChars).join(""));
    }
  }

  return chunks.map(chunk => cleanCueText(chunk)).filter(Boolean);
}

export interface StagedCaptionShotInput {
  shotId: number;
  /** Approved dialogue text, verbatim. Already speaker-prefixed
   *  (`"Name: line"`, newline-separated) for two-person shots when sourced
   *  from `plan.shots[].dialogue` / `finalAssembly.shots[].dialogue`. */
  dialogue: string;
  /** Optional explicit turn breakdown — when present, takes priority over
   *  splitting `dialogue` on newlines (each turn becomes its own
   *  `"speakerName: line"` segment, chunked independently). */
  dialogueTurns?: { speakerName: string; line: string }[];
}

export interface StagedCaptionLine {
  startSec: number;
  endSec: number;
  text: string;
}

/**
 * Converts each shot's approved dialogue into absolute-timeline caption
 * cues, offset by the REAL (ffprobe'd) cumulative clip durations — never
 * scene-relative. Pure and deterministic: same input always produces the
 * same output. Text is the approved dialogue verbatim (facts) — no
 * rewriting, no LLM call.
 */
export function buildStagedCaptionLines(input: {
  shots: StagedCaptionShotInput[];
  clipDurationsSec: number[];
}): StagedCaptionLine[] {
  const lines: StagedCaptionLine[] = [];
  const count = Math.min(input.shots.length, input.clipDurationsSec.length);
  let shotStart = 0;

  for (let shotIndex = 0; shotIndex < count; shotIndex++) {
    const shot = input.shots[shotIndex];
    const durationSec = Math.max(0.1, input.clipDurationsSec[shotIndex]);
    const shotEnd = shotStart + durationSec;

    const segments: string[] =
      shot.dialogueTurns && shot.dialogueTurns.length > 0
        ? shot.dialogueTurns.map(
            turn =>
              `${turn.speakerName}: ${normalizeStagedSpeakerLine(turn.speakerName, turn.line)}`
          )
        : normalizeStagedDialogueTranscript(String(shot.dialogue ?? ""))
            .split(/\n+/)
            .map(part => part.trim())
            .filter(Boolean);
    const nonEmptySegments = segments.length > 0 ? segments : [shot.dialogue ?? ""];

    const chunkedBySegment = nonEmptySegments.map(segment =>
      splitIntoReadableChunks(segment),
    );
    const segmentCharWeights = chunkedBySegment.map(chunks =>
      chunks.reduce((sum, chunk) => sum + Math.max(1, Array.from(chunk).length), 0),
    );
    const totalChars = segmentCharWeights.reduce((sum, weight) => sum + weight, 0) || 1;

    let segmentCursor = shotStart;
    for (let segmentIndex = 0; segmentIndex < chunkedBySegment.length; segmentIndex++) {
      const chunks = chunkedBySegment[segmentIndex];
      if (chunks.length === 0) continue;
      const isLastSegment = segmentIndex === chunkedBySegment.length - 1;
      const segmentDuration = durationSec * (segmentCharWeights[segmentIndex] / totalChars);
      const segmentEnd = isLastSegment
        ? shotEnd
        : Math.min(shotEnd, segmentCursor + segmentDuration);

      const chunkTotalChars = chunks.reduce(
        (sum, chunk) => sum + Math.max(1, Array.from(chunk).length),
        0,
      );
      let chunkCursor = segmentCursor;
      chunks.forEach((chunk, chunkIndex) => {
        const isLastChunk = chunkIndex === chunks.length - 1;
        const weight = Math.max(1, Array.from(chunk).length) / chunkTotalChars;
        const proposedDuration = isLastChunk
          ? segmentEnd - chunkCursor
          : (segmentEnd - segmentCursor) * weight;
        const chunkDuration = Math.min(
          MAX_CUE_DURATION_SEC,
          Math.max(MIN_CUE_DURATION_SEC, proposedDuration),
        );
        const start = roundCueSecond(chunkCursor);
        const end = roundCueSecond(
          Math.min(shotEnd, isLastChunk ? segmentEnd : chunkCursor + chunkDuration),
        );
        if (end > start) {
          lines.push({ startSec: start, endSec: Math.min(end, shotEnd), text: chunk });
        }
        chunkCursor = Math.max(chunkCursor, end);
      });
      segmentCursor = Math.max(segmentCursor, segmentEnd);
    }

    shotStart = shotEnd;
  }

  // Defensive non-overlap pass — clamps any cue that starts before the
  // previous cue ended (should not normally trigger given the per-shot
  // cursor math above, but guarantees the invariant regardless).
  for (let index = 1; index < lines.length; index++) {
    if (lines[index].startSec < lines[index - 1].endSec) {
      lines[index].startSec = lines[index - 1].endSec;
    }
    if (lines[index].endSec <= lines[index].startSec) {
      lines[index].endSec = roundCueSecond(lines[index].startSec + MIN_CUE_DURATION_SEC);
    }
  }

  return lines.filter(line => line.endSec > line.startSec);
}

/**
 * User-configurable settings for the Remotion final render.
 *
 * Deliberately stored on `stagedPipeline.finalRenderSettings` — OUTSIDE the
 * `finalAssembly` object — because `finalAssembly` is covered by
 * `buildStagedFinalAssemblyHash` and its checkpoint is auto-approved and then
 * CONSUMED by the advance pass. Once consumed the checkpoint is no longer
 * editable, so folding render settings into it would make them uneditable
 * exactly when the user wants to adjust them (after every clip is done, right
 * before pressing render). Keeping them separate also means changing a
 * subtitle preset can never invalidate an approved assembly hash.
 */
/**
 * The nine screen anchors an overlay can be pinned to. Shared by text and
 * image so the picker reads the same for both.
 */
export const STAGED_OVERLAY_ANCHORS = [
  "top_left",
  "top_center",
  "top_right",
  "middle_left",
  "middle_center",
  "middle_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
] as const;

export type StagedOverlayAnchor = (typeof STAGED_OVERLAY_ANCHORS)[number];

/**
 * Text overlays originally only offered `top`/`center`/`bottom`. Runs saved
 * under that vocabulary must keep rendering in the same place, so map the old
 * three onto their full-width equivalents instead of silently falling back to
 * the default anchor.
 */
export function normalizeStagedOverlayAnchor(
  value: unknown,
  defaultForMissingValue: StagedOverlayAnchor
): StagedOverlayAnchor {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return defaultForMissingValue;
  if ((STAGED_OVERLAY_ANCHORS as readonly string[]).includes(raw)) {
    return raw as StagedOverlayAnchor;
  }
  if (raw === "top") return "top_center";
  if (raw === "center") return "middle_center";
  if (raw === "bottom") return "bottom_center";
  throw new Error(`STAGED_RENDER_OVERLAY_ANCHOR_INVALID:${raw}`);
}

export interface StagedFinalRenderSettings {
  subtitlePresetId: string;
  /** Remove sustained silent intervals from synchronized audio and video. */
  silenceTrimEnabled: boolean;
  /** Detect and blur visible linear product barcodes in the final video. */
  barcodeBlurEnabled: boolean;
  /**
   * Burn the "this was made with AI" disclosure into the video.
   *
   * DEFAULT OFF, deliberately. `visualWarningPlan.required` is set by
   * `resolvedAudioStrategy === "native_video_audio"` alone — the ad-policy
   * rule pack itself reports `categoryRisk: "low"` with an EMPTY
   * `requiredWarningRefs`, so this is a self-imposed disclosure, not a legal
   * or platform mandate. TikTok/Reels already carry their own AI labels, and
   * a burned-in caption can never be removed from the master afterwards, so
   * the choice belongs to the user rather than to a hardcoded default.
   */
  aiDisclosureEnabled: boolean;
  overlayText: {
    content: string;
    position: StagedOverlayAnchor;
    fontSizePx: number;
    color: string;
    fontWeight: "normal" | "bold";
    opacity: number;
  } | null;
  overlayImage: {
    url: string;
    position: StagedOverlayAnchor;
    widthPercent: number;
    opacity: number;
    /** `contain` letterboxes inside the box (never crops — right for logos);
     *  `cover` fills the box and crops the overflow (right for badges/frames). */
    fit: "contain" | "cover";
  } | null;
  productVideoOverlays?: BRollLayout[];
  /** Per-shot story-animation layer choices. Empty entries keep the planner's
   *  existing automatic decision for that shot. */
  storyAnimations?: StagedStoryAnimationSetting[];
}

export type StagedStoryAnimationSetting = MarketplaceStoryAnimationSettingData;

export const STAGED_FINAL_RENDER_SETTINGS_DEFAULTS: StagedFinalRenderSettings = {
  subtitlePresetId: "no_subtitle_style",
  silenceTrimEnabled: true,
  barcodeBlurEnabled: true,
  aiDisclosureEnabled: false,
  overlayText: null,
  overlayImage: null,
  productVideoOverlays: [],
  storyAnimations: [],
};

function normalizeStagedStoryAnimations(value: unknown): StagedStoryAnimationSetting[] {
  if (!Array.isArray(value)) return [];
  const byShotId = new Map<number, StagedStoryAnimationSetting>();
  for (const item of value) {
    const shotId = Number(item?.shotId);
    if (!Number.isSafeInteger(shotId) || shotId < 1 || typeof item?.enabled !== "boolean") {
      continue;
    }
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 42) : "";
    const normalized = marketplaceStoryAnimationSettingSchema.safeParse({
      shotId,
      enabled: item.enabled && Boolean(text || item.templateId),
      text,
      ...(typeof item.instruction === "string" ? { instruction: item.instruction.slice(0, 1200) } : {}),
      ...(typeof item.templateId === "string" ? { templateId: item.templateId } : {}),
      ...(item.templateParams && typeof item.templateParams === "object" && !Array.isArray(item.templateParams)
        ? { templateParams: item.templateParams }
        : {}),
      ...(item.previewConfig && typeof item.previewConfig === "object" && !Array.isArray(item.previewConfig)
        ? { previewConfig: item.previewConfig }
        : {}),
      ...(item.layout && typeof item.layout === "object" && !Array.isArray(item.layout)
        ? { layout: item.layout }
        : {}),
      ...(item.motion && typeof item.motion === "object" ? { motion: item.motion } : {}),
      ...(typeof item.skillSlug === "string" ? { skillSlug: item.skillSlug.slice(0, 100) } : {}),
    });
    if (normalized.success) byShotId.set(shotId, normalized.data);
  }
  return [...byShotId.values()].sort((left, right) => left.shotId - right.shotId);
}

export function readStagedFinalRenderSettings(
  metadata: unknown,
  options?: { overridesOnly?: boolean; includeSuggestions?: boolean }
): StagedFinalRenderSettings {
  const settings = readStoredRenderSettings(metadata);
  if (options?.overridesOnly || (!options?.includeSuggestions && (metadata as { hybridShotPlanning?: boolean } | null)?.hybridShotPlanning !== true)) return settings;
  return { ...settings, storyAnimations: effectiveStoryAnimations(metadata, settings.storyAnimations ?? []) };
}

function readStoredRenderSettings(metadata: unknown): StagedFinalRenderSettings {
  const stored = (metadata as any)?.stagedPipeline?.finalRenderSettings;
  if (!stored || typeof stored !== "object") {
    // Pre-existing runs (and runs that never opened the render panel) fall
    // back to whatever `finalAssembly.subtitlePresetId` already held, so this
    // is additive rather than a behavior change for them.
    const legacyPreset = (metadata as any)?.stagedPipeline?.finalAssembly
      ?.subtitlePresetId;
    return {
      ...STAGED_FINAL_RENDER_SETTINGS_DEFAULTS,
      subtitlePresetId:
        typeof legacyPreset === "string" && legacyPreset
          ? legacyPreset
          : STAGED_FINAL_RENDER_SETTINGS_DEFAULTS.subtitlePresetId,
    };
  }
  return {
    subtitlePresetId:
      typeof stored.subtitlePresetId === "string" && stored.subtitlePresetId
        ? stored.subtitlePresetId
        : STAGED_FINAL_RENDER_SETTINGS_DEFAULTS.subtitlePresetId,
    silenceTrimEnabled:
      typeof stored.silenceTrimEnabled === "boolean"
        ? stored.silenceTrimEnabled
        : STAGED_FINAL_RENDER_SETTINGS_DEFAULTS.silenceTrimEnabled,
    barcodeBlurEnabled:
      typeof stored.barcodeBlurEnabled === "boolean"
        ? stored.barcodeBlurEnabled
        : STAGED_FINAL_RENDER_SETTINGS_DEFAULTS.barcodeBlurEnabled,
    aiDisclosureEnabled: stored.aiDisclosureEnabled === true,
    overlayText:
      stored.overlayText && typeof stored.overlayText.content === "string"
        ? {
            content: stored.overlayText.content,
            position: normalizeStagedOverlayAnchor(
              stored.overlayText.position,
              "top_center"
            ),
            fontSizePx: Number(stored.overlayText.fontSizePx) || 56,
            color:
              typeof stored.overlayText.color === "string" &&
              stored.overlayText.color.trim()
                ? stored.overlayText.color
                : "#ffffff",
            fontWeight:
              stored.overlayText.fontWeight === "normal" ? "normal" : "bold",
            opacity: Number.isFinite(Number(stored.overlayText.opacity))
              ? Number(stored.overlayText.opacity)
              : 1,
          }
        : null,
    overlayImage:
      stored.overlayImage && typeof stored.overlayImage.url === "string"
        ? {
            url: stored.overlayImage.url,
            position: normalizeStagedOverlayAnchor(
              stored.overlayImage.position,
              "bottom_right"
            ),
            widthPercent: Number(stored.overlayImage.widthPercent) || 22,
            opacity: Number.isFinite(Number(stored.overlayImage.opacity))
              ? Number(stored.overlayImage.opacity)
              : 1,
            fit: stored.overlayImage.fit === "cover" ? "cover" : "contain",
          }
        : null,
    productVideoOverlays: Array.isArray(stored.productVideoOverlays)
      ? stored.productVideoOverlays.flatMap((item: any) => {
          const shotId = Number(item?.shotId);
          const videoId = typeof item?.videoId === "string" ? item.videoId.trim() : "";
          const xPercent = Number(item?.xPercent);
          const yPercent = Number(item?.yPercent);
          const widthPercent = Number(item?.widthPercent);
          const heightPercent = Number(item?.heightPercent);
          if (!Number.isInteger(shotId) || shotId < 1 || !videoId ||
              ![xPercent, yPercent, widthPercent, heightPercent].every(Number.isFinite) ||
              xPercent < 0 || yPercent < 0 || widthPercent < 1 || heightPercent < 1 ||
              xPercent + widthPercent > 100 || yPercent + heightPercent > 100) return [];
          const effect = bRollEffectSchema.safeParse(item.effect).data;
          return [{ shotId, videoId, xPercent, yPercent, widthPercent, heightPercent, ...(effect ? { effect } : {}) }];
        })
      : [],
    storyAnimations: normalizeStagedStoryAnimations(stored.storyAnimations),
  };
}

/* -------------------------------------------------------------------------- */
/* Remotion template assembly                                                 */
/* -------------------------------------------------------------------------- */

export interface StagedRemotionClipInput {
  url: string;
  durationSec: number;
  shotId?: number;
  type?: "video" | "image";
  fallbackShotId?: number;
}

/**
 * User-configured overlays burned into the composition by Remotion itself
 * (as real layers), NOT by the `ass_burn` subtitle post-pass — subtitles stay
 * on their own `captionLines` + `captionPresetId` path so the two features
 * can be enabled independently.
 */
export interface StagedRemotionOverlayTextInput {
  content: string;
  position?: StagedOverlayAnchor | "top" | "center" | "bottom";
  fontSizePx?: number;
  color?: string;
  fontWeight?: "normal" | "bold";
  opacity?: number;
}

export interface StagedRemotionOverlayImageInput {
  url: string;
  position?: StagedOverlayAnchor | string;
  /** Width as a percentage of the composition width. */
  widthPercent?: number;
  opacity?: number;
  fit?: "contain" | "cover";
}

/** Safe-area inset (percent) so an overlay never touches the frame edge. */
const STAGED_OVERLAY_MARGIN_PERCENT = 4;
/** Height of the band a text overlay occupies, as a percent of frame height. */
const STAGED_OVERLAY_TEXT_BAND_HEIGHT_PERCENT = 14;
/** Width of the band a text overlay occupies when pinned left or right; a
 *  horizontally-centred text overlay spans the full safe area instead. */
const STAGED_OVERLAY_TEXT_SIDE_WIDTH_PERCENT = 46;

function stagedAnchorRow(
  anchor: StagedOverlayAnchor
): "top" | "middle" | "bottom" {
  if (anchor.startsWith("top")) return "top";
  if (anchor.startsWith("bottom")) return "bottom";
  return "middle";
}

function stagedAnchorColumn(
  anchor: StagedOverlayAnchor
): "left" | "center" | "right" {
  if (anchor.endsWith("left")) return "left";
  if (anchor.endsWith("right")) return "right";
  return "center";
}

/** Places a `widthPercent` x `heightPercent` box at `anchor`, inset by the
 *  safe-area margin. Pure geometry — identical maths for text and image. */
function stagedOverlayBox(
  anchor: StagedOverlayAnchor,
  widthPercent: number,
  heightPercent: number
): { x: number; y: number } {
  const margin = STAGED_OVERLAY_MARGIN_PERCENT;
  const column = stagedAnchorColumn(anchor);
  const row = stagedAnchorRow(anchor);
  const x =
    column === "left"
      ? margin
      : column === "right"
        ? 100 - widthPercent - margin
        : (100 - widthPercent) / 2;
  const y =
    row === "top"
      ? margin
      : row === "bottom"
        ? 100 - heightPercent - margin
        : (100 - heightPercent) / 2;
  return { x: Math.max(0, x), y: Math.max(0, y) };
}

export function buildStagedRemotionTemplate(input: {
  clips: StagedRemotionClipInput[];
  width?: number;
  height?: number;
  fps?: number;
  templateId?: string;
  /** Optional single full-timeline audio track (e.g. the staged pipeline's
   *  separate TTS voiceover artifact) — omitted entirely for
   *  `native_video_audio` runs, where every clip carries its own audio. */
  audio?: { url: string } | null;
  overlayText?: StagedRemotionOverlayTextInput | null;
  overlayImage?: StagedRemotionOverlayImageInput | null;
  /** Verbatim `visualWarningPlan.exactText`; pinned to the bottom safe area
   *  for the whole timeline (the plan's `minDurationSeconds` floor is a
   *  minimum, and a persistent disclosure trivially satisfies it). */
  aiDisclosureText?: string | null;
  productVideoOverlays?: RenderBRoll[];
}): { template: RemotionTemplateConfig; durationInFrames: number } {
  const width = input.width ?? 1080;
  const height = input.height ?? 1920;
  const fps = input.fps ?? 30;
  const overlayText =
    input.overlayText && input.overlayText.content.trim()
      ? input.overlayText
      : null;
  const overlayImage =
    input.overlayImage && input.overlayImage.url.trim() ? input.overlayImage : null;
  // Overlays are real layers, so they consume the SAME budget the audio track
  // already reserves from. Counting them here (rather than after the clip
  // loop) keeps the error message accurate and stops a 9-clip run from
  // failing later inside `RemotionTemplateConfigSchema.parse` with a much
  // less actionable message.
  const aiDisclosureText =
    typeof input.aiDisclosureText === "string" && input.aiDisclosureText.trim()
      ? input.aiDisclosureText.trim()
      : null;
  const productVideoOverlays = input.productVideoOverlays ?? [];
  const reservedLayers =
    (input.audio ? 1 : 0) +
    (overlayText ? 1 : 0) +
    (overlayImage ? 1 : 0) +
    (aiDisclosureText ? 1 : 0) + productVideoOverlays.length;
  const layerBudget = MAX_STAGED_REMOTION_LAYERS - reservedLayers;
  if (input.clips.length > layerBudget) {
    throw new StagedRemotionRenderError(
      "too_many_clips",
      `Staged final render has ${input.clips.length} clips, exceeding the ${layerBudget}-layer budget ` +
        `(RemotionTemplateConfigSchema caps layers at ${MAX_STAGED_REMOTION_LAYERS}${reservedLayers > 0 ? `, minus ${reservedLayers} reserved for audio/overlay layers` : ""})`,
    );
  }

  const layers: RemotionLayer[] = [];
  let cursorFrame = 0;
  const clipFrameRanges = new Map<number, { startFrame: number; durationFrames: number }>();
  for (const clip of input.clips) {
    const durationFrames = Math.max(1, Math.round(clip.durationSec * fps));
    if (Number.isInteger(clip.shotId ?? clip.fallbackShotId)) clipFrameRanges.set((clip.shotId ?? clip.fallbackShotId)!, { startFrame: cursorFrame, durationFrames });
    if (clip.type === "image") {
      layers.push({
        id: `fallback-image-${clip.fallbackShotId ?? layers.length + 1}`,
        type: "image",
        startFrame: cursorFrame,
        durationFrames,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotationDeg: 0,
        opacity: 1,
        zIndex: 0,
        src: clip.url,
        fit: "cover",
      });
    } else {
      layers.push({
        id: `clip-${layers.length + 1}`,
        type: "video",
        startFrame: cursorFrame,
        durationFrames,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotationDeg: 0,
        opacity: 1,
        zIndex: 0,
        src: clip.url,
        trimStartSec: 0,
        volume: 1,
        muted: false,
      });
    }
    cursorFrame += durationFrames;
  }
  const durationInFrames = Math.max(1, cursorFrame);

  for (const overlay of productVideoOverlays) {
    const clip = clipFrameRanges.get(overlay.shotId);
    if (!clip) continue;
    const effect = resolveBRollEffect(overlay, !!overlay.image);
    const common = {
      id: `product-video-${overlay.shotId}`,
      startFrame: clip.startFrame,
      durationFrames: Math.min(clip.durationFrames, Math.max(1, Math.round(
        Math.min(overlay.durationSec ?? Infinity, MAX_STAGED_PRODUCT_VIDEO_OVERLAY_SECONDS) * fps
      ))),
      x: overlay.xPercent, y: overlay.yPercent,
      width: overlay.widthPercent, height: overlay.heightPercent,
      rotationDeg: 0, opacity: 1, zIndex: overlay.effect ? 1 : 20, src: overlay.url,
      ...(effect !== "none" ? { bRollEffect: effect } : {}),
    };
    layers.push(overlay.image
      ? { ...common, type: "image", fit: "contain" }
      : { ...common, type: "video", trimStartSec: 0, volume: 0, muted: true });
  }

  if (input.audio) {
    layers.push({
      id: "audio-track",
      type: "audio",
      startFrame: 0,
      durationFrames: durationInFrames,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 0,
      src: input.audio.url,
      trimStartSec: 0,
      volume: 1,
      loop: false,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }

  // Overlays sit above every clip for the whole timeline. zIndex 10/11 keeps
  // them clear of the clip layers (all zIndex 0) without depending on array
  // order, and the image goes on top of the text so a logo/badge is never
  // hidden behind a long caption line.
  if (overlayImage) {
    const anchor = normalizeStagedOverlayAnchor(
      overlayImage.position,
      "bottom_right"
    );
    const boxWidth = Math.min(60, Math.max(5, overlayImage.widthPercent ?? 22));
    // Percent units are relative to DIFFERENT axes, so a box that should read
    // as square needs the width:height ratio applied — on a 1080x1920 canvas
    // a 22%-wide box is 22% of 1080px, which is only ~12.4% of 1920px tall.
    const boxHeight = boxWidth * (width / height);
    const box = stagedOverlayBox(anchor, boxWidth, boxHeight);
    layers.push({
      id: "overlay-image",
      type: "image",
      startFrame: 0,
      durationFrames: durationInFrames,
      x: box.x,
      y: box.y,
      width: boxWidth,
      height: boxHeight,
      rotationDeg: 0,
      opacity: Math.min(1, Math.max(0.05, overlayImage.opacity ?? 1)),
      zIndex: 11,
      src: overlayImage.url,
      fit: overlayImage.fit === "cover" ? "cover" : "contain",
    });
  }

  if (overlayText) {
    const anchor = normalizeStagedOverlayAnchor(
      overlayText.position,
      "top_center"
    );
    const column = stagedAnchorColumn(anchor);
    // A left/right-pinned caption gets a half-width band so it actually sits
    // on that side; a centred one spans the full safe area.
    const boxWidth =
      column === "center"
        ? 100 - STAGED_OVERLAY_MARGIN_PERCENT * 2
        : STAGED_OVERLAY_TEXT_SIDE_WIDTH_PERCENT;
    const box = stagedOverlayBox(
      anchor,
      boxWidth,
      STAGED_OVERLAY_TEXT_BAND_HEIGHT_PERCENT
    );
    layers.push({
      id: "overlay-text",
      type: "text",
      startFrame: 0,
      durationFrames: durationInFrames,
      x: box.x,
      y: box.y,
      width: boxWidth,
      height: STAGED_OVERLAY_TEXT_BAND_HEIGHT_PERCENT,
      rotationDeg: 0,
      opacity: Math.min(1, Math.max(0.05, overlayText.opacity ?? 1)),
      zIndex: 10,
      content: overlayText.content.trim().slice(0, 2000),
      fontFamily: "Inter",
      fontSizePx: Math.min(200, Math.max(12, overlayText.fontSizePx ?? 56)),
      color: overlayText.color?.trim() || "#ffffff",
      // Text hugs the side it is pinned to; centred anchors stay centred.
      textAlign: column === "center" ? "center" : column,
      fontWeight: overlayText.fontWeight ?? "bold",
    });
  }

  // Compliance disclosure. Pinned bottom-centre in the safe area, above every
  // other layer (zIndex 12) so a user overlay can never cover it, and sized
  // conservatively so it stays legible without dominating the frame.
  if (aiDisclosureText) {
    const disclosureBand = 8;
    const disclosureWidth = 100 - STAGED_OVERLAY_MARGIN_PERCENT * 2;
    const box = stagedOverlayBox("bottom_center", disclosureWidth, disclosureBand);
    layers.push({
      id: "ai-disclosure",
      type: "text",
      startFrame: 0,
      durationFrames: durationInFrames,
      x: box.x,
      y: box.y,
      width: disclosureWidth,
      height: disclosureBand,
      rotationDeg: 0,
      opacity: 1,
      zIndex: 12,
      content: aiDisclosureText.slice(0, 2000),
      fontFamily: "Inter",
      fontSizePx: 34,
      color: "#ffffff",
      textAlign: "center",
      fontWeight: "bold",
    });
  }

  const template = RemotionTemplateConfigSchema.parse({
    id: input.templateId ?? "staged-marketplace-final-render",
    name: "Staged Marketplace Auto Review — Final Render",
    width,
    height,
    fps,
    durationInFrames,
    layers,
  });

  return { template, durationInFrames };
}

/* -------------------------------------------------------------------------- */
/* Clip staging (download + ffprobe, mirrors verticalDramaEpisodeVideoAssembly) */
/* -------------------------------------------------------------------------- */

export interface StagedClipProbeResult {
  durationSec: number;
  sha256: string;
}

function resolveStagedFinalRenderAssetUrl(
  value: string,
  publicUrl: string | null | undefined,
): string {
  let resolved: URL;
  try {
    resolved = publicUrl?.trim()
      ? new URL(value, publicUrl.trim())
      : new URL(value);
  } catch {
    throw new StagedRemotionRenderError(
      "asset_url_invalid",
      "Final render assets must use absolute URLs or have a valid public base URL",
    );
  }
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new StagedRemotionRenderError(
      "asset_url_invalid",
      "Final render assets must use HTTP or HTTPS URLs",
    );
  }
  return resolved.href;
}

type StagedWorkerAssetUrlResolver = NonNullable<
  StagedRemotionRenderDeps["resolveWorkerAssetUrls"]
>;

async function resolveStagedWorkerAssetUrls(
  urls: string[],
  input: SubmitStagedRemotionFinalRenderInput,
  resolver: StagedWorkerAssetUrlResolver,
): Promise<string[]> {
  const requestedByUserId = Number(input.requestedByUserId);
  const viewer = Number.isSafeInteger(requestedByUserId) && requestedByUserId > 0
    ? { userId: requestedByUserId, tenantId: input.tenantId }
    : undefined;
  try {
    const resolved = await resolver(urls, viewer, input.publicUrl);
    if (
      !resolved ||
      resolved.length !== urls.length ||
      resolved.some(url => {
        if (typeof url !== "string" || !url.trim()) return true;
        try {
          const parsed = new URL(url);
          return parsed.protocol !== "https:" && parsed.protocol !== "http:";
        } catch {
          return true;
        }
      })
    ) {
      throw new Error("resolver returned an incomplete or invalid asset list");
    }
    return resolved;
  } catch {
    throw new StagedRemotionRenderError(
      "asset_url_resolution_failed",
      "Could not create worker-accessible URLs for the approved render assets",
    );
  }
}

async function defaultStageClip(
  url: string,
  publicUrl: string | null | undefined,
): Promise<StagedClipProbeResult> {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "smartspec-staged-remotion-"));
  try {
    const dest = path.join(workspace, `clip${inferDownloadExtension(url, ".mp4")}`);
    try {
      await downloadClipToFile(url, dest, publicUrl ?? "");
      const [durationSec, bytes] = await Promise.all([
        probeDurationSeconds(dest),
        fsp.readFile(dest),
      ]);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0) {
        throw new StagedRemotionRenderError(
          "clip_duration_unavailable",
          `Unable to read a valid duration for staged clip ${url}`,
        );
      }
      return { durationSec, sha256 };
    } catch (error) {
      if (error instanceof StagedRemotionRenderError) throw error;
      throw new StagedRemotionRenderError(
        "clip_staging_failed",
        `Unable to stage clip ${url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  } finally {
    await fsp.rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface StagedAudioProbeResult {
  sha256: string;
}

export interface StagedImageProbeResult {
  sha256: string;
}

/**
 * Stages the run's dialogue-audio mix the SAME way video clips are staged —
 * downloads it and hashes the real bytes — so the asset-manifest checksum
 * the worker's `defaultStageRemotionRenderVideoAssets` verifies matches
 * what it actually fetches. It throws on any download failure so the caller
 * cannot submit a render with an incomplete audio layer.
 */
async function defaultStageAudio(
  url: string,
  publicUrl: string | null | undefined,
): Promise<StagedAudioProbeResult> {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "smartspec-staged-remotion-audio-"));
  try {
    const dest = path.join(workspace, `audio${inferDownloadExtension(url, ".mp3")}`);
    await downloadClipToFile(url, dest, publicUrl ?? "");
    const bytes = await fsp.readFile(dest);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { sha256 };
  } finally {
    await fsp.rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function defaultStageImage(
  url: string,
  publicUrl: string | null | undefined,
): Promise<StagedImageProbeResult> {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "smartspec-staged-remotion-image-"));
  try {
    const dest = path.join(workspace, `image${inferDownloadExtension(url, ".png")}`);
    await downloadClipToFile(url, dest, publicUrl ?? "");
    const bytes = await fsp.readFile(dest);
    return { sha256: createHash("sha256").update(bytes).digest("hex") };
  } finally {
    await fsp.rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

/* -------------------------------------------------------------------------- */
/* Orchestrator                                                               */
/* -------------------------------------------------------------------------- */

export interface StagedRemotionRenderShotInput {
  insert?: ReturnType<typeof import("./marketplaceAutoReviewHybridInsert").approvedInsertSource>;
  storyBeat?: string;
  visualIntent?: string;
  shotId: number;
  dialogue: string;
  dialogueTurns?: { speakerName: string; line: string }[];
  durationSeconds?: number;
}

export interface SubmitStagedRemotionFinalRenderInput {
  /** One completed master, with shot windows from the original editor timeline. */
  completedMaster?: boolean;
  hybridShotPlanning?: boolean;
  hybridSilent?: boolean;
  runId: string;
  tenantId: string;
  planRevision: number;
  /** Monotonically increasing attempt for this run/plan render. A failed
   * worker job remains immutable in worker_jobs, so each deliberate retry
   * needs its own queue idempotency identity. */
  renderAttempt?: number;
  requestedByUserId?: number | null;
  isAdminRequester?: boolean;
  /** Ordered 1:1 with `shots` (index `i` is shot `shots[i]`'s approved clip
   *  URL, or empty/undefined if missing). */
  videoClipUrls: (string | null | undefined)[];
  productVideoOverlays?: RenderBRoll[];
  storyAnimations?: StagedStoryAnimationSetting[];
  /** Optional approved still image keyed by shot ID. Used only when that
   * shot's provider video is unavailable; it is rendered as an actual image
   * layer for the approved shot duration, never masqueraded as a video. */
  fallbackImageUrls?: Record<number, string | null | undefined>;
  shots: StagedRemotionRenderShotInput[];
  includeAudio: boolean;
  audioUrl?: string | null;
  subtitlePresetId?: StagedSubtitlePresetId | string | null;
  silenceTrimEnabled?: boolean;
  barcodeBlurEnabled?: boolean;
  /** User-configured burn-in overlays (see `buildStagedRemotionTemplate`). */
  overlayText?: StagedRemotionOverlayTextInput | null;
  overlayImage?: StagedRemotionOverlayImageInput | null;
  /** Exact disclosure text to burn in, or null to omit it entirely. Never
   *  paraphrased — `visualWarningPlan.exactText` is the compliance artefact. */
  aiDisclosureText?: string | null;
  publicUrl?: string | null;
}

export interface StagedRemotionRenderDeps {
  stageClip?: (
    url: string,
    publicUrl: string | null | undefined,
  ) => Promise<StagedClipProbeResult>;
  queueJob?: (
    input: QueueRemotionRenderVideoJobInput,
  ) => ReturnType<typeof queueRemotionRenderVideoJob>;
  stageAudio?: (
    url: string,
    publicUrl: string | null | undefined,
  ) => Promise<StagedAudioProbeResult>;
  stageImage?: (
    url: string,
    publicUrl: string | null | undefined,
  ) => Promise<StagedImageProbeResult>;
  resolveWorkerAssetUrls?: (
    urls: string[],
    viewer: { userId: number; tenantId: string } | undefined,
    publicUrl: string | null | undefined,
  ) => Promise<string[] | undefined>;
}

export interface SubmitStagedRemotionFinalRenderResult {
  hybridPlan?: ReturnType<typeof planHybridShots>["plan"] & { jobId: string; templateHash: string };
  jobId: string;
  created: boolean;
}

/**
 * Builds and enqueues the staged final-render `remotion_render_video`
 * worker job. Throws `StagedRemotionRenderError` (or any error the queue
 * helper throws, e.g. feature-flag-disabled) on any failure. The selected
 * renderer is authoritative; failures remain visible to the caller.
 */
export async function submitStagedRemotionFinalRender(
  input: SubmitStagedRemotionFinalRenderInput,
  deps: StagedRemotionRenderDeps = {},
): Promise<SubmitStagedRemotionFinalRenderResult> {
  const stageClip = deps.stageClip ?? defaultStageClip;
  const queueJob = deps.queueJob ?? queueRemotionRenderVideoJob;
  const stageAudio = deps.stageAudio ?? defaultStageAudio;
  const stageImage = deps.stageImage ?? defaultStageImage;
  const resolveWorkerAssetUrls =
    deps.resolveWorkerAssetUrls ?? resolveExternalMediaReferenceUrls;

  if (input.shots.length === 0) {
    throw new StagedRemotionRenderError(
      "no_clips",
      "No approved video clip URLs available for the staged Remotion final render",
    );
  }
  const sourceShots = input.completedMaster ? input.shots.slice(0, 1) : input.shots;
  const orderedClips = sourceShots.map((shot, index) => {
    const assetUrl = (input.videoClipUrls[index] ?? "").toString().trim();
    if (assetUrl) {
      return {
        shot,
        role: "video" as const,
        url: resolveStagedFinalRenderAssetUrl(assetUrl, input.publicUrl),
      };
    }
    const fallbackImageUrl = (input.fallbackImageUrls?.[shot.shotId] ?? "").toString().trim();
    if (!fallbackImageUrl) {
      throw new StagedRemotionRenderError(
        "clip_url_missing",
        `Approved video clip URL is missing for shot ${shot.shotId}`,
      );
    }
    return {
      shot,
      role: "image" as const,
      url: resolveStagedFinalRenderAssetUrl(fallbackImageUrl, input.publicUrl),
    };
  });

  const staged = await Promise.all(
    orderedClips.map(item => item.role === "video"
      ? stageClip(item.url, input.publicUrl)
      : stageImage(item.url, input.publicUrl)),
  );
  const productOverlayStaged = await Promise.all((input.productVideoOverlays ?? []).map(overlay =>
    overlay.image
      ? stageImage(resolveStagedFinalRenderAssetUrl(overlay.url, input.publicUrl), input.publicUrl)
      : stageClip(resolveStagedFinalRenderAssetUrl(overlay.url, input.publicUrl), input.publicUrl),
  ));
  const clipDurationsSec = orderedClips.map((item, index) => {
    if (item.role === "video") return (staged[index] as StagedClipProbeResult).durationSec;
    const duration = Number(item.shot.durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new StagedRemotionRenderError(
        "fallback_image_duration_missing",
        `Fallback image for shot ${item.shot.shotId} needs an approved positive shot duration`,
      );
    }
    return duration;
  });

  const subtitlePresetId: StagedSubtitlePresetId =
    (input.subtitlePresetId as StagedSubtitlePresetId) || "classic_box";
  const captionsEnabled = subtitlePresetId !== "no_subtitle_style";

  let audioSha256: string | null = null;
  let stagedAudioUrl: string | null = null;
  if (input.includeAudio) {
    const audioAssetUrl = input.audioUrl?.trim();
    if (!audioAssetUrl) {
      throw new StagedRemotionRenderError(
        "audio_url_missing",
        "Audio is enabled but the approved dialogue-audio URL is missing",
      );
    }
    stagedAudioUrl = resolveStagedFinalRenderAssetUrl(
      audioAssetUrl,
      input.publicUrl,
    );
    const stagedAudio = await stageAudio(stagedAudioUrl, input.publicUrl);
    audioSha256 = stagedAudio.sha256;
  }
  const audioIncluded = Boolean(input.includeAudio && stagedAudioUrl && audioSha256);

  const workerAssetUrls = await resolveStagedWorkerAssetUrls(
    [
      ...orderedClips.map(item => item.url),
      ...(input.productVideoOverlays ?? []).map(overlay => resolveStagedFinalRenderAssetUrl(overlay.url, input.publicUrl)),
      ...(audioIncluded ? [stagedAudioUrl!] : []),
    ],
    input,
    resolveWorkerAssetUrls,
  );
  const workerClipUrls = workerAssetUrls.slice(0, orderedClips.length);
  const productVideoWorkerUrls = workerAssetUrls.slice(orderedClips.length, orderedClips.length + (input.productVideoOverlays ?? []).length);
  const workerAudioUrl = audioIncluded
    ? workerAssetUrls[orderedClips.length + (input.productVideoOverlays ?? []).length]
    : null;

  let masterWindows: Array<{ shotId: number; durationSec: number; url: string; type: "video" }> | undefined;
  if (input.completedMaster) {
    const total = input.shots.reduce((sum, shot) => sum + Number(shot.durationSeconds), 0);
    if (!Number.isFinite(total) || Math.abs(total - clipDurationsSec[0]) > 0.25 ||
        input.shots.some(shot => !(Number(shot.durationSeconds) > 0.25)) ||
        input.includeAudio || captionsEnabled || orderedClips[0].role !== "video") {
      throw new StagedRemotionRenderError("master_timeline_mismatch", "Original shot timing is unavailable");
    }
    masterWindows = input.shots.map((shot, index) => ({
      shotId: shot.shotId, type: "video", url: workerClipUrls[0],
      durationSec: Number(shot.durationSeconds) + (index === input.shots.length - 1 ? clipDurationsSec[0] - total : 0),
    }));
  }
  const { template, durationInFrames } = buildStagedRemotionTemplate({
    clips: masterWindows ?? orderedClips.map((item, index) => ({
      url: workerClipUrls[index],
      durationSec: clipDurationsSec[index],
      shotId: item.shot.shotId,
      type: item.role,
      ...(item.role === "image" ? { fallbackShotId: item.shot.shotId } : {}),
    })),
    productVideoOverlays: (input.productVideoOverlays ?? []).map((overlay, index) => ({
      ...overlay,
      durationSec: (productOverlayStaged[index] as StagedClipProbeResult).durationSec,
      url: productVideoWorkerUrls[index],
    })),
    audio: audioIncluded ? { url: workerAudioUrl! } : null,
    overlayText: input.overlayText ?? null,
    overlayImage: input.overlayImage ?? null,
    aiDisclosureText: input.aiDisclosureText ?? null,
  });

  const mixed = input.hybridShotPlanning === true && input.shots.some(shot => shot.insert);
  if (mixed) {
    // An insert occupies its original clip window. Keep exactly one narration source.
    template.id = "staged-hybrid-inserts-v2";
    for (const [index, shot] of input.shots.entries()) {
      const layer = template.layers[index];
      if (layer.type === "video" && (audioIncluded || input.hybridSilent)) {
        layer.volume = 0;
        layer.muted = true;
      }
      if (!shot.insert) continue;
      if (layer.type !== "video" || !input.shots[index - 1] || !input.shots[index + 1] ||
          input.shots[index - 1].insert || input.shots[index + 1].insert) {
        throw new StagedRemotionRenderError("hybrid_insert_continuity", "An insert needs a source clip and a return to live footage.");
      }
      layer.id = `explainer-insert-${shot.shotId}`;
    }
  }
  const explicitAnimations = input.storyAnimations?.some(item => item.enabled && item.templateId);
  const hybrid = input.hybridShotPlanning === true || explicitAnimations
    ? planHybridShots({
        explicitOnly: input.hybridShotPlanning !== true,
        shots: input.shots,
        template,
        revision: input.planRevision,
        hashes: masterWindows?.map(() => staged[0].sha256) ?? staged.map(asset => asset.sha256),
        layerLimit: MAX_STAGED_REMOTION_LAYERS,
        occupied: new Set(input.overlayText || input.overlayImage
          ? input.shots.map(shot => shot.shotId)
          : (input.productVideoOverlays ?? [])
              .filter(item => !item.effect || !input.storyAnimations?.some(setting =>
                setting.shotId === item.shotId && setting.enabled && setting.templateId))
              .map(item => item.shotId)),
        storyAnimations: input.storyAnimations,
      })
    : null;
  if (masterWindows) {
    if (input.storyAnimations?.some(item => item.enabled &&
        !hybrid?.plan.shots.some(shot => shot.shotId === item.shotId && shot.renderMode === "animation_overlay"))) {
      throw new StagedRemotionRenderError("invalid_layers", "Not all selected layers fit this video");
    }
    // Collapse the timing guides into one uninterrupted source. This retains
    // the master audio mix, transitions, captions and original frame sequence.
    template.layers.splice(0, masterWindows.length, { ...template.layers[0], durationFrames: durationInFrames });
  }
  const hasMascot = Boolean(
    hybrid?.plan.shots.some(shot => "mascotPlan" in shot && shot.mascotPlan)
  );
  if (hasMascot && !mixed) template.id = "staged-hybrid-inserts-v2";
  if (hybrid && (mixed || hybrid.layers.length)) {
    template.layers = RemotionTemplateConfigSchema.parse({
      ...template, layers: [...template.layers, ...hybrid.layers],
    }).layers;
  }

  const captionLines = captionsEnabled
    ? buildStagedCaptionLines({
        shots: orderedClips.map(item => ({
          shotId: item.shot.shotId,
          dialogue: item.role === "image" ? "" : item.shot.dialogue,
          dialogueTurns: item.role === "image" ? undefined : item.shot.dialogueTurns,
        })),
        clipDurationsSec,
      })
    : undefined;

  const assetManifestSources = [
    ...orderedClips.map((item, index) => ({
      role: item.role,
      url: workerClipUrls[index],
      sha256: staged[index].sha256,
    })),
    ...(input.productVideoOverlays ?? []).map((overlay, index) => ({
      role: overlay.image ? "image" as const : "video" as const,
      url: productVideoWorkerUrls[index],
      sha256: productOverlayStaged[index].sha256,
    })),
    ...(audioIncluded
      ? [
          {
            role: "audio" as const,
            url: workerAudioUrl!,
            sha256: audioSha256!,
          },
        ]
      : []),
  ];

  const traceId = `staged-final-render:${input.runId}:r${input.planRevision}`;
  const videoProjectId = `mar-final:${input.runId}`;
  const renderAttempt = input.renderAttempt ?? 1;
  if (!Number.isSafeInteger(renderAttempt) || renderAttempt < 1) {
    throw new StagedRemotionRenderError(
      "render_attempt_invalid",
      "Staged final render attempt must be a positive safe integer",
    );
  }
  const attemptTraceId = `${traceId}:a${renderAttempt}`;
  const idempotencyKey =
    `marketplace-staged-remotion-final:${input.runId}:r${input.planRevision}:a${renderAttempt}`;
  const remotionTemplateHash = createHash("sha256").update(JSON.stringify(template)).digest("hex");

  const workerInput: RemotionRenderVideoWorkerInput = {
    kind: "remotion_render_video",
    schemaVersion: 1,
    platformContractVersion: template.layers.some(
      (layer) => (layer.type === "image" || layer.type === "video") && layer.bRollEffect !== undefined,
    )
      ? REMOTION_RENDER_VIDEO_BROLL_EFFECT_CONTRACT_VERSION
      : input.silenceTrimEnabled
        ? REMOTION_RENDER_VIDEO_SILENCE_TRIM_CONTRACT_VERSION
        : REMOTION_RENDER_VIDEO_PLATFORM_CONTRACT_VERSION,
    rendererPolicyVersion: REMOTION_RENDER_VIDEO_RENDERER_POLICY_VERSION,
    videoProjectId,
    projectRevision: Math.max(1, input.planRevision),
    traceId: attemptTraceId,
    renderProfile: {
      profile: "final",
      width: template.width,
      height: template.height,
      fps: template.fps,
      codec: "h264",
      loudnessNormalize: true,
      burnInAssCaptions: captionsEnabled,
    },
    remotionTemplate: template,
    compositionId: "GenericTemplate",
    assetManifest: { sources: assetManifestSources },
    postPasses: [
      "loudnorm",
      ...(captionsEnabled ? (["ass_burn"] as const) : []),
      ...(input.silenceTrimEnabled ? (["silence_trim"] as const) : []),
    ],
    barcodeBlurEnabled: input.barcodeBlurEnabled === true,
    ...(input.silenceTrimEnabled
      ? {
          silenceTrimOptions: {
            thresholdDb: -42,
            minimumSilenceSeconds: 0.8,
            keepPaddingSeconds: 0.15,
          },
        }
      : {}),
    segmentPlan: null,
    remotionTemplateHash,
    durationInFrames,
    ...(captionLines && captionLines.length > 0
      ? { captionLines, captionPresetId: subtitlePresetId }
      : {}),
  };

  const { created, job } = await queueJob({
    ...workerInput,
    idempotencyKey,
    tenantId: input.tenantId,
    requestedByUserId: input.requestedByUserId ?? undefined,
    isAdminRequester: input.isAdminRequester ?? false,
  });

  // No Lane A in-process dispatch here — the job sits `queued` in
  // `workerJobs` for a Lane B worker-app to claim. If it is not claimed within
  // the queued TTL, reconciliation marks it blocked; it does not switch renderers.
  return {
    jobId: job.id, created,
    ...(hybrid ? { hybridPlan: { ...hybrid.plan, jobId: job.id, templateHash: remotionTemplateHash } } : {}),
  };
}
