CREATE TABLE IF NOT EXISTS "meta_app_configurations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId" varchar(36) NOT NULL REFERENCES "tenants" ("id") ON DELETE CASCADE,
  "userId" integer NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "label" varchar(100) NOT NULL,
  "appId" varchar(32) NOT NULL,
  "encryptedAppSecret" text NOT NULL,
  "encryptedWebhookVerifyToken" text NOT NULL,
  "loginConfigId" varchar(32),
  "redirectUri" text NOT NULL,
  "graphApiVersion" varchar(12) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meta_app_configurations_app_id_unique"
  ON "meta_app_configurations" ("appId");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meta_app_configurations_owner_app_unique"
  ON "meta_app_configurations" ("tenantId", "userId", "appId");
--> statement-breakpoint
ALTER TABLE "social_provider_connections"
  ADD COLUMN IF NOT EXISTS "metaAppConfigId" uuid REFERENCES "meta_app_configurations" ("id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "social_provider_connections_meta_app_unique"
  ON "social_provider_connections" ("metaAppConfigId") WHERE "metaAppConfigId" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "social_webhook_events_raw" ADD COLUMN IF NOT EXISTS "metaAppConfigId" uuid;
