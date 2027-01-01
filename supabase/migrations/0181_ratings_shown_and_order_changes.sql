ALTER TABLE "stay_order_item" ADD COLUMN "tell_partner" text;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD COLUMN "tell_host" text;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD COLUMN "changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD COLUMN "told_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trip_rating" ADD COLUMN "shown_stars" smallint;--> statement-breakpoint
CREATE INDEX "stay_order_item_tell_idx" ON "stay_order_item" USING btree ("changed_at") WHERE "stay_order_item"."tell_partner" is not null or "stay_order_item"."tell_host" is not null;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_tell_check" CHECK (coalesce("stay_order_item"."tell_partner" in ('moved', 'stay_moved', 'off'), true) and coalesce("stay_order_item"."tell_host" in ('moved', 'cancelled', 'stay_moved'), true) and (("stay_order_item"."tell_partner" is null and "stay_order_item"."tell_host" is null) or ("stay_order_item"."changed_at" is not null and "stay_order_item"."told_for" is not null)));--> statement-breakpoint
ALTER TABLE "trip_rating" ADD CONSTRAINT "trip_rating_shown_stars_check" CHECK ("trip_rating"."shown_stars" between 1 and 5);--> statement-breakpoint
-- What guests see today stays as it is (#1202): every rating of a product whose figures already show is in them
UPDATE "trip_rating" SET "shown_stars" = "stars" WHERE "product_id" IN (
  SELECT "product_id" FROM "trip_rating" WHERE "left_out_at" IS NULL GROUP BY "product_id"
  HAVING count(*) >= coalesce((SELECT ("value"->>'minRatings')::int FROM "platform_setting" WHERE "key" = 'rules.ratings'), 5)
);
