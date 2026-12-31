CREATE TABLE "gate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"product_id" uuid,
	"booking_line_id" uuid,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"within_metres" integer,
	"landmark" text,
	"landmark_lat" double precision,
	"landmark_lng" double precision,
	"landmark_within" integer,
	"place" text,
	"side" text,
	"from_town" text,
	"to_town" text,
	"look" text,
	"photo_id" uuid,
	"spot_x" smallint,
	"spot_y" smallint,
	"checked_on" date,
	"checked_by" text,
	"moved_on" date,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gate_kind_check" CHECK ("gate"."kind" in ('business', 'product', 'guest') and ("gate"."kind" = 'product') = ("gate"."product_id" is not null) and ("gate"."kind" = 'guest') = ("gate"."booking_line_id" is not null)),
	CONSTRAINT "gate_pin_check" CHECK ("gate"."lat" between -90 and 90 and "gate"."lng" between -180 and 180 and ("gate"."within_metres" is null or "gate"."within_metres" >= 0)),
	CONSTRAINT "gate_landmark_check" CHECK (("gate"."landmark_lat" is null) = ("gate"."landmark_lng" is null) and ("gate"."landmark_lat" is null or ("gate"."landmark" is not null and "gate"."landmark_lat" between -90 and 90 and "gate"."landmark_lng" between -180 and 180)) and ("gate"."landmark_within" is null or ("gate"."landmark_lat" is not null and "gate"."landmark_within" >= 0)) and char_length("gate"."landmark") between 1 and 60 and char_length("gate"."look") between 1 and 80),
	CONSTRAINT "gate_road_check" CHECK (("gate"."place" is null or ("gate"."place" in ('before', 'across', 'after', 'lane') and "gate"."landmark" is not null)) and ("gate"."side" is null or "gate"."side" in ('left', 'right')) and ("gate"."side" is not null) = ("gate"."place" is not null and "gate"."place" <> 'lane') and ("gate"."side" is not null) = ("gate"."from_town" is not null) and ("gate"."to_town" is null or "gate"."from_town" is not null)),
	CONSTRAINT "gate_spot_check" CHECK (("gate"."spot_x" is null) = ("gate"."spot_y" is null) and ("gate"."spot_x" is null or ("gate"."photo_id" is not null and "gate"."spot_x" between 0 and 100 and "gate"."spot_y" between 0 and 100))),
	CONSTRAINT "gate_checked_check" CHECK (("gate"."checked_on" is null) = ("gate"."checked_by" is null) and ("gate"."checked_by" is null or "gate"."checked_by" in ('partner', 'scout', 'host', 'guest')))
);
--> statement-breakpoint
CREATE TABLE "gate_ask" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"for_business" uuid,
	"token_hash" text NOT NULL,
	"asked_by" uuid,
	"ends_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "field_pack" ADD COLUMN "gate" jsonb;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "is_gate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "gate" ADD CONSTRAINT "gate_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate" ADD CONSTRAINT "gate_booking_line_id_booking_line_id_fk" FOREIGN KEY ("booking_line_id") REFERENCES "public"."booking_line"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate" ADD CONSTRAINT "gate_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_ask" ADD CONSTRAINT "gate_ask_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_ask" ADD CONSTRAINT "gate_ask_for_business_organization_id_fk" FOREIGN KEY ("for_business") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_ask" ADD CONSTRAINT "gate_ask_asked_by_user_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_ask" ADD CONSTRAINT "gate_ask_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_business_idx" ON "gate" USING btree ("organization_id") WHERE "gate"."kind" = 'business';--> statement-breakpoint
CREATE UNIQUE INDEX "gate_product_idx" ON "gate" USING btree ("product_id") WHERE "gate"."product_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_line_idx" ON "gate" USING btree ("booking_line_id") WHERE "gate"."booking_line_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_photo_idx" ON "gate" USING btree ("photo_id") WHERE "gate"."photo_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_ask_token_idx" ON "gate_ask" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "gate_ask_product_idx" ON "gate_ask" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "field_photo_gate_idx" ON "field_photo" USING btree ("prospect_id") WHERE "field_photo"."is_gate";--> statement-breakpoint
-- #1307, D484: the team reads its own gates. A guest's own gate has no reader here: only the server gives it, and only to whoever drives them.
ALTER TABLE "gate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "gate_select" ON "gate" FOR SELECT TO authenticated USING (kind <> 'guest' AND rls.is_org_member(organization_id::text));--> statement-breakpoint
-- Who may pin a gate by a link is the server's alone
ALTER TABLE "gate_ask" ENABLE ROW LEVEL SECURITY;
