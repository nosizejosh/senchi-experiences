CREATE TABLE "rule_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"playbook" text NOT NULL,
	"rule_id" text NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"level" smallint NOT NULL,
	"action" text NOT NULL,
	"status" text NOT NULL,
	"crossed" jsonb NOT NULL,
	"title" text NOT NULL,
	"will" text NOT NULL,
	"before" jsonb,
	"accepted" boolean DEFAULT false NOT NULL,
	"reason" text,
	"result" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"undone_by" uuid,
	"undone_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_run_status_check" CHECK ("rule_run"."status" in ('open', 'waiting', 'acting', 'done', 'failed', 'declined', 'undone', 'passed', 'nothing', 'expired')),
	CONSTRAINT "rule_run_level_check" CHECK ("rule_run"."level" between 1 and 3),
	CONSTRAINT "rule_run_words_check" CHECK ("rule_run"."playbook" ~ '^[a-z][a-z0-9-]{2,60}$' and "rule_run"."rule_id" ~ '^R[1-9][0-9]{0,2}$' and "rule_run"."subject" ~ '^[a-z0-9:-]{0,80}$' and "rule_run"."action" ~ '^[a-z][a-z_]{2,60}$' and coalesce(char_length("rule_run"."reason"), 0) <= 300),
	CONSTRAINT "rule_run_undone_check" CHECK (("rule_run"."status" = 'undone') = ("rule_run"."undone_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "partnership" ADD COLUMN "instant_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rule_run" ADD CONSTRAINT "rule_run_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_run" ADD CONSTRAINT "rule_run_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_run" ADD CONSTRAINT "rule_run_undone_by_user_id_fk" FOREIGN KEY ("undone_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rule_run_once_a_breach" ON "rule_run" USING btree ("organization_id","playbook","subject") WHERE "rule_run"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "rule_run_status_idx" ON "rule_run" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "rule_run_rule_idx" ON "rule_run" USING btree ("organization_id","rule_id");--> statement-breakpoint
-- #1089, D449: 82Brands' own tasks about its rules, naming partners and companies, so RLS is on with no policy: only the server reads and writes them, for sys-admins
ALTER TABLE "rule_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "rule_run" TO postgres;
