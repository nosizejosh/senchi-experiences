ALTER TABLE "interest_signup" DROP CONSTRAINT "interest_signup_contact_check";--> statement-breakpoint
ALTER TABLE "booking" DROP CONSTRAINT "booking_contact_check";--> statement-breakpoint
ALTER TABLE "interest_signup" ADD COLUMN "forgotten_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "forgotten_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "interest_signup" ADD CONSTRAINT "interest_signup_contact_check" CHECK ("interest_signup"."phone" is not null or "interest_signup"."email" is not null or "interest_signup"."forgotten_at" is not null);--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_contact_check" CHECK ("booking"."contact_phone" is not null or "booking"."contact_email" is not null or "booking"."forgotten_at" is not null);