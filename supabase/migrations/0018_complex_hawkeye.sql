CREATE TABLE "slot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"start_time" text DEFAULT '' NOT NULL,
	"capacity" integer NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"held" integer DEFAULT 0 NOT NULL,
	"booked" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "slot_counts_check" CHECK ("slot"."capacity" >= 0 and "slot"."held" >= 0 and "slot"."booked" >= 0)
);
--> statement-breakpoint
ALTER TABLE "slot" ADD CONSTRAINT "slot_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slot" ADD CONSTRAINT "slot_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slot_product_date_time_idx" ON "slot" USING btree ("product_id","on_date","start_time");--> statement-breakpoint
ALTER TABLE "slot" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "slot_select_member" ON "slot" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR EXISTS (SELECT 1 FROM product p WHERE p.id = product_id AND rls.is_org_member(p.supplier_organization_id::text)));
