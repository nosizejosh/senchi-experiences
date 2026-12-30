CREATE TABLE "sales_batch" (
	"organization_id" uuid NOT NULL,
	"week" date NOT NULL,
	"quotes_out" integer NOT NULL,
	"quotes_wanted" integer NOT NULL,
	"lead_ids" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_batch_organization_id_week_pk" PRIMARY KEY("organization_id","week")
);
--> statement-breakpoint
CREATE TABLE "sales_card" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"facts" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"read_by" uuid,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_card_lead_unique" UNIQUE("lead_id")
);
--> statement-breakpoint
CREATE TABLE "sales_draft" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"about" text NOT NULL,
	"booking_id" uuid,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"figures" jsonb,
	"status" text DEFAULT 'writing' NOT NULL,
	"approval_id" uuid,
	"asked_by" uuid,
	"ready_by" uuid,
	"ready_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_draft_kind_check" CHECK ("sales_draft"."kind" in ('approach', 'follow_up', 'quote')),
	CONSTRAINT "sales_draft_status_check" CHECK ("sales_draft"."status" in ('writing', 'written', 'ready', 'failed', 'dropped')),
	CONSTRAINT "sales_draft_quote_check" CHECK (("sales_draft"."kind" = 'quote') = ("sales_draft"."booking_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "sales_batch" ADD CONSTRAINT "sales_batch_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_card" ADD CONSTRAINT "sales_card_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_card" ADD CONSTRAINT "sales_card_read_by_user_id_fk" FOREIGN KEY ("read_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_card" ADD CONSTRAINT "sales_card_lead_same_org_fk" FOREIGN KEY ("lead_id","organization_id") REFERENCES "public"."pipeline_lead"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_approval_id_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approval"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_asked_by_user_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_ready_by_user_id_fk" FOREIGN KEY ("ready_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_draft" ADD CONSTRAINT "sales_draft_lead_same_org_fk" FOREIGN KEY ("lead_id","organization_id") REFERENCES "public"."pipeline_lead"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_draft_once_idx" ON "sales_draft" USING btree ("lead_id","kind","about") WHERE "sales_draft"."status" <> 'dropped';--> statement-breakpoint
CREATE INDEX "sales_draft_lead_idx" ON "sales_draft" USING btree ("lead_id","created_at");--> statement-breakpoint
-- #1096, D471: the sales desk's work is 82Brands' own, like the leads it is about (D439). Only the server reads and writes it, for sys-admins, so RLS is on with no policy
ALTER TABLE "sales_card" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_draft" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_batch" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "sales_card" TO postgres;--> statement-breakpoint
GRANT ALL ON "sales_draft" TO postgres;--> statement-breakpoint
GRANT ALL ON "sales_batch" TO postgres;
