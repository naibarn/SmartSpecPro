import { createHash } from "crypto";
import type {
  RemotionLayer,
  RemotionTemplateConfig,
} from "../../shared/remotion/layerTemplateSchemas";
import type { StagedRemotionRenderShotInput } from "./marketplaceAutoReviewStagedRemotionRender";
import type { StagedStoryAnimationSetting } from "./marketplaceAutoReviewStagedRemotionRender";
import { buildMarketplaceStoryAnimationLayers } from "./marketplaceAutoReviewStoryAnimationTemplates";
import { applyStoryAnimationLayerLayout } from "../../shared/marketplaceAutoReview/storyAnimationLayout";
import {
  AUTO_REVIEW_MASCOT_VISUAL_LANGUAGE_VERSION,
  buildAutoReviewMascotSvg,
  resolveAutoReviewMascotPlacement,
  resolveAutoReviewMascotVisualLanguage,
} from "./marketplaceAutoReviewVisualLanguage";

// Only fixed artwork goes into SVG. Approved speech stays in the text component.
const flow =
  /ไหลผ่าน|ไหลเวียน|ไหลไป|ไหลเข้า|ไหลออก|ทางเดินน้ำมัน|หมุนเวียน|หล่อลื่น|ส่งผ่าน|\b(flow\w*|circulat\w*|lubricat\w*)\b/i;
const feature =
  /คุณสมบัติ|ส่วนประกอบ|ประกอบด้วย|ทำจาก|ความจุ|ขั้นตอน|\b(capacity|contains|made of|step)\b/i;
const paletteColorNames = [
  "เขียวเข้ม", "เขียวมอส", "กรมท่า", "น้ำตาล", "น้ำเงิน", "งาช้าง", "เบจ", "เขียว", "เทา", "ขาว", "ดำ",
];
const paletteColorPattern = new RegExp(`(?:สี)?(${paletteColorNames.join("|")})`, "giu");
const paletteColorHex: Record<string, string> = {
  "เขียวเข้ม": "#14532d",
  "เขียวมอส": "#65734b",
  "กรมท่า": "#1e3a5f",
  "น้ำตาล": "#8b5e3c",
  "น้ำเงิน": "#2563eb",
  "งาช้าง": "#f2eadb",
  "เบจ": "#c9ad82",
  "เขียว": "#22a06b",
  "เทา": "#7b8490",
  "ขาว": "#f8fafc",
  "ดำ": "#20242b",
};
const keepClear =
  /สีหน้า|อารมณ์|สบตา|ใบหน้า|ชิดขอบบน|ด้านบน|เต็มเฟรม|ถือสินค้า|สาธิตจริง|ทดลองใช้|product close[- ]?up|close[- ]?up|facial|reaction|hands[- ]?on|presenter holds|top of (the )?frame/i;
const performanceSensitive =
  /สีหน้า|อารมณ์|สบตา|ใบหน้า|ชิดขอบบน|ด้านบน|เต็มเฟรม|facial|reaction|top of (the )?frame/i;
const art = {
  diagram:
    '<path d="M45 60H195M90 44L106 60 90 76M143 44L159 60 143 76" stroke="#59e3cf" stroke-width="7" fill="none"/><circle cx="45" cy="60" r="12" fill="#59e3cf"/><circle cx="195" cy="60" r="12" fill="#59e3cf"/>',
  callout:
    '<circle cx="57" cy="60" r="20" fill="#59e3cf"/><path d="M90 60H194" stroke="#59e3cf" stroke-width="6"/>',
};

function extractFeatureCalloutLabel(text: string): string | null {
  const hasEnamel = /อีนาเมล/i.test(text);
  const hasRustProtection = /กันสนิม/i.test(text) && !/(?:ไม่|ไม่ได้|ไม่ค่อย).{0,8}กันสนิม/i.test(text);
  const hasEasyCare = /ดูแลง่าย|ล้างง่าย|ทำความสะอาดง่าย/i.test(text) &&
    !/(?:ไม่|ไม่ได้|ไม่ค่อย).{0,8}(?:ดูแลง่าย|ล้างง่าย|ทำความสะอาดง่าย)/i.test(text);
  if (hasEnamel && hasRustProtection && hasEasyCare) {
    return "อีนาเมล · กันสนิม · ดูแลง่าย";
  }
  if (hasEnamel && hasRustProtection) return "อีนาเมล · ช่วยกันสนิม";
  if (hasEasyCare) return /ทำความสะอาดง่าย/.test(text) ? "ทำความสะอาดง่าย" : "ดูแลง่าย";
  if (hasRustProtection) return "ช่วยกันสนิม";
  return null;
}

