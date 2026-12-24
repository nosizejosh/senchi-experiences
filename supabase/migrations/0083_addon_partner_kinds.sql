-- #94, D173: give up rather than queue guest reads behind a lock on partner_profile
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "partner_profile" DROP CONSTRAINT "partner_profile_type_check";--> statement-breakpoint
ALTER TABLE "partner_profile" ADD CONSTRAINT "partner_profile_type_check" CHECK ("partner_profile"."partner_type" in ('cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'photographer', 'banner', 'food_trays', 'laundry', 'other'));