ALTER TABLE "product" ADD COLUMN "airport_pickup" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "bags_per_car" smallint;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "child_seats" smallint;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "pickup_wait_minutes" smallint;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "arrival" jsonb;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_airport_pickup_check" CHECK ((not "product"."airport_pickup" or ("product"."kind" = 'transfer' and "product"."price_basis" = 'car')) and ("product"."bags_per_car" is null or "product"."bags_per_car" between 1 and 20) and ("product"."child_seats" is null or "product"."child_seats" between 0 and 20) and ("product"."pickup_wait_minutes" is null or "product"."pickup_wait_minutes" between 0 and 180));