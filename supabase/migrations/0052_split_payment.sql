ALTER TABLE "booking" ADD COLUMN "group_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "split" text;--> statement-breakpoint
ALTER TABLE "booking_payer" ADD COLUMN "group_member_id" uuid;--> statement-breakpoint
ALTER TABLE "booking_payer" ADD COLUMN "status" text DEFAULT 'due' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_group_plan_id_group_plan_id_fk" FOREIGN KEY ("group_plan_id") REFERENCES "public"."group_plan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payer" ADD CONSTRAINT "booking_payer_group_member_id_group_member_id_fk" FOREIGN KEY ("group_member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_group_plan_idx" ON "booking" USING btree ("group_plan_id") WHERE "booking"."group_plan_id" is not null;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_split_check" CHECK ("booking"."split" is null or "booking"."split" in ('equal', 'choices', 'custom'));--> statement-breakpoint
ALTER TABLE "booking_payer" ADD CONSTRAINT "booking_payer_status_check" CHECK ("booking_payer"."status" in ('due', 'covered', 'dropped') and ("booking_payer"."status" = 'due' or "booking_payer"."number" > 1));