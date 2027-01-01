ALTER TABLE "org_application" ADD COLUMN "home_area" text;--> statement-breakpoint
ALTER TABLE "org_application" ADD COLUMN "reach" text;--> statement-breakpoint
ALTER TABLE "org_application" ADD CONSTRAINT "org_application_reach_check" CHECK ("org_application"."reach" is null or "org_application"."reach" in ('town', 'region', 'anywhere'));