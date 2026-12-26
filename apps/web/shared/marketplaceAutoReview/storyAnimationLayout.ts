import type {
  RemotionLayer,
  RemotionTemplateConfig,
} from "../remotion/layerTemplateSchemas";
import {
  DEFAULT_STORY_ANIMATION_LAYOUT,
  type StoryAnimationLayout,
} from "./storyAnimation";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Applies the per-shot transform in the shared 0–100 canvas coordinate space. */
export function applyStoryAnimationLayerLayout(
  layer: RemotionLayer,
  layout: StoryAnimationLayout = DEFAULT_STORY_ANIMATION_LAYOUT,
): RemotionLayer {
  const scale = layout.scalePercent / 100;
  const width = clamp(layer.width * scale, 0.1, 100);
  const height = clamp(layer.height * scale, 0.1, 100);
  const centerX = 50 + (layer.x + layer.width / 2 - 50) * scale + layout.xOffsetPercent;
  const centerY = 50 + (layer.y + layer.height / 2 - 50) * scale + layout.yOffsetPercent;
  const next: RemotionLayer = {
    ...layer,
    x: clamp(centerX - width / 2, 0, 100 - width),
    y: clamp(centerY - height / 2, 0, 100 - height),
    width,
    height,
  };
  if (next.type === "text") next.fontSizePx = clamp(next.fontSizePx * scale, 1, 1000);
  return next;
}

export function applyStoryAnimationLayout(
  config: RemotionTemplateConfig,
  layout: StoryAnimationLayout = DEFAULT_STORY_ANIMATION_LAYOUT,
): RemotionTemplateConfig {
  return {
    ...config,
    layers: config.layers.map(layer => applyStoryAnimationLayerLayout(layer, layout)),
  };
}
