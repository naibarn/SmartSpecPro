CREATE TABLE "social_page_dna_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"version" integer NOT NULL,
	"sourceDigest" varchar(64) NOT NULL,
	"sourceWindowStart" date,
	"sourceWindowEnd" date,
	"observedJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hypothesesJson" jsonb,
	"hypothesisStatus" varchar(32) DEFAULT 'not_requested' NOT NULL,
	"userOverridesJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"confidence" varchar(16) DEFAULT 'low' NOT NULL,
	"evidenceJson" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"algorithmVersion" varchar(32) DEFAULT 'page-dna-v1' NOT NULL,
	"createdByUserId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_page_growth_strategies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"version" integer NOT NULL,
	"basedOnDnaVersion" integer,
	"strategyJson" jsonb NOT NULL,
	"origin" varchar(24) DEFAULT 'user_edited' NOT NULL,
	"isCurrent" boolean DEFAULT true NOT NULL,
	"createdByUserId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_page_dna_snapshots" ADD CONSTRAINT "social_page_dna_snapshots_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_page_dna_snapshots" ADD CONSTRAINT "social_page_dna_snapshots_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_page_dna_snapshots" ADD CONSTRAINT "social_page_dna_snapshots_createdByUserId_users_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_page_growth_strategies" ADD CONSTRAINT "social_page_growth_strategies_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_page_growth_strategies" ADD CONSTRAINT "social_page_growth_strategies_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "social_page_growth_strategies" ADD CONSTRAINT "social_page_growth_strategies_createdByUserId_users_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "social_page_dna_snapshots_tenant_page_version_uq" ON "social_page_dna_snapshots" USING btree ("tenantId","pageId","version");
--> statement-breakpoint
CREATE UNIQUE INDEX "social_page_dna_snapshots_source_digest_uq" ON "social_page_dna_snapshots" USING btree ("tenantId","pageId","sourceDigest");
--> statement-breakpoint
CREATE INDEX "social_page_dna_snapshots_tenant_page_created_idx" ON "social_page_dna_snapshots" USING btree ("tenantId","pageId","createdAt");
--> statement-breakpoint
CREATE UNIQUE INDEX "social_page_growth_strategies_tenant_page_version_uq" ON "social_page_growth_strategies" USING btree ("tenantId","pageId","version");
--> statement-breakpoint
CREATE UNIQUE INDEX "social_page_growth_strategies_current_uq" ON "social_page_growth_strategies" USING btree ("tenantId","pageId") WHERE "social_page_growth_strategies"."isCurrent" = true;
--> statement-breakpoint
CREATE INDEX "social_page_growth_strategies_tenant_page_current_idx" ON "social_page_growth_strategies" USING btree ("tenantId","pageId","isCurrent");
