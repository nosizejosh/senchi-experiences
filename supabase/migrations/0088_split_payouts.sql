-- Paystack split payouts and partners' own payout details (#67, D290). Only
-- adds: two host-owned tables (what was split to a partner's subaccount at
-- checkout, and which payout counted it), the subaccount's code and a hint on
-- the partner's profile, and what a payout already had paid.
CREATE TABLE "payment_split" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"subaccount_ref" text NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"note" text,
	"settled_at" timestamp with time zone,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_split_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "payment_split_payment_line_unique" UNIQUE("payment_id","booking_line_id"),
	CONSTRAINT "payment_split_amount_check" CHECK ("payment_split"."amount_pesewas" > 0),
	CONSTRAINT "payment_split_status_check" CHECK ("payment_split"."status" in ('pending', 'settled', 'unclear', 'not_made', 'returned'))
);
--> statement-breakpoint
CREATE TABLE "payout_credit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payout_id" uuid NOT NULL,
	"payment_split_id" uuid NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_credit_once_unique" UNIQUE("payout_id","payment_split_id"),
	CONSTRAINT "payout_credit_amount_check" CHECK ("payout_credit"."amount_pesewas" > 0)
);
--> statement-breakpoint
ALTER TABLE "partner_profile" ADD COLUMN "payout_subaccount_ref" text;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD COLUMN "payout_hint" text;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD COLUMN "payout_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD COLUMN "payout_usable_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "split_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_split" ADD CONSTRAINT "payment_split_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_split" ADD CONSTRAINT "payment_split_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_split" ADD CONSTRAINT "payment_split_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_split" ADD CONSTRAINT "payment_split_payment_same_org_fk" FOREIGN KEY ("payment_id","organization_id") REFERENCES "public"."payment"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_split" ADD CONSTRAINT "payment_split_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_credit" ADD CONSTRAINT "payout_credit_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_credit" ADD CONSTRAINT "payout_credit_payout_same_org_fk" FOREIGN KEY ("payout_id","organization_id") REFERENCES "public"."payout"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_credit" ADD CONSTRAINT "payout_credit_split_same_org_fk" FOREIGN KEY ("payment_split_id","organization_id") REFERENCES "public"."payment_split"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_split_line_idx" ON "payment_split" USING btree ("booking_line_id");--> statement-breakpoint
CREATE INDEX "payment_split_partner_idx" ON "payment_split" USING btree ("organization_id","partner_organization_id");--> statement-breakpoint
CREATE INDEX "payout_credit_split_idx" ON "payout_credit" USING btree ("payment_split_id");--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_split_check" CHECK ("payout"."split_pesewas" >= 0 and "payout"."split_pesewas" <= "payout"."amount_pesewas" - "payout"."withheld_pesewas");--> statement-breakpoint
ALTER TABLE "payment_split" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payment_split_select_member" ON "payment_split" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payment_split" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payment_split" TO authenticated;--> statement-breakpoint
ALTER TABLE "payout_credit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payout_credit_select_member" ON "payout_credit" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payout_credit" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payout_credit" TO authenticated;
