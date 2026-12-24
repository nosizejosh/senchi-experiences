-- Businesses that sign themselves up apply to sell, and 82Brands reviews each
-- one (#68, D291). Only adds: one application per organisation, read through
-- RLS by its own members.
CREATE TABLE "org_application" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text DEFAULT 'host' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"business_type" text,
	"registration_number" text,
	"about" text,
	"area" text,
	"contact_name" text,
	"contact_phone" text,
	"licence" text,
	"licence_file_id" uuid,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"decision_note" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_application_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "org_application_status_check" CHECK ("org_application"."status" in ('draft', 'submitted', 'changes', 'approved', 'declined')),
	CONSTRAINT "org_application_business_check" CHECK ("org_application"."business_type" is null or "org_application"."business_type" in ('person', 'registered')),
	CONSTRAINT "org_application_licence_check" CHECK ("org_application"."licence" is null or "org_application"."licence" in ('have', 'applied', 'none'))
);
--> statement-breakpoint
ALTER TABLE "org_application" ADD CONSTRAINT "org_application_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_application" ADD CONSTRAINT "org_application_submitted_by_user_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_application" ADD CONSTRAINT "org_application_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_application" ADD CONSTRAINT "org_application_licence_same_org_fk" FOREIGN KEY ("licence_file_id","organization_id") REFERENCES "public"."file"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "org_application_status_idx" ON "org_application" USING btree ("status","submitted_at");--> statement-breakpoint
ALTER TABLE "org_application" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "org_application_select_member" ON "org_application" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "org_application" TO postgres;--> statement-breakpoint
GRANT SELECT ON "org_application" TO authenticated;
