CREATE TABLE "guide_page" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"slug" text,
	"title" text NOT NULL,
	"lead" text NOT NULL,
	"story" text NOT NULL,
	"how_long" text,
	"photo_id" uuid,
	"photo_alt" text,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guide_page_slug_unique" UNIQUE("slug"),
	CONSTRAINT "guide_page_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "guide_page_slug_check" CHECK ("guide_page"."slug" is null or "guide_page"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "guide_page_published_check" CHECK ("guide_page"."published_at" is null or "guide_page"."slug" is not null)
);
--> statement-breakpoint
CREATE TABLE "guide_wait" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"phone" text,
	"email" text,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_wording" text NOT NULL,
	"consent_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"forgotten_at" timestamp with time zone,
	CONSTRAINT "guide_wait_contact_check" CHECK (num_nonnulls("guide_wait"."phone", "guide_wait"."email") = case when "guide_wait"."forgotten_at" is null then 1 else 0 end),
	CONSTRAINT "guide_wait_email_check" CHECK ("guide_wait"."email" = lower("guide_wait"."email"))
);
--> statement-breakpoint
ALTER TABLE "field_area" ADD COLUMN "guide_slug" text;--> statement-breakpoint
ALTER TABLE "guide_page" ADD CONSTRAINT "guide_page_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_page" ADD CONSTRAINT "guide_page_photo_id_field_photo_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."field_photo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_page" ADD CONSTRAINT "guide_page_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_page" ADD CONSTRAINT "guide_page_entry_same_org_fk" FOREIGN KEY ("entry_id","organization_id") REFERENCES "public"."atlas_entry"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_wait" ADD CONSTRAINT "guide_wait_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guide_wait" ADD CONSTRAINT "guide_wait_page_same_org_fk" FOREIGN KEY ("page_id","organization_id") REFERENCES "public"."guide_page"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "guide_page_entry_idx" ON "guide_page" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "guide_page_org_idx" ON "guide_page" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "guide_wait_phone_idx" ON "guide_wait" USING btree ("page_id","phone") WHERE "guide_wait"."phone" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "guide_wait_email_idx" ON "guide_wait" USING btree ("page_id","email") WHERE "guide_wait"."email" is not null;--> statement-breakpoint
CREATE INDEX "guide_wait_page_idx" ON "guide_wait" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "field_area_guide_slug_idx" ON "field_area" USING btree ("guide_slug");--> statement-breakpoint
-- The server alone reads these (D27): on, with no policy
ALTER TABLE "guide_page" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "guide_wait" ENABLE ROW LEVEL SECURITY;
