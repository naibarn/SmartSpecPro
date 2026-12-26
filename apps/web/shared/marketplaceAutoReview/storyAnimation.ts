import { z } from "zod";

export const storyAnimationLayoutSchema = z.object({
  scalePercent: z.number().min(50).max(200),
  xOffsetPercent: z.number().min(-50).max(50),
  yOffsetPercent: z.number().min(-50).max(50),
}).strict();

export const DEFAULT_STORY_ANIMATION_LAYOUT = {
  scalePercent: 100,
  xOffsetPercent: 0,
  yOffsetPercent: 0,
} as const;

export type StoryAnimationLayout = z.infer<typeof storyAnimationLayoutSchema>;

export const MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS = [
  "glass_feature_cards",
  "how_to_steps",
  "comparison_stage",
  "review_highlight",
  "kinetic_typography",
  "luxury_end_card",
  "data_flow",
  "animated_chart_basic",
  "particle_field",
  "network_graph",
  "glowing_sphere",
  "chat_conversation",
  "story_overlay",
] as const;

export const marketplaceStoryAnimationCandidateSchema = z
  .object({
    templateId: z.enum(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS),
    templateParams: z.record(z.string(), z.unknown()),
    motion: z
      .object({
        intensity: z.enum(["low", "medium", "high"]),
        camera: z.string().trim().min(1).max(80),
      })
      .strict(),
    label: z.string().trim().min(1).max(120),
    rationale: z.string().trim().max(500),
  })
  .strict()
  .refine(value => {
    try {
      return JSON.stringify(value.templateParams).length <= 20_000;
    } catch {
      return false;
    }
  }, "Animation parameters exceed the 20KB limit");

export type MarketplaceStoryAnimationCandidateData = z.infer<
  typeof marketplaceStoryAnimationCandidateSchema
>;

export const marketplaceStoryAnimationSettingSchema = z
  .object({
    shotId: z.number().int().positive(),
    enabled: z.boolean(),
    text: z.string().max(42),
    instruction: z.string().max(1200).optional(),
    templateId: z.enum(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS).optional(),
    templateParams: z.record(z.string(), z.unknown()).optional(),
    previewConfig: z.record(z.string(), z.unknown()).optional(),
    layout: storyAnimationLayoutSchema.optional(),
    motion: z
      .object({
        intensity: z.enum(["low", "medium", "high"]),
        camera: z.string().trim().min(1).max(80),
      })
      .strict()
      .optional(),
    skillSlug: z.string().max(100).optional(),
  })
  .strict()
  .refine(
    value => !value.enabled || Boolean(value.text.trim() || value.templateId),
    {
      message: "Enabled story animation needs text or a registered template",
    }
  )
  .refine(value => {
    if (!value.templateParams) return true;
    try {
      return JSON.stringify(value.templateParams).length <= 20_000;
    } catch {
      return false;
    }
  }, "Animation parameters exceed the 20KB limit");

export type MarketplaceStoryAnimationSettingData = z.infer<
  typeof marketplaceStoryAnimationSettingSchema
>;
