CREATE TABLE "product_save_day" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"saves" integer DEFAULT 0 NOT NULL,
	"unsaves" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_save_day_counts_check" CHECK ("product_save_day"."saves" >= 0 and "product_save_day"."unsaves" >= 0)
);
--> statement-breakpoint
ALTER TABLE "product_save_day" ADD CONSTRAINT "product_save_day_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_save_day" ADD CONSTRAINT "product_save_day_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_save_day_product_date_idx" ON "product_save_day" USING btree ("product_id","on_date");--> statement-breakpoint
ALTER TABLE "product_save_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "product_save_day_select_member" ON "product_save_day" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR EXISTS (SELECT 1 FROM product p WHERE p.id = product_id AND rls.is_org_member(p.supplier_organization_id::text)));
