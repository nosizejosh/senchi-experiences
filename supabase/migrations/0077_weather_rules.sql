ALTER TABLE "payment" ADD COLUMN "refund_held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "weather_change" ADD COLUMN "rules" jsonb;