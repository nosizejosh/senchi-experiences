CREATE TABLE "test_case" (
	"id" uuid PRIMARY KEY NOT NULL,
	"plan_id" uuid NOT NULL,
	"section" text NOT NULL,
	"number" text NOT NULL,
	"title" text NOT NULL,
	"minutes" integer DEFAULT 5 NOT NULL,
	"access" text DEFAULT 'guest' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"retired_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "test_case_minutes_check" CHECK ("test_case"."minutes" between 1 and 240),
	CONSTRAINT "test_case_access_check" CHECK ("test_case"."access" in ('guest', 'backoffice', 'sysadmin'))
);
--> statement-breakpoint
CREATE TABLE "test_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"doc_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "test_plan_name_unique" UNIQUE("name"),
	CONSTRAINT "test_plan_doc_url_check" CHECK ("test_plan"."doc_url" is null or "test_plan"."doc_url" like 'https://%')
);
--> statement-breakpoint
CREATE TABLE "tester" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"devices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"momo_name" text,
	"momo_number" text,
	"momo_network" text,
	"agreement_signed_on" date,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tester_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "tester_status_check" CHECK ("tester"."status" in ('active', 'paused', 'ended')),
	CONSTRAINT "tester_momo_network_check" CHECK ("tester"."momo_network" is null or "tester"."momo_network" in ('mtn', 'telecel', 'airteltigo'))
);
--> statement-breakpoint
ALTER TABLE "test_case" ADD CONSTRAINT "test_case_plan_id_test_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."test_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tester" ADD CONSTRAINT "tester_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tester" ADD CONSTRAINT "tester_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "test_case_plan_number_idx" ON "test_case" USING btree ("plan_id","number");--> statement-breakpoint
CREATE INDEX "test_case_plan_section_idx" ON "test_case" USING btree ("plan_id","section");--> statement-breakpoint
ALTER TABLE "tester" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "test_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "test_case" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "tester" FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON "test_plan" FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON "test_case" FROM anon, authenticated;
