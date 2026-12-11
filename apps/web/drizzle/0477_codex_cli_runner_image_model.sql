-- Register the Runner-backed Codex image capability without inventing an API key.
-- DO NOTHING on conflict preserves any operator-owned provider/model settings.
INSERT INTO "media_providers" (
  "providerName", "displayName", "description", "providerType",
  "hasApiKey", "isEnabled", "isPrimary", "priority", "sortOrder",
  "availableModels", "defaultModel", "configJson", "createdAt", "updatedAt"
) VALUES (
  'codex_runner',
  'Codex CLI via Runner',
  'Uses the authenticated Codex CLI installed on a tenant SmartAIHub Runner.',
  'image'::media_provider_type,
  false,
  true,
  false,
  50,
  50,
  '[{"id":"codex-cli-image-generation","name":"Codex CLI Image Generation","type":"image","config":{"supportedFormats":["png"]}}]'::json,
  'codex-cli-image-generation',
  '{"transport":"codex_runner","requiresReadyRunner":true}'::json,
  NOW(),
  NOW()
)
ON CONFLICT ("providerName") DO NOTHING;

INSERT INTO "media_models" (
  "modelId", "name", "description", "modelType", "provider", "aliases",
  "creditCost", "aspectRatios", "configJson", "isEnabled", "priority",
  "sortOrder", "thinkingModeDefault", "thinkingModes", "updatedAt"
) VALUES (
  'codex-cli-image-generation',
  'Codex CLI Image Generation',
  'Creates one PNG image through the authenticated Codex CLI on a tenant SmartAIHub Runner.',
  'image'::media_model_type,
  'codex_runner',
  '["codex image","codex cli image","codex-cli-image-generation"]'::json,
  30,
  '["1:1","3:2","2:3","4:3","3:4","16:9","9:16"]'::json,
  '{
    "transport":"codex_runner",
    "requiresReadyRunner":true,
    "supportsReferenceImages":true,
    "maxReferenceImages":8,
    "maxOutputs":1,
    "defaultInputParams":{"output_format":"png"},
    "inputFields":[
      {"key":"aspect_ratio","label":"Aspect Ratio","type":"select","required":true,"default":"1:1","syncWith":"aspect_ratio","options":[
        {"value":"1:1","label":"1:1"},{"value":"3:2","label":"3:2"},{"value":"2:3","label":"2:3"},{"value":"4:3","label":"4:3"},{"value":"3:4","label":"3:4"},{"value":"16:9","label":"16:9"},{"value":"9:16","label":"9:16"}
      ]},
      {"key":"output_format","label":"Output Format","type":"select","required":true,"default":"png","options":[{"value":"png","label":"PNG"}]}
    ]
  }'::json,
  true,
  50,
  50,
  'none',
  '["none"]'::json,
  NOW()
)
ON CONFLICT ("modelId") DO NOTHING;
