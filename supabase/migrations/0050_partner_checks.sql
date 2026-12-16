CREATE TABLE "partner_check" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partnership_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"checked_on" date NOT NULL,
	"expires_on" date NOT NULL,
	"file_id" uuid,
	"note" text,
	"checked_by" uuid,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_check_kind_check" CHECK ("partner_check"."kind" in ('gta_licence', 'boat_registration', 'life_jackets', 'insurance', 'vehicle_roadworthy', 'food_hygiene')),
	CONSTRAINT "partner_check_dates_check" CHECK ("partner_check"."expires_on" >= "partner_check"."checked_on"),
	CONSTRAINT "partner_check_note_check" CHECK ("partner_check"."note" is null or char_length("partner_check"."note") between 1 and 300)
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "required_checks" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_check" ADD CONSTRAINT "partner_check_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_check" ADD CONSTRAINT "partner_check_checked_by_user_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_check" ADD CONSTRAINT "partner_check_archived_by_user_id_fk" FOREIGN KEY ("archived_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_check" ADD CONSTRAINT "partner_check_partnership_match_fk" FOREIGN KEY ("partnership_id","organization_id","partner_organization_id") REFERENCES "public"."partnership"("id","host_organization_id","partner_organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_check" ADD CONSTRAINT "partner_check_file_same_org_fk" FOREIGN KEY ("file_id","organization_id") REFERENCES "public"."file"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_check_partner_idx" ON "partner_check" USING btree ("organization_id","partner_organization_id","kind");--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_required_checks_check" CHECK ("product"."required_checks" <@ array['gta_licence', 'boat_registration', 'life_jackets', 'insurance', 'vehicle_roadworthy', 'food_hygiene']::text[]);--> statement-breakpoint
-- Partner checks (#136, D166): the host's members read them; only the server writes
ALTER TABLE "partner_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "partner_check_select_member" ON "partner_check" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "partner_check" TO postgres;--> statement-breakpoint
GRANT SELECT ON "partner_check" TO authenticated;
