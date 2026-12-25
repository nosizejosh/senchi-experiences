ALTER TABLE "message_log" ALTER COLUMN "booking_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "message_log" ALTER COLUMN "audience" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "theme" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_about_check" CHECK (("message_log"."booking_id" is null) = ("message_log"."audience" is null));