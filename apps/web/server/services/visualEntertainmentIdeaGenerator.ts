import { z } from "zod";

import { callLLMStructured } from "./callLLMStructured";
import { getSkillByIdAsync, syncSingleSkillIfChanged } from "./skillRegistry";

export const VISUAL_ENTERTAINMENT_IDEA_SKILL_ID =
  "visual-entertainment-idea-generator";

const visualEntertainmentIdeaSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    storySpark: z.string().trim().min(1).max(1000),
    creativeFormats: z.array(z.string().trim().min(1).max(100)).max(6),
    narrativeDynamics: z.array(z.string().trim().min(1).max(100)).max(8),
    creativeDirection: z.string().trim().min(1).max(900),
    viewerAppeal: z.string().trim().min(1).max(420),
  })
  .strict();

export const visualEntertainmentIdeaResponseSchema = z
  .object({
    ideas: z
      .array(
        visualEntertainmentIdeaSchema.extend({
          ideaId: z.string().trim().min(1).max(140),
        })
      )
      .length(3),
    creditsUsed: z.number().finite().min(0),
    modelId: z.string().trim().min(1).nullable(),
  })
  .strict();

export type VisualEntertainmentIdea = z.infer<
  typeof visualEntertainmentIdeaSchema
>;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function textList(
  value: unknown,
  maxLength: number,
  maxItems: number
): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map(item => item.trim().slice(0, maxLength))
        .filter(Boolean)
    ),
  ].slice(0, maxItems);
}

export function normalizeVisualEntertainmentIdeaResponse(
  raw: unknown,
  fallback: {
    language: "th" | "en";
    creativeFormats: string[];
    narrativeDynamics: string[];
  }
): { ideas: VisualEntertainmentIdea[] } {
  const response = asRecord(raw);
  if (!Array.isArray(response.ideas) || response.ideas.length !== 3) {
    throw new Error("VISUAL_ENTERTAINMENT_IDEA_COUNT_INVALID");
  }

  const ideas = response.ideas.map((item, index) => {
    const source = asRecord(item);
    const format = asRecord(source.creativeFormat);
    const beats = textList(source.beatOutline, 220, 8);
    const storySpark =
      text(source.storySpark, 760) ||
      text(source.logline, 760) ||
      text(source.premise, 760) ||
      text(source.storySummary, 760);
    const storyText = [storySpark, ...beats]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1000);
    const title =
      text(source.title ?? source.ideaTitle ?? source.name, 160) ||
      storySpark
        .slice(0, 54)
        .replace(/[.!?。！？,，;；:].*$/s, "")
        .trim() ||
      (fallback.language === "th"
        ? `ประกายเรื่อง ${index + 1}`
        : `Story spark ${index + 1}`);
    const creativeFormats = textList(source.creativeFormats, 100, 6);
    const normalizedFormats =
      creativeFormats.length > 0
        ? creativeFormats
        : [
            text(format.label ?? source.creativeFormat, 100),
            ...textList(source.formatInspirations, 100, 5),
          ]
            .filter(Boolean)
            .slice(0, 6);
    const narrativeDynamics = textList(source.narrativeDynamics, 100, 8);
    const direction =
      text(source.creativeDirection, 760) ||
      [text(format.description, 320), text(source.comedicAngle, 240)]
        .filter(Boolean)
        .join(" ")
        .slice(0, 900) ||
      (fallback.language === "th"
        ? "ให้เหตุการณ์และการตัดสินใจของตัวละครพาเรื่องไปสู่จุดพลิกผันหรือภาพจบที่ชวนจดจำ"
        : "Let character choices and story events lead to a memorable turn or visual payoff.");

    return visualEntertainmentIdeaSchema.parse({
      title,
      storySpark: storyText || title,
      creativeFormats:
        normalizedFormats.length > 0
          ? normalizedFormats
          : fallback.creativeFormats.slice(0, 6),
      narrativeDynamics:
        narrativeDynamics.length > 0
          ? narrativeDynamics
          : fallback.narrativeDynamics.slice(0, 8),
      creativeDirection: direction,
      viewerAppeal:
        text(source.viewerAppeal ?? source.audienceHook, 420) ||
        (fallback.language === "th"
          ? `ชวนติดตามว่า “${title}” จะคลี่คลายไปอย่างไร และจบด้วยภาพหรือเหตุการณ์แบบไหน`
          : `Keeps viewers curious about how “${title}” unfolds and what final image or event resolves it.`),
    });
  });

  return { ideas };
}

