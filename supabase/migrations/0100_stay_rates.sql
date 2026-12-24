ALTER TABLE "product" ADD COLUMN "weekend_rate_pesewas" integer;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "weekend_guest_price_pesewas" integer;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "peak_rate_pesewas" integer;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "peak_guest_price_pesewas" integer;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "weekend_nights" smallint[] DEFAULT '{5,6}'::smallint[] NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "peak_dates" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "peak_min_nights" smallint;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "night_rates" jsonb;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "net_pesewas" integer;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_stay_rates_check" CHECK (("product"."weekend_rate_pesewas" is null) = ("product"."weekend_guest_price_pesewas" is null) and ("product"."peak_rate_pesewas" is null) = ("product"."peak_guest_price_pesewas" is null)
    and ("product"."price_basis" = 'night' or ("product"."weekend_rate_pesewas" is null and "product"."peak_rate_pesewas" is null and "product"."peak_min_nights" is null))
    and ("product"."weekend_guest_price_pesewas" is null or ("product"."guest_price_pesewas" is not null and "product"."weekend_rate_pesewas" >= 0 and "product"."weekend_guest_price_pesewas" >= "product"."guest_price_pesewas"))
    and ("product"."peak_guest_price_pesewas" is null or ("product"."guest_price_pesewas" is not null and "product"."peak_rate_pesewas" >= 0 and "product"."peak_guest_price_pesewas" >= "product"."guest_price_pesewas"))
    and ("product"."peak_min_nights" is null or "product"."peak_min_nights" between 1 and 30));--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_weekend_nights_check" CHECK (cardinality("product"."weekend_nights") between 1 and 6 and "product"."weekend_nights" <@ array[0,1,2,3,4,5,6]::smallint[]);--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_nights_net_check" CHECK ("booking_line"."net_pesewas" is null or ("booking_line"."net_pesewas" >= 0 and "booking_line"."unit_net_pesewas" is not null));