CREATE TABLE "trail" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"draft" jsonb NOT NULL,
	"live" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trail_product_unique" UNIQUE("product_id"),
	CONSTRAINT "trail_version_check" CHECK ("trail"."version" >= 1),
	CONSTRAINT "trail_published_check" CHECK (("trail"."live" is null) = ("trail"."published_at" is null))
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "scenes" jsonb;--> statement-breakpoint
ALTER TABLE "trail" ADD CONSTRAINT "trail_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trail" ADD CONSTRAINT "trail_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trail" ADD CONSTRAINT "trail_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trail" ADD CONSTRAINT "trail_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The host's members and the supplying partner's read a trail; only the server writes (D285, D27)
ALTER TABLE "trail" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "trail_select_member" ON "trail" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR EXISTS (SELECT 1 FROM product p WHERE p.id = product_id AND rls.is_org_member(p.supplier_organization_id::text)));
