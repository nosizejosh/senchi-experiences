CREATE TABLE "trip_contact_view" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trip_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"minutes" smallint,
	"undoes" uuid,
	"source" text NOT NULL,
	"how" text,
	"by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_event_kind_check" CHECK ("trip_event"."kind" in ('on_my_way', 'here', 'picked_up', 'guests_arrived', 'boarding', 'back', 'checked_in', 'undone')),
	CONSTRAINT "trip_event_source_check" CHECK ("trip_event"."source" in ('partner', 'guest')),
	CONSTRAINT "trip_event_minutes_check" CHECK (("trip_event"."kind" = 'on_my_way') = ("trip_event"."minutes" is not null) and ("trip_event"."minutes" is null or "trip_event"."minutes" in (10, 20, 30, 40, 60))),
	CONSTRAINT "trip_event_undoes_check" CHECK (("trip_event"."kind" = 'undone') = ("trip_event"."undoes" is not null)),
	CONSTRAINT "trip_event_how_check" CHECK (("trip_event"."kind" = 'checked_in') = ("trip_event"."how" is not null) and ("trip_event"."how" is null or "trip_event"."how" in ('tap', 'noticed')))
);
--> statement-breakpoint
CREATE TABLE "trip_share" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone,
	"opened" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_share_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "trip_share_opened_check" CHECK ("trip_share"."opened" >= 0)
);
--> statement-breakpoint
ALTER TABLE "trip_contact_view" ADD CONSTRAINT "trip_contact_view_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_contact_view" ADD CONSTRAINT "trip_contact_view_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_contact_view" ADD CONSTRAINT "trip_contact_view_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_contact_view" ADD CONSTRAINT "trip_contact_view_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_event" ADD CONSTRAINT "trip_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_event" ADD CONSTRAINT "trip_event_by_user_id_user_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_event" ADD CONSTRAINT "trip_event_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_event" ADD CONSTRAINT "trip_event_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_share" ADD CONSTRAINT "trip_share_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_share" ADD CONSTRAINT "trip_share_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_contact_view_line_idx" ON "trip_contact_view" USING btree ("booking_line_id","created_at");--> statement-breakpoint
CREATE INDEX "trip_event_booking_idx" ON "trip_event" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE INDEX "trip_event_line_idx" ON "trip_event" USING btree ("booking_line_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_share_one_open_idx" ON "trip_share" USING btree ("booking_id") WHERE "trip_share"."stopped_at" is null;--> statement-breakpoint
ALTER TABLE "trip_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "trip_event_select_member" ON "trip_event" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "trip_event" TO postgres;--> statement-breakpoint
GRANT SELECT ON "trip_event" TO authenticated;--> statement-breakpoint
ALTER TABLE "trip_share" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "trip_share" TO postgres;--> statement-breakpoint
ALTER TABLE "trip_contact_view" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "trip_contact_view_select_member" ON "trip_contact_view" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "trip_contact_view" TO postgres;--> statement-breakpoint
GRANT SELECT ON "trip_contact_view" TO authenticated;
