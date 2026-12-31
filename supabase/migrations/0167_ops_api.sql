CREATE TABLE "ops_draft" (
	"id" uuid PRIMARY KEY NOT NULL,
	"desk" text NOT NULL,
	"token_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"source_url" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" uuid,
	CONSTRAINT "ops_draft_kind_check" CHECK ("ops_draft"."kind" in ('brief', 'post', 'message', 'listing', 'answer', 'note')),
	CONSTRAINT "ops_draft_status_check" CHECK ("ops_draft"."status" in ('waiting', 'used', 'dropped') and ("ops_draft"."status" = 'waiting') = ("ops_draft"."done_at" is null)),
	CONSTRAINT "ops_draft_words_check" CHECK (length("ops_draft"."title") between 1 and 120 and length("ops_draft"."body") between 1 and 8000)
);
--> statement-breakpoint
CREATE TABLE "ops_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"desk" text NOT NULL,
	"label" text NOT NULL,
	"tools" jsonb NOT NULL,
	"token_hash" text NOT NULL,
	"ending" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"last_used_at" timestamp with time zone,
	"calls" integer DEFAULT 0 NOT NULL,
	"left_on" date,
	"left_today" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ops_token_hash_check" CHECK ("ops_token"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "ops_token_tools_check" CHECK (jsonb_typeof("ops_token"."tools") = 'array' and jsonb_array_length("ops_token"."tools") > 0),
	CONSTRAINT "ops_token_expires_check" CHECK ("ops_token"."expires_at" > "ops_token"."created_at")
);
--> statement-breakpoint
ALTER TABLE "ops_draft" ADD CONSTRAINT "ops_draft_token_id_ops_token_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."ops_token"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_draft" ADD CONSTRAINT "ops_draft_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_token" ADD CONSTRAINT "ops_token_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ops_token" ADD CONSTRAINT "ops_token_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ops_draft_status_idx" ON "ops_draft" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ops_token_hash_idx" ON "ops_token" USING btree ("token_hash");
--> statement-breakpoint
-- #1092, D498: what opens the ops API, and what desks left through it. No policy: only the server reads either, for sys-admins.
ALTER TABLE "ops_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ops_draft" ENABLE ROW LEVEL SECURITY;
