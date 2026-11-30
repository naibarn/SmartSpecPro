ALTER TABLE public.legacy_compliance_assessments
  ADD COLUMN commercial_publish_allowed boolean NOT NULL DEFAULT false,
  ADD COLUMN allowed_actions jsonb NOT NULL DEFAULT '[]'::jsonb;
