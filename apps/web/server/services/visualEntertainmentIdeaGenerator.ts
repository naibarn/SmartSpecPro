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
  const sync = await syncSingleSkillIfChanged(VISUAL_ENTERTAINMENT_IDEA_SKILL_ID);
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

  const result = await callLLMStructured({
    systemPrompt:
      "You are generating optional, user-editable Visual Entertainment story guidance. " +
      "Follow the registered visual-entertainment-idea-generator skill and return " +
      "only JSON that matches the supplied structured output schema.",
    userMessage,
    zodSchema: z
      .object({
        ideas: z.array(visualEntertainmentIdeaSchema).length(3),
      })
      .strict(),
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
      objective: "Generate fresh story-first creative direction for a short film.",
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
