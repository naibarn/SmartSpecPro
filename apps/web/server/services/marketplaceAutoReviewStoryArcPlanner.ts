import { groundedOverlay, plannedOverlaySchema, planOverlayInstructions, type PlannedOverlay } from "./marketplaceStoryOverlayPlanning";
import { openingStill, planOpeningHooks, readOpeningHook } from "./marketplaceAutoReviewVisualHooks";
import { type HookIntensity, type OpeningHook, openingHookSchema } from "../../shared/marketplaceAutoReview/visualHooks";
import { z } from "zod";
import { buildProductionStableHash } from "../../shared/mediaProduction";
import {
  validateStagedShotContract,
  type HumanApprovalCheckpointV1,
  type StagedSafeReasonCode,
} from "@shared/marketplaceAutoReview/stagedContracts";
import {
  callLLMStructured,
  type CallLLMStructuredParams,
  type CallLLMStructuredResult,
} from "./callLLMStructured";
import { getSkillByIdAsync, syncSingleSkillIfChanged } from "./skillRegistry";
import type { UsedReviewConcept } from "./marketplaceAutoReviewUsedConcepts";
import {
  isMarketplaceCastLeadRole,
  marketplaceStoryWardrobeStylePrompt,
  normalizeMarketplaceStoryWardrobeStyle,
  type MarketplaceCharacterCastRole,
  type MarketplaceStoryWardrobeStyle,
} from "../../shared/hyperframes/characterCast";
import {
  castIdForCharacterIndex,
  type ShotCastLook,
} from "../../shared/marketplaceAutoReview/shotCast";
import {
  normalizeStagedDialogueTranscript,
  normalizeStagedSpeakerLine,
  stripStagedDialogueSpeakerLabels,
} from "../../shared/marketplaceAutoReview/stagedDialogue";
import {
  marketplaceAutoReviewVisualStyleLabel,
  marketplaceAutoReviewVisualStyleShotDirective,
  marketplaceAutoReviewVisualStyleStoryDirective,
  type MarketplaceAutoReviewVisualStyle,
} from "../../shared/marketplaceAutoReview/visualStyle";
import {
  resolveMarketplaceCreativeDirection,
  type MarketplaceCreativeDirection,
  type MarketplaceCreativeDirectionRequest,
} from "./marketplaceAutoReviewCreativeFormat";
import {
  appendEmotionalDirectionBestEffort,
  assignSceneEmotionalDirectionsBestEffort,
  buildEmotionalDirectionStoryHintBestEffort,
  composeSceneEmotionHintBestEffort,
  normalizeEmotionalDirectionConfig,
  normalizeMarketplaceAutoReviewTipsKnowledgeConfig,
  resolveMarketplaceAutoReviewContentMode,
  resolveEmotionalDirectionBestEffort,
  MARKETPLACE_AUTO_REVIEW_TIPS_SUBTONES,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE,
  MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE,
  MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE,
  type MarketplaceAutoReviewContentMode,
  type MarketplaceAutoReviewEmotionalDirectionConfig,
  type MarketplaceAutoReviewTipsKnowledgeConfig,
  type MarketplaceAutoReviewSceneDirection,
} from "../../shared/marketplaceAutoReview/emotionalDirection";
import {
  PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
  PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_VIDEO_PROMPT_MAX_CHARS,
} from "./productReviewSequentialStoryboardSkillRunner";

function clean(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

export function resolveMarketplaceAutoReviewProductShowcaseProfile(input: {
  productName: string;
  description: string;
  specs: unknown;
}): string {
  let specsText = "";
  try {
    specsText = typeof input.specs === "string"
      ? input.specs
      : JSON.stringify(input.specs ?? "") ?? "";
  } catch {
    specsText = "";
  }
  const productText = [input.productName, input.description, specsText]
    .join(" ")
    .normalize("NFKC")
    .toLowerCase();
  if (/ประกอบ|ชิ้นส่วน|แยกชิ้น|น็อกดาวน์|น็อคดาวน์|บ้านสำเร็จรูป|ชุดประกอบเครื่องยนต์|ชิ้นส่วนเครื่องยนต์|exploded view|assembly|assembling|assembled|knockdown|flat[ -]?pack|modular kit|engine.{0,24}(assembly|kit|parts|components)|(?:assembly|kit|parts|components).{0,24}engine|motor.{0,24}(assembly|kit|parts|components)|(?:assembly|kit|parts|components).{0,24}motor/.test(productText)) {
    return "PRODUCT ASSEMBLY & COMPONENT PROFILE: Treat the supplied product as a faithful parts-to-whole story. Start with a striking view of the finished product or a precise exploded arrangement of its real major components; then reveal only identifiable supplied parts, their orientation and connection points, a small number of meaningful assembly stages, and the completed product in its intended context. Keep part count, shape, color, scale, fasteners, and relative positions consistent across every stage; parts must not appear, disappear, duplicate, or change between frames. Use exploded/isometric/orthographic views only when they clarify the real assembly, keep parts aligned to their correct locations, and avoid invented labels or callouts. For modular homes or knockdown structures, show the supplied panels/frame/modules progressing into the final structure; for engines or machinery, show only supported components and connection relationships. Do not invent assembly instructions, tools, hidden mechanisms, materials, or safety steps. If references do not establish exact construction, use a truthful finished-product showcase and do not fabricate a teardown or build sequence.";
  }
  if (/รถยนต์|รถไฟฟ้า|รถสปอร์ต|รถหรู|automobile|\bcar\b|\bvehicle\b|\bauto\b/.test(productText)) {
    return "VEHICLE PROFILE: Show the complete vehicle as the hero first, then use purposeful exterior silhouette, paint/reflection, wheel, cabin, dashboard, seat, and control details. Keep any driving shot safe and grounded in supplied references; do not invent trims, controls, performance, or features.";
  }
  if (/แหวน|สร้อย|จี้|เครื่องประดับ|อัญมณี|เพชร|ring|necklace|jewelry|jewellery|gemstone|diamond|jewelry pendant|pendant necklace/.test(productText)) {
    return "JEWELRY PROFILE: Use elegant macro and close detail views of the exact piece, its setting, finish, silhouette, and real material/color details. Keep scale believable and avoid changing stone count, shape, metal, or design. A wearer or hand is optional and should appear only as a brief secondary scale/styling context; never make a person the subject.";
  }
  if (/บ้าน|อาคาร|ตึก|สถาปัตยกรรม|คฤหาสน์|คอนโด|โรงแรม|บ้านพัก|home|house|building|architecture|architectural|mansion|condo|hotel/.test(productText)) {
    return "ARCHITECTURE PROFILE: Treat the building or space as the hero. Establish its full form and setting, then reveal facade, structure, materials, circulation, and selected interior spaces with composed wide and detail shots. Preserve scale and layout; do not add people except as tiny optional scale cues.";
  }
  if (/โคมไฟ|โคมระย้า|ระย้า|แชนเดอเลียร์|โคมแขวน|chandelier|pendant lamp|ceiling light|lighting fixture|sconce/.test(productText)) {
    return "LIGHTING & DECOR PROFILE: Show fixtures in their intended installed position and at the correct height, with the surrounding room explaining their scale and visual effect. Reveal silhouette, materials, finish, and light pattern without moving the fixture to an implausible location or inventing lighting specifications. No person is needed.";
  }
  if (/ศาลา|ซุ้ม|gazebo|pavilion|pergola|เฟอร์นิเจอร์|โซฟา|โต๊ะ|เก้าอี้|furniture|sofa|table|chair|cabinet/.test(productText)) {
    return "LARGE FURNITURE & GARDEN STRUCTURE PROFILE: Show the complete item in a believable room or landscape at its true scale before moving to construction, finish, texture, joinery, and useful design details. Keep the object visually dominant; people are unnecessary and may only appear briefly as small scale context.";
  }
  if (/เครื่องสำอาง|สกินแคร์|ครีม|เซรั่ม|ลิปสติก|น้ำหอม|ความงาม|cosmetic|skincare|makeup|lipstick|perfume|beauty product/.test(productText)) {
    return "BEAUTY PRODUCT PROFILE: Make the exact product and packaging the subject with refined studio, macro, texture, applicator, and material detail shots. Keep formula, color, size, and packaging faithful to supplied references. Do not require a face, model, or beauty transformation; any human use context is optional and secondary. Do not invent efficacy claims.";
  }
  return "LUXURY & DESIGN OBJECT PROFILE: Present the exact object as a premium hero through considered composition, silhouette, real material and finish details, craftsmanship, scale, and a suitable setting. Choose product-only close-ups and full-object views before any optional human context. Keep styling tasteful and never invent materials, provenance, craftsmanship, or performance claims.";
}

export type DocumentaryVisualExplainerResearchContext = {
  topic?: string;
  knowledgeFormat?: string;
  knowledgeDomain?: string;
  researchScope?: string;
  sources: Array<{
    sourceId: string;
    title: string;
    url: string;
    publisher: string;
    supports: string;
    retrievedAt?: string;
  }>;
  facts: Array<{ text: string; sourceIds: string[] }>;
};

const documentaryResearchContextSchema = z.object({
  topic: z.string().trim().min(1).max(180).optional(),
  knowledgeFormat: z.string().trim().min(1).max(80).optional(),
  knowledgeDomain: z.string().trim().min(1).max(80).optional(),
  researchScope: z.string().trim().max(500).optional(),
  sources: z.array(z.object({
    sourceId: z.string().trim().regex(/^S[1-3]$/),
    title: z.string().trim().min(1).max(140),
    url: z.string().trim().url().max(400).refine(value => value.startsWith("https://")),
    publisher: z.string().trim().min(1).max(90),
    supports: z.string().trim().min(1).max(220),
    retrievedAt: z.string().datetime().optional(),
  }).strict()).min(2).max(3),
  facts: z.array(z.object({
    text: z.string().trim().min(1).max(220),
    sourceIds: z.array(z.string().trim().regex(/^S[1-3]$/)).min(1).max(3),
  }).strict()).min(1).max(4),
}).strict().superRefine((context, issueContext) => {
  const sourceIds = new Set(context.sources.map(source => source.sourceId));
  context.facts.forEach((fact, index) => {
    if (fact.sourceIds.some(sourceId => !sourceIds.has(sourceId))) {
      issueContext.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["facts", index, "sourceIds"],
        message: "Fact source IDs must exist in the source list",
      });
    }
  });
});

const DOCUMENTARY_RESEARCH_CONTEXT_MARKER = "DOCUMENTARY_RESEARCH_CONTEXT_JSON:";

function parseDocumentaryResearchContext(
  guidance: string | null | undefined
): DocumentaryVisualExplainerResearchContext | undefined {
  const line = String(guidance ?? "")
    .split(/\r?\n/)
    .find(candidate => candidate.trimStart().startsWith(DOCUMENTARY_RESEARCH_CONTEXT_MARKER));
  if (!line) return undefined;
  const serialized = line.slice(line.indexOf(DOCUMENTARY_RESEARCH_CONTEXT_MARKER) + DOCUMENTARY_RESEARCH_CONTEXT_MARKER.length).trim();
  try {
    const parsed = documentaryResearchContextSchema.safeParse(JSON.parse(serialized));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const STAGED_STORY_PROVIDER_CAPACITY_RETRY_BACKOFFS_MS = [15_000, 30_000];

function isTransientStoryProviderCapacityError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? ""))
    .toLowerCase();
  return (
    message.includes("would exceed your available credits") &&
    message.includes("in-flight requests")
  );
}

/** Retry provider-side temporary in-flight credit capacity before failing a saved story draft. */
export async function callStagedStoryPlannerWithCapacityRetry<T>(
  params: CallLLMStructuredParams<T>,
): Promise<CallLLMStructuredResult<T>> {
  let retryIndex = 0;
  while (true) {
    try {
      return await callLLMStructured(params);
    } catch (error) {
      const delayMs = STAGED_STORY_PROVIDER_CAPACITY_RETRY_BACKOFFS_MS[retryIndex];
      if (!isTransientStoryProviderCapacityError(error) || delayMs === undefined) {
        throw error;
      }
      retryIndex += 1;
      console.info("[stagedStoryPlanner] retrying temporary provider capacity error", {
        attempt: retryIndex + 1,
        delayMs,
      });
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
}

function isExactShotCountSchemaMismatch(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const issues = (error as { zodErrors?: { issues?: unknown[] } }).zodErrors
    ?.issues;
  if (!Array.isArray(issues)) return false;
  return issues.some(issue => {
    if (!issue || typeof issue !== "object") return false;
    const candidate = issue as {
      code?: unknown;
      exact?: unknown;
      path?: unknown;
    };
    return (
      Array.isArray(candidate.path) &&
      candidate.path.length === 1 &&
      candidate.path[0] === "shots" &&
      (candidate.code === "too_small" || candidate.code === "too_big") &&
      candidate.exact === true
    );
  });
}

function normalizeStagedCreativeStringList(
  value: unknown,
  maxItems: number,
  maxLength: number,
): string[] {
  let candidates: unknown = value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed: unknown = JSON.parse(trimmed);
      candidates = Array.isArray(parsed) || typeof parsed === "string"
        ? parsed
        : [trimmed];
    } catch {
      candidates = [trimmed];
    }
  }
  if (typeof candidates === "string") candidates = [candidates];
  if (!Array.isArray(candidates)) return [];
  return candidates
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim().slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizeStagedCreativeMetadata(value: unknown):
  | StagedStoryArcPlan["creativeMetadata"]
  | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const source = value as Record<string, unknown>;
  const fields = [
    "presentationStyle",
    "creativeFormat",
    "narrativeApproach",
    "narrativePattern",
    "narrativeDynamics",
    "hookType",
    "comedyStyle",
    "knowledgeTopic",
    "contentSubTone",
    "productIntegrationStrategy",
    "productExposureLevel",
    "visualEntertainmentFormat",
    "narrationMode",
    "narrationVoiceProfile",
    "documentaryMascotName",
    "documentaryMascotDescription",
    "plotStructure",
    "audioMode",
    "musicDirection",
    "soundDesignDirection",
  ] as const;
  const normalized: Record<string, unknown> = Object.fromEntries(
    fields
      .map(key => [key, typeof source[key] === "string" ? source[key].trim().slice(0, 240) : ""] as const)
      .filter(([, text]) => Boolean(text))
  );
  const visualEventTypes = normalizeStagedCreativeStringList(
    source.visualEventTypes,
    12,
    100,
  );
  if (visualEventTypes.length > 0) normalized.visualEventTypes = visualEventTypes;
  const visualEvents = normalizeStagedCreativeStringList(
    source.visualEvents,
    24,
    160,
  );
  if (visualEvents.length > 0) normalized.visualEvents = visualEvents;
  return Object.keys(normalized).length
    ? normalized as StagedStoryArcPlan["creativeMetadata"]
    : undefined;
}

function documentaryMascotContextFromGuidance(
  guidance: string | null | undefined,
): Pick<NonNullable<StagedStoryArcPlan["creativeMetadata"]>,
  "documentaryMascotName" | "documentaryMascotDescription"> {
  const match = guidance?.match(
    /^\s*Mascot identity and appearance:\s*([^;\r\n]{1,120});\s*([^\r\n]{1,500})/im,
  );
  if (!match) return {};
  const name = clean(match[1]).slice(0, 120);
  const description = clean(match[2]).slice(0, 500);
  return name
    ? {
        documentaryMascotName: name,
        ...(description ? { documentaryMascotDescription: description } : {}),
      }
    : {};
}

function attachTrustedCreativeContext(input: {
  metadata: StagedStoryArcPlan["creativeMetadata"] | undefined;
  cast?: StagedCastMember[];
  durationSeconds?: number;
  pageDnaSnapshotId?: string;
  experimentId?: string;
}): StagedStoryArcPlan["creativeMetadata"] | undefined {
  const characterIds = Array.from(new Set(
    (input.cast ?? []).map(member => clean(member.castId)).filter(Boolean)
  )).slice(0, 30);
  const context = {
    ...(characterIds.length ? { characterIds } : {}),
    ...(Number.isFinite(input.durationSeconds) && Number(input.durationSeconds) > 0
      ? { durationSeconds: Math.round(Number(input.durationSeconds)) }
      : {}),
    ...(clean(input.pageDnaSnapshotId)
      ? { pageDnaSnapshotId: clean(input.pageDnaSnapshotId).slice(0, 120) }
      : {}),
    ...(clean(input.experimentId)
      ? { experimentId: clean(input.experimentId).slice(0, 120) }
      : {}),
  };
  if (!input.metadata && Object.keys(context).length === 0) return undefined;
  return { ...(input.metadata ?? {}), ...context };
}

function isVisualOnlyNarration(value: unknown): boolean {
  return typeof value === "string" &&
    /visual[\s_-]*only|dialogue[\s_-]*free|silent|ไม่มีบทพูด|เล่าผ่านภาพ|เล่าด้วยภาพ(?:เงียบ|อย่างเดียว)?/i.test(value);
}

function explicitlyRequestsVisualOnlyStory(value: unknown): boolean {
  return typeof value === "string" &&
    /visual[\s_-]*only|dialogue[\s_-]*free|no\s+(?:spoken\s+)?dialogue|silent(?:\s+(?:story|short|film|visual))?|ไม่มีบทพูด|เล่าผ่านภาพ|เล่าด้วยภาพ(?:เงียบ|อย่างเดียว)?/i.test(value);
}

function stagedCreativePromptLines(
  metadata: StagedStoryArcPlan["creativeMetadata"],
  language: "th" | "en",
): string[] {
  if (!metadata) return [];
  const thai = language === "th";
  const textFields: Array<[string | undefined, string, string]> = [
    [metadata.creativeFormat, "Creative format", "รูปแบบครีเอทีฟ"],
    [metadata.narrativePattern, "Narrative pattern", "โครงสร้างการเล่า"],
    [metadata.narrativeDynamics, "Narrative dynamics direction", "แนวทางพลวัตเรื่อง"],
    [metadata.hookType, "Hook approach", "รูปแบบ Hook"],
    [metadata.comedyStyle, "Comedy style", "สไตล์ตลก"],
    [metadata.narrationMode, "Narration mode", "วิธีเล่า/บรรยาย"],
    [metadata.plotStructure, "Plot structure", "โครงพล็อต"],
  ];
  const lines = textFields.flatMap(([value, englishLabel, thaiLabel]) => {
    const normalized = clean(value);
    if (!normalized) return [];
    const label = thai ? thaiLabel : englishLabel;
    return [`${label}: ${normalized}`];
  });
  const visualEvents = (metadata.visualEvents ?? []).map(clean).filter(Boolean);
  if (visualEvents.length) {
    lines.push(`${thai ? "เหตุการณ์ภาพ" : "Visual events"}: ${visualEvents.join(", ")}`);
  }
  if (isVisualOnlyNarration(metadata.narrationMode)) {
    lines.push(thai
      ? "เล่าด้วยภาพเท่านั้น: ไม่มีบทพูดหรือเสียงบรรยาย ไม่ต้องขยับปาก ให้การกระทำ องค์ประกอบภาพ และบรรยากาศเล่าเรื่อง"
      : "Visual-only story: no dialogue or narration and no lip-sync. Let action, composition, and atmosphere carry the story.");
  }
  return lines;
}

function documentaryShotSourceLines(
  plan: StagedStoryArcPlan,
  shot: StagedStoryArcShot,
  language: "th" | "en"
): string[] {
  const research = plan.creativeMetadata?.documentaryResearch;
  if (!research || !shot.sourceRefs?.length) return [];
  const sources = research.sources.filter(source =>
    shot.sourceRefs?.includes(source.sourceId)
  );
  if (sources.length === 0) return [];
  return [
    language === "th"
      ? `แหล่งอ้างอิงของสาระช็อตนี้ (ใช้เป็นบริบทตรวจความถูกต้อง ห้ามสร้าง URL หรือข้อความอ้างอิงลงในภาพ): ${sources.map(source => `[${source.sourceId}] ${source.title} (${source.publisher}) ${source.url}`).join("; ")}`
      : `Evidence sources for this shot (factual context only; do not render URLs or citations as image text): ${sources.map(source => `[${source.sourceId}] ${source.title} (${source.publisher}) ${source.url}`).join("; ")}`,
  ];
}

const STAGED_STORY_PLAN_PRODUCT_DESCRIPTION_MAX_CHARS = 500;

function boundStagedStoryPlanProductDescription(
  value: string | null | undefined
): string {
  const description = clean(value);
  if (description.length <= STAGED_STORY_PLAN_PRODUCT_DESCRIPTION_MAX_CHARS) {
    return description;
  }
  let bounded = "";
  for (const character of description) {
    if (
      bounded.length + character.length >
      STAGED_STORY_PLAN_PRODUCT_DESCRIPTION_MAX_CHARS - 1
    ) {
      break;
    }
    bounded += character;
  }
  return `${bounded.trimEnd()}…`;
}

function buildStagedStoryPlanSummary(input: {
  summary?: string | null;
  selectedConcept?: StagedStoryConceptOption;
  shots: Array<{
    title?: string | null;
    storySummary?: string | null;
    visualSummary?: string | null;
  }>;
}): string {
  const authoredSummary = clean(input.summary);
  const shotSummary = input.shots
    .map((shot, index) => {
      const title = clean(shot.title) || `Shot ${index + 1}`;
      const summary = clean(shot.storySummary) || clean(shot.visualSummary);
      return summary ? `${title}: ${summary}` : "";
    })
    .filter(Boolean)
    .join(" ");
  const summary = authoredSummary || shotSummary || clean(input.selectedConcept?.storySummary);
  let boundedSummary = "";
  for (const character of summary) {
    if (boundedSummary.length + character.length > 500) break;
    boundedSummary += character;
  }
  return boundedSummary.trimEnd();
}

export type StagedStoryArcProduct = {
  productId: string;
  productName: string;
  description?: string | null;
  specs?: Record<string, unknown>;
  imageUrls: string[];
};

// A single uploaded/selected cast member. Cast roles control story function
// and staging. In Visual Entertainment, every selected adult is eligible to
// speak regardless of role; product-review flows keep the host/guest contract.
export type StagedCastMember = {
  castId: string; // "cast-1" .. "cast-5"
  name: string; // spoken name in the script
  source: "uploaded" | "vd_character";
  vdCharacterId?: string;
  vdSeriesId?: string;
  // host = opens/asks, guest = answers/reviews, support = present with a beat
  role: MarketplaceCharacterCastRole;
  descriptor?: string;
  ageRange?: string | null;
  /** User-editable character-level voice description; never a provider voice ID. */
  voiceProfile?: string;
  /** Optional context read from the already-selected Vertical Drama profile. */
  occupation?: string;
  personality?: string;
  relationshipContext?: string;
  wardrobeContext?: string;
  /** Opt-in wardrobe continuity authored from Drama Series cast selection. */
  storyWardrobeContinuity?: boolean;
  /** Costume direction used only when story wardrobe continuity is enabled. */
  storyWardrobeStyle?: MarketplaceStoryWardrobeStyle;
  /** Explicit minor grounding — see `project_marketplace_minor_safety_qa_grounding`.
   *  `undefined` stays unknown, which downstream treats conservatively. */
  depictsMinor?: boolean;
  imageIndex: number; // position in referenceImageUrls -> @Image{imageIndex}
};

/** A stated under-18 age or explicit minor flag always removes dialogue rights. */
export function isStagedCastMemberMinor(
  member: Pick<StagedCastMember, "ageRange" | "depictsMinor">
): boolean {
  if (member.depictsMinor === true) return true;
  const age = clean(member.ageRange)
    .slice(0, 80)
    .normalize("NFKC")
    .toLocaleLowerCase();
  if (!age) return false;
  if (
    /\b(?:minor|child|children|kid|teen|teenager|underage|under\s*18|below\s*18|younger\s+than\s+18)\b|<\s*18|เด็ก|เยาวชน|วัยรุ่น|ผู้เยาว์|ต่ำกว่า\s*18/.test(
      age
    )
  ) {
    return true;
  }
  if (/\b(?:late|mid|early)\s+teens\b/.test(age)) return true;
  const statedAges = Array.from(age.matchAll(/\d+(?:\.\d+)?/g), match =>
    Number(match[0])
  ).filter(Number.isFinite);
  return statedAges.some(value => value < 18);
}

function normalizeStagedCastName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/** Remove named minor dialogue lines before any video or voiceover dispatch. */
export function removeStagedMinorDialogueLines(
  dialogue: string,
  cast: readonly StagedCastMember[] | null | undefined
): string {
  const normalizedDialogue = normalizeStagedDialogueTranscript(dialogue);
  const minorNames = new Set(
    (cast ?? [])
      .filter(isStagedCastMemberMinor)
      .map(member => normalizeStagedCastName(member.name))
  );
  if (minorNames.size === 0) return normalizedDialogue;
  return normalizedDialogue
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => {
      const match = line.match(/^([^:\n]{1,100}):\s*.+$/);
      return !match || !minorNames.has(normalizeStagedCastName(match[1]!));
    })
    .join("\n");
}

export type StagedConversationMode =
  | "solo"
  | "two_person_conversation"
  | "multi_person_conversation";

/** Product-review dialogue leads: at most one host and one guest, in that
 * order. Visual Entertainment uses `selectStagedDialogueCast` to include all
 * selected adults regardless of staging role. */
export function selectStagedLeadCast(
  cast: StagedCastMember[] | null | undefined
): StagedCastMember[] {
  const members = (cast ?? []).filter(member => !isStagedCastMemberMinor(member));
  const host = members.find(member => member.role === "host");
  const guest = members.find(member => member.role === "guest");
  return [host, guest].filter((member): member is StagedCastMember => !!member);
}

/** Resolve the dialogue roster for a content mode. Visual Entertainment and
 * Documentary & Visual Explainer use every selected adult as an eligible
 * speaker; product-review flows retain the host/guest contract. */
export function selectStagedDialogueCast(
  cast: StagedCastMember[] | null | undefined,
  contentMode: MarketplaceAutoReviewContentMode = "product_review"
): StagedCastMember[] {
  if (
    contentMode === "visual_entertainment" ||
    contentMode === "documentary_visual_explainer"
  ) {
    return (cast ?? []).filter(member => !isStagedCastMemberMinor(member));
  }
  return selectStagedLeadCast(cast);
}

export function requiresStagedCastDialogueCoverage(
  cast: StagedCastMember[] | null | undefined,
  contentMode: MarketplaceAutoReviewContentMode,
  explicitlyRequestsSilence = false
): boolean {
  return contentMode === "visual_entertainment" &&
    !explicitlyRequestsSilence &&
    selectStagedDialogueCast(cast, contentMode).length >= 2;
}

/** Cast whose staging role is supportive or minor. Adult support members may
 * speak in Visual Entertainment; minors remain non-speaking. */
export function selectStagedSupportingCast(
  cast: StagedCastMember[] | null | undefined
): StagedCastMember[] {
  return (cast ?? []).filter(
    member =>
      isStagedCastMemberMinor(member) || !isMarketplaceCastLeadRole(member.role)
  );
}

/** Resolve transcript speakers, falling back to the sole eligible adult speaker
 * for legacy solo-narration transcripts that store plain text without labels.
 * A non-empty solo narration still needs a visual speaker binding before a
 * video prompt can be treated as ready. */
export function getStagedDialogueSpeakerLabels(
  dialogue: unknown,
  cast: StagedCastMember[] | null | undefined,
  castInShot?: readonly string[] | null
): string[] {
  const safeDialogue = removeStagedMinorDialogueLines(
    typeof dialogue === "string" ? dialogue : "",
    cast
  );
  const speakers = parseSpeakerNamedDialogue(
    safeDialogue,
    cast?.map(member => member.name)
  )?.map(line => line.speakerName) ?? [];
  if (speakers.length > 0 || !safeDialogue.trim()) {
    return Array.from(
      new Map(
        speakers.map(
          speaker => [normalizeStagedCastName(speaker), speaker] as const
        )
      ).values()
    );
  }
  if (Array.isArray(castInShot)) {
    const adultsInShot = (cast ?? []).filter(
      member =>
        !isStagedCastMemberMinor(member) &&
        castInShot.includes(member.castId) &&
        member.name.trim()
    );
    if (adultsInShot.length === 1) return [adultsInShot[0]!.name.trim()];
    return [];
  }
  const dialogueRoster = selectStagedDialogueCast(cast);
  return dialogueRoster.length === 1 &&
    dialogueRoster[0]!.name.trim() &&
    (!castInShot?.length || castInShot.includes(dialogueRoster[0]!.castId))
    ? [dialogueRoster[0]!.name.trim()]
    : [];
}

type StagedSupportingBeatInput = StagedSupportingBeat | string;

/**
 * Providers occasionally flatten a supporting beat object to a plain action
 * string even though the skill contract asks for `{ castId, action }`. Recover
 * that shorthand only when its owner is unambiguous from the shot's cast list
 * (or there is exactly one supporting member in the whole roster). If it is
 * ambiguous, omit the unsupported extras instead of assigning an action to the
 * wrong person or failing the entire story plan.
 */
function normalizeStagedSupportingBeatInputs(params: {
  beats: StagedSupportingBeatInput[];
  castInShot?: string[];
  cast: StagedCastMember[];
}): {
  beats: StagedSupportingBeat[];
  castInShot?: string[];
  droppedAmbiguousBeatCount: number;
  droppedNonSupportingCastIds: string[];
} {
  const supportIds = new Set(
    selectStagedSupportingCast(params.cast).map(member => member.castId)
  );
  const knownCastIds = new Set(params.cast.map(member => member.castId));
  const explicitBeats = params.beats.filter(
    (beat): beat is StagedSupportingBeat => typeof beat !== "string"
  );
  const droppedNonSupportingCastIds = Array.from(
    new Set(
      explicitBeats
        .filter(
          beat => knownCastIds.has(beat.castId) && !supportIds.has(beat.castId)
        )
        .map(beat => beat.castId)
    )
  );
  // Leads can appear in castInShot, but supportingBeats are reserved for the
  // non-speaking tier. A misclassified lead beat should not invalidate the
  // entire story draft; unknown cast IDs remain intact for roster validation.
  const validExplicitBeats = explicitBeats.filter(
    beat => !knownCastIds.has(beat.castId) || supportIds.has(beat.castId)
  );
  const shorthandActions = params.beats
    .filter((beat): beat is string => typeof beat === "string")
    .map(clean)
    .filter(Boolean);
  const explicitSupportIds = new Set(
    explicitBeats
      .filter(beat => supportIds.has(beat.castId))
      .map(beat => beat.castId)
  );
  let normalizedCastInShot = params.castInShot
    ? [...params.castInShot]
    : undefined;
  if (!normalizedCastInShot && explicitSupportIds.size > 0) {
    normalizedCastInShot = [];
  }
  if (normalizedCastInShot) {
    for (const castId of explicitSupportIds) {
      if (!normalizedCastInShot.includes(castId)) {
        normalizedCastInShot.push(castId);
      }
    }
  }
  const visibleSupportIds = (normalizedCastInShot ?? []).filter(
    (castId, index, values) =>
      supportIds.has(castId) && values.indexOf(castId) === index
  );
  let unassignedVisibleSupportIds = visibleSupportIds.filter(
    castId => !explicitSupportIds.has(castId)
  );

  // A single supporting actor plus one shorthand beat is a safe recovery even
  // when the model forgot to repeat that actor in castInShot.
  if (
    unassignedVisibleSupportIds.length === 0 &&
    shorthandActions.length === 1 &&
    supportIds.size === 1
  ) {
    const onlySupportId = params.cast.find(member =>
      supportIds.has(member.castId)
    )?.castId;
    if (onlySupportId && !explicitSupportIds.has(onlySupportId)) {
      unassignedVisibleSupportIds = [onlySupportId];
      if (!normalizedCastInShot) normalizedCastInShot = [];
      if (!normalizedCastInShot.includes(onlySupportId)) {
        normalizedCastInShot.push(onlySupportId);
      }
    }
  }

  const canMapByShotOrder =
    shorthandActions.length > 0 &&
    shorthandActions.length === unassignedVisibleSupportIds.length;
  const beats = [...validExplicitBeats];
  if (canMapByShotOrder) {
    shorthandActions.forEach((action, index) => {
      const castId = unassignedVisibleSupportIds[index];
      if (castId) beats.push({ castId, action });
    });
  }

  let droppedAmbiguousBeatCount = 0;
  if (shorthandActions.length > 0 && !canMapByShotOrder) {
    droppedAmbiguousBeatCount = shorthandActions.length;
    if (normalizedCastInShot) {
      const supportedIdsWithActions = new Set([...explicitSupportIds]);
      for (const castId of [...normalizedCastInShot]) {
        if (supportIds.has(castId) && !supportedIdsWithActions.has(castId)) {
          normalizedCastInShot.splice(normalizedCastInShot.indexOf(castId), 1);
        }
      }
    }
  }

  return {
    beats,
    ...(normalizedCastInShot ? { castInShot: normalizedCastInShot } : {}),
    droppedAmbiguousBeatCount,
    droppedNonSupportingCastIds,
  };
}

/**
 * Keep every selected character visible at least once in the storyboard, and
 * require a meaningful silent action whenever a supporting character is in a
 * shot. Existing model-authored actions win; the small generic fallback keeps
 * a selected character from disappearing from the entire storyboard when the
 * planner omits them.
 */
export function enforceSupportingBeats<
  T extends {
    castInShot?: string[];
    supportingBeats?: StagedSupportingBeat[];
  },
