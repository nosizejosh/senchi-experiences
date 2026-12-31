CREATE TABLE "scout_pay_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"on_date" date NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"field_days" smallint,
	"verify_id" uuid,
	"prospect_id" uuid,
	"partner_organization_id" uuid,
	"booking_code" text,
	"takes_back_id" uuid,
	"why" text,
	"created_by" uuid,
	"payout_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scout_pay_line_kind_check" CHECK ("scout_pay_line"."kind" in ('base', 'transport', 'partner', 'first_booking', 'claw_back')),
	CONSTRAINT "scout_pay_line_amount_check" CHECK (("scout_pay_line"."kind" = 'claw_back' and "scout_pay_line"."amount_pesewas" < 0) or ("scout_pay_line"."kind" <> 'claw_back' and "scout_pay_line"."amount_pesewas" > 0)),
	CONSTRAINT "scout_pay_line_days_check" CHECK (("scout_pay_line"."kind" in ('base', 'transport')) = ("scout_pay_line"."field_days" is not null)),
	CONSTRAINT "scout_pay_line_back_check" CHECK (("scout_pay_line"."kind" = 'claw_back') = ("scout_pay_line"."takes_back_id" is not null) and ("scout_pay_line"."kind" = 'claw_back') = ("scout_pay_line"."why" is not null) and ("scout_pay_line"."why" is null or "scout_pay_line"."why" in ('false_details', 'never_agreed'))),
	CONSTRAINT "scout_pay_line_booking_check" CHECK (("scout_pay_line"."kind" = 'first_booking') = ("scout_pay_line"."booking_code" is not null))
);
--> statement-breakpoint
ALTER TABLE "affiliate" ADD COLUMN "scout_id" uuid;--> statement-breakpoint
ALTER TABLE "field_verify" ADD COLUMN "live_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_verify_id_field_verify_id_fk" FOREIGN KEY ("verify_id") REFERENCES "public"."field_verify"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_prospect_id_field_prospect_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."field_prospect"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_takes_back_id_scout_pay_line_id_fk" FOREIGN KEY ("takes_back_id") REFERENCES "public"."scout_pay_line"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_pay_line" ADD CONSTRAINT "scout_pay_line_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scout_pay_line_month_idx" ON "scout_pay_line" USING btree ("affiliate_id","kind","on_date") WHERE "scout_pay_line"."kind" in ('base', 'transport');--> statement-breakpoint
CREATE UNIQUE INDEX "scout_pay_line_partner_idx" ON "scout_pay_line" USING btree ("verify_id") WHERE "scout_pay_line"."kind" = 'partner';--> statement-breakpoint
CREATE UNIQUE INDEX "scout_pay_line_booking_idx" ON "scout_pay_line" USING btree ("partner_organization_id") WHERE "scout_pay_line"."kind" = 'first_booking';--> statement-breakpoint
CREATE UNIQUE INDEX "scout_pay_line_back_idx" ON "scout_pay_line" USING btree ("takes_back_id");--> statement-breakpoint
CREATE INDEX "scout_pay_line_payee_idx" ON "scout_pay_line" USING btree ("affiliate_id","on_date");--> statement-breakpoint
CREATE INDEX "scout_pay_line_payout_idx" ON "scout_pay_line" USING btree ("payout_id");--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_scout_id_unique" UNIQUE("scout_id");--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_scout_check" CHECK ("affiliate"."scout_id" is null or ("affiliate"."organiser_id" is null and "affiliate"."partner_organization_id" is null));--> statement-breakpoint
-- #1107, D503: what a scout earned is money. No policy: nobody reads a row through the database; System → Scouts' pay reads it on the server, sys-admins only.
ALTER TABLE "scout_pay_line" ENABLE ROW LEVEL SECURITY;
