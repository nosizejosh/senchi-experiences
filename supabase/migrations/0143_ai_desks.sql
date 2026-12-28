CREATE TABLE "ai_desk_spend" (
	"desk" text NOT NULL,
	"month" date NOT NULL,
	"jobs" integer DEFAULT 0 NOT NULL,
	"model_calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"cached_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"alerted_near_at" timestamp with time zone,
	"alerted_cap_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_desk_spend_desk_month_pk" PRIMARY KEY("desk","month"),
	CONSTRAINT "ai_desk_spend_cost_check" CHECK ("ai_desk_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ai_desk_task" (
	"id" uuid PRIMARY KEY NOT NULL,
	"desk" text NOT NULL,
	"work_key" text NOT NULL,
	"why" text NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"subject_type" text,
	"subject_id" text,
	"times" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" uuid
);
--> statement-breakpoint
ALTER TABLE "ai_desk_task" ADD CONSTRAINT "ai_desk_task_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_desk_task_waiting" ON "ai_desk_task" USING btree ("work_key") WHERE "ai_desk_task"."done_at" is null;--> statement-breakpoint
CREATE INDEX "ai_desk_task_desk_idx" ON "ai_desk_task" USING btree ("desk","last_at");--> statement-breakpoint
-- #1093, D435: only the server reads and writes the desks' counters and tasks, as the concierge's (0075), so RLS is on with no policy
ALTER TABLE "ai_desk_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_desk_task" ENABLE ROW LEVEL SECURITY;
