CREATE TABLE "group_comment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid,
	"target" text NOT NULL,
	"body" text NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_comment_body_check" CHECK (char_length("group_comment"."body") <= 500)
);
--> statement-breakpoint
CREATE TABLE "group_join_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone_hash" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"phone" text,
	"phone_checked" boolean DEFAULT false NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"token_hash" text,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_member_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "group_member_group_phone_unique" UNIQUE("group_id","phone"),
	CONSTRAINT "group_member_role_check" CHECK ("group_member"."role" in ('organiser', 'member')),
	CONSTRAINT "group_member_first_name_check" CHECK (char_length("group_member"."first_name") between 1 and 30)
);
--> statement-breakpoint
CREATE TABLE "group_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"theme_slug" text NOT NULL,
	"plan" jsonb NOT NULL,
	"on_date" date NOT NULL,
	"ends_on" date NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"plan_rev" integer DEFAULT 1 NOT NULL,
	"forgotten_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_plan_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "group_question" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"stop" text NOT NULL,
	"kind" text NOT NULL,
	"options" jsonb NOT NULL,
	"closes_at" timestamp with time zone,
	"created_by" uuid,
	"settled_option" text,
	"settled_by" uuid,
	"settled_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_question_kind_check" CHECK ("group_question"."kind" in ('time', 'swap', 'keep'))
);
--> statement-breakpoint
CREATE TABLE "group_suggestion" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid,
	"product" text NOT NULL,
	"label" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_suggestion_status_check" CHECK ("group_suggestion"."status" in ('open', 'added', 'declined'))
);
--> statement-breakpoint
CREATE TABLE "group_vote" (
	"id" uuid PRIMARY KEY NOT NULL,
	"question_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"option" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_vote_question_member_unique" UNIQUE("question_id","member_id")
);
--> statement-breakpoint
ALTER TABLE "group_comment" ADD CONSTRAINT "group_comment_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_comment" ADD CONSTRAINT "group_comment_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_question" ADD CONSTRAINT "group_question_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_question" ADD CONSTRAINT "group_question_created_by_group_member_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_question" ADD CONSTRAINT "group_question_settled_by_group_member_id_fk" FOREIGN KEY ("settled_by") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_suggestion" ADD CONSTRAINT "group_suggestion_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_suggestion" ADD CONSTRAINT "group_suggestion_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_suggestion" ADD CONSTRAINT "group_suggestion_decided_by_group_member_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_vote" ADD CONSTRAINT "group_vote_question_id_group_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."group_question"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_vote" ADD CONSTRAINT "group_vote_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_comment_group_idx" ON "group_comment" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_join_code_phone_idx" ON "group_join_code" USING btree ("phone_hash");--> statement-breakpoint
CREATE INDEX "group_member_group_idx" ON "group_member" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_plan_ends_on_idx" ON "group_plan" USING btree ("ends_on");--> statement-breakpoint
CREATE INDEX "group_question_group_idx" ON "group_question" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_question_one_per_stop" ON "group_question" USING btree ("group_id","stop") WHERE "group_question"."settled_option" is null and "group_question"."withdrawn_at" is null;--> statement-breakpoint
CREATE INDEX "group_suggestion_group_idx" ON "group_suggestion" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "group_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_vote" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_suggestion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_join_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "group_plan", "group_member", "group_question", "group_vote", "group_comment", "group_suggestion", "group_join_code" TO postgres;
