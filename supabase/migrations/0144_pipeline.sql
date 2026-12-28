CREATE TABLE "pipeline_lead" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"contact_role" text,
	"stage" text DEFAULT 'found' NOT NULL,
	"stage_at" timestamp with time zone DEFAULT now() NOT NULL,
	"value_pesewas" integer,
	"source" text,
	"owner_id" uuid,
	"next_step" text,
	"next_on" date,
	"next_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notes" text,
	"account_id" uuid,
	"account_organization_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_lead_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "pipeline_lead_kind_check" CHECK ("pipeline_lead"."kind" in ('company', 'institution', 'organiser', 'sponsor')),
	CONSTRAINT "pipeline_lead_stage_check" CHECK ("pipeline_lead"."stage" in ('found', 'approached', 'talking', 'quoted', 'won', 'lost')),
	CONSTRAINT "pipeline_lead_value_check" CHECK ("pipeline_lead"."value_pesewas" is null or "pipeline_lead"."value_pesewas" between 0 and 1000000000),
	CONSTRAINT "pipeline_lead_next_check" CHECK ("pipeline_lead"."next_on" is null or "pipeline_lead"."next_step" is not null),
	CONSTRAINT "pipeline_lead_account_check" CHECK (("pipeline_lead"."account_id" is null) = ("pipeline_lead"."account_organization_id" is null)),
	CONSTRAINT "pipeline_lead_text_check" CHECK (char_length("pipeline_lead"."name") between 2 and 120 and coalesce(char_length("pipeline_lead"."contact_name"), 0) <= 120 and coalesce(char_length("pipeline_lead"."contact_role"), 0) <= 120 and coalesce(char_length("pipeline_lead"."source"), 0) <= 120 and coalesce(char_length("pipeline_lead"."next_step"), 0) <= 300 and coalesce(char_length("pipeline_lead"."notes"), 0) <= 2000)
);
--> statement-breakpoint
CREATE TABLE "pipeline_quote" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"quoted_at" timestamp with time zone,
	"linked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_quote_booking_unique" UNIQUE("booking_id"),
	CONSTRAINT "pipeline_quote_times_check" CHECK ("pipeline_quote"."quoted_at" is null or "pipeline_quote"."quoted_at" >= "pipeline_quote"."asked_at")
);
--> statement-breakpoint
ALTER TABLE "pipeline_lead" ADD CONSTRAINT "pipeline_lead_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_lead" ADD CONSTRAINT "pipeline_lead_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_lead" ADD CONSTRAINT "pipeline_lead_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_lead" ADD CONSTRAINT "pipeline_lead_account_fk" FOREIGN KEY ("account_id","account_organization_id") REFERENCES "public"."corporate_account"("id","organization_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_quote" ADD CONSTRAINT "pipeline_quote_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_quote" ADD CONSTRAINT "pipeline_quote_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_quote" ADD CONSTRAINT "pipeline_quote_linked_by_user_id_fk" FOREIGN KEY ("linked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_quote" ADD CONSTRAINT "pipeline_quote_lead_same_org_fk" FOREIGN KEY ("lead_id","organization_id") REFERENCES "public"."pipeline_lead"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_lead_name_idx" ON "pipeline_lead" USING btree ("organization_id","kind",lower("name"));--> statement-breakpoint
CREATE INDEX "pipeline_lead_stage_idx" ON "pipeline_lead" USING btree ("organization_id","stage","next_on");--> statement-breakpoint
CREATE INDEX "pipeline_quote_lead_idx" ON "pipeline_quote" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "pipeline_quote_waiting_idx" ON "pipeline_quote" USING btree ("asked_at") WHERE "pipeline_quote"."quoted_at" is null;--> statement-breakpoint
-- #1095, D439: leads are 82Brands' own and hold a person's name at work. Only the server reads and writes them, for sys-admins, so RLS is on with no policy: no host, partner or signed-in person reads a row
ALTER TABLE "pipeline_lead" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pipeline_quote" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "pipeline_lead" TO postgres;--> statement-breakpoint
GRANT ALL ON "pipeline_quote" TO postgres;
