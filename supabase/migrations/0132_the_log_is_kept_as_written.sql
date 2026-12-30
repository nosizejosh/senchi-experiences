CREATE TABLE "activity_alert" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"count" integer NOT NULL,
	"usual" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	CONSTRAINT "activity_alert_key_unique" UNIQUE("key"),
	CONSTRAINT "activity_alert_kind_check" CHECK ("activity_alert"."kind" in ('digest', 'refunds', 'exports', 'sign_ins', 'forgets', 'gift_cards')),
	CONSTRAINT "activity_alert_via_check" CHECK ("activity_alert"."notified_via" is null or "activity_alert"."notified_via" in ('email', 'none'))
);
--> statement-breakpoint
CREATE TABLE "activity_digest" (
	"day" date NOT NULL,
	"kept_as" text NOT NULL,
	"events" integer NOT NULL,
	"hash" text NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"problem_at" timestamp with time zone,
	"problem_events" integer,
	"cleared_at" timestamp with time zone,
	CONSTRAINT "activity_digest_day_kept_as_pk" PRIMARY KEY("day","kept_as"),
	CONSTRAINT "activity_digest_kept_as_check" CHECK ("activity_digest"."kept_as" in ('money', 'access', 'rest')),
	CONSTRAINT "activity_digest_events_check" CHECK ("activity_digest"."events" >= 0)
);
--> statement-breakpoint
CREATE TABLE "agent_call_day" (
	"day" date NOT NULL,
	"way" text NOT NULL,
	"client" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "agent_call_day_day_way_client_pk" PRIMARY KEY("day","way","client"),
	CONSTRAINT "agent_call_day_way_check" CHECK ("agent_call_day"."way" in ('api', 'mcp')),
	CONSTRAINT "agent_call_day_client_check" CHECK ("agent_call_day"."client" ~ '^[a-z0-9._-]{1,40}$'),
	CONSTRAINT "agent_call_day_count_check" CHECK ("agent_call_day"."count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "activity_event" ADD COLUMN "written_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "activity_alert_day_idx" ON "activity_alert" USING btree ("day");--> statement-breakpoint
CREATE INDEX "activity_alert_unsent_idx" ON "activity_alert" USING btree ("created_at") WHERE "activity_alert"."notified_at" is null;--> statement-breakpoint
CREATE INDEX "activity_digest_checked_idx" ON "activity_digest" USING btree ("checked_at") WHERE "activity_digest"."cleared_at" is null;--> statement-breakpoint
CREATE INDEX "activity_event_written_idx" ON "activity_event" USING btree ("written_at");--> statement-breakpoint
CREATE INDEX "activity_event_run_idx" ON "activity_event" USING btree ("job_run_id") WHERE "activity_event"."job_run_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_notice_idx" ON "activity_event" USING btree ("webhook_event_id") WHERE "activity_event"."webhook_event_id" is not null;--> statement-breakpoint
-- #1035, D425: an event is written once and never changed. The app connects as the table's owner, whose grants it could give back to itself, so a trigger refuses too.
-- Deleting: only the retention job, which says so for its own transaction, and never an event younger than the law's floor, whatever the settings say.
CREATE FUNCTION "public"."activity_event_kept"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.written_at := now();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND current_setting('activity.retention', true) = 'on'
    AND OLD.written_at < now() - (CASE OLD.kind WHEN 'money' THEN interval '6 years' WHEN 'access' THEN interval '12 months' ELSE interval '24 months' END) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'activity_event is kept as it was written: % refused', lower(TG_OP) USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER "activity_event_kept" BEFORE INSERT OR UPDATE OR DELETE ON "activity_event" FOR EACH ROW EXECUTE FUNCTION "public"."activity_event_kept"();--> statement-breakpoint
-- A digest keeps its day, its count and its hash; a check may add what it found, and the retention job that the day's events went
CREATE FUNCTION "public"."activity_digest_kept"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.day, NEW.kept_as, NEW.events, NEW.hash, NEW.made_at) = (OLD.day, OLD.kept_as, OLD.events, OLD.hash, OLD.made_at)
    AND (OLD.cleared_at IS NULL OR NEW.cleared_at = OLD.cleared_at) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'activity_digest is kept as it was written: % refused', lower(TG_OP) USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER "activity_digest_kept" BEFORE UPDATE OR DELETE ON "activity_digest" FOR EACH ROW EXECUTE FUNCTION "public"."activity_digest_kept"();--> statement-breakpoint
-- Insert-only: the owner keeps reading, writing new ones and the retention job's delete, and nothing else; members keep the columns 0127 gave them
REVOKE ALL ON "activity_event" FROM postgres, service_role, rls_client;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "activity_event" TO postgres;--> statement-breakpoint
-- The server's alone: RLS on with no policy
ALTER TABLE "activity_digest" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activity_alert" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_call_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "activity_digest", "activity_alert", "agent_call_day" FROM postgres, anon, authenticated, service_role, rls_client;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "activity_digest", "agent_call_day" TO postgres;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "activity_alert" TO postgres;
