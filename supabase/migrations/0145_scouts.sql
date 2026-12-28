CREATE TABLE "field_area" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"radius_metres" integer NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_area_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "field_area_pin_check" CHECK ("field_area"."lat" between -90 and 90 and "field_area"."lng" between -180 and 180),
	CONSTRAINT "field_area_radius_check" CHECK ("field_area"."radius_metres" between 100 and 100000)
);
--> statement-breakpoint
CREATE TABLE "field_area_scout" (
	"area_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_area_scout_pk" PRIMARY KEY("area_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "field_prospect" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"scout_id" uuid,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"contact_name" text,
	"contact_phone" text,
	"note" text,
	"status" text DEFAULT 'found' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"found_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_prospect_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "field_prospect_status_check" CHECK ("field_prospect"."status" in ('found', 'talking', 'agreed', 'declined')),
	CONSTRAINT "field_prospect_pin_check" CHECK ("field_prospect"."lat" between -90 and 90 and "field_prospect"."lng" between -180 and 180)
);
--> statement-breakpoint
CREATE TABLE "field_visit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"scout_id" uuid,
	"outcome" text NOT NULL,
	"note" text,
	"visited_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_visit_outcome_check" CHECK ("field_visit"."outcome" in ('met', 'away', 'agreed', 'declined'))
);
--> statement-breakpoint
ALTER TABLE "field_area" ADD CONSTRAINT "field_area_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_area" ADD CONSTRAINT "field_area_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_area_scout" ADD CONSTRAINT "field_area_scout_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_area_scout" ADD CONSTRAINT "field_area_scout_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_area_scout" ADD CONSTRAINT "field_area_scout_area_same_org_fk" FOREIGN KEY ("area_id","organization_id") REFERENCES "public"."field_area"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_prospect" ADD CONSTRAINT "field_prospect_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_prospect" ADD CONSTRAINT "field_prospect_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_prospect" ADD CONSTRAINT "field_prospect_area_same_org_fk" FOREIGN KEY ("area_id","organization_id") REFERENCES "public"."field_area"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_visit" ADD CONSTRAINT "field_visit_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_visit" ADD CONSTRAINT "field_visit_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_visit" ADD CONSTRAINT "field_visit_prospect_same_org_fk" FOREIGN KEY ("prospect_id","organization_id") REFERENCES "public"."field_prospect"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "field_area_name_idx" ON "field_area" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE INDEX "field_area_scout_user_idx" ON "field_area_scout" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "field_prospect_scout_idx" ON "field_prospect" USING btree ("scout_id","updated_at");--> statement-breakpoint
CREATE INDEX "field_prospect_phone_idx" ON "field_prospect" USING btree ("organization_id","contact_phone");--> statement-breakpoint
CREATE INDEX "field_prospect_area_idx" ON "field_prospect" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "field_visit_prospect_idx" ON "field_visit" USING btree ("prospect_id","visited_at");--> statement-breakpoint
-- #1102, D441: a scout is in the organisation but isn't one of its people, nor is any role nobody has
-- defined. Every policy that asks about membership asks one of these three, so changing them here closes
-- all of them at once. server/utils/permissions.ts TEAM_ROLES keeps the same list.
CREATE OR REPLACE FUNCTION rls.is_team_role(held text) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path = public, rls, pg_temp
AS $$
  SELECT string_to_array(replace(coalesce(held, ''), ' ', ''), ',') && ARRAY['owner', 'admin', 'member', 'viewer']
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rls.is_team_role(text) TO authenticated;--> statement-breakpoint
CREATE OR REPLACE FUNCTION rls.is_org_member(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM member
    WHERE member.organization_id::text = org_id
    AND member.user_id::text = rls.user_id()
    AND rls.is_team_role(member.role)
  )
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION rls.user_org_ids() RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT organization_id::text FROM member
  WHERE user_id::text = rls.user_id()
  AND rls.is_team_role(role)
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION rls.is_member_of_partners_host(partner_org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM partnership p
    JOIN member m ON m.organization_id = p.host_organization_id
    WHERE p.partner_organization_id::text = partner_org_id
    AND m.user_id::text = rls.user_id()
    AND rls.is_team_role(m.role)
  )
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION rls.is_org_scout(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM member
    WHERE member.organization_id::text = org_id
    AND member.user_id::text = rls.user_id()
    AND 'scout' = ANY (string_to_array(replace(member.role, ' ', ''), ','))
  )
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rls.is_org_scout(text) TO authenticated;--> statement-breakpoint
-- A scout reads their own areas, prospects and visits while they are a scout; the organisation's owners and
-- admins read all of them; its members none (contacts are in them). Only the server writes.
ALTER TABLE "field_area" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_area_scout" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_prospect" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_visit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "field_area_scout_select" ON "field_area_scout" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR (user_id::text = rls.user_id() AND rls.is_org_scout(organization_id::text)));--> statement-breakpoint
CREATE POLICY "field_area_select" ON "field_area" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR EXISTS (SELECT 1 FROM "field_area_scout" s WHERE s.area_id = "field_area".id AND s.user_id::text = rls.user_id()));--> statement-breakpoint
CREATE POLICY "field_prospect_select" ON "field_prospect" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR (scout_id::text = rls.user_id() AND rls.is_org_scout(organization_id::text)));--> statement-breakpoint
CREATE POLICY "field_visit_select" ON "field_visit" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR EXISTS (SELECT 1 FROM "field_prospect" p WHERE p.id = "field_visit".prospect_id AND p.scout_id::text = rls.user_id()));--> statement-breakpoint
GRANT ALL ON "field_area" TO postgres;--> statement-breakpoint
GRANT ALL ON "field_area_scout" TO postgres;--> statement-breakpoint
GRANT ALL ON "field_prospect" TO postgres;--> statement-breakpoint
GRANT ALL ON "field_visit" TO postgres;
--> statement-breakpoint
GRANT SELECT ON "field_area", "field_area_scout", "field_prospect", "field_visit" TO authenticated;
