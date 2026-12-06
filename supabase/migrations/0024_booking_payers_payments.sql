CREATE TABLE "booking_payer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"is_organiser" boolean DEFAULT false NOT NULL,
	"name" text,
	"phone" text,
	"email" text,
	"share_pesewas" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_payer_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "booking_payer_number_unique" UNIQUE("booking_id","number"),
	CONSTRAINT "booking_payer_number_check" CHECK ("booking_payer"."number" between 1 and 200),
	CONSTRAINT "booking_payer_organiser_check" CHECK ("booking_payer"."is_organiser" = ("booking_payer"."number" = 1)),
	CONSTRAINT "booking_payer_share_check" CHECK ("booking_payer"."share_pesewas" is null or "booking_payer"."share_pesewas" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"payer_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"attempt" smallint NOT NULL,
	"reference" text NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"currency" text DEFAULT 'GHS' NOT NULL,
	"status" text DEFAULT 'initialized' NOT NULL,
	"authorization_url" text,
	"paystack_transaction_id" bigint,
	"channel" text,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_reference_unique" UNIQUE("reference"),
	CONSTRAINT "payment_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "payment_payer_attempt_unique" UNIQUE("payer_id","attempt"),
	CONSTRAINT "payment_amount_check" CHECK ("payment"."amount_pesewas" > 0),
	CONSTRAINT "payment_attempt_check" CHECK ("payment"."attempt" >= 1),
	CONSTRAINT "payment_purpose_check" CHECK ("payment"."purpose" in ('deposit', 'balance', 'full', 'share')),
	CONSTRAINT "payment_status_check" CHECK ("payment"."status" in ('initialized', 'success', 'failed', 'abandoned', 'mismatch'))
);
--> statement-breakpoint
CREATE TABLE "payment_refund" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"paystack_refund_id" bigint,
	"requested_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_refund_paystack_refund_id_unique" UNIQUE("paystack_refund_id"),
	CONSTRAINT "payment_refund_amount_check" CHECK ("payment_refund"."amount_pesewas" > 0),
	CONSTRAINT "payment_refund_status_check" CHECK ("payment_refund"."status" in ('pending', 'processed', 'failed')),
	CONSTRAINT "payment_refund_reason_check" CHECK ("payment_refund"."reason" in ('admin', 'late_payment', 'partner_declined', 'cancelled', 'overpaid'))
);
--> statement-breakpoint
ALTER TABLE "booking_payer" ADD CONSTRAINT "booking_payer_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payer" ADD CONSTRAINT "booking_payer_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_payer_same_org_fk" FOREIGN KEY ("payer_id","organization_id") REFERENCES "public"."booking_payer"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD CONSTRAINT "payment_refund_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD CONSTRAINT "payment_refund_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD CONSTRAINT "payment_refund_payment_same_org_fk" FOREIGN KEY ("payment_id","organization_id") REFERENCES "public"."payment"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refund" ADD CONSTRAINT "payment_refund_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_booking_idx" ON "payment" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "payment_refund_payment_idx" ON "payment_refund" USING btree ("payment_id");--> statement-breakpoint
-- Payers, payments and refunds belong to the booking's host (D24): its members read them; only the server writes
ALTER TABLE "booking_payer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "booking_payer_select_member" ON "booking_payer" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "booking_payer" TO postgres;--> statement-breakpoint
GRANT SELECT ON "booking_payer" TO authenticated;--> statement-breakpoint
ALTER TABLE "payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payment_select_member" ON "payment" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payment" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payment" TO authenticated;--> statement-breakpoint
ALTER TABLE "payment_refund" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payment_refund_select_member" ON "payment_refund" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payment_refund" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payment_refund" TO authenticated;
