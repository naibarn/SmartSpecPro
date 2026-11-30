ALTER TABLE public.upload_post_composer_drafts
  ADD COLUMN IF NOT EXISTS compliance_product_ref varchar(64);
