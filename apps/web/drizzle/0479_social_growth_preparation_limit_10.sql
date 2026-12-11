ALTER TABLE "social_growth_automation_settings"
  DROP CONSTRAINT "social_growth_automation_settings_preparation_limit_check";
--> statement-breakpoint
ALTER TABLE "social_growth_automation_settings"
  ADD CONSTRAINT "social_growth_automation_settings_preparation_limit_check"
  CHECK ("maxPreparationsPerDay" BETWEEN 0 AND 10);
