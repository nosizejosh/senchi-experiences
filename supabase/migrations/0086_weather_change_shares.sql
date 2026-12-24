ALTER TABLE "payment" ADD COLUMN "covers_rest" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD COLUMN "weather_change_id" uuid;--> statement-breakpoint
ALTER TABLE "weather_change" ADD COLUMN "parts" jsonb;--> statement-breakpoint
ALTER TABLE "weather_change" ADD COLUMN "backs" jsonb;