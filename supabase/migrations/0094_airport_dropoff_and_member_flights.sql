ALTER TABLE "product" ADD COLUMN "airport_dropoff" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "dropoff_lead_minutes" smallint;--> statement-breakpoint
ALTER TABLE "group_member" ADD COLUMN "flights" jsonb;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_airport_dropoff_check" CHECK ((not "product"."airport_dropoff" or ("product"."kind" = 'transfer' and "product"."price_basis" = 'car' and not "product"."airport_pickup")) and ("product"."dropoff_lead_minutes" is null or "product"."dropoff_lead_minutes" between 60 and 360));