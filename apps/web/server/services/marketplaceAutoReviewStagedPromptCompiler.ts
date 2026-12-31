import { openingStill } from "./marketplaceAutoReviewVisualHooks";
import { buildProductionStableHash } from "../../shared/mediaProduction";
import {
  buildStagedImagePrompt,
  buildStagedVideoPrompt,
  isStagedCastMemberMinor,
  isStagedProductVisibleInShot,
  isProductShowcasePersonShot,
  resolveProductShowcaseCastIdsForShot,
  type StagedCastMember,
  type StagedStoryArcPlan,
  type StagedStoryArcShot,
  type StagedDialogueTurn,
} from "./marketplaceAutoReviewStoryArcPlanner";
import { stripStagedDialogueSpeakerLabels } from "../../shared/marketplaceAutoReview/stagedDialogue";
import {
  PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
  PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_VIDEO_PROMPT_MAX_CHARS,
} from "./productReviewSequentialStoryboardSkillRunner";
import { castIdForCharacterIndex } from "../../shared/marketplaceAutoReview/shotCast";
import { resolveImageModelMaxPromptLength } from "./modelPromptBudget";

export const STAGED_IMAGE_PROMPT_MIN_CHARS = 80;
export const STAGED_VIDEO_PROMPT_MIN_CHARS = 80;

const STAGED_VERTICAL_FORMAT_PATTERN = /9\s*:\s*16|vertical|แนวตั้ง/i;
const STAGED_REFERENCE_LOCK_PATTERN = /@Image\s*\d+|reference|ภาพอ้างอิง|อ้างอิง/i;
const STAGED_IMAGE_COMPOSITION_PATTERN =
  /camera|framing|composition|lighting|focus|มุมกล้อง|กล้อง|องค์ประกอบ|จัดกรอบ|แสง|โฟกัส/i;
