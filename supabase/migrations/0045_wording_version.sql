ALTER TABLE "interest_signup" ADD COLUMN "consent_wording" text;--> statement-breakpoint
ALTER TABLE "interest_signup" ADD COLUMN "consent_version" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "terms_version" text;