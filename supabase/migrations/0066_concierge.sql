CREATE TABLE "concierge_conversation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"device_hash" text NOT NULL,
	"theme" text NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outcome" text DEFAULT 'open' NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"model" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concierge_conversation_outcome_check" CHECK ("concierge_conversation"."outcome" in ('open', 'plan_changed', 'plan_link', 'person', 'english_only', 'limit', 'cap', 'error')),
	CONSTRAINT "concierge_conversation_turns_check" CHECK ("concierge_conversation"."turns" >= 0 and "concierge_conversation"."turns" <= 40)
);
--> statement-breakpoint
CREATE TABLE "concierge_spend" (
	"month" date PRIMARY KEY NOT NULL,
	"conversations" integer DEFAULT 0 NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"model_calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"cached_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"fallbacks" integer DEFAULT 0 NOT NULL,
	"alerted_near_at" timestamp with time zone,
	"alerted_cap_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concierge_spend_cost_check" CHECK ("concierge_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
CREATE INDEX "concierge_conversation_last_idx" ON "concierge_conversation" USING btree ("last_at");--> statement-breakpoint
CREATE INDEX "concierge_conversation_device_idx" ON "concierge_conversation" USING btree ("device_hash","started_at");--> statement-breakpoint
-- The concierge (#61, D239, D251): platform tables, RLS on with no policy; only the server's owner connection reads them
ALTER TABLE "concierge_conversation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "concierge_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "concierge_conversation", "concierge_spend" TO postgres;
