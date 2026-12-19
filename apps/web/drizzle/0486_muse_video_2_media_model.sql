-- Register Kie.ai Muse Video 2.0 in the shared media-model catalog.
-- Kie lists 6 credits / $0.03 per second; at the platform's $0.001 credit
-- unit, this is 30 platform credits per generated second at 720p.
INSERT INTO "media_models" (
  "modelId", "name", "description", "modelType", "provider", "aliases",
  "creditCost", "aspectRatios", "durations", "configJson", "isEnabled",
  "priority", "sortOrder", "updatedAt"
) VALUES (
  'muse-video-2',
  'Muse Video 2.0',
  'Muse Video 2.0 generation and editing with synchronized audio via Kie.ai',
  'video'::media_model_type,
  'kie.ai',
  '["muse video 2", "muse video 2.0", "muse/video-2-0"]'::json,
  150,
  '["auto", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]'::json,
  '[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]'::json,
  '{
    "apiEndpoint": "/api/v1/jobs/createTask",
    "apiQueryEndpoint": "/api/v1/jobs/recordInfo",
    "apiPayloadFormat": "market",
    "kieModelId": "muse/video-2-0",
    "documentationUrl": "https://kie.ai/muse-video-2",
    "generateType": "multimodal-video",
    "hasAudio": true,
    "maxDuration": 30,
    "maxPromptLength": 32000,
    "maxReferenceImages": 20,
    "maxReferenceVideos": 5,
    "maxReferenceAudios": 5,
    "supportedDurations": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    "supportedAspectRatios": ["auto", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    "supportedResolutions": ["720p"],
    "apiConfig": {
      "omit_aspect_ratio": true,
      "reference_image_input_key": "reference_images",
      "reference_image_input_type": "array",
      "reference_video_input_key": "reference_videos",
      "reference_video_input_type": "array",
      "reference_audio_input_key": "reference_audios",
      "reference_audio_input_type": "array"
    },
    "inputFields": [
      { "key": "duration", "label": "Duration", "type": "number", "min": 4, "max": 30, "step": 1, "default": 5, "affectsPricing": true },
      { "key": "ratio", "label": "Aspect Ratio", "type": "select", "options": [
        { "value": "auto", "label": "Auto" }, { "value": "16:9", "label": "16:9" }, { "value": "9:16", "label": "9:16" },
        { "value": "1:1", "label": "1:1" }, { "value": "4:3", "label": "4:3" }, { "value": "3:4", "label": "3:4" },
        { "value": "21:9", "label": "21:9" }
      ], "default": "auto" },
      { "key": "resolution", "label": "Resolution", "type": "select", "options": [{ "value": "720p", "label": "720p" }], "default": "720p" },
      { "key": "reference_images", "label": "Reference Images", "type": "image_urls", "syncWith": "reference_images", "hidden": true, "managedBySuite": true, "maxItems": 20 },
      { "key": "reference_videos", "label": "Reference Videos", "type": "video_urls", "syncWith": "reference_videos", "hidden": true, "managedBySuite": true, "maxItems": 5 },
      { "key": "reference_audios", "label": "Reference Audio", "type": "audio_urls", "hidden": true, "managedBySuite": true, "maxItems": 5 },
      { "key": "previous_video", "label": "Previous Video (continue a clip)", "type": "text", "advancedOnly": true, "description": "Public HTTP(S) URL of the clip to continue." }
    ],
    "pricingFormula": "per_second",
    "pricingPerSecondByResolution": { "720p": 30 }
  }'::json,
  true,
  20,
  20,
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
  "durations" = EXCLUDED."durations",
  "configJson" = EXCLUDED."configJson",
  "priority" = EXCLUDED."priority",
  "sortOrder" = EXCLUDED."sortOrder",
  "updatedAt" = NOW();
