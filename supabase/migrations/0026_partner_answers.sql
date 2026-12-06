ALTER TABLE "booking" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "asked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "partner_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "answered_by" uuid;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "decline_reason" text;--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_answered_by_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_line_partner_due_idx" ON "booking_line" USING btree ("partner_due_at") WHERE "booking_line"."status" = 'requested';--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_cancel_reason_check" CHECK ("booking"."cancel_reason" is null or "booking"."cancel_reason" in ('partner_declined', 'partner_timeout'));--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_decline_reason_check" CHECK ("booking_line"."decline_reason" is null or "booking_line"."decline_reason" in ('partner', 'timeout'));--> statement-breakpoint
-- Lines already waiting for a partner were asked
UPDATE "booking_line" SET "asked" = true WHERE "status" = 'requested';
