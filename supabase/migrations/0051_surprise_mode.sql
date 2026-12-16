ALTER TABLE "booking" ADD COLUMN "group_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise" jsonb;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise_code" text;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "surprise_phone_key" text;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_group_plan_id_group_plan_id_fk" FOREIGN KEY ("group_plan_id") REFERENCES "public"."group_plan"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_group_plan_idx" ON "booking" USING btree ("group_plan_id") WHERE "booking"."group_plan_id" is not null;--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_surprise_code_unique" UNIQUE("surprise_code");--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_surprise_code_check" CHECK (("group_plan"."surprise" is null) = ("group_plan"."surprise_code" is null));