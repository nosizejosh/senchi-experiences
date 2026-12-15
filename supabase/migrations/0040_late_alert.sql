CREATE TABLE "late_alert" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"kind" text NOT NULL,
	"booking_code" text NOT NULL,
	"what" text NOT NULL,
	"due" text NOT NULL,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "late_alert_kind_check" CHECK ("late_alert"."kind" in ('partner', 'quote_request', 'quote', 'balance')),
	CONSTRAINT "late_alert_via_check" CHECK ("late_alert"."notified_via" is null or "late_alert"."notified_via" in ('email', 'none'))
);
--> statement-breakpoint
ALTER TABLE "late_alert" ADD CONSTRAINT "late_alert_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "late_alert_org_item_unique" ON "late_alert" USING btree ("organization_id","item_key");--> statement-breakpoint
CREATE INDEX "late_alert_unsent_idx" ON "late_alert" USING btree ("organization_id") WHERE "late_alert"."notified_at" is null;--> statement-breakpoint
ALTER TABLE "late_alert" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "late_alert_select_member" ON "late_alert" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));