function shouldPreserveVisualIntent(intent: string, hasSpecificFeatureCallout: boolean): boolean {
  if (performanceSensitive.test(intent)) return true;
  return keepClear.test(intent) && !hasSpecificFeatureCallout;
}

export type HybridStoryAnimationPreview = {
  shotId: number;
  status: "planned" | "preserve_performance" | "no_explanation" | "readability";
  kind: "palette" | "diagram" | "callout" | null;
  label: string | null;
  motion: "fadeIn" | "drawPath" | null;
  description: string;
};

function resolveHybridOverlayConcept(shot: {
  dialogue: string;
  dialogueTurns?: { line: string }[];
}) {
  const speech =
    shot.dialogueTurns?.length === 1
      ? shot.dialogueTurns[0].line
      : shot.dialogue;
  const label = speech.trim();
  const palette = extractPalette(label);
  const featureCalloutLabel = extractFeatureCalloutLabel(label);
  const kind =
    /ไม่ไหล|หยุดไหล|ไหลย้อน|\b(no flow|does not flow|reverse flow)\b/i.test(
      label
    )
      ? null
      : palette.length >= 2
        ? "palette"
        : flow.test(label)
          ? "diagram"
          : featureCalloutLabel || feature.test(label)
            ? "callout"
            : null;
  return {
    kind,
    palette,
    sourceLabel: label,
    overlayLabel: palette.length >= 2
      ? `สี: ${palette.join(" · ")}`
      : featureCalloutLabel ?? label,
    hasSpecificFeatureCallout: Boolean(featureCalloutLabel),
    motion: kind === "diagram" ? "drawPath" as const : "fadeIn" as const,
  };
}

/**
 * Describes the post-production animation that a shot will receive without
 * requiring or creating a generated video clip. The render planner uses the
 * same concept resolver when approved clips are eventually assembled.
 */
export function planHybridStoryAnimationPreview(
  shots: Array<{
    shotId: number;
    dialogue: string;
    dialogueTurns?: { line: string }[];
    visualIntent?: string;
  }>
): HybridStoryAnimationPreview[] {
  return shots.map(shot => {
    const concept = resolveHybridOverlayConcept(shot);
    let status: HybridStoryAnimationPreview["status"] = "planned";
    if (
      ((shot.dialogueTurns?.length ?? 0) > 1 && concept.kind !== "palette" && !concept.hasSpecificFeatureCallout) ||
      shouldPreserveVisualIntent(shot.visualIntent ?? "", Boolean(concept.hasSpecificFeatureCallout))
    ) {
      status = "preserve_performance";
    } else if (!concept.kind) {
      status = "no_explanation";
    } else if (
      Array.from(concept.overlayLabel).length > 42 ||
      /[<>\r\n]/.test(concept.overlayLabel)
    ) {
      status = "readability";
    }
    const description =
      status === "planned" && concept.kind === "palette"
        ? `แถบตัวอย่างสี ${concept.palette.join(" · ")} ค่อย ๆ ปรากฏด้านบนของภาพ`
        : status === "planned" && concept.kind === "diagram"
          ? "แผนภาพอธิบายการไหลวาดเส้นขึ้นตามลำดับด้านบนของภาพ"
          : status === "planned" && concept.kind === "callout"
            ? `กราฟิกเน้นประเด็น “${concept.overlayLabel}” ค่อย ๆ ปรากฏด้านบนของภาพ`
            : status === "preserve_performance"
              ? "คงภาพ สีหน้า และบทสนทนาให้ชัด โดยไม่วางกราฟิกทับช็อตนี้"
              : status === "readability"
                ? "ยังไม่วางกราฟิก เพราะข้อความยาวหรืออ่านไม่ชัดในเวลาของช็อต"
                : "ยังไม่พบประเด็นที่เหมาะกับกราฟิกอธิบายในช็อตนี้";
    return {
      shotId: shot.shotId,
      status,
      kind: status === "planned" ? concept.kind : null,
      label: status === "planned" ? concept.overlayLabel : null,
      motion: status === "planned" ? concept.motion : null,
      description,
    };
  });
}

