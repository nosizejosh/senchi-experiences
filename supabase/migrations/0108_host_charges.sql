CREATE TABLE "host_charge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"month" date NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_charge_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "host_charge_month_unique" UNIQUE("organization_id","month"),
	CONSTRAINT "host_charge_check" CHECK ("host_charge"."amount_pesewas" > 0 and extract(day from "host_charge"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "host_charge_take" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payout_id" uuid NOT NULL,
	"host_charge_id" uuid NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_charge_take_once_unique" UNIQUE("payout_id","host_charge_id"),
	CONSTRAINT "host_charge_take_amount_check" CHECK ("host_charge_take"."amount_pesewas" > 0)
);
--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "charge_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_item" ADD COLUMN "charge_percent" smallint;--> statement-breakpoint
ALTER TABLE "payout_item" ADD COLUMN "charge_pesewas" integer;--> statement-breakpoint
ALTER TABLE "host_charge" ADD CONSTRAINT "host_charge_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_charge_take" ADD CONSTRAINT "host_charge_take_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_charge_take" ADD CONSTRAINT "host_charge_take_payout_same_org_fk" FOREIGN KEY ("payout_id","organization_id") REFERENCES "public"."payout"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_charge_take" ADD CONSTRAINT "host_charge_take_charge_same_org_fk" FOREIGN KEY ("host_charge_id","organization_id") REFERENCES "public"."host_charge"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "host_charge_take_charge_idx" ON "host_charge_take" USING btree ("host_charge_id");--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_charge_check" CHECK ("payout"."charge_pesewas" >= 0 and "payout"."charge_pesewas" <= "payout"."amount_pesewas" - "payout"."withheld_pesewas" - "payout"."split_pesewas");--> statement-breakpoint
ALTER TABLE "payout_item" ADD CONSTRAINT "payout_item_charge_check" CHECK (("payout_item"."charge_percent" is null) = ("payout_item"."charge_pesewas" is null) and ("payout_item"."charge_pesewas" is null or ("payout_item"."gross_pesewas" is not null and "payout_item"."charge_percent" between 0 and 100 and "payout_item"."charge_pesewas" >= 0 and "payout_item"."amount_pesewas" = "payout_item"."gross_pesewas" - "payout_item"."taxes_pesewas" - "payout_item"."charge_pesewas")));--> statement-breakpoint
-- What a host owes 82Brands belongs to that host (D24): its members read it; only the server writes (#731, D329)
ALTER TABLE "host_charge" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "host_charge_select_member" ON "host_charge" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "host_charge" TO postgres;--> statement-breakpoint
GRANT SELECT ON "host_charge" TO authenticated;--> statement-breakpoint
ALTER TABLE "host_charge_take" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "host_charge_take_select_member" ON "host_charge_take" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "host_charge_take" TO postgres;--> statement-breakpoint
GRANT SELECT ON "host_charge_take" TO authenticated;
