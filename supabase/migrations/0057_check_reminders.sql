CREATE TABLE "check_reminder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"stage" text NOT NULL,
	"partner_organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"expires_on" date NOT NULL,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_reminder_stage_check" CHECK ("check_reminder"."stage" in ('warn', 'day')),
	CONSTRAINT "check_reminder_via_check" CHECK ("check_reminder"."notified_via" is null or "check_reminder"."notified_via" in ('email', 'none'))
);
--> statement-breakpoint
ALTER TABLE "check_reminder" ADD CONSTRAINT "check_reminder_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "check_reminder_org_item_unique" ON "check_reminder" USING btree ("organization_id","item_key");--> statement-breakpoint
CREATE INDEX "check_reminder_unsent_idx" ON "check_reminder" USING btree ("organization_id") WHERE "check_reminder"."notified_at" is null;--> statement-breakpoint
ALTER TABLE "check_reminder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "check_reminder_select_member" ON "check_reminder" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));
