CREATE TABLE "host_push" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_push_ended_check" CHECK (("host_push"."ended_at" is null) = ("host_push"."ended_why" is null) and ("host_push"."ended_why" is null or "host_push"."ended_why" in ('gone', 'off', 'left')))
);
--> statement-breakpoint
CREATE TABLE "stay_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"status" text DEFAULT 'awaiting_payment' NOT NULL,
	"ended_reason" text,
	"total_pesewas" integer NOT NULL,
	"note" text,
	"hold_until" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"applied_payment_id" uuid,
	"notified_at" timestamp with time zone,
	"late_told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stay_order_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "stay_order_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "stay_order_status_check" CHECK ("stay_order"."status" in ('awaiting_payment', 'paid', 'ended') and ("stay_order"."status" = 'ended') = ("stay_order"."ended_reason" is not null)),
	CONSTRAINT "stay_order_ended_check" CHECK ("stay_order"."ended_reason" is null or "stay_order"."ended_reason" in ('unpaid', 'full', 'replaced', 'booking_ended')),
	CONSTRAINT "stay_order_paid_check" CHECK (("stay_order"."status" = 'paid') = ("stay_order"."applied_payment_id" is not null)),
	CONSTRAINT "stay_order_money_check" CHECK ("stay_order"."total_pesewas" > 0),
	CONSTRAINT "stay_order_note_check" CHECK (char_length(coalesce("stay_order"."note", '')) <= 300)
);
--> statement-breakpoint
CREATE TABLE "stay_order_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_organization_id" uuid NOT NULL,
	"product_slug" text NOT NULL,
	"label" text NOT NULL,
	"price_basis" text NOT NULL,
	"on_date" date NOT NULL,
	"start_time" text DEFAULT '' NOT NULL,
	"people" integer NOT NULL,
	"units" integer NOT NULL,
	"unit_label" text NOT NULL,
	"unit_price_pesewas" integer NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"unit_net_pesewas" integer,
	"partner_terms" jsonb,
	"refund_tiers" jsonb,
	"booking_line_id" uuid,
	"status" text DEFAULT 'waiting' NOT NULL,
	"status_at" timestamp with time zone,
	"cant_reason" text,
	"refund_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stay_order_item_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "stay_order_item_status_check" CHECK ("stay_order_item"."status" in ('waiting', 'new', 'seen', 'on_way', 'done', 'cant')),
	CONSTRAINT "stay_order_item_cant_check" CHECK (("stay_order_item"."status" = 'cant') = ("stay_order_item"."cant_reason" is not null) and ("stay_order_item"."cant_reason" is null or "stay_order_item"."cant_reason" in ('cook', 'time', 'stock', 'other')) and ("stay_order_item"."refund_id" is null or "stay_order_item"."status" = 'cant')),
	CONSTRAINT "stay_order_item_money_check" CHECK ("stay_order_item"."amount_pesewas" > 0 and "stay_order_item"."unit_price_pesewas" > 0 and "stay_order_item"."units" > 0 and "stay_order_item"."people" > 0),
	CONSTRAINT "stay_order_item_time_check" CHECK ("stay_order_item"."start_time" = '' or "stay_order_item"."start_time" ~ '^[0-2][0-9]:[0-5][0-9]$')
);
--> statement-breakpoint
CREATE TABLE "stay_tap" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"item_id" uuid,
	"line_id" uuid,
	"kind" text NOT NULL,
	"tapped_at" timestamp with time zone NOT NULL,
	"result" text NOT NULL,
	"by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stay_tap_kind_check" CHECK (("stay_tap"."kind" in ('seen', 'on_way', 'done', 'cant') and "stay_tap"."item_id" is not null and "stay_tap"."line_id" is null) or ("stay_tap"."kind" in ('arrived', 'left') and "stay_tap"."line_id" is not null and "stay_tap"."item_id" is null)),
	CONSTRAINT "stay_tap_result_check" CHECK ("stay_tap"."result" in ('applied', 'too_late'))
);
--> statement-breakpoint
CREATE TABLE "stay_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"label" text NOT NULL,
	"code" text NOT NULL,
	"code_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stay_unit_code_unique" UNIQUE("code"),
	CONSTRAINT "stay_unit_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "stay_unit_label_check" CHECK (char_length("stay_unit"."label") between 1 and 12),
	CONSTRAINT "stay_unit_code_check" CHECK ("stay_unit"."code" ~ '^[A-HJ-NP-Z2-9]{12}$')
);
--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "in_stay" text DEFAULT 'no' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "in_stay_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "stay_order_id" uuid;--> statement-breakpoint
ALTER TABLE "hold" ADD COLUMN "stay_order_item_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "stay_order_id" uuid;--> statement-breakpoint
ALTER TABLE "host_push" ADD CONSTRAINT "host_push_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_push" ADD CONSTRAINT "host_push_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order" ADD CONSTRAINT "stay_order_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order" ADD CONSTRAINT "stay_order_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order" ADD CONSTRAINT "stay_order_unit_same_org_fk" FOREIGN KEY ("unit_id","organization_id") REFERENCES "public"."stay_unit"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_supplier_organization_id_organization_id_fk" FOREIGN KEY ("supplier_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_order_same_org_fk" FOREIGN KEY ("order_id","organization_id") REFERENCES "public"."stay_order"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_tap" ADD CONSTRAINT "stay_tap_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_tap" ADD CONSTRAINT "stay_tap_by_user_id_user_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_tap" ADD CONSTRAINT "stay_tap_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_tap" ADD CONSTRAINT "stay_tap_item_same_org_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."stay_order_item"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_tap" ADD CONSTRAINT "stay_tap_line_same_org_fk" FOREIGN KEY ("line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_unit" ADD CONSTRAINT "stay_unit_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_unit" ADD CONSTRAINT "stay_unit_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "host_push_live_idx" ON "host_push" USING btree ("organization_id","endpoint") WHERE "host_push"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "host_push_user_idx" ON "host_push" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stay_order_booking_idx" ON "stay_order" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "stay_order_waiting_idx" ON "stay_order" USING btree ("hold_until") WHERE "stay_order"."status" = 'awaiting_payment';--> statement-breakpoint
CREATE INDEX "stay_order_item_order_idx" ON "stay_order_item" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "stay_order_item_day_idx" ON "stay_order_item" USING btree ("organization_id","on_date");--> statement-breakpoint
CREATE INDEX "stay_tap_line_idx" ON "stay_tap" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "stay_tap_item_idx" ON "stay_tap" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stay_unit_product_idx" ON "stay_unit" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "hold_stay_order_item_idx" ON "hold" USING btree ("stay_order_item_id") WHERE "hold"."stay_order_item_id" is not null;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_in_stay_check" CHECK ("product"."in_stay" in ('no', 'also', 'only') and ("product"."in_stay" = 'no' or "product"."kind" <> 'stay_night'));--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_in_stay_check" CHECK ("booking"."in_stay_pesewas" >= 0 and ("booking"."in_stay_pesewas" = 0 or "booking"."in_stay_pesewas" <= "booking"."total_pesewas"));--> statement-breakpoint
-- In-stay ordering belongs to the host (D24): its members read it; only the server writes (#66, D310 to D313)
ALTER TABLE "stay_unit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "stay_unit_select_member" ON "stay_unit" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "stay_unit" TO postgres;--> statement-breakpoint
GRANT SELECT ON "stay_unit" TO authenticated;--> statement-breakpoint
ALTER TABLE "stay_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "stay_order_select_member" ON "stay_order" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "stay_order" TO postgres;--> statement-breakpoint
GRANT SELECT ON "stay_order" TO authenticated;--> statement-breakpoint
ALTER TABLE "stay_order_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "stay_order_item_select_member" ON "stay_order_item" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "stay_order_item" TO postgres;--> statement-breakpoint
GRANT SELECT ON "stay_order_item" TO authenticated;--> statement-breakpoint
ALTER TABLE "stay_tap" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "stay_tap_select_member" ON "stay_tap" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "stay_tap" TO postgres;--> statement-breakpoint
GRANT SELECT ON "stay_tap" TO authenticated;--> statement-breakpoint
-- A phone's push address and keys: the server's alone, no policy
ALTER TABLE "host_push" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "host_push" TO postgres;
