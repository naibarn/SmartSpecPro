-- Register Google Nano Banana 3 through Kie.ai with its documented image,
-- resolution, reference-image, and transparent-background capabilities.
-- Kie pricing is 4/6/9/18 credits for 1K/2K/4K/8K; platform credits use the
-- existing conversion of 5 platform credits per Kie credit.
INSERT INTO "media_models" (
  "modelId", "name", "description", "modelType", "provider", "aliases",
  "creditCost", "aspectRatios", "sizes", "configJson", "isEnabled", "priority",
  "sortOrder", "updatedAt"
) VALUES (
  'google-banana-3',
  'Google Banana 3',
  'Google Nano Banana 3 image generation and editing via Kie.ai, with 1K–8K output and transparent backgrounds.',
  'image'::media_model_type,
  'kie.ai',
  '["google banana 3", "banana 3", "banana-3", "nano banana 3", "nano-banana-3", "google/nano-banana-3", "gemini nano banana 3", "gemini-nano-banana-3"]'::json,
  20,
  '["auto", "1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"]'::json,
  '["1K", "2K", "4K", "8K"]'::json,
  '{
    "apiEndpoint": "/api/v1/jobs/createTask",
    "apiPayloadFormat": "market",
    "kieModelId": "nano-banana-3",
    "generateType": "text-to-image",
    "maxPromptLength": 20000,
    "supportsReferenceImages": true,
    "maxReferenceImages": 14,
    "reference_image_input_key": "image_input",
    "reference_image_input_type": "array",
    "verticalDramaCharacterPromptContract": { "family": "nano_banana", "negativePromptMode": "inline_only" },
    "inputFields": [
      { "key": "image_input", "label": "Reference Images", "type": "image_urls", "syncWith": "none", "maxItems": 14 },
      { "key": "aspect_ratio", "label": "Aspect Ratio", "type": "select", "options": [
        { "value": "auto", "label": "Auto" }, { "value": "1:1", "label": "1:1" }, { "value": "1:4", "label": "1:4" },
        { "value": "1:8", "label": "1:8" }, { "value": "2:3", "label": "2:3" }, { "value": "3:2", "label": "3:2" },
        { "value": "3:4", "label": "3:4" }, { "value": "4:1", "label": "4:1" }, { "value": "4:3", "label": "4:3" },
        { "value": "4:5", "label": "4:5" }, { "value": "5:4", "label": "5:4" }, { "value": "8:1", "label": "8:1" },
        { "value": "9:16", "label": "9:16" }, { "value": "16:9", "label": "16:9" }, { "value": "21:9", "label": "21:9" }
      ], "default": "auto" },
      { "key": "resolution", "label": "Resolution", "type": "select", "options": [
        { "value": "1K", "label": "1K" }, { "value": "2K", "label": "2K" },
        { "value": "4K", "label": "4K" }, { "value": "8K", "label": "8K" }
      ], "default": "1K", "affectsPricing": true },
      { "key": "background", "label": "Background", "type": "select", "options": [
        { "value": "auto", "label": "Auto" }, { "value": "transparent", "label": "Transparent" },
        { "value": "opaque", "label": "Opaque" }
      ], "default": "auto" }
    ],
    "pricingTiers": { "default": 20, "1K": 20, "2K": 30, "4K": 45, "8K": 90 },
    "pricingFormula": "flat"
  }'::json,
  true,
  3,
  3,
  NOW()
)
ON CONFLICT ("modelId") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "modelType" = EXCLUDED."modelType",
  "provider" = EXCLUDED."provider",
  "aliases" = EXCLUDED."aliases",
  "creditCost" = EXCLUDED."creditCost",
  "aspectRatios" = EXCLUDED."aspectRatios",
  "sizes" = EXCLUDED."sizes",
  "configJson" = EXCLUDED."configJson",
  "isEnabled" = EXCLUDED."isEnabled",
  "priority" = EXCLUDED."priority",
  "sortOrder" = EXCLUDED."sortOrder",
  "updatedAt" = NOW();
