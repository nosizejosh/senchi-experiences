ALTER TABLE "booking_line" ADD COLUMN "partner_reason" text;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "partner_notified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "booking_line_supplier_idx" ON "booking_line" USING btree ("supplier_organization_id","on_date");--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_partner_reason_check" CHECK ("booking_line"."partner_reason" is null or "booking_line"."partner_reason" in ('full', 'closed', 'too_many', 'other'));