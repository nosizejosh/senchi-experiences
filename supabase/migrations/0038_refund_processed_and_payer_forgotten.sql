ALTER TABLE "booking_payer" ADD COLUMN "forgotten_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD COLUMN "processed_at" timestamp with time zone;