CREATE TABLE "theme_bundle_alert" (
	"id" uuid PRIMARY KEY NOT NULL,
	"theme_slug" text NOT NULL,
	"product_slug" text NOT NULL,
	"label" text NOT NULL,
	"reason" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	"reminded_at" timestamp with time zone,
	"cleared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "theme_bundle_alert_via_check" CHECK ("theme_bundle_alert"."notified_via" is null or "theme_bundle_alert"."notified_via" in ('email', 'none'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "theme_bundle_alert_open_unique" ON "theme_bundle_alert" USING btree ("theme_slug","product_slug") WHERE "theme_bundle_alert"."cleared_at" is null;--> statement-breakpoint
CREATE INDEX "theme_bundle_alert_unsent_idx" ON "theme_bundle_alert" USING btree ("first_seen_at") WHERE "theme_bundle_alert"."notified_at" is null and "theme_bundle_alert"."cleared_at" is null;
--> statement-breakpoint
ALTER TABLE "theme_bundle_alert" ENABLE ROW LEVEL SECURITY;