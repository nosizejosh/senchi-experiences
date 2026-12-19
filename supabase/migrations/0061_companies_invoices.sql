CREATE TABLE "corporate_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"tin" text,
	"billing_email" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corporate_account_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "corporate_account_name_check" CHECK (char_length("corporate_account"."name") between 2 and 120),
	CONSTRAINT "corporate_account_tin_check" CHECK ("corporate_account"."tin" is null or "corporate_account"."tin" ~ '^[A-Z0-9-]{6,20}$'),
	CONSTRAINT "corporate_account_text_check" CHECK (coalesce(char_length("corporate_account"."address"), 0) <= 300 and coalesce(char_length("corporate_account"."notes"), 0) <= 1000 and coalesce(char_length("corporate_account"."billing_email"), 0) <= 254)
);
--> statement-breakpoint
CREATE TABLE "rate_card" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_card_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "rate_card_dates_check" CHECK ("rate_card"."valid_to" >= "rate_card"."valid_from" and "rate_card"."valid_to" - "rate_card"."valid_from" <= 365),
	CONSTRAINT "rate_card_note_check" CHECK (coalesce(char_length("rate_card"."note"), 0) <= 500)
);
--> statement-breakpoint
CREATE TABLE "rate_card_price" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"rate_card_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"unit_price_pesewas" integer NOT NULL,
	CONSTRAINT "rate_card_price_product_unique" UNIQUE("rate_card_id","product_id"),
	CONSTRAINT "rate_card_price_money_check" CHECK ("rate_card_price"."unit_price_pesewas" > 0 and "rate_card_price"."unit_price_pesewas" <= 100000000)
);
--> statement-breakpoint
CREATE TABLE "invoice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"year" smallint NOT NULL,
	"seq" integer NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"content" jsonb NOT NULL,
	"total_pesewas" integer NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by" uuid,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"replaced_by" text,
	CONSTRAINT "invoice_number_unique" UNIQUE("number"),
	CONSTRAINT "invoice_year_seq_unique" UNIQUE("year","seq"),
	CONSTRAINT "invoice_status_check" CHECK ("invoice"."status" in ('issued', 'void') and ("invoice"."status" = 'issued') = ("invoice"."voided_at" is null)),
	CONSTRAINT "invoice_number_check" CHECK ("invoice"."number" ~ '^INV-[0-9]{4}-[0-9]{4,}$' and "invoice"."seq" >= 1),
	CONSTRAINT "invoice_total_check" CHECK ("invoice"."total_pesewas" > 0),
	CONSTRAINT "invoice_void_reason_check" CHECK ("invoice"."status" = 'issued' or char_length(coalesce("invoice"."void_reason", '')) between 3 and 300)
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "corporate_account_id" uuid;--> statement-breakpoint
ALTER TABLE "corporate_account" ADD CONSTRAINT "corporate_account_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corporate_account" ADD CONSTRAINT "corporate_account_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card" ADD CONSTRAINT "rate_card_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card" ADD CONSTRAINT "rate_card_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card" ADD CONSTRAINT "rate_card_account_same_org_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."corporate_account"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card_price" ADD CONSTRAINT "rate_card_price_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card_price" ADD CONSTRAINT "rate_card_price_card_same_org_fk" FOREIGN KEY ("rate_card_id","organization_id") REFERENCES "public"."rate_card"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_card_price" ADD CONSTRAINT "rate_card_price_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_issued_by_user_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_account_same_org_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."corporate_account"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "corporate_account_org_idx" ON "corporate_account" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "rate_card_account_idx" ON "rate_card" USING btree ("account_id","valid_from");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_one_issued_idx" ON "invoice" USING btree ("booking_id") WHERE "invoice"."status" = 'issued';--> statement-breakpoint
CREATE INDEX "invoice_account_idx" ON "invoice" USING btree ("account_id","issued_at");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_corporate_account_same_org_fk" FOREIGN KEY ("corporate_account_id","organization_id") REFERENCES "public"."corporate_account"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_corporate_account_idx" ON "booking" USING btree ("corporate_account_id") WHERE "booking"."corporate_account_id" is not null;--> statement-breakpoint
ALTER TABLE "corporate_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "corporate_account_select_member" ON "corporate_account" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "corporate_account" TO postgres;--> statement-breakpoint
GRANT SELECT ON "corporate_account" TO authenticated;--> statement-breakpoint
ALTER TABLE "rate_card" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "rate_card_select_member" ON "rate_card" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "rate_card" TO postgres;--> statement-breakpoint
GRANT SELECT ON "rate_card" TO authenticated;--> statement-breakpoint
ALTER TABLE "rate_card_price" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "rate_card_price_select_member" ON "rate_card_price" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "rate_card_price" TO postgres;--> statement-breakpoint
GRANT SELECT ON "rate_card_price" TO authenticated;--> statement-breakpoint
ALTER TABLE "invoice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "invoice_select_member" ON "invoice" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "invoice" TO postgres;--> statement-breakpoint
GRANT SELECT ON "invoice" TO authenticated;
