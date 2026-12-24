import { createHash } from "crypto";
import type {
  RemotionLayer,
  RemotionTemplateConfig,
} from "../../shared/remotion/layerTemplateSchemas";
import type { StagedRemotionRenderShotInput } from "./marketplaceAutoReviewStagedRemotionRender";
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
const art = {
  diagram:
    '<path d="M45 60H195M90 44L106 60 90 76M143 44L159 60 143 76" stroke="#59e3cf" stroke-width="7" fill="none"/><circle cx="45" cy="60" r="12" fill="#59e3cf"/><circle cx="195" cy="60" r="12" fill="#59e3cf"/>',
  callout:
    '<circle cx="57" cy="60" r="20" fill="#59e3cf"/><path d="M90 60H194" stroke="#59e3cf" stroke-width="6"/>',
};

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
  const kind =
    /ไม่ไหล|หยุดไหล|ไหลย้อน|\b(no flow|does not flow|reverse flow)\b/i.test(
      label
    )
      ? null
      : palette.length >= 2
        ? "palette"
        : flow.test(label)
          ? "diagram"
          : feature.test(label)
            ? "callout"
            : null;
  return {
    kind,
    palette,
    overlayLabel: palette.length >= 2
      ? `สี: ${palette.join(" · ")}`
      : label,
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
      ((shot.dialogueTurns?.length ?? 0) > 1 && concept.kind !== "palette") ||
      keepClear.test(shot.visualIntent ?? "")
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

function buildPaletteMarkup(colors: string[]): string {
  const swatches = colors.map((color, index) => {
    const x = 90 + index * 180;
    return `<circle cx="${x}" cy="60" r="34" fill="${paletteColorHex[color] ?? "#64748b"}" stroke="#ffffff" stroke-width="5"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 900 120" preserveAspectRatio="none"><rect width="900" height="120" rx="26" fill="#102335" opacity=".94"/>${swatches}</svg>`;
}

export function planHybridShots(input: {
  shots: StagedRemotionRenderShotInput[];
  template: RemotionTemplateConfig;
  revision: number;
  hashes: string[];
  layerLimit: number;
  occupied: Set<number>;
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
    const { kind, palette, overlayLabel } = resolveHybridOverlayConcept(shot);
    const mascotEligible = Boolean(
      kind &&
        kind !== "palette" &&
        clip.type === "video" &&
        !shot.insert &&
        (shot.dialogueTurns?.length ?? 0) <= 1 &&
        !keepClear.test(`${intent} ${label}`) &&
        !input.occupied.has(shot.shotId)
    );
    if (mascotEligible) mascotEligibleShotIds.push(shot.shotId);
    const length = Array.from(overlayLabel).length;
    let reason: string | null = null;
    if (clip.type !== "video") reason = "still_fallback";
    else if (((shot.dialogueTurns?.length ?? 0) > 1 && kind !== "palette") || keepClear.test(intent))
      reason = "preserve_performance";
    else if (input.occupied.has(shot.shotId)) reason = "occupied_safe_area";
    else if (!kind) reason = "no_explanation";
    else if (
      length > 42 ||
      /[<>\r\n]/.test(overlayLabel) ||
      clip.durationFrames < template.fps * Math.max(2, length / 12 + 0.5)
    )
      reason = "readability";
    else if (template.layers.length + layers.length + 2 > input.layerLimit)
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
      y: 8,
      width: 88,
      height: 7,
      opacity: 1,
      rotationDeg: 0,
    };
    const id = `hybrid-${shot.shotId}`;
    const motion = kind === "diagram" ? "drawPath" : "fadeIn";
    layers.push(
      {
        ...box,
        id,
        type: "svg",
        animation: motion,
        zIndex: 7,
        markup: kind === "palette"
          ? buildPaletteMarkup(palette)
          : `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 900 120" preserveAspectRatio="none"><rect width="900" height="120" rx="26" fill="#102335" opacity=".94"/>${art[kind]}</svg>`,
      },
      {
        ...box,
        id: id + "-label",
        type: "text",
        content: overlayLabel,
        zIndex: 8,
        x: 28,
        width: 64,
        fontFamily: "Inter",
        fontSizePx: overlayLabel.length > 28 ? 34 : 40,
        fontWeight: "bold",
        textAlign: "center",
        color: "#ffffff",
      }
    );
    const canAddMascot =
      mascotEligible &&
      mascotCount < 2 &&
      index - lastMascotSequenceIndex > 1 &&
      template.layers.length + layers.length < input.layerLimit;
    let mascotPlan: Record<string, unknown> | null = null;
    if (canAddMascot) {
      const visualLanguage = resolveAutoReviewMascotVisualLanguage(
        `${shot.storyBeat ?? ""} ${intent} ${label}`
      );
      const placement = resolveAutoReviewMascotPlacement(
        `${intent} ${label}`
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
        zIndex: [7, 8],
        layerIds: [id, id + "-label"],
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
