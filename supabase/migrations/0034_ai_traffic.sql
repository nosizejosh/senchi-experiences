CREATE TABLE "ai_traffic" (
	"id" uuid PRIMARY KEY NOT NULL,
	"month" date NOT NULL,
	"kind" text NOT NULL,
	"client" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_traffic_kind_check" CHECK ("ai_traffic"."kind" in ('visit', 'api', 'mcp')),
	CONSTRAINT "ai_traffic_client_check" CHECK ("ai_traffic"."client" ~ '^[a-z0-9._-]{1,40}$'),
	CONSTRAINT "ai_traffic_count_check" CHECK ("ai_traffic"."count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_traffic_month_kind_client_unique" ON "ai_traffic" USING btree ("month","kind","client");--> statement-breakpoint
ALTER TABLE "ai_traffic" ENABLE ROW LEVEL SECURITY;
