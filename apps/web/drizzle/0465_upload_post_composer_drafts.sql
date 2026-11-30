CREATE TABLE IF NOT EXISTS public.upload_post_composer_drafts (
  id serial PRIMARY KEY,
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  profile_id integer REFERENCES public.upload_post_profiles(id) ON DELETE SET NULL,
  platform varchar(50) NOT NULL,
  content_text text,
  content_link text,
  media_refs jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT upload_post_composer_drafts_nonempty_check CHECK (
    NULLIF(btrim(content_text), '') IS NOT NULL OR
    NULLIF(btrim(content_link), '') IS NOT NULL OR
    CASE WHEN jsonb_typeof(media_refs) = 'array' THEN jsonb_array_length(media_refs) > 0 ELSE FALSE END
  ),
  CONSTRAINT upload_post_composer_drafts_media_refs_array_check CHECK (
    media_refs IS NULL OR jsonb_typeof(media_refs) = 'array'
  )
);

CREATE INDEX IF NOT EXISTS upload_post_composer_drafts_tenant_user_updated_idx
  ON public.upload_post_composer_drafts (tenant_id, user_id, updated_at DESC);
