CREATE TABLE "social_growth_tracked_product_keywords" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"userId" integer NOT NULL,
	"pageId" integer NOT NULL,
	"productId" varchar(64) NOT NULL,
	"keyword" varchar(160) NOT NULL,
	"normalizedKeyword" varchar(160) NOT NULL,
	"kind" varchar(16) NOT NULL,
	"source" varchar(24) DEFAULT 'user_entered' NOT NULL,
	"sourceEvidenceId" uuid,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_tracked_product_keywords_kind_check" CHECK ("social_growth_tracked_product_keywords"."kind" IN ('keyword', 'hashtag')),
	CONSTRAINT "social_growth_tracked_product_keywords_source_check" CHECK ("social_growth_tracked_product_keywords"."source" IN ('user_entered', 'selected_evidence')),
	CONSTRAINT "social_growth_tracked_product_keywords_status_check" CHECK ("social_growth_tracked_product_keywords"."status" IN ('active', 'paused'))
);
--> statement-breakpoint
ALTER TABLE "social_growth_tracked_product_keywords" ADD CONSTRAINT "social_growth_tracked_product_keywords_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_tracked_product_keywords" ADD CONSTRAINT "social_growth_tracked_product_keywords_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_tracked_product_keywords" ADD CONSTRAINT "social_growth_tracked_product_keywords_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_tracked_product_keywords" ADD CONSTRAINT "social_growth_tracked_product_keywords_productId_marketplace_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_tracked_product_keywords" ADD CONSTRAINT "social_growth_tracked_product_keywords_sourceEvidenceId_social_growth_keyword_evidence_id_fk" FOREIGN KEY ("sourceEvidenceId") REFERENCES "public"."social_growth_keyword_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_tracked_product_keywords_scope_uq" ON "social_growth_tracked_product_keywords" USING btree ("tenantId","pageId","productId","kind","normalizedKeyword");--> statement-breakpoint
CREATE INDEX "social_growth_tracked_product_keywords_status_idx" ON "social_growth_tracked_product_keywords" USING btree ("tenantId","pageId","productId","status");