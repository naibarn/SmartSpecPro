CREATE TABLE "social_growth_companion_handoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"userId" integer NOT NULL,
	"pageId" integer NOT NULL,
	"productId" varchar(64),
	"keywordEvidenceIdsJson" jsonb NOT NULL,
	"idempotencyKey" varchar(160) NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"consumedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_growth_keyword_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"userId" integer NOT NULL,
	"pageId" integer,
	"productId" varchar(64),
	"keyword" varchar(160) NOT NULL,
	"sourceKind" varchar(32) NOT NULL,
	"provider" varchar(40),
	"locale" varchar(20),
	"evidenceRefJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"observedMetricsJson" jsonb,
	"confidence" numeric(5, 4),
	"modelKey" varchar(100),
	"idempotencyKey" varchar(160) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_keyword_evidence_kind_check" CHECK ("social_growth_keyword_evidence"."sourceKind" IN ('connector_observation', 'capture_observation', 'llm_hypothesis', 'user_entered', 'deterministic_suggestion')),
	CONSTRAINT "social_growth_keyword_hypothesis_has_no_observed_metrics" CHECK ("social_growth_keyword_evidence"."sourceKind" <> 'llm_hypothesis' OR "social_growth_keyword_evidence"."observedMetricsJson" IS NULL),
	CONSTRAINT "social_growth_keyword_confidence_bounds" CHECK ("social_growth_keyword_evidence"."confidence" IS NULL OR ("social_growth_keyword_evidence"."confidence" >= 0 AND "social_growth_keyword_evidence"."confidence" <= 1))
);
--> statement-breakpoint
CREATE TABLE "social_growth_product_controls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"productId" varchar(64) NOT NULL,
	"pageId" integer,
	"state" varchar(16) DEFAULT 'active' NOT NULL,
	"reason" varchar(500),
	"snoozedUntil" timestamp with time zone,
	"changedByUserId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_product_controls_state_check" CHECK ("social_growth_product_controls"."state" IN ('active', 'paused', 'excluded'))
);
--> statement-breakpoint
ALTER TABLE "social_growth_companion_handoffs" ADD CONSTRAINT "social_growth_companion_handoffs_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_companion_handoffs" ADD CONSTRAINT "social_growth_companion_handoffs_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_companion_handoffs" ADD CONSTRAINT "social_growth_companion_handoffs_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_companion_handoffs" ADD CONSTRAINT "social_growth_companion_handoffs_productId_marketplace_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."marketplace_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_keyword_evidence" ADD CONSTRAINT "social_growth_keyword_evidence_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_keyword_evidence" ADD CONSTRAINT "social_growth_keyword_evidence_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_keyword_evidence" ADD CONSTRAINT "social_growth_keyword_evidence_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_keyword_evidence" ADD CONSTRAINT "social_growth_keyword_evidence_productId_marketplace_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_product_controls" ADD CONSTRAINT "social_growth_product_controls_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_product_controls" ADD CONSTRAINT "social_growth_product_controls_productId_marketplace_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."marketplace_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_product_controls" ADD CONSTRAINT "social_growth_product_controls_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_product_controls" ADD CONSTRAINT "social_growth_product_controls_changedByUserId_users_id_fk" FOREIGN KEY ("changedByUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_companion_handoff_idempotency_uq" ON "social_growth_companion_handoffs" USING btree ("tenantId","userId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "social_growth_companion_handoffs_pending_idx" ON "social_growth_companion_handoffs" USING btree ("tenantId","userId","expiresAt","consumedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_keyword_evidence_idempotency_uq" ON "social_growth_keyword_evidence" USING btree ("tenantId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "social_growth_keyword_evidence_scope_idx" ON "social_growth_keyword_evidence" USING btree ("tenantId","pageId","productId","createdAt");--> statement-breakpoint
CREATE INDEX "social_growth_keyword_evidence_kind_idx" ON "social_growth_keyword_evidence" USING btree ("tenantId","sourceKind","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_product_controls_global_uq" ON "social_growth_product_controls" USING btree ("tenantId","productId") WHERE "social_growth_product_controls"."pageId" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_product_controls_page_uq" ON "social_growth_product_controls" USING btree ("tenantId","productId","pageId") WHERE "social_growth_product_controls"."pageId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "social_growth_product_controls_page_state_idx" ON "social_growth_product_controls" USING btree ("tenantId","pageId","state");