CREATE TABLE "interest_signup" (
	"id" uuid PRIMARY KEY NOT NULL,
	"theme_id" uuid NOT NULL,
	"name" text,
	"phone" text,
	"email" text,
	"consent_at" timestamp NOT NULL,
	"consent_offers" boolean DEFAULT false NOT NULL,
	"source" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "interest_signup_contact_check" CHECK ("interest_signup"."phone" is not null or "interest_signup"."email" is not null)
);
--> statement-breakpoint
CREATE TABLE "partner_profile" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_type" text NOT NULL,
	"whatsapp_contact" text,
	"licence_file_id" uuid,
	"licence_expires_on" date,
	"insurance_file_id" uuid,
	"insurance_expires_on" date,
	"safety_file_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"payout_method" text,
	"payout_recipient_ref" text,
	"status" text DEFAULT 'onboarding' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "partner_profile_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "partner_profile_type_check" CHECK ("partner_profile"."partner_type" in ('cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'other')),
	CONSTRAINT "partner_profile_status_check" CHECK ("partner_profile"."status" in ('onboarding', 'active', 'paused', 'ended')),
	CONSTRAINT "partner_profile_payout_method_check" CHECK ("partner_profile"."payout_method" is null or "partner_profile"."payout_method" in ('mobile_money', 'bank'))
);
--> statement-breakpoint
CREATE TABLE "policy_preset" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"deposit_percent" integer DEFAULT 100 NOT NULL,
	"balance_days_before" integer,
	"refund_tiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"free_date_changes" integer DEFAULT 0 NOT NULL,
	"wording" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "policy_preset_slug_unique" UNIQUE("slug"),
	CONSTRAINT "policy_preset_deposit_check" CHECK ("policy_preset"."deposit_percent" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "product" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"supplier_organization_id" uuid NOT NULL,
	"partnership_id" uuid,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"photo_file_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"price_basis" text NOT NULL,
	"net_rate_pesewas" integer,
	"public_price_pesewas" integer,
	"commission_percent" integer,
	"markup_percent" integer DEFAULT 15 NOT NULL,
	"guest_price_pesewas" integer,
	"rate_is_estimate" boolean DEFAULT true NOT NULL,
	"included" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"excluded" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"meeting_point" text,
	"duration_minutes" integer,
	"min_guests" integer DEFAULT 1 NOT NULL,
	"max_guests" integer,
	"notice_hours" integer DEFAULT 24 NOT NULL,
	"daily_instant_allotment" integer DEFAULT 0 NOT NULL,
	"booking_mode" text DEFAULT 'on_request' NOT NULL,
	"partner_cancellation" jsonb,
	"policy_preset_id" uuid,
	"rate_in_writing" boolean DEFAULT false NOT NULL,
	"terms_on_file" boolean DEFAULT false NOT NULL,
	"needs_licence" boolean DEFAULT false NOT NULL,
	"licence_on_file" boolean DEFAULT false NOT NULL,
	"tested_on" date,
	"tested_by" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "product_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "product_kind_check" CHECK ("product"."kind" in ('experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on')),
	CONSTRAINT "product_price_basis_check" CHECK ("product"."price_basis" in ('per_person', 'group', 'car', 'night')),
	CONSTRAINT "product_booking_mode_check" CHECK ("product"."booking_mode" in ('instant', 'on_request', 'quote')),
	CONSTRAINT "product_status_check" CHECK ("product"."status" in ('draft', 'published', 'unpublished')),
	CONSTRAINT "product_money_check" CHECK (coalesce("product"."net_rate_pesewas", 0) >= 0 and coalesce("product"."public_price_pesewas", 0) >= 0 and coalesce("product"."guest_price_pesewas", 0) >= 0),
	CONSTRAINT "product_guests_check" CHECK ("product"."min_guests" >= 1 and ("product"."max_guests" is null or "product"."max_guests" >= "product"."min_guests")),
	CONSTRAINT "product_counts_check" CHECK ("product"."notice_hours" >= 0 and "product"."daily_instant_allotment" >= 0 and "product"."markup_percent" >= 0),
	CONSTRAINT "product_partnership_check" CHECK (("product"."supplier_organization_id" = "product"."organization_id") = ("product"."partnership_id" is null)),
	CONSTRAINT "product_publish_check" CHECK ("product"."status" <> 'published' or ("product"."rate_in_writing" and "product"."terms_on_file" and "product"."tested_on" is not null and "product"."guest_price_pesewas" is not null and (not "product"."needs_licence" or "product"."licence_on_file")))
);
--> statement-breakpoint
CREATE TABLE "schedule_exception" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"closed" boolean DEFAULT true NOT NULL,
	"capacity" integer,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_exception_capacity_check" CHECK ("schedule_exception"."closed" or ("schedule_exception"."capacity" is not null and "schedule_exception"."capacity" >= 0))
);
--> statement-breakpoint
CREATE TABLE "schedule_rule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"days_of_week" smallint[] NOT NULL,
	"start_times" text[] NOT NULL,
	"capacity_per_slot" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_rule_capacity_check" CHECK ("schedule_rule"."capacity_per_slot" > 0),
	CONSTRAINT "schedule_rule_days_check" CHECK (cardinality("schedule_rule"."days_of_week") > 0 and "schedule_rule"."days_of_week" <@ array[0,1,2,3,4,5,6]::smallint[]),
	CONSTRAINT "schedule_rule_dates_check" CHECK ("schedule_rule"."valid_to" is null or "schedule_rule"."valid_to" >= "schedule_rule"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "theme" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'hidden' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"booking_mode" text,
	"policy_preset_slug" text,
	"group_size" jsonb,
	"default_bundle" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"add_ons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"upsell" jsonb,
	"tokens" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"photo_set" text,
	"content" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "theme_slug_unique" UNIQUE("slug"),
	CONSTRAINT "theme_status_check" CHECK ("theme"."status" in ('bookable', 'interest', 'hidden')),
	CONSTRAINT "theme_booking_mode_check" CHECK ("theme"."booking_mode" is null or "theme"."booking_mode" in ('instant', 'on_request', 'quote', 'mixed'))
);
--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "rate_basis" text DEFAULT 'net_rate' NOT NULL;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "commission_percent" integer;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "rates_fixed_until" date;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "confirmation_window_hours" integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "cancellation_scale" jsonb DEFAULT '[{"minDaysBefore":14,"partnerKeepsPercent":0},{"minDaysBefore":7,"partnerKeepsPercent":50},{"minDaysBefore":0,"partnerKeepsPercent":100}]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "guest_data_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "agreement_file_id" uuid;--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "rates_are_estimates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Must exist before product_partnership_match_fk refers to it
ALTER TABLE "partnership" ADD CONSTRAINT "partnership_id_host_partner_unique" UNIQUE("id","host_organization_id","partner_organization_id");--> statement-breakpoint
ALTER TABLE "interest_signup" ADD CONSTRAINT "interest_signup_theme_id_theme_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."theme"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD CONSTRAINT "partner_profile_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD CONSTRAINT "partner_profile_licence_file_id_file_id_fk" FOREIGN KEY ("licence_file_id") REFERENCES "public"."file"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_profile" ADD CONSTRAINT "partner_profile_insurance_file_id_file_id_fk" FOREIGN KEY ("insurance_file_id") REFERENCES "public"."file"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_supplier_organization_id_organization_id_fk" FOREIGN KEY ("supplier_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_policy_preset_id_policy_preset_id_fk" FOREIGN KEY ("policy_preset_id") REFERENCES "public"."policy_preset"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_tested_by_user_id_fk" FOREIGN KEY ("tested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_partnership_match_fk" FOREIGN KEY ("partnership_id","organization_id","supplier_organization_id") REFERENCES "public"."partnership"("id","host_organization_id","partner_organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_exception" ADD CONSTRAINT "schedule_exception_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_exception" ADD CONSTRAINT "schedule_exception_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_org_slug_idx" ON "product" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_exception_product_date_idx" ON "schedule_exception" USING btree ("product_id","on_date");--> statement-breakpoint
ALTER TABLE "partnership" ADD CONSTRAINT "partnership_agreement_file_id_file_id_fk" FOREIGN KEY ("agreement_file_id") REFERENCES "public"."file"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- ===========================================================================
-- Row-level security (D24, issue #22). The server writes with the owner
-- connection after its own permission checks; RLS limits what a signed-in
-- tenant connection can read. docs/code/20-catalogue-schema.md
-- ===========================================================================
-- Is the signed-in user a member of a host this partner supplies?
CREATE OR REPLACE FUNCTION rls.is_member_of_partners_host(partner_org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM partnership p
    JOIN member m ON m.organization_id = p.host_organization_id
    WHERE p.partner_organization_id::text = partner_org_id
    AND m.user_id::text = rls.user_id()
  )
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rls.is_member_of_partners_host(text) TO authenticated;--> statement-breakpoint
-- Platform-wide content: anyone may read themes and policy presets
ALTER TABLE "theme" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "theme_select_all" ON "theme" FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
GRANT ALL ON "theme" TO postgres;--> statement-breakpoint
GRANT SELECT ON "theme" TO anon, authenticated;--> statement-breakpoint
ALTER TABLE "policy_preset" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "policy_preset_select_all" ON "policy_preset" FOR SELECT TO anon, authenticated USING (true);--> statement-breakpoint
GRANT ALL ON "policy_preset" TO postgres;--> statement-breakpoint
GRANT SELECT ON "policy_preset" TO anon, authenticated;--> statement-breakpoint
-- Guest contact details: no tenant policy at all; the server alone reads them
ALTER TABLE "interest_signup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "interest_signup" TO postgres;--> statement-breakpoint
-- Partner profile: the partner's own members, and members of hosts it supplies
ALTER TABLE "partner_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "partner_profile_select_member" ON "partner_profile" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR rls.is_member_of_partners_host(organization_id::text));--> statement-breakpoint
GRANT ALL ON "partner_profile" TO postgres;--> statement-breakpoint
GRANT SELECT ON "partner_profile" TO authenticated;--> statement-breakpoint
-- Product: the host that lists it and the organisation that supplies it
ALTER TABLE "product" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "product_select_member" ON "product" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR rls.is_org_member(supplier_organization_id::text));--> statement-breakpoint
GRANT ALL ON "product" TO postgres;--> statement-breakpoint
GRANT SELECT ON "product" TO authenticated;--> statement-breakpoint
-- Schedules: the host, and the supplier of the product
ALTER TABLE "schedule_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "schedule_rule_select_member" ON "schedule_rule" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR EXISTS (SELECT 1 FROM product p WHERE p.id = product_id AND rls.is_org_member(p.supplier_organization_id::text)));--> statement-breakpoint
GRANT ALL ON "schedule_rule" TO postgres;--> statement-breakpoint
GRANT SELECT ON "schedule_rule" TO authenticated;--> statement-breakpoint
ALTER TABLE "schedule_exception" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "schedule_exception_select_member" ON "schedule_exception" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text) OR EXISTS (SELECT 1 FROM product p WHERE p.id = product_id AND rls.is_org_member(p.supplier_organization_id::text)));--> statement-breakpoint
GRANT ALL ON "schedule_exception" TO postgres;--> statement-breakpoint
GRANT SELECT ON "schedule_exception" TO authenticated;
