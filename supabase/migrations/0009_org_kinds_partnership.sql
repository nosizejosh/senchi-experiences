CREATE TABLE "partnership" (
	"id" uuid PRIMARY KEY NOT NULL,
	"host_organization_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"signed_on" date,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "is_platform" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "is_host" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "is_partner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "partnership" ADD CONSTRAINT "partnership_host_organization_id_organization_id_fk" FOREIGN KEY ("host_organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partnership" ADD CONSTRAINT "partnership_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partnership_host_partner_idx" ON "partnership" USING btree ("host_organization_id","partner_organization_id");--> statement-breakpoint
-- D24: members of the host or the partner can read a partnership; only the
-- server (admin connection) writes them in Phase 0.
ALTER TABLE "partnership" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "partnership_select_member" ON "partnership" FOR SELECT TO authenticated USING (rls.is_org_member(host_organization_id::text) OR rls.is_org_member(partner_organization_id::text));--> statement-breakpoint
GRANT ALL ON "partnership" TO postgres;--> statement-breakpoint
GRANT SELECT ON "partnership" TO authenticated;--> statement-breakpoint
-- D24: the organisation created by D22's bootstrap becomes the first tenant
-- (Senchi Retreat). The platform organisation (82Brands) is created by the
-- bootstrap on the next start.
UPDATE "organization" SET "name" = 'Senchi Retreat', "is_host" = true WHERE "slug" = 'senchi';