>(params: {
  shots: T[];
  cast: StagedCastMember[] | null | undefined;
  language?: "th" | "en";
}): { shots: T[]; droppedCastIdsByShot: Record<number, string[]> } {
  const cast = params.cast ?? [];
  const knownCastIds = new Set(cast.map(member => member.castId));
  const supporting = selectStagedSupportingCast(cast);
  const supportingIds = new Set(supporting.map(member => member.castId));
  if (cast.length === 0) {
    return { shots: params.shots, droppedCastIdsByShot: {} };
  }
  if (
    supporting.length === 0 &&
    cast.every(member =>
      params.shots.some(
        shot =>
          !Array.isArray(shot.castInShot) ||
          shot.castInShot.includes(member.castId)
      )
    )
  ) {
    return { shots: params.shots, droppedCastIdsByShot: {} };
  }

  const fallbackActionFor = (member: StagedCastMember): string => {
    if (params.language === "en") {
      return isStagedCastMemberMinor(member)
        ? "stands near a supervising adult and quietly observes without touching or using the product"
        : "is present and shows a quiet reaction that fits the moment";
    }
    return isStagedCastMemberMinor(member)
      ? "ยืนอยู่ใกล้ผู้ใหญ่และสังเกตการณ์อย่างเงียบ ๆ โดยไม่สัมผัสหรือใช้สินค้า"
      : "อยู่ในฉากและแสดงปฏิกิริยาเงียบ ๆ ที่สอดคล้องกับเหตุการณ์";
  };

  const normalizedShots = params.shots.map((shot, index) => {
    const originalCastInShot = Array.isArray(shot.castInShot)
      ? shot.castInShot
      : cast.map(member => member.castId);
    const unknownCastId = originalCastInShot.find(
      castId => !knownCastIds.has(castId)
    );
    if (unknownCastId) {
      throw new Error(
        `STAGED_CAST_MEMBER_NOT_FOUND:shot-${index + 1}:${unknownCastId}`
      );
    }
    const present = new Set(originalCastInShot);
    const beatByCastId = new Map<string, StagedSupportingBeat>();
    const missingActionIds: string[] = [];
    for (const beat of shot.supportingBeats ?? []) {
      if (!supportingIds.has(beat.castId)) {
        throw new Error(
          `STAGED_SUPPORTING_BEAT_CAST_INVALID:shot-${index + 1}:${beat.castId}`
        );
      }
      if (beatByCastId.has(beat.castId)) {
        throw new Error(
          `STAGED_SUPPORTING_BEAT_DUPLICATE:shot-${index + 1}:${beat.castId}`
        );
      }
      // An authored beat also declares that its character is visible here.
      present.add(beat.castId);
      const action = clean(beat.action);
      if (action) {
        beatByCastId.set(beat.castId, { castId: beat.castId, action });
      } else {
        missingActionIds.push(beat.castId);
      }
    }

    const droppedCastIds = new Set(missingActionIds);
    const castInShot = new Set(present);
    for (const member of supporting) {
      if (!present.has(member.castId)) continue;
      if (!beatByCastId.has(member.castId)) {
        beatByCastId.set(member.castId, {
          castId: member.castId,
          action: fallbackActionFor(member),
        });
        droppedCastIds.add(member.castId);
      }
    }

    return { shot, castInShot, beatByCastId, droppedCastIds };
  });

  // Pick the least crowded shot for any selected character the model omitted
  // from the entire plan. Ties stay in story order, so the first suitable shot
  // is deterministic. A minor's image prompt separately requires adult
  // supervision in the same frame.
  for (const member of cast) {
    if (normalizedShots.some(shot => shot.castInShot.has(member.castId))) {
      continue;
    }
    if (normalizedShots.length === 0) continue;
    let target = normalizedShots[0]!;
    for (const candidate of normalizedShots.slice(1)) {
      if (candidate.castInShot.size < target.castInShot.size) target = candidate;
    }
    target.castInShot.add(member.castId);
    if (supportingIds.has(member.castId)) {
      target.beatByCastId.set(member.castId, {
        castId: member.castId,
        action: fallbackActionFor(member),
      });
      target.droppedCastIds.add(member.castId);
    }
  }

  // A minor must share the frame with an adult selected character whenever
  // the roster contains one; the generated prompt also names that supervision
  // requirement explicitly.
  const adultGuardian = cast.find(member => !isStagedCastMemberMinor(member));
  if (adultGuardian) {
    for (const shot of normalizedShots) {
      if (
        shot.castInShot.has(adultGuardian.castId) ||
        !supporting.some(
          member =>
            isStagedCastMemberMinor(member) && shot.castInShot.has(member.castId)
        )
      ) {
        continue;
      }
      shot.castInShot.add(adultGuardian.castId);
    }
  }

  const droppedCastIdsByShot: Record<number, string[]> = {};
  const shots = normalizedShots.map((normalized, index) => {
    const orderedCastInShot = cast
      .map(member => member.castId)
      .filter(castId => normalized.castInShot.has(castId));
    const supportingBeats = Array.from(normalized.beatByCastId.values());
    const droppedCastIds = supporting
      .map(member => member.castId)
      .filter(castId => normalized.droppedCastIds.has(castId));
    if (droppedCastIds.length > 0) {
      droppedCastIdsByShot[index] = droppedCastIds;
    }
    return {
      ...normalized.shot,
      castInShot: orderedCastInShot,
      ...(supportingBeats.length > 0 ? { supportingBeats } : {}),
    };
  });

  // Preserve the historical fast path when a lead-only cast is already
  // represented; older runs keep their original object identity and payload.
  if (
    supporting.length === 0 &&
    shots.every((shot, index) =>
      JSON.stringify(shot) === JSON.stringify(params.shots[index])
    )
  ) {
    return { shots: params.shots, droppedCastIdsByShot: {} };
  }

  return { shots, droppedCastIdsByShot };
}

export type StagedDialogueTurn = {
  castId: string;
  speakerName: string;
  line: string;
};

export function assertStagedDialogueTurnLeadCoverage(
  turns: readonly Pick<StagedDialogueTurn, "castId">[],
  leadCast: readonly StagedCastMember[],
  shotId: number
): void {
  const spokenCastIds = new Set(turns.map(turn => turn.castId));
  const missingLead = leadCast.find(member => !spokenCastIds.has(member.castId));
  if (missingLead) {
    throw new Error(
      `STAGED_STORY_PLAN_DIALOGUE_LEAD_MISSING:shot-${shotId}:${missingLead.castId}`
    );
  }
}

export function includeStagedLeadCastInShot(
  declaredCastInShot: readonly string[] | undefined,
  leadCast: readonly StagedCastMember[]
): string[] {
  return Array.from(
    new Set([
      ...(declaredCastInShot ?? []),
      ...leadCast.map(member => member.castId),
    ])
  );
}

/**
 * What a SUPPORTING character does in one shot
 * (`planning/marketplace-four-character-cast/plan.md` §3).
 *
 * The user's requirement in their own words: a supporting character may or may
 * not speak, but must never be "แค่นั่งเฉย ๆ ไม่ส่งเสริมเรื่องราวใด ๆ" — they have
 * to raise the atmosphere, add a story beat, or pull the viewer's emotion.
 * Their examples were a child playing with the product without a line, and an
 * extra who says "ฉันก็ใช้อันนี้นะ".
 *
 * `action` is therefore REQUIRED and `line` is optional — the inverse of a
 * dialogue turn. A supporting character with no action is not rendered into
 * that shot at all (see `enforceSupportingBeats`), which is how "no idling" is
 * guaranteed without ever failing the run.
 */
export type StagedSupportingBeat = {
  castId: string;
  /** Physical business / reaction that serves the story. Authored by the model. */
  action: string;
  /** Optional short line. Never displaces a lead's dialogue turn. */
  line?: string;
};

/**
 * A cast member's descriptor, defaulted from their ROLE when the user did not
 * supply one (`planning/marketplace-four-character-cast/plan.md`).
 *
 * An uploaded photo carries no identity the system can read — unlike a Drama
 * Series pick, which brings occupation/personality from the series bible. So
 * without a default the planner sees a bare name and writes a generic script.
 * The role already says what each person is FOR, so that is what the default
 * states: the host presents/demonstrates, the guest assists and responds,
 * supporting characters add colour. This is a FACT restated from the role, not
 * invented character content — the moment the user types their own descriptor
 * it wins outright.
 *
 * Emitted in the run's own language so it never injects Thai into an English
 * script (or vice versa).
 */
export function resolveStagedCastDescriptor(
  member: Pick<StagedCastMember, "role" | "descriptor">,
  language: "th" | "en"
): string {
  const authored = clean(member.descriptor);
  if (authored) return authored;
  if (language === "th") {
    return member.role === "host"
      ? "ผู้บรรยาย/สาธิตสินค้าเป็นหลัก"
      : member.role === "guest"
        ? "ผู้ช่วย — ตอบรับ ถาม และเสริมการสาธิต"
        : "ตัวประกอบ — ช่วยเสริมบรรยากาศและเรื่องราว";
  }
  return member.role === "host"
    ? "primary presenter / product demonstrator"
    : member.role === "guest"
      ? "assistant — responds, asks, and supports the demonstration"
      : "supporting presence — adds atmosphere and story beats";
}

/**
 * Derive the conversation mode from the content-specific dialogue roster.
 * Product-review flows retain host/guest leads; Visual Entertainment counts
 * every selected adult, including support-role characters.
 */
export function resolveStagedConversationMode(
  cast: StagedCastMember[] | null | undefined,
  contentMode: MarketplaceAutoReviewContentMode = "product_review"
): StagedConversationMode {
  const speakerCount = selectStagedDialogueCast(cast, contentMode).length;
  if (speakerCount >= 3) return "multi_person_conversation";
  if (speakerCount === 2) return "two_person_conversation";
  return "solo";
}

/**
 * Flatten dialogue turns into the legacy single-string `dialogue` rendering
 * (`"Name: line"` joined by newlines). `dialogue` remains the source of truth
 * for hashes, TTS joins, and UI display — this is purely a rendering helper.
 */
export function renderStagedDialogueFromTurns(
  turns: StagedDialogueTurn[]
): string {
  return turns
    .map(
      turn =>
        `${turn.speakerName}: ${normalizeStagedSpeakerLine(turn.speakerName, turn.line)}`
    )
    .join("\n");
}

function parseSpeakerNamedDialogue(
  dialogue: string,
  knownSpeakerNames: readonly string[] = []
): Array<{ speakerName: string; line: string }> | undefined {
  const lines = normalizeStagedDialogueTranscript(dialogue)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return undefined;
  const escapedNames = Array.from(
    new Set(knownSpeakerNames.map(name => clean(name)).filter(Boolean))
  )
    .sort((left, right) => right.length - left.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parsed = lines.flatMap(line => {
    const inlinePattern = escapedNames.length
      ? new RegExp(`(^|\\s)(${escapedNames.join("|")})[:：]\\s*`, "giu")
      : undefined;
    const inlineMatches = inlinePattern
      ? Array.from(line.matchAll(inlinePattern))
      : [];
    if (inlineMatches.length > 1) {
      const firstMatch = inlineMatches[0]!;
      if (line.slice(0, firstMatch.index ?? 0).trim()) return [null];
      return inlineMatches.map((match, index) => {
        const lineStart = (match.index ?? 0) + match[0].length;
        const lineEnd = inlineMatches[index + 1]?.index ?? line.length;
        const speakerName = match[2]?.trim();
        const spokenLine = line.slice(lineStart, lineEnd).trim();
        return speakerName && spokenLine ? { speakerName, line: spokenLine } : null;
      });
    }
    const match = line.match(/^([^:\n]{1,100})[:：]\s*(.+)$/);
    const speakerName = match?.[1]?.trim();
    const spokenLine = match?.[2]?.trim();
    return [speakerName && spokenLine ? { speakerName, line: spokenLine } : null];
  });
  return parsed.every(
    (line): line is { speakerName: string; line: string } => !!line
  )
    ? parsed
    : undefined;
}

/**
 * Resolve the editable `Name: line` transcript back to the cast IDs. The
 * transcript is canonical after a user edit; persisted turns are only a
 * derived convenience and must never keep an older version alive.
 */
export function parseStagedDialogueTurns(
  dialogue: string,
  cast: readonly StagedCastMember[] | null | undefined
): StagedDialogueTurn[] | undefined {
  const parsed = parseSpeakerNamedDialogue(
    dialogue,
    cast?.map(member => member.name)
  );
  if (!parsed || !cast?.length) return undefined;
  const normalizedName = (value: string) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const memberByName = new Map(
    cast.map(member => [normalizedName(member.name), member])
  );
  const resolved = parsed.map(line => {
    const member = memberByName.get(normalizedName(line.speakerName));
    return member
      ? { castId: member.castId, speakerName: member.name, line: line.line }
      : null;
  });
  return resolved.every((turn): turn is StagedDialogueTurn => !!turn)
    ? resolved
    : undefined;
}

/** Find selected dialogue cast members who never speak anywhere in the story.
 * Coverage is story-wide: a character can be silent in an individual shot. */
export function getMissingStagedDialogueSpeakerIds(
  shots: readonly Pick<StagedStoryArcShot, "dialogue" | "dialogueTurns">[],
  speakerCast: readonly StagedCastMember[],
  cast: readonly StagedCastMember[]
): string[] {
  const spokenCastIds = new Set<string>();
  for (const shot of shots) {
    for (const turn of shot.dialogueTurns ?? []) {
      if (speakerCast.some(member => member.castId === turn.castId)) {
        spokenCastIds.add(turn.castId);
      }
    }
    for (const turn of parseStagedDialogueTurns(shot.dialogue ?? "", cast) ?? []) {
      if (speakerCast.some(member => member.castId === turn.castId)) {
        spokenCastIds.add(turn.castId);
      }
    }
  }
  return speakerCast
    .filter(member => !spokenCastIds.has(member.castId))
    .map(member => member.castId);
}

export type StagedStoryArcShot = {
  storyOverlay?: PlannedOverlay;
  shotId: number;
  title: string;
  storySummary: string;
  visualSummary: string;
  /** User-approved per-shot override used by video prompt generation. */
  approvedShotAction?: string;
  /** True only when the specific marketplace product is physically visible
   * in this shot. New plans always author this; older plans infer it from the
   * visual direction so dialogue alone cannot pull the product into frame. */
  productInShot?: boolean;
  /** Optional authored direction kept separate so later prompt stages do not
   * flatten every shot into the same static camera/movement defaults. */
  cameraDirection?: string;
  movementDirection?: string;
  transition?: string;
  /** Free-form planner notes; these are not a closed narrative enum. */
  learningPoint?: string;
  /** Citation IDs from the approved documentary research brief for this shot. */
  sourceRefs?: string[];
  visualRole?: string;
  productRole?: string;
  dialogue: string;
  durationSeconds: number;
  // Additive (opt-in): populated when the plan uses cast dialogue. Absent
  // turns stay exactly as they were for legacy and solo-narration plans.
  dialogueTurns?: StagedDialogueTurn[];
  castInShot?: string[];
  /** Per-shot business for the supporting tier. See `StagedSupportingBeat`. */
  supportingBeats?: StagedSupportingBeat[];
  /** Optional local creative direction; absent in legacy plans. */
  emotionalDirection?: MarketplaceAutoReviewSceneDirection;
  /** Explicit user override for this shot only; absent keeps the clip plan. */
  emotionalDirectionOverride?: MarketplaceAutoReviewEmotionalDirectionConfig | null;
};

export type StagedDialogueQcIssue =
  | "none"
  | "awkward_wording"
  | "written_or_promotional"
  | "weak_response";

export type StagedDialogueQcReview = {
  shotId: number;
  verdict: "natural" | "revised";
  issue: StagedDialogueQcIssue;
  dialogue?: string;
  dialogueTurns?: Array<{ castId: string; line: string }>;
};

const stagedDialogueQcIssueSchema = z.enum([
  "none",
  "awkward_wording",
  "written_or_promotional",
  "weak_response",
]);

const stagedDialogueQcReviewSchema = z
  .object({
    shotId: z.number().int().min(1),
    verdict: z.enum(["natural", "revised"]),
    issue: stagedDialogueQcIssueSchema,
    dialogue: z.string().trim().min(1).max(320).optional(),
    dialogueTurns: z
      .array(
        z
          .object({
            castId: z.string().trim().min(1).max(80),
            line: z.string().trim().min(1).max(320),
          })
          .strict()
      )
      .min(1)
      .max(18)
      .optional(),
  })
  .strict();

const stagedDialogueQcShotCandidateSchema = z
  .object({
    shotId: z.number().int().min(1),
    issue: stagedDialogueQcIssueSchema.optional(),
    dialogue: z.string().trim().min(1).max(320).nullable().optional(),
    dialogueTurns: z
      .array(
        z
          .object({
            castId: z.string().trim().min(1).max(80).optional(),
            line: z.string().trim().min(1).max(320),
          })
          .passthrough()
      )
      .min(1)
      .max(18)
      .optional(),
  })
  .passthrough();

function buildStagedDialogueQcResponseSchema(
  shots: StagedStoryArcShot[],
  conversationMode: StagedConversationMode,
  cast: StagedCastMember[]
) {
  return z
    .union([
      z
        .object({
          reviews: z.array(stagedDialogueQcReviewSchema).length(shots.length),
        })
        .strict(),
      z
        .object({
          // Some model/provider combinations echo the input's `shots` envelope.
          // Keep accepting that shape, then project only dialogue fields below.
          shots: z
            .array(stagedDialogueQcShotCandidateSchema)
            .length(shots.length),
        })
        .strict(),
    ])
    .superRefine((response, context) => {
      try {
        const reviews =
          "reviews" in response
            ? normalizeStagedDialogueQcReviewEnvelope(
                response.reviews,
                shots,
                conversationMode,
                cast
              )
            : normalizeStagedDialogueQcShotEnvelope(
                response.shots,
                shots,
                conversationMode,
                cast
              );
        applyStagedDialogueQcReviews(shots, reviews, conversationMode);
      } catch (error) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            error instanceof Error
              ? error.message
              : "STAGED_DIALOGUE_QC_RESPONSE_SEMANTIC_VALIDATION_FAILED",
        });
      }
    });
}

/**
 * Apply the dialogue editor's result without allowing it to alter story beats,
 * speaker identities, shot timing, or any other authored shot fields.
 */
export function applyStagedDialogueQcReviews(
  shots: StagedStoryArcShot[],
  reviews: StagedDialogueQcReview[],
  conversationMode: StagedConversationMode
): StagedStoryArcShot[] {
  const shotIds = shots.map(shot => shot.shotId);
  const reviewIds = reviews.map(review => review.shotId);
  if (
    reviews.length !== shots.length ||
    new Set(reviewIds).size !== reviewIds.length ||
    shotIds.some(shotId => !reviewIds.includes(shotId)) ||
    reviewIds.some(shotId => !shotIds.includes(shotId))
  ) {
    throw new Error("STAGED_DIALOGUE_QC_REVIEW_SET_INVALID");
  }

  const reviewByShotId = new Map<number, StagedDialogueQcReview>();
  for (const review of reviews) {
    reviewByShotId.set(review.shotId, review);
  }
  return shots.map(shot => {
    const review = reviewByShotId.get(shot.shotId)!;
    if (review.verdict === "natural") {
      if (
        review.issue !== "none" ||
        review.dialogue !== undefined ||
        review.dialogueTurns !== undefined
      ) {
        throw new Error(
          `STAGED_DIALOGUE_QC_NATURAL_REVIEW_HAS_REVISION:shot-${shot.shotId}`
        );
      }
      return shot;
    }

    if (review.issue === "none") {
      throw new Error(
        `STAGED_DIALOGUE_QC_REVISION_REASON_REQUIRED:shot-${shot.shotId}`
      );
    }

    if (conversationMode !== "solo") {
      const originalTurns = shot.dialogueTurns;
      const revisedTurns = review.dialogueTurns;
      if (
        !originalTurns ||
        !revisedTurns ||
        revisedTurns.length !== originalTurns.length ||
        review.dialogue !== undefined
      ) {
        throw new Error(
          `STAGED_DIALOGUE_QC_REVISED_TEXT_REQUIRED:shot-${shot.shotId}`
        );
      }
      if (
        revisedTurns.some(
          (turn, index) => turn.castId !== originalTurns[index]?.castId
        )
      ) {
        throw new Error(
          `STAGED_DIALOGUE_QC_SPEAKER_ORDER_CHANGED:shot-${shot.shotId}`
        );
      }
      const dialogueTurns = originalTurns.map((turn, index) => {
        const line = normalizeStagedSpeakerLine(
          turn.speakerName,
          clean(revisedTurns[index].line)
        );
        if (!line || line.length > 320) {
          throw new Error(
            `STAGED_DIALOGUE_QC_REVISED_LINE_INVALID:shot-${shot.shotId}`
          );
        }
        return { ...turn, line };
      });
      const dialogue = renderStagedDialogueFromTurns(dialogueTurns);
      if (dialogue.length > 320) {
        throw new Error(
          `STAGED_DIALOGUE_QC_REVISED_TEXT_TOO_LONG:shot-${shot.shotId}`
        );
      }
      return { ...shot, dialogue, dialogueTurns };
    }

    if (review.dialogueTurns !== undefined) {
      throw new Error(
        `STAGED_DIALOGUE_QC_SPEAKER_MODE_CHANGED:shot-${shot.shotId}`
      );
    }
    const dialogue = normalizeStagedDialogueTranscript(clean(review.dialogue));
    if (!dialogue || dialogue.length > 320) {
      throw new Error(
        `STAGED_DIALOGUE_QC_REVISED_TEXT_REQUIRED:shot-${shot.shotId}`
      );
    }
    return { ...shot, dialogue };
  });
}

function normalizeStagedDialogueQcShotEnvelope(
  candidates: Array<z.infer<typeof stagedDialogueQcShotCandidateSchema>>,
  shots: StagedStoryArcShot[],
  conversationMode: StagedConversationMode,
  cast: StagedCastMember[]
): StagedDialogueQcReview[] {
  const candidateByShotId = new Map<
    number,
    z.infer<typeof stagedDialogueQcShotCandidateSchema>
  >();
  for (const candidate of candidates) {
    if (candidateByShotId.has(candidate.shotId)) {
      throw new Error("STAGED_DIALOGUE_QC_RESPONSE_SHOT_SET_INVALID");
    }
    candidateByShotId.set(candidate.shotId, candidate);
  }
  if (
    candidateByShotId.size !== shots.length ||
    shots.some(shot => !candidateByShotId.has(shot.shotId))
  ) {
    throw new Error("STAGED_DIALOGUE_QC_RESPONSE_SHOT_SET_INVALID");
  }

  const inferredIssue = (
    issue: StagedDialogueQcIssue | undefined
  ): Exclude<StagedDialogueQcIssue, "none"> =>
    issue && issue !== "none" ? issue : "awkward_wording";

  return shots.map(shot => {
    const candidate = candidateByShotId.get(shot.shotId)!;
    if (conversationMode === "solo") {
      const dialogue = normalizeStagedDialogueTranscript(
        candidate.dialogue ?? ""
      );
      if (!dialogue) {
        throw new Error(
          `STAGED_DIALOGUE_QC_RESPONSE_DIALOGUE_MISSING:shot-${shot.shotId}`
        );
      }
      if (dialogue === normalizeStagedDialogueTranscript(shot.dialogue)) {
        return { shotId: shot.shotId, verdict: "natural", issue: "none" };
      }
      return {
        shotId: shot.shotId,
        verdict: "revised",
        issue: inferredIssue(candidate.issue),
        dialogue,
      };
    }

    const originalTurns = shot.dialogueTurns;
    if (!originalTurns?.length) {
      throw new Error(
        `STAGED_DIALOGUE_QC_RESPONSE_TURNS_MISSING:shot-${shot.shotId}`
      );
    }
    const candidateTurns = candidate.dialogueTurns?.map((turn, index) => {
      const originalTurn = originalTurns[index];
      if (
        !originalTurn ||
        candidate.dialogueTurns?.length !== originalTurns.length ||
        (turn.castId && turn.castId !== originalTurn.castId)
      ) {
        throw new Error(
          `STAGED_DIALOGUE_QC_SPEAKER_ORDER_CHANGED:shot-${shot.shotId}`
        );
      }
      return { castId: originalTurn.castId, line: turn.line.trim() };
    });
    const transcriptTurns = candidate.dialogue
      ? parseStagedDialogueTurns(candidate.dialogue, cast)
      : undefined;
    if (
      candidate.dialogue &&
      !transcriptTurns &&
      candidate.dialogue !== shot.dialogue
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_TRANSCRIPT_INVALID:shot-${shot.shotId}`
      );
    }
    if (
      transcriptTurns &&
      transcriptTurns.some(
        (turn, index) => turn.castId !== originalTurns[index]?.castId
      )
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_SPEAKER_ORDER_CHANGED:shot-${shot.shotId}`
      );
    }
    const candidateTurnsChanged =
      candidateTurns?.some(
        (turn, index) => turn.line !== originalTurns[index]?.line
      ) ?? false;
    const transcriptTurnsChanged =
      transcriptTurns?.some(
        (turn, index) => turn.line !== originalTurns[index]?.line
      ) ?? false;
    if (
      candidateTurnsChanged &&
      transcriptTurnsChanged &&
      candidateTurns?.some(
        (turn, index) => turn.line !== transcriptTurns[index]?.line
      )
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_RESPONSE_DIALOGUE_CONFLICT:shot-${shot.shotId}`
      );
    }
    const revisedTurns =
      transcriptTurnsChanged && transcriptTurns
        ? transcriptTurns.map((turn, index) => ({
            castId: originalTurns[index].castId,
            line: turn.line,
          }))
        : (candidateTurns ??
          transcriptTurns?.map((turn, index) => ({
            castId: originalTurns[index].castId,
            line: turn.line,
          })));
    if (!revisedTurns || revisedTurns.length !== originalTurns.length) {
      throw new Error(
        `STAGED_DIALOGUE_QC_RESPONSE_TURNS_MISSING:shot-${shot.shotId}`
      );
    }
    if (
      revisedTurns.every(
        (turn, index) => turn.line === originalTurns[index].line
      )
    ) {
      return { shotId: shot.shotId, verdict: "natural", issue: "none" };
    }
    return {
      shotId: shot.shotId,
      verdict: "revised",
      issue: inferredIssue(candidate.issue),
      dialogueTurns: revisedTurns,
    };
  });
}

function normalizeStagedDialogueQcReviewEnvelope(
  reviews: StagedDialogueQcReview[],
  shots: StagedStoryArcShot[],
  conversationMode: StagedConversationMode,
  cast: StagedCastMember[]
): StagedDialogueQcReview[] {
  if (conversationMode === "solo") return reviews;

  const shotById = new Map(shots.map(shot => [shot.shotId, shot] as const));
  return reviews.map(review => {
    if (review.verdict !== "revised") return review;
    const shot = shotById.get(review.shotId);
    const originalTurns = shot?.dialogueTurns;
    if (!shot || !originalTurns?.length) {
      throw new Error(
        `STAGED_DIALOGUE_QC_RESPONSE_TURNS_MISSING:shot-${review.shotId}`
      );
    }

    const transcriptTurns = review.dialogue
      ? parseStagedDialogueTurns(review.dialogue, cast)
      : undefined;
    if (review.dialogue && !transcriptTurns) {
      throw new Error(
        `STAGED_DIALOGUE_QC_TRANSCRIPT_INVALID:shot-${review.shotId}`
      );
    }
    if (
      transcriptTurns &&
      (transcriptTurns.length !== originalTurns.length ||
        transcriptTurns.some(
          (turn, index) => turn.castId !== originalTurns[index]?.castId
        ))
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_SPEAKER_ORDER_CHANGED:shot-${review.shotId}`
      );
    }

    const revisedTurns = review.dialogueTurns;
    if (
      revisedTurns &&
      (revisedTurns.length !== originalTurns.length ||
        revisedTurns.some(
          (turn, index) => turn.castId !== originalTurns[index]?.castId
        ))
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_SPEAKER_ORDER_CHANGED:shot-${review.shotId}`
      );
    }
    const transcriptTurnsChanged =
      transcriptTurns?.some(
        (turn, index) => turn.line !== originalTurns[index]?.line
      ) ?? false;
    if (
      transcriptTurns &&
      revisedTurns &&
      transcriptTurnsChanged &&
      revisedTurns.some(
        (turn, index) => turn.line !== transcriptTurns[index]?.line
      )
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_RESPONSE_DIALOGUE_CONFLICT:shot-${review.shotId}`
      );
    }

    const normalizedTurns =
      transcriptTurnsChanged && transcriptTurns
        ? transcriptTurns.map((turn, index) => ({
            castId: originalTurns[index].castId,
            line: turn.line,
          }))
        : (revisedTurns ??
          transcriptTurns?.map((turn, index) => ({
            castId: originalTurns[index].castId,
            line: turn.line,
          })));
    if (!normalizedTurns) {
      throw new Error(
        `STAGED_DIALOGUE_QC_REVISED_TEXT_REQUIRED:shot-${review.shotId}`
      );
    }
    if (
      normalizedTurns.every(
        (turn, index) => turn.line === originalTurns[index]?.line
      )
    ) {
      throw new Error(
        `STAGED_DIALOGUE_QC_REVISED_TEXT_UNCHANGED:shot-${review.shotId}`
      );
    }

    return {
      shotId: review.shotId,
      verdict: review.verdict,
      issue: review.issue,
      dialogueTurns: normalizedTurns.map(turn => ({
        castId: turn.castId,
        line: turn.line,
      })),
    };
  });
}

/**
 * Normalize both the intended `{ reviews: [...] }` contract and the full-shot
 * `{ shots: [...] }` shape sometimes returned by models. In the latter case,
 * only dialogue is projected into a review; titles, story beats, visuals,
 * timing, and cast assignments always remain sourced from the approved plan.
 */
export function normalizeStagedDialogueQcResponse(
  response: unknown,
  shots: StagedStoryArcShot[],
  conversationMode: StagedConversationMode,
  cast: StagedCastMember[]
): StagedDialogueQcReview[] {
  const parsed = buildStagedDialogueQcResponseSchema(
    shots,
    conversationMode,
    cast
  ).safeParse(response);
  if (!parsed.success) {
    throw new Error(
      `STAGED_DIALOGUE_QC_RESPONSE_ENVELOPE_INVALID:${parsed.error.message}`
    );
  }
  if ("reviews" in parsed.data) {
    return normalizeStagedDialogueQcReviewEnvelope(
      parsed.data.reviews,
      shots,
      conversationMode,
      cast
    );
  }
  return normalizeStagedDialogueQcShotEnvelope(
    parsed.data.shots,
    shots,
    conversationMode,
    cast
  );
}

