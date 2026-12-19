CREATE TABLE IF NOT EXISTS "marketplace_product_videos" (
  "id" varchar(64) PRIMARY KEY NOT NULL,
  "productId" varchar(64) NOT NULL REFERENCES "marketplace_products"("id") ON DELETE CASCADE,
  "userId" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tenantId" varchar(36) REFERENCES "tenants"("id") ON DELETE SET NULL,
  "storageKey" text NOT NULL,
  "fileName" varchar(255) NOT NULL,
  "durationMs" integer NOT NULL,
  "sizeBytes" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "marketplace_product_videos_duration_bounds" CHECK ("durationMs" > 0 AND "durationMs" <= 30000),
  CONSTRAINT "marketplace_product_videos_size_positive" CHECK ("sizeBytes" > 0)
);

CREATE INDEX IF NOT EXISTS "idx_marketplace_product_videos_product_user"
  ON "marketplace_product_videos" ("productId", "userId", "createdAt");
