CREATE TABLE "affiliate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"partner_organization_id" uuid,
	"share_kind" text,
	"share_value" integer,
	"payout_recipient_ref" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_slug_unique" UNIQUE("slug"),
	CONSTRAINT "affiliate_slug_check" CHECK ("affiliate"."slug" ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
	CONSTRAINT "affiliate_share_check" CHECK (("affiliate"."share_kind" is null and "affiliate"."share_value" is null) or ("affiliate"."share_kind" in ('margin_percent', 'fixed') and "affiliate"."share_value" >= 0))
);
--> statement-breakpoint
CREATE TABLE "affiliate_earning" (
	"id" uuid PRIMARY KEY NOT NULL,
	"affiliate_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"booking_code" text NOT NULL,
	"on_date" date NOT NULL,
	"margin_pesewas" integer NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"status" text DEFAULT 'owed' NOT NULL,
	"paid_at" timestamp with time zone,
	"reference" text,
	"paid_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_earning_booking_unique" UNIQUE("booking_id"),
	CONSTRAINT "affiliate_earning_status_check" CHECK ("affiliate_earning"."status" in ('owed', 'paid')),
	CONSTRAINT "affiliate_earning_money_check" CHECK ("affiliate_earning"."amount_pesewas" >= 0)
);
--> statement-breakpoint
CREATE TABLE "gift_card" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text,
	"code_last4" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'sale' NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"balance_pesewas" integer DEFAULT 0 NOT NULL,
	"valid_until" date NOT NULL,
	"refund_until" date,
	"extend_days" smallint NOT NULL,
	"host_ids" jsonb,
	"recipient_name" text,
	"note" text,
	"from_name" text,
	"send_to" text,
	"purchase_reference" text,
	"purchase_attempt" smallint DEFAULT 1 NOT NULL,
	"authorization_url" text,
	"paystack_transaction_id" bigint,
	"buyer_refund_paystack_id" bigint,
	"referral_code" text,
	"issued_at" timestamp with time zone,
	"frozen_at" timestamp with time zone,
	"frozen_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_card_code_unique" UNIQUE("code"),
	CONSTRAINT "gift_card_purchase_reference_unique" UNIQUE("purchase_reference"),
	CONSTRAINT "gift_card_buyer_refund_paystack_id_unique" UNIQUE("buyer_refund_paystack_id"),
	CONSTRAINT "gift_card_status_check" CHECK ("gift_card"."status" in ('pending', 'active', 'frozen', 'refunding', 'refunded', 'failed', 'mismatch')),
	CONSTRAINT "gift_card_source_check" CHECK ("gift_card"."source" in ('sale', 'referral')),
	CONSTRAINT "gift_card_money_check" CHECK ("gift_card"."amount_pesewas" > 0 and "gift_card"."balance_pesewas" >= 0 and "gift_card"."balance_pesewas" <= "gift_card"."amount_pesewas"),
	CONSTRAINT "gift_card_code_check" CHECK ("gift_card"."code" is null or "gift_card"."code" ~ '^SNX-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$')
);
--> statement-breakpoint
CREATE TABLE "gift_card_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"gift_card_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"balance_after_pesewas" integer NOT NULL,
	"booking_code" text,
	"payment_id" uuid,
	"refund_id" uuid,
	"reason" text,
	"by_user" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_card_entry_refund_id_unique" UNIQUE("refund_id"),
	CONSTRAINT "gift_card_entry_kind_check" CHECK ("gift_card_entry"."kind" in ('issue', 'spend', 'refund_back', 'buyer_refund', 'freeze', 'unfreeze'))
);
--> statement-breakpoint
CREATE TABLE "setting_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	"reason" text NOT NULL,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "affiliate_id" uuid;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "code_terms" jsonb;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "referral_settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "method" text DEFAULT 'paystack' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "gift_card_id" uuid;--> statement-breakpoint
ALTER TABLE "promo_code" ADD COLUMN "kind" text DEFAULT 'offer' NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_code" ADD COLUMN "owner_booking_id" uuid;--> statement-breakpoint
ALTER TABLE "promo_code" ADD COLUMN "affiliate_id" uuid;--> statement-breakpoint
ALTER TABLE "promo_code" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD CONSTRAINT "affiliate_earning_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD CONSTRAINT "affiliate_earning_paid_by_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_card_entry" ADD CONSTRAINT "gift_card_entry_gift_card_id_gift_card_id_fk" FOREIGN KEY ("gift_card_id") REFERENCES "public"."gift_card"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_card_entry" ADD CONSTRAINT "gift_card_entry_by_user_user_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setting_change" ADD CONSTRAINT "setting_change_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_earning_affiliate_idx" ON "affiliate_earning" USING btree ("affiliate_id","status");--> statement-breakpoint
CREATE INDEX "gift_card_send_to_idx" ON "gift_card" USING btree ("send_to","created_at");--> statement-breakpoint
CREATE INDEX "gift_card_entry_card_idx" ON "gift_card_entry" USING btree ("gift_card_id","created_at");--> statement-breakpoint
CREATE INDEX "setting_change_key_idx" ON "setting_change" USING btree ("key","created_at");--> statement-breakpoint
CREATE INDEX "promo_code_owner_idx" ON "promo_code" USING btree ("owner_booking_id");--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_method_check" CHECK ("payment"."method" in ('paystack', 'gift_card') and ("payment"."method" = 'paystack') = ("payment"."gift_card_id" is null));--> statement-breakpoint
ALTER TABLE "promo_code" ADD CONSTRAINT "promo_code_kind_check" CHECK ("promo_code"."kind" in ('offer', 'referral', 'affiliate'));--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_gift_card_fk" FOREIGN KEY ("gift_card_id") REFERENCES "public"."gift_card"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Platform tables written only by the server (#62, D170, D171): RLS on, no policies, like platform_setting
ALTER TABLE "setting_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "gift_card" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "gift_card_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "affiliate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ENABLE ROW LEVEL SECURITY;
