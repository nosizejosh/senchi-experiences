CREATE TABLE "channel_feed" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"name" text NOT NULL,
	"import_url" text NOT NULL,
	"closed_counts" boolean DEFAULT true NOT NULL,
	"link_version" integer DEFAULT 1 NOT NULL,
	"last_tried_at" timestamp with time zone,
	"last_read_at" timestamp with time zone,
	"last_error" text,
	"alerted_at" timestamp with time zone,
	"exported_at" timestamp with time zone,
	"export_alerted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channel_feed_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "channel_feed_channel_check" CHECK ("channel_feed"."channel" in ('airbnb', 'booking', 'other')),
	CONSTRAINT "channel_feed_version_check" CHECK ("channel_feed"."link_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "channel_night" (
	"feed_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"event_on" date NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channel_night_feed_id_on_date_pk" PRIMARY KEY("feed_id","on_date"),
	CONSTRAINT "channel_night_kind_check" CHECK ("channel_night"."kind" in ('booking', 'closed', 'unclear'))
);
--> statement-breakpoint
CREATE TABLE "channel_served" (
	"feed_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"organization_id" uuid NOT NULL,
	"first_served_at" timestamp with time zone NOT NULL,
	"dropped_at" timestamp with time zone,
	CONSTRAINT "channel_served_feed_id_on_date_pk" PRIMARY KEY("feed_id","on_date")
);
--> statement-breakpoint
CREATE TABLE "stay_clash" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"parties" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"handled" boolean DEFAULT false NOT NULL,
	"handled_by" text,
	"notified_via" text,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	CONSTRAINT "stay_clash_via_check" CHECK ("stay_clash"."notified_via" is null or "stay_clash"."notified_via" in ('email', 'none'))
);
--> statement-breakpoint
ALTER TABLE "channel_feed" ADD CONSTRAINT "channel_feed_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_feed" ADD CONSTRAINT "channel_feed_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_night" ADD CONSTRAINT "channel_night_feed_same_org_fk" FOREIGN KEY ("feed_id","organization_id") REFERENCES "public"."channel_feed"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_served" ADD CONSTRAINT "channel_served_feed_same_org_fk" FOREIGN KEY ("feed_id","organization_id") REFERENCES "public"."channel_feed"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_clash" ADD CONSTRAINT "stay_clash_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_clash" ADD CONSTRAINT "stay_clash_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_feed_product_channel_idx" ON "channel_feed" USING btree ("product_id","channel") WHERE "channel_feed"."channel" <> 'other';--> statement-breakpoint
CREATE UNIQUE INDEX "channel_feed_org_url_idx" ON "channel_feed" USING btree ("organization_id","import_url");--> statement-breakpoint
CREATE UNIQUE INDEX "stay_clash_open_idx" ON "stay_clash" USING btree ("product_id","on_date") WHERE "stay_clash"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "stay_clash_org_idx" ON "stay_clash" USING btree ("organization_id","on_date");
--> statement-breakpoint
-- Channel calendars (#65, D316): RLS on with no policy, so only the server's owner connection reads them (a channel's link opens its calendar to anyone)
ALTER TABLE "channel_feed" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "channel_night" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "channel_served" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "stay_clash" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "channel_feed", "channel_night", "channel_served", "stay_clash" TO postgres;
