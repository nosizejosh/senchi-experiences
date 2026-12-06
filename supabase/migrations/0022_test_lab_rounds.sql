CREATE TABLE "test_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid NOT NULL,
	"tester_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"section" text NOT NULL,
	"cell" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_evidence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tester_id" uuid NOT NULL,
	"report_id" uuid,
	"mime" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "test_evidence_mime_check" CHECK ("test_evidence"."mime" in ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "test_evidence_size_check" CHECK ("test_evidence"."size" between 1 and 716800)
);
--> statement-breakpoint
CREATE TABLE "test_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"assignment_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"tester_id" uuid NOT NULL,
	"result" text NOT NULL,
	"device_kind" text NOT NULL,
	"device_model" text NOT NULL,
	"os" text,
	"browser" text NOT NULL,
	"network" text NOT NULL,
	"down_mbps" real NOT NULL,
	"up_mbps" real,
	"latency_ms" integer,
	"town" text NOT NULL,
	"build" text NOT NULL,
	"notes" text,
	"steps" text,
	"minutes" integer NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recording_url" text,
	"submitted_at" timestamp DEFAULT now() NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"review_reason" text,
	"verified_minutes" integer,
	"reviewed_by" uuid,
	"reviewed_at" timestamp,
	"issue_number" integer,
	"new_issue" boolean DEFAULT false NOT NULL,
	CONSTRAINT "test_report_result_check" CHECK ("test_report"."result" in ('pass', 'fail', 'blocked')),
	CONSTRAINT "test_report_network_check" CHECK ("test_report"."network" in ('wifi', '4g', '3g', 'patchy')),
	CONSTRAINT "test_report_review_check" CHECK ("test_report"."review_status" in ('pending', 'accepted', 'rejected')),
	CONSTRAINT "test_report_minutes_check" CHECK ("test_report"."minutes" between 1 and 480),
	CONSTRAINT "test_report_recording_check" CHECK ("test_report"."recording_url" is null or "test_report"."recording_url" like 'https://%')
);
--> statement-breakpoint
CREATE TABLE "test_round" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'full' NOT NULL,
	"source" text,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "test_round_kind_check" CHECK ("test_round"."kind" in ('full', 'regression', 'spot')),
	CONSTRAINT "test_round_status_check" CHECK ("test_round"."status" in ('open', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "test_assignment" ADD CONSTRAINT "test_assignment_round_id_test_round_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."test_round"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_assignment" ADD CONSTRAINT "test_assignment_tester_id_tester_id_fk" FOREIGN KEY ("tester_id") REFERENCES "public"."tester"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_assignment" ADD CONSTRAINT "test_assignment_plan_id_test_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."test_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_evidence" ADD CONSTRAINT "test_evidence_tester_id_tester_id_fk" FOREIGN KEY ("tester_id") REFERENCES "public"."tester"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_evidence" ADD CONSTRAINT "test_evidence_report_id_test_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."test_report"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_report" ADD CONSTRAINT "test_report_assignment_id_test_assignment_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."test_assignment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_report" ADD CONSTRAINT "test_report_case_id_test_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_case"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_report" ADD CONSTRAINT "test_report_tester_id_tester_id_fk" FOREIGN KEY ("tester_id") REFERENCES "public"."tester"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_report" ADD CONSTRAINT "test_report_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_round" ADD CONSTRAINT "test_round_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "test_assignment_unique_idx" ON "test_assignment" USING btree ("round_id","tester_id","plan_id","section","cell");--> statement-breakpoint
CREATE INDEX "test_assignment_tester_idx" ON "test_assignment" USING btree ("tester_id");--> statement-breakpoint
CREATE INDEX "test_evidence_report_idx" ON "test_evidence" USING btree ("report_id");--> statement-breakpoint
CREATE UNIQUE INDEX "test_report_assignment_case_idx" ON "test_report" USING btree ("assignment_id","case_id");--> statement-breakpoint
CREATE INDEX "test_report_review_idx" ON "test_report" USING btree ("review_status","reviewed_at");--> statement-breakpoint
CREATE INDEX "test_report_tester_idx" ON "test_report" USING btree ("tester_id");--> statement-breakpoint
ALTER TABLE "test_round" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "test_assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "test_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "test_evidence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "test_round" FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON "test_assignment" FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON "test_report" FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON "test_evidence" FROM anon, authenticated;