function extractPalette(text: string): string[] {
  const colors: string[] = [];
  for (const match of text.matchAll(paletteColorPattern)) {
    const color = match[1];
    if (color && !colors.includes(color)) colors.push(color);
  }
  return colors.length >= 2 ? colors.slice(0, 4) : [];
}

function buildPaletteBackgroundMarkup(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 900 180" preserveAspectRatio="none"><rect x="2" y="2" width="896" height="176" rx="30" fill="#102335" opacity=".96" stroke="#ffffff" stroke-opacity=".18" stroke-width="4"/></svg>`;
}

function buildPaletteSwatchMarkup(color: string, index: number, count: number): string {
  const x = Math.round((900 / (count + 1)) * (index + 1));
  const fontSize = count >= 4 ? 27 : count === 3 ? 30 : 34;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 900 180" preserveAspectRatio="none"><circle cx="${x}" cy="56" r="29" fill="${paletteColorHex[color] ?? "#64748b"}" stroke="#ffffff" stroke-width="5"/><text x="${x}" y="132" text-anchor="middle" fill="#ffffff" font-family="Inter, sans-serif" font-size="${fontSize}" font-weight="700">${color}</text></svg>`;
}

export function planHybridShots(input: {
  shots: StagedRemotionRenderShotInput[];
  template: RemotionTemplateConfig;
  revision: number;
  hashes: string[];
  layerLimit: number;
  occupied: Set<number>;
  storyAnimations?: StagedStoryAnimationSetting[];
  explicitOnly?: boolean;
}) {
  const { template, revision } = input;
  const layers: RemotionLayer[] = [];
  let mascotCount = 0;
  let lastMascotSequenceIndex = -2;
  const mascotEligibleShotIds: number[] = [];
  const mascotSelectedShotIds: number[] = [];
  const mascotSkipped: Array<{ shotId: number; reason: string }> = [];
  const shots = input.shots.map((shot, index) => {
    // The staged builder emits exactly one primary layer per assembly entry first.
    const clip = template.layers[index];
    const ref = `plan:${revision}/shot:${shot.shotId}`;
    const intent = shot.visualIntent ?? "";
    const concept = resolveHybridOverlayConcept(shot);
    const animationOverride = input.storyAnimations?.find(item => item.shotId === shot.shotId)
      ?? (input.explicitOnly ? { shotId: shot.shotId, enabled: false, text: "" } as StagedStoryAnimationSetting : undefined);
    const customLabel = animationOverride?.text.trim() ?? "";
    const customPalette = animationOverride?.enabled ? extractPalette(customLabel) : [];
    const kind = animationOverride
      ? animationOverride.enabled && customLabel
        ? customPalette.length >= 2 ? "palette" as const : "callout" as const
        : null
      : concept.kind;
    const palette = animationOverride ? customPalette : concept.palette;
    const overlayLabel = animationOverride ? customLabel : concept.overlayLabel;
    const sourceLabel = concept.sourceLabel;
    const mascotEligible = Boolean(
      kind &&
        kind !== "palette" &&
        clip.type === "video" &&
        !shot.insert &&
        (shot.dialogueTurns?.length ?? 0) <= 1 &&
        !keepClear.test(`${intent} ${sourceLabel}`) &&
        !input.occupied.has(shot.shotId)
    );
    if (mascotEligible) mascotEligibleShotIds.push(shot.shotId);
    const length = Array.from(overlayLabel).length;
    let reason: string | null = null;
    if (clip.type !== "video") reason = "still_fallback";
    else if (!animationOverride && (((shot.dialogueTurns?.length ?? 0) > 1 && kind !== "palette" && !concept.hasSpecificFeatureCallout) || shouldPreserveVisualIntent(intent, Boolean(concept.hasSpecificFeatureCallout))))
      reason = "preserve_performance";
    else if (input.occupied.has(shot.shotId)) reason = "occupied_safe_area";
    else if (!kind) reason = animationOverride ? "disabled_by_user" : "no_explanation";
    else if (
      length > 42 ||
      /[<>\r\n]/.test(overlayLabel) ||
      clip.durationFrames < template.fps * Math.max(2, length / 12 + 0.5)
    )
      reason = "readability";
    else if (template.layers.length + layers.length + (kind === "palette" ? 1 + palette.length : 2) > input.layerLimit)
      reason = "layer_budget";
    const common = {
      shotId: shot.shotId,
      sequenceIndex: index,
      startFrame: clip.startFrame,
      durationFrames: clip.durationFrames,
      storyBeat: shot.storyBeat || ref,
      visualIntent: intent || "preserve_source",
      sourceRef: ref,
      narrationRef:
        ref + (shot.dialogueTurns?.length ? "/dialogueTurns" : "/dialogue"),
      assets: [{ layerId: clip.id, sha256: input.hashes[index] }],
      continuityNotes: "preserve_original_video_and_audio",
      exclusions: ["face", "product", "captions", "unsupported_claims"],
    };
    if (shot.insert && clip.type === "video") {
      return {
        ...common,
        renderMode: "explainer_insert" as const,
        reason: "full_frame_process",
        insert: shot.insert,
        continuityNotes: shot.insert.style,
        audio: clip.muted
          ? template.layers.some(layer => layer.type === "audio")
            ? "separate_narration"
            : "silent"
          : "native_off_camera",
        overlayPlan: null,
      };
    }
    if (
      animationOverride?.enabled &&
      animationOverride.templateId &&
      animationOverride.templateParams
    ) {
      if (clip.type !== "video" || input.occupied.has(shot.shotId)) {
        return {
          ...common,
          renderMode: "realistic" as const,
          reason: clip.type !== "video" ? "still_fallback" : "occupied_safe_area",
          overlayPlan: null,
        };
      }
      let selectedLayers: RemotionLayer[];
      try {
        selectedLayers = buildMarketplaceStoryAnimationLayers({
          templateId: animationOverride.templateId,
          templateParams: animationOverride.templateParams,
          durationSeconds: animationOverride.templateId === "story_overlay"
            ? clip.durationFrames / template.fps
            : shot.durationSeconds ?? clip.durationFrames / template.fps,
          fps: template.fps,
          startFrame: clip.startFrame,
        }).map(layer => {
          const localStart = layer.startFrame - clip.startFrame;
          const boundedStart = Math.min(Math.max(0, localStart), clip.durationFrames - 1);
          const normalized = {
            ...layer,
            id: animationOverride.templateId === "story_overlay" ? `${layer.id}-${shot.shotId}` : layer.id,
            startFrame: clip.startFrame + boundedStart,
            durationFrames: Math.max(1, Math.min(layer.durationFrames, clip.durationFrames - boundedStart)),
          } as RemotionLayer;
          return applyStoryAnimationLayerLayout(normalized, animationOverride.layout);
        });
      } catch {
        return {
          ...common,
          renderMode: "realistic" as const,
          reason: "invalid_story_animation_spec",
          overlayPlan: null,
        };
      }
      if (template.layers.length + layers.length + selectedLayers.length > input.layerLimit) {
        return {
          ...common,
          renderMode: "realistic" as const,
          reason: "layer_budget",
          overlayPlan: null,
        };
      }
      layers.push(...selectedLayers);
      return {
        ...common,
        renderMode: "animation_overlay" as const,
        reason: "skill_selected_animation",
        animationSpec: {
          skillSlug: animationOverride.skillSlug ?? "video-project-motion-director",
          templateId: animationOverride.templateId,
          templateParams: animationOverride.templateParams,
          label: animationOverride.text,
        },
        overlayPlan: {
          startFrame: clip.startFrame,
          durationFrames: clip.durationFrames,
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          opacity: 1,
          rotationDeg: 0,
          kind: "callout" as const,
          anchor: "template_canvas",
          scale: 1,
          motion: animationOverride.motion?.intensity ?? "medium",
          zIndex: selectedLayers.map(layer => layer.zIndex),
          layerIds: selectedLayers.map(layer => layer.id),
        },
      };
    }
    if (reason || !kind)
      return {
        ...common,
        renderMode: "realistic" as const,
        reason,
        overlayPlan: null,
      };

    const inset = Math.round(template.fps * 0.25);
    const box = {
      startFrame: clip.startFrame + inset,
      durationFrames: clip.durationFrames - inset * 2,
      x: 6,
      y: 7,
      width: 88,
      height: kind === "palette" ? 10 : 8,
      opacity: 1,
      rotationDeg: 0,
    };
    const id = `hybrid-${shot.shotId}`;
    const motion = kind === "diagram" ? "drawPath" : "fadeIn";
    layers.push({
      ...box,
      id,
      type: "svg",
      animation: motion,
      zIndex: 7,
      markup: kind === "palette"
        ? buildPaletteBackgroundMarkup()
        : `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 900 120" preserveAspectRatio="none"><rect width="900" height="120" rx="26" fill="#102335" opacity=".94"/>${art[kind]}</svg>`,
    });
    const paletteLayerIds = kind === "palette"
      ? palette.map((_, index) => `${id}-swatch-${index + 1}`)
      : [];
    if (kind === "palette") {
      palette.forEach((color, index) => {
        const staggerFrames = index * 4;
        layers.push({
          ...box,
          id: paletteLayerIds[index],
          startFrame: box.startFrame + staggerFrames,
          durationFrames: Math.max(1, box.durationFrames - staggerFrames),
          type: "svg",
          animation: "fadeIn",
          zIndex: 7,
          markup: buildPaletteSwatchMarkup(color, index, palette.length),
        });
      });
    }
    if (kind !== "palette") {
      layers.push({
        ...box,
        id: id + "-label",
        type: "text",
        content: overlayLabel,
        zIndex: 8,
        x: 28,
        width: 64,
        fontFamily: "Inter",
        fontSizePx: overlayLabel.length > 32 ? 24 : overlayLabel.length > 22 ? 28 : 34,
        fontWeight: "bold",
        textAlign: "center",
        color: "#ffffff",
      });
    }
    const canAddMascot =
      mascotEligible &&
      mascotCount < 2 &&
      index - lastMascotSequenceIndex > 1 &&
      template.layers.length + layers.length < input.layerLimit;
    let mascotPlan: Record<string, unknown> | null = null;
    if (canAddMascot) {
      const visualLanguage = resolveAutoReviewMascotVisualLanguage(
        `${shot.storyBeat ?? ""} ${intent} ${sourceLabel}`
      );
      const placement = resolveAutoReviewMascotPlacement(
        `${intent} ${sourceLabel}`
      );
      const mascotLayerId = `mascot-shot-${shot.shotId}`;
      const mascotSvg = buildAutoReviewMascotSvg({
        language: visualLanguage,
        pose: placement.pose,
      });
      const mascotAssetHash = createHash("sha256")
        .update(mascotSvg)
        .digest("hex");
      layers.push({
        id: mascotLayerId,
        type: "svg",
        startFrame: clip.startFrame + inset,
        durationFrames: clip.durationFrames - inset * 2,
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        opacity: 0.96,
        rotationDeg: 0,
        zIndex: 9,
        animation: "pulse",
        markup: mascotSvg,
      });
      mascotPlan = {
        layerId: mascotLayerId,
        visualLanguage: `${visualLanguage.id}/v${visualLanguage.version}`,
        pose: placement.pose,
        anchor: placement.anchor,
        motion: "gentle_pulse",
        sourceRef: `visual-language:${visualLanguage.id}/v${visualLanguage.version}`,
        assetHash: mascotAssetHash,
        exclusions: ["voice", "lip_sync", "face", "product", "captions"],
      };
      mascotCount += 1;
      lastMascotSequenceIndex = index;
      mascotSelectedShotIds.push(shot.shotId);
    } else if (mascotEligible) {
      mascotSkipped.push({
        shotId: shot.shotId,
        reason:
          mascotCount >= 2
            ? "mascot_limit"
            : index - lastMascotSequenceIndex <= 1
              ? "adjacent_mascot"
              : "layer_budget",
      });
    }
    return {
      ...common,
      renderMode: "animation_overlay" as const,
      reason: kind === "diagram" ? "explain_flow" : kind === "palette" ? "compare_options" : "highlight_feature",
      ...(mascotPlan ? { mascotPlan } : {}),
      overlayPlan: {
        ...box,
        kind,
        anchor: "top_center",
        scale: 1,
        motion,
        zIndex: kind === "palette" ? [7, ...palette.map(() => 7)] : [7, 8],
        layerIds: kind === "palette" ? [id, ...paletteLayerIds] : [id, id + "-label"],
      },
    };
  });
  return {
    layers,
    plan: {
      version: mascotCount > 0 ? 3 : input.shots.some(shot => shot.insert) ? 2 : 1,
      revision,
      fps: template.fps,
      plannerSignals: {
        mascotEligibleShotIds,
        mascotSelectedShotIds,
        mascotSkipped,
      },
      shots,
    },
  };
}