export async function generateVisualEntertainmentIdeas(input: {
  userId: number;
  tenantId: string;
  requestId: string;
  language: "th" | "en";
  topic: string;
  creativeFormats: string[];
  availableCreativeFormats: string[];
  narrativeDynamics: string[];
  availableNarrativeDynamics: string[];
  additionalGuidance: string;
  priorIdeaTitles: string[];
  variationSeed: string;
  characters: Array<{
    characterName: string;
    characterRole?: string;
    descriptor?: string;
  }>;
  product?: {
    name: string;
    category?: string | null;
    description?: string | null;
  } | null;
}) {
  const sync = await syncSingleSkillIfChanged(
    VISUAL_ENTERTAINMENT_IDEA_SKILL_ID
  );
  if (sync.error) {
    throw new Error(
      `VISUAL_ENTERTAINMENT_IDEA_SKILL_SYNC_FAILED:${sync.error}`
    );
  }
  const skill = await getSkillByIdAsync(VISUAL_ENTERTAINMENT_IDEA_SKILL_ID);
  if (!skill) {
    throw new Error("VISUAL_ENTERTAINMENT_IDEA_SKILL_NOT_AVAILABLE");
  }

  const userMessage = JSON.stringify({
    task: "Create three fresh story ideas for the Visual Entertainment setup fields.",
    language: input.language,
    topicOrSpark: input.topic,
    selectedCreativeFormatInspirations: input.creativeFormats,
    availableCreativeFormatLabels: input.availableCreativeFormats,
    selectedNarrativeDynamics: input.narrativeDynamics,
    availableNarrativeDynamicLabels: input.availableNarrativeDynamics,
    additionalUserGuidance: input.additionalGuidance,
    selectedCharacters: input.characters,
    optionalProductContext: input.product ?? null,
    recentlyShownIdeaTitles: input.priorIdeaTitles,
    creativeVariationSeed: input.variationSeed,
  });

  const normalizedSchema = z
    .object({ ideas: z.array(z.unknown()).length(3) })
    .passthrough()
    .transform(value =>
      normalizeVisualEntertainmentIdeaResponse(value, {
        language: input.language,
        creativeFormats: input.creativeFormats,
        narrativeDynamics: input.narrativeDynamics,
      })
    );
  const skillInstructions = skill.systemPrompt || skill.skillContent || "";

  const result = await callLLMStructured({
    systemPrompt:
      `${skillInstructions}\n\n` +
      "You are generating optional, user-editable Visual Entertainment story guidance. " +
      "Return exactly one JSON object with an ideas array containing three objects. " +
      "Each idea should use title, storySpark, creativeFormats (string array), " +
      "narrativeDynamics (string array), creativeDirection, and viewerAppeal. " +
      "Keep the premise story-first and do not pitch the product. The server can " +
      "normalize equivalent story fields such as logline, creativeFormat, and beatOutline.",
    userMessage,
    zodSchema: normalizedSchema,
    maxRetries: 1,
    maxTokens: 4800,
    userId: input.userId,
    tenantId: input.tenantId,
    billingDescription: "Marketplace Visual Entertainment story ideas",
    billingMetadata: {
      skillSlug: VISUAL_ENTERTAINMENT_IDEA_SKILL_ID,
      operationType: "idea_generation",
      requestId: input.requestId,
    },
    runtimeOptions: {
      skillSlugs: [VISUAL_ENTERTAINMENT_IDEA_SKILL_ID],
      originSurface: "marketplace_capture",
      entryPoint: "marketplace_auto_review_stage",
      objective:
        "Generate fresh story-first creative direction for a short film.",
      requestLabel: "visual-entertainment-idea-generation",
    },
  });

  return visualEntertainmentIdeaResponseSchema.parse({
    ideas: result.data.ideas.map((idea, index) => ({
      ...idea,
      ideaId: `${input.requestId}:${index + 1}`,
    })),
    creditsUsed: result.creditsUsed,
    modelId: result.modelId,
  });
}
