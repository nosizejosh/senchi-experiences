CREATE TABLE "ad_campaign" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"campaign" text NOT NULL,
	"product_id" uuid,
	"ratings" integer NOT NULL,
	"ratings_needed" integer NOT NULL,
	"started_on" date NOT NULL,
	"ended_on" date,
	"ad_set_id" text,
	"read_to" date,
	"read_at" timestamp with time zone,
	"read_problem" text,
	"logged_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" uuid,
	CONSTRAINT "ad_campaign_names_check" CHECK ("ad_campaign"."channel" ~ '^[a-z0-9._-]{1,60}$' and "ad_campaign"."campaign" ~ '^[a-z0-9._-]{1,60}$'),
	CONSTRAINT "ad_campaign_ad_set_check" CHECK ("ad_campaign"."ad_set_id" is null or "ad_campaign"."ad_set_id" ~ '^[0-9]{5,25}$'),
	CONSTRAINT "ad_campaign_days_check" CHECK ("ad_campaign"."ended_on" is null or "ad_campaign"."ended_on" >= "ad_campaign"."started_on"),
	CONSTRAINT "ad_campaign_ratings_check" CHECK ("ad_campaign"."ratings_needed" >= 1 and "ad_campaign"."ratings" >= "ad_campaign"."ratings_needed")
);
--> statement-breakpoint
CREATE TABLE "ad_spend" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"day" date NOT NULL,
	"amount_pesewas" bigint NOT NULL,
	"micros" bigint NOT NULL,
	"currency" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_spend_once" UNIQUE("campaign_id","day"),
	CONSTRAINT "ad_spend_amount_check" CHECK ("ad_spend"."amount_pesewas" between 0 and 100000000000 and "ad_spend"."micros" >= 0),
	CONSTRAINT "ad_spend_currency_check" CHECK ("ad_spend"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_logged_by_user_id_fk" FOREIGN KEY ("logged_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_ended_by_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_spend" ADD CONSTRAINT "ad_spend_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_spend" ADD CONSTRAINT "ad_spend_campaign_id_ad_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."ad_campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_campaign_one_live_idx" ON "ad_campaign" USING btree ("organization_id","channel","campaign") WHERE "ad_campaign"."ended_on" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_campaign_one_ad_set_idx" ON "ad_campaign" USING btree ("organization_id","ad_set_id") WHERE "ad_campaign"."ended_on" is null and "ad_campaign"."ad_set_id" is not null;--> statement-breakpoint
CREATE INDEX "ad_campaign_product_idx" ON "ad_campaign" USING btree ("product_id");--> statement-breakpoint
-- #1097, D501, D502: what 82Brands' ads sell and what Meta says they cost, read and written by the server for sys-admins alone, so RLS is on with no policy
ALTER TABLE "ad_campaign" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ad_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "ad_campaign", "ad_spend" TO postgres;
