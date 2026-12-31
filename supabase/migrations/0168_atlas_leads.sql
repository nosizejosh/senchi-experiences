CREATE TABLE "atlas_ask" (
	"organization_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"asker" text NOT NULL,
	"via" text NOT NULL,
	"month" date NOT NULL,
	"on_date" date NOT NULL,
	CONSTRAINT "atlas_ask_pk" PRIMARY KEY("organization_id","topic","asker","month"),
	CONSTRAINT "atlas_ask_words_check" CHECK (length("atlas_ask"."topic") between 3 and 40 and "atlas_ask"."asker" ~ '^[0-9a-f]{64}$' and "atlas_ask"."via" in ('planner', 'whatsapp') and "atlas_ask"."month" = date_trunc('month', "atlas_ask"."on_date")::date)
);
--> statement-breakpoint
CREATE TABLE "atlas_lead" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"side" text NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"category" text,
	"why" text NOT NULL,
	"source_url" text,
	"quote" text,
	"place" text,
	"season" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"no" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"entry_id" uuid,
	CONSTRAINT "atlas_lead_side_check" CHECK ("atlas_lead"."side" in ('page', 'guests', 'desk') and ("atlas_lead"."side" = 'guests' or "atlas_lead"."source_url" is not null)),
	CONSTRAINT "atlas_lead_status_check" CHECK ("atlas_lead"."status" in ('waiting', 'accepted', 'declined') and ("atlas_lead"."status" = 'waiting') = ("atlas_lead"."decided_at" is null) and ("atlas_lead"."status" = 'declined') = ("atlas_lead"."no" is not null) and ("atlas_lead"."no" is null or "atlas_lead"."no" in ('have_it', 'not_there', 'not_for_us')))
);
--> statement-breakpoint
CREATE TABLE "atlas_lead_page" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"words" text,
	"again_days" integer,
	"pasted_by" uuid,
	"pasted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"tried_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"found" integer,
	"known" integer,
	"dropped" integer,
	CONSTRAINT "atlas_lead_page_kind_check" CHECK ("atlas_lead_page"."kind" in ('register', 'listing', 'festival', 'post')),
	CONSTRAINT "atlas_lead_page_words_check" CHECK ("atlas_lead_page"."words" is null or length("atlas_lead_page"."words") <= 12000),
	CONSTRAINT "atlas_lead_page_again_check" CHECK ("atlas_lead_page"."again_days" is null or "atlas_lead_page"."again_days" between 7 and 400)
);
--> statement-breakpoint
CREATE TABLE "atlas_lead_report" (
	"organization_id" uuid NOT NULL,
	"month" date NOT NULL,
	"report" jsonb NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "atlas_lead_report_pk" PRIMARY KEY("organization_id","month")
);
--> statement-breakpoint
ALTER TABLE "atlas_ask" ADD CONSTRAINT "atlas_ask_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead" ADD CONSTRAINT "atlas_lead_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead" ADD CONSTRAINT "atlas_lead_category_atlas_category_key_fk" FOREIGN KEY ("category") REFERENCES "public"."atlas_category"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead" ADD CONSTRAINT "atlas_lead_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead" ADD CONSTRAINT "atlas_lead_entry_id_atlas_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."atlas_entry"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead_page" ADD CONSTRAINT "atlas_lead_page_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead_page" ADD CONSTRAINT "atlas_lead_page_pasted_by_user_id_fk" FOREIGN KEY ("pasted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_lead_report" ADD CONSTRAINT "atlas_lead_report_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "atlas_ask_date_idx" ON "atlas_ask" USING btree ("on_date");--> statement-breakpoint
CREATE UNIQUE INDEX "atlas_lead_key_idx" ON "atlas_lead" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "atlas_lead_status_idx" ON "atlas_lead" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "atlas_lead_page_org_idx" ON "atlas_lead_page" USING btree ("organization_id","pasted_at");
--> statement-breakpoint
-- #1111, D499, D500: 82Brands' own, as the atlas is. No policy: only the server reads any of them, for sys-admins.
ALTER TABLE "atlas_lead_page" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "atlas_lead" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "atlas_ask" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "atlas_lead_report" ENABLE ROW LEVEL SECURITY;
