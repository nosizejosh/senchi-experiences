CREATE TABLE "organiser_profile" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"photo_id" uuid,
	"line" text,
	"takes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"agreed_version" text,
	"agreed_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"paused_reason" text,
	"paused_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organiser_profile_line_check" CHECK ("organiser_profile"."line" is null or char_length("organiser_profile"."line") <= 160)
);
--> statement-breakpoint
ALTER TABLE "group_member" ADD COLUMN "share_phone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "organiser_id" uuid;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "opened_by" uuid;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "open_now" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "open_places" integer;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "open_until" date;--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "open_listed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organiser_profile" ADD CONSTRAINT "organiser_profile_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organiser_profile" ADD CONSTRAINT "organiser_profile_paused_by_user_id_fk" FOREIGN KEY ("paused_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_organiser_id_organization_id_fk" FOREIGN KEY ("organiser_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_plan_organiser_idx" ON "group_plan" USING btree ("organiser_id","on_date");--> statement-breakpoint
ALTER TABLE "group_plan" ADD CONSTRAINT "group_plan_open_check" CHECK (not "group_plan"."open_now" or ("group_plan"."opened_at" is not null and "group_plan"."open_places" between 1 and 200 and "group_plan"."open_until" is not null and "group_plan"."surprise" is null));--> statement-breakpoint
-- #892, D415: what an organiser's page shows is read and written only by the server, which decides who sees it (their page is live, or they and 82Brands), so RLS is on with no policy
ALTER TABLE "organiser_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "organiser_profile" TO postgres;
