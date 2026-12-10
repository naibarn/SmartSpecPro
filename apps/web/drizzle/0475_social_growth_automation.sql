CREATE TABLE "social_growth_automation_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenantId" varchar(36) NOT NULL,
	"pageId" integer NOT NULL,
	"configuredByUserId" integer NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"prepareContent" boolean DEFAULT false NOT NULL,
	"maxPreparationsPerDay" integer DEFAULT 0 NOT NULL,
	"maxEstimatedCreditsPerDay" integer DEFAULT 0 NOT NULL,
	"timezone" varchar(64) DEFAULT 'Asia/Bangkok' NOT NULL,
	"dailyBudgetLocalDate" date,
	"dailyPreparationCount" integer DEFAULT 0 NOT NULL,
	"dailyEstimatedCreditsUsed" integer DEFAULT 0 NOT NULL,
	"lastOutcome" varchar(16) DEFAULT 'idle' NOT NULL,
	"lastOutcomeCode" varchar(80),
	"lastOutcomeAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_growth_automation_settings_outcome_check" CHECK ("social_growth_automation_settings"."lastOutcome" IN ('idle', 'queued', 'prepared', 'skipped', 'attention')),
	CONSTRAINT "social_growth_automation_settings_preparation_limit_check" CHECK ("social_growth_automation_settings"."maxPreparationsPerDay" BETWEEN 0 AND 5),
	CONSTRAINT "social_growth_automation_settings_credit_budget_check" CHECK ("social_growth_automation_settings"."maxEstimatedCreditsPerDay" BETWEEN 0 AND 10000),
	CONSTRAINT "social_growth_automation_settings_counters_check" CHECK ("social_growth_automation_settings"."dailyPreparationCount" >= 0 AND "social_growth_automation_settings"."dailyEstimatedCreditsUsed" >= 0),
	CONSTRAINT "social_growth_automation_settings_enabled_budget_check" CHECK (NOT "social_growth_automation_settings"."enabled" OR ("social_growth_automation_settings"."prepareContent" AND "social_growth_automation_settings"."maxPreparationsPerDay" > 0 AND "social_growth_automation_settings"."maxEstimatedCreditsPerDay" > 0))
);
--> statement-breakpoint
ALTER TABLE "social_growth_automation_settings" ADD CONSTRAINT "social_growth_automation_settings_tenantId_tenants_id_fk" FOREIGN KEY ("tenantId") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_automation_settings" ADD CONSTRAINT "social_growth_automation_settings_pageId_social_pages_id_fk" FOREIGN KEY ("pageId") REFERENCES "public"."social_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_growth_automation_settings" ADD CONSTRAINT "social_growth_automation_settings_configuredByUserId_users_id_fk" FOREIGN KEY ("configuredByUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_growth_automation_settings_tenant_page_uq" ON "social_growth_automation_settings" USING btree ("tenantId","pageId");--> statement-breakpoint
CREATE INDEX "social_growth_automation_settings_due_idx" ON "social_growth_automation_settings" USING btree ("enabled","updatedAt");