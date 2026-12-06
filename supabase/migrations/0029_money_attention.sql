CREATE TABLE "money_attention" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"booking_code" text,
	"reference" text,
	"amount_pesewas" integer,
	"detail" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "money_attention_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "money_attention_status_check" CHECK ("money_attention"."status" in ('open', 'resolved')),
	CONSTRAINT "money_attention_kind_check" CHECK ("money_attention"."kind" in ('payment_refunded', 'payment_mismatch', 'notice_mismatch', 'notice_failed', 'partner_declined', 'partner_timeout', 'refund_not_started', 'refund_failed', 'reconciliation_problem', 'reconciliation_failed'))
);
--> statement-breakpoint
CREATE INDEX "money_attention_open_idx" ON "money_attention" USING btree ("created_at") WHERE "money_attention"."status" = 'open';--> statement-breakpoint
-- Platform table: booking codes, references and amounts only; only the server reads it
ALTER TABLE "money_attention" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "money_attention" TO postgres;
