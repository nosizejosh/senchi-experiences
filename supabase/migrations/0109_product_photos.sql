CREATE TABLE "product_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_organization_id" uuid,
	"listing_id" uuid,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_photo" ADD CONSTRAINT "product_photo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_photo" ADD CONSTRAINT "product_photo_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_photo" ADD CONSTRAINT "product_photo_listing_id_partner_listing_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."partner_listing"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_photo" ADD CONSTRAINT "product_photo_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_photo_listing_idx" ON "product_photo" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "product_photo_created_idx" ON "product_photo" USING btree ("created_at");--> statement-breakpoint
-- #744, D324: a partner's uploaded photos, metadata only. The partner's members read theirs; the host's once the listing it is on was sent. The server writes (D24)
ALTER TABLE "product_photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "product_photo_select_member" ON "product_photo" FOR SELECT TO authenticated USING (rls.is_org_member(partner_organization_id::text) OR (rls.is_org_member(organization_id::text) AND EXISTS (SELECT 1 FROM "partner_listing" l WHERE l.id = listing_id AND l.status <> 'draft')));--> statement-breakpoint
GRANT ALL ON "product_photo" TO postgres;--> statement-breakpoint
GRANT SELECT ON "product_photo" TO authenticated;
