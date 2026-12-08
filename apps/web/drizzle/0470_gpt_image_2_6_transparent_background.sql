UPDATE public.media_models
SET "configJson" = (
      COALESCE("configJson"::jsonb, '{}'::jsonb) ||
      '{"supportsTransparentBackground":true,"transparentBackground":{"inputKey":"background","enabledValue":"transparent","disabledValue":"auto","outputFormat":"png"}}'::jsonb
    )::json,
    "updatedAt" = NOW()
WHERE "modelId" IN (
  'gpt-image-2-6-flare-text-to-image',
  'gpt-image-2-6-sunburst-text-to-image',
  'gpt-image-2-6-economy-text-to-image'
);
