CREATE TABLE "group_ask" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"first_name" text NOT NULL,
	"note" text,
	"phone" text,
	"phone_checked" boolean DEFAULT false NOT NULL,
	"phone_key" text NOT NULL,
	"token_hash" text,
	"told_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_ask_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "group_ask_group_phone_unique" UNIQUE("group_id","phone_key"),
	CONSTRAINT "group_ask_state_check" CHECK ("group_ask"."state" in ('waiting', 'opened', 'declined', 'taken_out')),
	CONSTRAINT "group_ask_first_name_check" CHECK (char_length("group_ask"."first_name") <= 30 and ("group_ask"."first_name" <> '' or "group_ask"."state" in ('declined', 'taken_out'))),
	CONSTRAINT "group_ask_note_check" CHECK ("group_ask"."note" is null or char_length("group_ask"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "join_by" text DEFAULT 'link' NOT NULL;--> statement-breakpoint
ALTER TABLE "group_ask" ADD CONSTRAINT "group_ask_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_ask_phone_idx" ON "group_ask" USING btree ("phone_key");--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_join_by_check" CHECK ("group_plan"."join_by" in ('link', 'ask'));--> statement-breakpoint
-- #1130, D428: only the server reads and writes who asked, as the rest of a shared plan (0047), so RLS is on with no policy
ALTER TABLE "group_ask" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "group_ask" TO postgres;
