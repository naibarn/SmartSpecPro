CREATE TABLE IF NOT EXISTS "social_page_analytics_daily" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenantId" varchar(36) NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "pageId" integer NOT NULL REFERENCES "social_pages"("id") ON DELETE CASCADE,
  "metricDate" date NOT NULL,
  "views" bigint,
  "likes" bigint,
  "engagements" bigint,
  "follows" bigint,
  "rawMetrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "capturedAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "social_page_analytics_daily_page_date_unique"
  ON "social_page_analytics_daily" ("pageId", "metricDate");
CREATE INDEX IF NOT EXISTS "social_page_analytics_daily_tenant_page_date_idx"
  ON "social_page_analytics_daily" ("tenantId", "pageId", "metricDate");

CREATE TABLE IF NOT EXISTS "social_post_analytics_snapshots" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenantId" varchar(36) NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "pageId" integer NOT NULL REFERENCES "social_pages"("id") ON DELETE CASCADE,
  "providerPostId" varchar(255) NOT NULL,
  "snapshotDate" date NOT NULL,
  "publishedAt" timestamp with time zone,
  "contentText" text,
  "permalinkUrl" text,
  "mediaType" varchar(40) DEFAULT 'unknown' NOT NULL,
  "views" bigint,
  "likes" bigint,
  "comments" bigint,
  "shares" bigint,
  "rawMetrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "capturedAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "social_post_analytics_snapshots_page_post_date_unique"
  ON "social_post_analytics_snapshots" ("pageId", "providerPostId", "snapshotDate");
CREATE INDEX IF NOT EXISTS "social_post_analytics_snapshots_tenant_page_published_idx"
  ON "social_post_analytics_snapshots" ("tenantId", "pageId", "publishedAt");
CREATE INDEX IF NOT EXISTS "social_post_analytics_snapshots_page_date_idx"
  ON "social_post_analytics_snapshots" ("pageId", "snapshotDate");
