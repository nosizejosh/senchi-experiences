CREATE TABLE "place_answer" (
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"answer" jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "place_answer_pk" PRIMARY KEY("provider","kind","key"),
	CONSTRAINT "place_answer_check" CHECK ("place_answer"."provider" in ('osm', 'mapbox', 'google') and "place_answer"."kind" in ('suggest', 'locate', 'reverse') and "place_answer"."key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "place_use" (
	"month" date NOT NULL,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "place_use_pk" PRIMARY KEY("month","provider","kind"),
	CONSTRAINT "place_use_check" CHECK ("place_use"."provider" in ('osm', 'mapbox', 'google') and "place_use"."kind" in ('suggest', 'locate', 'reverse', 'roads') and "place_use"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "road_time" (
	"provider" text NOT NULL,
	"from_point" text NOT NULL,
	"to_point" text NOT NULL,
	"minutes" integer NOT NULL,
	"km" real NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "road_time_pk" PRIMARY KEY("provider","from_point","to_point"),
	CONSTRAINT "road_time_check" CHECK ("road_time"."provider" in ('osm', 'mapbox', 'google') and "road_time"."minutes" >= 0 and "road_time"."km" >= 0)
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "place_town" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "place_region" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "place_country" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "place_label" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_lat" double precision;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_lng" double precision;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_town" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_region" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_country" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "place_label" text;--> statement-breakpoint
CREATE INDEX "place_answer_expires_idx" ON "place_answer" USING btree ("expires_at") WHERE "place_answer"."expires_at" is not null;--> statement-breakpoint
CREATE INDEX "road_time_expires_idx" ON "road_time" USING btree ("expires_at") WHERE "road_time"."expires_at" is not null;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_place_words_check" CHECK (char_length("product"."place_town") between 1 and 80 and char_length("product"."place_region") between 1 and 80 and char_length("product"."place_label") between 1 and 120 and "product"."place_country" ~ '^[A-Z]{2}$');--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_place_check" CHECK (("organization"."place_lat" is null) = ("organization"."place_lng" is null) and ("organization"."place_lat" is null or ("organization"."place_lat" between -90 and 90 and "organization"."place_lng" between -180 and 180)));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_place_words_check" CHECK (char_length("organization"."place_town") between 1 and 80 and char_length("organization"."place_region") between 1 and 80 and char_length("organization"."place_label") between 1 and 120 and "organization"."place_country" ~ '^[A-Z]{2}$');--> statement-breakpoint
-- #1270, D467: what map companies answered and how often they were asked, with no organisation or guest in it, so RLS is on with no policy: only the server reads and writes them
ALTER TABLE "place_answer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "road_time" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "place_use" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "place_answer", "road_time", "place_use" TO postgres;