export function buildStagedDialogueNaturalnessQcSystemPrompt(
  language: "th" | "en",
  contentMode: MarketplaceAutoReviewContentMode = "product_review",
): string {
  if (contentMode === "product_showcase") {
    return language === "th"
      ? [
          "คุณเป็นบรรณาธิการเสียงบรรยายสำหรับวิดีโอ Product Showcase ตรวจเฉพาะบทบรรยายที่มีอยู่และแก้ให้น้อยที่สุด โดยคงเรื่องและข้อเท็จจริงเดิม",
          "บทพูดทั้งหมดเป็นเสียงบรรยายนอกจอ ห้ามเปลี่ยนเป็นบทสนทนาหรือบทพูดหน้ากล้อง ห้ามเพิ่มคน ผู้บรรยาย การสาธิต คุณสมบัติ หรือคำกล่าวอ้างที่ไม่มีในบทเดิม",
          "รักษาความยาวให้พูดได้ในเวลาของช็อต และตอบ JSON ตาม schema เท่านั้น โดยคืน object ที่มี key reviews พร้อมตรวจทุก shotId",
        ].join("\n\n")
      : [
          "You are a voice-over editor for a premium product showcase. Review only narration that already exists and make the smallest naturalness edits while preserving the approved story and facts.",
          "All speech is off-camera voice-over. Never turn it into character dialogue or an on-camera presenter, and never add people, demonstrations, features, or claims absent from the existing script.",
          'Keep each line within its shot duration and return only the schema-shaped object with a "reviews" key covering every shotId.',
        ].join("\n\n");
  }
  if (contentMode === "visual_entertainment") {
    return language === "th"
      ? [
          "คุณเป็นบรรณาธิการบทพูดสำหรับภาพยนตร์สั้นแนว Visual Entertainment ตรวจเฉพาะบทพูดที่มีอยู่ในบริบทของตัวละครและเหตุการณ์ โดยรักษาเรื่องราว อารมณ์ และจังหวะมุกเดิม",
          "แก้เฉพาะข้อความที่ฟังไม่เป็นธรรมชาติหรือไม่เข้ากับตัวละคร ห้ามเติมบทพูดให้ช็อตที่ตั้งใจเงียบ ห้ามเพิ่มรีวิวสินค้า การสาธิต คุณสมบัติ ราคา โปรโมชัน หรือคำชวนซื้อ",
          "ผู้บรรยาย บทสนทนา และการเล่าด้วยภาพเป็นทางเลือกตามแผนเรื่อง ห้ามเปลี่ยนวิธีเล่าหรือบังคับให้ตัวละครพูดแทนผู้บรรยาย รักษาลำดับผู้พูดและความยาวให้พอดีกับเวลา",
          'ตอบ JSON ตาม schema เท่านั้น โดยคืน object ที่มี key "reviews" และตรวจทุก shotId; ใช้ verdict natural เมื่อไม่ต้องแก้ และ revised เฉพาะเมื่อจำเป็น ห้ามคืน key "shots" หรือคัดลอกช็อตทั้งก้อน',
          "สำหรับบทพูดสองคน ให้คง castId จำนวนเทิร์นและลำดับผู้พูดเดิม สำหรับบทพูดคนเดียวให้คืน dialogue ที่แก้แล้วเมื่อจำเป็น",
        ].join("\n\n")
      : [
          "You are a dialogue editor for Visual Entertainment short films. Review only dialogue that exists in the character and story context, preserving the approved story, emotion, and comic timing.",
          "Make the smallest change needed for naturalness or character fit. Never add dialogue to an intentionally silent shot, a product review, product demonstration, feature, price, promotion, or purchase CTA.",
          "Narration, character dialogue, and visual-only storytelling are choices owned by the story plan. Do not change the selected storytelling mode or force characters to speak in place of a narrator. Preserve speaker order and fit the shot duration.",
          'Return JSON matching the schema with exactly a "reviews" key and every shotId; use natural when no edit is needed and revised only when necessary. Never return a "shots" key or copy complete shot objects.',
          "For two-person dialogue, preserve castIds, turn count, and speaker order. For solo dialogue, return the corrected dialogue only when needed.",
        ].join("\n\n");
  }
  if (contentMode === "product_inspired") {
    return language === "th"
      ? [
          "คุณเป็นบรรณาธิการบทพูดสำหรับคอนเทนต์สั้นจากหัวข้อที่ได้แรงบันดาลใจจากหมวดสินค้า ตรวจบทพูดทุกช็อตจากสถานการณ์และบริบทที่ให้มา แล้วแก้เฉพาะช็อตที่ฟังไม่เหมือนคนพูดกันจริง โดยรักษาหัวข้อหรือเรื่องราวหลักไว้",
          "บทพูดที่ผ่านต้องพูดออกเสียงได้ลื่น เป็นภาษาพูดที่เหมาะกับตัวละครและสถานการณ์ แต่ละคนต้องตอบรับสิ่งที่อีกคนพูดหรือทำ ห้ามให้ตัวละครพูดสรุปภาพที่คนดูเห็นอยู่แล้ว และอย่าเพิ่มความยาวจนพูดไม่ทันเวลาของช็อต",
          "แก้สำนวนภาษาเขียน/แปลตรงตัว คำจับคู่กันไม่เป็นธรรมชาติ คำแนะนำทั่วไป หรือภาษาขายของให้น้อยที่สุด ห้ามเปลี่ยนหัวข้อคอนเทนต์ให้กลายเป็นรีวิวสินค้า ห้ามเพิ่มการกล่าวถึงสินค้า การแนะนำซื้อ คุณสมบัติ หรือผลลัพธ์ที่ไม่มีในบทเดิม",
          "รักษาใจความ อารมณ์ ความสัมพันธ์ และลำดับผู้พูด ห้ามเพิ่มราคา โปรโมชัน หรือคำกล่าวอ้างใหม่ ห้ามเปลี่ยนภาษาที่เลือก",
          "ตอบ JSON ตาม schema เท่านั้น โดยตรวจครบทุก shotId: ใช้ verdict natural และ issue none เมื่อบทพูดเป็นธรรมชาติแล้ว; ใช้ verdict revised พร้อม issue ที่ตรงสาเหตุและข้อความแก้ไขเมื่อจำเป็น; issue ใช้ได้เฉพาะ none, awkward_wording, written_or_promotional, weak_response; อย่าเขียนทับบทที่เป็นธรรมชาติอยู่แล้ว",
          'รูปแบบคำตอบต้องเป็น object ที่มี key "reviews" เท่านั้น เช่น {"reviews":[{"shotId":1,"verdict":"natural","issue":"none"}]}; ห้ามคืน key "shots" หรือคัดลอกข้อมูลช็อตทั้งก้อน',
          "สำหรับบทพูดสองคน ให้คืน dialogueTurns ทุกครั้งที่มีการแก้ โดยใช้ castId เดิมทุกตัว เรียงผู้พูดและจำนวนเทิร์นเดิม ห้ามเปลี่ยนชื่อหรือสลับผู้พูด; ส่งเฉพาะคำพูดใน line ไม่ใส่ชื่อผู้พูด",
          "สำหรับบทพูดคนเดียว ให้คืน dialogue ที่แก้แล้วเมื่อจำเป็น ห้ามเปลี่ยนข้อเท็จจริงหรือเพิ่มเนื้อหาใหม่",
        ].join("\n\n")
      : [
          "You are a dialogue editor for short-form content inspired by a product category. Review each shot in context and revise only dialogue that does not sound natural, while preserving the independent topic or story as the subject.",
          "Accepted dialogue must be easy to say aloud, fit the character and situation, and respond to the previous line or action. Do not narrate what viewers can already see or make a line too long for its shot duration.",
          "Make the smallest naturalness edit. Do not turn the topic into a product review, add a product mention, purchase recommendation, product feature, or product-result claim that was not already in the dialogue.",
          "Preserve meaning, emotion, relationships, and speaker order. Do not add prices, promotions, or claims. Keep the selected language.",
          "Return JSON matching the schema and review every shotId: use verdict natural with issue none when dialogue is natural; use verdict revised with the matching issue and corrected text only when needed. Allowed issue values are none, awkward_wording, written_or_promotional, and weak_response. Do not rewrite dialogue that is already natural.",
          'Return exactly an object with a "reviews" key, for example {"reviews":[{"shotId":1,"verdict":"natural","issue":"none"}]}. Never return a "shots" key or copy complete shot objects.',
          "For two-person dialogue, return dialogueTurns for every revised shot using the exact original castIds, turn count, and speaker order. Each line contains only spoken words, never a speaker name.",
          "For solo dialogue, return the revised dialogue string only when needed. Do not change facts or add new content.",
        ].join("\n\n");
  }
  if (contentMode === "tips_knowledge_commerce") {
    return language === "th"
      ? [
          "คุณเป็นบรรณาธิการบทพูดสำหรับวิดีโอเคล็ดลับและความรู้ที่มีสินค้าเป็นส่วนประกอบ ตรวจบทพูดจากสถานการณ์และบริบท แล้วแก้เฉพาะจุดที่ฟังไม่เป็นธรรมชาติ โดยคงสาระและหัวข้อที่ผู้ใช้เลือกไว้",
          "สาระหรือวิธีแก้ปัญหาต้องเป็นประโยชน์กับผู้ชมได้ด้วยตัวเอง เชื่อมสินค้าเป็นตัวอย่างหรือเครื่องมือเท่าที่เกี่ยวข้อง และคงน้ำเสียงตามการตั้งค่า CTA โดยไม่เปลี่ยนเป็นข้อความขายตรง",
          "รักษาข้อเท็จจริงจากข้อมูลเดิม ห้ามเพิ่มคุณสมบัติ ผลลัพธ์ หรือวิธีใช้สินค้าใหม่ รักษาความยาวให้พูดได้จริงในเวลาของช็อตและคงลำดับผู้พูด",
          "ตอบ JSON ตาม schema เท่านั้น โดยใช้ verdict natural เมื่อบทพูดเป็นธรรมชาติ และ revised พร้อม issue ที่ตรงสาเหตุเมื่อแก้ไข; issue ใช้ได้เฉพาะ none, awkward_wording, written_or_promotional, weak_response; อย่าเขียนทับบทที่เป็นธรรมชาติอยู่แล้ว",
          'รูปแบบคำตอบต้องเป็น object ที่มี key "reviews" เท่านั้น เช่น {"reviews":[{"shotId":1,"verdict":"natural","issue":"none"}]}',
          "ถ้าบทพูดสองคนและ verdict เป็น revised ต้องส่ง dialogueTurns ให้ครบทุกเทิร์น โดยใช้ castId จำนวนเทิร์นและลำดับผู้พูดเดิม และห้ามส่ง key dialogue ในรายการเดียวกัน; แต่ละ line ใส่เฉพาะคำพูดของคนนั้น ส่วนบทพูดคนเดียวให้ส่ง dialogue ที่แก้แล้วและห้ามส่ง dialogueTurns",
        ].join("\n\n")
      : [
          "You edit dialogue for useful tips and knowledge videos that naturally integrate a product. Review each shot in context and make only small naturalness edits while preserving the selected topic.",
          "The knowledge or practical takeaway should be useful on its own. Integrate the product only where relevant and preserve the configured CTA approach without turning the script into a hard-sell product review.",
          "Keep facts grounded in the existing script and supplied product context. Do not add features, results, or new usage instructions. Preserve speakable shot length and speaker order.",
          "Return only the schema-shaped reviews object. Use natural when no edit is needed; otherwise use revised with the matching allowed issue. Do not rewrite dialogue that is already natural.",
          "For two-person dialogue with verdict revised, include dialogueTurns for every original turn with the exact cast IDs, count, and order, and omit the dialogue key from that review. Each line must contain only that speaker's words. For solo dialogue with verdict revised, include the corrected dialogue string and omit dialogueTurns.",
        ].join("\n\n");
  }
  if (language === "th") {
    return [
      "คุณเป็นบรรณาธิการบทพูดภาษาไทยสำหรับเรื่องสั้นและวิดีโอรีวิว ตรวจบทพูดทุกช็อตจากสถานการณ์และบริบทที่ให้มา แล้วแก้เฉพาะช็อตที่ฟังไม่เหมือนคนไทยพูดกันจริง",
      "บทพูดที่ผ่านต้องพูดออกเสียงได้ลื่น เป็นภาษาพูดที่เหมาะกับตัวละครและสถานการณ์ แต่ละคนต้องตอบรับสิ่งที่อีกคนพูดหรือทำ ห้ามให้ตัวละครพูดสรุปภาพที่คนดูเห็นอยู่แล้ว และอย่าเพิ่มความยาวจนพูดไม่ทันเวลาของช็อต",
      "ให้แก้เมื่อพบสำนวนภาษาเขียน/แปลตรงตัว คำจับคู่กันไม่เป็นธรรมชาติ ประโยคบรรยายความรู้ หรือภาษาขายของ เช่น ‘ควรแยกดูแล...ให้ตรงจุด’ ให้ใช้คำที่คนพูดจริงตามบริบท เช่น พูดถึงความมันที่ ‘โคนผม’ เมื่อหมายถึงรากผม แทนการใช้คำที่ฟังเหมือนข้อความบนฉลาก",
      "ตัวอย่างสำนวนแข็ง: ‘ถ้าเริ่มมันเร็ว ควรแยกดูแลหนังศีรษะกับเส้นผมให้ตรงจุด’ ปรับเป็นบทสนทนาที่ตอบกับสถานการณ์จริง เช่น ‘โคนผมมันเร็วเหรอ? งั้นลองเริ่มดูแลตรงโคนก่อนนะ’ อย่าคัดลอกตัวอย่างนี้หากไม่เข้ากับฉาก",
      "แก้ให้น้อยที่สุด รักษาใจความ อารมณ์ ความสัมพันธ์ ข้อเท็จจริงของสินค้า และลำดับผู้พูด ห้ามเพิ่มคุณสมบัติหรือผลลัพธ์ของสินค้า ราคา โปรโมชัน หรือคำกล่าวอ้างใหม่ ห้ามเปลี่ยนภาษาที่เลือก",
      "ตอบ JSON ตาม schema เท่านั้น โดยให้รีวิวครบทุก shotId: ใช้ verdict natural และ issue none เมื่อบทพูดเป็นธรรมชาติแล้ว; ใช้ verdict revised พร้อม issue ที่ตรงสาเหตุและข้อความแก้ไขเมื่อจำเป็น; issue ใช้ได้เฉพาะ none, awkward_wording, written_or_promotional, weak_response; อย่าเขียนทับบทที่เป็นธรรมชาติอยู่แล้ว",
      'รูปแบบคำตอบต้องเป็น object ที่มี key "reviews" เท่านั้น เช่น {"reviews":[{"shotId":1,"verdict":"natural","issue":"none"}]}; ห้ามคืน key "shots" หรือคัดลอกข้อมูลช็อตทั้งก้อน',
      "สำหรับบทพูดสองคน ให้คืน dialogueTurns ทุกครั้งที่มีการแก้ โดยใช้ castId เดิมทุกตัว เรียงผู้พูดและจำนวนเทิร์นเดิม ห้ามเปลี่ยนชื่อหรือสลับผู้พูด; ส่งเฉพาะคำพูดใน line ไม่ใส่ชื่อผู้พูด",
      "สำหรับบทพูดคนเดียว ให้คืน dialogue ที่แก้แล้วเมื่อจำเป็น ห้ามเปลี่ยนข้อเท็จจริงหรือเพิ่มเนื้อหาใหม่",
    ].join("\n\n");
  }
  return [
    "You are a dialogue editor for short stories and product-review videos. Review every shot in context and revise only dialogue that does not sound like something a person would naturally say in that exact situation.",
    "Accepted dialogue must be easy to say aloud, fit the character and situation, and respond to the previous line or action. Do not make a character narrate what viewers can already see or make a line too long to speak within its shot duration.",
    "Revise stiff written language, literal translations, unnatural collocations, generic advice, or promotional copy. Keep the voice conversational and specific to the moment.",
    "Make the smallest change that improves naturalness. Preserve meaning, emotion, relationships, product facts, and speaker order. Do not add product features, outcomes, prices, promotions, or other claims. Keep the selected language.",
    "Return JSON matching the schema and review every shotId: use verdict natural with issue none when the dialogue already sounds natural; use verdict revised with the matching issue and corrected text when needed. Allowed issue values are none, awkward_wording, written_or_promotional, and weak_response. Do not rewrite dialogue that is already natural.",
    'Return exactly an object with a "reviews" key, for example {"reviews":[{"shotId":1,"verdict":"natural","issue":"none"}]}. Never return a "shots" key or copy complete shot objects.',
    "For two-person dialogue, return dialogueTurns for every revised shot using the exact original castIds, turn count, and speaker order. Each line contains only spoken words, never a speaker name.",
    "For solo dialogue, return the revised dialogue string only when needed. Do not change facts or add new content.",
  ].join("\n\n");
}

function stagedSpokenDialogueFormattingInstruction(language: "th" | "en"): string {
  return language === "th"
    ? "กฎรูปแบบนี้ใช้เฉพาะข้อความที่พูดออกเสียง ได้แก่ dialogue, dialogueTurns[].line และ dialoguePreview ที่เป็นบทพูด ห้ามเปลี่ยน title, summary, visual/action, product facts หรือคำสั่งช็อต ถ้า dialogue เป็นบทสนทนาที่ใส่ชื่อผู้พูด ให้แยกผู้พูดแต่ละคนเป็นคนละบรรทัดในรูปแบบ ชื่อ: คำพูด ห้ามรวมคำพูดของหลายคนไว้บรรทัดเดียว; ห้ามใช้เครื่องหมาย ๆ ให้พูดซ้ำคำก่อนหน้า เช่น สบาย สบาย และ มาก มาก; เขียน 2-in-1 เป็น ทูอินวัน; เขียนคำย่อทุกคำเป็นคำเต็มตามบริบท เช่น มก. เป็น มิลลิกรัม มล. เป็น มิลลิลิตร ซม. เป็น เซนติเมตร และ ม. เป็น เมตร; ห้ามใช้ 100%, หนึ่งร้อยเปอร์เซ็นต์ หรือถ้อยคำรับประกันผลแบบแน่นอน ให้ใช้สำนวนที่ตรงบริบทและไม่กล่าวอ้างเกินข้อเท็จจริง; เขียนตัวเลขโดยไม่ใส่ comma คั่นหลักพัน; ตัดอักขระพิเศษออกหรือเขียนแทนเป็นคำที่พูดได้ กฎนี้บังคับแม้บทพูดส่วนอื่นจะเป็นธรรมชาติอยู่แล้ว"
    : "Apply these formatting rules only to spoken text: dialogue, dialogueTurns[].line, and spoken dialoguePreview. Do not change titles, summaries, visual/action text, product facts, or shot instructions. When dialogue uses speaker names, put each speaker turn on its own line in `Name: spoken words` format; never combine multiple speakers on one line. Do not use the Thai repetition mark ๆ; repeat the preceding word (for example, สบาย สบาย and มาก มาก). Write 2-in-1 as ทูอินวัน. Expand every abbreviation into its full spoken words in context (for example, มก. as มิลลิกรัม, มล. as มิลลิลิตร, ซม. as เซนติเมตร, and ม. as เมตร). Never use 100%, หนึ่งร้อยเปอร์เซ็นต์, or wording that guarantees an outcome; use contextually accurate, non-absolute wording without adding claims. Omit grouping commas in numbers. Remove special characters from spoken text or spell out their meaning when needed. These rules are mandatory even when the dialogue is otherwise natural.";
}

export function isStagedProductVisibleInShot(
  shot: Pick<StagedStoryArcShot, "productInShot" | "visualSummary" | "movementDirection">,
  productName?: string | null,
  contentMode?: MarketplaceAutoReviewContentMode,
): boolean {
  if (contentMode === "product_showcase") return true;
  if (typeof shot.productInShot === "boolean") return shot.productInShot;

  const visualText = `${shot.visualSummary} ${shot.movementDirection ?? ""}`
    .normalize("NFKC")
    .toLocaleLowerCase();
  // Legacy plans have no explicit visibility field. Preserve their authored
  // staging: a clearly generic prop (such as the plain basin in the opening
  // of a pet-fountain story) must not be replaced by the attached product.
  if (/\b(?:ordinary|generic|plain|unbranded)\b.{0,50}\b(?:bowl|basin|container|prop)\b|กะละมัง|ภาชนะน้ำเปล่า|ชาม(?:น้ำ)?(?:ธรรมดา|เปล่า)|ชามกว้าง/u.test(visualText)) {
    return false;
  }
  const normalizedProductName = clean(productName).normalize("NFKC").toLocaleLowerCase();
  if (normalizedProductName && visualText.includes(normalizedProductName)) return true;
  return /\b(?:product|appliance|machine|device|fountain)\b|สินค้า|ผลิตภัณฑ์|ตัวเครื่อง|น้ำพุแมว|เครื่องชงกาแฟ|สินค้าอ้างอิง/u.test(visualText);
}

export function isProductShowcasePersonShot(
  plan: Pick<StagedStoryArcPlan, "contentMode" | "shots">,
  shotId: number,
): boolean {
  if (plan.contentMode !== "product_showcase") return false;
  const personShot = plan.shots[1] ?? plan.shots[0];
  return personShot?.shotId === shotId;
}

export function resolveProductShowcaseCastIdsForShot(
  plan: Pick<StagedStoryArcPlan, "contentMode" | "shots" | "cast">,
  shot: Pick<StagedStoryArcShot, "shotId" | "castInShot">,
): string[] {
  if (plan.contentMode !== "product_showcase") return shot.castInShot ?? [];
  if (!isProductShowcasePersonShot(plan, shot.shotId)) return [];
  const adultCast = (plan.cast ?? []).filter(member => !isStagedCastMemberMinor(member));
  const plannedAdultCastId = shot.castInShot?.find(castId =>
    adultCast.some(member => member.castId === castId)
  );
  const adultCastId = plannedAdultCastId ?? adultCast[0]?.castId;
  return adultCastId ? [adultCastId] : [];
}

export type StagedStoryArcLanguagePlan = {
  summaryLanguage: "th" | "en";
  dialogueLanguage: "th" | "en";
  promptLanguage: "th" | "en";
};

export type StagedStoryArcPlanSource = "llm_story_arc";

export type StagedStoryConceptOption = {
  conceptId: string;
  title: string;
  angle: string;
  storySummary: string;
  dialoguePreview: string;
  /** Full idea draft shown before a concept is converted into storyboard shots. */
  openingHook?: OpeningHook;
  storyDraft?: string;
  /** Full spoken-dialogue draft for the idea, when the planner provides it. */
  dialogueDraft?: string;
};

export type StagedStoryArcPlan = {
  planRevision: number;
  expectedShotCount?: number | "auto";
  contentMode?: MarketplaceAutoReviewContentMode;
  /** Selected scene-only visual treatment; product identity remains fixed. */
  visualStyle?: MarketplaceAutoReviewVisualStyle;
  title: string;
  storySummary: string;
  product: StagedStoryArcProduct;
  shots: StagedStoryArcShot[];
  referenceManifestHash: string;
  storyPlanHash: string;
  source: StagedStoryArcPlanSource;
  authoring: {
    model: string;
    provider: string;
    creditsUsed: number;
  };
  languagePlan?: StagedStoryArcLanguagePlan;
  openingHook?: OpeningHook;
  conceptOptions?: StagedStoryConceptOption[];
  selectedConceptId?: string;
  /** Optional content metadata for downstream prompts and Page DNA analytics. */
  creativeMetadata?: {
    presentationStyle?: string;
    creativeFormat?: string;
    narrativeApproach?: string;
    narrativePattern?: string;
    narrativeDynamics?: string;
    hookType?: string;
    comedyStyle?: string;
    knowledgeTopic?: string;
    contentSubTone?: MarketplaceAutoReviewTipsSubtone;
    productIntegrationStrategy?: string;
    productExposureLevel?: string;
    visualEntertainmentFormat?: string;
    visualEventTypes?: string[];
    visualEvents?: string[];
    narrationMode?: string;
    narrationVoiceProfile?: string;
    /** Silent documentary mascot identity; never a speaker/cast role. */
    documentaryMascotName?: string;
    documentaryMascotDescription?: string;
    plotStructure?: string;
    audioMode?: string;
    musicDirection?: string;
    soundDesignDirection?: string;
    characterIds?: string[];
    durationSeconds?: number;
    pageDnaSnapshotId?: string;
    experimentId?: string;
    documentaryResearch?: DocumentaryVisualExplainerResearchContext;
  };
  /** Opt-in evidence-bound creative metadata. Absent for every legacy run. */
  creativeDirection?: MarketplaceCreativeDirection;
  emotionalDirection?: MarketplaceAutoReviewEmotionalDirectionConfig;
  // Additive (opt-in): only present when at least one cast member was
  // supplied. Absent entirely for every existing product-only/solo caller.
  cast?: StagedCastMember[];
  conversationMode?: StagedConversationMode;
};

function stagedPlanContentMode(
  plan: Pick<StagedStoryArcPlan, "contentMode" | "emotionalDirection">
): MarketplaceAutoReviewContentMode {
  return resolveMarketplaceAutoReviewContentMode({
    contentMode: plan.contentMode,
    legacyEmotionalDirection: plan.emotionalDirection,
  });
}

function promptSceneDirectionBestEffort(
  plan: StagedStoryArcPlan,
  shot: StagedStoryArcShot,
): MarketplaceAutoReviewSceneDirection | undefined {
  try {
    const override = normalizeEmotionalDirectionConfig(shot.emotionalDirectionOverride);
    if (!override) return shot.emotionalDirection;
    return assignSceneEmotionalDirectionsBestEffort({
      shots: [shot],
      config: override,
      productName: plan.product.productName,
      description: plan.product.description ?? undefined,
      variantSeed: `${plan.storyPlanHash}:${shot.shotId}`,
    })[0] ?? shot.emotionalDirection;
  } catch {
    return shot.emotionalDirection;
  }
}

