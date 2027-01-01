CREATE TABLE "vehicle" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"type" text NOT NULL,
	"seats" smallint NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"year" smallint NOT NULL,
	"colour" text NOT NULL,
	"plate" text NOT NULL,
	"plate_key" text NOT NULL,
	"air_con" boolean DEFAULT false NOT NULL,
	"big_bags" smallint DEFAULT 0 NOT NULL,
	"child_seats" smallint DEFAULT 0 NOT NULL,
	"photo_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"price" jsonb,
	"off_road_since" timestamp with time zone,
	"cleared_at" timestamp with time zone,
	"cleared_by" uuid,
	"asked" jsonb,
	"asked_at" timestamp with time zone,
	"asked_note" text,
	"retired_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "vehicle_seats_check" CHECK ("vehicle"."seats" between 1 and 500 and "vehicle"."big_bags" between 0 and 500 and "vehicle"."child_seats" between 0 and "vehicle"."seats"),
	CONSTRAINT "vehicle_words_check" CHECK (char_length("vehicle"."type") between 2 and 31 and char_length("vehicle"."make") between 1 and 40 and char_length("vehicle"."model") between 1 and 60 and char_length("vehicle"."colour") between 1 and 30 and "vehicle"."year" between 1900 and 2200),
	CONSTRAINT "vehicle_plate_check" CHECK (char_length("vehicle"."plate") between 4 and 20 and "vehicle"."plate_key" ~ '^[A-Z0-9]{4,12}$'),
	CONSTRAINT "vehicle_price_check" CHECK ("vehicle"."price" is null or coalesce(("vehicle"."price" ->> 'mode' = 'day' and not "vehicle"."price" ?| array['kmPesewas', 'leastPesewas', 'startPesewas']) or ("vehicle"."price" ->> 'mode' = 'km' and not "vehicle"."price" ?| array['area', 'insidePesewas', 'outsidePesewas', 'driver', 'driverPesewas', 'startPesewas']) or ("vehicle"."price" ->> 'mode' = 'meter' and not "vehicle"."price" ?| array['area', 'insidePesewas', 'outsidePesewas', 'driver', 'driverPesewas', 'leastPesewas']), false)),
	CONSTRAINT "vehicle_asked_check" CHECK (("vehicle"."asked" is null) = ("vehicle"."asked_at" is null) and ("vehicle"."asked" is null or "vehicle"."cleared_at" is not null) and ("vehicle"."asked_note" is null or char_length("vehicle"."asked_note") between 1 and 300))
);
--> statement-breakpoint
CREATE TABLE "vehicle_paper" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"expires_on" date NOT NULL,
	"file_id" uuid NOT NULL,
	"sent_by" uuid,
	"checked_at" timestamp with time zone,
	"checked_by" uuid,
	"refused_at" timestamp with time zone,
	"refused_note" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_paper_kind_check" CHECK ("vehicle_paper"."kind" ~ '^[a-z][a-z_]{2,30}$'),
	CONSTRAINT "vehicle_paper_answer_check" CHECK (not ("vehicle_paper"."checked_at" is not null and "vehicle_paper"."refused_at" is not null) and ("vehicle_paper"."refused_at" is null) = ("vehicle_paper"."refused_note" is null) and ("vehicle_paper"."refused_note" is null or char_length("vehicle_paper"."refused_note") between 1 and 300))
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "from_fleet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_cleared_by_user_id_fk" FOREIGN KEY ("cleared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_paper" ADD CONSTRAINT "vehicle_paper_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_paper" ADD CONSTRAINT "vehicle_paper_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_paper" ADD CONSTRAINT "vehicle_paper_checked_by_user_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_paper" ADD CONSTRAINT "vehicle_paper_vehicle_same_org_fk" FOREIGN KEY ("vehicle_id","organization_id") REFERENCES "public"."vehicle"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_paper" ADD CONSTRAINT "vehicle_paper_file_same_org_fk" FOREIGN KEY ("file_id","organization_id") REFERENCES "public"."file"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_plate_idx" ON "vehicle" USING btree ("organization_id","plate_key") WHERE "vehicle"."retired_at" is null;--> statement-breakpoint
CREATE INDEX "vehicle_waiting_idx" ON "vehicle" USING btree ("asked_at") WHERE "vehicle"."asked_at" is not null;--> statement-breakpoint
CREATE INDEX "vehicle_paper_vehicle_idx" ON "vehicle_paper" USING btree ("vehicle_id","kind");--> statement-breakpoint
CREATE INDEX "vehicle_paper_waiting_idx" ON "vehicle_paper" USING btree ("created_at") WHERE "vehicle_paper"."checked_at" is null and "vehicle_paper"."refused_at" is null and "vehicle_paper"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_from_fleet_check" CHECK (not "product"."from_fleet" or ("product"."kind" = 'transfer' and "product"."price_basis" = 'car' and "product"."max_guests" is not null));--> statement-breakpoint
-- #1118, D527: a car and its papers are read by the team that runs it. Writing, and a plate anywhere else, is the server's alone.
ALTER TABLE "vehicle" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "vehicle_select" ON "vehicle" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
ALTER TABLE "vehicle_paper" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "vehicle_paper_select" ON "vehicle_paper" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));
