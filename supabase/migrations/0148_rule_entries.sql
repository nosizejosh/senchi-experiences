CREATE TABLE "rule_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"line" text NOT NULL,
	"campaign" text DEFAULT '' NOT NULL,
	"amount_pesewas" bigint NOT NULL,
	"how" text NOT NULL,
	"entered_by" uuid,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	CONSTRAINT "rule_entry_kind_check" CHECK (("rule_entry"."kind" = 'cost' and "rule_entry"."line" in ('people', 'scouts', 'marketing', 'tools', 'legal', 'one_offs') and extract(day from "rule_entry"."day") = 1) or ("rule_entry"."kind" = 'cash' and "rule_entry"."line" in ('bank', 'paystack')) or ("rule_entry"."kind" = 'spend' and "rule_entry"."line" ~ '^[a-z0-9._-]{1,60}$')),
	CONSTRAINT "rule_entry_campaign_check" CHECK ("rule_entry"."campaign" ~ '^[a-z0-9._-]{0,60}$' and ("rule_entry"."kind" = 'spend' or "rule_entry"."campaign" = '')),
	CONSTRAINT "rule_entry_amount_check" CHECK ("rule_entry"."amount_pesewas" between 0 and 100000000000),
	CONSTRAINT "rule_entry_how_check" CHECK ("rule_entry"."how" in ('typed', 'csv'))
);
--> statement-breakpoint
ALTER TABLE "rule_entry" ADD CONSTRAINT "rule_entry_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entry" ADD CONSTRAINT "rule_entry_entered_by_user_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entry" ADD CONSTRAINT "rule_entry_ended_by_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rule_entry_one_live_idx" ON "rule_entry" USING btree ("organization_id","kind","day","line","campaign") WHERE "rule_entry"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "rule_entry_day_idx" ON "rule_entry" USING btree ("kind","day");--> statement-breakpoint
-- #1091, D432: 82Brands' costs, cash and ad spend, read and written by the server for sys-admins alone, so RLS is on with no policy
ALTER TABLE "rule_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "rule_entry" TO postgres;
