CREATE TABLE "partner_listing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"partnership_id" uuid NOT NULL,
	"product_id" uuid,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"details" jsonb NOT NULL,
	"base" jsonb,
	"rate_basis" text NOT NULL,
	"created_by" uuid,
	"submitted_at" timestamp with time zone,
	"decision_note" text,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_listing_kind_check" CHECK ("partner_listing"."kind" in ('new', 'change') and ("partner_listing"."kind" = 'new' or "partner_listing"."product_id" is not null)),
	CONSTRAINT "partner_listing_status_check" CHECK ("partner_listing"."status" in ('draft', 'submitted', 'changes', 'accepted', 'declined'))
);
--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_partnership_match_fk" FOREIGN KEY ("partnership_id","organization_id","partner_organization_id") REFERENCES "public"."partnership"("id","host_organization_id","partner_organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_listing" ADD CONSTRAINT "partner_listing_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_listing_host_idx" ON "partner_listing" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "partner_listing_partner_idx" ON "partner_listing" USING btree ("partner_organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_listing_open_change_idx" ON "partner_listing" USING btree ("product_id") WHERE "partner_listing"."status" in ('draft', 'submitted', 'changes');--> statement-breakpoint
-- #138, D292: a partner's own listings. The partner's members read theirs; the host's members read one once it is sent. The server writes (D24)
ALTER TABLE "partner_listing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "partner_listing_select_member" ON "partner_listing" FOR SELECT TO authenticated USING (rls.is_org_member(partner_organization_id::text) OR (status <> 'draft' AND rls.is_org_member(organization_id::text)));--> statement-breakpoint
GRANT ALL ON "partner_listing" TO postgres;--> statement-breakpoint
GRANT SELECT ON "partner_listing" TO authenticated;
