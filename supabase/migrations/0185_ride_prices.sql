CREATE TABLE "ride_terms" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"terms" jsonb,
	"asked" jsonb,
	"asked_at" timestamp with time zone,
	"asked_note" text,
	"cleared_at" timestamp with time zone,
	"cleared_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_terms_asked_check" CHECK (("ride_terms"."asked" is null) = ("ride_terms"."asked_at" is null) and ("ride_terms"."terms" is null) = ("ride_terms"."cleared_at" is null) and ("ride_terms"."asked_note" is null or char_length("ride_terms"."asked_note") between 1 and 300))
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "trip_priced" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "trip" jsonb;--> statement-breakpoint
ALTER TABLE "ride_terms" ADD CONSTRAINT "ride_terms_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_terms" ADD CONSTRAINT "ride_terms_cleared_by_user_id_fk" FOREIGN KEY ("cleared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ride_terms_waiting_idx" ON "ride_terms" USING btree ("asked_at") WHERE "ride_terms"."asked_at" is not null;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_trip_priced_check" CHECK (not "product"."trip_priced" or ("product"."from_fleet" and not "product"."airport_pickup" and not "product"."airport_dropoff"));--> statement-breakpoint
ALTER TABLE "vehicle" ADD CONSTRAINT "vehicle_wait_check" CHECK ("vehicle"."price" is null or "vehicle"."price" ->> 'mode' <> 'day' or not "vehicle"."price" ? 'waitPesewas');--> statement-breakpoint
-- #1121, D531: what an owner's trips cost is read by its own team. Writing is the server's alone.
ALTER TABLE "ride_terms" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ride_terms_select" ON "ride_terms" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));
