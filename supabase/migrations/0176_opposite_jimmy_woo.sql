ALTER TABLE "interest_signup" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "offers_agreed" boolean;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "offers_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "offers_wording" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "offers_version" text;--> statement-breakpoint
CREATE INDEX "booking_offers_idx" ON "booking" USING btree ("contact_phone","offers_at") WHERE "booking"."offers_agreed" is not null;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_offers_check" CHECK (("booking"."offers_agreed" is null) = ("booking"."offers_at" is null) and ("booking"."offers_agreed" is not true or ("booking"."offers_wording" is not null and "booking"."offers_version" is not null)));