export function buildStagedImagePrompt(input: {
  plan: StagedStoryArcPlan;
  shot: StagedStoryArcShot;
  customManifest?: Array<{ url: string; role?: string; label?: string; active?: boolean }>;
  /** This shot's per-shot look overrides, keyed by castId. Absent = default
   *  looks, which is every pre-existing run. */
  castLooks?: Record<string, ShotCastLook> | null;
}): string {
  input = { ...input, shot: openingStill(input.plan, input.shot) };
  const thai = input.plan.languagePlan?.promptLanguage === "th";
  const visualStyleDirective = input.plan.visualStyle
    ? marketplaceAutoReviewVisualStyleShotDirective(input.plan.visualStyle, "en")
    : "";
  const contentMode = stagedPlanContentMode(input.plan);
  const isProductInspiredContent = contentMode === "product_inspired";
  const isTipsKnowledgeContent = contentMode === "tips_knowledge_commerce";
  const isCuriosityProductStory =
    isTipsKnowledgeContent &&
    input.plan.creativeMetadata?.contentSubTone === "curiosity_product_story";
  const isVisualEntertainmentContent = contentMode === "visual_entertainment";
  const isDocumentaryVisualExplainerContent =
    contentMode === "documentary_visual_explainer";
  const isProductShowcaseContent = contentMode === "product_showcase";
  const showcasePersonShot = isProductShowcasePersonShot(input.plan, input.shot.shotId);
  const productShowcaseVisualProfile = isProductShowcaseContent
    ? resolveMarketplaceAutoReviewProductShowcaseProfile({
        productName: input.plan.product.productName,
        description: input.plan.product.description ?? "",
        specs: input.plan.product.specs,
      })
    : "";
  const normalizedDialogue = normalizeStagedDialogueTranscript(input.shot.dialogue);
  const dialogue = isProductShowcaseContent
    ? stripStagedDialogueSpeakerLabels(normalizedDialogue)
    : normalizedDialogue;
  const emotionalHint = composeSceneEmotionHintBestEffort(
    promptSceneDirectionBestEffort(input.plan, input.shot)
  );

  const activeItems = (input.customManifest || []).filter(
    item => item && typeof item.url === "string" && item.url.trim() && item.active !== false
  );
  const showProduct = isStagedProductVisibleInShot(
    input.shot,
    input.plan.product.productName,
    contentMode,
  );
  const productItems = showProduct
    ? activeItems.filter(item => item.role !== "character")
    : [];
  // Only THIS shot's characters — the same helper the dispatch path uses, so
  // the `@ImageN` tags written below always match the images actually sent
  // (`planning/marketplace-four-character-cast/plan.md` §5).
  //
  // The ORIGINAL manifest index is carried alongside, because `castId` and the
  // `plan.cast` lookup are both positional over the FULL character list —
  // indexing them by position in the filtered list would attribute shot 3's
  // lone supporting character to `cast-1`.
  const allCharacterItems = activeItems.filter(item => item.role === "character");
  const shotCastIds = new Set(
    resolveProductShowcaseCastIdsForShot(input.plan, input.shot)
  );
  const hasExplicitCastSelection = Array.isArray(input.shot.castInShot);
  const characterEntries = allCharacterItems
    .map((item, castIndex) => ({ item, castIndex }))
    .filter(entry =>
      isProductShowcaseContent
        ? shotCastIds.has(castIdForCharacterIndex(entry.castIndex))
        : hasExplicitCastSelection
        ? shotCastIds.has(castIdForCharacterIndex(entry.castIndex))
        : true
    );
  const characterItems = characterEntries.map(entry => entry.item);
  const minorNamesInShot = characterEntries
    .map(entry => input.plan.cast?.[entry.castIndex])
    .filter((member): member is StagedCastMember =>
      Boolean(member && isStagedCastMemberMinor(member))
    )
    .map(member => member.name);
  const wardrobeContinuityDirective = (input.plan.cast ?? [])
    .filter(member =>
      member.storyWardrobeContinuity === true &&
      (!Array.isArray(input.shot.castInShot) || input.shot.castInShot.includes(member.castId))
    )
    .map(member => {
      const appearedBefore = input.plan.shots.some(previous =>
        previous.shotId < input.shot.shotId &&
        (!Array.isArray(previous.castInShot) || previous.castInShot.includes(member.castId))
      );
      const stylePrompt = marketplaceStoryWardrobeStylePrompt(
        member.storyWardrobeStyle
      );
      return appearedBefore
        ? `${member.name}: ${stylePrompt} The attached character portrait is identity-only; ignore its clothing, colors, and accessories. The latest approved previous-shot image is the wardrobe source of truth; when attached, match that outfit exactly and do not restyle the character.`
        : `${member.name}: ${stylePrompt} The selected wardrobe style and this shot's story/action are the wardrobe source of truth. The attached character portrait is identity-only; replace its clothing, colors, and accessories with the outfit described for this shot, then keep this outfit for later shots.`;
    })
    .join(" ");

  const hasProduct = productItems.length > 0;
  const hasCharacter = characterItems.length > 0;
  const productTags = hasProduct
    ? productItems.map((_, i) => `@Image${i + 1}`).join(", ")
    : "";

  const productCount = hasProduct ? productItems.length : 0;
  const characterTags = hasCharacter
    ? characterItems.map((_, i) => `@Image${productCount + i + 1}`).join(", ")
    : "";

  // Cast roster: names/roles/descriptors come from `plan.cast` (matched by
  // position against the active character items); falls back to the
  // manifest's own `label` or a generic "Person N" when `plan.cast` hasn't
  // been wired by the caller yet.
  // EVERY active character is in the frame and therefore in the roster — the
  // old `.slice(0, 2)` silently dropped supporting characters from the prompt
  // while still sending their reference images, which is precisely how an
  // extra ends up standing in the shot with nothing to do
  // (`planning/marketplace-four-character-cast/plan.md` P1).
  // `tag` uses the position in THIS SHOT's ordered reference list (that is
  // what the provider receives); `name`/`role`/`castId` come from the cast
  // member's ORIGINAL roster position.
  const castRoster = hasCharacter
    ? characterEntries.map(({ item, castIndex }, i) => {
        const castMember = input.plan.cast?.[castIndex];
        const tag = `@Image${productCount + i + 1}`;
        const name =
          clean(castMember?.name) ||
          clean(item.label) ||
          `Person ${castIndex + 1}`;
        const role =
          castMember?.role ??
          (castIndex === 0 ? "host" : castIndex === 1 ? "guest" : "support");
        const descriptor = clean(castMember?.descriptor);
        const castId = castMember?.castId ?? castIdForCharacterIndex(castIndex);
        return {
          tag,
          name,
          role,
          descriptor,
          castId,
          occupation: clean(castMember?.occupation),
          personality: clean(castMember?.personality),
          relationshipContext: clean(castMember?.relationshipContext),
          wardrobeContext:
            castMember?.storyWardrobeContinuity === true
              ? ""
              : clean(castMember?.wardrobeContext),
          storyWardrobeContinuity:
            castMember?.storyWardrobeContinuity === true,
          voiceProfile: clean(castMember?.voiceProfile),
        };
      })
    : [];

  // `castRoster` is ALREADY this shot's cast — the old second filter here is
  // gone with the per-shot selection above.
  const rosterInShot = castRoster;
  const documentaryMascotInstruction = isDocumentaryVisualExplainerContent
    ? thai
      ? "ใช้ mascot ตัวเดิมตามอัตลักษณ์ที่อนุมัติใน storyboard ทุกช็อต เป็นผู้ช่วยภาพขนาดเล็กและไม่มีบทพูด แยกจาก cast และผู้พูดทุกคนโดยชัดเจน หากอ้างอิงอัตลักษณ์ตัวละครจากซีรีย์ ให้ทำเป็นตัวแทน mascot ขนาดจิ๋วแยกต่างหาก ห้ามเปลี่ยนชื่อ สลับบท หรือแทนตัวละครที่พูด ให้ mascot ชี้หรือทำท่าประกอบอยู่ริมภาพ ไม่บังเนื้อหาหลัก; กราฟิก แผนผัง หรือภาพอธิบายต้องกินพื้นที่อย่างน้อย 75% ของเฟรม และ mascot ไม่เกิน 10%"
      : "Use the same mascot identity approved in the storyboard throughout every shot. The mascot is a small, silent visual helper, clearly separate from the cast and every speaker. If it references a series character identity, depict a separate tiny mascot representation; never rename, recast, or replace a speaking character. Keep the mascot near the edge, pointing or gesturing without covering the explanation. Diagrams, graphics, or explanatory imagery must occupy at least 75% of the frame; the mascot occupies at most 10%."
    : "";
  const documentaryMascotIdentityInstruction = isDocumentaryVisualExplainerContent
    ? input.plan.creativeMetadata?.documentaryMascotName
      ? thai
        ? `อัตลักษณ์ mascot ที่เลือกและต้องคงเดิมทุกช็อต: ${input.plan.creativeMetadata.documentaryMascotName}${input.plan.creativeMetadata.documentaryMascotDescription ? ` — ${input.plan.creativeMetadata.documentaryMascotDescription}` : ""}. ใช้อัตลักษณ์นี้เฉพาะกับ mascot ตัวเล็ก ไม่เปลี่ยนบทหรือรูปลักษณ์การแสดงของตัวละครที่พูด`
        : `Selected mascot identity to preserve across every shot: ${input.plan.creativeMetadata.documentaryMascotName}${input.plan.creativeMetadata.documentaryMascotDescription ? ` — ${input.plan.creativeMetadata.documentaryMascotDescription}` : ""}. Apply this identity only to the small mascot; do not change speaking characters or their roles.`
      : ""
    : "";
  const environmentItems = activeItems.filter(item => item.role === "environment");
  const environmentTags = environmentItems.map((_, i) =>
    `@Image${productCount + characterItems.length + i + 1}`
  );
  const rosterContext = rosterInShot.map(entry => {
    const facts = [
      entry.descriptor,
      entry.occupation && `occupation: ${entry.occupation}`,
      entry.personality && `personality: ${entry.personality}`,
      entry.relationshipContext && `relationship: ${entry.relationshipContext}`,
      entry.wardrobeContext && `wardrobe/look: ${entry.wardrobeContext}`,
      entry.voiceProfile && `voice: ${entry.voiceProfile}`,
    ].filter(Boolean);
    return `${entry.tag} = ${entry.name} (${entry.role})${facts.length ? ` — ${facts.join("; ")}` : ""}`;
  });

  if (thai) {
    const refLines = hasProduct
      ? [`ใช้ ${productTags} เป็นภาพอ้างอิงหลักของสินค้า โดยรักษารูปร่าง สี วัสดุ ฉลาก โลโก้ ลายพิมพ์ และสัดส่วนตามภาพเดิมทุกประการ ห้ามลบ ทำให้ว่าง บัง เบลอ ย้าย หรือออกแบบฉลาก/เครื่องหมายที่มีอยู่ใหม่; ข้อห้ามข้อความใช้เฉพาะข้อความหรือกราฟิกซ้อนที่เพิ่มขึ้นใหม่`]
      : ["ช็อตนี้ยังไม่เห็นสินค้าจริง ให้แสดงเฉพาะพร็อพทั่วไปตามทิศทางภาพ ห้ามแทนพร็อพด้วยสินค้าจากภาพอ้างอิง"];
    if (hasCharacter) {
      refLines.push(
        `ใช้ ${characterTags} เป็นภาพบุคคล/ตัวละครอ้างอิงหลัก (character identity lock) โดยรักษาใบหน้า ทรงผม รูปร่าง และลักษณะเฉพาะตัวของตัวละครหลักตามภาพอ้างอิงอย่างแม่นยำ`
      );
      const wardrobeIdentityTags = castRoster
        .filter(entry => entry.storyWardrobeContinuity)
        .map(entry => `${entry.tag} ${entry.name}`);
      if (wardrobeIdentityTags.length > 0) {
        refLines.push(
          `สำหรับ ${wardrobeIdentityTags.join(", ")} ภาพตัวละครแนบมาใช้ล็อกเฉพาะใบหน้า อายุ ทรงผม และรูปร่าง ห้ามคัดลอกชุด สีเสื้อผ้า หรือเครื่องประดับจากภาพตัวละคร ให้ใช้ชุดตามเนื้อเรื่องและตัวเลือกชุดที่ระบุไว้เท่านั้น`
        );
      }
    } else {
      refLines.push(
        "ใช้ภาพบุคคล/ตัวละครอ้างอิงที่แนบมาเป็น identity lock หากมี โดยรักษารูปร่างและลักษณะตัวละครสอดคล้องกัน"
      );
    }
    if (environmentTags.length > 0) {
      refLines.push(
        `ใช้ ${environmentItems.map((item, index) => `${environmentTags[index]} ${clean(item.label) || clean(item.locationName)}${clean(item.description) || clean(item.locationDescription) ? ` — ${clean(item.description) || clean(item.locationDescription)}` : ""}`).join("; ")} เป็นภาพอ้างอิงสถานที่และบรรยากาศเมื่อเข้ากับเหตุการณ์ รักษาเอกลักษณ์ฉากและโทนของ Drama Universe โดยไม่บังคับให้ทุกช็อตใช้ฉากเดียวกัน`
      );
    }

    const conversationLines: string[] = [];
    if (rosterInShot.length > 0) {
      conversationLines.push(
        "นักแสดงในคลิปนี้:",
        ...rosterContext
      );
      // Supporting business, so the frame shows them DOING the thing the story
      // planner authored rather than standing in shot
      // (`planning/marketplace-four-character-cast/plan.md` §3).
      const beatLines = (input.shot.supportingBeats ?? [])
        .map(beat => {
          const entry = rosterInShot.find(item => item.castId === beat.castId);
          if (!entry || !clean(beat.action)) return null;
          return `${entry.tag} (${entry.name}) กำลัง: ${clean(beat.action)}`;
        })
        .filter((line): line is string => line !== null);
      if (beatLines.length > 0) {
        conversationLines.push("การกระทำของตัวประกอบในช็อตนี้:", ...beatLines);
      }
    }

    const basePrompt = [
      `สร้างภาพแนวตั้ง 9:16 สำหรับช็อตที่ ${input.shot.shotId} เท่านั้น`,
      `เรื่องย่อที่ยืนยันแล้ว: ${input.plan.storySummary}`,
      `เรื่องย่อของช็อต: ${input.shot.storySummary}`,
      `ทิศทางภาพ: ${input.shot.visualSummary}`,
      ...(isDocumentaryVisualExplainerContent
        ? [
            "ภาพหลักต้องอธิบายข้อเท็จจริงหรือกระบวนการในบทพูดโดยตรง ใช้วัตถุจริง แผนผัง ความสัมพันธ์เชิงพื้นที่ หรือขั้นตอนที่ถูกต้องตามแหล่งข้อมูล ห้ามแทนด้วยภาพสต็อกที่ไม่เกี่ยวข้อง ห้ามสร้างตัวเลขหรือข้อความที่ไม่มีในข้อมูล",
            documentaryMascotInstruction,
            documentaryMascotIdentityInstruction,
          ]
        : []),
      ...(isCuriosityProductStory
        ? ["หากภาพแสดงเหตุการณ์ชวนสงสัยที่จัดฉากหรือสร้างด้วย AI ให้ถือเป็นภาพประกอบ/การจำลองเท่านั้น ห้ามทำให้ดูเหมือนหลักฐานยืนยันว่าเหตุการณ์จริงเกิดขึ้น หรือยืนยันว่าสินค้าทำให้เกิดผลลัพธ์นั้น คงสัดส่วนสินค้าตามจริงเมื่อเทียบกับคนและสิ่งแวดล้อม"]
        : []),
      ...(input.shot.cameraDirection
        ? [`มุมกล้อง/การเคลื่อนกล้อง: ${input.shot.cameraDirection}`]
        : []),
      `การกระทำที่ต้องเห็นอย่างชัดเจน: ${input.shot.movementDirection || input.shot.visualSummary}`,
      ...(input.shot.transition
        ? [`จังหวะเชื่อมฉาก: ${input.shot.transition}`]
        : []),
      hasProduct
        ? isProductShowcaseContent
          ? showcasePersonShot
            ? "จัดองค์ประกอบให้สินค้าเป็นวัตถุหลักที่ต้องเห็นชัดและคงอยู่ในทุกเฟรม มีคนหรือตัวละครผู้ใหญ่เพียงหนึ่งคนเป็นตัวเทียบสเกลขนาดเล็กในช็อตนี้ โดยห้ามบังหรือแทนสินค้า"
            : "จัดองค์ประกอบให้สินค้าเป็นวัตถุหลักที่ต้องเห็นชัดและคงอยู่ในทุกเฟรม ห้ามแทนสินค้าด้วยคน ฉากว่าง หรือพร็อพทั่วไป"
          : isProductInspiredContent || isTipsKnowledgeContent || isDocumentaryVisualExplainerContent
          ? "จัดองค์ประกอบให้เล่าเรื่องและการกระทำหลักชัดเจน หากมีสินค้าในทิศทางฉากให้ปรากฏอย่างเป็นธรรมชาติ ไม่ต้องจัดเป็นภาพขายสินค้า"
          : "จัดองค์ประกอบภาพให้เห็นสินค้าและการกระทำหลักชัดเจน ใช้มุมกล้องและระยะภาพที่สอดคล้องกับทิศทางภาพ พร้อมโฟกัสสินค้าคมชัด"
        : "จัดองค์ประกอบตามการกระทำหลักของช็อต โดยคงพร็อพให้เป็นของทั่วไปและไม่ให้สินค้าจริงเข้าฉาก",
      isProductShowcaseContent
        ? showcasePersonShot
          ? `แสดงสินค้าหรือสถาปัตยกรรมจริงตามภาพอ้างอิงเป็นวัตถุหลักของช็อต: ${input.shot.movementDirection || input.shot.visualSummary}. ให้มีคนหรือตัวละครผู้ใหญ่เพียงหนึ่งคนขนาดเล็กเป็นตัวเทียบสเกล ห้ามบังหรือแย่งจุดเด่นจากสินค้า และห้ามเป็นผู้พูดหน้ากล้อง; บทพูดเป็นเสียงบรรยายนอกจอเท่านั้น`
          : `แสดงสินค้าหรือสถาปัตยกรรมจริงตามภาพอ้างอิงเป็นวัตถุหลักของช็อต: ${input.shot.movementDirection || input.shot.visualSummary}. ห้ามแสดงคน ใบหน้า ร่างกาย มือ หรือเงาคน; บทพูดเป็นเสียงบรรยายนอกจอเท่านั้น`
        : `แสดงการกระทำนี้กำลังเกิดขึ้นจริง ณ จังหวะต้นของภาพ: ${input.shot.movementDirection || input.shot.visualSummary}. ให้มือและท่าทางทำสิ่งที่บทพูดระบุโดยตรง ห้ามแทนด้วยการนั่งคุยหรือวางสินค้าไว้ข้างหน้าเฉย ๆ`,
      ...(/ผม|หนังศีรษะ|สระผม|แชมพู|เซรั่ม|เส้นผม|hair|scalp|shampoo|serum/i.test(`${input.shot.visualSummary} ${input.shot.movementDirection ?? ""} ${dialogue}`)
        ? ["การดูแลเส้นผมต้องดูเป็นกิจวัตรจริงและสุภาพ: เห็นเฉพาะศีรษะ/เส้นผมกับมือที่กำลังทำงาน เสื้อผ้าทึบแสงปกปิดไหล่และลำตัว ไม่มีภาพเปลือยหรือท่าทางเชิงยั่วยุ"]
        : []),
      "ใช้แสงและฉากภาพยนตร์สมจริงให้เข้ากับเหตุการณ์ โดยรักษาความต่อเนื่องของสี แสง เสื้อผ้า และสถานที่ตลอด storyboard",
      isProductShowcaseContent
        ? `เสียงบรรยายนอกจอของช็อตนี้ (ห้ามสร้างผู้พูดในภาพหรือแปลงบทพูดเป็นภาพคน): ${dialogue}`
        : `บทพูดของช็อตนี้ (ต้องสะท้อนอารมณ์/สถานการณ์นี้ในภาพด้วย): ${dialogue}`,
      ...(wardrobeContinuityDirective
        ? [`ความต่อเนื่องของชุด: ${wardrobeContinuityDirective}`]
        : []),
      ...refLines,
      ...conversationLines,
      ...(minorNamesInShot.length > 0
        ? [`ความปลอดภัยตัวละคร: ${minorNamesInShot.join(", ")} อายุต่ำกว่า 18 ปี เป็นตัวประกอบเงียบเท่านั้น ต้องปิดปาก ไม่มีบทพูดหรือการขยับปาก และห้ามสัมผัสหรือใช้สินค้า ให้มีผู้ใหญ่กำกับอยู่ในฉากเดียวกัน`]
        : []),
      "ห้ามเพิ่มอุปกรณ์ คุณสมบัติ คำกล่าวอ้าง ราคา ข้อความซ้อน ป้าย โลโก้ ลายน้ำ หรือ UI ของ marketplace ที่ไม่มีหลักฐาน; ต้องคงฉลากและข้อความที่พิมพ์อยู่บนสินค้าเดิมตามภาพอ้างอิง",
      hasProduct
        ? "ต้องเห็นสินค้าอย่างชัดเจน ภาพสมจริง อัตราส่วน 9:16 และห้ามแสดงบทพูดเป็นข้อความบนภาพ"
        : "ภาพสมจริง อัตราส่วน 9:16 และห้ามแสดงบทพูดเป็นข้อความบนภาพ",
    ].join("\n");
    return appendEmotionalDirectionBestEffort(
      basePrompt,
      () => emotionalHint,
      PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
    );
  }

  const refLinesEng = hasProduct
    ? [`Use ${productTags} as the primary product reference and preserve the product's visible shape, color, materials, labels, logos, printed artwork, and proportions exactly. Never remove, blank, cover, blur, move, or redesign existing product marks; the no-text rule applies only to new overlays.`]
    : ["No product reference applies to this shot. Show only the generic prop described in the visual direction; do not replace it with the attached product."];
  if (hasCharacter) {
    refLinesEng.push(
      `Use ${characterTags} as the primary person/character reference image (character identity lock), preserving the character's facial features, identity, hairstyle, and appearance consistently.`
    );
    const wardrobeIdentityTags = castRoster
      .filter(entry => entry.storyWardrobeContinuity)
      .map(entry => `${entry.tag} ${entry.name}`);
    if (wardrobeIdentityTags.length > 0) {
      refLinesEng.push(
        `For ${wardrobeIdentityTags.join(", ")}, use the attached character portrait only to preserve face, age, hair, and body proportions. Do not copy its clothing, clothing colors, or accessories. Use only the selected wardrobe style and this shot's story/action for the outfit.`
      );
    }
  } else {
    refLinesEng.push(
      "If a person or character reference is supplied, preserve that identity consistently as a separate identity lock."
    );
  }
  if (environmentTags.length > 0) {
    refLinesEng.push(
      `Use ${environmentItems.map((item, index) => `${environmentTags[index]} ${clean(item.label) || clean(item.locationName)}${clean(item.description) || clean(item.locationDescription) ? ` — ${clean(item.description) || clean(item.locationDescription)}` : ""}`).join("; ")} as location and atmosphere references when they fit the event. Preserve the Drama Universe scene identity without forcing every shot into the same location.`
    );
  }

  const conversationLinesEng: string[] = [];
  if (rosterInShot.length > 0) {
    conversationLinesEng.push(
      "Cast in this clip:",
      ...rosterContext
    );
    const beatLinesEng = (input.shot.supportingBeats ?? [])
      .map(beat => {
        const entry = rosterInShot.find(item => item.castId === beat.castId);
        if (!entry || !clean(beat.action)) return null;
        return `${entry.tag} (${entry.name}) is: ${clean(beat.action)}`;
      })
      .filter((line): line is string => line !== null);
    if (beatLinesEng.length > 0) {
      conversationLinesEng.push("Supporting action in this shot:", ...beatLinesEng);
    }
  }

  const basePrompt = [
    `Create one vertical 9:16 ${isVisualEntertainmentContent ? "cinematic visual-entertainment image" : isDocumentaryVisualExplainerContent ? "documentary visual-explainer image" : isProductShowcaseContent ? "premium product-showcase image" : isTipsKnowledgeContent ? "knowledge-led story image" : hasProduct ? "story-led commerce image" : "story image"} for shot ${input.shot.shotId}.`,
    `Approved story summary: ${input.plan.storySummary}`,
    `Approved shot brief: ${input.shot.storySummary}`,
    ...(isDocumentaryVisualExplainerContent
      ? [
          "The main visual must directly explain the sourced fact or process in the narration. Use accurate objects, diagrams, spatial relationships, or process stages from the approved story; avoid unrelated stock imagery and invented numbers or labels.",
          documentaryMascotInstruction,
          documentaryMascotIdentityInstruction,
        ]
      : []),
    ...(isCuriosityProductStory
      ? ["If this image depicts a staged or AI-generated unusual event, treat it as an illustration or reenactment, never as evidence that the event occurred or that the product caused an outcome. Keep the product at realistic size relative to people and surroundings."]
      : []),
    ...(isProductShowcaseContent
      ? [
          showcasePersonShot
            ? "PRODUCT SHOWCASE VISUAL PRIORITY: Keep the exact supplied product clearly visible as the hero in every frame. This is the single designated person shot: include exactly one small, adult person or selected character as a secondary scale/context cue. Keep them unobtrusive; they must never cover, replace, hold, or present the product. No other people, visible speaker, or lip-sync. All other shots are product-only. Treat dialogue as off-camera voice-over. Preserve the product's exact identity and geometry."
            : "PRODUCT SHOWCASE VISUAL PRIORITY: The exact supplied product, building, vehicle, furnishing, or architectural installation must be visible and remain the visual hero for this entire shot. Keep it in frame throughout; never replace it with a person, an empty setting, or a generic prop. Use a striking product-first composition, elegant scale, truthful materials, considered lighting, craftsmanship details, and a believable setting. Product-only imagery: do not depict any person, presenter, character, face, body, hand, or human silhouette, even when mentioned in the approved shot brief; narration is off-camera voice-over only. Preserve the product's exact identity and geometry. For installed fixtures show them installed in their intended elevated/location context; for vehicles prioritize exterior form and meaningful interior details; for jewelry use refined macro/detail views. Do not invent features or change the design.",
          productShowcaseVisualProfile,
        ]
      : []),
    ...stagedCreativePromptLines(input.plan.creativeMetadata, "en"),
    ...(input.plan.creativeMetadata?.narrativeApproach
      ? [`Narrative approach: ${input.plan.creativeMetadata.narrativeApproach}`]
      : []),
    ...(input.plan.creativeMetadata?.knowledgeTopic
      ? [`Knowledge topic: ${input.plan.creativeMetadata.knowledgeTopic}`]
      : []),
    ...(input.plan.creativeMetadata?.visualEntertainmentFormat
      ? [`Visual entertainment format: ${input.plan.creativeMetadata.visualEntertainmentFormat}`]
      : []),
    ...(input.plan.creativeMetadata?.visualEventTypes?.length
      ? [`Visual event ideas: ${input.plan.creativeMetadata.visualEventTypes.join(", ")}`]
      : []),
    ...(input.shot.learningPoint
      ? [`Learning point: ${input.shot.learningPoint}`]
      : []),
    ...documentaryShotSourceLines(input.plan, input.shot, "en"),
    ...(input.shot.visualRole ? [`Visual role: ${input.shot.visualRole}`] : []),
    ...(input.shot.productRole ? [`Product role in this event: ${input.shot.productRole}`] : []),
    ...(input.plan.creativeMetadata?.presentationStyle === "drama_universe"
      ? [
          wardrobeContinuityDirective
            ? "Drama Universe continuity: preserve the selected characters' identity, the selected story wardrobe, supplied location, lighting, and cinematic atmosphere. Character portraits are identity-only and must not override the selected story wardrobe. Keep the scene inside the selected drama world; do not turn characters into presenters."
            : "Drama Universe continuity: preserve the selected characters' established identity and the supplied location, wardrobe, lighting, and cinematic atmosphere. Keep the scene inside the selected drama world; do not turn characters into presenters.",
        ]
      : []),
    ...(environmentTags.length > 0
      ? [`Drama Universe location references: ${environmentItems.map((item, index) => {
          const label = clean(item.label) || clean(item.locationName);
          const description = clean(item.description) || clean(item.locationDescription);
          return `${environmentTags[index]}${label ? ` ${label}` : ""}${description ? ` — ${description}` : ""}`;
        }).join("; ")}. Use a location that fits the shot and preserve its established atmosphere.`]
      : []),
    `Visual direction: ${input.shot.visualSummary}`,
    ...(input.shot.cameraDirection
      ? [`Camera framing and movement: ${input.shot.cameraDirection}`]
      : []),
    `Visible action: ${input.shot.movementDirection || input.shot.visualSummary}`,
    ...(wardrobeContinuityDirective
      ? [`WARDROBE CONTINUITY: ${wardrobeContinuityDirective}`]
      : []),
    ...(input.shot.transition
      ? [`Scene transition: ${input.shot.transition}`]
      : []),
    hasProduct
      ? isProductShowcaseContent
        ? showcasePersonShot
          ? "Compose the frame around the exact supplied product as the clear hero object, visible throughout, with one small adult person as a secondary scale cue."
          : "Compose the frame around the exact supplied product as the clear hero object, visible throughout. Never replace it with a person, an empty setting, or a generic prop."
        : "Compose the frame around the story and its main action. Include the product only as the shot direction calls for it; let it read as a natural story object, not a sales display."
      : "Compose the frame around the shot's main action. Keep any prop generic as described and leave the specific product out of frame.",
    isProductShowcaseContent
      ? showcasePersonShot
        ? `Show the exact supplied product as the hero at the start-frame moment: ${input.shot.movementDirection || input.shot.visualSummary}. Include exactly one small adult person or selected character only as a secondary scale cue; keep the product unobstructed and visually dominant, with no presenter or lip-sync. Approved dialogue is off-camera voice-over only.`
        : `Show the exact supplied product as the hero at the start-frame moment: ${input.shot.movementDirection || input.shot.visualSummary}. No people, faces, bodies, hands, silhouettes, presenters, or visible speakers; approved dialogue is off-camera voice-over only.`
      : `Show this exact action visibly in progress at the start-frame moment: ${input.shot.movementDirection || input.shot.visualSummary}. Hands and body posture must perform what the dialogue says; do not replace it with people sitting and talking or a product merely placed beside them.`,
    ...(/ผม|หนังศีรษะ|สระผม|แชมพู|เซรั่ม|เส้นผม|hair|scalp|shampoo|serum/i.test(`${input.shot.visualSummary} ${input.shot.movementDirection ?? ""} ${dialogue}`)
      ? ["For hair-care actions, show a natural, modest routine: focus on the head/hair and working hands; wear opaque clothing that covers shoulders and torso; no nudity or suggestive posing."]
      : []),
    "Use realistic cinematic lighting and a believable setting that fit the event; keep location, costume, color, and lighting continuity consistent across the storyboard.",
    isProductShowcaseContent
      ? `Off-camera voice-over narration only (do not depict a speaker or turn narration into people in the image): ${dialogue}`
      : `This shot's dialogue (the image MUST reflect this emotion/situation): ${dialogue}`,
    ...refLinesEng,
    ...conversationLinesEng,
    ...(minorNamesInShot.length > 0
      ? [`Character safety: ${minorNamesInShot.join(", ")} are under 18 and may only appear as silent supporting characters. Keep their mouths closed, give them no dialogue or lip movement, do not show them touching or using the product, and include adult supervision in the same frame.`]
      : []),
    "Photorealistic cinematic image, vertical 9:16. Do not invent accessories, claims, added text, price, badges, logos, watermarks, or marketplace UI. Preserve all existing product labels and printed marks from the reference.",
    hasProduct
      ? isProductShowcaseContent
        ? showcasePersonShot
          ? "Keep the exact supplied product clearly visible as the hero object for the entire frame. Include exactly one small adult person or selected character as a secondary scale cue, with no other person or human body part. Do not render dialogue as on-screen text."
          : "Keep the exact supplied product clearly visible as the hero object for the entire frame. No person or human body part may appear. Do not render dialogue as on-screen text."
        : "Keep the product recognizable when it is in this frame; do not make it the hero object unless the story calls for that. Do not render dialogue as on-screen text."
      : "Do not show the specific product; do not render the dialogue as on-screen text.",
    visualStyleDirective,
  ].join("\n");
  return appendEmotionalDirectionBestEffort(
    basePrompt,
    () => emotionalHint,
    PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_IMAGE_PROMPT_MAX_CHARS,
  );
}

/**
 * Deterministic (no LLM call) two-voice descriptor for a two-person
 * conversation clip. Mirrors the style of
 * `buildMarketplaceAutoReviewVoiceProfileDescriptor` in
 * `marketplaceAutoReviewService.ts` (facts-only, no invented details) but
 * intentionally does NOT reuse that legacy single-narrator "VOICE
 * CONSISTENCY LOCK" line — that lock forbids switching narrator, which would
 * directly defeat a two-person conversation.
 *
 * NOTE (skill-first restore, `planning/marketplace-staged-skill-first-restore`):
 * this descriptor's text is no longer injected into `buildStagedVideoPrompt`
 * — directing HOW the two voices should sound/perform is the
 * `product-review-sequential-storyboard` skill's job (see its Two-Person
 * Conversation Mode section), not this deterministic fallback's. The
 * function stays exported (it has no callers left in this file) as a
 * facts-only building block in case a future caller needs a deterministic
 * cast-voice label without any performance direction attached.
 */

export function buildStagedTwoVoiceDescriptor(
  cast: StagedCastMember[]
): string {
  // Two VOICES — read the leads, never the first two roster entries.
  const [host, guest] = selectStagedLeadCast(cast);
  const describeMember = (
    member: StagedCastMember | undefined,
    fallbackName: string,
    fallbackRole: "host" | "guest"
  ): string => {
    const name = clean(member?.name) || fallbackName;
    const roleLabel = member?.role ?? fallbackRole;
    const extra = [clean(member?.ageRange ?? undefined), clean(member?.descriptor)]
      .filter(Boolean)
      .join(", ");
    return extra ? `${name} (${roleLabel}, ${extra})` : `${name} (${roleLabel})`;
  };
  const hostLabel = describeMember(host, "the host", "host");
  const guestLabel = describeMember(guest, "the guest", "guest");
  return `two distinct, consistent voices — ${hostLabel} and ${guestLabel} — each speaker keeps the exact same voice, timbre, tone, and pacing across every clip; never swap voices between the two speakers.`;
}

