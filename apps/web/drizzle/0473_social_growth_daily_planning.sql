CREATE TABLE "social_growth_daily_action_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"actionId" uuid NOT NULL,
	"actorUserId" integer,
	"actorType" varchar(16) DEFAULT 'user' NOT NULL,
	"eventType" varchar(40) NOT NULL,
	"fromState" varchar(32),
	"toState" varchar(32) NOT NULL,
	"reason" varchar(500),
	"idempotencyKey" varchar(160) NOT NULL,
	"payloadJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_daily_action_events_actor_check" CHECK ("social_growth_daily_action_events"."actorType" IN ('user', 'system', 'automation'))
);
--> statement-breakpoint
CREATE TABLE "social_growth_daily_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"planId" uuid NOT NULL,
	"localDate" date NOT NULL,
	"actionKey" varchar(64) NOT NULL,
	"actionType" varchar(40) NOT NULL,
	"state" varchar(32) DEFAULT 'recommended' NOT NULL,
	"productId" varchar(64),
	"recommendedContentJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"evidenceJson" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sourceRefsJson" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" varchar(12) DEFAULT 'low' NOT NULL,
	"estimatedCost" numeric(12, 6),
	"estimatedCostCurrency" varchar(8),
	"estimatedCostAvailability" varchar(12) DEFAULT 'unknown' NOT NULL,
	"reason" varchar(500),
	"snoozedUntil" timestamp with time zone,
	"changedByUserId" integer,
	"acceptedAt" timestamp with time zone,
	"completedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_daily_actions_type_check" CHECK ("social_growth_daily_actions"."actionType" IN ('create_content', 'continue_existing_work')),
	CONSTRAINT "social_growth_daily_actions_state_check" CHECK ("social_growth_daily_actions"."state" IN ('recommended', 'accepted', 'overridden', 'skipped', 'snoozed', 'continue_existing_work', 'completed')),
	CONSTRAINT "social_growth_daily_actions_cost_availability_check" CHECK ("social_growth_daily_actions"."estimatedCostAvailability" IN ('known', 'unknown')),
	CONSTRAINT "social_growth_daily_actions_cost_unknown_check" CHECK ("social_growth_daily_actions"."estimatedCostAvailability" <> 'unknown' OR "social_growth_daily_actions"."estimatedCost" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "social_growth_daily_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"requestedByUserId" integer NOT NULL,
	"startDate" date NOT NULL,
	"horizonDays" integer DEFAULT 3 NOT NULL,
	"timezone" varchar(64) NOT NULL,
	"timezoneSource" varchar(24) NOT NULL,
	"sourceFreshnessJson" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sourceDigest" varchar(64) NOT NULL,
	"requestId" varchar(36) NOT NULL,
	"generatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_daily_plans_horizon_check" CHECK ("social_growth_daily_plans"."horizonDays" BETWEEN 1 AND 3),
	CONSTRAINT "social_growth_daily_plans_timezone_source_check" CHECK ("social_growth_daily_plans"."timezoneSource" IN ('page_metadata', 'default'))
);
--> statement-breakpoint
ALTER TABLE "social_growth_daily_action_events" ADD CONSTRAINT "social_growth_daily_action_events_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_action_events" ADD CONSTRAINT "social_growth_daily_action_events_actionId_social_growth_daily_actions_id_fk" FOREIGN KEY ("actionId") REFERENCES "public"."social_growth_daily_actions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_action_events" ADD CONSTRAINT "social_growth_daily_action_events_actorUserId_users_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_actions" ADD CONSTRAINT "social_growth_daily_actions_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_actions" ADD CONSTRAINT "social_growth_daily_actions_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_actions" ADD CONSTRAINT "social_growth_daily_actions_planId_social_growth_daily_plans_id_fk" FOREIGN KEY ("planId") REFERENCES "public"."social_growth_daily_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_actions" ADD CONSTRAINT "social_growth_daily_actions_productId_marketplace_products_id_fk" FOREIGN KEY ("productId") REFERENCES "public"."marketplace_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_actions" ADD CONSTRAINT "social_growth_daily_actions_changedByUserId_users_id_fk" FOREIGN KEY ("changedByUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_plans" ADD CONSTRAINT "social_growth_daily_plans_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_plans" ADD CONSTRAINT "social_growth_daily_plans_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_daily_plans" ADD CONSTRAINT "social_growth_daily_plans_requestedByUserId_users_id_fk" FOREIGN KEY ("requestedByUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_daily_action_events_idempotency_uq" ON "social_growth_daily_action_events" USING btree ("tenantId","actionId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "social_growth_daily_action_events_action_created_idx" ON "social_growth_daily_action_events" USING btree ("tenantId","actionId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_daily_actions_identity_uq" ON "social_growth_daily_actions" USING btree ("tenantId","pageId","localDate","actionKey");--> statement-breakpoint
CREATE INDEX "social_growth_daily_actions_plan_state_idx" ON "social_growth_daily_actions" USING btree ("tenantId","planId","state","localDate");--> statement-breakpoint
CREATE INDEX "social_growth_daily_actions_page_state_idx" ON "social_growth_daily_actions" USING btree ("tenantId","pageId","state","localDate");--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_daily_plans_request_uq" ON "social_growth_daily_plans" USING btree ("tenantId","pageId","requestedByUserId","requestId");--> statement-breakpoint
CREATE INDEX "social_growth_daily_plans_page_start_idx" ON "social_growth_daily_plans" USING btree ("tenantId","pageId","startDate","generatedAt");
