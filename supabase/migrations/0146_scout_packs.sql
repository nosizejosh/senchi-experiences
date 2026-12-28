CREATE TABLE "field_pack" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"kind" text,
	"booking_mode" text,
	"outing" text,
	"rates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"included" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"places" integer,
	"notice_hours" integer,
	"meeting_lat" double precision,
	"meeting_lng" double precision,
	"meeting_note" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_pack_kind_check" CHECK ("field_pack"."kind" is null or "field_pack"."kind" in ('experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on', 'other')),
	CONSTRAINT "field_pack_booking_mode_check" CHECK ("field_pack"."booking_mode" is null or "field_pack"."booking_mode" in ('instant', 'on_request', 'quote')),
	CONSTRAINT "field_pack_outing_check" CHECK ("field_pack"."outing" is null or "field_pack"."outing" in ('water', 'tour', 'neither')),
	CONSTRAINT "field_pack_numbers_check" CHECK (("field_pack"."places" is null or "field_pack"."places" > 0) and ("field_pack"."notice_hours" is null or "field_pack"."notice_hours" >= 0)),
	CONSTRAINT "field_pack_meeting_check" CHECK (("field_pack"."meeting_lat" is null) = ("field_pack"."meeting_lng" is null) and ("field_pack"."meeting_lat" is null or ("field_pack"."meeting_lat" between -90 and 90 and "field_pack"."meeting_lng" between -180 and 180))),
	CONSTRAINT "field_pack_status_check" CHECK ("field_pack"."status" in ('draft', 'submitted') and ("field_pack"."status" = 'submitted') = ("field_pack"."submitted_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "field_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"taken_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_photo_kind_check" CHECK ("field_photo"."kind" in ('photo', 'licence', 'insurance'))
);
--> statement-breakpoint
ALTER TABLE "field_pack" ADD CONSTRAINT "field_pack_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_pack" ADD CONSTRAINT "field_pack_prospect_same_org_fk" FOREIGN KEY ("prospect_id","organization_id") REFERENCES "public"."field_prospect"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_photo" ADD CONSTRAINT "field_photo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_photo" ADD CONSTRAINT "field_photo_prospect_same_org_fk" FOREIGN KEY ("prospect_id","organization_id") REFERENCES "public"."field_prospect"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "field_pack_prospect_idx" ON "field_pack" USING btree ("prospect_id");--> statement-breakpoint
CREATE INDEX "field_photo_prospect_idx" ON "field_photo" USING btree ("prospect_id");--> statement-breakpoint
-- #1103, D444: as a prospect's visits (0145). Its scout reads them while they are a scout, the organisation's owners and
-- admins read all of them, its members none (a licence is in them). Only the server writes.
ALTER TABLE "field_pack" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "field_pack_select" ON "field_pack" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR EXISTS (SELECT 1 FROM "field_prospect" p WHERE p.id = "field_pack".prospect_id AND p.scout_id::text = rls.user_id()));--> statement-breakpoint
CREATE POLICY "field_photo_select" ON "field_photo" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR EXISTS (SELECT 1 FROM "field_prospect" p WHERE p.id = "field_photo".prospect_id AND p.scout_id::text = rls.user_id()));--> statement-breakpoint
GRANT ALL ON "field_pack" TO postgres;--> statement-breakpoint
GRANT ALL ON "field_photo" TO postgres;--> statement-breakpoint
GRANT SELECT ON "field_pack", "field_photo" TO authenticated;
