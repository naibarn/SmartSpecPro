import {
  RemotionTemplateConfigSchema,
  type RemotionLayer,
  type RemotionTemplateConfig,
} from "../../shared/remotion/layerTemplateSchemas";
import { MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS } from "../../shared/marketplaceAutoReview/storyAnimation";
import { MOTION_TEMPLATE_REGISTRY } from "../remotion/templates";

export function buildMarketplaceStoryAnimationLayers(input: {
  templateId: string;
  templateParams: Record<string, unknown>;
  durationSeconds: number;
  fps: number;
  startFrame?: number;
}): RemotionLayer[] {
  if (
    !(MARKETPLACE_STORY_ANIMATION_TEMPLATE_IDS as readonly string[]).includes(
      input.templateId
    )
  ) {
    throw new Error("STORY_ANIMATION_TEMPLATE_UNSUPPORTED");
  }
  const template = (
    MOTION_TEMPLATE_REGISTRY as Record<
      string,
      (typeof MOTION_TEMPLATE_REGISTRY)[keyof typeof MOTION_TEMPLATE_REGISTRY]
    >
  )[input.templateId];
  if (!template) throw new Error("STORY_ANIMATION_TEMPLATE_UNKNOWN");
  const params = template.paramsSchema.parse(input.templateParams) as Record<
    string,
    unknown
  >;
  const durationMs = Math.max(
    3000,
    Math.min(20000, input.durationSeconds * 1000)
  );
  const layers = template.build(params, {
    format: { width: 1080, height: 1920, fps: input.fps, durationMs },
    brandKit: null,
    assetResolver: {
      url: () => {
        throw new Error("STORY_ANIMATION_ASSET_REFERENCE_NOT_SUPPORTED");
      },
      sha256: () => undefined,
    },
  });
  if (layers.length === 0 || layers.length > 24) {
    throw new Error("STORY_ANIMATION_LAYER_COUNT_INVALID");
  }
  return RemotionTemplateConfigSchema.parse({
    id: "marketplace-story-animation",
    name: "Marketplace story animation",
    width: 1080,
    height: 1920,
    fps: input.fps,
    durationInFrames: Math.max(1, Math.ceil((durationMs / 1000) * input.fps)),
    layers,
  }).layers.map(layer => ({
    ...layer,
    startFrame: (input.startFrame ?? 0) + layer.startFrame,
    id: `story-${layer.id}`.slice(0, 128),
  })) as RemotionLayer[];
}

export function buildMarketplaceStoryAnimationPreviewConfig(input: {
  templateId: string;
  templateParams: Record<string, unknown>;
  durationSeconds: number;
  fps: number;
}): RemotionTemplateConfig {
  const durationMs = Math.max(
    3000,
    Math.min(20000, input.durationSeconds * 1000)
  );
  return RemotionTemplateConfigSchema.parse({
    id: `story-animation-${input.templateId}`,
    name: input.templateId.replaceAll("_", " "),
    width: 1080,
    height: 1920,
    fps: input.fps,
    durationInFrames: Math.max(1, Math.ceil((durationMs / 1000) * input.fps)),
    layers: buildMarketplaceStoryAnimationLayers(input),
  });
}
