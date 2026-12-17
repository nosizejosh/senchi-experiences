ALTER TABLE "product" ADD COLUMN "lat" double precision;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "lng" double precision;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "outdoors" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "weather_rain_mm" real;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "weather_wind_kmh" integer;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "weather" jsonb;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "weather_told" jsonb;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "weather_kept_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "move_to" text;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "move_asked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "move_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "move_answer" text;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "move_answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_place_check" CHECK (("product"."lat" is null) = ("product"."lng" is null) and ("product"."lat" is null or ("product"."lat" between -90 and 90 and "product"."lng" between -180 and 180)));--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_weather_check" CHECK (("product"."weather_rain_mm" is null or "product"."weather_rain_mm" > 0) and ("product"."weather_wind_kmh" is null or "product"."weather_wind_kmh" > 0));--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_move_check" CHECK (("booking_line"."move_to" is null or "booking_line"."move_to" ~ '^[0-2][0-9]:[0-5][0-9]$') and ("booking_line"."move_answer" is null or "booking_line"."move_answer" in ('yes', 'no')));