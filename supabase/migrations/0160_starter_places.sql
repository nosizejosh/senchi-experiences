CREATE TABLE "our_place" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"use" text NOT NULL,
	"name" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"added_by" uuid,
	"scout_id" uuid,
	"proved_at" timestamp with time zone NOT NULL,
	"off_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "our_place_use_check" CHECK ("our_place"."use" in ('see', 'stay', 'market', 'hospital', 'help', 'road', 'landmark', 'town')),
	CONSTRAINT "our_place_pin_check" CHECK ("our_place"."lat" between -90 and 90 and "our_place"."lng" between -180 and 180)
);
--> statement-breakpoint
CREATE TABLE "starter_place" (
	"id" text PRIMARY KEY NOT NULL,
	"use" text,
	"what" text,
	"name" text,
	"lat" double precision,
	"lng" double precision,
	"town" text,
	"region" text,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text,
	"settled_at" timestamp with time zone,
	CONSTRAINT "starter_place_use_check" CHECK ("starter_place"."use" is null or "starter_place"."use" in ('see', 'stay', 'market', 'hospital', 'help', 'road', 'landmark', 'town')),
	CONSTRAINT "starter_place_outcome_check" CHECK ("starter_place"."outcome" is null or "starter_place"."outcome" in ('place', 'prospect', 'not_there', 'have_it', 'double', 'dropped')),
	CONSTRAINT "starter_place_settled_check" CHECK (("starter_place"."outcome" is null) = ("starter_place"."settled_at" is null) and ("starter_place"."outcome" is null) = ("starter_place"."name" is not null) and ("starter_place"."name" is null) = ("starter_place"."use" is null) and ("starter_place"."name" is null) = ("starter_place"."what" is null) and ("starter_place"."name" is null) = ("starter_place"."lat" is null) and ("starter_place"."name" is null) = ("starter_place"."lng" is null) and ("starter_place"."name" is not null or ("starter_place"."town" is null and "starter_place"."region" is null))),
	CONSTRAINT "starter_place_pin_check" CHECK ("starter_place"."lat" is null or ("starter_place"."lat" between -90 and 90 and "starter_place"."lng" between -180 and 180))
);
--> statement-breakpoint
CREATE TABLE "starter_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"started_by" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"beat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pages" integer DEFAULT 0 NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"passed" integer DEFAULT 0 NOT NULL,
	"ended_at" timestamp with time zone,
	"problem" text
);
--> statement-breakpoint
ALTER TABLE "our_place" ADD CONSTRAINT "our_place_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "our_place" ADD CONSTRAINT "our_place_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "our_place" ADD CONSTRAINT "our_place_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "our_place" ADD CONSTRAINT "our_place_area_same_org_fk" FOREIGN KEY ("area_id","organization_id") REFERENCES "public"."field_area"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "starter_run" ADD CONSTRAINT "starter_run_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "our_place_org_idx" ON "our_place" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "our_place_area_idx" ON "our_place" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "starter_place_pin_idx" ON "starter_place" USING btree ("lat","lng");--> statement-breakpoint
CREATE INDEX "starter_place_use_idx" ON "starter_place" USING btree ("use");
--> statement-breakpoint
-- #1306, D482, D483: the open data is for scouts and the office, and what scouts proved reaches guests through one route alone. No policy: nobody reads a row through the database.
ALTER TABLE "starter_place" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "starter_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "our_place" ENABLE ROW LEVEL SECURITY;
