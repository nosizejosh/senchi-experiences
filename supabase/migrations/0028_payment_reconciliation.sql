CREATE TABLE "payment_reconciliation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"status" text NOT NULL,
	"ran_by" text DEFAULT 'schedule' NOT NULL,
	"transactions" integer DEFAULT 0 NOT NULL,
	"matched" integer DEFAULT 0 NOT NULL,
	"settled" integer DEFAULT 0 NOT NULL,
	"other" integer DEFAULT 0 NOT NULL,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "payment_reconciliation_day_unique" UNIQUE("day"),
	CONSTRAINT "payment_reconciliation_status_check" CHECK ("payment_reconciliation"."status" in ('ok', 'problems', 'failed')),
	CONSTRAINT "payment_reconciliation_ran_by_check" CHECK ("payment_reconciliation"."ran_by" in ('schedule', 'admin'))
);
--> statement-breakpoint
-- Platform table: references and amounts only; only the server reads it
ALTER TABLE "payment_reconciliation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "payment_reconciliation" TO postgres;
