CREATE TABLE "brand_invoice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"year" smallint NOT NULL,
	"seq" integer NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"content" jsonb NOT NULL,
	"total_pesewas" integer NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by" uuid,
	"paid_on" date,
	"paid_reference" text,
	"paid_by" uuid,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "brand_invoice_number_unique" UNIQUE("number"),
	CONSTRAINT "brand_invoice_year_seq_unique" UNIQUE("year","seq"),
	CONSTRAINT "brand_invoice_number_check" CHECK ("brand_invoice"."number" ~ '^BRD-[0-9]{4}-[0-9]{4,}$' and "brand_invoice"."seq" >= 1),
	CONSTRAINT "brand_invoice_total_check" CHECK ("brand_invoice"."total_pesewas" > 0),
	CONSTRAINT "brand_invoice_status_check" CHECK ("brand_invoice"."status" in ('issued', 'paid', 'void') and ("brand_invoice"."status" = 'paid') = ("brand_invoice"."paid_on" is not null) and ("brand_invoice"."status" = 'void') = ("brand_invoice"."voided_at" is not null)),
	CONSTRAINT "brand_invoice_void_reason_check" CHECK ("brand_invoice"."status" <> 'void' or char_length(coalesce("brand_invoice"."void_reason", '')) between 3 and 300)
);
--> statement-breakpoint
CREATE TABLE "host_brand" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"logo_url" text,
	"accent" text NOT NULL,
	"accent_ink" text NOT NULL,
	"heading_font" text NOT NULL,
	"radius" text NOT NULL,
	"billing_name" text,
	"billing_address" text,
	"billing_tin" text,
	"billing_email" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_brand_colours_check" CHECK ("host_brand"."accent" ~ '^#[0-9A-F]{6}$' and "host_brand"."accent_ink" ~ '^#[0-9A-F]{6}$'),
	CONSTRAINT "host_brand_logo_check" CHECK ("host_brand"."logo_url" is null or (char_length("host_brand"."logo_url") <= 600 and ("host_brand"."logo_url" like 'https://%' or "host_brand"."logo_url" like '/media/%')))
);
--> statement-breakpoint
ALTER TABLE "brand_invoice" ADD CONSTRAINT "brand_invoice_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_invoice" ADD CONSTRAINT "brand_invoice_issued_by_user_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_invoice" ADD CONSTRAINT "brand_invoice_paid_by_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_invoice" ADD CONSTRAINT "brand_invoice_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_brand" ADD CONSTRAINT "host_brand_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_brand" ADD CONSTRAINT "host_brand_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "brand_invoice_org_idx" ON "brand_invoice" USING btree ("organization_id","issued_at");--> statement-breakpoint
ALTER TABLE "host_brand" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "host_brand_select_member" ON "host_brand" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "host_brand" TO postgres;--> statement-breakpoint
GRANT SELECT ON "host_brand" TO authenticated;--> statement-breakpoint
ALTER TABLE "brand_invoice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "brand_invoice_select_member" ON "brand_invoice" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "brand_invoice" TO postgres;--> statement-breakpoint
GRANT SELECT ON "brand_invoice" TO authenticated;
