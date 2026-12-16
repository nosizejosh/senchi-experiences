ALTER TABLE "booking" ADD COLUMN "surprise" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise" jsonb;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise_code" text;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise_phone_key" text;--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_surprise_code_unique" UNIQUE("surprise_code");--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_surprise_code_check" CHECK (("group_plan"."surprise" is null) = ("group_plan"."surprise_code" is null));