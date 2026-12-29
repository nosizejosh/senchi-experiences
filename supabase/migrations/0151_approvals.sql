CREATE TABLE "approval" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"input" jsonb NOT NULL,
	"first_input" jsonb,
	"title" text NOT NULL,
	"will" text NOT NULL,
	"why" jsonb NOT NULL,
	"now" jsonb,
	"seal" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"source" text NOT NULL,
	"run_id" uuid,
	"desk" text,
	"refund_id" uuid,
	"requested_by" uuid,
	"edited_by" uuid,
	"status" text DEFAULT 'waiting' NOT NULL,
	"reason" text,
	"result" text,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approval_status_check" CHECK ("approval"."status" in ('waiting', 'doing', 'approved', 'failed', 'unsure', 'declined', 'expired', 'withdrawn')),
	CONSTRAINT "approval_source_check" CHECK (("approval"."source" = 'playbook' and "approval"."run_id" is not null) or ("approval"."source" = 'desk' and "approval"."desk" is not null) or "approval"."source" = 'person'),
	CONSTRAINT "approval_words_check" CHECK ("approval"."kind" ~ '^[a-z][a-z_]{2,60}$' and "approval"."seal" ~ '^[0-9a-f]{64}$' and coalesce(char_length("approval"."reason"), 0) <= 300)
);
--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_run_id_rule_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."rule_run"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_refund_id_payment_refund_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."payment_refund"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_edited_by_user_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "approval_run_once" ON "approval" USING btree ("run_id") WHERE "approval"."status" in ('waiting', 'doing');--> statement-breakpoint
CREATE INDEX "approval_waiting_idx" ON "approval" USING btree ("organization_id","status","expires_at");--> statement-breakpoint
-- #1090, D451: 82Brands' own, naming partners, companies and payments, so RLS is on with no policy: only the server reads and writes them, for sys-admins
ALTER TABLE "approval" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "approval" TO postgres;
