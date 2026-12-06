ALTER TABLE "booking" ALTER COLUMN "terms_accepted_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "agent_name" text;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_terms_check" CHECK ("booking"."terms_accepted_at" is not null or "booking"."created_via" = 'agent');