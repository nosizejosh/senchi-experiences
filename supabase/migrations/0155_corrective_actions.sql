CREATE TABLE "corrective_action" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"subjects" text[] DEFAULT '{}'::text[] NOT NULL,
	"booking_code" text,
	"title" text NOT NULL,
	"step" text DEFAULT 'contain' NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"contained_at" timestamp with time zone,
	"cause_at" timestamp with time zone,
	"cause" text,
	"corrected_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"changed_kind" text,
	"changed_ref" text,
	"check_from" timestamp with time zone,
	"asked_at" timestamp with time zone,
	"held_at" timestamp with time zone,
	"told" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corrective_action_kind_check" CHECK ("corrective_action"."kind" in ('rating', 'refund', 'chargeback', 'rule', 'test', 'security', 'answer', 'incident')),
	CONSTRAINT "corrective_action_step_check" CHECK ("corrective_action"."step" in ('contain', 'cause', 'correct', 'prevent', 'check', 'held', 'void')),
	CONSTRAINT "corrective_action_cause_check" CHECK ("corrective_action"."cause" is null or "corrective_action"."cause" in ('partner', 'no_instruction', 'not_followed', 'wrong_information', 'software', 'price_or_terms', 'too_many', 'outside', 'dishonesty', 'something_else')),
	CONSTRAINT "corrective_action_closed_check" CHECK (("corrective_action"."step" in ('check', 'held')) = ("corrective_action"."closed_at" is not null) and ("corrective_action"."closed_at" is null or ("corrective_action"."contained_at" is not null and "corrective_action"."cause_at" is not null and "corrective_action"."cause" is not null and "corrective_action"."corrected_at" is not null and "corrective_action"."changed_kind" is not null and coalesce(char_length(btrim("corrective_action"."changed_ref")), 0) >= 3 and "corrective_action"."check_from" is not null))),
	CONSTRAINT "corrective_action_changed_check" CHECK ("corrective_action"."changed_kind" is null or "corrective_action"."changed_kind" in ('rule_limit', 'setting', 'partner_status', 'test', 'runbook_step', 'checklist_item')),
	CONSTRAINT "corrective_action_held_check" CHECK (("corrective_action"."step" = 'held') = ("corrective_action"."held_at" is not null)),
	CONSTRAINT "corrective_action_text_check" CHECK (char_length("corrective_action"."title") between 3 and 240 and "corrective_action"."round" >= 1)
);
--> statement-breakpoint
CREATE TABLE "corrective_action_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"action_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"what" text NOT NULL,
	"trigger_key" text,
	"happened_on" date,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"words" text,
	"pull_request" text,
	"done_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corrective_action_event_what_check" CHECK ("corrective_action_event"."what" in ('opened', 'again', 'before', 'recurred', 'contained', 'cause', 'corrected', 'prevented', 'asked', 'held', 'void')),
	CONSTRAINT "corrective_action_event_text_check" CHECK (coalesce(char_length("corrective_action_event"."words"), 0) <= 1000 and ("corrective_action_event"."pull_request" is null or "corrective_action_event"."pull_request" ~ '^https://[^/ ]+/[^/ ]+/[^/ ]+/pull/[0-9]+$'))
);
--> statement-breakpoint
CREATE TABLE "corrective_look" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rules_at" timestamp with time zone,
	"scan_at" timestamp with time zone,
	"scan_problem" text
);
--> statement-breakpoint
CREATE TABLE "corrective_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"cause" text NOT NULL,
	"records" integer NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"told_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"done_by" uuid,
	"words" text,
	CONSTRAINT "corrective_review_done_check" CHECK ("corrective_review"."done_at" is null or char_length(btrim(coalesce("corrective_review"."words", ''))) between 3 and 1000)
);
--> statement-breakpoint
CREATE TABLE "corrective_rule_day" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"rule_id" text NOT NULL,
	"day" date NOT NULL,
	"state" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corrective_rule_day_check" CHECK ("corrective_rule_day"."state" in ('red', 'clear', 'unknown') and "corrective_rule_day"."rule_id" ~ '^R[1-9][0-9]{0,2}$')
);
--> statement-breakpoint
ALTER TABLE "corrective_action" ADD CONSTRAINT "corrective_action_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_action_event" ADD CONSTRAINT "corrective_action_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_action_event" ADD CONSTRAINT "corrective_action_event_action_id_corrective_action_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."corrective_action"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_action_event" ADD CONSTRAINT "corrective_action_event_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_look" ADD CONSTRAINT "corrective_look_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_review" ADD CONSTRAINT "corrective_review_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_review" ADD CONSTRAINT "corrective_review_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrective_rule_day" ADD CONSTRAINT "corrective_rule_day_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "corrective_action_number_idx" ON "corrective_action" USING btree ("organization_id","number");--> statement-breakpoint
CREATE INDEX "corrective_action_step_idx" ON "corrective_action" USING btree ("organization_id","step");--> statement-breakpoint
CREATE UNIQUE INDEX "corrective_action_event_trigger_idx" ON "corrective_action_event" USING btree ("organization_id","trigger_key");--> statement-breakpoint
CREATE INDEX "corrective_action_event_action_idx" ON "corrective_action_event" USING btree ("action_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "corrective_review_waiting_idx" ON "corrective_review" USING btree ("organization_id","cause") WHERE "corrective_review"."done_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "corrective_rule_day_once" ON "corrective_rule_day" USING btree ("organization_id","rule_id","day");--> statement-breakpoint
-- #1126, D478: 82Brands' own, naming partners, rules and bookings' codes, so RLS is on with no policy: only the server reads and writes them, for sys-admins
ALTER TABLE "corrective_action" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corrective_action_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corrective_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corrective_rule_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corrective_look" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "corrective_action", "corrective_action_event", "corrective_review", "corrective_rule_day", "corrective_look" TO postgres;
