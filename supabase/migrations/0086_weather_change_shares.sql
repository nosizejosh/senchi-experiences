ALTER TABLE "payment_refund" ADD COLUMN "weather_change_id" uuid;--> statement-breakpoint
ALTER TABLE "weather_change" ADD COLUMN "parts" jsonb;--> statement-breakpoint
ALTER TABLE "weather_change" ADD COLUMN "backs" jsonb;