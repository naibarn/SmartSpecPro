CREATE TABLE "social_post_metric_observations" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"providerPostId" varchar(255),
	"providerVideoId" varchar(255),
	"sourceType" varchar(32) NOT NULL,
	"captureKind" varchar(32) NOT NULL,
	"ageCheckpoint" varchar(8),
	"postAgeSeconds" integer,
	"capturedAt" timestamp with time zone,
	"importedAt" timestamp with time zone,
	"sourceTimezone" varchar(80),
	"sourceFileDigest" varchar(64),
	"sourceFileName" varchar(255),
	"sourceRowNumber" integer,
	"sourceDefinition" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rawSourceValues" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_post_metric_observations" ADD CONSTRAINT "social_post_metric_observations_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_metric_observations" ADD CONSTRAINT "social_post_metric_observations_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_post_metric_observations_import_row_uq" ON "social_post_metric_observations" USING btree ("tenantId","pageId","sourceFileDigest","sourceRowNumber") WHERE "social_post_metric_observations"."sourceFileDigest" IS NOT NULL AND "social_post_metric_observations"."sourceRowNumber" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "social_post_metric_observations_tenant_page_post_capture_idx" ON "social_post_metric_observations" USING btree ("tenantId","pageId","providerPostId","capturedAt");--> statement-breakpoint
CREATE INDEX "social_post_metric_observations_tenant_page_source_capture_idx" ON "social_post_metric_observations" USING btree ("tenantId","pageId","sourceType","captureKind","capturedAt");