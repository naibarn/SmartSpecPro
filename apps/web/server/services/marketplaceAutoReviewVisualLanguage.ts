export const AUTO_REVIEW_MASCOT_VISUAL_LANGUAGE_VERSION = "1" as const;

export type AutoReviewMascotPose = "point_left" | "point_right" | "wave";
export type AutoReviewMascotAnchor = "middle_left" | "middle_right";

type MascotVisualLanguage = {
  id: "precision_guide" | "warm_guide";
  version: typeof AUTO_REVIEW_MASCOT_VISUAL_LANGUAGE_VERSION;
  colors: {
    body: string;
    accent: string;
    visor: string;
    outline: string;
  };
};

const VISUAL_LANGUAGES: Record<string, MascotVisualLanguage> = {
  precision_guide: {
    id: "precision_guide",
    version: AUTO_REVIEW_MASCOT_VISUAL_LANGUAGE_VERSION,
    colors: {
      body: "#102335",
      accent: "#59e3cf",
      visor: "#e8fffb",
      outline: "#ffffff",
    },
  },
  warm_guide: {
    id: "warm_guide",
    version: AUTO_REVIEW_MASCOT_VISUAL_LANGUAGE_VERSION,
    colors: {
      body: "#30213b",
      accent: "#ffb86b",
      visor: "#fff5e9",
      outline: "#ffffff",
    },
  },
};

export function resolveAutoReviewMascotVisualLanguage(
  value: string
): MascotVisualLanguage {
  return /อบอุ่น|เป็นกันเอง|ดูแล|ใส่ใจ|wellbeing|wellness|warm|friendly/i.test(
    value
  )
    ? VISUAL_LANGUAGES.warm_guide
    : VISUAL_LANGUAGES.precision_guide;
}

export function resolveAutoReviewMascotPlacement(value: string): {
  anchor: AutoReviewMascotAnchor;
  pose: AutoReviewMascotPose;
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const pointsLeft = /ด้านซ้าย|ทางซ้าย|left side|on the left/i.test(value);
  const pointsRight = /ด้านขวา|ทางขวา|right side|on the right/i.test(value);
  const anchor = pointsLeft ? "middle_right" : "middle_left";
  const pose = pointsLeft
    ? "point_left"
    : pointsRight
      ? "point_right"
      : /ชี้|แนะนำ|นำทาง|guide|point|highlight/i.test(value)
        ? "point_right"
        : "wave";
  return {
    anchor,
    pose,
    x: anchor === "middle_right" ? 82 : 4,
    y: 36,
    width: 14,
    height: 13,
  };
}

/**
 * Fixed, mouthless artwork is rendered by the closed Remotion SVG layer.
 * Pose changes only the arm silhouette; the eyes never animate and there is
 * no speech or lip-sync path.
 */
export function buildAutoReviewMascotSvg(input: {
  language: MascotVisualLanguage;
  pose: AutoReviewMascotPose;
}): string {
  const { body, accent, visor, outline } = input.language.colors;
  const leftArm =
    input.pose === "point_left"
      ? "M26 61L8 48"
      : input.pose === "wave"
        ? "M26 61L13 44"
        : "M26 61L11 70";
  const rightArm =
    input.pose === "point_right"
      ? "M74 61L92 48"
      : input.pose === "wave"
        ? "M74 61L87 40"
        : "M74 61L89 70";
  const leftHand =
    input.pose === "point_left" ? [8, 48] : input.pose === "wave" ? [13, 44] : [11, 70];
  const rightHand =
    input.pose === "point_right" ? [92, 48] : input.pose === "wave" ? [87, 40] : [89, 70];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 100"><g stroke="${outline}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M50 17V9" stroke="${accent}"/><circle cx="50" cy="7" r="4" fill="${accent}"/><rect x="27" y="18" width="46" height="38" rx="16" fill="${body}"/><rect x="33" y="27" width="34" height="18" rx="9" fill="${visor}" stroke="${accent}"/><circle cx="43" cy="36" r="3" fill="${body}" stroke="none"/><circle cx="57" cy="36" r="3" fill="${body}" stroke="none"/><path d="M36 61L33 82Q50 92 67 82L64 61Z" fill="${body}"/><path d="${leftArm}" fill="none" stroke="${accent}" stroke-width="7"/><path d="${rightArm}" fill="none" stroke="${accent}" stroke-width="7"/><circle cx="${leftHand[0]}" cy="${leftHand[1]}" r="4" fill="${accent}" stroke="none"/><circle cx="${rightHand[0]}" cy="${rightHand[1]}" r="4" fill="${accent}" stroke="none"/><path d="M44 76H56" stroke="${accent}" stroke-width="5"/></g></svg>`;
}
