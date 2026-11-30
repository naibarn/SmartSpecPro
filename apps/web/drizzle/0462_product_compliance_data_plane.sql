CREATE TABLE IF NOT EXISTS public.marketplace_product_compliance_profiles (
  id varchar(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  product_id varchar(64) NOT NULL REFERENCES public.marketplace_products(id) ON DELETE CASCADE,
  category_id varchar(96),
  classification_status varchar(32) NOT NULL DEFAULT 'CLASSIFICATION_REQUIRED'
    CHECK (classification_status IN ('CLASSIFICATION_REQUIRED', 'UNVERIFIED', 'VERIFIED')),
  product_authorization_status varchar(32) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (product_authorization_status IN ('UNVERIFIED', 'VERIFIED')),
  advertising_authorization_status varchar(32) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (advertising_authorization_status IN ('UNVERIFIED', 'VERIFIED')),
  product_identity jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  verified_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_product_compliance_profile_tenant_product_uq UNIQUE (tenant_id, product_id),
  CONSTRAINT marketplace_product_compliance_profiles_verified_check CHECK (
    classification_status <> 'VERIFIED' OR (verified_by_user_id IS NOT NULL AND verified_at IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS marketplace_product_compliance_profiles_tenant_idx
  ON public.marketplace_product_compliance_profiles(tenant_id, updated_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.marketplace_product_compliance_evidence (
  id varchar(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  profile_id varchar(36) NOT NULL REFERENCES public.marketplace_product_compliance_profiles(id) ON DELETE RESTRICT,
  evidence_type varchar(64) NOT NULL,
  evidence_ref varchar(512) NOT NULL,
  digest varchar(64) NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  jurisdiction varchar(16) NOT NULL DEFAULT 'TH',
  platform varchar(64),
  media_type varchar(64),
  licensee_ref varchar(192),
  valid_from timestamptz,
  valid_until timestamptz,
  verification_status varchar(24) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED')),
  created_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  verified_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_product_compliance_evidence_date_check CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  CONSTRAINT marketplace_product_compliance_evidence_verified_check CHECK (
    verification_status <> 'VERIFIED' OR (verified_by_user_id IS NOT NULL AND verified_at IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS marketplace_product_compliance_evidence_profile_idx
  ON public.marketplace_product_compliance_evidence(tenant_id, profile_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.legacy_compliance_assessments (
  id varchar(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  product_id varchar(64) REFERENCES public.marketplace_products(id) ON DELETE SET NULL,
  product_ref varchar(192),
  artifact_ref varchar(192),
  checkpoint varchar(48) NOT NULL,
  action varchar(32) NOT NULL,
  platform varchar(64),
  jurisdiction varchar(16) NOT NULL,
  content_digest varchar(64) NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  content_version varchar(160) NOT NULL,
  decision varchar(24) NOT NULL CHECK (decision IN ('ALLOW', 'WARN', 'RESTRICT', 'LICENSE_REQUIRED', 'BLOCK')),
  verification_status varchar(32) NOT NULL CHECK (verification_status IN ('CLASSIFICATION_REQUIRED', 'UNVERIFIED', 'VERIFIED')),
  core_receipt_id varchar(36),
  policy_versions jsonb NOT NULL DEFAULT '[]'::jsonb,
  findings_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS legacy_compliance_assessments_scope_idx
  ON public.legacy_compliance_assessments(tenant_id, product_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.legacy_compliance_audit_events (
  id varchar(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  actor_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  event_type varchar(64) NOT NULL,
  subject_ref varchar(192) NOT NULL,
  reason_code varchar(128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS legacy_compliance_audit_scope_idx
  ON public.legacy_compliance_audit_events(tenant_id, created_at DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reject_legacy_compliance_append_only_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'legacy compliance record is append-only' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'marketplace_product_compliance_evidence',
    'legacy_compliance_assessments',
    'legacy_compliance_audit_events'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', table_name || '_append_only', table_name);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_legacy_compliance_append_only_mutation()', table_name || '_append_only', table_name);
  END LOOP;
END;
$$;
