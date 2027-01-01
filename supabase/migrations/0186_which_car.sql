CREATE TABLE "ride_car" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"no" smallint DEFAULT 1 NOT NULL,
	"owner_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"driver_name" text,
	"driver_phone" text,
	"for_date" date NOT NULL,
	"fit" text NOT NULL,
	"status" text NOT NULL,
	"net_pesewas" integer,
	"back_pesewas" integer,
	"off_pesewas" integer,
	"ask_until" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"approvals" text,
	"chosen_by" uuid,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_car_fit_check" CHECK ("ride_car"."fit" in ('same', 'bigger', 'smaller') and "ride_car"."status" in ('chosen', 'asked', 'declined') and "ride_car"."no" between 1 and 50),
	CONSTRAINT "ride_car_driver_check" CHECK (("ride_car"."driver_name" is null) = ("ride_car"."driver_phone" is null) and ("ride_car"."driver_name" is null or (char_length("ride_car"."driver_name") between 2 and 80 and "ride_car"."driver_phone" ~ '^\+[1-9][0-9]{7,14}$'))),
	CONSTRAINT "ride_car_smaller_check" CHECK (("ride_car"."fit" = 'smaller') = ("ride_car"."ask_until" is not null) and ("ride_car"."fit" = 'smaller') = ("ride_car"."back_pesewas" is not null) and ("ride_car"."fit" = 'smaller') = ("ride_car"."off_pesewas" is not null) and coalesce("ride_car"."off_pesewas", 0) >= 0 and coalesce("ride_car"."back_pesewas", 0) >= 0 and coalesce("ride_car"."net_pesewas", 0) >= 0 and ("ride_car"."status" = 'chosen' or "ride_car"."fit" = 'smaller') and ("ride_car"."fit" <> 'smaller' or ("ride_car"."status" = 'asked') = ("ride_car"."answered_at" is null)))
);
--> statement-breakpoint
ALTER TABLE "ride_car" ADD CONSTRAINT "ride_car_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_car" ADD CONSTRAINT "ride_car_chosen_by_user_id_fk" FOREIGN KEY ("chosen_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_car" ADD CONSTRAINT "ride_car_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_car" ADD CONSTRAINT "ride_car_vehicle_same_owner_fk" FOREIGN KEY ("vehicle_id","owner_id") REFERENCES "public"."vehicle"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ride_car_standing_idx" ON "ride_car" USING btree ("booking_line_id","no") WHERE "ride_car"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "ride_car_owner_day_idx" ON "ride_car" USING btree ("owner_id","for_date");--> statement-breakpoint
-- #1123, D533: who drives and the number they answer are read through the server alone, as with trip_driver.
ALTER TABLE "ride_car" ENABLE ROW LEVEL SECURITY;
