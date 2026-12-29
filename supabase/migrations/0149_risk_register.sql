CREATE TABLE "risk" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"seed" text,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"likelihood" smallint NOT NULL,
	"impact" smallint NOT NULL,
	"owner_id" uuid,
	"warning_rules" text[] DEFAULT '{}'::text[] NOT NULL,
	"signs" text,
	"mitigations" text NOT NULL,
	"reviewed_on" date NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "risk_category_check" CHECK ("risk"."category" in ('demand', 'money', 'tax_law', 'supply', 'safety', 'people', 'platforms', 'competitors', 'ai', 'security', 'fraud')),
	CONSTRAINT "risk_score_check" CHECK ("risk"."likelihood" between 1 and 5 and "risk"."impact" between 1 and 5),
	CONSTRAINT "risk_text_check" CHECK (char_length("risk"."name") between 3 and 120 and coalesce(char_length("risk"."signs"), 0) <= 600 and char_length("risk"."mitigations") between 3 and 1200)
);
--> statement-breakpoint
CREATE TABLE "risk_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"risk_id" uuid,
	"obligation_id" uuid,
	"what" text NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "risk_change_one_check" CHECK (("risk_change"."risk_id" is null) <> ("risk_change"."obligation_id" is null)),
	CONSTRAINT "risk_change_what_check" CHECK ("risk_change"."what" in ('added', 'changed', 'reviewed', 'closed', 'opened', 'renewed'))
);
--> statement-breakpoint
CREATE TABLE "risk_obligation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"seed" text,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"lapses_on" date,
	"every_months" smallint,
	"owner_id" uuid,
	"note" text,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "risk_obligation_kind_check" CHECK ("risk_obligation"."kind" in ('licence', 'registration', 'insurance', 'tax', 'other')),
	CONSTRAINT "risk_obligation_every_check" CHECK ("risk_obligation"."every_months" is null or "risk_obligation"."every_months" between 1 and 60),
	CONSTRAINT "risk_obligation_text_check" CHECK (char_length("risk_obligation"."name") between 3 and 120 and coalesce(char_length("risk_obligation"."note"), 0) <= 600)
);
--> statement-breakpoint
CREATE TABLE "risk_task" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"risk_id" uuid,
	"obligation_id" uuid,
	"days" integer NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" uuid,
	CONSTRAINT "risk_task_one_check" CHECK (("risk_task"."risk_id" is null) <> ("risk_task"."obligation_id" is null))
);
--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk" ADD CONSTRAINT "risk_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_change" ADD CONSTRAINT "risk_change_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_change" ADD CONSTRAINT "risk_change_risk_id_risk_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risk"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_change" ADD CONSTRAINT "risk_change_obligation_id_risk_obligation_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."risk_obligation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_change" ADD CONSTRAINT "risk_change_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_obligation" ADD CONSTRAINT "risk_obligation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_obligation" ADD CONSTRAINT "risk_obligation_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_obligation" ADD CONSTRAINT "risk_obligation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_task" ADD CONSTRAINT "risk_task_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_task" ADD CONSTRAINT "risk_task_risk_id_risk_id_fk" FOREIGN KEY ("risk_id") REFERENCES "public"."risk"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_task" ADD CONSTRAINT "risk_task_obligation_id_risk_obligation_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."risk_obligation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_task" ADD CONSTRAINT "risk_task_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "risk_seed_idx" ON "risk" USING btree ("organization_id","seed");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_name_open_idx" ON "risk" USING btree ("organization_id",lower("name")) WHERE "risk"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "risk_change_risk_idx" ON "risk_change" USING btree ("risk_id","created_at");--> statement-breakpoint
CREATE INDEX "risk_change_obligation_idx" ON "risk_change" USING btree ("obligation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_obligation_seed_idx" ON "risk_obligation" USING btree ("organization_id","seed");--> statement-breakpoint
CREATE INDEX "risk_obligation_lapses_idx" ON "risk_obligation" USING btree ("organization_id","lapses_on") WHERE "risk_obligation"."closed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "risk_task_risk_waiting" ON "risk_task" USING btree ("risk_id") WHERE "risk_task"."done_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "risk_task_obligation_waiting" ON "risk_task" USING btree ("obligation_id") WHERE "risk_task"."done_at" is null;--> statement-breakpoint
-- #1125, D447: 82Brands' own risks and papers, read and written by the server for sys-admins alone, so RLS is on with no policy: no host, partner or signed-in person reads a row
ALTER TABLE "risk" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "risk_obligation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "risk_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "risk_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "risk" TO postgres;--> statement-breakpoint
GRANT ALL ON "risk_obligation" TO postgres;--> statement-breakpoint
GRANT ALL ON "risk_change" TO postgres;--> statement-breakpoint
GRANT ALL ON "risk_task" TO postgres;
