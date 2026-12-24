CREATE TABLE "group_share_tap" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"theme_slug" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "group_share_tap_count_check" CHECK ("group_share_tap"."count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "group_share_tap" ADD CONSTRAINT "group_share_tap_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_share_tap_org_day_theme_unique" ON "group_share_tap" USING btree ("organization_id","on_date","theme_slug");--> statement-breakpoint
ALTER TABLE "group_share_tap" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "group_share_tap_select_member" ON "group_share_tap" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "group_share_tap" TO postgres;--> statement-breakpoint
GRANT SELECT ON "group_share_tap" TO authenticated;