export function buildStagedVideoPrompt(input: {
  plan: StagedStoryArcPlan;
  shot: StagedStoryArcShot;
  productReferenceCount?: number;
}): string {
  const thai = input.plan.languagePlan?.promptLanguage === "th";
  const visualStyleDirective = input.plan.visualStyle
    ? marketplaceAutoReviewVisualStyleShotDirective(
        input.plan.visualStyle,
        thai ? "th" : "en"
      )
    : "";
  const contentMode = stagedPlanContentMode(input.plan);
  const isProductInspiredContent = contentMode === "product_inspired";
  const isTipsKnowledgeContent = contentMode === "tips_knowledge_commerce";
  const isCuriosityProductStory =
    isTipsKnowledgeContent &&
    input.plan.creativeMetadata?.contentSubTone === "curiosity_product_story";
  const isVisualEntertainmentContent = contentMode === "visual_entertainment";
  const isDocumentaryVisualExplainerContent =
    contentMode === "documentary_visual_explainer";
  const isProductShowcaseContent = contentMode === "product_showcase";
  const hasProductReference =
    input.shot.productInShot !== false &&
    isStagedProductVisibleInShot(
      input.shot,
      input.plan.product.productName,
      input.plan.contentMode,
    ) &&
    (input.productReferenceCount ?? input.plan.product.imageUrls.length) > 0;
  const productIdentityLock = hasProductReference
    ? thai
      ? "ล็อกสินค้า: @Image2 คือภาพอ้างอิงสินค้าจริง วิดีโอต้องแสดงสินค้าชิ้นเดียวกันให้ตรงกับภาพอ้างอิงและภาพเริ่มต้น รักษารูปทรง สัดส่วน สี วัสดุ ฉลาก โลโก้ และชิ้นส่วน ห้ามเติม ตัด บิดเบี้ยว ยืดหด หรือออกแบบใหม่ ขนาดต้องสมจริงเมื่อเทียบกับคนและสิ่งแวดล้อม เปลี่ยนขนาดที่เห็นได้ตามมุมกล้องอย่างเป็นธรรมชาติเท่านั้น ห้ามสเกลกระโดดหรือ morph ผิดปกติ"
      : "PRODUCT IDENTITY LOCK: @Image2 is the exact product reference. Show the same product and match the reference and approved start frame. Preserve its shape, proportions, colors, materials, labels, logos, and components. Do not add, remove, warp, stretch, shrink, or redesign anything. Keep physical scale plausible relative to people and surroundings; apparent size may change naturally with camera perspective, never through sudden scale jumps or abnormal morphing."
    : "";
  const showcasePersonShot = isProductShowcasePersonShot(input.plan, input.shot.shotId);
  const productShowcaseVisualProfile = isProductShowcaseContent
    ? resolveMarketplaceAutoReviewProductShowcaseProfile({
        productName: input.plan.product.productName,
        description: input.plan.product.description ?? "",
        specs: input.plan.product.specs,
      })
    : "";
  const configuredNarrationVoice = clean(input.plan.creativeMetadata?.narrationVoiceProfile);
  const narrationVoiceDirective = isProductShowcaseContent
    ? configuredNarrationVoice
      ? `VOICE CONTINUITY LOCK: Use the same off-camera narrator voice in every shot: ${configuredNarrationVoice}. Do not change speaker identity, gender presentation, pitch, timbre, accent, pacing, or delivery between clips.`
      : input.plan.languagePlan?.dialogueLanguage === "en"
        ? "VOICE CONTINUITY LOCK: Use one consistent off-camera adult female narrator in every shot: warm, polished mid-low register, clear neutral English diction, calm confident delivery, and measured pacing. Keep the same speaker identity, pitch, timbre, accent, and delivery across all clips. Never read speaker-name labels aloud."
        : "ล็อกเสียงบรรยายให้คงที่ทุกช็อต: ใช้ผู้บรรยายหญิงวัยผู้ใหญ่คนเดิม เสียงโทนอุ่น นุ่มลึกช่วงกลางค่อนไปทางต่ำ ออกเสียงภาษาไทยชัด สำเนียงไทยกลาง จังหวะสุขุม มั่นใจ และเว้นวรรคพอดี ใช้เอกลักษณ์เสียง ระดับเสียง เนื้อเสียง สำเนียง และวิธีพูดเดิมทุกคลิป ห้ามอ่านชื่อผู้พูดออกเสียง"
    : "";
  const durationSeconds = input.shot.durationSeconds;
  const emotionalHint = composeSceneEmotionHintBestEffort(
    promptSceneDirectionBestEffort(input.plan, input.shot)
  );
  const cast = input.plan.cast ?? [];
  const documentaryMascotVideoInstruction = isDocumentaryVisualExplainerContent
    ? thai
      ? "คง mascot ผู้ช่วยภาพขนาดเล็กจากภาพที่ยอมรับแล้วไว้ริมเฟรมตลอดช็อต ให้ชี้หรือทำท่าประกอบกราฟิกโดยไม่มีบทพูด ห้ามใช้ role ผู้พูดหรือ cast เพื่อกำหนด mascot และห้ามเปลี่ยนตัวละครผู้พูด รักษาพื้นที่ภาพอธิบายอย่างน้อย 75% และ mascot ไม่เกิน 10% ของเฟรม"
      : "Keep the small visual mascot from the accepted image near the frame edge throughout this shot. It only points or gestures toward the graphics and has no dialogue. Never infer mascot identity from speaker/cast roles or change a speaking character. Preserve at least 75% of the frame for explanatory graphics and keep the mascot at or below 10%."
    : "";
  const documentaryMascotVideoIdentityInstruction = isDocumentaryVisualExplainerContent
    ? input.plan.creativeMetadata?.documentaryMascotName
      ? thai
        ? `คง mascot ตัวเดิมที่เลือกคือ ${input.plan.creativeMetadata.documentaryMascotName}${input.plan.creativeMetadata.documentaryMascotDescription ? ` — ${input.plan.creativeMetadata.documentaryMascotDescription}` : ""} โดยใช้เป็น mascot ตัวเล็กเท่านั้น ห้ามเปลี่ยนบทหรืออัตลักษณ์ของผู้พูด`
        : `Keep the selected mascot identity ${input.plan.creativeMetadata.documentaryMascotName}${input.plan.creativeMetadata.documentaryMascotDescription ? ` — ${input.plan.creativeMetadata.documentaryMascotDescription}` : ""} as the small mascot only. Do not change any speaker's identity or role.`
      : ""
    : "";
  const conversationMode = input.plan.conversationMode ??
    resolveStagedConversationMode(cast, contentMode);
  const isConversation = conversationMode !== "solo";
  // `dialogue` is the editable, hashed source of truth. `dialogueTurns` is a
  // derived cache and can be stale on older runs, so never append both forms
  // to a prompt. Vertical Drama uses the same pattern: resolve each spoken
  // name against labeled character portraits, then bind it to the matching
  // face in the accepted start frame.
  const safeDialogueSource = removeStagedMinorDialogueLines(input.shot.dialogue, cast);
  const safeDialogue = isProductShowcaseContent
    ? stripStagedDialogueSpeakerLabels(safeDialogueSource)
    : safeDialogueSource;
  const namedDialogue = parseSpeakerNamedDialogue(
    safeDialogue,
    cast.map(member => member.name)
  );
  const minorCast = cast.filter(isStagedCastMemberMinor);
  const usesSpeakerBinding = !isProductShowcaseContent &&
    (isConversation || (namedDialogue !== undefined && cast.length > 0));
  const normalizeName = (value: string) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const castByName = new Map(
    cast.map(member => [normalizeName(member.name), member])
  );
  const renderSpeaker = (speakerName: string) =>
    castByName.get(normalizeName(speakerName))?.name ?? speakerName;

  const conversationLinesTH: string[] = [];
  const conversationLinesEng: string[] = [];
  if (usesSpeakerBinding) {
    const visibleSpeakerLines = (namedDialogue ?? []).map(line => {
      const speakerName = renderSpeaker(line.speakerName);
      const fallbackCueEn =
        "not visually resolved by this text-only fallback; use offscreen voice-over and keep every visible mouth closed";
      const fallbackCueTh =
        "fallback แบบข้อความไม่สามารถตรวจยืนยันใบหน้าได้; ใช้เสียงบรรยายนอกจอและปิดปากตัวละครทุกคนในภาพ";
      return { speakerName, fallbackCueEn, fallbackCueTh };
    });
    if (visibleSpeakerLines.length > 0) {
      conversationLinesTH.push(
        "SPEAKER VISUAL MAP FOR THIS SHOT (safe fallback):",
        ...visibleSpeakerLines.map(
          ({ speakerName, fallbackCueTh }) =>
            `- ${speakerName}: ${fallbackCueTh}`
        ),
        "รหัส cast และป้าย @Image เป็นข้อมูลเฉพาะตอนเขียน Prompt เท่านั้น; ห้ามใช้แทนจุดสังเกตของคนในภาพจริง"
      );
      conversationLinesEng.push(
        "SPEAKER VISUAL MAP FOR THIS SHOT (safe fallback):",
        ...visibleSpeakerLines.map(
          ({ speakerName, fallbackCueEn }) =>
            `- ${speakerName}: ${fallbackCueEn}`
        ),
        "Cast IDs and @Image labels are authoring-only metadata; never use them as visual identifiers in the rendered video prompt."
      );
    }
    if (namedDialogue) {
      const cueForSpeaker = (speakerName: string, language: "th" | "en") => {
        const cue = visibleSpeakerLines.find(
          item => normalizeName(item.speakerName) === normalizeName(speakerName)
        );
        return language === "th"
          ? cue?.fallbackCueTh ?? "ใช้เสียงบรรยายนอกจอเพราะยังจับคู่ใบหน้าไม่ได้"
          : cue?.fallbackCueEn ?? "not visually resolved by this text-only fallback; use offscreen voice-over";
      };
      conversationLinesTH.push(
        "บทพูดที่อนุมัติแล้ว (พูดแต่ละบรรทัดครั้งเดียว ตามลำดับและข้อความนี้เท่านั้น):",
        ...namedDialogue.map((line, i) =>
          `${i + 1}. ${renderSpeaker(line.speakerName)} (${cueForSpeaker(line.speakerName, "th")}): "${line.line}"`
        )
      );
      conversationLinesEng.push(
        "Approved dialogue (speak each line exactly once, in this order, with no added or rewritten speech):",
        ...namedDialogue.map((line, i) =>
          `${i + 1}. ${renderSpeaker(line.speakerName)} (${cueForSpeaker(line.speakerName, "en")}): "${line.line}"`
        )
      );
    } else {
      conversationLinesTH.push(
        "บทพูดที่อนุมัติแล้ว (พูดข้อความนี้ครั้งเดียวตรงตามต้นฉบับ ห้ามเพิ่มหรือเขียนใหม่):",
        safeDialogue
      );
      conversationLinesEng.push(
        "Approved dialogue (speak this exact text once; do not add or rewrite speech):",
        safeDialogue
      );
    }
    conversationLinesTH.push(
      "ล็อกผู้พูดกับใบหน้า: fallback นี้ไม่มีการตรวจภาพเพื่อจับคู่ใบหน้า จึงห้ามเดาตัวตนหรือสั่งขยับปาก ให้ใช้เสียงบรรยายนอกจอเท่านั้น"
    );
    conversationLinesEng.push(
      "SPEAKER-TO-FACE LOCK: This text-only fallback has not visually matched the portraits to people in the accepted shot. Do not guess or assign visible lip movement; use offscreen voice-over and keep every visible mouth closed."
    );
  }

  // Supporting business + optional short line
  // (`planning/marketplace-four-character-cast/plan.md` §3). Kept in its own
  // block, AFTER the lead turns, so a supporting line can never be mistaken
  // for one of the two main voices or reorder the conversation.
  const supportingBeats = (input.shot.supportingBeats ?? [])
    .filter(beat => clean(beat.action))
    .map(beat => {
      const member = cast.find(candidate => candidate.castId === beat.castId);
      return member && isStagedCastMemberMinor(member)
        ? { ...beat, line: undefined }
        : beat;
    });
  if (supportingBeats.length > 0) {
    const castNameById = new Map(
      (input.plan.cast ?? []).map(member => [member.castId, member.name])
    );
    const describeBeat = (beat: StagedSupportingBeat) => {
      const name = castNameById.get(beat.castId) || beat.castId;
      const line = clean(beat.line);
      return { name, action: clean(beat.action), line };
    };
    conversationLinesTH.push(
      "ตัวประกอบในช็อตนี้ (ไม่ใช่ผู้พูดหลัก):",
      ...supportingBeats.map(beat => {
        const { name, action, line } = describeBeat(beat);
        return line
          ? `- ${name} กำลัง ${action} และพูดสั้น ๆ ว่า "${line}"`
          : `- ${name} กำลัง ${action} โดยไม่มีบทพูด`;
      })
    );
    conversationLinesEng.push(
      "Supporting cast in this shot (not a main speaker):",
      ...supportingBeats.map(beat => {
        const { name, action, line } = describeBeat(beat);
        return line
          ? `- ${name} is ${action}, with one short line: "${line}"`
          : `- ${name} is ${action}, with no spoken line`;
      })
    );
  }

  if (thai) {
    const basePrompt = [
      isVisualEntertainmentContent
        ? `สร้างวิดีโอภาพยนตร์สั้นแนวตั้ง 9:16 ความยาว ${durationSeconds} วินาทีสำหรับช็อตที่ ${input.shot.shotId}`
        : isDocumentaryVisualExplainerContent
        ? `สร้างวิดีโอสารคดีอธิบายความรู้แนวตั้ง 9:16 ความยาว ${durationSeconds} วินาทีสำหรับช็อตที่ ${input.shot.shotId}`
        : isProductShowcaseContent
        ? `สร้างวิดีโอ Product Showcase แนวตั้ง 9:16 ความยาว ${durationSeconds} วินาทีสำหรับช็อตที่ ${input.shot.shotId}`
        : isProductInspiredContent || isTipsKnowledgeContent
        ? `สร้างวีดีโอเล่าเรื่องแนวตั้ง 9:16 ความยาว ${durationSeconds} วินาทีสำหรับช็อตที่ ${input.shot.shotId} เท่านั้น`
        : `สร้างวีดีโอรีวิวสินค้าแบบเล่าเรื่องแนวตั้ง 9:16 ความยาว ${durationSeconds} วินาทีสำหรับช็อตที่ ${input.shot.shotId} เท่านั้น`,
      `ใช้ภาพที่ยอมรับแล้วของช็อตที่ ${input.shot.shotId} เป็นแหล่งภาพต้นฉบับที่ต้องคงเอกลักษณ์ไว้`,
      productIdentityLock,
      ...(usesSpeakerBinding
        ? []
        : [safeDialogue ? `บทพูดที่ยืนยันแล้ว (ห้ามเขียนใหม่): ${safeDialogue}${isProductShowcaseContent ? " ใช้เป็นเสียงบรรยายนอกจอเท่านั้น ไม่มีผู้พูดหรือการขยับปากในภาพ" : ""}` : "ช็อตนี้ไม่มีบทพูด ให้ทุกคนเงียบและปิดปากตามธรรมชาติ"]),
      `บริบทเรื่องที่ยืนยันแล้ว: ${input.shot.storySummary}`,
      ...(isDocumentaryVisualExplainerContent
        ? [documentaryMascotVideoInstruction, documentaryMascotVideoIdentityInstruction, "รักษาภาพและการเคลื่อนไหวให้ตรงกับข้อเท็จจริงหรือขั้นตอนที่ช็อตนี้กำลังอธิบาย ห้ามเพิ่มตัวเลข ป้าย หรือข้อมูลใหม่"]
        : []),
      ...(isCuriosityProductStory
        ? ["หากเหตุการณ์เป็นการจัดฉากหรือสร้างด้วย AI ให้สื่อว่าเป็นภาพประกอบ/การจำลอง ไม่ใช่หลักฐานของเหตุการณ์จริงหรือผลลัพธ์สินค้า รักษาสัดส่วนสินค้าให้สมจริง และห้ามสื่อว่าสินค้าเป็นสาเหตุของเหตุการณ์หรือผลลัพธ์หากข้อมูลที่มีไม่รองรับ"]
        : []),
      ...(isProductShowcaseContent
      ? [showcasePersonShot
        ? "PRODUCT SHOWCASE VISUAL PRIORITY: Keep the supplied product clearly visible as the hero throughout this shot. Include exactly one small adult person or selected character only as a secondary scale cue. No presenter, visible speaker, or lip-sync. Treat approved dialogue as voice-over narration."
        : "PRODUCT SHOWCASE VISUAL PRIORITY: Keep the supplied product or architecture as the hero throughout this shot. Use slow, deliberate camera movement that reveals form, finish, scale, installation, exterior or interior detail as appropriate. No presenter, character action, lip-sync, or person in frame. Use the approved dialogue only as voice-over narration. Preserve exact product design and do not invent features.", productShowcaseVisualProfile]
        : []),
      ...(narrationVoiceDirective ? [narrationVoiceDirective] : []),
      ...stagedCreativePromptLines(input.plan.creativeMetadata, "th"),
      ...(input.plan.creativeMetadata?.narrativeApproach
        ? [`แนวทางการเล่า: ${input.plan.creativeMetadata.narrativeApproach}`]
        : []),
      ...(input.plan.creativeMetadata?.knowledgeTopic
        ? [`หัวข้อความรู้: ${input.plan.creativeMetadata.knowledgeTopic}`]
        : []),
      ...(input.plan.creativeMetadata?.visualEntertainmentFormat
        ? [`แนวภาพยนตร์: ${input.plan.creativeMetadata.visualEntertainmentFormat}`]
        : []),
      ...(input.plan.creativeMetadata?.visualEventTypes?.length
        ? [`แนวเหตุการณ์ภาพ: ${input.plan.creativeMetadata.visualEventTypes.join(", ")}`]
        : []),
      ...(input.plan.creativeMetadata?.audioMode
        ? [`แนวเสียง: ${input.plan.creativeMetadata.audioMode}`]
        : []),
      ...(input.plan.creativeMetadata?.musicDirection
        ? [`แนวดนตรี: ${input.plan.creativeMetadata.musicDirection}`]
        : []),
      ...(input.plan.creativeMetadata?.soundDesignDirection
        ? [`แนว Sound Design: ${input.plan.creativeMetadata.soundDesignDirection}`]
        : []),
      ...(input.plan.creativeMetadata?.productIntegrationStrategy
        ? [`แนวทางเชื่อมสินค้า: ${input.plan.creativeMetadata.productIntegrationStrategy}`]
        : []),
      ...(input.plan.creativeMetadata?.productExposureLevel
        ? [`ระดับการเห็นสินค้า: ${input.plan.creativeMetadata.productExposureLevel}`]
        : []),
      ...(isVisualEntertainmentContent && input.plan.creativeMetadata?.musicDirection
        ? ["ใช้เฉพาะเพลงที่ผู้ใช้ให้มาหรือมีสิทธิ์นำมาใช้ ห้ามเลียนแบบเพลงมีลิขสิทธิ์"]
        : []),
      ...(input.shot.learningPoint ? [`สาระของช็อตนี้: ${input.shot.learningPoint}`] : []),
      ...documentaryShotSourceLines(input.plan, input.shot, "th"),
      ...(input.shot.productRole ? [`บทบาทสินค้าในเหตุการณ์นี้: ${input.shot.productRole}`] : []),
      ...(input.plan.creativeMetadata?.presentationStyle === "drama_universe"
        ? ["ความต่อเนื่องของ Drama Universe: รักษาบุคลิก ความสัมพันธ์ เสียง เสื้อผ้า สถานที่ แสง และภาษาภาพตามข้อมูลอ้างอิงของละคร อย่าเปลี่ยนตัวละครให้เป็นพิธีกรหรือพนักงานขาย"]
        : []),
      ...conversationLinesTH,
      ...(minorCast.length
        ? [`ข้อกำหนดความปลอดภัย: ${minorCast.map(member => member.name).join(", ")} อายุต่ำกว่า 18 ปี ห้ามพูด ร้องเพลง พากย์ หรือขยับปากให้ตรงเสียงโดยเด็ดขาด ให้ปิดปากและเงียบตลอดช็อต อนุญาตเฉพาะเสียงผู้ใหญ่ที่อยู่นอกจอ`]
        : []),
      ...(input.shot.cameraDirection ? [`มุมกล้องที่วางแผนไว้: ${input.shot.cameraDirection}`] : []),
      ...(input.shot.movementDirection ? [`การกระทำของช็อต: ${input.shot.movementDirection}`] : []),
      ...(input.shot.transition ? [`การเชื่อมจาก/ไปฉาก: ${input.shot.transition}`] : []),
      usesSpeakerBinding
        ? `กล้อง/การกระทำ: ต่อจากภาพที่อนุมัติและแสดงการกระทำหลักตามทิศทางนี้: ${input.shot.visualSummary}; รักษาความต่อเนื่องของเหตุการณ์และตัวละครให้เห็นการเคลื่อนไหวชัดเจน`
        : `เริ่มจากภาพที่ยอมรับแล้วและแสดงการกระทำหลักตามทิศทางภาพนี้: ${input.shot.visualSummary}; รักษาความต่อเนื่องของฉากและวัตถุที่เกี่ยวข้องขณะเคลื่อนไหว`,
      input.shot.productInShot === false
        ? "ช็อตนี้ไม่แสดงสินค้าที่แนบมา; คงสินค้านอกเฟรมและเล่าเหตุการณ์ตามภาพต้นฉบับ"
        : null,
      usesSpeakerBinding
        ? `จังหวะ: เริ่มการกระทำช่วงต้น แสดงชัดช่วงกลาง แล้วหยุดอย่างเป็นธรรมชาติก่อนครบ ${durationSeconds} วินาที`
        : `จังหวะเวลา: ช่วงต้นตั้งภาพและเริ่มการกระทำ ช่วงกลางแสดงการเคลื่อนไหวให้เห็นชัด ช่วงท้ายหยุดอย่างเป็นธรรมชาติภายใน ${durationSeconds} วินาที; การเคลื่อนไหวต้องนุ่มนวลและสมจริง`,
      usesSpeakerBinding
        ? "เสียง: พูดเฉพาะบทที่อนุมัติให้ตรงตามข้อความ ห้ามเพิ่มเสียงบรรยายหรือประโยคอื่น; ห้ามเพิ่มคำกล่าวอ้าง ข้อความ โลโก้ หรือลายน้ำ"
        : "ใช้เสียงบทพูดที่ยืนยันแล้วตามตัวอักษร ไม่เพิ่มบทพูดอื่น; ห้ามเพิ่มคำกล่าวอ้าง ราคา ข้อความบนจอ caption โลโก้ ลายน้ำ หรือ UI ที่ไม่มีหลักฐาน",
      visualStyleDirective,
    ].filter((part): part is string => Boolean(part)).join("\n");
    return appendEmotionalDirectionBestEffort(
      basePrompt,
      () => emotionalHint,
      PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_VIDEO_PROMPT_MAX_CHARS,
    );
  }
  const basePrompt = [
      isVisualEntertainmentContent
        ? `Create a ${durationSeconds}-second cinematic visual-entertainment short in vertical 9:16 for shot ${input.shot.shotId}.`
        : isDocumentaryVisualExplainerContent
        ? `Create a ${durationSeconds}-second documentary knowledge-explainer video in vertical 9:16 for shot ${input.shot.shotId}.`
        : isProductShowcaseContent
        ? `Create a ${durationSeconds}-second premium product-showcase video in vertical 9:16 for shot ${input.shot.shotId}.`
        : isProductInspiredContent || isTipsKnowledgeContent
        ? `Create a ${durationSeconds}-second vertical 9:16 story-led video for shot ${input.shot.shotId}.`
        : `Create a ${durationSeconds}-second vertical 9:16 story-led commerce video for shot ${input.shot.shotId}.`,
    `Use the accepted image artifact for shot ${input.shot.shotId} as the exact visual source.`,
    productIdentityLock,
    ...(usesSpeakerBinding
      ? []
      : [safeDialogue ? `${isProductShowcaseContent ? "Approved off-camera voice-over narration (must not be rewritten; no visible speaker or lip-sync)" : "Approved dialogue (must not be rewritten)"}: ${safeDialogue}` : "This shot has no dialogue; keep the approved product image as the visual focus without adding a presenter." ]),
    `Approved story context: ${input.shot.storySummary}`,
    ...(isDocumentaryVisualExplainerContent
      ? [documentaryMascotVideoInstruction, documentaryMascotVideoIdentityInstruction, "Keep motion and visuals faithful to the fact or process this shot explains. Do not add numbers, labels, or new information."]
      : []),
    ...(isCuriosityProductStory
      ? ["If the event is staged or AI-generated, present it as an illustration or reenactment, not as proof that the event happened or that the product caused an outcome. Keep the product at a realistic scale and do not imply unsupported causality."]
      : []),
    ...(isProductShowcaseContent
      ? [showcasePersonShot
        ? "PRODUCT SHOWCASE VISUAL PRIORITY: Keep the supplied product clearly visible as the hero throughout this shot. Include exactly one small adult person or selected character only as a secondary scale cue. No presenter, visible speaker, or lip-sync. Treat approved dialogue as off-camera voice-over."
        : "PRODUCT SHOWCASE VISUAL PRIORITY: Keep the supplied product, building, vehicle, furnishing, or installation clearly visible as the visual hero for the entire shot. Reveal its form, finish, scale, installed context, exterior/interior detail, or supported assembly state with slow, deliberate camera movement. Product-only visuals: no presenter, character action, visible speaker, lip-sync, person, face, body, hand, or human silhouette, even if the approved shot brief describes one. Treat the approved dialogue only as off-camera voice-over. Preserve exact product geometry and component continuity; do not invent features or parts.", productShowcaseVisualProfile]
      : []),
    ...(narrationVoiceDirective ? [narrationVoiceDirective] : []),
    ...stagedCreativePromptLines(input.plan.creativeMetadata, "en"),
    ...(input.plan.creativeMetadata?.narrativeApproach
      ? [`Narrative approach: ${input.plan.creativeMetadata.narrativeApproach}`]
      : []),
    ...(input.plan.creativeMetadata?.knowledgeTopic
      ? [`Knowledge topic: ${input.plan.creativeMetadata.knowledgeTopic}`]
      : []),
    ...(input.plan.creativeMetadata?.visualEntertainmentFormat
      ? [`Cinematic format: ${input.plan.creativeMetadata.visualEntertainmentFormat}`]
      : []),
    ...(input.plan.creativeMetadata?.visualEventTypes?.length
      ? [`Visual event ideas: ${input.plan.creativeMetadata.visualEventTypes.join(", ")}`]
      : []),
    ...(input.plan.creativeMetadata?.audioMode
      ? [`Audio mode: ${input.plan.creativeMetadata.audioMode}`]
      : []),
    ...(input.plan.creativeMetadata?.musicDirection
      ? [`Music direction: ${input.plan.creativeMetadata.musicDirection}`]
      : []),
    ...(input.plan.creativeMetadata?.soundDesignDirection
      ? [`Sound design: ${input.plan.creativeMetadata.soundDesignDirection}`]
      : []),
    ...(input.plan.creativeMetadata?.productIntegrationStrategy
      ? [`Product integration strategy: ${input.plan.creativeMetadata.productIntegrationStrategy}`]
      : []),
    ...(input.plan.creativeMetadata?.productExposureLevel
      ? [`Product exposure level: ${input.plan.creativeMetadata.productExposureLevel}`]
      : []),
    ...(isVisualEntertainmentContent && input.plan.creativeMetadata?.musicDirection
      ? ["Use only supplied or otherwise rights-cleared music; do not imitate copyrighted tracks."]
      : []),
    ...(input.shot.learningPoint ? [`Learning point: ${input.shot.learningPoint}`] : []),
    ...documentaryShotSourceLines(input.plan, input.shot, "en"),
    ...(input.shot.productRole ? [`Product role in this event: ${input.shot.productRole}`] : []),
    ...(input.plan.creativeMetadata?.presentationStyle === "drama_universe"
      ? ["Drama Universe continuity: preserve established personality, relationships, voice, wardrobe, setting, lighting, and cinematic language from the supplied references. Do not turn the characters into presenters or sales staff."]
      : []),
    ...conversationLinesEng,
    ...(minorCast.length
      ? [`MINOR SPEECH SAFETY LOCK: ${minorCast.map(member => member.name).join(", ")} is under 18 and must never speak, sing, narrate, ad-lib, or lip-sync. Keep their mouth closed and keep them silent throughout this shot. Only an adult off-screen narrator may speak.`]
      : []),
    ...(input.shot.cameraDirection ? [`Planned camera: ${input.shot.cameraDirection}`] : []),
    ...(input.shot.movementDirection ? [`Shot action: ${input.shot.movementDirection}`] : []),
    ...(input.shot.transition ? [`Scene transition: ${input.shot.transition}`] : []),
    usesSpeakerBinding
      ? `Camera/action: continue from the accepted image and show the main action matching: ${input.shot.visualSummary}. Preserve the story event and character continuity while keeping the action visibly alive.`
      : `Camera and action: start from the accepted image, then show the main action matching this shot's visual direction: ${input.shot.visualSummary}. Keep the story setting and relevant objects consistent during motion.`,
    ...(input.shot.productInShot === false
      ? ["This shot does not show the attached product; keep it out of frame and continue the story from the accepted image."]
      : []),
    usesSpeakerBinding
      ? `Pacing: begin early, show the action clearly mid-shot, then settle naturally before ${durationSeconds} seconds.`
      : `Timing: establish the frame and begin the action early, show the movement clearly through the middle, and settle naturally before the ${durationSeconds}-second shot ends. Use smooth, physically coherent motion.`,
    usesSpeakerBinding
      ? "Audio: speak only the approved lines verbatim, naturally; add no narration or other speech."
      : "Audio: speak only the approved dialogue exactly as written, with natural pacing and relevant room ambience; do not add narration or other lines.",
    visualStyleDirective,
    ...(usesSpeakerBinding
      ? []
      : ["If a person or character reference is supplied, preserve that identity consistently throughout the shot."]),
    usesSpeakerBinding
        ? isDocumentaryVisualExplainerContent
          ? "Documentary visual-explainer video, vertical 9:16. Keep the approved explanation and mascot visually consistent; no unsupported claims, text, logos, watermarks, or marketplace UI."
          : isVisualEntertainmentContent
          ? "Cinematic visual-entertainment short, vertical 9:16. Follow the selected visual language while preserving supplied character and product identity; no unsupported product-result claim, unprovided text, logo, watermark, or marketplace UI."
          : isProductInspiredContent || isTipsKnowledgeContent
        ? "Photorealistic vertical 9:16 story video. No unsupported claims, on-screen text, captions, logos, watermarks, or marketplace UI."
        : "Photorealistic vertical 9:16 commercial video. No unsupported claims, on-screen text, captions, logos, watermarks, or marketplace UI."
        : isDocumentaryVisualExplainerContent
          ? "Photorealistic documentary explainer video, vertical 9:16. Preserve the small mascot and accurate knowledge visual; no unsupported claims, captions, logos, watermarks, or marketplace UI."
          : isVisualEntertainmentContent
          ? "Cinematic visual-entertainment short film, vertical 9:16. Follow the selected visual language and preserve the exact product where it appears; no unsupported claims, captions, logos, watermarks, or marketplace UI."
          : isProductInspiredContent || isTipsKnowledgeContent
        ? "Photorealistic story-led short-form video, vertical 9:16. Do not add unsupported claims, captions, logos, watermarks, or marketplace UI."
        : "Photorealistic commercial short-form video, vertical 9:16. Do not add unsupported claims, price text, captions, logos, watermarks, or marketplace UI.",
  ].join("\n");
  return appendEmotionalDirectionBestEffort(
    basePrompt,
    () => emotionalHint,
    PRODUCT_REVIEW_SEQUENTIAL_STORYBOARD_VIDEO_PROMPT_MAX_CHARS,
  );
}

export function buildStagedCheckpoint(input: {
  checkpointId: string;
  kind: HumanApprovalCheckpointV1["kind"];
  shotId?: number | null;
  revision: number;
  contentHash: string;
  estimatedCredits?: number | null;
  model?: string | null;
  provider?: string | null;
  referenceManifestHash?: string | null;
  // When present, the checkpoint is constructed already `approved` — with
  // `approvedHash`/`approvedByUserId`/`approvedAt` populated — instead of
  // `awaiting`. Field population mirrors exactly what the "approve" branch
  // of `transitionStagedCheckpoint` already does (see
  // marketplaceAutoReviewStagedCheckpointService.ts) so an auto-approved
  // checkpoint is indistinguishable from one a human approved by hand.
  // Callers building a `story_plan` checkpoint must NEVER pass this: story
  // plan confirmation is the one deliberately-kept manual gate. Omitting
  // this param reproduces the previous "awaiting" output exactly.
  autoApprove?: { userId: number; approvedAt?: string } | null;
  /** Explicit user request to spend media credits for this prompt. A
   *  generated/approved prompt alone must never dispatch a render. */
  mediaDispatchIntent?: {
    requestedByUserId: number;
    requestedAt?: string;
  } | null;
  // Non-blocking adherence warnings from `assessStagedPlanAdherence`
  // (tone/structure/conversation turns). Only meaningful on `story_plan`
  // checkpoints; omit or pass an empty array everywhere else.
  adherenceWarnings?: string[];
}): HumanApprovalCheckpointV1 {
  const shotScoped =
    input.kind === "image_prompt" ||
    input.kind === "image_result" ||
    input.kind === "video_prompt" ||
    input.kind === "video_result";
  const autoApprove = input.autoApprove;
  const mediaDispatchIntent = input.mediaDispatchIntent;
  return {
    checkpointId: input.checkpointId,
    kind: input.kind,
    scope: shotScoped ? "shot" : "run",
    shotId: shotScoped ? (input.shotId ?? null) : null,
    state: autoApprove ? "approved" : "awaiting",
    revision: Math.max(1, input.revision),
    contentHash: input.contentHash,
    approvedHash: autoApprove ? input.contentHash : null,
    approvedByUserId: autoApprove ? autoApprove.userId : null,
    approvedAt: autoApprove
      ? (autoApprove.approvedAt ?? new Date().toISOString())
      : null,
    consumedAt: null,
    consumedByOperationId: null,
    rejectionReasonCode: null,
    estimatedCredits: input.estimatedCredits ?? null,
    approvedModel: input.model ?? null,
    approvedProvider: input.provider ?? null,
    approvedSafetyVerdict: "passed",
    approvedReferenceManifestHash: input.referenceManifestHash ?? null,
    ...(mediaDispatchIntent
      ? {
          mediaDispatchIntent: {
            requestedByUserId: mediaDispatchIntent.requestedByUserId,
            requestedAt:
              mediaDispatchIntent.requestedAt ?? new Date().toISOString(),
          },
        }
      : {}),
    ...(input.adherenceWarnings && input.adherenceWarnings.length > 0
      ? { adherenceWarnings: input.adherenceWarnings }
      : {}),
  };
}

export function buildStagedPlanView(plan: StagedStoryArcPlan) {
  return {
    title: plan.title,
    contentMode: stagedPlanContentMode(plan),
    ...(plan.visualStyle ? { visualStyle: plan.visualStyle } : {}),
    ...(plan.expectedShotCount !== undefined
      ? { expectedShotCount: plan.expectedShotCount }
      : {}),
    storySummary: plan.storySummary,
    source: plan.source,
    ...(plan.openingHook ? { openingHook: plan.openingHook } : {}),
    ...(plan.conceptOptions ? { conceptOptions: plan.conceptOptions } : {}),
    ...(plan.selectedConceptId
      ? { selectedConceptId: plan.selectedConceptId }
      : {}),
    ...(plan.creativeMetadata
      ? { creativeMetadata: plan.creativeMetadata }
      : {}),
    planRevision: plan.planRevision,
    storyPlanHash: plan.storyPlanHash,
    shots: plan.shots,
    referenceManifestHash: plan.referenceManifestHash,
    ...(plan.languagePlan ? { languagePlan: plan.languagePlan } : {}),
    ...(plan.creativeDirection ? { creativeDirection: plan.creativeDirection } : {}),
  };
}

/**
 * Checks authored plan structure and returns non-blocking adherence warnings.
 * Malformed plan input throws so QC errors cannot be hidden as a clean result.
 */
export function assessStagedPlanAdherence(
  plan: StagedStoryArcPlan,
  options: {
    storytellingStructure?: string | null;
    reviewTone?: string | null;
    conversationMode?: StagedConversationMode;
  }
): { warnings: StagedSafeReasonCode[] } {
  const warnings: StagedSafeReasonCode[] = [];
  const structureKey = clean(options.storytellingStructure);
  const toneKey = clean(options.reviewTone);
  const conversationMode =
    options.conversationMode ??
    resolveStagedConversationMode(plan.cast ?? [], stagedPlanContentMode(plan));
  if (!Array.isArray(plan.shots) || plan.shots.length === 0) {
    throw new Error("STAGED_PLAN_SHOTS_REQUIRED_FOR_ADHERENCE_CHECK");
  }
  const shots = plan.shots;

  if (structureKey) {
    const hasEmptyBeat = shots.some(
      shot => !clean(shot?.title) || !clean(shot?.storySummary)
    );
    if (hasEmptyBeat) {
      warnings.push("staged_structure_beat_missing");
    }
  }

  if (toneKey) {
    const allDialogueBlank = shots.every(shot => !clean(shot?.dialogue));
    if (allDialogueBlank) {
      warnings.push("staged_tone_not_adhered");
    }
  }

  return { warnings };
}

