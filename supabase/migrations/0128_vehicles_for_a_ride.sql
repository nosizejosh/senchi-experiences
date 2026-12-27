-- The same ride in several vehicles (#1012, D419): what a car transfer is, and the ride it is one choice for

ALTER TABLE "product" ADD COLUMN "vehicle" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "ride" text;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_ride_check" CHECK (("product"."vehicle" is null or ("product"."vehicle" in ('car', 'big_car', 'minibus', 'bus') and "product"."kind" = 'transfer' and "product"."price_basis" = 'car')) and ("product"."ride" is null or ("product"."kind" = 'transfer' and "product"."price_basis" = 'car' and "product"."max_guests" is not null and char_length("product"."ride") between 2 and 60)));