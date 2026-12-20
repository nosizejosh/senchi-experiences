CREATE TABLE "help_question" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"readers" text[] NOT NULL,
	"question" text NOT NULL,
	"answer" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sections_sent" integer DEFAULT 0 NOT NULL,
	"outcome" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "help_question_outcome_check" CHECK ("help_question"."outcome" in ('answered', 'not_covered', 'error'))
);
--> statement-breakpoint
CREATE TABLE "help_spend" (
	"month" date PRIMARY KEY NOT NULL,
	"questions" integer DEFAULT 0 NOT NULL,
	"answered" integer DEFAULT 0 NOT NULL,
	"not_covered" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"cached_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"alerted_near_at" timestamp with time zone,
	"alerted_cap_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "help_spend_cost_check" CHECK ("help_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
CREATE INDEX "help_question_asked_idx" ON "help_question" USING btree ("asked_at");--> statement-breakpoint
CREATE INDEX "help_question_user_idx" ON "help_question" USING btree ("user_id","asked_at");--> statement-breakpoint
-- Ask Help (#666, D269): platform tables, RLS on with no policy; only the server's owner connection reads them
ALTER TABLE "help_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "help_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "help_question", "help_spend" TO postgres;
