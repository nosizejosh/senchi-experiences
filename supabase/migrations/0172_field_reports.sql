CREATE TABLE "field_check_in" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"scout_id" uuid,
	"going" text,
	"phone" text,
	"lat" double precision,
	"lng" double precision,
	"in_at" timestamp with time zone NOT NULL,
	"back_by" timestamp with time zone NOT NULL,
	"missed_at" timestamp with time zone,
	"out_at" timestamp with time zone,
	"out_how" text,
	"out_by" uuid,
	"out_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_check_in_words_check" CHECK (coalesce(char_length("field_check_in"."going"), 0) <= 200 and coalesce(char_length("field_check_in"."out_note"), 0) <= 1000),
	CONSTRAINT "field_check_in_pin_check" CHECK (("field_check_in"."lat" is null) = ("field_check_in"."lng" is null) and ("field_check_in"."lat" is null or ("field_check_in"."lat" between -90 and 90 and "field_check_in"."lng" between -180 and 180))),
	CONSTRAINT "field_check_in_out_check" CHECK (("field_check_in"."out_at" is null) = ("field_check_in"."out_how" is null) and ("field_check_in"."out_how" is null or "field_check_in"."out_how" in ('scout', 'again', 'desk')) and ("field_check_in"."out_how" is distinct from 'desk' or "field_check_in"."out_note" is not null))
);
--> statement-breakpoint
CREATE TABLE "field_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"scout_id" uuid,
	"kind" text NOT NULL,
	"urgency" text NOT NULL,
	"note" text,
	"lat" double precision,
	"lng" double precision,
	"photo_due" boolean DEFAULT false NOT NULL,
	"photo_id" uuid,
	"said_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"paged_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"answered_by" uuid,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_note" text,
	"issue_number" integer,
	"issue_asked_at" timestamp with time zone,
	"cleared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_report_kind_check" CHECK ("field_report"."kind" in ('safety', 'guest', 'partner', 'site') and "field_report"."urgency" in ('now', 'today', 'later') and ("field_report"."kind" <> 'safety' or "field_report"."urgency" = 'now')),
	CONSTRAINT "field_report_words_check" CHECK (coalesce(char_length("field_report"."note"), 0) <= 1000 and coalesce(char_length("field_report"."close_note"), 0) <= 1000),
	CONSTRAINT "field_report_pin_check" CHECK (("field_report"."lat" is null) = ("field_report"."lng" is null) and ("field_report"."lat" is null or ("field_report"."lat" between -90 and 90 and "field_report"."lng" between -180 and 180))),
	CONSTRAINT "field_report_closed_check" CHECK ("field_report"."closed_at" is null or "field_report"."answered_at" is not null),
	CONSTRAINT "field_report_safety_check" CHECK ("field_report"."kind" <> 'safety' or "field_report"."closed_at" is null or "field_report"."cleared_at" is not null or coalesce(char_length(btrim("field_report"."close_note")), 0) >= 3),
	CONSTRAINT "field_report_issue_check" CHECK ("field_report"."issue_number" is null or "field_report"."kind" = 'site')
);
--> statement-breakpoint
-- Whoever is on duty can be called about a scout's report, and about one who isn't back (#1108, D495, D496). The check is dropped only to come back wider, below: every row passes it
ALTER TABLE "duty_call" DROP CONSTRAINT "duty_call_kind_check";--> statement-breakpoint
ALTER TABLE "field_check_in" ADD CONSTRAINT "field_check_in_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_in" ADD CONSTRAINT "field_check_in_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_in" ADD CONSTRAINT "field_check_in_out_by_user_id_fk" FOREIGN KEY ("out_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_report" ADD CONSTRAINT "field_report_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_report" ADD CONSTRAINT "field_report_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_report" ADD CONSTRAINT "field_report_answered_by_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_report" ADD CONSTRAINT "field_report_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "field_check_in_open_once" ON "field_check_in" USING btree ("organization_id","scout_id") WHERE "field_check_in"."out_at" is null;--> statement-breakpoint
CREATE INDEX "field_check_in_scout_idx" ON "field_check_in" USING btree ("scout_id","created_at");--> statement-breakpoint
CREATE INDEX "field_report_org_idx" ON "field_report" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "field_report_scout_idx" ON "field_report" USING btree ("scout_id","created_at");--> statement-breakpoint
ALTER TABLE "duty_call" ADD CONSTRAINT "duty_call_kind_check" CHECK ("duty_call"."kind" in ('stop_unconfirmed', 'driver_missing', 'incident', 'field_report', 'check_out') and "duty_call"."subject" ~ '^(stop|incident|report|checkin):[0-9a-f-]{36}$');--> statement-breakpoint
-- What scouts wrote, where they were and the number to ring them on: RLS on with no policy, so only the server reads them
ALTER TABLE "field_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_check_in" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "field_report", "field_check_in" TO postgres;
