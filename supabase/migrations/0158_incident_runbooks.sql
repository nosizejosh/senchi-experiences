CREATE TABLE "runbook_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"reason" text NOT NULL,
	"made_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runbook_version_once" UNIQUE("organization_id","kind","version"),
	CONSTRAINT "runbook_version_check" CHECK ("runbook_version"."kind" in ('medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint', 'emergency') and "runbook_version"."version" > 0 and char_length("runbook_version"."reason") between 3 and 300 and jsonb_typeof("runbook_version"."content") = 'object')
);
--> statement-breakpoint
CREATE TABLE "trip_incident" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"booking_code" text NOT NULL,
	"line_id" uuid NOT NULL,
	"partner_id" uuid,
	"product_id" uuid,
	"stop" text NOT NULL,
	"on_date" date NOT NULL,
	"start_time" text NOT NULL,
	"kind" text NOT NULL,
	"told_at" timestamp with time zone NOT NULL,
	"opened_by" uuid,
	"answered_at" timestamp with time zone,
	"answered_by" uuid,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"fault" text,
	"outcome" text,
	"runbook_version" integer NOT NULL,
	"steps" jsonb NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_incident_check" CHECK ("trip_incident"."kind" in ('medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint') and ("trip_incident"."fault" is null or "trip_incident"."fault" in ('partner', 'us', 'guest', 'weather', 'nobody')) and ("trip_incident"."closed_at" is null or ("trip_incident"."fault" is not null and "trip_incident"."answered_at" is not null)) and ("trip_incident"."answered_at" is null or "trip_incident"."answered_at" >= "trip_incident"."told_at"))
);
--> statement-breakpoint
CREATE TABLE "trip_incident_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"what" text NOT NULL,
	"step" text,
	"words" text,
	"facts" jsonb,
	"by_user" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_incident_event_check" CHECK ("trip_incident_event"."what" in ('opened', 'answered', 'step_done', 'step_undone', 'message', 'refund_asked', 'note', 'told', 'closed', 'reopened') and ("trip_incident_event"."words" is null or char_length("trip_incident_event"."words") <= 1000))
);
--> statement-breakpoint
ALTER TABLE "runbook_version" ADD CONSTRAINT "runbook_version_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runbook_version" ADD CONSTRAINT "runbook_version_made_by_user_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_line_id_booking_line_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."booking_line"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_partner_id_organization_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_opened_by_user_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_answered_by_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident" ADD CONSTRAINT "trip_incident_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident_event" ADD CONSTRAINT "trip_incident_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident_event" ADD CONSTRAINT "trip_incident_event_incident_id_trip_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."trip_incident"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_incident_event" ADD CONSTRAINT "trip_incident_event_by_user_user_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trip_incident_open_once" ON "trip_incident" USING btree ("line_id","kind") WHERE "trip_incident"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "trip_incident_told_idx" ON "trip_incident" USING btree ("told_at");--> statement-breakpoint
CREATE INDEX "trip_incident_partner_idx" ON "trip_incident" USING btree ("partner_id","told_at");--> statement-breakpoint
CREATE INDEX "trip_incident_event_idx" ON "trip_incident_event" USING btree ("incident_id","at");--> statement-breakpoint
-- #1113, D476: runbooks with emergency numbers, and what went wrong on a trip with what people typed about it, so RLS is on with no policy: only the server reads and writes them
ALTER TABLE "runbook_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trip_incident" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trip_incident_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "runbook_version", "trip_incident", "trip_incident_event" TO postgres;