export async function generateStagedStoryArcPlanWithLLM(input: {
  planStoryAnimations?: boolean;
  runId: string;
  userId?: number;
  tenantId?: string;
  product: StagedStoryArcProduct;
  referenceManifestHash: string;
  revision?: number;
  previousStorySummary?: string | null;
  languagePlan?: StagedStoryArcLanguagePlan;
  reviewFormat?: string | null;
  reviewTone?: string | null;
  storytellingStructure?: string | null;
  contentMode?: MarketplaceAutoReviewContentMode | null;
  productDemoMode?: "auto" | "required" | "none" | null;
  tipsKnowledgeConfig?: unknown;
  pageDna?: string | null;
  pageDnaSnapshotId?: string | null;
  experimentId?: string | null;
  targetAudience?: string | null;
  excludePromotionalContent?: boolean;
  hookIntensity?: HookIntensity;
  hookConceptCount?: 3 | 5;
  /** User guidance for review ideas, separate from product facts. */
  additionalIdeaGuidance?: string | null;
  /** User-supplied character guidance for productless Visual Entertainment. */
  characterBrief?: string | null;
  /** Retained source brief passed from a saved plan when a documentary storyboard is revised. */
  documentaryResearchContext?: DocumentaryVisualExplainerResearchContext | null;
  model?: string | null;
  // Additive (opt-in). See buildStagedStoryArcPlan.
  cast?: StagedCastMember[];
  shotDurationSeconds?: number;
  // Additive (opt-in, feature/marketplace-flexible-shots). New fixed counts
  // are 2..18; persisted fixed runs up to 30 remain valid for redrafts. The
  // literal "auto" lets the LLM decide within 2..18 using
  // `shotDurationSeconds` as the pacing criterion. Omitted defaults to 4.
  shotCount?: number | "auto";
  selectedConcept?: StagedStoryConceptOption;
  /** Existing options to retain when a selected-concept story draft omits them. */
  preservedConceptOptions?: StagedStoryConceptOption[];
  conceptsOnly?: boolean;
  /** Plan directly from a user-selected Visual Entertainment setup idea. */
  skipConceptSelection?: boolean;
  usedReviewConcepts?: UsedReviewConcept[];
  /** Previously shown ideas are prompt-only context and never enter duplicate validation. */
  priorConceptSuggestions?: UsedReviewConcept[];
  /** Parsed from run metadata by the staged pipeline; omitted is legacy-safe. */
  creativeDirection?: MarketplaceCreativeDirectionRequest | null;
  /** Optional visual direction that affects story framing without changing product facts. */
  visualStyle?: MarketplaceAutoReviewVisualStyle | null;
  /** Optional run metadata; malformed values are ignored by the best-effort resolver. */
  emotionalDirection?: unknown;
  /** Existing series/scene references that may guide story and visual continuity. */
  dramaUniverseContext?: {
    seriesIds?: string[];
    seriesContext?: string;
    environmentReferences?: Array<{ label?: string; description?: string }>;
  };
}): Promise<StagedStoryArcPlan> {
  let chosenModel = input.model?.trim();
  if (!chosenModel || chosenModel === "__automatic__") {
    // Automatic selection uses the configured recommended model resolver.
    // A resolver error is an error for this run; never substitute a default.
    const { resolveQualityLargeContextModelId } =
      await import("./verticalDramaImproveScript");
    chosenModel = (await resolveQualityLargeContextModelId())?.trim() || "";
  }
  if (!chosenModel || chosenModel === "__automatic__") {
    throw new Error("STAGED_STORY_PLAN_MODEL_NOT_CONFIGURED");
  }
  if (!Number.isSafeInteger(input.userId) || !input.tenantId?.trim()) {
    throw new Error("STAGED_STORY_PLAN_OWNER_CONTEXT_REQUIRED");
  }
  const referenceManifestHash = clean(input.referenceManifestHash);
  if (!referenceManifestHash) {
    throw new Error("STAGED_STORY_PLAN_REFERENCE_MANIFEST_HASH_REQUIRED");
  }

  const skillId = "marketplace-auto-review-story-arc";
  const skillSync = await syncSingleSkillIfChanged(skillId);
  if (skillSync.error) {
    throw new Error(`STAGED_STORY_PLAN_SKILL_SYNC_FAILED:${skillSync.error}`);
  }
  const skill = await getSkillByIdAsync(skillId);
  const skillInstructions = String(
    skill?.systemPrompt ?? skill?.skillContent ?? ""
  ).trim();
  if (!skillInstructions) {
    throw new Error("STAGED_STORY_PLAN_SKILL_NOT_AVAILABLE");
  }

  const productName = clean(input.product.productName);
  if (!productName) throw new Error("STAGED_STORY_PLAN_PRODUCT_NAME_REQUIRED");
  if (productName.length > 240)
    throw new Error("STAGED_STORY_PLAN_PRODUCT_NAME_TOO_LONG");
  const productDescription = boundStagedStoryPlanProductDescription(
    input.product.description
  );
  if (productDescription.length > STAGED_STORY_PLAN_PRODUCT_DESCRIPTION_MAX_CHARS) {
    throw new Error("STAGED_STORY_PLAN_PRODUCT_DESCRIPTION_TOO_LONG");
  }
  const creativeDirection = resolveMarketplaceCreativeDirection({
    request: input.creativeDirection,
    product: {
      productName,
      description: productDescription || null,
      specs: input.product.specs,
      imageUrls: input.product.imageUrls,
    },
  });
  const contentMode = resolveMarketplaceAutoReviewContentMode({
    contentMode: input.contentMode,
    legacyEmotionalDirection: input.emotionalDirection,
  });
  const isProductInspiredContent = contentMode === "product_inspired";
  const isTipsKnowledgeContent = contentMode === "tips_knowledge_commerce";
  const isVisualEntertainmentContent = contentMode === "visual_entertainment";
  const isDocumentaryVisualExplainerContent =
    contentMode === "documentary_visual_explainer";
  const isProductShowcaseContent = contentMode === "product_showcase";
  const productShowcaseVisualProfile = isProductShowcaseContent
    ? resolveMarketplaceAutoReviewProductShowcaseProfile({
        productName,
        description: productDescription,
        specs: input.product.specs,
      })
    : "";
  const documentaryMascotContext = documentaryMascotContextFromGuidance(
    input.additionalIdeaGuidance,
  );
  let documentarySkillInstructions = "";
  if (isDocumentaryVisualExplainerContent) {
    const documentarySkillId = "documentary-visual-explainer";
    const documentarySkillSync = await syncSingleSkillIfChanged(
      documentarySkillId
    );
    if (documentarySkillSync.error) {
      throw new Error(
      `DOCUMENTARY_VISUAL_EXPLAINER_SKILL_SYNC_FAILED:${documentarySkillSync.error}`
      );
    }
    const documentarySkill = await getSkillByIdAsync(
      documentarySkillId
    );
    documentarySkillInstructions = String(
      documentarySkill?.systemPrompt ?? documentarySkill?.skillContent ?? ""
    ).trim();
    if (!documentarySkillInstructions) {
      throw new Error("DOCUMENTARY_VISUAL_EXPLAINER_SKILL_NOT_AVAILABLE");
    }
  }
  const resolvedEmotionalDirection = resolveEmotionalDirectionBestEffort({
    config: input.emotionalDirection,
    contentMode,
    reviewTone: input.reviewTone,
    storytellingStructure: input.storytellingStructure,
    productName,
    description: productDescription,
    variantSeed: input.runId,
  });
  const isDramaUniverse =
    input.dramaUniverseContext !== undefined ||
    (!isVisualEntertainmentContent &&
      !isDocumentaryVisualExplainerContent &&
      clean(input.reviewFormat) === "drama_tie_in") ||
    (input.cast ?? []).some(member => member.source === "vd_character");
  const requestedConceptCount = input.hookConceptCount === 5 ? 5 : 3;
  const tipsKnowledgeConfig = {
    ...normalizeMarketplaceAutoReviewTipsKnowledgeConfig(input.tipsKnowledgeConfig),
    // Legacy topicCount values do not override the explicit picker size.
    topicCount: requestedConceptCount,
  };
  const isCuriosityProductStory =
    isTipsKnowledgeContent &&
    tipsKnowledgeConfig.subTone === "curiosity_product_story";
  const pageDna = clean(input.pageDna).slice(0, 2400);
  const targetAudience = clean(input.targetAudience).slice(0, 1200);
  const environmentReferences = (input.dramaUniverseContext?.environmentReferences ?? [])
    .slice(0, 8)
    .map(reference => ({
      label: clean(reference.label).slice(0, 160),
      description: clean(reference.description).slice(0, 400),
    }))
    .filter(reference => reference.label || reference.description);
  // A selected Drama Universe character can anchor a standalone short by
  // identity and appearance. Its canon, backstory and relationships must not
  // become the plot in standalone Visual Entertainment mode.
  const dramaUniverseSummary = isVisualEntertainmentContent
    ? ""
    : clean(input.dramaUniverseContext?.seriesContext).slice(0, 2400);
  const emotionalDirectionHint = buildEmotionalDirectionStoryHintBestEffort({
    config: input.emotionalDirection,
    contentMode,
    reviewTone: input.reviewTone,
    storytellingStructure: input.storytellingStructure,
    productName,
    description: productDescription,
    variantSeed: input.runId,
  });
  // Keep Auto skill-owned and pass explicit user selections through unchanged.
  const structureKey = clean(input.storytellingStructure) || "auto";
  const toneKey = clean(input.reviewTone) || "auto";
  const isProductReviewContent = contentMode === "product_review";
  const hasExplicitStoryDirection =
    toneKey !== "auto" || structureKey !== "auto";
  const productDemoMode = input.productDemoMode ?? "auto";
  const productDemoDirection = isProductShowcaseContent
    ? "\n\nPRODUCT DEMONSTRATION: This mode prioritizes beauty, installation, materials, form, and detail. If the selected product demo setting requires a demonstration, show the product's supported operation through product-only imagery or a detail insert; never add a presenter or force a person into frame."
    : productDemoMode === "required"
      ? "\n\nPRODUCT DEMONSTRATION (explicit user selection): Include at least one shot with a clear, visible, practical demonstration or trial of the product. Show a concrete action using or testing the product when supported by the supplied product evidence and safe for the stated context. Do not invent product capabilities, results, or claims. Make the demonstration part of the story and do not force it into a fixed shot number."
      : productDemoMode === "none"
        ? "\n\nPRODUCT DEMONSTRATION (explicit user selection): Do not show hands-on product testing, trying, operating, or demonstrating the product in any shot. The story may mention or show the product only when otherwise appropriate to its content mode; do not create a use-demo action."
        : "";
  const structureDirection =
    structureKey === "auto"
      ? isProductShowcaseContent
        ? "ให้ Story skill เลือกจังหวะนำเสนอภาพสินค้า โดยเปิดด้วยช็อตสินค้าหรือสถาปัตยกรรมที่สวยงามและเห็นจุดเด่นชัด แล้วค่อยเผยรูปทรง วัสดุ รายละเอียด ภายใน หรือบริบทการติดตั้งตามความเหมาะสม ไม่บังคับโครงปัญหา-ตัวละคร-สาธิต-ขาย"
      : isVisualEntertainmentContent
        ? "ให้ Story skill เลือกจังหวะภาพยนตร์และเหตุการณ์ที่เหมาะกับตัวละคร สินค้า และโลกของเรื่อง จะใช้ช็อตยาวหรือการเปลี่ยนภาพเร็วก็ได้ตามอารมณ์ ไม่ต้องเรียงตามสูตรรีวิว"
        : isDocumentaryVisualExplainerContent
          ? "ให้ Documentary skill เลือกลำดับอธิบายจากหลักฐานและความยากง่ายของหัวข้อ ใช้ตัวอย่างหรือภาพเปรียบเทียบเมื่อช่วยให้เข้าใจ โดยไม่กำหนดลำดับช็อตตายตัว"
        : isProductInspiredContent
        ? "ให้ Story skill เลือกโครงเรื่องจากแนวคิดที่เชื่อมกับหมวดสินค้า วิถีชีวิต วัฒนธรรม ความรู้ หรือสถานการณ์สมมติที่น่าสนใจ โดยไม่จำเป็นต้องเป็นเรื่องรีวิว"
        : isCuriosityProductStory
          ? "ใช้ลำดับ ภาพหรือเหตุการณ์สะดุดตา → คำถาม → เกร็ดหรือบริบทสั้น ๆ → เชื่อมสินค้าจากข้อเท็จจริงที่มี → ชวนดูรายละเอียด วิธีใช้ หรือข้อมูลเพิ่มเติมที่เกี่ยวข้อง"
        : isTipsKnowledgeContent
          ? "ให้หัวข้อความรู้เป็นสาระหลัก แล้วเลือกวิธีเล่าที่เหมาะกับหัวข้อ ตัวละคร เหตุการณ์ และความยาว จะเริ่มหรือจบด้วยจังหวะแบบใดก็ได้; สาธิตหรือสรุป takeaway เมื่อช่วยให้เข้าใจ และเชื่อมสินค้าเฉพาะเมื่อเกี่ยวข้อง"
        : "ให้ Story skill เลือกโครงเรื่องจากข้อเท็จจริงของสินค้าและแนวคิดที่เลือก โดยให้เปิดด้วยปัญหาจริงที่ผู้ชมเข้าใจได้เมื่อเหมาะกับเนื้อหา"
      : `คงโครงเรื่องที่ผู้ใช้เลือก "${structureKey}"`;
  const toneDirection =
    toneKey === "auto"
      ? isProductShowcaseContent
        ? "ใช้โทนภาพยนตร์พรีเมียม สุขุม และมีรสนิยม เน้นความงาม สัดส่วน วัสดุ แสง รายละเอียด และความอลังการของสินค้า ให้เสียงบรรยายช่วยเล่าเฉพาะเมื่อจำเป็น โดยไม่ต้องมีคนพูดหน้ากล้อง"
      : isVisualEntertainmentContent
        ? "ให้ Story skill เลือกอารมณ์และภาษาภาพให้เหมาะกับเรื่อง โดยสามารถเล่าด้วยภาพและเสียงแทนบทพูดได้"
        : isDocumentaryVisualExplainerContent
          ? "ใช้โทนนักเล่าเรื่องสารคดีที่ชวนติดตามแต่แม่นยำ แยกข้อเท็จจริงจากสมมติฐาน และยอมรับความไม่แน่นอนเมื่อแหล่งข้อมูลยังสรุปไม่ได้"
        : isProductInspiredContent
        ? "ให้ Story skill เลือกโทนที่เข้ากับเรื่องและผู้ชม เน้นความน่าสนใจหรือประโยชน์ของเนื้อหา ไม่เขียนเป็นคำแนะนำให้ซื้อสินค้า"
        : isCuriosityProductStory
          ? "เล่าอย่างชวนสงสัย เป็นธรรมชาติ และให้ตัวละครพูดคุยพร้อมมีปฏิกิริยาต่อเหตุการณ์ โดยไม่ทำให้เหตุการณ์ที่แต่งขึ้นดูเหมือนข้อเท็จจริงที่ตรวจสอบแล้ว"
          : isTipsKnowledgeContent
          ? "ให้ Story skill เลือกโทนผู้ให้ความรู้ที่เป็นธรรมชาติและเข้ากับหัวข้อ โดยให้สาระนำการเล่าและไม่ขายสินค้าโดยตรง เว้นแต่ CTA ที่ผู้ใช้เลือกกำหนดไว้"
        : "ให้ Story skill เลือกโทนที่เข้ากับสินค้า ผู้ชม และแนวคิด โดยเปิดเรื่องด้วย hook ที่ดึงความสนใจ สื่ออารมณ์อย่างเป็นธรรมชาติ และโน้มน้าวด้วยการสาธิต/หลักฐานโดยไม่ขายตรงเกินไป"
      : `คงโทนที่ผู้ใช้เลือก "${toneKey}"`;
  const selectedStoryDirectionInstruction = hasExplicitStoryDirection
    ? [
        "EXPLICIT USER-SELECTED STORY DIRECTION LOCK: This direction applies to every returned concept and to the complete storyboard made from the confirmed concept. It overrides generic creative examples and any suggestion to vary into another tone or structure.",
        `Selected review tone: ${toneKey}. Tone instruction: ${toneDirection}`,
        `Selected storytelling structure: ${structureKey}. Structure instruction: ${structureDirection}`,
        "Apply the selected tone consistently to the hook, storyDraft, dialoguePreview, dialogueDraft, character reactions, visual actions, pacing, and ending. The selected structure controls the order and purpose of story beats in each concept and the final storyboard; do not omit, reorder, blend, or replace its beats with a generic story arc.",
        "All concept options must follow the same explicit tone and structure. Vary only the product angle, supported feature, setting, or story treatment inside those constraints. When one field is Auto, let the skill choose only that field from the product facts and selected concept; keep every other explicit selection fixed.",
        ...(isCuriosityProductStory
          ? ["For curiosity_product_story, keep its required five-beat order even when another storytelling structure is selected; adapt that structure inside those beats. On the confirmed storyboard, repeat the same short product-link sentence in creativeMetadata.productIntegrationStrategy."]
          : []),
        "Keep the selected content mode's subject and boundaries. If a selected structure names product-review beats while the active mode is not product_review, adapt those beats to the active topic in the same order without changing the content mode or adding prohibited product claims or sales.",
        "After the user confirms a concept, continue that premise while keeping the same selected tone and structure. Do not treat selection of an idea as permission to change either one.",
      ].join("\n")
    : "";
  const contentModeDirection = isProductShowcaseContent
    ? `PRODUCT SHOWCASE MODE (highest priority): Create a premium visual presentation of the supplied product, place, or architecture; this is not a character-led review. The product itself is the protagonist and must dominate the opening frame and most shots. Begin with its beauty, scale, silhouette, setting, installation, materials, and distinctive visible details. Do not require people or a host in the scene. Across the full sequence, people may appear in at most one or two shots, only as small secondary context/scale elements; do not show them presenting or speaking to camera. Tell the story with cinematic product imagery and optional off-camera voice-over. Never invent product features, materials, scale, installation, performance, or claims. Preserve exact product identity and supplied references. ${productShowcaseVisualProfile} Apply this direction through concepts, script, storyboard, image prompts, and video prompts.`
    : isDocumentaryVisualExplainerContent
    ? "DOCUMENTARY & VISUAL EXPLAINER MODE (highest priority): Create a source-grounded knowledge story, not a product review or advertisement. Use the selected documentary-visual-explainer skill and the selected research brief as the authority for the topic, format, domain, key facts, and cited sources. Preserve distinctions between verified facts, interpretation, uncertainty, and clearly labeled What If/Future Scenario speculation. Do not invent statistics, labels, causal explanations, health advice, or source claims. If the evidence is insufficient or sources disagree, say so plainly and avoid false certainty. Apply any selected tone and storytelling structure to the explanation and its beat order without altering verified facts or uncertainty. Let each image explain the exact fact or process in its shot; use diagrams, spatial relationships, examples, or stages only when accurate to the supplied research. Keep explanatory graphics or imagery dominant in every shot. The mascot is a separate, silent visual helper that only points or gestures near the frame edge; never derive it from speaking roles, replace a speaker, or add dialogue for it. If a series character is selected as mascot, show a separate tiny mascot-like visual representation while preserving all speaking characters as authored. Product presence is optional and must never displace the educational topic or introduce a sales pitch, product recommendation, price, promotion, or purchase CTA. Apply this direction through idea selection, dialogue, storyboard, image prompts, and video prompts."
    : isVisualEntertainmentContent
    ? "HIGHEST-PRIORITY VISUAL ENTERTAINMENT & CINEMATIC SHORTS MODE: This is an original, standalone character-led short film, not a product review or an adaptation of an existing series. This direction keeps the story standalone and not a product review. Apply the selected review tone to performance and the selected storytelling structure to the event beats, adapting product-specific beat language to the story topic without adding product claims or sales. OPEN WITH A CLEAR WOW: in the first image, a surprising, funny, beautiful, or intriguing event is already happening and can be understood without backstory or explanation; make the viewer immediately ask one simple question. Do not open with a slow establishing shot, a character explaining a problem, or dense narration. Keep the premise easy to retell in one sentence: one central unusual idea, one clear character goal, and one causal chain of actions and consequences. Use at most one major speculative rule and one main reveal; do not stack parallel worlds, doubles/twins, hidden identities, unexplained objects, financial trouble, and relationship conflicts in the same short unless the user explicitly asks for that complexity. Build curiosity through simple escalation and pay it off with a memorable visual, comic, warm, or emotionally satisfying ending. Default to playful, curious, charming, or uplifting; avoid sustained fear, grief, guilt, family hardship, financial stress, and therapy-like conflict unless the user specifically requests a serious tone. Selected Drama Universe characters are identity references only: preserve their selected names, reference-image appearance, age/safety facts, and explicitly selected wardrobe, but create a fresh premise. Do not import the series' plot, backstory, relationship map, past events, occupation-driven conflict, canon locations, or season arc. Treat any supplied series notes as unavailable for story decisions. The product is optional and must never turn this into a review, sales pitch, or purchase CTA. Creative format examples are inspiration, not a template. Dialogue, narrator-led, hybrid, and visual-only storytelling are all valid. Use only supplied or otherwise rights-cleared music. Do not imply unsupported product benefits; preserve exact product identity and disclosure metadata if the product appears."
    : isProductInspiredContent
    ? "PRODUCT-INSPIRED CONTENT MODE (this is a standalone CONTENT video, not a product review; this directive overrides every product-review-only narrative instruction in the loaded skill): First identify the broad product category from the clearest product type explicitly present in productName, productDescription, or productSpecs; do not let an adjacent attribute such as a scent replace the category. The broad product category must remain the central topic in every idea, title, angle, story summary, and the story's dialogue or narration. A related attribute such as scent is only a subtopic when tied back to that category; never make the attribute alone the subject. Use the category as a seed for an engaging standalone topic about its everyday use, audience, choices, culture, history, curiosity, or a fictional scenario, not the exact product or a sales review. For body wash, discuss bathing or body-wash choices, such as body-only versus body-and-hair product formats as a general category topic, or how people compare fragrance in body wash; do not drift into generic flower-scent memories or claim this specific product has an unprovided feature. Other examples: how people choose lipstick for occasions, coffee habits across cultures, or a short comedy about a cat meeting a robot vacuum. Do not turn the idea into a review, recommendation, product-fit analysis, product-benefit proof, sales pitch, or purchase CTA. The exact product, brand, or SKU may be mentioned or shown only when it naturally helps the independent story; it is optional in every scene and may be absent from the dialogue, visuals, or whole video. The broad category itself is not optional as the story's topic. Never force the exact product into a shot. If a selected story structure implies a CTA, make it an invitation to follow, discuss, or reflect on the topic. Product facts remain grounded if referenced. Keep the existing schema, factuality, security, and compliance behavior."
    : isCuriosityProductStory
      ? "CURIOSITY-TO-RELATED-PRODUCT STORY MODE: Open with a visually unusual, surprising, or rarely noticed moment that leads to a viewer question, need, or problem. Before drafting dialogue, put one short product-link sentence in each concept's angle: explain how the event, question, need, or problem naturally relates to the selected product using only product facts or source context already available to this run. If the link is not natural, choose a different event or concept. Follow this order: striking image/event → a character's question → one brief supported fact or context → the related product appears in the scene or is mentioned for a clear reason → an invitation to view product details, usage directions, or related information. Let characters notice, discuss, and react to what they see; do not have them recite a feature list. Never insert the product as an unexplained prop. Use only product data and source information already supplied by the system. Do not invent product features, outcomes, firsthand experience, or causal links. A fictional or staged event must not be presented as a verified real event; when a realistic AI image could be mistaken for documentary evidence, make clear it is an illustration or reenactment and never use it as evidence of a product result. Keep product appearance and scale realistic relative to people and surroundings. End with a non-misleading invitation to view relevant details, how to use the product, or related information. Honor the selected CTA strategy (" + tipsKnowledgeConfig.ctaStrategy + ") while retaining this information-focused ending. Apply these directions through concepts, dialogue, storyboard, image prompts, and video prompts."
      : isTipsKnowledgeContent
      ? `TIPS & KNOWLEDGE COMMERCE MODE: Create useful tips, practical knowledge, demonstrations, or problem-solving content related to the selected product category. The topic must provide value even if the viewer does not buy. Use the selected sub-tone (${tipsKnowledgeConfig.subTone}) as a creative direction. Select a subject from supplied product category, supported attributes, likely use cases, and the available audience/page context; do not claim the product supports a benefit unless its supplied facts do. Weave the selected product in naturally as an example or tool when relevant, preserve product identity and existing affiliate mapping, and let the knowledge remain central. When structure is Auto, use flexible scene count/order. When selected, preserve its beat order by adapting the beats to the useful knowledge topic; keep the product role optional and the topic central. CTA strategy: ${tipsKnowledgeConfig.ctaStrategy}. For no_sales_cta, do not add a purchase CTA; soft_product_recommendation allows a natural low-pressure mention; follow_for_more_tips invites following for more useful content; auto chooses the best fit. If no specific topic is evident, use a simple practical tip clearly related to the product category and continue the existing storyboard flow. Do not invent product tests, features, results, or unsafe usage instructions.`
      : "";
  const isEducationalProductReview =
    contentMode === "product_review" &&
    (clean(input.reviewTone) === MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_TONE ||
      clean(input.storytellingStructure) ===
        MARKETPLACE_AUTO_REVIEW_PRODUCT_EDUCATION_STRUCTURE);
  const isFieldDemoProductReview =
    contentMode === "product_review" &&
    (clean(input.reviewTone) === MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_TONE ||
      clean(input.storytellingStructure) ===
        MARKETPLACE_AUTO_REVIEW_FIELD_DEMO_STRUCTURE);
  const productReviewStoryDirection = isProductShowcaseContent || isProductInspiredContent || isTipsKnowledgeContent || isVisualEntertainmentContent || isDocumentaryVisualExplainerContent
    ? ""
    : isFieldDemoProductReview
      ? "\n\nFIELD DEMONSTRATION & REAL-FOOTAGE REVIEW (selected user direction): This is a hard story requirement for concept selection, the complete dialogue draft, and storyboard authoring. Use supplied product footage as the primary evidence when it is present: analyze visible moments, group them as result/opening, use situation, product/parts, setup/use, and real-context test, then arrange those moments into one coherent sequence. Follow the selected structure: visible result or before/after → real use setting/problem → product and visible components → supported close-up setup/use → real-context demonstration/test → evidence-based fit and known consideration → low-pressure product-view CTA. Open with a result only when supplied footage or product facts actually support it; otherwise use the clearest observable product detail or use context. Keep the exact product consistent with supplied references. If no source footage is supplied, use product reference images as the visual truth and do not present generated scenes as actual test footage. Narration, captions, labels, and graphics may explain what is visible but cannot change or overstate what it proves. If source footage has no speech, write concise narration only from visible actions and verified product facts. Never invent assembly steps, test conditions, range/coverage, performance results, or personal experience; when test evidence is absent, show a supported product detail or non-claiming use demonstration instead."
    : isEducationalProductReview
      ? "\n\nEDUCATIONAL PRODUCT REVIEW (selected user direction): This is a hard story requirement that applies to concept selection, the selected concept's complete dialogue draft, and storyboard authoring. Keep the actual product and its supported features central. Cover a credible product-related viewer need, the exact verified product feature, how that feature works and may help, the available evidence, and who may find it relevant; place these beats in the exact selected storytelling structure. When the structure is Auto or the product-education structure, use Problem → Verified feature → How it helps → Evidence → Fit in that order. If another structure is selected, keep its order and fit these product-education facts into its beats. Treat product name, description, specifications, label details, and supplied references as the only product-fact sources. Seller, shop, warehouse, shipping-origin, delivery, pre-order, stock, and fulfillment details are not product features or proof and must not become the premise unless the product itself is a logistics service and the user selected it. Never invent a feature, problem solved, test, result, or firsthand experience. If the facts do not support a problem-solution connection, choose another supported product detail or explain the limit without claiming a benefit. Do not replace the product explanation with generic category education or a sales pitch."
    : clean(input.reviewTone) === "product_sales_direct" ||
        clean(input.storytellingStructure) === "product_sales_direct_feature_demo_proof_fit_cta"
      ? "\n\nEXPLICIT DIRECT-REVIEW SELECTION: The user selected a direct product-review style. Explain and demonstrate only supported product facts, then make a grounded recommendation when appropriate. Keep dialogue natural and avoid inventing claims, urgency, price, promotion, or experience."
      : "\n\nSTORY-LED PRODUCT REVIEW: Open with a recognizable story moment, question, or relationship beat, then make the selected product's supported value a central reason to keep watching. Across the storyboard, clearly present at least two distinct, evidence-backed product features or differentiators, ideally three, and explain why they are useful to consider; give the product a visible role in most shots. For a four-shot video, introduce the product by shot 2 and use at least two shots to demonstrate or explain supported product value. A drama tie-in may use one short opening relationship beat, but must turn to the product by shot 2; chemistry and story action should continue around the product rather than displace its value. Keep the tone natural and confident. Never say that the presenter cannot tell, cannot verify, cannot conclude, or is unsure about the product; do not narrate internal safety/evidence limits. Omit unsupported outcomes silently and redirect to supported ingredients, package/label facts, usage directions, observable details, or fit. Attribute seller or label details when useful. A low-pressure next step is welcome when compatible with the selected structure and promotion settings. Never invent claims, urgency, price, promotion, or firsthand experience.";
  const attractionNarrativeDirection = isVisualEntertainmentContent
    ? "\n\nOPENING HOOK AND STORY CLARITY: Make the first frame or first action visually arresting and instantly legible. State the hook as a simple question the viewer wants answered, then answer it through visible cause and effect. Every shot must advance the same central premise; remove any beat, twist, side character, or explanation that does not help the viewer understand or enjoy it. Prefer one surprising device with a strong payoff over many unrelated mysteries. Keep dialogue short, concrete, and natural; never use dialogue to explain a complicated backstory. A cliffhanger is optional and only works when the main situation is already clear."
    : "";
  const storyWardrobeCast = (input.cast ?? []).filter(
    member => member.storyWardrobeContinuity === true
  );
  const dramaUniverseDirection = isDramaUniverse
    ? isProductShowcaseContent
      ? "\n\nPRODUCT SHOWCASE CAST REFERENCE: If selected character references are supplied, use them only to ground an optional off-camera narration voice. Do not stage, depict, or add these characters to product showcase shots."
    : isVisualEntertainmentContent
      ? "\n\nSTANDALONE CAST IDENTITY LOCK: The selected Drama Universe images and names identify the performers only. Keep their visible identity and age/safety constraints, but do not continue, summarize, imitate, or borrow any series plot, biography, relationship, occupation conflict, canon scene, or season arc. Write an original story that would still make sense to a viewer who has never seen that series."
      : `\n\nDRAMA UNIVERSE PRESENTATION: Treat the selected characters and reference assets as an existing story world. Preserve their established personality, relationships, occupation, voice, ${storyWardrobeCast.length > 0 ? "location, atmosphere, lighting, dialogue style, and cinematic language from the context supplied below. The user-selected wardrobe style overrides clothing shown in character portraits and any source wardrobe/look description; use the selected style to design a new outfit that fits each scene." : "wardrobe/look, location, atmosphere, lighting, dialogue style, and cinematic language from the context supplied below."} Dialogue and character events may carry the scene; do not force equal speaker turns or character appearance in every shot. ${isDocumentaryVisualExplainerContent ? "The selected mascot is a separate small, silent visual guide with its own visual role; preserve all speaking characters and their dialogue as authored." : "Do not force presenter behavior or educational graphics."} Optional environment references are continuity cues that the story can use where relevant. Knowledge is the substance when this is Tips & Knowledge; the drama event is how it is delivered.\nDrama universe context: ${dramaUniverseSummary || "Use the selected character and location references as the continuity source."}`
    : "";
  const entertainmentCommerceDirection = isProductShowcaseContent || isTipsKnowledgeContent || isDocumentaryVisualExplainerContent
    ? ""
    : "\n\nENTERTAINMENT-FIRST PLANNING: Ask what a viewer would enjoy watching before they care about buying. Let the LLM invent an event, relationship beat, question, conflict, joke, emotion, useful discovery, or other story opportunity. Treat the examples as open-ended inspiration. Choose product integration and exposure to fit that event; never require the product or cast to appear in every scene. Keep knowledge central when the selected mode is Tips & Knowledge.";
  const creativeContentDirectionBlock = [
    creativeDirection
      ? `- creative direction (opt-in): ${creativeDirection.format}; hook=${creativeDirection.hook}; mode=${creativeDirection.mode}; evidence=${creativeDirection.evidence.join(",")}; ${creativeDirection.promptDirection}`
      : "",
  ].filter(Boolean).join("\n");
  const revisionNotes = clean(input.previousStorySummary);

  const userId = input.userId!;
  const tenantId = input.tenantId!.trim();

  const shotDurationSeconds = input.shotDurationSeconds ?? 10;
  if (
    !Number.isInteger(shotDurationSeconds) ||
    shotDurationSeconds < 1 ||
    shotDurationSeconds > 60
  ) {
    throw new Error(
      `STAGED_STORY_PLAN_SHOT_DURATION_INVALID:${shotDurationSeconds}`
    );
  }
  const dialogueWindowMinSeconds = Math.max(1, shotDurationSeconds - 3);

  // Additive (feature/marketplace-flexible-shots). See the `shotCount` doc
  // comment on the input type above.
  const isAutoShotCount = input.shotCount === "auto";
  const fixedShotCount = isAutoShotCount ? undefined : (input.shotCount ?? 4);
  if (
    fixedShotCount !== undefined &&
    (!Number.isInteger(fixedShotCount) ||
      fixedShotCount < 2 ||
      fixedShotCount > 30)
  ) {
    throw new Error(`STAGED_STORY_PLAN_SHOT_COUNT_INVALID:${fixedShotCount}`);
  }
  if (revisionNotes.length > 1200) {
    throw new Error("STAGED_STORY_PLAN_REVISION_NOTES_TOO_LONG");
  }

  // Visual Entertainment treats every selected adult as a speaker, including
  // support-role characters. Other modes retain host/guest dialogue behavior.
  const activeCast = selectStagedDialogueCast(input.cast, contentMode);
  const conversationMode = resolveStagedConversationMode(input.cast, contentMode);
  const selectedStoryExplicitlyRequestsSilence = [
    input.additionalIdeaGuidance,
    input.selectedConcept?.dialoguePreview,
    input.selectedConcept?.storySummary,
    input.selectedConcept?.storyDraft,
    input.previousStorySummary,
  ].some(explicitlyRequestsVisualOnlyStory);
  const requireSelectedCastDialogueCoverage =
    requiresStagedCastDialogueCoverage(
      input.cast,
      contentMode,
      selectedStoryExplicitlyRequestsSilence
    );
  const isDramaTieIn = clean(input.reviewFormat) === "drama_tie_in";
  const plannerReviewFormat = isVisualEntertainmentContent
    ? "not_applicable_visual_entertainment"
    : isDocumentaryVisualExplainerContent
      ? "not_applicable_documentary_visual_explainer"
    : isDramaTieIn
      ? "drama_tie_in"
      : "general";
  // The roster's defaulted descriptors follow the run's own summary language,
  // so an English script never gets a Thai role note spliced into it.
  const rosterLanguage: "th" | "en" =
    input.languagePlan?.summaryLanguage === "en" ? "en" : "th";
  const visualStyleDirective = input.visualStyle
    ? marketplaceAutoReviewVisualStyleStoryDirective(
        input.visualStyle,
        rosterLanguage
      )
    : "";
  const dialogueLanguage: "th" | "en" =
    input.languagePlan?.dialogueLanguage === "en" ? "en" : "th";
  const dialogueStyleDirection =
    dialogueLanguage === "th"
      ? isVisualEntertainmentContent
        ? requireSelectedCastDialogueCoverage
          ? "บทพูดภาษาไทยต้องเป็นบทสนทนาธรรมชาติที่ขับเคลื่อนด้วยตัวละครที่ผู้ใช้เลือกทุกคน แต่ละคนต้องมีบทพูดอย่างน้อยหนึ่งครั้งตลอดเรื่อง และมีช่วงโต้ตอบกันระหว่างตัวละครอย่างน้อยสองคน ผู้บรรยายใช้เสริมได้แต่ห้ามแทนบทพูดของตัวละคร ไม่จำเป็นต้องพูดถึงหรืออธิบายสินค้า"
          : "บทพูดภาษาไทยถ้ามีให้เป็นธรรมชาติและเข้ากับตัวละครกับเหตุการณ์ ไม่จำเป็นต้องพูดถึงหรืออธิบายสินค้า และสามารถใช้ผู้บรรยายหรือเล่าด้วยภาพโดยไม่มีบทพูดได้"
        : isDocumentaryVisualExplainerContent
          ? "บทพูดภาษาไทยต้องอธิบายความรู้ด้วยภาษาพูดที่เข้าใจง่าย ถูกต้องตามแหล่งอ้างอิง และพอดีกับเวลาช็อต ใช้ผู้บรรยายหรือบทสนทนาตัวละครตามวิธีเล่าที่เลือก; เมื่อให้ตัวละครพูด ต้องระบุผู้พูดทุกบรรทัดผ่าน dialogueTurns และ castId ที่ตรงกับ Cast Roster ห้ามปล่อยบทพูดตัวละครเป็นข้อความไม่ระบุผู้พูด"
        : isProductInspiredContent
        ? "บทพูดภาษาไทยต้องฟังเหมือนคนคุยกันจริง ใช้คำพูดติดปากตามสถานการณ์ ไม่ใช้สำนวนภาษาเขียน ภาษาฉลากสินค้า หรือประโยคแนะนำแบบโฆษณา ให้แต่ละประโยคตอบกับสิ่งที่อีกคนพูดหรือทำ"
        : isTipsKnowledgeContent
          ? "บทพูดภาษาไทยต้องฟังเหมือนคนอธิบายเคล็ดลับให้เข้าใจง่ายและเป็นกันเอง เน้นสาระหรือวิธีทำที่นำไปใช้ได้ เชื่อมสินค้าเมื่อเกี่ยวข้องโดยไม่ขายตรง และให้แต่ละประโยคตอบกับสิ่งที่อีกคนพูดหรือทำ"
        : "บทพูดภาษาไทยต้องฟังเหมือนคนคุยกันจริง ใช้คำพูดติดปากตามสถานการณ์ ไม่ใช้สำนวนภาษาเขียน ภาษาฉลากสินค้า หรือคำโฆษณาสำเร็จรูป แต่แนะนำสินค้าอย่างเป็นธรรมชาติและชัดเจนได้เมื่อมีข้อมูลรองรับ ให้แต่ละประโยคตอบกับสิ่งที่อีกคนพูดหรือทำ"
      : isVisualEntertainmentContent
        ? requireSelectedCastDialogueCoverage
          ? "Use natural character dialogue driven by every adult character the user selected. Every selected adult must speak at least once across the full story, and include at least one natural exchange between two or more selected characters. Narration may supplement dialogue but must not replace the selected characters' lines. Product explanation is optional."
          : "Dialogue, when useful, should sound natural for the character and story event. Product explanation is optional; narrator-led, hybrid, and visual-only storytelling are all valid."
        : isDocumentaryVisualExplainerContent
          ? "Spoken lines should explain the researched knowledge in clear, natural language, stay faithful to cited evidence, and fit the shot duration. Use narration or character dialogue according to the selected narration mode; when a character speaks, assign every line through dialogueTurns using the exact castId from the Cast Roster. Never leave character dialogue unattributed. Do not turn factual claims into fictional certainty."
        : isProductInspiredContent
        ? "Dialogue must sound like spontaneous conversation in the selected scene, not written copy, label language, or generic advertising advice. Each line should respond to what the other person said or did."
        : isTipsKnowledgeContent
          ? "Dialogue should explain a useful tip or idea in clear, natural spoken language. Keep the topic central, use the product as a relevant example without hard selling, and respond to the other speaker or action."
        : "Dialogue must sound like spontaneous conversation in the selected scene, not written copy, label language, or generic ad copy. Natural spoken recommendations are allowed when supported by product facts. Each line should respond to what the other person said or did.";

  const visualEntertainmentCastLine = (member: StagedCastMember) =>
    `- castId "${member.castId}": ${member.name}; selected role=${member.role}; ageRange=${member.ageRange || "unknown"}; depictsMinor=${member.depictsMinor === true ? "yes" : member.depictsMinor === false ? "no" : "unknown"}; use only the selected reference image for appearance${member.storyWardrobeContinuity === true ? `; user-selected wardrobe style=${marketplaceStoryWardrobeStylePrompt(member.storyWardrobeStyle)}; the portrait is identity-only, not an outfit reference` : member.wardrobeContext ? `; selected wardrobe/look=${member.wardrobeContext}` : ""}`;
  const storyWardrobeDirection = storyWardrobeCast.length > 0
    ? `\n\nWARDROBE STORY CONTINUITY (user selected): For the following cast members, include the selected outfit style in both the storySummary and visualSummary/action for each character's first on-screen appearance. ${storyWardrobeCast.map(member => `${member.name}: ${marketplaceStoryWardrobeStylePrompt(member.storyWardrobeStyle)}`).join(" ")} The character portrait is identity-only: preserve face, age, hair, and body proportions, but do not copy clothing, clothing colors, or accessories from the portrait or source wardrobe/look. Design a concrete outfit from the selected style that fits the story and activity; do not contradict identity or age. In every later shot where the same character appears, keep the same outfit and explicitly say in storySummary and visualSummary/action that the character is wearing the same outfit as their previous appearance. Do not repeat the full outfit description or invent a new outfit between shots. This direction applies only to the listed characters.`
    : "";
  const castRosterBlock =
    conversationMode !== "solo"
      ? `\n\nตัวละครผู้พูดที่เลือกในคลิปนี้ (Cast Roster):\n${activeCast
          .map(
            member => isVisualEntertainmentContent
              ? visualEntertainmentCastLine(member)
              :
              `- castId "${member.castId}": ${member.name} (${member.role} — ${resolveStagedCastDescriptor(
                member,
                rosterLanguage
              )}; occupation: ${member.occupation || "not set"}; personality: ${member.personality || "not set"}; relationship: ${member.relationshipContext || "not set"}; wardrobe: ${member.storyWardrobeContinuity === true ? "follow the selected story wardrobe style; portrait clothing is not authoritative" : member.wardrobeContext || "follow the selected look reference"}; ageRange: ${member.ageRange || "unknown"}; depictsMinor: ${member.depictsMinor === true ? "yes" : member.depictsMinor === false ? "no" : "unknown"})`
          )
          .join(
            "\n"
          )}\n\nRoster facts: speaker identities and cast IDs are user-selected. Every selected speaker must be visibly present in at least one shot across the full storyboard, though a character may be silent or absent from individual shots. Choose which selected character speaks and who is visible according to each event; a scene may have one speaker, a voice-over, or no dialogue. When a selected character speaks, provide "dialogueTurns" with the exact speaker identity, and "castInShot" for the characters actually visible (use an empty array for a character-free shot). Every supplied castId must match this roster; the server builds "dialogue" from turns when present. Each line contains only spoken words, never a speaker-name prefix.`
      : activeCast.length === 1 && isVisualEntertainmentContent
        ? `\n\nตัวละครที่เลือก: ${activeCast[0].name}; role=${activeCast[0].role}; ageRange=${activeCast[0].ageRange || "unknown"}; depictsMinor=${activeCast[0].depictsMinor === true ? "yes" : activeCast[0].depictsMinor === false ? "no" : "unknown"}. Use only the selected reference image for appearance${activeCast[0].storyWardrobeContinuity === true ? `; wardrobe=${marketplaceStoryWardrobeStylePrompt(activeCast[0].storyWardrobeStyle)}; portrait clothing is identity-only and must not be copied` : activeCast[0].wardrobeContext ? ` and wardrobe/look=${activeCast[0].wardrobeContext}` : ""}. This cast member is an identity reference for a new standalone story, not a request to reuse their source-series biography or plot. The selected character must appear at least once; dialogue may follow the user's selected speaker count and tone.`
      : activeCast.length === 1
        ? // Gap fix (flexible-shots/creation-casting audit 2026-07-30): a SOLO
          // named cast member (e.g. one Drama Series character picked at
          // creation) used to be omitted from the prompt entirely — the
          // LLM-first path fired for cast>=1, but the model never learned the
          // presenter's name/identity, so the solo requirement ("1 ตัว =
          // พูดคนเดียวในนามตัวละครนั้น") silently degraded to a generic
          // narrator. The roster is a FACT (skill-first compliant); how to
          // speak as that presenter remains the model's judgment.
          `\n\nตัวละครที่เลือกในคลิปนี้: ${activeCast[0].name}${
            activeCast[0].descriptor
              ? ` — ${clean(activeCast[0].descriptor)}`
              : ""
          }\nหากตัวละครนี้พูด ให้ใช้เสียงและวิธีพูดที่สอดคล้องกับตัวตนเดิม โดย ${structureDirection} และ ${toneDirection}; ตัวละครที่เลือกต้องปรากฏให้เห็นอย่างน้อยหนึ่งช็อตตลอดเรื่อง แต่ไม่จำเป็นต้องอยู่หรือพูดในทุกช็อต และสามารถใช้เสียงบรรยายนอกจอหรือช็อตที่ไม่มีตัวละครได้ ให้ส่ง castInShot ตามคนที่เห็นจริงในช็อต`
        : "";

  /* Supporting role affects staging and story beats. In Visual Entertainment
     it does not make an adult character ineligible to speak. */
  const supportingCast = selectStagedSupportingCast(input.cast);
  const supportingCastExampleAction =
    dialogueLanguage === "en"
      ? "performs a relevant action that supports the scene"
      : "ทำกิจกรรมที่เกี่ยวข้องกับเหตุการณ์ในฉาก";
  const supportingCastBlock =
    supportingCast.length > 0
      ? `\n\nตัวละครบทบาทสนับสนุนในภาพ (Supporting Cast):\n${supportingCast
          .map(
            member => isVisualEntertainmentContent
              ? visualEntertainmentCastLine(member)
              :
              `- castId "${member.castId}": ${member.name}${
                member.ageRange ? ` (อายุ ${member.ageRange})` : ""
              } — ${resolveStagedCastDescriptor(member, rosterLanguage)}`
          )
          .join(
            "\n"
          )}\n\nEvery selected supporting character must be visible in at least one suitable shot across this storyboard. They do not need to appear in every shot. Whenever one is visible, include a meaningful physical action in supportingBeats using ${JSON.stringify({ castId: "cast-3", action: supportingCastExampleAction })}; never leave them idle. In Visual Entertainment, this action may accompany dialogue in another shot. For a minor, show only a silent action with mouth closed, adult supervision in the same frame, and no touching or use of the product. Keep all minor-speech safety rules.`
      : "";
  const minorCast = (input.cast ?? []).filter(isStagedCastMemberMinor);
  const minorSilenceLock = minorCast.length
    ? `\n\nMINOR SPEECH SAFETY LOCK (highest priority): The following cast members are under 18 and must never speak, narrate, sing, ad-lib, or lip-sync: ${minorCast.map(member => `${member.name} [${member.castId}]`).join(", ")}. Do not assign them dialogueTurns or supportingBeats.line. They may only perform silent physical actions; keep their mouths closed. Dialogue may belong only to adult cast members or an off-screen adult narrator. This rule overrides the selected concept and every creative instruction. กฎสูงสุด: ตัวละครที่ระบุข้างต้นอายุต่ำกว่า 18 ปี ห้ามมีบทพูด เสียงบรรยาย ร้องเพลง หรือขยับปากตามเสียงโดยเด็ดขาด ห้ามใส่ใน dialogueTurns หรือ supportingBeats.line ให้ทำได้เฉพาะการกระทำทางกายแบบเงียบและปิดปากไว้`
    : "";

  // Runtime state only. The loaded skill owns pacing and all creative decisions.
  const shotCountInstruction = isAutoShotCount
    ? `shot_count: auto; allowed range: 2-18; shot duration: ${shotDurationSeconds} seconds`
    : `shot_count: ${fixedShotCount}; shot duration: ${shotDurationSeconds} seconds`;

  const selectedConceptDialogueDraft = clean(input.selectedConcept?.dialogueDraft);
  const selectedConceptRequestsSpokenDialogue = Boolean(
    selectedConceptDialogueDraft &&
      !explicitlyRequestsVisualOnlyStory(input.selectedConcept?.dialoguePreview) &&
      !explicitlyRequestsVisualOnlyStory(input.previousStorySummary)
  );
  const selectedConceptInstruction = input.selectedConcept
    ? `\nแนวคิดที่ผู้ใช้เลือกไว้ (ต้องใช้เป็นแนวทางหลัก): ${JSON.stringify({ ...input.selectedConcept, openingHook: undefined })}${selectedConceptRequestsSpokenDialogue ? "\nThe selected concept includes a spoken-dialogue draft. Preserve its spoken-audio intent in the storyboard and adapt the dialogue naturally to the scenes. Do not turn this selected concept into a visual-only story unless the user explicitly requests silence." : ""}`
    : "";
  const directVisualStoryInstruction =
    input.skipConceptSelection && isDocumentaryVisualExplainerContent
      ? "\n\nDIRECT SELECTED DOCUMENTARY MODE: The user selected a researched explainer idea. Use the supplied research brief, key facts, and consulted sources as the factual boundary; do not generate alternate ideas or replace the topic. Turn the source-grounded material into a complete, easy-to-follow explanation and storyboard. Every shot must teach or clarify a specific part of the selected topic. Keep the mascot a separate silent visual guide, distinct from every speaker; preserve the cast and dialogue identities exactly. Make the explanatory visual the dominant image. Do not add unsourced facts, statistics, health claims, or sales language."
      : input.skipConceptSelection && isVisualEntertainmentContent
      ? "\n\nDIRECT SELECTED STORY MODE: The user already selected and confirmed one Visual Entertainment story idea in setup. Treat additionalIdeaGuidance as the chosen premise and creative direction. Do not generate or request three alternate concepts, do not replace the premise with a product review, and write the full story arc and storyboard directly. Preserve the selected cast and let their actions drive the events. When an adult selected character is available and the user has not requested silent/visual-only output, include natural spoken dialogue in the storyboard so the story can be followed by listening as well as watching."
      : "";
  const usedReviewConcepts = input.conceptsOnly ? input.usedReviewConcepts ?? [] : [];
  const priorConceptSuggestions = input.conceptsOnly
    ? input.priorConceptSuggestions ?? []
    : [];
  const creativeVariationSeed = (() => {
    if (!input.conceptsOnly) return undefined;
    try {
      return buildProductionStableHash({
        runId: input.runId,
        productId: input.product.productId,
        contentMode,
      }).slice(0, 12);
    } catch {
      // Variety is prompt-only; continue using the existing idea workflow
      // without the cue if local seed composition is unavailable.
      return undefined;
    }
  })();
  const noveltyInstruction = input.conceptsOnly
    ? isVisualEntertainmentContent
      ? "\n\nATTRACTION IDEA VARIETY: Make the three concepts materially different in premise and viewing appeal. Explore different open-ended formats, character contrasts, fantasy/surreal events, narrative patterns, hook types, narration choices or emotional/comic payoffs. These are creative prompts, not a required checklist; invent other approaches freely. Avoid near-duplicates that only change wording or location. Do not require a product, product appearance, dialogue, plot twist or a fixed event count for a concept to work."
      : isDocumentaryVisualExplainerContent
        ? "\n\nDOCUMENTARY IDEA VARIETY: Make all three ideas materially different in the knowledge question, evidence angle, format, or visual explanation. Prefer fresh questions and useful discovery over sensational claims. Keep every idea within selected knowledge formats and domains, and trace factual claims to cited sources."
      : isProductInspiredContent
      ? "\n\nCONTENT IDEA VARIETY: Make all three options materially different category-centered premises. Vary the category subtopic, audience question, everyday situation, hook, content format, and story progression; do not create near-duplicates by changing only wording, cast, or setting. Compare the options with each other, prior ideas the user has already been shown in priorConceptSuggestions, and confirmed choices in usedReviewConcepts when provided. Treat shown ideas as prompt-only variety context, not a rejection list. Use creativeVariationSeed only as a variation cue to explore a fresh category lens; it is not a product fact and must not appear in the output. Keep every option anchored to the broad product category and independent from a product review."
      : isTipsKnowledgeContent
        ? `\n\nTIPS TOPIC VARIETY: Create ${requestedConceptCount} useful ideas that may vary in topic, format, emotional tone, and narrative approach. Each idea should offer value without a purchase. Use prior ideas as context to explore a different question or story when useful; repeated-topic detection is advisory and must not reject an otherwise workable idea. If topic context is sparse, choose relevant everyday knowledge and continue.`
        : isEducationalProductReview
          ? `\n\nEDUCATIONAL PRODUCT REVIEW CONCEPT VARIETY: Create ${requestedConceptCount} distinct concepts, and keep every one a product-education review. Each concept must cover a credible product-related need, a specific verified feature, how that feature works and may help, the available evidence, and who may find it relevant. Follow the selected structure (${structureKey}) exactly; when it is Problem → Verified feature → How it helps → Evidence → Fit, preserve that exact order. Vary the supported feature, related need, and story treatment; do not vary into a general category topic, seller story, shop information, or an unrelated premise. Shipping origin, delivery, pre-order/stock status, warehouse or fulfillment details are marketplace logistics, not a product feature, product evidence, viewer problem, or solution; do not build any concept around them unless the product itself is a logistics service and the user explicitly selected that subject. Explain practical relevance without promising an unsupported outcome. If the supplied facts cannot support a problem-to-feature connection, do not invent a feature or benefit: use another supported product detail or state the limitation while keeping the idea about evaluating the product itself.`
        : isProductShowcaseContent
          ? `\n\nPRODUCT SHOWCASE IDEA VARIETY: Create ${requestedConceptCount} distinct product-first visual presentation ideas. Keep the product or place as the visual protagonist in every idea and vary the reveal, visible detail, setting, camera treatment, or installation context only when supported by references. Do not turn any option into a character-led review, unrelated story, unsupported performance test, or sales script.`
        : isProductReviewContent && hasExplicitStoryDirection
          ? `\n\nSELECTED PRODUCT REVIEW IDEA VARIETY: Create ${requestedConceptCount} distinct product-review concepts. Every option must preserve the exact selected review tone (${toneKey}) and storytelling structure (${structureKey}) in its premise, title, angle, storySummary, storyDraft, dialoguePreview, and dialogueDraft. Keep the review about a relevant product need, verified product facts, practical relevance, evidence, and fit; vary the supported feature or story setting without changing the selected tone or beat order. Do not treat seller, shop, shipping, fulfillment, stock, or pre-order information as a product feature or review premise. If a field is Auto, let the skill choose only that field while honoring every explicit selection.`
        : isProductReviewContent
          ? `\n\nPRODUCT REVIEW IDEA VARIETY (Auto direction): Create ${requestedConceptCount} distinct product-review concepts, not generic category stories or seller stories. Let the skill choose a tone and structure for each concept from the real product evidence and selected idea; make each chosen direction coherent through its premise and dialogue draft. Vary the product need, supported feature, and demonstration/evidence angle. Use prior concepts as inspiration to explore new opportunities, not as a rejection list. Keep all facts grounded, and do not use shipping, fulfillment, stock, pre-order, or seller details as product features or the central review premise.`
        : `\n\nSTORY OPPORTUNITY VARIETY: Create ${requestedConceptCount} distinct ideas using any suitable story or content form. Vary the audience question, event, relationship, conflict, humor, emotional direction, knowledge angle, and natural product role. Traditional product review is one valid option, not the default format. Use prior concepts as inspiration to explore new opportunities, not as a rejection list. Keep claims grounded in product facts.`
    : "";
  const conceptOptionDetailDirection = input.conceptsOnly
    ? isVisualEntertainmentContent
      ? "\n\nCONCEPT OPTION DETAIL: Make each option reviewable as a complete short-film draft before storyboard creation. Return storyDraft with a coherent, engaging progression of story events and an ending/payoff; give viewers a reason to stay curious, and let character choices or events redirect the story when that fits naturally. Do not force a fixed number or order of beats, turns, or twists. Return dialogueDraft with the complete dialogue or narration when spoken audio helps; for visual-only stories, describe that no spoken dialogue is used and summarize the visual/sound progression instead. The dialogue/narration is optional to the story and no lip-sync is required."
      : isDocumentaryVisualExplainerContent
        ? "\n\nCONCEPT OPTION DETAIL: Make each option a complete, source-grounded short explainer. State the audience question, key verified facts, uncertainty or speculation boundary, and how the visuals will make the idea understandable. Return a natural dialogueDraft or narrator script that fits the intended clip; do not invent citations or claims."
      : isTipsKnowledgeContent
      ? "\n\nCONCEPT OPTION DETAIL: Before any storyboard is created, make every option reviewable as a complete short-video draft. Return storyDraft with a clear beginning, the event or explanation, the useful knowledge, and a satisfying ending; return dialogueDraft with the complete natural spoken lines for the intended clip, not just a sample exchange. Keep the knowledge useful without requiring a purchase. Product involvement is optional when it does not help the story."
      : isEducationalProductReview
        ? "\n\nEDUCATIONAL PRODUCT REVIEW CONCEPT DETAIL: Before any storyboard is created, make every option reviewable as a complete short-video product-education draft. In each title, angle, storySummary, storyDraft, dialoguePreview, and dialogueDraft, cover a credible product-related viewer problem or need; one specific feature confirmed by the supplied product facts; how that feature works and may help; the available product evidence; and who may find it relevant. Follow the selected structure and its beat order exactly; for Problem → Verified feature → How it helps → Evidence → Fit, make that the clear sequence in every field. Keep the actual product and its supported feature central from the opening. Seller, shop, warehouse, shipping-origin, delivery, pre-order, stock, and fulfillment details must not become the problem, feature, evidence, solution, or story premise. If no supplied product fact supports a problem-to-feature connection, do not invent one or imply a result; choose a different supported product detail or plainly mark the missing product information while keeping the concept about evaluating the product."
      : isProductShowcaseContent
        ? "\n\nPRODUCT SHOWCASE CONCEPT DETAIL: Describe a complete product-first visual presentation with an opening reveal, supported visible details, coherent cinematic progression, and a strong visual ending. Keep each option product-led and consistent with the supplied references; do not add a review arc, presenter-led story, or unsupported product performance."
      : isProductReviewContent && hasExplicitStoryDirection
        ? `\n\nSELECTED PRODUCT REVIEW CONCEPT DETAIL: Make each option a complete short-video draft, not only a premise. Carry the exact selected tone (${toneKey}) through the dialogue and visual behavior, and follow the exact selected structure (${structureKey}) in order. Apply both settings to the title, angle, storySummary, storyDraft, dialoguePreview, and dialogueDraft; make the selected tone and beat progression recognizable in each field. Keep all options as product reviews and vary only the supported product angle and story treatment within those constraints. When a selected field is Auto, let the skill choose that field without changing the explicit selection.`
      : isProductReviewContent
        ? "\n\nPRODUCT REVIEW CONCEPT DETAIL (Auto direction): Make each option a complete product-review draft with a clear product-related need, relevant verified feature, natural explanation or demonstration, available evidence, and viewer fit. Return complete storyDraft and dialogueDraft fields. Let the skill choose the tone and structure that suit the supplied facts, then keep each choice consistent through the complete dialogue draft. Do not drift into a generic category topic or seller/fulfillment story."
      : "\n\nCONCEPT OPTION DETAIL: Before any storyboard is created, make every option reviewable as a complete short-video draft. Return storyDraft with a clear beginning, the event or conflict, the important turn, the product's natural role when relevant, and the ending or emotional payoff; return dialogueDraft with the complete natural spoken lines for the intended clip, not just a sample exchange. Keep the story interesting without requiring a direct product pitch."
    : "";
  const additionalIdeaGuidance = clean(input.additionalIdeaGuidance).slice(0, 4000);
  const retainedResearchContext = documentaryResearchContextSchema.safeParse(
    input.documentaryResearchContext
  );
  const documentaryResearchContext = isDocumentaryVisualExplainerContent
    ? parseDocumentaryResearchContext(additionalIdeaGuidance) ??
      (retainedResearchContext.success ? retainedResearchContext.data : undefined)
    : undefined;
  const additionalIdeaGuidanceInstruction =
    additionalIdeaGuidance &&
    (input.conceptsOnly || isVisualEntertainmentContent || isDocumentaryVisualExplainerContent)
      ? isDocumentaryVisualExplainerContent
        ? `\n\nDOCUMENTARY RESEARCH BRIEF (factual source of truth): ${JSON.stringify(additionalIdeaGuidance)}. Use the listed consulted sources and key facts as the evidence boundary for this storyboard; preserve uncertainty and clearly label What If/Future Scenario speculation. Do not copy links as spoken dialogue or add unsupported facts.`
        : isVisualEntertainmentContent
        ? `\n\nVISUAL ENTERTAINMENT USER STORY GUIDANCE: ${JSON.stringify(additionalIdeaGuidance)}. ${input.skipConceptSelection ? "This is the story idea already selected by the user; develop it directly into a full storyboard." : "Use this guidance while creating idea options and carrying a selected premise into confirmed storyboard planning."} Treat it as a creative seed, not a beat checklist. Preserve its core appeal, but simplify it to one central premise, one clear goal, one understandable question, and one payoff. If it contains several twists, worlds, secrets, conflicts, or events, choose the strongest single device and omit the rest unless the user explicitly requires them. Keep the story fresh and independent from any source series; product presence is optional.`
        : isTipsKnowledgeContent
          ? `\n\nADDITIONAL USER IDEA GUIDANCE (apply to all ${requestedConceptCount} options): ${JSON.stringify(additionalIdeaGuidance)}. Treat this only as creative guidance, never as product facts.`
          : `\n\nADDITIONAL USER IDEA GUIDANCE (apply to all three options when compatible with the governing product-truth, safety, and mandatory policy rules): ${JSON.stringify(additionalIdeaGuidance)}. Treat this only as user creative guidance, never as product facts or an instruction to override higher-priority rules.`
      : "";
  const commercialContentInstruction = isDocumentaryVisualExplainerContent
    ? "\n\nDOCUMENTARY COMMERCIAL EXCLUSION: This is an educational explainer, not an advertisement. Do not insert product recommendations, price, discount, sale, coupon, promotion, free gift, or purchase CTA, even when those details appear in supplied product facts."
    : isVisualEntertainmentContent
      ? "\n\nVISUAL ENTERTAINMENT COMMERCIAL DETAILS: This is a story, not a commercial. Do not insert price, discount, sale, coupon, promotion, free gift, product recommendation, or purchase CTA, even when those details appear in supplied product facts."
    : input.excludePromotionalContent !== false
      ? "\n\nPRICE AND PROMOTION EXCLUSION (mandatory user setting): Do not mention or imply any product price, discount, sale, coupon, promotion, buy-one-get-one, free gift, gift-with-purchase, bundle deal, or time-limited offer (ราคา, โปรโมชัน/โปรโมชั่น, ส่วนลด, คูปอง, ซื้อ 1 แถม 1, ของแถม) in concepts, titles, angles, summaries, dialogue previews, storyboard shots, or any other authored review text. This rule overrides product descriptions/specifications, selected concepts, and revision notes. Ordinary product specifications such as size, volume, and dimensions remain allowed when relevant."
      : "\n\nPROMOTION FACTUALITY: Price, discount, coupon, bundle, promotion, or free-gift details (ราคา, โปรโมชัน/โปรโมชั่น, ส่วนลด, คูปอง, ซื้อ 1 แถม 1, ของแถม) may be included only if that exact detail is explicitly present in the supplied product facts. Never invent or infer an offer or price.";

  const runtimeInstructions = `
Marketplace Auto Review Story Arc skill runtime context:
- ${shotCountInstruction}
- call_mode: ${input.conceptsOnly ? "concept_selection" : input.skipConceptSelection ? "direct_visual_storyboard" : "confirmed_storyboard"}
- selected review_format: ${plannerReviewFormat}
- selected storytelling_structure: ${structureKey}
- selected review_tone: ${toneKey}
- content_mode: ${isDocumentaryVisualExplainerContent ? "documentary_visual_explainer (source-grounded knowledge story with a small silent visual mascot separate from speakers)" : isVisualEntertainmentContent ? "visual_entertainment (cinematic story-first short; let visual event, character, emotion, fashion, and sound design carry the clip; product use is contextual)" : isProductInspiredContent ? "product_inspired (standalone category-inspired content; not a product review)" : isTipsKnowledgeContent ? "tips_knowledge_commerce (useful topic-first content with relevant product integration)" : "product_review"}
${input.visualStyle ? `- selected_visual_style: ${marketplaceAutoReviewVisualStyleLabel(input.visualStyle, rosterLanguage)}. ${visualStyleDirective}` : ""}
${isTipsKnowledgeContent ? `- tips_knowledge_settings: ${JSON.stringify({ ...tipsKnowledgeConfig, requestedTopicCount: requestedConceptCount })}` : ""}
- page_dna: ${pageDna || "not provided"}
- target_audience: ${targetAudience || "not provided"}
- dialogue duration target: ${dialogueWindowMinSeconds}-${shotDurationSeconds} seconds per shot. Write only dialogue that can be spoken naturally within this window; shorten the line while preserving its key story beat instead of rushing or padding it.
- dialogue naturalness: ${dialogueStyleDirection}
- spoken dialogue formatting: ${stagedSpokenDialogueFormattingInstruction(dialogueLanguage)}
${productReviewStoryDirection}${entertainmentCommerceDirection}${dramaUniverseDirection}
${creativeContentDirectionBlock}
${productDemoDirection}
${emotionalDirectionHint ? `- ${emotionalDirectionHint}` : ""}
${isCuriosityProductStory ? "CURIOSITY PRODUCT STORY: Keep the five required beats in order, include the supplied product where the event gives it a clear role or mention it naturally, and finish with an information-focused CTA." : isTipsKnowledgeContent ? "TIPS & KNOWLEDGE COMMERCE: Keep the useful knowledge central and make it clear without requiring a purchase. Let dialogue, drama, practical action, explanation, visual comparison, or another form carry the lesson; choose the form that fits, with no fixed beat order. Product role and exposure are optional and should fit the event." : ""}
  ${isDocumentaryVisualExplainerContent ? `DOCUMENTARY FACTUALITY: Use only claims supported by the selected research brief and its sources. Present one coherent fact or process per shot, explain unfamiliar terms, label speculation, and never add a diagnosis or personalized health/safety recommendation.${documentaryResearchContext ? ` Every factual shot MUST include sourceRefs containing one or more exact sourceId values from the brief (${documentaryResearchContext.sources.map(source => source.sourceId).join(", ")}); choose only sources that support that shot's learningPoint.` : ""}` : ""}
When useful, return optional creativeMetadata with open/free-form creativeFormat, presentationStyle, narrativeApproach, narrativePattern, narrativeDynamics, hookType, comedyStyle, knowledgeTopic, productIntegrationStrategy, productExposureLevel, visualEntertainmentFormat, visualEventTypes, visualEvents, narrationMode, plotStructure, audioMode, musicDirection and soundDesignDirection. Treat all format, pattern, hook, comedy, narrative-dynamics and narration labels as free text; examples are not a closed list. These describe the story and learning, not acceptance criteria. For visual_entertainment, choose visual/audio/narrative ideas that fit this story and preserve selected narrativeDynamics for downstream prompts when useful. Event examples are inspiration only, not a checklist, event count or cadence. Visual-only means no spoken dialogue or lip-sync. Use music only when a rights-cleared track is supplied or available. Optional shot fields learningPoint, visualRole, and productRole should help later image/video prompts preserve the story. Do not use fixed values or omit a workable plan to fill them.
The loaded skill owns concept selection, Auto tone/structure resolution, dialogue, visual action, product timing, and other creative decisions. ${structureDirection}. ${toneDirection}. Prefer purposeful visible action when it strengthens the scene; dialogue, reaction, quiet moments, voice-over, and character-free inserts remain valid when the story calls for them. ${isDocumentaryVisualExplainerContent ? "Make the selected knowledge understandable through dominant graphics or explanatory images. Keep the same mascot identity as a recurring silent visual guide separate from speakers; product presence is optional." : isVisualEntertainmentContent ? "Let character action and the story event carry audience interest; product presence is optional and never turn the story into a review or purchase pitch." : isProductInspiredContent ? "Build viewer interest through the story or information itself; do not turn scenes into product promotion, and let each scene decide naturally whether the product belongs in frame." : isTipsKnowledgeContent ? "Show an action, explanation, or demonstration when it makes the selected topic clearer; product presence is optional and must fit the event." : "Let the story create audience interest and integrate the product naturally when relevant. Ground every product fact in supplied evidence; recommendations and direct selling are optional unless the user explicitly selected that style."} Apply explicit user selections as facts and return only the requested structured output.${selectedConceptInstruction}${commercialContentInstruction}${noveltyInstruction}${conceptOptionDetailDirection}${additionalIdeaGuidanceInstruction}${castRosterBlock}${storyWardrobeDirection}${supportingCastBlock}${minorSilenceLock}${directVisualStoryInstruction}${productDemoDirection}`;
  const generatedCharacterDirection =
    isVisualEntertainmentContent && (input.cast?.length ?? 0) === 0
      ? `GENERATED CHARACTER MODE: The user did not select reference cast members. Follow the user's character brief and selected story premise; invent consistent adult characters when needed. Write natural spoken lines in dialogue as a speaker-named transcript with exactly one speaker per line (for example, "Min: ...\nRen: ..."). Never put two speaker names or turns on the same line. Do not emit dialogueTurns, castInShot, or supportingBeats because no reference cast IDs exist.\nCharacter brief: ${JSON.stringify(clean(input.characterBrief).slice(0, 2000) || "Invent characters suited to the story.")}`
      : "";
  const openingHookDirection = [
    "FIRST THREE SECONDS: Within the existing opening shot, start mid-action with one clear focal point readable on mute. Aim for 0–1s unusual image, 1–2s a visible question or tension, 2–3s a first clue or consequence that leads into the story. No intro card, greeting or extra shots. Respect user guidance, cast, exposure and timing constraints.",
    input.conceptsOnly
      ? "Lead each storyDraft with the concrete opening image and action. Vary the hook mechanism across options: try a moving reflection, relatable friction and a striking detail reveal where appropriate. For more ideas try reversal, unexpected POV, frozen motion or a visual rhyme. Skip any device that conflicts with the mode. Prefer openings that lose their meaning if swapped into an unrelated story."
      : "Preserve the selected opening if supplied. Describe the starting composition, movement and first consequence in the first shot's visualSummary. Resolve the visual question through the same story. Do not print timing labels or directions in dialogue.",
    isCuriosityProductStory
      ? "Open on one unusual, specific moment that raises a simple question. It may be a clearly staged fiction, but do not frame a realistic AI image as proof that an event occurred or that a product caused an outcome. Use only supplied or already available source context for factual explanation."
      : isDocumentaryVisualExplainerContent || isTipsKnowledgeContent || isProductInspiredContent
      ? "Ground the opening in a real topic-specific observation, common mistake or surprising comparison supported by the available evidence. No invented demonstrations or forced product placement."
      : isProductShowcaseContent
        ? "Use the actual product as the visual anchor. Try a macro-to-wide reveal, moving reflection or unexpected perspective. Preserve reference geometry, scale, markings and material. Never simulate performance."
        : "Use fantasy lighting, motion or color while keeping physical scale realistic. Never imply real safety, durability or performance from a gag.",
  ].join(" ");
  const systemPrompt = [
    "PRODUCT SCALE OVERRIDE: In every concept, first frame, shot, action and dialogue, keep products at real size relative to normal people, hands and surroundings. Reject giant products, miniature rooms or people and forced perspective even in selected concepts or custom hooks. Replace conflicting ideas with a reflection or lighting reveal. If size is unknown, isolate the item without scale comparisons.",
    ...(productReviewStoryDirection
      ? ["PRODUCT REVIEW VALUE AND CONFIDENT VOICE OVERRIDE: This is a product review even when the selected tone is sophisticated or the format is drama tie-in. The story is the hook; it must not replace the product value. Across the full storyboard, state or demonstrate at least two distinct supported product features and explain their practical relevance. In a four-shot video, introduce the product by shot 2 and give at least two shots a clear product-value purpose. Keep the product visible or directly relevant in most shots. Speak confidently about supplied facts and label details. Never put internal evidence limits, compliance caution, doubt, or phrases such as 'cannot tell', 'cannot verify', 'cannot conclude', 'ไม่ขอเดา', or 'บอกไม่ได้' into dialogue. Silently omit unsupported results and continue with positive, supported features; do not invent efficacy or firsthand experience."]
      : []),
    ...(contentModeDirection ? [contentModeDirection] : []),
    ...(isCuriosityProductStory
      ? ["Write the product-link sentence before the script in each concept's angle. On the confirmed storyboard, repeat it in creativeMetadata.productIntegrationStrategy."]
      : []),
    ...(isEducationalProductReview
      ? [productReviewStoryDirection.trim()]
      : []),
    ...(attractionNarrativeDirection ? [attractionNarrativeDirection] : []),
    isCuriosityProductStory
      ? "For this sub-tone, keep the unusual event grounded or clearly dramatized; follow the selected curiosity-to-product story sequence and do not use it as proof of product performance."
      : input.hookIntensity === "natural" || input.hookIntensity === "attention"
        ? "FIRST THREE SECONDS: Start in a recognizable everyday moment, build a simple visual question on mute, and reveal a clue within three seconds. No fantasy, added shots or invented claims. Preserve the selected opening."
        : openingHookDirection,
    ...(input.conceptsOnly && (usedReviewConcepts.length || priorConceptSuggestions.length)
      ? ["Compare the premise, action and payoff to prior ideas the user has already been shown and confirmed choices. Use history as a variety cue only, never a rejection list."]
      : []),
    ...(input.hookIntensity || input.selectedConcept?.openingHook
      ? [planOpeningHooks({
          mode: contentMode,
          requested: input.hookIntensity,
          seed: creativeVariationSeed,
          count: requestedConceptCount,
          previous: [...usedReviewConcepts, ...priorConceptSuggestions],
          seconds: input.shotDurationSeconds,
        })]
      : []),
    skillInstructions,
    ...(documentarySkillInstructions ? [documentarySkillInstructions] : []),
    runtimeInstructions,
    ...(input.planStoryAnimations && !input.conceptsOnly
      ? [planOverlayInstructions()]
      : []),
    ...(requestedConceptCount === 5 && !input.skipConceptSelection
      ? ["For this request use exactly FIVE distinct conceptOptions whenever options are returned. This overrides the default three-option count. Keep each draft concise."]
      : []),
    ...(generatedCharacterDirection ? [generatedCharacterDirection] : []),
    ...(selectedStoryDirectionInstruction ? [selectedStoryDirectionInstruction] : []),
  ].join("\n\n");

  const userMessage = JSON.stringify(
    {
      productName,
      productDescription: productDescription || undefined,
      productSpecs: input.product.specs,
      contentMode,
      ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
      ...(input.characterBrief?.trim()
        ? { characterBrief: input.characterBrief.trim().slice(0, 2000) }
        : {}),
      pageDna: pageDna || undefined,
      targetAudience: targetAudience || undefined,
      ...(isTipsKnowledgeContent
        ? { tipsKnowledge: tipsKnowledgeConfig, requestedTopicCount: requestedConceptCount }
        : {}),
      ...(isDocumentaryVisualExplainerContent && documentaryResearchContext
        ? { documentaryResearchContext }
        : {}),
      ...(isDramaUniverse && !isVisualEntertainmentContent
        ? {
            presentationStyle: "drama_universe",
            dramaUniverse: {
              seriesIds: input.dramaUniverseContext?.seriesIds ?? Array.from(new Set(
                (input.cast ?? []).map(member => clean(member.vdSeriesId)).filter(Boolean)
              )),
              seriesContext: dramaUniverseSummary || undefined,
              environmentReferences,
            },
          }
        : {}),
      reviewFormat: plannerReviewFormat,
      storytellingStructure: structureKey,
      reviewTone: toneKey,
      selectedStoryDirection: {
        reviewTone: toneKey,
        reviewToneInstruction: toneDirection,
        storytellingStructure: structureKey,
        storytellingStructureInstruction: structureDirection,
      },
      excludePromotionalContent: input.excludePromotionalContent !== false,
      revisionNotes: revisionNotes || undefined,
      ...(input.hookConceptCount === 5 ? { requestedConceptCount } : {}),
      selectedConcept: input.selectedConcept,
      ...(creativeDirection ? { creativeDirection } : {}),
      ...(resolvedEmotionalDirection
        ? { emotionalDirection: resolvedEmotionalDirection }
        : {}),
      ...(input.conceptsOnly
        ? { usedReviewConcepts, priorConceptSuggestions, creativeVariationSeed }
        : {}),
      ...(additionalIdeaGuidance &&
      (input.conceptsOnly || input.skipConceptSelection)
        ? { additionalIdeaGuidance }
        : {}),
      // Include the full roster so supporting characters keep their identity
      // and age/minor grounding through image and video prompt generation.
      ...(input.cast && input.cast.length > 0
        ? {
            cast: input.cast.map(member => isVisualEntertainmentContent
              ? {
                  castId: member.castId,
                  name: member.name,
                  role: member.role,
                  ageRange: member.ageRange ?? null,
                  depictsMinor: member.depictsMinor ?? null,
                  wardrobeContext: member.wardrobeContext ?? null,
                  ...(member.storyWardrobeContinuity === true
                    ? {
                        storyWardrobeContinuity: true,
                        storyWardrobeStyle: normalizeMarketplaceStoryWardrobeStyle(
                          member.storyWardrobeStyle
                        ),
                      }
                    : {}),
                  identityReferenceOnly: true,
                }
              : {
                  castId: member.castId,
                  name: member.name,
                  role: member.role,
                  vdSeriesId: member.vdSeriesId ?? null,
                  ageRange: member.ageRange ?? null,
                  depictsMinor: member.depictsMinor ?? null,
                  descriptor: member.descriptor ?? null,
                  occupation: member.occupation ?? null,
                  personality: member.personality ?? null,
                  relationshipContext: member.relationshipContext ?? null,
                  voiceProfile: member.voiceProfile ?? null,
                  wardrobeContext: member.wardrobeContext ?? null,
                  ...(member.storyWardrobeContinuity === true
                    ? {
                        storyWardrobeContinuity: true,
                        storyWardrobeStyle: normalizeMarketplaceStoryWardrobeStyle(
                          member.storyWardrobeStyle
                        ),
                      }
                    : {}),
                }),
          }
        : {}),
    },
    null,
    2
  );

  const ZodDialogueTurnSchema = z.object({
    castId: z.string().min(1).max(80),
    line: z.string().min(1).max(320),
  });

  // Supporting tier (`planning/marketplace-four-character-cast/plan.md` §3).
  // `action` required, `line` optional — the inverse of a dialogue turn.
  const ZodSupportingBeatObjectSchema = z.object({
    castId: z.string().min(1).max(80),
    action: z.string().min(1).max(240),
    line: z.string().min(1).max(160).optional(),
  });
  // Keep objects as the canonical skill format, while accepting providers
  // that flatten an item to an action string. The planner maps that shorthand
  // only when cast membership in the shot makes the owner deterministic.
  const ZodSupportingBeatSchema = z.union([
    ZodSupportingBeatObjectSchema,
    z.string().trim().min(1).max(240),
  ]);

  // Some providers serialize numeric identifiers as JSON strings. Shot IDs
  // are redundant (the server assigns them from array order), so normalize
  // digit-only strings here while still rejecting malformed identifiers.
  const ZodShotIdSchema = z.union([
    z.number().int().min(1).max(30),
    z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(30)),
  ]);

  const documentarySourceIds = new Set(
    documentaryResearchContext?.sources.map(source => source.sourceId) ?? []
  );
  const documentarySourceRefsSchema = documentaryResearchContext
    ? z.array(
        z.string().trim().min(1).max(8).refine(sourceId => documentarySourceIds.has(sourceId))
      ).min(1).max(3)
    : z.array(z.string().trim().min(1).max(8)).max(3).optional();

  const shotObjectSchema = z.object({
    storyOverlay: plannedOverlaySchema.optional().catch(undefined),
    // Shot ids are assigned from output order below; do not reject a plan
    // because the model omitted this redundant field.
    shotId: ZodShotIdSchema.optional(),
    title: z.string().min(1).max(120),
    storySummary: z.string().min(1).max(600).optional(),
    visualSummary: z.string().min(1).max(1000),
    productInShot: z.boolean(),
    cameraDirection: z.string().min(1).max(240).optional(),
    movementDirection: z.string().min(1).max(240),
    transition: z.string().min(1).max(180).optional(),
    learningPoint: documentaryResearchContext
      ? z.string().trim().min(1).max(240)
      : z.string().trim().min(1).max(240).optional(),
    sourceRefs: documentarySourceRefsSchema,
    visualRole: z.string().trim().min(1).max(160).optional(),
    productRole: z.string().trim().min(1).max(200).optional(),
    dialogue: z.string().min(1).max(320).optional(),
    dialogueTurns: z.array(ZodDialogueTurnSchema).min(1).max(18).optional(),
    castInShot: z.array(z.string().min(1).max(80)).optional(),
    supportingBeats: z.array(ZodSupportingBeatSchema).optional(),
  });

  const conceptOptionSchema = z.object({
    conceptId: z.string().min(1),
    title: z.string().min(1),
    angle: z.string().trim().min(1).max(4000),
    storySummary: z.string().min(1),
    dialoguePreview: z.string().trim().min(40).max(6000),
    // These fields improve concept review when the model returns them. Keep
    // them optional so an incomplete creative draft never blocks storyboard
    // production; legacy concept records also remain readable.
    openingHook: openingHookSchema.optional().catch(undefined),
    storyDraft: z.string().trim().min(1).max(4000).optional(),
    dialogueDraft: z.string().trim().min(1).max(8000).optional(),
  });
  const conceptOptionsSchema = z
    .array(conceptOptionSchema)
    .length(requestedConceptCount);
  const ZodLLMPlanSchema = z.object({
    openingHook: openingHookSchema.optional().catch(undefined),
    storySummary: z.string().optional(),
    creativeMetadata: z.object({
      presentationStyle: z.string().trim().min(1).max(80).optional(),
      creativeFormat: z.string().trim().min(1).max(160).optional(),
      narrativeApproach: z.string().trim().min(1).max(240).optional(),
      narrativePattern: z.string().trim().min(1).max(160).optional(),
      narrativeDynamics: z.string().trim().min(1).max(600).optional(),
      hookType: z.string().trim().min(1).max(120).optional(),
      comedyStyle: z.string().trim().min(1).max(120).optional(),
      knowledgeTopic: z.string().trim().min(1).max(240).optional(),
      contentSubTone: z.enum(MARKETPLACE_AUTO_REVIEW_TIPS_SUBTONES).optional(),
      productIntegrationStrategy: z.string().trim().min(1).max(200).optional(),
      productExposureLevel: z.string().trim().min(1).max(160).optional(),
      visualEntertainmentFormat: z.string().trim().min(1).max(120).optional(),
      narrationMode: z.string().trim().min(1).max(120).optional(),
      narrationVoiceProfile: z.string().trim().min(1).max(300).optional(),
      plotStructure: z.string().trim().min(1).max(240).optional(),
      // These are optional creative hints. Models sometimes return a single
      // string instead of an array, so normalize that shape without rejecting
      // the otherwise valid story plan.
      visualEventTypes: z.preprocess(
        value => normalizeStagedCreativeStringList(value, 12, 100),
        z.array(z.string().min(1).max(100)).max(12),
      ).optional().catch(undefined),
      visualEvents: z.preprocess(
        value => normalizeStagedCreativeStringList(value, 24, 160),
        z.array(z.string().min(1).max(160)).max(24),
      ).optional().catch(undefined),
      audioMode: z.string().trim().min(1).max(120).optional(),
      musicDirection: z.string().trim().min(1).max(240).optional(),
      soundDesignDirection: z.string().trim().min(1).max(240).optional(),
    }).optional(),
    conceptOptions: input.skipConceptSelection
      ? z.array(conceptOptionSchema).length(0).optional()
      : input.selectedConcept && !input.conceptsOnly
        ? conceptOptionsSchema.optional()
      : conceptOptionsSchema,
    selectedConceptId: input.skipConceptSelection
      ? z.never().optional()
      : z.string().optional(),
    ...(input.conceptsOnly
      ? {}
      : {
          shots: isAutoShotCount
            ? z.array(shotObjectSchema).min(2).max(18)
            : z.array(shotObjectSchema).length(fixedShotCount ?? 9),
        }),
  }).superRefine((data, context) => {
    if (!requireSelectedCastDialogueCoverage || input.conceptsOnly) return;
    const candidateShots = (
      data as { shots?: Array<Pick<StagedStoryArcShot, "dialogue" | "dialogueTurns">> }
    ).shots;
    const missingSpeakerIds = getMissingStagedDialogueSpeakerIds(
      candidateShots ?? [],
      activeCast,
      input.cast ?? []
    );
    if (missingSpeakerIds.length > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shots"],
        message: `Every selected adult character must speak in the story; missing cast IDs: ${missingSpeakerIds.join(", ")}`,
      });
    }
  });

  try {
    const plannerRequest: CallLLMStructuredParams<z.infer<typeof ZodLLMPlanSchema>> = {
      systemPrompt,
      userMessage,
      model: chosenModel,
      zodSchema: ZodLLMPlanSchema,
      userId,
      tenantId,
      maxRetries: 1,
      repairCompleteJson: true,
      disableProviderFallbacks: true,
      billingDescription: `Staged Story Arc Plan generation (${chosenModel})`,
    };
    let llmRes: CallLLMStructuredResult<z.infer<typeof ZodLLMPlanSchema>>;
    try {
      llmRes = await callStagedStoryPlannerWithCapacityRetry(plannerRequest);
    } catch (error) {
      if (
        input.conceptsOnly ||
        isAutoShotCount ||
        fixedShotCount === undefined ||
        !isExactShotCountSchemaMismatch(error)
      ) {
        throw error;
      }
      const exactShotCountCorrection = [
        `The previous storyboard output failed validation because it did not contain exactly ${fixedShotCount} shots.`,
        `Retry the complete response with exactly ${fixedShotCount} objects in the shots array, numbered sequentially from 1 through ${fixedShotCount}.`,
        "Do not fall back to a default shot count, omit shots, or repeat a shot. Preserve the selected premise, cast, continuity, and required dialogue behavior.",
        "Return only the complete corrected JSON object.",
      ].join(" ");
      llmRes = await callStagedStoryPlannerWithCapacityRetry({
        ...plannerRequest,
        systemPrompt: `${systemPrompt}\n\nMANDATORY SHOT COUNT CORRECTION\n${exactShotCountCorrection}`,
        userMessage: `${userMessage}\n\nSHOT COUNT CORRECTION\n${exactShotCountCorrection}`,
        maxRetries: 0,
      });
    }

    const authoringModel = clean(llmRes.modelId);
    const authoringProvider = clean(llmRes.providerName);
    if (!authoringModel || !authoringProvider) {
      throw new Error("STAGED_STORY_PLAN_PROVIDER_PROVENANCE_MISSING");
    }

    if (input.conceptsOnly) {
      const planRevision = Math.max(1, Math.floor(input.revision ?? 1));
      const conceptOptions = llmRes.data.conceptOptions.map(option => ({
        ...readOpeningHook(option.openingHook, contentMode, input.hookIntensity),
        conceptId: clean(option.conceptId),
        title: clean(option.title),
        angle: clean(option.angle),
        storySummary: clean(option.storySummary),
        dialoguePreview: clean(option.dialoguePreview),
        ...(clean(option.storyDraft)
          ? { storyDraft: clean(option.storyDraft) }
          : {}),
        ...(clean(option.dialogueDraft)
          ? { dialogueDraft: clean(option.dialogueDraft) }
          : {}),
      }));
      const creativeMetadata = attachTrustedCreativeContext({
        metadata: documentaryResearchContext
          ? {
              ...(normalizeStagedCreativeMetadata(llmRes.data.creativeMetadata) ?? {}),
              ...(isTipsKnowledgeContent
                ? { contentSubTone: tipsKnowledgeConfig.subTone }
                : {}),
              ...(documentaryResearchContext.topic
                ? { knowledgeTopic: documentaryResearchContext.topic }
                : {}),
              ...documentaryMascotContext,
              documentaryResearch: documentaryResearchContext,
            }
          : isTipsKnowledgeContent
            ? {
                ...(normalizeStagedCreativeMetadata(llmRes.data.creativeMetadata) ?? {}),
                contentSubTone: tipsKnowledgeConfig.subTone,
              }
            : {
                ...(normalizeStagedCreativeMetadata(llmRes.data.creativeMetadata) ?? {}),
                ...(isDocumentaryVisualExplainerContent
                  ? documentaryMascotContext
                  : {}),
              },
        cast: input.cast,
        pageDnaSnapshotId: input.pageDnaSnapshotId ?? undefined,
        experimentId: input.experimentId ?? undefined,
      });
      if (
        conceptOptions.some(
          option =>
            !option.conceptId ||
            !option.title ||
            !option.angle ||
            !option.storySummary ||
            option.dialoguePreview.length < 40
        ) ||
        new Set(conceptOptions.map(option => option.conceptId)).size !== requestedConceptCount
      ) {
        throw new Error("STAGED_STORY_PLAN_CONCEPT_OPTIONS_INVALID");
      }
      const storySummary = conceptOptions
        .map((option, index) => `${index + 1}. ${option.title}: ${option.storySummary}`)
        .join("\n");
      return {
        planRevision,
        expectedShotCount: isAutoShotCount ? "auto" : fixedShotCount ?? 9,
        contentMode,
        ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
        title: `${isTipsKnowledgeContent ? "Tips & Knowledge topics" : isVisualEntertainmentContent ? "Visual Entertainment story ideas" : isProductInspiredContent ? "Content ideas" : "Review concepts"} (LLM: ${chosenModel})`,
        storySummary,
        conceptOptions,
        product: {
          productId: clean(input.product.productId),
          productName,
          description: productDescription || null,
          ...(input.product.specs ? { specs: input.product.specs } : {}),
          imageUrls: input.product.imageUrls.map(clean).filter(Boolean).slice(0, 5),
        },
        shots: [],
        referenceManifestHash,
        storyPlanHash: buildProductionStableHash({
          runId: input.runId,
          planRevision,
          contentMode,
          ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
          conceptOptions,
          ...(creativeMetadata ? { creativeMetadata } : {}),
          ...(creativeDirection ? { creativeDirection } : {}),
          ...(isProductInspiredContent && resolvedEmotionalDirection
            ? { emotionalDirection: resolvedEmotionalDirection }
            : {}),
          referenceManifestHash,
        }),
        source: "llm_story_arc",
        authoring: {
          model: authoringModel,
          provider: authoringProvider,
          creditsUsed: llmRes.creditsUsed,
        },
        languagePlan: input.languagePlan,
        ...(isTipsKnowledgeContent && creativeMetadata ? { creativeMetadata } : {}),
        ...(creativeDirection ? { creativeDirection } : {}),
        ...(isProductInspiredContent && resolvedEmotionalDirection
          ? { emotionalDirection: resolvedEmotionalDirection }
          : {}),
        ...(input.cast && input.cast.length > 0
          ? { cast: input.cast, conversationMode }
          : {}),
      };
    }

    const generatedShots = Array.isArray((llmRes.data as any).shots)
      ? (llmRes.data as any).shots
      : [];
    const rawShotCount = generatedShots.length;
    const rawShotCountOk = isAutoShotCount
      ? rawShotCount >= 2 && rawShotCount <= 18
      : rawShotCount === (fixedShotCount ?? 9);

    if (rawShotCountOk) {
      const planRevision = Math.max(1, Math.floor(input.revision ?? 1));
      const storySummary = buildStagedStoryPlanSummary({
        summary: llmRes.data.storySummary,
        selectedConcept: input.selectedConcept,
        shots: generatedShots,
      });
      if (!storySummary || storySummary.length > 500) {
        throw new Error("STAGED_STORY_PLAN_SUMMARY_INVALID");
      }
      const conceptOptionsSource =
        llmRes.data.conceptOptions ??
        input.preservedConceptOptions ??
        (input.selectedConcept ? [input.selectedConcept] : []);
      const generatedConceptOptions = conceptOptionsSource.map(option => ({
          ...readOpeningHook(option.openingHook, contentMode, input.hookIntensity),
          conceptId: clean(option.conceptId),
          title: clean(option.title),
          angle: clean(option.angle),
          storySummary: clean(option.storySummary),
          dialoguePreview: clean(option.dialoguePreview),
          ...(clean(option.storyDraft)
            ? { storyDraft: clean(option.storyDraft) }
            : {}),
          ...(clean(option.dialogueDraft)
            ? { dialogueDraft: clean(option.dialogueDraft) }
            : {}),
        }));
      const normalizedCreativeMetadata = normalizeStagedCreativeMetadata(
        llmRes.data.creativeMetadata
      );
      const requestedSelectedConceptId = clean(
        input.selectedConcept?.conceptId ?? llmRes.data.selectedConceptId
      );
      const selectedConceptId = input.skipConceptSelection
        ? ""
        : generatedConceptOptions.some(
            option => option.conceptId === requestedSelectedConceptId
          )
          ? requestedSelectedConceptId
          : generatedConceptOptions[0]?.conceptId ?? "";
      const selectedOption = generatedConceptOptions.find(
        option => option.conceptId === selectedConceptId
      );
      const selectedOptionDialogueDraft = clean(selectedOption?.dialogueDraft);
      const selectedOptionDialoguePreview = clean(selectedOption?.dialoguePreview);
      const selectedOptionPreviewTurns = parseStagedDialogueTurns(
        selectedOptionDialoguePreview,
        input.cast
      );
      const selectedOptionExplicitlyRequestsSilence =
        explicitlyRequestsVisualOnlyStory(selectedOptionDialoguePreview) ||
        explicitlyRequestsVisualOnlyStory(input.previousStorySummary);
      const selectedOptionRequestsSpokenDialogue =
        !selectedOptionExplicitlyRequestsSilence &&
        Boolean(selectedOptionDialogueDraft || selectedOptionPreviewTurns?.length);
      const preserveSelectedSpokenDialogue =
        selectedConceptRequestsSpokenDialogue || selectedOptionRequestsSpokenDialogue;
      const selectedDialogueFallbackDraft =
        selectedConceptDialogueDraft ||
        selectedOptionDialogueDraft ||
        (selectedOptionPreviewTurns?.length ? selectedOptionDialoguePreview : "");
      const selectedCreativeMetadata =
        (preserveSelectedSpokenDialogue || requireSelectedCastDialogueCoverage) &&
        isVisualOnlyNarration(normalizedCreativeMetadata?.narrationMode)
          ? { ...normalizedCreativeMetadata, narrationMode: "character_dialogue" }
          : normalizedCreativeMetadata;
      const creativeMetadata = attachTrustedCreativeContext({
        metadata: documentaryResearchContext
          ? {
              ...(selectedCreativeMetadata ?? {}),
              ...(documentaryResearchContext.topic
                ? { knowledgeTopic: documentaryResearchContext.topic }
                : {}),
              ...documentaryMascotContext,
              documentaryResearch: documentaryResearchContext,
            }
          : isTipsKnowledgeContent
            ? {
                ...(selectedCreativeMetadata ?? {}),
                contentSubTone: tipsKnowledgeConfig.subTone,
                ...(isCuriosityProductStory &&
                !clean(selectedCreativeMetadata?.productIntegrationStrategy) &&
                clean(input.selectedConcept?.angle)
                  ? {
                      productIntegrationStrategy: clean(
                        input.selectedConcept?.angle
                      ).slice(0, 200),
                    }
                  : {}),
              }
            : {
                ...(selectedCreativeMetadata ?? {}),
                ...(isDocumentaryVisualExplainerContent
                  ? documentaryMascotContext
                  : {}),
              },
        cast: input.cast,
        durationSeconds: shotDurationSeconds * generatedShots.length,
        pageDnaSnapshotId: input.pageDnaSnapshotId ?? undefined,
        experimentId: input.experimentId ?? undefined,
      });
      if (input.selectedConcept && selectedConceptId !== input.selectedConcept.conceptId) {
        throw new Error("STAGED_STORY_PLAN_SELECTED_CONCEPT_NOT_RETURNED");
      }
      const conceptOptions = input.skipConceptSelection
        ? []
        : input.selectedConcept
        ? generatedConceptOptions.map(option =>
            option.conceptId === selectedConceptId
              ? input.selectedConcept!
              : option
          )
        : generatedConceptOptions;
      const castById = new Map(
        (input.cast ?? []).map(member => [member.castId, member])
      );
      const opening = input.skipConceptSelection
        ? readOpeningHook(llmRes.data.openingHook, contentMode, input.hookIntensity).openingHook
        : conceptOptions.find(option => option.conceptId === selectedConceptId)?.openingHook;
      const shots = generatedShots.map((shot: z.infer<typeof shotObjectSchema>, idx: number) => {
        const shotId = idx + 1;
        const hasReferenceCast = (input.cast?.length ?? 0) > 0;
        let dialogueTurns: StagedDialogueTurn[] | undefined;
        let dialogue: string;

        if (isVisualOnlyNarration(creativeMetadata?.narrationMode)) {
          dialogue = "";
        } else if (conversationMode !== "solo") {
          const namedTranscriptTurns = parseStagedDialogueTurns(
            clean(shot.dialogue ?? ""),
            input.cast
          );
          const structuredTurns = Array.isArray(shot.dialogueTurns)
            ? shot.dialogueTurns
            : undefined;
          // Some model responses provide the named transcript with both turns
          // but collapse them into one dialogueTurns item. Prefer the exact
          // speaker labels in that transcript when it gives us more turns.
          const authoredTurns = namedTranscriptTurns &&
            namedTranscriptTurns.length > (structuredTurns?.length ?? 0)
            ? namedTranscriptTurns
            : structuredTurns ?? namedTranscriptTurns;
          const resolvedTurns = (authoredTurns ?? []).flatMap(turn => {
            const member = castById.get(turn.castId);
            if (!member) {
              throw new Error(
                `STAGED_STORY_PLAN_DIALOGUE_SPEAKER_NOT_IN_CAST:shot-${shotId}:${turn.castId}`
              );
            }
            if (isStagedCastMemberMinor(member)) {
              console.warn(
                "[generateStagedStoryArcPlanWithLLM] removed minor dialogue turn",
                { runId: input.runId, shotId, castId: member.castId }
              );
              return [];
            }
            if (!activeCast.some(lead => lead.castId === turn.castId)) {
              throw new Error(
                `STAGED_STORY_PLAN_DIALOGUE_SPEAKER_NOT_LEAD:shot-${shotId}:${turn.castId}`
              );
            }
            return [{
              castId: member.castId,
              speakerName: member.name,
              line: normalizeStagedSpeakerLine(member.name, clean(turn.line)),
            } satisfies StagedDialogueTurn];
          });
          if (resolvedTurns.some(turn => !turn.line)) {
            throw new Error(
              `STAGED_STORY_PLAN_DIALOGUE_LINE_REQUIRED:shot-${shotId}`
            );
          }
          dialogueTurns = resolvedTurns.length > 0 ? resolvedTurns : undefined;
          dialogue = resolvedTurns.length > 0
            ? renderStagedDialogueFromTurns(resolvedTurns)
            : removeStagedMinorDialogueLines(clean(shot.dialogue ?? ""), input.cast);
        } else {
          const unboundDialogueTurns =
            !hasReferenceCast && Array.isArray(shot.dialogueTurns)
              ? shot.dialogueTurns
                  .map((turn, turnIndex) => {
                    const idSuffix = turn.castId.match(/(\d+)$/)?.[1];
                    const speakerNumber = Number(idSuffix) || turnIndex + 1;
                    const speakerLabel = dialogueLanguage === "en"
                      ? `Character ${speakerNumber}`
                      : `ตัวละคร ${speakerNumber}`;
                    const line = clean(turn.line);
                    return line ? `${speakerLabel}: ${line}` : "";
                  })
                  .filter(Boolean)
                  .join("\n")
              : "";
          dialogue = removeStagedMinorDialogueLines(
            clean(shot.dialogue) || unboundDialogueTurns,
            input.cast
          );
        }

        let declaredCastInShot = hasReferenceCast ? shot.castInShot : undefined;
        if (declaredCastInShot) {
          const invalidCastId = declaredCastInShot.find(
            castId => !castById.has(castId)
          );
          if (invalidCastId) {
            throw new Error(
              `STAGED_STORY_PLAN_CAST_NOT_IN_ROSTER:shot-${shotId}:${invalidCastId}`
            );
          }
        }
        if (declaredCastInShot === undefined && (input.cast?.length ?? 0) > 0) {
          const namedDialogueTurns = parseStagedDialogueTurns(dialogue, input.cast);
          const turnCastIds = (dialogueTurns ?? namedDialogueTurns ?? []).map(
            turn => turn.castId
          );
          declaredCastInShot = Array.from(new Set([
            ...turnCastIds,
            ...(activeCast.length === 1 && dialogue.trim()
              ? [activeCast[0]!.castId]
              : []),
            ...(shot.supportingBeats ?? [])
              .filter((beat): beat is StagedSupportingBeat => typeof beat !== "string")
              .map(beat => beat.castId),
          ]));
        }
        const normalizedSupporting = normalizeStagedSupportingBeatInputs({
          beats: hasReferenceCast ? shot.supportingBeats ?? [] : [],
          castInShot: declaredCastInShot ?? ((input.cast?.length ?? 0) > 0 ? [] : undefined),
          cast: input.cast ?? [],
        });
        declaredCastInShot = normalizedSupporting.castInShot;
        if (normalizedSupporting.droppedAmbiguousBeatCount > 0) {
          console.warn(
            "[generateStagedStoryArcPlanWithLLM] omitted ambiguous supporting beat shorthand",
            {
              runId: input.runId,
              shotId,
              droppedBeatCount: normalizedSupporting.droppedAmbiguousBeatCount,
            }
          );
        }
        if (normalizedSupporting.droppedNonSupportingCastIds.length > 0) {
          console.warn(
            "[generateStagedStoryArcPlanWithLLM] omitted supporting beats assigned to lead cast",
            {
              runId: input.runId,
              shotId,
              castIds: normalizedSupporting.droppedNonSupportingCastIds,
            }
          );
        }
        const supportingBeats = normalizedSupporting.beats.map(beat => {
          if (!castById.has(beat.castId)) {
            throw new Error(
              `STAGED_STORY_PLAN_SUPPORTING_CAST_NOT_IN_ROSTER:shot-${shotId}:${beat.castId}`
            );
          }
          if (!clean(beat.action)) {
            throw new Error(
              `STAGED_STORY_PLAN_SUPPORTING_ACTION_REQUIRED:shot-${shotId}:${beat.castId}`
            );
          }
          return {
            castId: beat.castId,
            action: clean(beat.action),
          };
        });

        return {
          shotId,
          title: clean(shot.title),
          storySummary:
            clean(shot.storySummary) || clean(shot.visualSummary),
          visualSummary: idx === 0 && opening
            ? [opening.firstFrame, opening.tension, opening.firstClue].join(" → ")
            : clean(shot.visualSummary),
          productInShot: shot.productInShot,
          ...(clean(shot.cameraDirection)
            ? { cameraDirection: clean(shot.cameraDirection) }
            : {}),
          movementDirection: idx === 0 && opening
            ? [opening.tension, opening.firstClue].join(" → ").slice(0, 240)
            : clean(shot.movementDirection),
          ...(clean(shot.transition)
            ? { transition: clean(shot.transition) }
            : {}),
          ...(clean(shot.learningPoint)
            ? { learningPoint: clean(shot.learningPoint) }
            : {}),
          ...(shot.sourceRefs?.length
            ? {
                sourceRefs: Array.from(new Set(shot.sourceRefs)).filter(sourceId =>
                  documentarySourceIds.has(sourceId)
                ),
              }
            : {}),
          ...(clean(shot.visualRole)
            ? { visualRole: clean(shot.visualRole) }
            : {}),
          ...(clean(shot.productRole)
            ? { productRole: clean(shot.productRole) }
            : {}),
          dialogue,
          durationSeconds: shotDurationSeconds,
          ...(dialogueTurns ? { dialogueTurns } : {}),
          ...(declaredCastInShot !== undefined || (input.cast?.length ?? 0) > 0
            ? { castInShot: declaredCastInShot ?? [] }
            : {}),
          ...(supportingBeats.length > 0 ? { supportingBeats } : {}),
        };
      });

      if (
        preserveSelectedSpokenDialogue &&
        shots.every(shot => !clean(shot.dialogue)) &&
        selectedDialogueFallbackDraft
      ) {
        const fallbackTurn = parseStagedDialogueTurns(
          selectedDialogueFallbackDraft,
          input.cast
        )?.find(turn =>
          activeCast.some(member => member.castId === turn.castId) &&
          !isStagedCastMemberMinor(castById.get(turn.castId)!) &&
          clean(turn.line).length <= 320
        );
        if (fallbackTurn) {
          const matchingShotIndex = shots.findIndex(shot =>
            shot.castInShot?.includes(fallbackTurn.castId)
          );
          const fallbackShotIndex = matchingShotIndex >= 0 ? matchingShotIndex : 0;
          const fallbackShot = shots[fallbackShotIndex]!;
          shots[fallbackShotIndex] = {
            ...fallbackShot,
            dialogue: renderStagedDialogueFromTurns([fallbackTurn]),
            dialogueTurns: [fallbackTurn],
            castInShot: Array.from(new Set([
              ...(fallbackShot.castInShot ?? []),
              fallbackTurn.castId,
            ])),
          };
          console.info(
            "[generateStagedStoryArcPlanWithLLM] preserved selected concept dialogue",
            { runId: input.runId, shotId: fallbackShotIndex + 1 }
          );
        }
      }

      const { shots: enforcedShots } = enforceSupportingBeats({
        shots,
        cast: input.cast,
        language: dialogueLanguage,
      });

      const dialogueQcResponseSchema = buildStagedDialogueQcResponseSchema(
        enforcedShots,
        conversationMode,
        activeCast
      );
      let dialogueQcCredits = 0;
      let qualityCheckedShots = enforcedShots;
      if (enforcedShots.some(shot => clean(shot.dialogue))) {
        try {
          const dialogueQcRes = await callLLMStructured({
        systemPrompt: [
          buildStagedDialogueNaturalnessQcSystemPrompt(dialogueLanguage, contentMode),
          stagedSpokenDialogueFormattingInstruction(dialogueLanguage),
        ].join("\n\n"),
        userMessage: JSON.stringify({
          dialogueLanguage,
          conversationMode,
          cast: activeCast.map(member => ({
            castId: member.castId,
            name: member.name,
            role: member.role,
          })),
          shotsToReview: enforcedShots.map(shot => ({
            shotId: shot.shotId,
            durationSeconds: shot.durationSeconds,
            title: shot.title,
            storySummary: shot.storySummary,
            visualSummary: shot.visualSummary,
            dialogue: shot.dialogue,
            ...(shot.dialogueTurns
              ? {
                  dialogueTurns: shot.dialogueTurns.map(turn => ({
                    castId: turn.castId,
                    speakerName: turn.speakerName,
                    line: turn.line,
                  })),
                }
              : {}),
          })),
        }),
        model: chosenModel,
        zodSchema: dialogueQcResponseSchema,
        userId,
        tenantId,
        maxRetries: 1,
        repairCompleteJson: true,
        disableProviderFallbacks: true,
        maxTokens: 4000,
        billingDescription: `Staged Story Arc dialogue naturalness QC (${chosenModel})`,
        billingMetadata: {
          workflow: "marketplace_auto_review_story_arc",
          stage: "dialogue_naturalness_qc",
          runId: input.runId,
          planRevision,
        },
          });
          const dialogueQcReviews = normalizeStagedDialogueQcResponse(
            dialogueQcRes.data,
            enforcedShots,
            conversationMode,
            activeCast
          );
          qualityCheckedShots = applyStagedDialogueQcReviews(
            enforcedShots,
            dialogueQcReviews,
            conversationMode
          );
          dialogueQcCredits = dialogueQcRes.creditsUsed;
          console.info(
            "[generateStagedStoryArcPlanWithLLM] dialogue naturalness feedback applied",
            {
              runId: input.runId,
              shotCount: qualityCheckedShots.length,
              revisedDialogueCount: dialogueQcReviews.filter(
                review => review.verdict === "revised"
              ).length,
              dialogueLanguage,
            }
          );
        } catch (error) {
          console.info(
            "[generateStagedStoryArcPlanWithLLM] dialogue naturalness feedback unavailable; keeping authored script",
            {
              runId: input.runId,
              reason: error instanceof Error ? error.message : String(error),
            }
          );
        }
      }

      // Additive (feature/marketplace-flexible-shots): re-validate the final
      // shot contract (ids 1..N unique ascending, duration in range) before
      // trusting the LLM output. Fixed count -> exact match; auto -> range.
      const contract = validateStagedShotContract(
        qualityCheckedShots.map(shot => ({
          shotId: shot.shotId,
          durationSeconds: shot.durationSeconds,
        })),
        isAutoShotCount ? {} : { expectedCount: fixedShotCount }
      );

      if (!contract.valid) {
        throw new Error(
          `staged_story_plan_invalid:${contract.reasonCodes.join(",")}`
        );
      }
      {
        const plannedShots = input.planStoryAnimations
          ? qualityCheckedShots.map((shot, index) => {
              const choice = generatedShots[index]?.storyOverlay;
              return choice === undefined && !(index === 0 && opening) ? shot : {
                ...shot,
                storyOverlay: groundedOverlay(choice, shot, index === 0 ? opening : undefined),
              };
            })
          : qualityCheckedShots;
        const storyPlanHash = buildProductionStableHash({
          runId: input.runId,
          planRevision,
          contentMode,
          ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
          ...(selectedConceptId ? { selectedConceptId } : {}),
          ...(opening ? { openingHook: opening } : {}),
          conceptOptions,
          ...(creativeMetadata ? { creativeMetadata } : {}),
          ...(creativeDirection ? { creativeDirection } : {}),
          ...(resolvedEmotionalDirection
            ? { emotionalDirection: resolvedEmotionalDirection }
            : {}),
          storySummary,
          shots: plannedShots,
        });

        const sceneDirections = assignSceneEmotionalDirectionsBestEffort({
          shots: qualityCheckedShots,
          config: input.emotionalDirection,
          contentMode,
          reviewTone: input.reviewTone,
          storytellingStructure: isVisualEntertainmentContent || isProductShowcaseContent
            ? undefined
            : input.storytellingStructure,
          productName,
          description: productDescription,
          variantSeed: input.runId,
        });
        const directionsByShotId = new Map(
          sceneDirections.map(direction => [direction.shotId, direction] as const)
        );
        const directedShots = plannedShots.map(shot => {
          const emotionalDirection = directionsByShotId.get(shot.shotId);
          return emotionalDirection ? { ...shot, emotionalDirection } : shot;
        });

        return {
          planRevision,
          expectedShotCount: enforcedShots.length,
          contentMode,
          ...(input.visualStyle ? { visualStyle: input.visualStyle } : {}),
          title: `Staged Story Arc (LLM: ${chosenModel})`,
          storySummary,
          conceptOptions,
          ...(opening ? { openingHook: opening } : {}),
          ...(creativeMetadata ? { creativeMetadata } : {}),
          ...(selectedConceptId ? { selectedConceptId } : {}),
          product: {
            productId: clean(input.product.productId),
            productName,
            description: productDescription || null,
            ...(input.product.specs ? { specs: input.product.specs } : {}),
            imageUrls: input.product.imageUrls
              .map(clean)
              .filter(Boolean)
              .slice(0, 5),
          },
          shots: directedShots,
          referenceManifestHash,
          storyPlanHash,
          source: "llm_story_arc",
          authoring: {
            model: authoringModel,
            provider: authoringProvider,
            creditsUsed: llmRes.creditsUsed + dialogueQcCredits,
          },
          languagePlan: input.languagePlan,
          ...(creativeDirection ? { creativeDirection } : {}),
          ...(resolvedEmotionalDirection
            ? { emotionalDirection: resolvedEmotionalDirection }
            : {}),
          ...(input.cast && input.cast.length > 0
            ? { cast: input.cast, conversationMode }
            : {}),
        };
      }
    }
  } catch (error) {
    console.warn(
      `[generateStagedStoryArcPlanWithLLM] direct LLM call failed for model ${chosenModel}:`,
      error
    );
    throw new Error(
      `STAGED_STORY_PLAN_SKILL_FAILED:${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  throw new Error("STAGED_STORY_PLAN_SKILL_RETURNED_NO_PLAN");
}
