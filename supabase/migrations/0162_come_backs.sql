CREATE TABLE "come_back" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"rule" text NOT NULL,
	"person_hash" text NOT NULL,
	"booking_id" uuid,
	"run_id" uuid,
	"due_on" date NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tried_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	CONSTRAINT "come_back_person_once" UNIQUE("rule","person_hash"),
	CONSTRAINT "come_back_state_check" CHECK ("come_back"."state" in ('waiting', 'sent', 'held', 'failed', 'dropped')),
	CONSTRAINT "come_back_words_check" CHECK ("come_back"."rule" ~ '^[a-z][a-z_]{2,40}$' and "come_back"."person_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "come_back_sent_check" CHECK ("come_back"."state" <> 'sent' or "come_back"."sent_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "come_back" ADD CONSTRAINT "come_back_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "come_back" ADD CONSTRAINT "come_back_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "come_back" ADD CONSTRAINT "come_back_run_id_rule_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."rule_run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "come_back_waiting_idx" ON "come_back" USING btree ("claimed_at") WHERE "come_back"."state" = 'waiting';--> statement-breakpoint
CREATE INDEX "come_back_person_idx" ON "come_back" USING btree ("person_hash");--> statement-breakpoint
CREATE INDEX "come_back_run_idx" ON "come_back" USING btree ("run_id");--> statement-breakpoint
-- #1099, D510: who was written to about coming back, as keyed hashes. No policy: nobody reads a row through the database.
ALTER TABLE "come_back" ENABLE ROW LEVEL SECURITY;