const STAGED_NO_TEXT_PATTERN =
  /(?:no|without|do not|don't)[^.]{0,100}\b(?:text|captions?|subtitles?)\b|ห้าม.{0,40}(?:ข้อความ|caption|ซับ)|ไม่แสดง.{0,40}ข้อความ/i;
const STAGED_ACCEPTED_IMAGE_PATTERN =
  /accepted image|approved image|image artifact|ภาพที่(?:ยอมรับ|ผ่าน|อนุมัติ)|ใช้ภาพ.*(?:ช็อต|ต้นฉบับ)/i;
const STAGED_VIDEO_MOTION_PATTERN =
  /camera|motion|movement|action|กล้อง|เคลื่อนไหว|การเคลื่อนไหว|การกระทำ/i;

export type StagedImagePromptValidationIssue =
  | "prompt_missing"
  | "prompt_too_short"
  | "prompt_too_long"
  | "vertical_format_missing"
  | "reference_lock_missing"
  | "composition_missing"
  | "no_text_directive_missing";

export function getStagedImagePromptValidationIssues(
  value: unknown,
  maxChars = PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
): StagedImagePromptValidationIssue[] {
  if (typeof value !== "string" || !value.trim()) return ["prompt_missing"];
  const prompt = value.trim();
  const issues: StagedImagePromptValidationIssue[] = [];
  if (prompt.length < STAGED_IMAGE_PROMPT_MIN_CHARS) {
    issues.push("prompt_too_short");
  }
  if (prompt.length > maxChars) {
    issues.push("prompt_too_long");
  }
  if (!STAGED_VERTICAL_FORMAT_PATTERN.test(prompt)) {
    issues.push("vertical_format_missing");
  }
  if (!STAGED_REFERENCE_LOCK_PATTERN.test(prompt)) {
    issues.push("reference_lock_missing");
  }
  if (!STAGED_IMAGE_COMPOSITION_PATTERN.test(prompt)) {
    issues.push("composition_missing");
  }
  if (!STAGED_NO_TEXT_PATTERN.test(prompt)) {
    issues.push("no_text_directive_missing");
  }
  return issues;
}

export function isCompleteStagedImagePrompt(
  value: unknown,
  maxChars = PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
): value is string {
  return getStagedImagePromptValidationIssues(value, maxChars).length === 0;
}

function compactPromptText(value: unknown, maxChars: number): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/**
 * Use the full authored fallback when it fits the provider contract. Large
 * story/cast context can otherwise push it over the 4,000 character budget,
 * which used to turn a recoverable LLM output failure into a stopped run.
 */
export function buildValidatedStagedImagePromptFallback(input: {
  plan: StagedStoryArcPlan;
  shot: StagedStoryArcShot;
  modelId?: string | null;
  maxChars?: number;
  customManifest?: Array<{
    url: string;
    role?: string;
    label?: string;
    active?: boolean;
  }>;
}): string {
  const maxChars = input.maxChars ?? resolveImageModelMaxPromptLength(input.modelId);
  input = { ...input, shot: openingStill(input.plan, input.shot) };
  const original = buildStagedImagePrompt(input);
  if (isCompleteStagedImagePrompt(original, maxChars)) return original;

  const activeReferences = (input.customManifest ?? []).filter(
    reference => reference.active !== false && reference.url.trim()
  );
  const productVisible = isStagedProductVisibleInShot(
    input.shot,
    input.plan.product.productName,
    input.plan.contentMode,
  );
  const productReferences = productVisible
    ? activeReferences.filter(reference => reference.role !== "character")
    : [];
  const allCharacters = activeReferences.filter(
    reference => reference.role === "character"
  );
  const selectedCastIds = new Set(
    resolveProductShowcaseCastIdsForShot(input.plan, input.shot)
  );
  const hasExplicitCastSelection = Array.isArray(input.shot.castInShot);
  const selectedCharacters = allCharacters
    .map((reference, castIndex) => ({ reference, castIndex }))
    .filter(({ castIndex }) =>
      (input.plan.contentMode === "product_showcase"
        ? selectedCastIds.has(castIdForCharacterIndex(castIndex))
        : !hasExplicitCastSelection ||
        selectedCastIds.has(castIdForCharacterIndex(castIndex)))
    );
  const productOffset = productReferences.length;
  const characterLocks = selectedCharacters.map(
    ({ reference, castIndex }, index) => {
      const castMember = input.plan.cast?.[castIndex];
      const label = compactPromptText(
        castMember?.name || reference.label || `character ${castIndex + 1}`,
        70
      );
      const descriptor = compactPromptText(castMember?.descriptor, 110);
      return `@Image${productOffset + index + 1} is ${label}; preserve this character's exact face, identity, hair, and appearance${descriptor ? ` (${descriptor})` : ""}.`;
    }
  );
  const selectedCast = selectedCharacters
    .map(({ castIndex }) => input.plan.cast?.[castIndex])
    .filter((member): member is StagedCastMember => Boolean(member));
  const minorPresent = selectedCast.some(isStagedCastMemberMinor);
  const productLock = productReferences.length
    ? input.plan.contentMode === "product_showcase"
      ? isProductShowcasePersonShot(input.plan, input.shot.shotId)
        ? `Use ${productReferences.map((_, index) => `@Image${index + 1}`).join(", ")} as the exact product reference and keep it clearly visible as the hero object for the entire frame. This is the single designated person shot: include exactly one small adult person or selected character only as a secondary scale cue. Keep the product unobstructed; no presenter, visible speaker, or lip-sync. Preserve its visible shape, color, material, labels, logos, and proportions; do not invent claims or redesign printed marks.`
        : `Use ${productReferences.map((_, index) => `@Image${index + 1}`).join(", ")} as the exact product reference and keep it clearly visible as the hero object for the entire frame. Never replace it with a person, an empty setting, or a generic prop. Do not depict any person, presenter, character, face, body, hand, or human silhouette; narration is off-camera voice-over only. Preserve its visible shape, color, material, labels, logos, and proportions; do not invent claims or redesign printed marks.`
      : `Use ${productReferences.map((_, index) => `@Image${index + 1}`).join(", ")} as the exact product reference. Preserve its visible shape, color, material, labels, logos, and proportions; do not invent claims or redesign printed marks.`
    : "Do not introduce the specific product into this shot; use only generic props from the approved direction.";
  const prompt = [
    `Create one cinematic vertical 9:16 image for shot ${input.shot.shotId}.`,
    `Approved story: ${compactPromptText(input.plan.storySummary, 280)}`,
    `Shot story: ${compactPromptText(input.shot.storySummary, 260)}`,
    `Visual direction: ${compactPromptText(input.shot.visualSummary, 380)}`,
    `Visible action: ${compactPromptText(input.shot.movementDirection || input.shot.visualSummary, 240)}`,
    input.shot.cameraDirection
      ? `Camera framing: ${compactPromptText(input.shot.cameraDirection, 180)}`
      : "Use a clear cinematic camera composition with realistic lighting and focus.",
    input.shot.dialogue
      ? input.plan.contentMode === "product_showcase"
        ? `Treat this only as off-camera voice-over. Do not depict a speaker or turn the narration into people in the image: ${compactPromptText(stripStagedDialogueSpeakerLabels(input.shot.dialogue), 220)}`
        : `Reflect this dialogue and emotion without rendering it as text: ${compactPromptText(input.shot.dialogue, 220)}`
      : "Reflect the approved shot's emotion and situation.",
    productLock,
    "Use any other supplied reference images only for their stated identity; do not invent reference details.",
    ...characterLocks,
    ...(minorPresent
      ? ["Any selected minor character must remain a silent, safely clothed supporting character with adult supervision; no product use or contact."]
      : []),
    "Do not add text, captions, subtitles, claims, badges, watermarks, or marketplace UI. Preserve existing printed product labels.",
  ]
    .filter(Boolean)
    .join("\n");
  if (!isCompleteStagedImagePrompt(prompt, maxChars)) {
    throw new Error(
      `MARKETPLACE_IMAGE_PROMPT_GENERATION_FAILED:${getStagedImagePromptValidationIssues(prompt, maxChars).join(",")}`
    );
  }
  return prompt;
}

export function buildStagedImagePromptRecoveryInstruction(
  issues: readonly StagedImagePromptValidationIssue[],
  maxChars = PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
): string {
  const requirements: Record<StagedImagePromptValidationIssue, string> = {
    prompt_missing: "Write a complete image prompt from the supplied shot contract.",
    prompt_too_short: `Make the prompt at least ${STAGED_IMAGE_PROMPT_MIN_CHARS} characters and describe the shot clearly.`,
    prompt_too_long: `Keep the prompt within ${maxChars} characters.`,
    vertical_format_missing: "Explicitly specify a vertical 9:16 image.",
    reference_lock_missing:
      "Explicitly bind the relevant @ImageN reference(s) to product or character identity; do not invent reference details.",
    composition_missing:
      "Describe camera framing or composition and lighting or focus.",
    no_text_directive_missing:
      "Explicitly say: Do not add text, captions, or subtitles.",
  };
  const missingRequirements = [...new Set(issues)].map(
    issue => `- ${requirements[issue]}`
  );
  return [
    "Regenerate the complete start_frame_image_prompt for this shot. The previous prompt failed these checks; satisfy every listed requirement while preserving the shot contract and product facts:",
    ...missingRequirements,
    "Return the complete valid JSON object again; do not return a checklist or explanation.",
  ].join("\n");
}

export async function generateStagedImagePromptWithRecovery<
  T extends { startFrameImagePrompt: string },
>(input: {
  requestIdempotencyKey: string;
  maxChars?: number;
  generate: (attempt: {
    attempt: 1 | 2;
    requestIdempotencyKey: string;
    recoveryInstruction?: string;
  }) => Promise<T>;
}): Promise<{
  attemptResults: T[];
  recoveryIssues: StagedImagePromptValidationIssue[];
  validationIssues: StagedImagePromptValidationIssue[];
  providerRecovery: "empty_response" | "in_flight_capacity" | null;
}> {
  const baseKey = input.requestIdempotencyKey.trim();
  if (!baseKey) {
    throw new Error("STAGED_IMAGE_PROMPT_IDEMPOTENCY_KEY_REQUIRED");
  }
  let first: T;
  try {
    first = await input.generate({
      attempt: 1,
      requestIdempotencyKey: baseKey,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      /would exceed your available credits/i.test(message) &&
      /in-flight requests/i.test(message)
    ) {
      await new Promise(resolve => setTimeout(resolve, 15_000));
      const recovered = await input.generate({
        attempt: 2,
        requestIdempotencyKey: `${baseKey}:image-provider-capacity-retry-1`,
        recoveryInstruction:
          "The previous request was rejected because other requests temporarily occupied available credits. Retry the same complete image prompt without changing the shot contract.",
      });
      return {
        attemptResults: [recovered],
        recoveryIssues: [],
        validationIssues: getStagedImagePromptValidationIssues(
          recovered.startFrameImagePrompt,
          input.maxChars,
        ),
        providerRecovery: "in_flight_capacity",
      };
    }
    if (!/(?:empty[_ ]response|no (?:final )?assistant text)/i.test(message)) {
      throw error;
    }
    const recovered = await input.generate({
      attempt: 2,
      requestIdempotencyKey: `${baseKey}:image-provider-empty-retry-1`,
      recoveryInstruction: [
        "The previous provider response contained no assistant text.",
        "Regenerate the complete start_frame_image_prompt for this shot using the supplied shot contract and image references.",
        "Return only the requested valid JSON object; do not include commentary or markdown.",
      ].join(" "),
    });
    return {
      attemptResults: [recovered],
      recoveryIssues: [],
      validationIssues: getStagedImagePromptValidationIssues(
        recovered.startFrameImagePrompt,
        input.maxChars,
      ),
      providerRecovery: "empty_response",
    };
  }
  const firstIssues = getStagedImagePromptValidationIssues(
    first.startFrameImagePrompt,
    input.maxChars,
  );
  if (firstIssues.length === 0) {
    return {
      attemptResults: [first],
      recoveryIssues: [],
      validationIssues: [],
      providerRecovery: null,
    };
  }

  const second = await input.generate({
    attempt: 2,
    requestIdempotencyKey: `${baseKey}:image-validation-retry-1`,
    recoveryInstruction: buildStagedImagePromptRecoveryInstruction(
      firstIssues,
      input.maxChars,
    ),
  });
  return {
    attemptResults: [first, second],
    recoveryIssues: firstIssues,
    validationIssues: getStagedImagePromptValidationIssues(
      second.startFrameImagePrompt,
      input.maxChars,
    ),
    providerRecovery: null,
  };
}

export function isCompleteStagedVideoPrompt(
  value: unknown,
  approvedDialogue: string,
  derivedDialogueTurns?: readonly StagedDialogueTurn[],
  cast?: readonly StagedCastMember[],
  detectedPersonIds: readonly string[] = [],
  allowUnresolvedSpeakerVisualMapping = false
): value is string {
  if (typeof value !== "string") return false;
  const prompt = value.trim();
  const dialogue = approvedDialogue.trim();
  const dialogueLines = dialogue
    .split(/\r?\n/)
    .map(line => {
      const match = line.trim().match(/^([^:\n]{1,100}):\s*(.+)$/);
      return match
        ? { speakerName: match[1].trim(), line: match[2].trim() }
        : null;
    });
  const namedDialogue =
    dialogueLines.length > 0 &&
    dialogueLines.every(
      (line): line is { speakerName: string; line: string } => !!line
    )
      ? dialogueLines
      : undefined;
  const countOccurrences = (text: string) =>
    text ? prompt.split(text).length - 1 : 0;
  const containsDuplicateApprovedLine = namedDialogue
    ? Array.from(
        namedDialogue.reduce((counts, line) => {
          counts.set(line.line, (counts.get(line.line) ?? 0) + 1);
          return counts;
        }, new Map<string, number>())
      ).some(([line, expectedCount]) =>
        line.length >= 8 && countOccurrences(line) > expectedCount
      )
    : dialogue.length >= 8 && countOccurrences(dialogue) > 1;
  const dialogueAppearsInOrder = (() => {
    if (!namedDialogue) return true;
    let searchFrom = 0;
    for (const line of namedDialogue) {
      const position = prompt.indexOf(line.line, searchFrom);
      if (position < 0) return false;
      searchFrom = position + line.line.length;
    }
    return true;
  })();
  const currentTurnKeys = new Set(
    (namedDialogue ?? []).map(
      line => `${line.speakerName.normalize("NFKC").trim().toLocaleLowerCase()}\n${line.line}`
    )
  );
  const containsStaleTurn = (derivedDialogueTurns ?? []).some(turn => {
    const key = `${turn.speakerName.normalize("NFKC").trim().toLocaleLowerCase()}\n${turn.line}`;
    return !currentTurnKeys.has(key) && turn.line.trim().length >= 4 && prompt.includes(turn.line.trim());
  });
  const normalizedName = (value: string) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const castByName = new Map(
    (cast ?? []).map(member => [normalizedName(member.name), member])
  );
  const requiredSpeakerBindings = (namedDialogue ?? []).flatMap(line => {
    const member = castByName.get(normalizedName(line.speakerName));
    return member ? [member] : [];
  });
  const hasUnboundDialogueSpeaker = (namedDialogue ?? []).some(
    line => !castByName.has(normalizedName(line.speakerName))
  );
  const bindingDirectivePresent =
    /speaker-to-face|speaker.{0,30}face|lip[ -]?sync|mouth|ขยับปาก|ผูกผู้พูดกับใบหน้า/i.test(prompt);
  const visualMapPresent = /SPEAKER VISUAL MAP FOR THIS SHOT/i.test(prompt);
  const escapeRegExp = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const speakerAnchorByName = new Map<string, string>();
  for (const member of requiredSpeakerBindings) {
    const match = prompt.match(
      new RegExp(
        `(?:^|\\n)\\s*[-*]\\s*${escapeRegExp(member.name)}\\s*:\\s*([^\\r\\n]+)`,
        "i"
      )
    );
    if (match?.[1]?.trim()) {
      speakerAnchorByName.set(normalizedName(member.name), match[1].trim());
    }
  }
  const missingSpeakerBinding = requiredSpeakerBindings.some(member => {
    const anchor = speakerAnchorByName.get(normalizedName(member.name));
    return (
      !prompt.includes(member.name) ||
      !anchor ||
      anchor.length < 12 ||
      /@Image\d+|cast-\d+/i.test(anchor)
    );
  });
  const visualMapStart = prompt.search(
    /SPEAKER VISUAL MAP FOR THIS SHOT\s*:?/i
  );
  const visualMapText =
    visualMapStart >= 0
      ? prompt
          .slice(visualMapStart)
          .split(
            /\n(?:Approved dialogue|Camera\/action|Pacing|Audio)(?:\s*\([^\n)]*\))?:/i,
            1
          )[0]
      : "";
  const visualMapLines = new Map<string, string>();
  for (const line of visualMapText.split(/\r?\n/)) {
    const match = line.trim().match(/^[-*]\s*([^:]{1,100}):\s*(.+)$/);
    if (match) visualMapLines.set(normalizedName(match[1]), match[2].trim());
  }
  const detectedPersonIdSet = new Set(detectedPersonIds);
  const speakerHasDetectedFace = requiredSpeakerBindings.every(member => {
    const cue = visualMapLines.get(normalizedName(member.name)) ?? "";
    const detectedPersonId = cue.match(/\bperson-\d+\b/i)?.[0];
    const visualDescription = detectedPersonId
      ? cue
          .replace(new RegExp(escapeRegExp(detectedPersonId), "i"), "")
          .replace(/^[\s,:;—-]+/, "")
          .trim()
      : "";
    return Boolean(
      visualDescription.length >= 12 &&
        detectedPersonId &&
        detectedPersonIdSet.has(detectedPersonId) &&
        !/offscreen|voice[- ]?over|not visible|cannot be matched|not visually resolved|fallback/i.test(
          cue
        )
    );
  });
  const unresolvedSpeakerMapPresent = Boolean(
    allowUnresolvedSpeakerVisualMapping &&
    /SPEAKER VISUAL MAP FOR THIS SHOT\s*:?\s*PENDING USER REVIEW/i.test(prompt) &&
    requiredSpeakerBindings.every(member =>
      new RegExp(
        `(?:^|\\n)\\s*[-*]\\s*${escapeRegExp(member.name)}\\s*:\\s*UNRESOLVED\\b`,
        "i"
      ).test(prompt)
    )
  );
  const dialogueHasVisualAnchors = (namedDialogue ?? []).every(line => {
    const member = castByName.get(normalizedName(line.speakerName));
    if (!member) return true;
    const anchor = speakerAnchorByName.get(normalizedName(member.name));
    const linePosition = prompt.indexOf(line.line);
    if (!anchor || linePosition < 0) return false;
    const priorText = prompt.slice(0, linePosition);
    const anchorPosition = priorText.lastIndexOf(anchor);
    const speakerPosition = priorText.lastIndexOf(member.name, anchorPosition);
    return (
      anchorPosition >= 0 &&
      speakerPosition >= 0 &&
      anchorPosition - speakerPosition <= 60
    );
  });
  const promptOutsideSpeakerVisualMap =
    visualMapStart >= 0
      ? `${prompt.slice(0, visualMapStart)}${prompt.slice(
          visualMapStart + visualMapText.length
        )}`
      : prompt;
  const containsViewerSideLabel =
    /\bviewer-(?:left|center|right)\b/i.test(promptOutsideSpeakerVisualMap);
  const containsNoSpeechDirective =
    /use natural ambient sound with no speech|no dialogue is approved/i.test(prompt);
  const hasDialogueSilenceConflict =
    Boolean(dialogue) && containsNoSpeechDirective;
  const hasConcurrentCameraConflict = prompt
    .split(/\r?\n|(?<=[.!?])\s+/)
    .some(sentence => {
      const normalized = sentence.toLowerCase();
      if (!/\bcamera\b|มุมกล้อง|กล้อง/i.test(normalized)) return false;
      const concurrent =
        /\b(?:and|while|simultaneously|at the same time)\b/.test(normalized);
      const sequential = /\b(?:then|before|after)\b/.test(normalized);
      if (!concurrent || sequential) return false;
      const opposingDirections: Array<[RegExp, RegExp]> = [
        [
          /\b(?:pan(?:s|ning)?|mov(?:e|es|ing)|drift(?:s|ing)?)\s+(?:slowly\s+)?left\b/,
          /\b(?:pan(?:s|ning)?|mov(?:e|es|ing)|drift(?:s|ing)?)\s+(?:slowly\s+)?right\b/,
        ],
        [
          /\b(?:tilt(?:s|ing)?|mov(?:e|es|ing))\s+(?:gently\s+)?up\b/,
          /\b(?:tilt(?:s|ing)?|mov(?:e|es|ing))\s+(?:gently\s+)?down\b/,
        ],
        [
          /\b(?:push(?:es|ing)?[- ]?in|mov(?:e|es|ing) in|zoom(?:s|ing)? in)\b/,
          /\b(?:pull(?:s|ing)?[- ]?back|mov(?:e|es|ing) back|zoom(?:s|ing)? out)\b/,
        ],
      ];
      return opposingDirections.some(([first, second]) => (
        first.test(normalized) && second.test(normalized)
      ));
    });
  return (
    prompt.length >= STAGED_VIDEO_PROMPT_MIN_CHARS &&
    prompt.length <=
      PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_VIDEO_PROMPT_MAX_CHARS &&
    STAGED_VERTICAL_FORMAT_PATTERN.test(prompt) &&
    STAGED_ACCEPTED_IMAGE_PATTERN.test(prompt) &&
    STAGED_VIDEO_MOTION_PATTERN.test(prompt) &&
    STAGED_NO_TEXT_PATTERN.test(prompt) &&
    (!dialogue || (namedDialogue
      ? namedDialogue.every(line => prompt.includes(line.speakerName) && prompt.includes(line.line))
      : prompt.includes(dialogue))) &&
    dialogueAppearsInOrder &&
    !containsDuplicateApprovedLine &&
    !containsStaleTurn &&
    !containsViewerSideLabel &&
    !hasDialogueSilenceConflict &&
    !hasConcurrentCameraConflict &&
    !hasUnboundDialogueSpeaker &&
    (requiredSpeakerBindings.length === 0 ||
      unresolvedSpeakerMapPresent ||
      (bindingDirectivePresent &&
        visualMapPresent &&
        !missingSpeakerBinding &&
        dialogueHasVisualAnchors &&
        speakerHasDetectedFace))
  );
}

export function buildStagedImagePromptContentHash(input: {
  revision: number;
  shotId: number;
  prompt: string;
  referenceManifestHash: string;
}) {
  return buildProductionStableHash({
    kind: "image_prompt",
    revision: input.revision,
    shotId: input.shotId,
    prompt: input.prompt,
    referenceManifestHash: input.referenceManifestHash,
  });
}

export function buildStagedVideoPromptContentHash(input: {
  revision: number;
  shotId: number;
  prompt: string;
  imageArtifactHash: string;
  productPreviewVideoId?: string | null;
}) {
  return buildProductionStableHash({
    kind: "video_prompt",
    shotId: input.shotId,
    revision: input.revision,
    prompt: input.prompt,
    imageArtifactHash: input.imageArtifactHash,
    ...(input.productPreviewVideoId ? { productPreviewVideoId: input.productPreviewVideoId } : {}),
  });
}

export function compileStagedImagePrompt(input: {
  plan: StagedStoryArcPlan;
  shot: StagedStoryArcShot;
  customManifest?: Array<{ url: string; role?: string; label?: string; active?: boolean }>;
}) {
  const prompt = buildStagedImagePrompt(input);
  return {
    prompt,
    contentHash: buildStagedImagePromptContentHash({
      revision: input.plan.planRevision,
      shotId: input.shot.shotId,
      prompt,
      referenceManifestHash: input.plan.referenceManifestHash,
    }),
  };
}

export function compileStagedVideoPrompt(input: {
  plan: StagedStoryArcPlan;
  shot: StagedStoryArcShot;
  imageArtifactHash: string;
  productReferenceCount?: number;
}) {
  const prompt = buildStagedVideoPrompt(input);
  return {
    prompt,
    contentHash: buildStagedVideoPromptContentHash({
      revision: input.plan.planRevision,
      shotId: input.shot.shotId,
      prompt,
      imageArtifactHash: input.imageArtifactHash,
    }),
  };
}
