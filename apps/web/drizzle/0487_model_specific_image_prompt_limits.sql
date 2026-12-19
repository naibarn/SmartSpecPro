-- Keep provider prompt limits in the existing per-model config field so
-- authoring validation and final media admission enforce the same contract.
-- Nano Banana 3: 20,000 characters. GPT Image 2: 32,000 characters.
UPDATE "media_models"
SET
  "configJson" = jsonb_set(
    COALESCE("configJson"::jsonb, '{}'::jsonb),
    '{maxPromptLength}',
    CASE "modelId"
      WHEN 'google-banana-3' THEN '20000'::jsonb
      WHEN 'gpt-image-2-text-to-image' THEN '32000'::jsonb
    END,
    true
  ),
  "updatedAt" = NOW()
WHERE "modelId" IN ('google-banana-3', 'gpt-image-2-text-to-image');
