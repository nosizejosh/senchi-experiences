ALTER TABLE "product" ADD COLUMN "min_nights" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD COLUMN "min_nights" smallint;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_min_nights_check" CHECK ("product"."min_nights" between 1 and 30);--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_min_nights_check" CHECK ("schedule_rule"."min_nights" is null or "schedule_rule"."min_nights" between 1 and 30);