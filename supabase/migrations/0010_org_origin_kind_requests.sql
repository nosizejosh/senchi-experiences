CREATE TABLE "org_kind_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"requested_kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"note" text,
	"requested_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "joined_as" text DEFAULT 'host' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "joined_via" text DEFAULT 'platform' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "host_since" timestamp;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "partner_since" timestamp;--> statement-breakpoint
ALTER TABLE "org_kind_request" ADD CONSTRAINT "org_kind_request_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_kind_request" ADD CONSTRAINT "org_kind_request_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_kind_request" ADD CONSTRAINT "org_kind_request_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- D25: backfill how existing organisations joined
UPDATE "organization" SET "joined_as" = 'platform', "joined_via" = 'bootstrap' WHERE "is_platform";--> statement-breakpoint
UPDATE "organization" SET "host_since" = "created_at" WHERE "is_host" AND "host_since" IS NULL;--> statement-breakpoint
UPDATE "organization" SET "partner_since" = "created_at" WHERE "is_partner" AND "partner_since" IS NULL;--> statement-breakpoint
ALTER TABLE "org_kind_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "org_kind_request_select_member" ON "org_kind_request" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "org_kind_request" TO postgres;--> statement-breakpoint
GRANT SELECT ON "org_kind_request" TO authenticated;
