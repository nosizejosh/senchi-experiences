CREATE TABLE "around_block" (
	"id" uuid PRIMARY KEY NOT NULL,
	"by_person_id" uuid NOT NULL,
	"about_person_id" uuid NOT NULL,
	"by_keys" jsonb NOT NULL,
	"about_keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_block_once" UNIQUE("by_person_id","about_person_id")
);
--> statement-breakpoint
CREATE TABLE "around_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ask_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"body" text NOT NULL,
	"left_out" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_message_body_check" CHECK (char_length("around_message"."body") between 1 and 1000)
);
--> statement-breakpoint
CREATE TABLE "around_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ask_id" uuid,
	"message_id" uuid,
	"by_person_id" uuid NOT NULL,
	"about_person_id" uuid NOT NULL,
	"about_keys" jsonb NOT NULL,
	"hides" boolean DEFAULT true NOT NULL,
	"reason" text NOT NULL,
	"opened_at" timestamp with time zone,
	"outcome" text,
	"note" text,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_report_outcome_check" CHECK ("around_report"."outcome" is null or "around_report"."outcome" in ('back', 'off')),
	CONSTRAINT "around_report_decided_check" CHECK (("around_report"."outcome" is null) = ("around_report"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "around_ask" ADD COLUMN "first_yes_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "around_ask" ADD COLUMN "asker_read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "around_ask" ADD COLUMN "opener_read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "around_block" ADD CONSTRAINT "around_block_by_person_id_around_person_id_fk" FOREIGN KEY ("by_person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_block" ADD CONSTRAINT "around_block_about_person_id_around_person_id_fk" FOREIGN KEY ("about_person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_message" ADD CONSTRAINT "around_message_ask_id_around_ask_id_fk" FOREIGN KEY ("ask_id") REFERENCES "public"."around_ask"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_message" ADD CONSTRAINT "around_message_person_id_around_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_report" ADD CONSTRAINT "around_report_ask_id_around_ask_id_fk" FOREIGN KEY ("ask_id") REFERENCES "public"."around_ask"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_report" ADD CONSTRAINT "around_report_message_id_around_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."around_message"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_report" ADD CONSTRAINT "around_report_by_person_id_around_person_id_fk" FOREIGN KEY ("by_person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_report" ADD CONSTRAINT "around_report_about_person_id_around_person_id_fk" FOREIGN KEY ("about_person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_report" ADD CONSTRAINT "around_report_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "around_block_about_idx" ON "around_block" USING btree ("about_person_id");--> statement-breakpoint
CREATE INDEX "around_message_ask_idx" ON "around_message" USING btree ("ask_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "around_report_waiting" ON "around_report" USING btree ("ask_id","by_person_id") WHERE "around_report"."outcome" is null;--> statement-breakpoint
CREATE INDEX "around_report_about_idx" ON "around_report" USING btree ("about_person_id");--> statement-breakpoint
-- #982, D409: only the server reads and writes the chat, blocks and reports, as the rest of People around (0121), so RLS is on with no policy
ALTER TABLE "around_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "around_block" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "around_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "around_message", "around_block", "around_report" TO postgres;--> statement-breakpoint
-- Every yes given before this one counts as the first
UPDATE "around_ask" SET "first_yes_at" = "answered_at" WHERE "answer" = 'yes';
