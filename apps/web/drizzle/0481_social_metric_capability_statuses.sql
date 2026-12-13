CREATE TABLE "social_metric_capability_statuses" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"apiVersion" varchar(16) NOT NULL,
	"endpoint" varchar(80) NOT NULL,
	"metricName" varchar(120) NOT NULL,
	"status" varchar(32) NOT NULL,
	"documentationStatus" varchar(32) NOT NULL,
	"documentationSource" varchar(400),
	"documentationCheckedAt" date,
	"definition" text,
	"unit" varchar(64),
	"period" varchar(32),
	"supportedContentTypes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"supportedBreakdowns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requiredPermissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requiredPageTasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lastAttemptedAt" timestamp with time zone,
	"lastSuccessfulAt" timestamp with time zone,
	"errorCode" varchar(80),
	"sampleCount" integer,
	"attemptCount" integer,
	"eligibleCount" integer,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_post_analytics_snapshots" ADD COLUMN "providerVideoId" varchar(255);
--> statement-breakpoint
ALTER TABLE "social_post_analytics_snapshots" ADD COLUMN "metricStatuses" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "social_metric_capability_statuses" ADD CONSTRAINT "social_metric_capability_statuses_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_metric_capability_statuses" ADD CONSTRAINT "social_metric_capability_statuses_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "social_metric_capability_page_version_endpoint_metric_uq" ON "social_metric_capability_statuses" USING btree ("tenantId","pageId","apiVersion","endpoint","metricName");
--> statement-breakpoint
CREATE INDEX "social_metric_capability_tenant_page_idx" ON "social_metric_capability_statuses" USING btree ("tenantId","pageId");
