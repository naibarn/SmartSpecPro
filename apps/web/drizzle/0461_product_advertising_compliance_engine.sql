CREATE TABLE IF NOT EXISTS public.compliance_policy_sources (
  source_id varchar(128) PRIMARY KEY,
  source_url text NOT NULL,
  authority varchar(64) NOT NULL,
  legal_reference text,
  source_digest varchar(64),
  jurisdiction varchar(16) NOT NULL,
  fetched_at timestamptz NOT NULL,
  last_verified_at timestamptz,
  metadata_json jsonb NOT NULL,
  CONSTRAINT compliance_source_digest_check CHECK (source_digest IS NULL OR source_digest ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_policy_versions (
  pack_id varchar(96) NOT NULL,
  version varchar(64) NOT NULL,
  scope varchar(24) NOT NULL CHECK (scope IN ('LEGAL', 'PLATFORM', 'INTERNAL_RISK')),
  status varchar(24) NOT NULL CHECK (status IN ('CANDIDATE', 'ACTIVE', 'SUPERSEDED')),
  verification_status varchar(24) NOT NULL CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED')),
  jurisdiction varchar(16) NOT NULL,
  applicable_categories_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  applicable_platforms_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_from timestamptz,
  effective_until timestamptz,
  last_verified_at timestamptz,
  source_url text,
  source_id varchar(128) REFERENCES public.compliance_policy_sources(source_id) ON DELETE RESTRICT,
  legal_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pack_id, version),
  CONSTRAINT compliance_policy_active_verified_check CHECK (status <> 'ACTIVE' OR verification_status = 'VERIFIED'),
  CONSTRAINT compliance_policy_effective_range_check CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until > effective_from)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_policy_rules (
  pack_id varchar(96) NOT NULL,
  version varchar(64) NOT NULL,
  rule_id varchar(128) NOT NULL,
  applicability_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  predicate_json jsonb NOT NULL,
  required_evidence_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  exceptions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  decision varchar(24) NOT NULL CHECK (decision IN ('ALLOW', 'WARN', 'RESTRICT', 'LICENSE_REQUIRED', 'BLOCK')),
  reason_code varchar(128) NOT NULL,
  allowed_recovery_actions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_id varchar(128) REFERENCES public.compliance_policy_sources(source_id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pack_id, version, rule_id),
  FOREIGN KEY (pack_id, version) REFERENCES public.compliance_policy_versions(pack_id, version) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_regression_cases (
  case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id varchar(96) NOT NULL,
  version varchar(64) NOT NULL,
  rule_id varchar(128),
  case_name varchar(160) NOT NULL,
  input_json jsonb NOT NULL,
  expected_decision varchar(24) NOT NULL CHECK (expected_decision IN ('ALLOW', 'WARN', 'RESTRICT', 'LICENSE_REQUIRED', 'BLOCK')),
  expected_verification_status varchar(32) NOT NULL CHECK (expected_verification_status IN ('VERIFIED', 'UNVERIFIED', 'CLASSIFICATION_REQUIRED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (pack_id, version) REFERENCES public.compliance_policy_versions(pack_id, version) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS compliance_regression_cases_pack_idx ON public.compliance_regression_cases(pack_id, version);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_policy_activation_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id varchar(96) NOT NULL,
  version varchar(64) NOT NULL,
  operation varchar(24) NOT NULL CHECK (operation IN ('ACTIVATE', 'SUPERSEDE', 'ROLLBACK')),
  previous_version varchar(64),
  actor_ref varchar(160) NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (pack_id, version) REFERENCES public.compliance_policy_versions(pack_id, version) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS compliance_policy_activation_pack_idx ON public.compliance_policy_activation_events(pack_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_decision_receipts (
  receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar(128) NOT NULL,
  app_id varchar(96) NOT NULL,
  action varchar(32) NOT NULL,
  checkpoint varchar(48) NOT NULL,
  product_ref varchar(192),
  content_digest varchar(64) NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  content_version varchar(128) NOT NULL,
  platform varchar(64) NOT NULL,
  jurisdiction varchar(16) NOT NULL,
  decision varchar(24) NOT NULL CHECK (decision IN ('ALLOW', 'WARN', 'RESTRICT', 'LICENSE_REQUIRED', 'BLOCK')),
  verification_status varchar(32) NOT NULL CHECK (verification_status IN ('VERIFIED', 'UNVERIFIED', 'CLASSIFICATION_REQUIRED')),
  policy_versions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  findings_summary_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  worker_job_id varchar(36) REFERENCES public.worker_jobs(id) ON DELETE SET NULL,
  idempotency_key varchar(160) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, app_id, idempotency_key)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS compliance_decision_receipts_scope_idx ON public.compliance_decision_receipts(tenant_id, app_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS compliance_decision_receipts_digest_idx ON public.compliance_decision_receipts(tenant_id, app_id, content_digest, platform, expires_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.compliance_audit_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar(128),
  app_id varchar(96),
  actor_ref varchar(160) NOT NULL,
  event_type varchar(64) NOT NULL,
  subject_ref varchar(192) NOT NULL,
  evidence_digest varchar(64) CHECK (evidence_digest IS NULL OR evidence_digest ~ '^[a-f0-9]{64}$'),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS compliance_audit_scope_idx ON public.compliance_audit_events(tenant_id, app_id, created_at DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reject_compliance_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'compliance evidence is append-only' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'compliance_policy_sources',
    'compliance_policy_versions',
    'compliance_policy_rules',
    'compliance_regression_cases',
    'compliance_policy_activation_events',
    'compliance_decision_receipts',
    'compliance_audit_events'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', table_name || '_immutable', table_name);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_compliance_immutable_mutation()', table_name || '_immutable', table_name);
  END LOOP;
END;
$$;
--> statement-breakpoint
INSERT INTO public.compliance_policy_sources
  (source_id, source_url, authority, legal_reference, source_digest, jurisdiction, fetched_at, last_verified_at, metadata_json)
VALUES
  ('shopee-affiliate-prohibited-th', 'https://help.shopee.co.th/portal/10/article/132895', 'SHOPEE', 'Affiliate prohibited promotion categories, official Help Center article 132895', 'c14028c7b0d7a5d7b8c6be8fd644022977949815afa1a278100c615f1f40340d', 'TH', '2026-11-30T12:03:43Z', '2026-11-30T12:03:43Z', '{"review":"manual primary-source review","digest_scope":"HTTP response body","coverage":"listed affiliate prohibited categories only"}'::jsonb),
  ('tiktok-commercial-disclosure-th', 'https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service', 'TIKTOK', NULL, '6cd7d1c4ea1f994d8e052284acb9e2c9a7767cf442d47d5b923bf166e4905bbd', 'TH', '2026-11-30T12:03:43Z', NULL, '{"review":"source page returned no readable policy text during this verification","verification":"UNVERIFIED"}'::jsonb),
  ('thai-fda-food-ad-2026', 'https://food.fda.moph.go.th/food-law/announ-fda-ads69', 'THAI_FDA', 'Food advertising announcement page; detailed interpretation pending', '73073d131d8d273811e67ab8c509fc79b44a7efe7d55120ff219de848f236055', 'TH', '2026-11-30T12:03:43Z', NULL, '{"review":"official source located; interpretation and readable primary text not verified","verification":"UNVERIFIED"}'::jsonb),
  ('thai-fda-e-services', 'https://www.fda.moph.go.th/e-services', 'THAI_FDA', NULL, NULL, 'TH', '2026-11-30T12:03:43Z', NULL, '{"verification":"UNVERIFIED; service availability is not per-product authorization evidence"}'::jsonb),
  ('tiktok-shop-partner-docs', 'https://partner.tiktokshop.com/docv2/page/ng0l9170', 'TIKTOK_SHOP', NULL, NULL, 'TH', '2026-11-30T12:03:43Z', NULL, '{"verification":"UNVERIFIED; app and creator authorization required; endpoint coverage and limits vary"}'::jsonb),
  ('meta-community-policy', 'https://transparency.meta.com/policies/community-standards/', 'META', NULL, NULL, 'GLOBAL', '2026-11-30T12:03:43Z', NULL, '{"verification":"UNVERIFIED for automated verdict coverage"}'::jsonb),
  ('meta-branded-content-policy', 'https://transparency.meta.com/policies/monetization-policies/branded-content/', 'META', NULL, NULL, 'GLOBAL', '2026-11-30T12:03:43Z', NULL, '{"verification":"UNVERIFIED for automated verdict coverage"}'::jsonb),
  ('meta-advertising-standards', 'https://transparency.meta.com/policies/ad-standards/', 'META', NULL, NULL, 'GLOBAL', '2026-11-30T12:03:43Z', NULL, '{"verification":"UNVERIFIED for automated verdict coverage"}'::jsonb)
ON CONFLICT (source_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO public.compliance_policy_versions
  (pack_id, version, scope, status, verification_status, jurisdiction, applicable_categories_json, applicable_platforms_json, last_verified_at, source_url, source_id, legal_reference)
VALUES
  ('TH_GENERAL_ADVERTISING', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '[]', '[]', NULL, NULL, NULL, NULL),
  ('TH_FDA_FOOD', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["FOOD"]', '[]', NULL, 'https://food.fda.moph.go.th/food-law/announ-fda-ads69', 'thai-fda-food-ad-2026', 'Food advertising announcement page; legal interpretation not verified'),
  ('TH_FDA_COSMETICS', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["COSMETICS"]', '[]', NULL, 'https://www.fda.moph.go.th/e-services', 'thai-fda-e-services', NULL),
  ('TH_FDA_MEDICAL_DEVICE', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["MEDICAL_DEVICE"]', '[]', NULL, 'https://www.fda.moph.go.th/e-services', 'thai-fda-e-services', NULL),
  ('TH_FDA_HERBAL', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["HERBAL"]', '[]', NULL, 'https://www.fda.moph.go.th/e-services', 'thai-fda-e-services', NULL),
  ('TH_FDA_DRUG', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["DRUG"]', '[]', NULL, 'https://www.fda.moph.go.th/e-services', 'thai-fda-e-services', NULL),
  ('TH_SPECIAL_REGULATED_PRODUCTS', '2026-11-30-r1', 'LEGAL', 'CANDIDATE', 'UNVERIFIED', 'TH', '["SPECIAL_REGULATED_PRODUCT"]', '[]', NULL, 'https://www.fda.moph.go.th/e-services', 'thai-fda-e-services', NULL),
  ('SHOPEE_TH', '2026-11-30-r1', 'PLATFORM', 'CANDIDATE', 'UNVERIFIED', 'TH', '[]', '["SHOPEE"]', NULL, NULL, NULL, NULL),
  ('SHOPEE_AFFILIATE_TH', '2026-11-30-r1', 'PLATFORM', 'ACTIVE', 'VERIFIED', 'TH', '[]', '["SHOPEE_AFFILIATE"]', '2026-11-30T12:03:43Z', 'https://help.shopee.co.th/portal/10/article/132895', 'shopee-affiliate-prohibited-th', 'Affiliate prohibited promotion categories, official Help Center article 132895'),
  ('TIKTOK_SHOP_TH', '2026-11-30-r1', 'PLATFORM', 'CANDIDATE', 'UNVERIFIED', 'TH', '[]', '["TIKTOK_SHOP", "TIKTOK"]', NULL, 'https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service', 'tiktok-commercial-disclosure-th', NULL),
  ('META_ORGANIC', '2026-11-30-r1', 'PLATFORM', 'CANDIDATE', 'UNVERIFIED', 'GLOBAL', '[]', '["META"]', NULL, 'https://transparency.meta.com/policies/community-standards/', 'meta-community-policy', NULL),
  ('META_BRANDED_CONTENT', '2026-11-30-r1', 'PLATFORM', 'CANDIDATE', 'UNVERIFIED', 'GLOBAL', '[]', '["META"]', NULL, 'https://transparency.meta.com/policies/monetization-policies/branded-content/', 'meta-branded-content-policy', NULL),
  ('META_PAID_ADS', '2026-11-30-r1', 'PLATFORM', 'CANDIDATE', 'UNVERIFIED', 'GLOBAL', '[]', '["META"]', NULL, 'https://transparency.meta.com/policies/ad-standards/', 'meta-advertising-standards', NULL),
  ('AI_COMMERCIAL_CONTENT', '2026-11-30-r1', 'INTERNAL_RISK', 'CANDIDATE', 'UNVERIFIED', 'GLOBAL', '[]', '[]', NULL, NULL, NULL, 'Internal policy review pending')
ON CONFLICT (pack_id, version) DO NOTHING;
--> statement-breakpoint
INSERT INTO public.compliance_policy_rules
  (pack_id, version, rule_id, applicability_json, predicate_json, required_evidence_json, exceptions_json, decision, reason_code, allowed_recovery_actions_json, source_id)
VALUES
  ('TH_GENERAL_ADVERTISING', '2026-11-30-r1', 'TH_GENERAL_ADVERTISING.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'TH_GENERAL_ADVERTISING_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_CLAIM", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', NULL),
  ('TH_FDA_FOOD', '2026-11-30-r1', 'TH_FDA_FOOD.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["FOOD"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_FDA_FOOD_AUTHORIZATION_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-food-ad-2026'),
  ('TH_FDA_COSMETICS', '2026-11-30-r1', 'TH_FDA_COSMETICS.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["COSMETICS"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_FDA_COSMETICS_AUTHORIZATION_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-e-services'),
  ('TH_FDA_MEDICAL_DEVICE', '2026-11-30-r1', 'TH_FDA_MEDICAL_DEVICE.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["MEDICAL_DEVICE"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_FDA_MEDICAL_DEVICE_AUTHORIZATION_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-e-services'),
  ('TH_FDA_HERBAL', '2026-11-30-r1', 'TH_FDA_HERBAL.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["HERBAL"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_FDA_HERBAL_AUTHORIZATION_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-e-services'),
  ('TH_FDA_DRUG', '2026-11-30-r1', 'TH_FDA_DRUG.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["DRUG"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_FDA_DRUG_AUTHORIZATION_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-e-services'),
  ('TH_SPECIAL_REGULATED_PRODUCTS', '2026-11-30-r1', 'TH_SPECIAL_REGULATED_PRODUCTS.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","categories":["SPECIAL_REGULATED_PRODUCT"],"commercialOnly":true}', '{"kind":"ALWAYS"}', '["PRODUCT_AUTHORIZATION", "ADVERTISING_LICENSE"]', '[]', 'LICENSE_REQUIRED', 'TH_SPECIAL_REGULATED_PRODUCT_REVIEW_REQUIRED', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'thai-fda-e-services'),
  ('SHOPEE_TH', '2026-11-30-r1', 'SHOPEE_TH.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","platform":"SHOPEE","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'SHOPEE_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', NULL),
  ('TIKTOK_SHOP_TH', '2026-11-30-r1', 'TIKTOK_SHOP_TH.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","platform":"TIKTOK_SHOP","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'TIKTOK_SHOP_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'tiktok-commercial-disclosure-th'),
  ('TIKTOK_SHOP_TH', '2026-11-30-r1', 'TIKTOK_TH.COVERAGE_UNVERIFIED', '{"jurisdiction":"TH","platform":"TIKTOK","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'TIKTOK_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'tiktok-commercial-disclosure-th'),
  ('META_ORGANIC', '2026-11-30-r1', 'META_ORGANIC.COVERAGE_UNVERIFIED', '{"platform":"META","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'META_COMMUNITY_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_CLAIM", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'meta-community-policy'),
  ('META_BRANDED_CONTENT', '2026-11-30-r1', 'META_BRANDED_CONTENT.COVERAGE_UNVERIFIED', '{"platform":"META","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'META_BRANDED_CONTENT_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'meta-branded-content-policy'),
  ('META_PAID_ADS', '2026-11-30-r1', 'META_PAID_ADS.COVERAGE_UNVERIFIED', '{"platform":"META","commercialOnly":true}', '{"kind":"ALWAYS"}', '[]', '[]', 'RESTRICT', 'META_AD_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_CLAIM", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'meta-advertising-standards'),
  ('AI_COMMERCIAL_CONTENT', '2026-11-30-r1', 'AI_COMMERCIAL_CONTENT.COVERAGE_UNVERIFIED', '{"commercialOnly":true}', '{"kind":"AI_GENERATED_CONTENT"}', '[]', '[]', 'RESTRICT', 'AI_COMMERCIAL_CONTENT_POLICY_REVIEW_REQUIRED', '["SAFE_REWRITE", "REMOVE_CLAIM", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', NULL),
  ('SHOPEE_AFFILIATE_TH', '2026-11-30-r1', 'SHOPEE_AFFILIATE.PROHIBITED_CATEGORY', '{"jurisdiction":"TH","platform":"SHOPEE_AFFILIATE","commercialOnly":true}', '{"kind":"PRODUCT_CATEGORY_IN","categories":["WEAPONS","TOBACCO","ANIMALS_AND_CARCASSES","POWDERED_MILK","JEWELRY_INVESTMENT_METALS","JEWELRY_RING","JEWELRY_EARRINGS","JEWELRY_WRIST_BRACELET","JEWELRY_ANKLET","JEWELRY_CHARM_PENDANT","SERVICE_UTILITIES","SERVICE_DONATION","SERVICE_LOCAL","SERVICE_INVESTMENT"]}', '[]', '[]', 'BLOCK', 'SHOPEE_AFFILIATE_PROHIBITED_PRODUCT', '["REPLACE_PRODUCT", "REMOVE_COMMERCIAL_TIE_IN", "CONTINUE_STORY_GENERATION", "SAVE_UNPUBLISHED_DRAFT"]', 'shopee-affiliate-prohibited-th')
ON CONFLICT (pack_id, version, rule_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO public.compliance_regression_cases
  (pack_id, version, rule_id, case_name, input_json, expected_decision, expected_verification_status)
VALUES
  ('SHOPEE_AFFILIATE_TH', '2026-11-30-r1', 'SHOPEE_AFFILIATE.PROHIBITED_CATEGORY', 'verified weapon category is blocked', '{"jurisdiction":"TH","platform":"SHOPEE_AFFILIATE","commerciality":"COMMERCIAL","product":{"categoryId":"WEAPONS","classificationStatus":"VERIFIED"}}', 'BLOCK', 'VERIFIED'),
  ('SHOPEE_AFFILIATE_TH', '2026-11-30-r1', 'SHOPEE_AFFILIATE.PROHIBITED_CATEGORY', 'a category outside the verified prohibited list does not match this rule', '{"jurisdiction":"TH","platform":"SHOPEE_AFFILIATE","commerciality":"COMMERCIAL","product":{"categoryId":"FOOD","classificationStatus":"VERIFIED"}}', 'ALLOW', 'VERIFIED')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO public.compliance_policy_activation_events (pack_id, version, operation, previous_version, actor_ref, reason)
VALUES ('SHOPEE_AFFILIATE_TH', '2026-11-30-r1', 'ACTIVATE', NULL, 'policy-seed:spec-327', 'Activate the narrow source-reviewed prohibited-category rule; does not represent complete platform/legal clearance.')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DO $$
DECLARE core_role text;
DECLARE table_name text;
BEGIN
  FOREACH core_role IN ARRAY ARRAY['modular_core_auth_dev', 'modular_core_auth_prod'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = core_role) THEN
      EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', core_role);
      FOREACH table_name IN ARRAY ARRAY[
        'compliance_policy_sources', 'compliance_policy_versions', 'compliance_policy_rules',
        'compliance_regression_cases', 'compliance_policy_activation_events',
        'compliance_decision_receipts', 'compliance_audit_events'
      ] LOOP
        EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO %I', table_name, core_role);
      END LOOP;
      EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.compliance_policy_sources, public.compliance_policy_versions, public.compliance_policy_rules, public.compliance_regression_cases, public.compliance_policy_activation_events, public.compliance_decision_receipts, public.compliance_audit_events FROM %I', core_role);
    END IF;
  END LOOP;
END;
$$;
