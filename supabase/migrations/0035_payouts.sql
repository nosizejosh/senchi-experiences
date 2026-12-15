CREATE TABLE "payout" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"week_of" date NOT NULL,
	"status" text DEFAULT 'owed' NOT NULL,
	"amount_pesewas" integer DEFAULT 0 NOT NULL,
	"method" text,
	"reference" text,
	"transfer_code" text,
	"failure" text,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_code_unique" UNIQUE("code"),
	CONSTRAINT "payout_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "payout_status_check" CHECK ("payout"."status" in ('owed', 'sending', 'awaiting_otp', 'paid', 'failed')),
	CONSTRAINT "payout_method_check" CHECK ("payout"."method" is null or "payout"."method" in ('manual', 'paystack')),
	CONSTRAINT "payout_amount_check" CHECK ("payout"."amount_pesewas" >= 0),
	CONSTRAINT "payout_paid_check" CHECK ("payout"."status" <> 'paid' or ("payout"."paid_at" is not null and "payout"."reference" is not null))
);
--> statement-breakpoint
CREATE TABLE "payout_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payout_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"booking_code" text NOT NULL,
	"label" text NOT NULL,
	"on_date" date NOT NULL,
	"units" integer NOT NULL,
	"unit_net_pesewas" integer NOT NULL,
	"keeps_percent" smallint DEFAULT 100 NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"rate_from_today" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_item_line_unique" UNIQUE("booking_line_id"),
	CONSTRAINT "payout_item_kind_check" CHECK ("payout_item"."kind" in ('delivered', 'late_cancel')),
	CONSTRAINT "payout_item_money_check" CHECK ("payout_item"."units" >= 0 and "payout_item"."unit_net_pesewas" >= 0 and "payout_item"."amount_pesewas" >= 0 and "payout_item"."keeps_percent" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "unit_net_pesewas" integer;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "partner_terms" jsonb;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_paid_by_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_item" ADD CONSTRAINT "payout_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_item" ADD CONSTRAINT "payout_item_payout_same_org_fk" FOREIGN KEY ("payout_id","organization_id") REFERENCES "public"."payout"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_item" ADD CONSTRAINT "payout_item_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_one_open_idx" ON "payout" USING btree ("organization_id","partner_organization_id") WHERE "payout"."status" = 'owed';--> statement-breakpoint
CREATE INDEX "payout_org_idx" ON "payout" USING btree ("organization_id","week_of");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_transfer_idx" ON "payout" USING btree ("transfer_code") WHERE "payout"."transfer_code" is not null;--> statement-breakpoint
CREATE INDEX "payout_item_payout_idx" ON "payout_item" USING btree ("payout_id");--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_net_check" CHECK (coalesce("booking_line"."unit_net_pesewas", 0) >= 0);--> statement-breakpoint
ALTER TABLE "payout" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payout_select_member" ON "payout" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payout" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payout" TO authenticated;--> statement-breakpoint
ALTER TABLE "payout_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payout_item_select_member" ON "payout_item" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payout_item" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payout_item" TO authenticated;
