CREATE TABLE "base_place" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"town" text,
	"district" text,
	"region" text,
	"confidence" real NOT NULL,
	"verification" text NOT NULL,
	"source" text DEFAULT 'placesgh' NOT NULL,
	"licence" text DEFAULT 'ODbL-1.0' NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"gone_at" timestamp with time zone,
	CONSTRAINT "base_place_id_check" CHECK ("base_place"."id" ~ '^gh_pl_[0-9a-z]{12}$'),
	CONSTRAINT "base_place_pin_check" CHECK ("base_place"."lat" between -90 and 90 and "base_place"."lng" between -180 and 180)
);
--> statement-breakpoint
CREATE TABLE "base_read" (
	"id" uuid PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_by" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"places" integer DEFAULT 0 NOT NULL,
	"towns" integer DEFAULT 0 NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"changed" integer DEFAULT 0 NOT NULL,
	"gone" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"reason" text,
	CONSTRAINT "base_read_status_check" CHECK ("base_read"."status" in ('running', 'done', 'failed', 'stopped', 'removed') and ("base_read"."status" = 'running') = ("base_read"."ended_at" is null) and ("base_read"."status" = 'failed') = ("base_read"."reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "base_skip" (
	"base_place_id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "base_town" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"town" text,
	"district" text,
	"region" text,
	"population" integer,
	"source" text DEFAULT 'placesgh' NOT NULL,
	"licence" text DEFAULT 'ODbL-1.0' NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"gone_at" timestamp with time zone,
	CONSTRAINT "base_town_id_check" CHECK ("base_town"."id" ~ '^gh_lc_[0-9a-z]{12}$'),
	CONSTRAINT "base_town_pin_check" CHECK ("base_town"."lat" between -90 and 90 and "base_town"."lng" between -180 and 180)
);
--> statement-breakpoint
ALTER TABLE "field_prospect" ADD COLUMN "base_place_id" text;--> statement-breakpoint
ALTER TABLE "base_read" ADD CONSTRAINT "base_read_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "base_place_kind_idx" ON "base_place" USING btree ("kind","lat","lng");--> statement-breakpoint
CREATE UNIQUE INDEX "base_read_running_idx" ON "base_read" USING btree ("status") WHERE "base_read"."status" = 'running';--> statement-breakpoint
CREATE INDEX "base_read_started_idx" ON "base_read" USING btree ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "field_prospect_base_place_idx" ON "field_prospect" USING btree ("base_place_id","organization_id");--> statement-breakpoint
-- #1306, D482: a copy of open data about places, with no organisation or person in it, so RLS is on with no policy: only the server reads and writes them
ALTER TABLE "base_place" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "base_town" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "base_read" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "base_skip" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "base_place", "base_town", "base_read", "base_skip" TO postgres;--> statement-breakpoint
-- D483: a ninth kind. Left alone where somebody has added one with that key or name already
INSERT INTO "atlas_category" ("key", "name", "position") VALUES ('stay', 'Places to stay', 9) ON CONFLICT DO NOTHING;
