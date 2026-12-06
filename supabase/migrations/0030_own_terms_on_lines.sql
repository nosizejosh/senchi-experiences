ALTER TABLE "booking" DROP CONSTRAINT "booking_cancel_reason_check";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "refund_tiers" jsonb;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_cancel_reason_check" CHECK ("booking"."cancel_reason" is null or "booking"."cancel_reason" in ('partner_declined', 'partner_timeout', 'guest', 'full_refund'));