ALTER TABLE meta_app_configurations
  ADD COLUMN IF NOT EXISTS "threadsAppId" varchar(32),
  ADD COLUMN IF NOT EXISTS "encryptedThreadsAppSecret" text;
