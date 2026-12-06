CREATE TABLE "booking" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"theme_id" uuid,
	"theme_slug" text NOT NULL,
	"status" text NOT NULL,
	"on_date" date NOT NULL,
	"nights" smallint,
	"guests" smallint NOT NULL,
	"currency" text DEFAULT 'GHS' NOT NULL,
	"total_pesewas" integer,
	"deposit_pesewas" integer,
	"balance_pesewas" integer,
	"balance_due_date" date,
	"policy" jsonb,
	"hold_expires_at" timestamp with time zone,
	"contact_name" text NOT NULL,
	"contact_phone" text,
	"contact_email" text,
	"terms_accepted_at" timestamp with time zone NOT NULL,
	"created_via" text DEFAULT 'guest' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_code_unique" UNIQUE("code"),
	CONSTRAINT "booking_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "booking_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "booking_status_check" CHECK ("booking"."status" in ('requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired')),
	CONSTRAINT "booking_money_check" CHECK (coalesce("booking"."total_pesewas", 0) >= 0 and coalesce("booking"."deposit_pesewas", 0) >= 0 and coalesce("booking"."balance_pesewas", 0) >= 0),
	CONSTRAINT "booking_guests_check" CHECK ("booking"."guests" between 1 and 200 and ("booking"."nights" is null or "booking"."nights" between 1 and 30)),
	CONSTRAINT "booking_contact_check" CHECK ("booking"."contact_phone" is not null or "booking"."contact_email" is not null),
	CONSTRAINT "booking_created_via_check" CHECK ("booking"."created_via" in ('guest', 'admin', 'agent')),
	CONSTRAINT "booking_awaiting_payment_check" CHECK ("booking"."status" <> 'awaiting_payment' or ("booking"."total_pesewas" is not null and "booking"."deposit_pesewas" is not null and "booking"."hold_expires_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "booking_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"product_id" uuid,
	"supplier_organization_id" uuid,
	"product_slug" text NOT NULL,
	"label" text NOT NULL,
	"price_basis" text,
	"booking_mode" text NOT NULL,
	"sort_order" smallint NOT NULL,
	"day" smallint DEFAULT 0 NOT NULL,
	"on_date" date NOT NULL,
	"start_time" text DEFAULT '' NOT NULL,
	"units" integer,
	"unit_label" text,
	"unit_price_pesewas" integer,
	"amount_pesewas" integer,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_line_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "booking_line_status_check" CHECK ("booking_line"."status" in ('held', 'requested', 'to_price', 'accepted', 'declined', 'cancelled')),
	CONSTRAINT "booking_line_mode_check" CHECK ("booking_line"."booking_mode" in ('instant', 'on_request', 'quote')),
	CONSTRAINT "booking_line_money_check" CHECK (coalesce("booking_line"."unit_price_pesewas", 0) >= 0 and coalesce("booking_line"."amount_pesewas", 0) >= 0 and coalesce("booking_line"."units", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "hold" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"slot_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hold_quantity_check" CHECK ("hold"."quantity" > 0),
	CONSTRAINT "hold_status_check" CHECK ("hold"."status" in ('active', 'converted', 'released', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_theme_id_theme_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."theme"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_supplier_organization_id_organization_id_fk" FOREIGN KEY ("supplier_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_slot_id_slot_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."slot"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_status_hold_idx" ON "booking" USING btree ("status","hold_expires_at");--> statement-breakpoint
CREATE INDEX "booking_line_booking_idx" ON "booking_line" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "hold_slot_active_idx" ON "hold" USING btree ("slot_id") WHERE "hold"."status" = 'active';--> statement-breakpoint
CREATE INDEX "hold_booking_idx" ON "hold" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "hold_expiry_idx" ON "hold" USING btree ("expires_at") WHERE "hold"."status" = 'active';--> statement-breakpoint
-- Bookings belong to the host (D24): its members read them; only the server writes
ALTER TABLE "booking" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "booking_select_member" ON "booking" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "booking" TO postgres;--> statement-breakpoint
GRANT SELECT ON "booking" TO authenticated;--> statement-breakpoint
-- Lines: the host, and the organisation that supplies the line (no guest contact on a line)
ALTER TABLE "booking_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "booking_line_select_member" ON "booking_line" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR rls.is_org_member(supplier_organization_id::text));--> statement-breakpoint
GRANT ALL ON "booking_line" TO postgres;--> statement-breakpoint
GRANT SELECT ON "booking_line" TO authenticated;--> statement-breakpoint
ALTER TABLE "hold" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "hold_select_member" ON "hold" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "hold" TO postgres;--> statement-breakpoint
GRANT SELECT ON "hold" TO authenticated;
