ALTER TABLE public.marketplace_product_compliance_profiles
  ADD COLUMN IF NOT EXISTS ai_suggested_category_id varchar(96),
  ADD COLUMN IF NOT EXISTS ai_suggested_product_kind varchar(64),
  ADD COLUMN IF NOT EXISTS ai_suggestion_confidence varchar(16),
  ADD COLUMN IF NOT EXISTS ai_suggestion_input_digest varchar(64),
  ADD COLUMN IF NOT EXISTS ai_suggestion_updated_at timestamptz;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'marketplace_product_compliance_profiles_ai_confidence_check'
      AND conrelid = 'public.marketplace_product_compliance_profiles'::regclass
  ) THEN
    ALTER TABLE public.marketplace_product_compliance_profiles
      ADD CONSTRAINT marketplace_product_compliance_profiles_ai_confidence_check
      CHECK (ai_suggestion_confidence IS NULL OR ai_suggestion_confidence IN ('high', 'medium', 'low'));
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS marketplace_product_compliance_profiles_ai_category_idx
  ON public.marketplace_product_compliance_profiles(tenant_id, ai_suggested_category_id, product_id);
