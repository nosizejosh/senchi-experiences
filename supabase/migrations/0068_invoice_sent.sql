ALTER TABLE "invoice" ADD COLUMN "last_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "sent_count" integer DEFAULT 0 NOT NULL;