CREATE TABLE "sponsor_invoice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"hunt_sponsor_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"seq" integer NOT NULL,
	"number" text NOT NULL,
	"content" jsonb NOT NULL,
	"total_pesewas" integer NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by" uuid,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "sponsor_invoice_number_unique" UNIQUE("number"),
	CONSTRAINT "sponsor_invoice_year_seq_unique" UNIQUE("year","seq"),
	CONSTRAINT "sponsor_invoice_number_check" CHECK ("sponsor_invoice"."number" ~ '^SPN-[0-9]{4}-[0-9]{4,}$' and "sponsor_invoice"."seq" >= 1),
	CONSTRAINT "sponsor_invoice_total_check" CHECK ("sponsor_invoice"."total_pesewas" > 0),
	CONSTRAINT "sponsor_invoice_void_check" CHECK (("sponsor_invoice"."voided_at" is null) = ("sponsor_invoice"."void_reason" is null) and ("sponsor_invoice"."void_reason" is null or char_length("sponsor_invoice"."void_reason") between 3 and 300))
);
--> statement-breakpoint
ALTER TABLE "sponsor" ADD COLUMN "billing_name" text;--> statement-breakpoint
ALTER TABLE "sponsor" ADD COLUMN "billing_address" text;--> statement-breakpoint
ALTER TABLE "sponsor" ADD COLUMN "billing_tin" text;--> statement-breakpoint
ALTER TABLE "sponsor_invoice" ADD CONSTRAINT "sponsor_invoice_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsor_invoice" ADD CONSTRAINT "sponsor_invoice_hunt_sponsor_id_hunt_sponsor_id_fk" FOREIGN KEY ("hunt_sponsor_id") REFERENCES "public"."hunt_sponsor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsor_invoice" ADD CONSTRAINT "sponsor_invoice_issued_by_user_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsor_invoice" ADD CONSTRAINT "sponsor_invoice_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sponsor_invoice_one_stands" ON "sponsor_invoice" USING btree ("hunt_sponsor_id") WHERE "sponsor_invoice"."voided_at" is null;--> statement-breakpoint
ALTER TABLE "sponsor_invoice" ENABLE ROW LEVEL SECURITY;