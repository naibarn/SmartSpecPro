ALTER TABLE public.legacy_compliance_assessments
  ADD COLUMN IF NOT EXISTS media_asset_id bigint,
  ADD COLUMN IF NOT EXISTS media_scan_status varchar(16) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS media_scan_worker_job_id varchar(36) REFERENCES public.worker_jobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS media_scan_coverage jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS media_scan_candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS processing_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_consent_by_user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS media_scan_updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.legacy_compliance_assessments
  ADD CONSTRAINT legacy_compliance_assessments_media_scan_status_check
    CHECK (media_scan_status IN ('NOT_APPLICABLE', 'QUEUED', 'RUNNING', 'COMPLETE', 'INCOMPLETE', 'FAILED'));

ALTER TABLE public.legacy_compliance_assessments
  ADD CONSTRAINT legacy_compliance_assessments_media_scan_consent_check
    CHECK (
      media_scan_status = 'NOT_APPLICABLE' OR
      processing_consent_at IS NOT NULL
    );

CREATE INDEX IF NOT EXISTS legacy_compliance_assessments_media_scan_idx
  ON public.legacy_compliance_assessments (tenant_id, media_asset_id, content_digest, media_scan_status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS legacy_compliance_assessments_media_scan_active_unique
  ON public.legacy_compliance_assessments (tenant_id, created_by_user_id, media_asset_id, content_digest, content_version)
  WHERE media_scan_status IN ('QUEUED', 'RUNNING', 'COMPLETE');
